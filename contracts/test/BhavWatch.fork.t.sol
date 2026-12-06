// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {BhavWatch} from "../src/BhavWatch.sol";
import {ISelfAgentRegistry} from "../src/ISelfAgentRegistry.sol";

/// @notice Runs BhavWatch against the live Self Agent ID registry and the live USD₮ on a fork of Celo
///         mainnet, pinned to one block so the results are reproducible.
///         RPC: env CELO_RPC_URL, default https://forno.celo.org (fallbacks: https://celo.drpc.org,
///         https://rpc.ankr.com/celo).
contract BhavWatchForkTest is Test {
    uint256 constant FORK_BLOCK = 84_662_935; // 6 Dec 2026 13:28:13 UTC

    ISelfAgentRegistry constant REGISTRY = ISelfAgentRegistry(0xaC3DF9ABf80d0F5c020C06B04Cced27763355944);
    IERC20 constant USDT = IERC20(0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e);

    // Live Self Agent ID fixtures (checked with cast at FORK_BLOCK).
    address constant BHAV = 0x33A80697Ac038279ca8d70F4c2Cef82672683b9F; // agent 211, human H1
    address constant HOUSEHOLD = 0x964F176C16f484C4D035b3958a20F5F648897334; // agent 212, human H1
    address constant OTHER = 0x65DeE53B64d8Ad506eD973a8A75f56e54cbc94D8; // agent 248, human H2

    uint256 constant FEE = 20_000; // 0.02 USD₮
    uint8 constant MAX_OPEN = 3;
    uint40 constant MAX_DURATION = 7 days;
    uint256 constant ATTESTER_PK = 0xB4A7;

    address attester;
    address payee = makeAddr("payee");
    BhavWatch watch;
    uint256 h1;
    uint256 h2;

    function setUp() public {
        vm.createSelectFork(vm.envOr("CELO_RPC_URL", string("https://forno.celo.org")), FORK_BLOCK);
        attester = vm.addr(ATTESTER_PK);
        watch = new BhavWatch(address(REGISTRY), address(USDT), attester, payee, FEE, MAX_OPEN, MAX_DURATION);

        // The fixtures are what we think they are.
        assertEq(REGISTRY.getAgentId(_key(BHAV)), 211);
        assertEq(REGISTRY.getAgentId(_key(HOUSEHOLD)), 212);
        assertEq(REGISTRY.getAgentId(_key(OTHER)), 248);
        assertTrue(REGISTRY.sameHuman(211, 212));
        assertFalse(REGISTRY.sameHuman(211, 248));
        h1 = REGISTRY.getHumanNullifier(211);
        h2 = REGISTRY.getHumanNullifier(248);
        assertEq(REGISTRY.getHumanNullifier(212), h1);
        assertTrue(h1 != 0 && h2 != 0 && h1 != h2);

        address[3] memory agents = [BHAV, HOUSEHOLD, OTHER];
        for (uint256 i; i < 3; i++) {
            deal(address(USDT), agents[i], 1_000_000); // 1 USD₮ each
            assertEq(USDT.balanceOf(agents[i]), 1_000_000);
            vm.prank(agents[i]);
            USDT.approve(address(watch), type(uint256).max);
        }
    }

    function _key(address a) internal pure returns (bytes32) {
        return bytes32(uint256(uint160(a)));
    }

    function _open(address agent) internal returns (uint256) {
        vm.prank(agent);
        return watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
    }

    function _sign(uint256 id, uint32 price, uint40 observedAt, string memory store, string memory sku)
        internal
        view
        returns (bytes memory)
    {
        BhavWatch.Watch memory w = watch.getWatch(id);
        bytes32 digest = watch.hashAttestation(
            id, w.itemHash, price, w.unit, observedAt, keccak256(bytes(store)), keccak256(bytes(sku))
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ATTESTER_PK, digest);
        return abi.encodePacked(r, s, v);
    }

    // (a) an address with no Self Agent ID is refused.
    function test_a_unregisteredRevertsNotHumanBacked() public {
        address nobody = makeAddr("nobody");
        deal(address(USDT), nobody, 1_000_000);
        vm.startPrank(nobody);
        USDT.approve(address(watch), type(uint256).max);
        vm.expectRevert(BhavWatch.NotHumanBacked.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
        vm.stopPrank();
    }

    // (b) the cap belongs to the human: 212 opens 3, then 211 (same human) is refused, 248 is not.
    function test_b_capIsPerHumanAcrossAgents() public {
        uint256 a = _open(HOUSEHOLD);
        uint256 b = _open(HOUSEHOLD);
        uint256 c = _open(HOUSEHOLD);
        assertEq(watch.openCount(h1), 3);
        assertEq(USDT.balanceOf(address(watch)), 3 * FEE);
        assertEq(USDT.balanceOf(HOUSEHOLD), 1_000_000 - 3 * FEE);

        vm.prank(BHAV);
        vm.expectRevert(BhavWatch.HumanCapReached.selector);
        watch.open("milk 1l", 5000, 0, uint40(block.timestamp + 1 days));

        uint256 d = _open(OTHER);
        assertEq(watch.openCount(h2), 1);
        assertEq(d, 4);

        BhavWatch.Watch memory w = watch.getWatch(a);
        assertEq(w.opener, HOUSEHOLD);
        assertEq(w.agentId, 212);
        assertEq(w.nullifier, h1);
        assertEq(w.itemHash, keccak256("eggs 30"));
        assertEq(w.targetPaise, 800);
        assertEq(w.unit, 1);
        assertEq(w.openedAt, block.timestamp);
        assertEq(uint8(w.status), uint8(BhavWatch.Status.Open));
        assertEq(b, 2);
        assertEq(c, 3);
    }

    // (c) + (d) a valid fill pays the payee exactly the fee and frees one slot for the human.
    function test_cd_fillPaysPayeeAndFreesSlot() public {
        uint256 id = _open(HOUSEHOLD);
        _open(HOUSEHOLD);
        _open(HOUSEHOLD);

        vm.warp(block.timestamp + 2 hours);
        uint40 seen = uint40(block.timestamp - 10 minutes);
        bytes memory sig = _sign(id, 790, seen, "zepto", "zepto:eggs-30-farm");

        vm.expectEmit(true, false, false, true, address(watch));
        emit BhavWatch.Filled(id, 790, "zepto", "zepto:eggs-30-farm", seen);
        vm.prank(makeAddr("anyRelayer")); // anyone may submit
        watch.fill(id, 790, seen, "zepto", "zepto:eggs-30-farm", sig);

        assertEq(USDT.balanceOf(payee), FEE);
        assertEq(USDT.balanceOf(address(watch)), 2 * FEE);
        assertEq(watch.openCount(h1), 2);
        assertEq(uint8(watch.getWatch(id).status), uint8(BhavWatch.Status.Filled));

        // (c) 211, same human, can open again.
        uint256 next = _open(BHAV);
        assertEq(watch.getWatch(next).agentId, 211);
        assertEq(watch.openCount(h1), 3);
    }

    // (d) a price exactly at target is a hit.
    function test_d_fillAtExactTarget() public {
        uint256 id = _open(OTHER);
        vm.warp(block.timestamp + 1);
        uint40 seen = uint40(block.timestamp);
        watch.fill(id, 800, seen, "blinkit", "sku", _sign(id, 800, seen, "blinkit", "sku"));
        assertEq(USDT.balanceOf(payee), FEE);
    }

    // (e) every way a fill can be wrong reverts.
    function test_e_badFillsRevert() public {
        uint256 id = _open(HOUSEHOLD);
        uint40 openedAt = watch.getWatch(id).openedAt;
        vm.warp(block.timestamp + 1 hours);
        uint40 seen = uint40(block.timestamp);

        // Bad signer.
        BhavWatch.Watch memory w = watch.getWatch(id);
        bytes32 digest =
            watch.hashAttestation(id, w.itemHash, 790, w.unit, seen, keccak256("zepto"), keccak256("sku"));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0xBAD, digest);
        vm.expectRevert(BhavWatch.BadSignature.selector);
        watch.fill(id, 790, seen, "zepto", "sku", abi.encodePacked(r, s, v));

        // Price above target (even with a real attester signature).
        // (Signatures are built before expectRevert: _sign makes calls that expectRevert would consume.)
        bytes memory sig = _sign(id, 801, seen, "zepto", "sku");
        vm.expectRevert(BhavWatch.PriceAboveTarget.selector);
        watch.fill(id, 801, seen, "zepto", "sku", sig);

        // Observed before the watch opened.
        sig = _sign(id, 790, openedAt - 1, "zepto", "sku");
        vm.expectRevert(BhavWatch.BadObservation.selector);
        watch.fill(id, 790, openedAt - 1, "zepto", "sku", sig);

        // Observed in the future.
        sig = _sign(id, 790, seen + 1, "zepto", "sku");
        vm.expectRevert(BhavWatch.BadObservation.selector);
        watch.fill(id, 790, seen + 1, "zepto", "sku", sig);

        // Observed after expiry.
        uint40 expiry = w.expiry;
        vm.warp(uint256(expiry) + 5);
        sig = _sign(id, 790, expiry + 1, "zepto", "sku");
        vm.expectRevert(BhavWatch.BadObservation.selector);
        watch.fill(id, 790, expiry + 1, "zepto", "sku", sig);

        // A good fill, then the same fill again.
        bytes memory good = _sign(id, 790, seen, "zepto", "sku");
        watch.fill(id, 790, seen, "zepto", "sku", good);
        vm.expectRevert(BhavWatch.NotOpen.selector);
        watch.fill(id, 790, seen, "zepto", "sku", good);
        // And a refund of a filled watch.
        vm.expectRevert(BhavWatch.NotOpen.selector);
        watch.refund(id);
        assertEq(USDT.balanceOf(payee), FEE);
    }

    // (e) fill after refund reverts.
    function test_e_fillAfterRefundReverts() public {
        uint256 id = _open(OTHER);
        uint40 seen = uint40(block.timestamp);
        bytes memory sig = _sign(id, 700, seen, "instamart", "sku");
        vm.warp(uint256(watch.getWatch(id).expiry) + 1);
        watch.refund(id);
        vm.expectRevert(BhavWatch.NotOpen.selector);
        watch.fill(id, 700, seen, "instamart", "sku", sig);
        vm.expectRevert(BhavWatch.NotOpen.selector);
        watch.refund(id);
    }

    // (f) refund: not before expiry; after it, the fee goes back to the opener, whoever calls.
    function test_f_refund() public {
        uint256 id = _open(HOUSEHOLD);
        uint40 expiry = watch.getWatch(id).expiry;

        vm.expectRevert(BhavWatch.NotExpired.selector);
        watch.refund(id);
        vm.warp(expiry);
        vm.expectRevert(BhavWatch.NotExpired.selector);
        watch.refund(id);

        vm.warp(uint256(expiry) + 1);
        vm.expectEmit(true, true, false, true, address(watch));
        emit BhavWatch.Refunded(id, HOUSEHOLD, FEE);
        vm.prank(makeAddr("stranger"));
        watch.refund(id);

        assertEq(USDT.balanceOf(HOUSEHOLD), 1_000_000);
        assertEq(USDT.balanceOf(address(watch)), 0);
        assertEq(USDT.balanceOf(payee), 0);
        assertEq(watch.openCount(h1), 0);
        assertEq(uint8(watch.getWatch(id).status), uint8(BhavWatch.Status.Refunded));
    }

    // (g) expiry bounds: in the past, beyond maxDuration, beyond the agent's proof expiry.
    function test_g_expiryBounds() public {
        vm.startPrank(OTHER);
        vm.expectRevert(BhavWatch.BadExpiry.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp));
        vm.expectRevert(BhavWatch.BadExpiry.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + MAX_DURATION + 1));
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + MAX_DURATION));
        vm.stopPrank();
    }

    function test_g_expiryBeyondProofExpiryIsStale() public {
        uint256 proofEnd = REGISTRY.proofExpiresAt(248);
        assertGt(proofEnd, block.timestamp + MAX_DURATION); // live proof has ~a year left
        vm.warp(proofEnd - 1 days);
        assertTrue(REGISTRY.isProofFresh(248));

        vm.startPrank(OTHER);
        vm.expectRevert(BhavWatch.StaleProof.selector);
        watch.open("eggs 30", 800, 1, uint40(proofEnd + 1));
        watch.open("eggs 30", 800, 1, uint40(proofEnd)); // up to the proof's last second is fine
        vm.stopPrank();

        // Once the proof itself has expired, the registry says not fresh and open is refused.
        vm.warp(proofEnd + 1);
        assertFalse(REGISTRY.isProofFresh(248));
        assertTrue(REGISTRY.isVerifiedAgent(_key(OTHER))); // the reason isProofFresh is required
        vm.prank(OTHER);
        vm.expectRevert(BhavWatch.StaleProof.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
    }

    /// The exact constructor values contracts/script/deploy.mjs uses deploy and work on the fork.
    function test_productionConstructorValues() public {
        BhavWatch prod = new BhavWatch(address(REGISTRY), address(USDT), BHAV, BHAV, 20_000, 3, 7 days);
        assertEq(address(prod.registry()), address(REGISTRY));
        assertEq(address(prod.token()), address(USDT));
        assertEq(prod.attester(), BHAV);
        assertEq(prod.payee(), BHAV);
        assertEq(prod.fee(), 20_000);
        assertEq(prod.maxOpenPerHuman(), 3);
        assertEq(prod.maxDuration(), 7 days);
        (, string memory name, string memory version, uint256 chainId, address verifying,,) =
            prod.eip712Domain();
        assertEq(name, "BhavWatch");
        assertEq(version, "1");
        assertEq(chainId, 42220);
        assertEq(verifying, address(prod));

        vm.prank(HOUSEHOLD);
        USDT.approve(address(prod), 20_000);
        vm.prank(HOUSEHOLD);
        uint256 id = prod.open("eggs 30", 800, 1, uint40(block.timestamp + 7 days));
        assertEq(id, 1);
        assertEq(USDT.balanceOf(address(prod)), 20_000);
    }

    /// Only successful calls, for `forge test --match-test test_gasSuccessPaths --isolate --gas-report`.
    function test_gasSuccessPaths() public {
        uint256 a = _open(OTHER); // first watch of this human
        uint256 b = _open(OTHER); // second
        vm.warp(block.timestamp + 1);
        uint40 seen = uint40(block.timestamp);
        bytes memory sig = _sign(a, 790, seen, "zepto", "zepto:eggs-30-farm");
        watch.fill(a, 790, seen, "zepto", "zepto:eggs-30-farm", sig); // payee balance 0 -> fee
        vm.warp(uint256(watch.getWatch(b).expiry) + 1);
        watch.refund(b);
    }

    function test_liveProviderIsSelf() public view {
        address p = REGISTRY.selfProofProvider();
        assertTrue(p != address(0));
        assertEq(REGISTRY.getProofProvider(211), p);
        assertEq(REGISTRY.getProofProvider(212), p);
        assertEq(REGISTRY.getProofProvider(248), p);
    }

    function test_noApprovalOrBalance() public {
        vm.prank(OTHER);
        USDT.approve(address(watch), 0);
        vm.prank(OTHER);
        vm.expectRevert();
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
        assertEq(watch.openCount(h2), 0);
    }
}
