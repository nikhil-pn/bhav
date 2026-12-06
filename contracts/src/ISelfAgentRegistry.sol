// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice The read-only subset of the Self Agent ID registry (SelfAgentRegistry, a UUPS proxy) that
///         BhavWatch uses. Signatures match REGISTRY_ABI in the npm package selfxyz agent-sdk 0.3.x and were checked
///         against the live proxy on Celo mainnet (0xaC3DF9ABf80d0F5c020C06B04Cced27763355944).
interface ISelfAgentRegistry {
    /// @return The agent id for a registry key, 0 if none. An EOA's key is bytes32(uint256(uint160(addr))).
    function getAgentId(bytes32 agentPubKey) external view returns (uint256);

    /// @dev True when the agent has a human proof. Does NOT look at expiry: pair it with isProofFresh.
    function isVerifiedAgent(bytes32 agentPubKey) external view returns (bool);

    function hasHumanProof(uint256 agentId) external view returns (bool);

    /// @dev False once block.timestamp passes proofExpiresAt, without any transaction.
    function isProofFresh(uint256 agentId) external view returns (bool);

    /// @dev min(document expiry, registration time + maxProofAge), unix seconds.
    function proofExpiresAt(uint256 agentId) external view returns (uint256);

    /// @dev Same human + same scope always gives the same nullifier, across all of that human's agents.
    function getHumanNullifier(uint256 agentId) external view returns (uint256);

    function getProofProvider(uint256 agentId) external view returns (address);

    function selfProofProvider() external view returns (address);

    function sameHuman(uint256 agentIdA, uint256 agentIdB) external view returns (bool);
}
