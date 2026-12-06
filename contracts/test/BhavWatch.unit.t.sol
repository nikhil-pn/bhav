// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {BhavWatch} from "../src/BhavWatch.sol";
import {MockRegistry, MockToken, FeeOnTransferToken} from "./mocks/Mocks.sol";

/// @notice Local tests with a mock registry: the registry states that the live chain cannot produce on
///         demand (stale proof, other provider, zero nullifier) plus constructor and input checks.
contract BhavWatchUnitTest is Test {
    uint256 constant FEE = 20_000;
    uint8 constant MAX_OPEN = 3;
    uint40 constant MAX_DURATION = 7 days;
    uint256 constant ATTESTER_PK = 0xA11CE;

    address selfProvider = makeAddr("selfProvider");
    address otherProvider = makeAddr("otherProvider");
    address payee = makeAddr("payee");
    address alice = makeAddr("alice"); // agent 1, human A
    address alice2 = makeAddr("alice2"); // agent 2, human A
    address bob = makeAddr("bob"); // agent 3, human B
    address attester;

    MockRegistry reg;
    MockToken usdt;
    BhavWatch watch;

    function setUp() public {
        vm.warp(1_800_000_000);
        attester = vm.addr(ATTESTER_PK);
        reg = new MockRegistry(selfProvider);
        usdt = new MockToken();
        watch = new BhavWatch(address(reg), address(usdt), attester, payee, FEE, MAX_OPEN, MAX_DURATION);
        _agent(alice, 1, 111);
        _agent(alice2, 2, 111);
        _agent(bob, 3, 222);
    }

    function _agent(address a, uint256 id, uint256 nullifier) internal {
        reg.setAgent(
            a,
            id,
            MockRegistry.Agent({
                verified: true,
                fresh: true,
                expiresAt: block.timestamp + 365 days,
                nullifier: nullifier,
                provider: selfProvider
            })
        );
        usdt.mint(a, 1_000_000);
        vm.prank(a);
        usdt.approve(address(watch), type(uint256).max);
    }

    function _open(address a) internal returns (uint256) {
        vm.prank(a);
        return watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
    }

    function _sign(uint256 id, uint32 price, uint40 observedAt, string memory store, string memory sku)
        internal
        view
        returns (bytes memory)
    {
        (,,,,,,, bytes32 itemHash,) = watch.watches(id);
        (,,, uint8 unit,,,,,) = watch.watches(id);
        bytes32 digest = watch.hashAttestation(
            id, itemHash, price, unit, observedAt, keccak256(bytes(store)), keccak256(bytes(sku))
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ATTESTER_PK, digest);
        return abi.encodePacked(r, s, v);
    }

    // ------------------------------------------------------------ required: stale proof, provider

    function test_StaleProof_whenNotFresh() public {
        reg.setFresh(1, false);
        vm.prank(alice);
        vm.expectRevert(BhavWatch.StaleProof.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
    }

    function test_StaleProof_whenExpiryAfterProofExpiry() public {
        reg.setAgent(alice, 1, MockRegistry.Agent(true, true, block.timestamp + 1 hours, 111, selfProvider));
        vm.prank(alice);
        vm.expectRevert(BhavWatch.StaleProof.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 2 hours));
        // Exactly at proof expiry is allowed.
        vm.prank(alice);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 hours));
    }

    function test_NotFromSelf_otherProvider() public {
        reg.setAgent(alice, 1, MockRegistry.Agent(true, true, block.timestamp + 365 days, 111, otherProvider));
        vm.prank(alice);
        vm.expectRevert(BhavWatch.NotFromSelf.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
    }

    function test_NotFromSelf_zeroProviderEvenIfRegistryZero() public {
        reg.setSelfProvider(address(0));
        reg.setAgent(alice, 1, MockRegistry.Agent(true, true, block.timestamp + 365 days, 111, address(0)));
        vm.prank(alice);
        vm.expectRevert(BhavWatch.NotFromSelf.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
    }

    // ------------------------------------------------------------ human backing

    function test_NotHumanBacked_unregistered() public {
        vm.prank(makeAddr("nobody"));
        vm.expectRevert(BhavWatch.NotHumanBacked.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
    }

    function test_NotHumanBacked_registeredButNotVerified() public {
        reg.setAgent(alice, 1, MockRegistry.Agent(false, true, block.timestamp + 365 days, 111, selfProvider));
        vm.prank(alice);
        vm.expectRevert(BhavWatch.NotHumanBacked.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
    }

    function test_NotHumanBacked_zeroNullifier() public {
        reg.setAgent(alice, 1, MockRegistry.Agent(true, true, block.timestamp + 365 days, 0, selfProvider));
        vm.prank(alice);
        vm.expectRevert(BhavWatch.NotHumanBacked.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
    }

    // ------------------------------------------------------------ inputs

    function test_inputs() public {
        uint40 exp = uint40(block.timestamp + 1 days);
        vm.startPrank(alice);
        vm.expectRevert(BhavWatch.BadTarget.selector);
        watch.open("eggs 30", 0, 1, exp);
        vm.expectRevert(BhavWatch.BadItem.selector);
        watch.open("e", 800, 1, exp);
        vm.expectRevert(BhavWatch.BadItem.selector);
        watch.open("", 800, 1, exp);
        vm.expectRevert(BhavWatch.BadItem.selector);
        watch.open(string(new bytes(61)), 800, 1, exp);
        vm.expectRevert(BhavWatch.BadUnit.selector);
        watch.open("eggs 30", 800, 3, exp);
        vm.expectRevert(BhavWatch.BadExpiry.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp));
        vm.expectRevert(BhavWatch.BadExpiry.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + MAX_DURATION + 1));
        // Boundaries that are allowed.
        watch.open("ab", 800, 0, uint40(block.timestamp + 1));
        watch.open(string(new bytes(60)), 800, 2, uint40(block.timestamp + MAX_DURATION));
        vm.stopPrank();
    }

    function test_noApprovalReverts_noStateLeft() public {
        address carol = makeAddr("carol");
        reg.setAgent(carol, 9, MockRegistry.Agent(true, true, block.timestamp + 365 days, 999, selfProvider));
        vm.prank(carol);
        vm.expectRevert();
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
        assertEq(watch.openCount(999), 0);
        assertEq(watch.nextId(), 1);
    }

    function test_feeOnTransferTokenRefused() public {
        FeeOnTransferToken tax = new FeeOnTransferToken();
        BhavWatch w2 = new BhavWatch(address(reg), address(tax), attester, payee, FEE, MAX_OPEN, MAX_DURATION);
        tax.mint(alice, 1_000_000);
        vm.startPrank(alice);
        tax.approve(address(w2), type(uint256).max);
        vm.expectRevert(BhavWatch.FeeNotReceived.selector);
        w2.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
        vm.stopPrank();
    }

    // ------------------------------------------------------------ constructor

    function test_constructorChecks() public {
        vm.expectRevert(BhavWatch.ZeroAddress.selector);
        new BhavWatch(address(0), address(usdt), attester, payee, FEE, MAX_OPEN, MAX_DURATION);
        vm.expectRevert(BhavWatch.ZeroAddress.selector);
        new BhavWatch(address(reg), address(usdt), address(0), payee, FEE, MAX_OPEN, MAX_DURATION);
        vm.expectRevert(BhavWatch.ZeroAddress.selector);
        new BhavWatch(address(reg), address(usdt), attester, address(0), FEE, MAX_OPEN, MAX_DURATION);
        vm.expectRevert(BhavWatch.BadConfig.selector);
        new BhavWatch(makeAddr("eoa"), address(usdt), attester, payee, FEE, MAX_OPEN, MAX_DURATION);
        vm.expectRevert(BhavWatch.BadConfig.selector);
        new BhavWatch(address(reg), address(usdt), attester, payee, 0, MAX_OPEN, MAX_DURATION);
        vm.expectRevert(BhavWatch.BadConfig.selector);
        new BhavWatch(address(reg), address(usdt), attester, payee, FEE, 0, MAX_DURATION);
        vm.expectRevert(BhavWatch.BadConfig.selector);
        new BhavWatch(address(reg), address(usdt), attester, payee, FEE, MAX_OPEN, 0);
    }

    // ------------------------------------------------------------ cap, fill, refund on the mock

    function test_capSharedAcrossAgentsOfOneHuman() public {
        _open(alice);
        _open(alice2);
        _open(alice);
        vm.prank(alice2);
        vm.expectRevert(BhavWatch.HumanCapReached.selector);
        watch.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
        _open(bob);
        assertEq(watch.openCount(111), 3);
        assertEq(watch.openCount(222), 1);
        assertEq(usdt.balanceOf(address(watch)), 4 * FEE);
    }

    function test_signatureForOneDeploymentFailsOnAnother() public {
        BhavWatch w2 =
            new BhavWatch(address(reg), address(usdt), attester, payee, FEE, MAX_OPEN, MAX_DURATION);
        uint256 id1 = _open(alice);
        vm.prank(alice);
        usdt.approve(address(w2), type(uint256).max);
        vm.prank(alice);
        uint256 id2 = w2.open("eggs 30", 800, 1, uint40(block.timestamp + 1 days));
        assertEq(id1, id2);
        vm.warp(block.timestamp + 60);
        bytes memory sig = _sign(id1, 790, uint40(block.timestamp), "zepto", "sku-1");
        vm.expectRevert(BhavWatch.BadSignature.selector);
        w2.fill(id2, 790, uint40(block.timestamp), "zepto", "sku-1", sig);
        watch.fill(id1, 790, uint40(block.timestamp), "zepto", "sku-1", sig);
    }

    function test_signatureBindsStoreSkuPrice() public {
        uint256 id = _open(alice);
        vm.warp(block.timestamp + 60);
        uint40 t = uint40(block.timestamp);
        bytes memory sig = _sign(id, 790, t, "zepto", "sku-1");
        vm.expectRevert(BhavWatch.BadSignature.selector);
        watch.fill(id, 790, t, "blinkit", "sku-1", sig);
        vm.expectRevert(BhavWatch.BadSignature.selector);
        watch.fill(id, 790, t, "zepto", "sku-2", sig);
        vm.expectRevert(BhavWatch.BadSignature.selector);
        watch.fill(id, 780, t, "zepto", "sku-1", sig);
        vm.expectRevert(BhavWatch.BadSignature.selector);
        watch.fill(id, 790, t - 1, "zepto", "sku-1", sig);
        watch.fill(id, 790, t, "zepto", "sku-1", sig);
    }

    function test_malleableAndMalformedSignaturesRejected() public {
        uint256 id = _open(alice);
        vm.warp(block.timestamp + 60);
        uint40 t = uint40(block.timestamp);
        bytes memory sig = _sign(id, 790, t, "zepto", "sku-1");
        (bytes32 r, bytes32 s, uint8 v) = _split(sig);
        // High-s twin of a valid signature recovers the same signer through raw ecrecover.
        bytes32 sHigh =
            bytes32(0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141 - uint256(s));
        bytes memory twin = abi.encodePacked(r, sHigh, v == 27 ? uint8(28) : uint8(27));
        vm.expectRevert(BhavWatch.BadSignature.selector);
        watch.fill(id, 790, t, "zepto", "sku-1", twin);
        // 64-byte compact form and junk lengths are refused.
        vm.expectRevert(BhavWatch.BadSignature.selector);
        watch.fill(id, 790, t, "zepto", "sku-1", abi.encodePacked(r, s));
        vm.expectRevert(BhavWatch.BadSignature.selector);
        watch.fill(id, 790, t, "zepto", "sku-1", "");
        vm.expectRevert(BhavWatch.BadSignature.selector);
        watch.fill(id, 790, t, "zepto", "sku-1", abi.encodePacked(r, s, uint8(29)));
        watch.fill(id, 790, t, "zepto", "sku-1", sig);
    }

    function test_fillUnknownId() public {
        vm.expectRevert(BhavWatch.NotOpen.selector);
        watch.fill(42, 790, uint40(block.timestamp), "zepto", "sku-1", "");
        vm.expectRevert(BhavWatch.NotOpen.selector);
        watch.refund(42);
    }

    function test_refundAtExactExpiryReverts() public {
        uint256 id = _open(alice);
        (,, uint40 expiry,,,,,,) = watch.watches(id);
        vm.warp(expiry);
        vm.expectRevert(BhavWatch.NotExpired.selector);
        watch.refund(id);
        vm.warp(uint256(expiry) + 1);
        watch.refund(id);
        assertEq(usdt.balanceOf(alice), 1_000_000);
    }

    function test_fillAfterExpiryWithObservationBeforeExpiry() public {
        // Bhav saw the hit in time but submits late: still payable until someone refunds.
        uint256 id = _open(alice);
        (,, uint40 expiry,,,,,,) = watch.watches(id);
        vm.warp(uint256(expiry) + 10);
        bytes memory sig = _sign(id, 800, expiry, "zepto", "sku-1");
        watch.fill(id, 800, expiry, "zepto", "sku-1", sig);
        assertEq(usdt.balanceOf(payee), FEE);
        bytes memory late = _sign(id, 800, expiry + 1, "zepto", "sku-1");
        vm.expectRevert(BhavWatch.NotOpen.selector);
        watch.fill(id, 800, expiry + 1, "zepto", "sku-1", late);
    }

    /// Fuzz: any (price, observedAt) is accepted iff it satisfies every rule, and the money adds up.
    function testFuzz_fillRules(uint32 price, uint40 observedAt, uint32 waitSecs) public {
        uint256 id = _open(alice);
        (, uint40 openedAt, uint40 expiry,,,,,, uint32 target) = watch.watches(id);
        vm.warp(block.timestamp + bound(waitSecs, 0, 3 days));
        bytes memory sig = _sign(id, price, observedAt, "zepto", "sku-1");
        bool ok = observedAt >= openedAt && observedAt <= block.timestamp && observedAt <= expiry
            && price <= target;
        if (!ok) vm.expectRevert();
        watch.fill(id, price, observedAt, "zepto", "sku-1", sig);
        assertEq(usdt.balanceOf(payee), ok ? FEE : 0);
        assertEq(usdt.balanceOf(address(watch)), ok ? 0 : FEE);
        assertEq(watch.openCount(111), ok ? 0 : 1);
    }

    /// Fuzz: every attestation inside the rules is accepted and pays exactly the fee.
    function testFuzz_validFillAlwaysPays(uint32 price, uint256 seenOffset, uint256 waitSecs) public {
        uint256 id = _open(alice);
        (, uint40 openedAt, uint40 expiry,,,,,, uint32 target) = watch.watches(id);
        vm.warp(block.timestamp + bound(waitSecs, 0, 3 days));
        uint256 last = block.timestamp < expiry ? block.timestamp : expiry;
        uint40 seen = uint40(bound(seenOffset, openedAt, last));
        price = uint32(bound(price, 0, target));
        watch.fill(id, price, seen, "zepto", "sku-1", _sign(id, price, seen, "zepto", "sku-1"));
        assertEq(usdt.balanceOf(payee), FEE);
        assertEq(watch.openCount(111), 0);
    }

    function _split(bytes memory sig) internal pure returns (bytes32 r, bytes32 s, uint8 v) {
        assembly {
            r := mload(add(sig, 0x20))
            s := mload(add(sig, 0x40))
            v := byte(0, mload(add(sig, 0x60)))
        }
    }
}
