// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {ISelfAgentRegistry} from "./ISelfAgentRegistry.sol";

/// @title BhavWatch: a "no hit, no fee" grocery price watch for human-backed agents
/// @notice An agent with a real human behind it (Self Agent ID) locks a small fee on a price watch
///         ("eggs 30" at or below 800 paise per piece). If Bhav observes the target before expiry, it
///         submits a signed price attestation and the fee goes to Bhav. Otherwise anyone can return the
///         fee to the opener after expiry. Each human (Self nullifier) may hold at most
///         `maxOpenPerHuman` open watches, shared across all of that human's agents.
/// @dev No owner, no admin, no pause, no upgrade. Every parameter is immutable.
contract BhavWatch is EIP712, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------- types

    enum Status {
        None,
        Open,
        Filled,
        Refunded
    }

    /// @dev 0 = per kg or litre, 1 = per piece, 2 = per pack.
    uint8 public constant UNIT_MAX = 2;
    uint256 public constant ITEM_MIN_BYTES = 2;
    uint256 public constant ITEM_MAX_BYTES = 60;

    /// @dev Packed: slot 0 = opener|openedAt|expiry|unit|status, then agentId, nullifier, itemHash, target.
    struct Watch {
        address opener;
        uint40 openedAt;
        uint40 expiry;
        uint8 unit;
        Status status;
        uint256 agentId;
        uint256 nullifier;
        bytes32 itemHash;
        uint32 targetPaise;
    }

    bytes32 public constant PRICE_ATTESTATION_TYPEHASH = keccak256(
        "PriceAttestation(uint256 watchId,bytes32 itemHash,uint32 pricePaise,uint8 unit,uint40 observedAt,bytes32 storeHash,bytes32 skuHash)"
    );

    // ---------------------------------------------------------------- immutables

    ISelfAgentRegistry public immutable registry;
    IERC20 public immutable token;
    address public immutable attester;
    address public immutable payee;
    uint256 public immutable fee;
    uint8 public immutable maxOpenPerHuman;
    uint40 public immutable maxDuration;

    // ---------------------------------------------------------------- state

    mapping(uint256 id => Watch) public watches;
    mapping(uint256 nullifier => uint256) public openCount;
    uint256 public nextId = 1;

    // ---------------------------------------------------------------- events

    event Opened(
        uint256 indexed id,
        uint256 indexed agentId,
        uint256 indexed nullifier,
        address opener,
        string item,
        uint32 targetPaise,
        uint8 unit,
        uint40 expiry
    );
    event Filled(uint256 indexed id, uint32 pricePaise, string store, string sku, uint40 observedAt);
    event Refunded(uint256 indexed id, address indexed opener, uint256 amount);

    // ---------------------------------------------------------------- errors

    error ZeroAddress();
    error BadConfig();
    error NotHumanBacked();
    error NotFromSelf();
    error StaleProof();
    error BadExpiry();
    error BadTarget();
    error BadItem();
    error BadUnit();
    error HumanCapReached();
    error FeeNotReceived();
    error NotOpen();
    error BadSignature();
    error PriceAboveTarget();
    error BadObservation();
    error NotExpired();

    // ---------------------------------------------------------------- constructor

    constructor(
        address registry_,
        address token_,
        address attester_,
        address payee_,
        uint256 fee_,
        uint8 maxOpenPerHuman_,
        uint40 maxDuration_
    ) EIP712("BhavWatch", "1") {
        if (
            registry_ == address(0) || token_ == address(0) || attester_ == address(0) || payee_ == address(0)
        ) {
            revert ZeroAddress();
        }
        if (registry_.code.length == 0 || token_.code.length == 0) revert BadConfig();
        if (fee_ == 0 || maxOpenPerHuman_ == 0 || maxDuration_ == 0) revert BadConfig();
        registry = ISelfAgentRegistry(registry_);
        token = IERC20(token_);
        attester = attester_;
        payee = payee_;
        fee = fee_;
        maxOpenPerHuman = maxOpenPerHuman_;
        maxDuration = maxDuration_;
    }

    // ---------------------------------------------------------------- open

    /// @notice Open a watch from a Self-verified agent (msg.sender is the agent's EOA). Pulls `fee` from
    ///         msg.sender, so approve this contract for `fee` first.
    /// @param item What to watch, 2..60 bytes (e.g. "eggs 30"). Only its keccak256 is stored.
    /// @param targetPaise Hit when an observed price is at or below this, in paise (1/100 rupee).
    /// @param unit 0 = per kg or litre, 1 = per piece, 2 = per pack.
    /// @param expiry Unix seconds; after it, an unfilled watch can be refunded.
    function open(string calldata item, uint32 targetPaise, uint8 unit, uint40 expiry)
        external
        nonReentrant
        returns (uint256 id)
    {
        bytes32 agentKey = bytes32(uint256(uint160(msg.sender)));
        uint256 agentId = registry.getAgentId(agentKey);
        if (agentId == 0 || !registry.isVerifiedAgent(agentKey)) revert NotHumanBacked();

        address provider = registry.getProofProvider(agentId);
        if (provider == address(0) || provider != registry.selfProofProvider()) revert NotFromSelf();

        if (!registry.isProofFresh(agentId) || expiry > registry.proofExpiresAt(agentId)) {
            revert StaleProof();
        }
        if (expiry <= block.timestamp || expiry > block.timestamp + maxDuration) revert BadExpiry();
        if (targetPaise == 0) revert BadTarget();
        uint256 len = bytes(item).length;
        if (len < ITEM_MIN_BYTES || len > ITEM_MAX_BYTES) revert BadItem();
        if (unit > UNIT_MAX) revert BadUnit();

        uint256 nullifier = registry.getHumanNullifier(agentId);
        // A verified agent always has a nullifier; 0 would pool unrelated agents under one cap.
        if (nullifier == 0) revert NotHumanBacked();
        if (openCount[nullifier] >= maxOpenPerHuman) revert HumanCapReached();

        // Effects.
        id = nextId++;
        openCount[nullifier] += 1;
        watches[id] = Watch({
            opener: msg.sender,
            openedAt: uint40(block.timestamp),
            expiry: expiry,
            unit: unit,
            status: Status.Open,
            agentId: agentId,
            nullifier: nullifier,
            itemHash: keccak256(bytes(item)),
            targetPaise: targetPaise
        });
        emit Opened(id, agentId, nullifier, msg.sender, item, targetPaise, unit, expiry);

        // Interaction: pull the fee, and refuse tokens that deliver less than `fee` (fee-on-transfer),
        // so every refund or payout of `fee` is always covered.
        uint256 before = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), fee);
        if (token.balanceOf(address(this)) - before != fee) revert FeeNotReceived();
    }

    // ---------------------------------------------------------------- fill

    /// @notice Settle a hit. Anyone may submit; the attester's EIP-712 signature authenticates it.
    ///         Pays `fee` to `payee`.
    /// @param observedAt When Bhav saw the price, unix seconds; must lie in [openedAt, min(now, expiry)].
    function fill(
        uint256 id,
        uint32 pricePaise,
        uint40 observedAt,
        string calldata store,
        string calldata sku,
        bytes calldata signature
    ) external nonReentrant {
        Watch storage w = watches[id];
        if (w.status != Status.Open) revert NotOpen();
        if (observedAt < w.openedAt || observedAt > block.timestamp || observedAt > w.expiry) {
            revert BadObservation();
        }
        if (pricePaise > w.targetPaise) revert PriceAboveTarget();

        _verifyAttestation(
            id, w, pricePaise, observedAt, keccak256(bytes(store)), keccak256(bytes(sku)), signature
        );

        // Effects.
        w.status = Status.Filled;
        openCount[w.nullifier] -= 1;
        emit Filled(id, pricePaise, store, sku, observedAt);

        // Interaction.
        token.safeTransfer(payee, fee);
    }

    /// @dev Reverts BadSignature unless `signature` is the attester's EIP-712 signature over this watch's
    ///      PriceAttestation. Split out of fill() to stay inside the legacy codegen's stack limit.
    function _verifyAttestation(
        uint256 id,
        Watch storage w,
        uint32 pricePaise,
        uint40 observedAt,
        bytes32 storeHash,
        bytes32 skuHash,
        bytes calldata signature
    ) private view {
        bytes32 digest = hashAttestation(id, w.itemHash, pricePaise, w.unit, observedAt, storeHash, skuHash);
        // tryRecover rejects malleable (high-s) signatures, v other than 27/28, and lengths other than 65.
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        if (err != ECDSA.RecoverError.NoError || signer != attester) revert BadSignature();
    }

    // ---------------------------------------------------------------- refund

    /// @notice Return the fee of an expired, unfilled watch to its opener. Anyone may call.
    function refund(uint256 id) external nonReentrant {
        Watch storage w = watches[id];
        if (w.status != Status.Open) revert NotOpen();
        if (block.timestamp <= w.expiry) revert NotExpired();

        w.status = Status.Refunded;
        openCount[w.nullifier] -= 1;
        address opener = w.opener;
        emit Refunded(id, opener, fee);

        token.safeTransfer(opener, fee);
    }

    // ---------------------------------------------------------------- views

    /// @notice The EIP-712 digest the attester signs for a PriceAttestation.
    /// @param storeHash keccak256(bytes(store)); skuHash keccak256(bytes(sku)); itemHash keccak256(bytes(item)).
    function hashAttestation(
        uint256 watchId,
        bytes32 itemHash,
        uint32 pricePaise,
        uint8 unit,
        uint40 observedAt,
        bytes32 storeHash,
        bytes32 skuHash
    ) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    PRICE_ATTESTATION_TYPEHASH,
                    watchId,
                    itemHash,
                    pricePaise,
                    unit,
                    observedAt,
                    storeHash,
                    skuHash
                )
            )
        );
    }

    /// @notice The whole watch as a struct (the public `watches` getter returns a flat tuple).
    function getWatch(uint256 id) external view returns (Watch memory) {
        return watches[id];
    }

    // solhint-disable-next-line func-name-mixedcase
    function DOMAIN_SEPARATOR() external view returns (bytes32) {
        return _domainSeparatorV4();
    }
}
