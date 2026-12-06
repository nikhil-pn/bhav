// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ISelfAgentRegistry} from "../../src/ISelfAgentRegistry.sol";

/// @dev A settable stand-in for the Self Agent ID registry. Each field is set per agent.
contract MockRegistry is ISelfAgentRegistry {
    struct Agent {
        bool verified;
        bool fresh;
        uint256 expiresAt;
        uint256 nullifier;
        address provider;
    }

    address public override selfProofProvider;
    mapping(bytes32 => uint256) public ids;
    mapping(uint256 => Agent) public agents;

    constructor(address selfProvider_) {
        selfProofProvider = selfProvider_;
    }

    function setAgent(address agent, uint256 id, Agent calldata a) external {
        ids[bytes32(uint256(uint160(agent)))] = id;
        agents[id] = a;
    }

    function setFresh(uint256 id, bool fresh) external {
        agents[id].fresh = fresh;
    }

    function setSelfProvider(address p) external {
        selfProofProvider = p;
    }

    function getAgentId(bytes32 key) external view returns (uint256) {
        return ids[key];
    }

    function isVerifiedAgent(bytes32 key) external view returns (bool) {
        return agents[ids[key]].verified;
    }

    function hasHumanProof(uint256 id) external view returns (bool) {
        return agents[id].verified;
    }

    function isProofFresh(uint256 id) external view returns (bool) {
        return agents[id].fresh;
    }

    function proofExpiresAt(uint256 id) external view returns (uint256) {
        return agents[id].expiresAt;
    }

    function getHumanNullifier(uint256 id) external view returns (uint256) {
        return agents[id].nullifier;
    }

    function getProofProvider(uint256 id) external view returns (address) {
        return agents[id].provider;
    }

    function sameHuman(uint256 a, uint256 b) external view returns (bool) {
        return agents[a].nullifier != 0 && agents[a].nullifier == agents[b].nullifier;
    }
}

contract MockToken is ERC20 {
    constructor() ERC20("Mock USDT", "mUSDT") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @dev Burns 1% of every transfer, to prove BhavWatch refuses fee-on-transfer tokens.
contract FeeOnTransferToken is ERC20 {
    constructor() ERC20("Taxed", "TAX") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 tax = value / 100;
            super._update(from, address(0), tax);
            value -= tax;
        }
        super._update(from, to, value);
    }
}
