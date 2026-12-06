# BhavWatch

A "no hit, no fee" grocery limit order, gated by [Self Agent ID](https://docs.self.xyz/docs/agent-id/overview/) **on chain**.

An agent with a real human behind it locks a small fee (0.02 USD₮) on a price watch, for example "eggs 30" at
₹8.00 or less per piece, for up to 7 days. If Bhav sees the target met before expiry, it submits a signed price
attestation and receives the fee. If not, anyone can send the fee back to the opener after expiry. Each human may
hold at most 3 open watches at once, shared across all of that human's agents, and the contract enforces it.

Refundable watches are only affordable because Self caps them per person: without the cap, one person with
many wallets could tie up Bhav's checking for free.

`src/BhavWatch.sol` · no owner, no admin, no pause, no upgrade; every parameter is immutable.

## The checks

**`open(item, targetPaise, unit, expiry)`**, called by the agent's own EOA (`agentKey = bytes32(uint256(uint160(msg.sender)))`),
in this order:

| # | Check | Error |
|---|---|---|
| 1 | `getAgentId(key) != 0` and `isVerifiedAgent(key)` | `NotHumanBacked` |
| 2 | `getProofProvider(id) == selfProofProvider()` (and not zero) | `NotFromSelf` |
| 3 | `isProofFresh(id)` and `expiry <= proofExpiresAt(id)` (`isVerifiedAgent` ignores expiry) | `StaleProof` |
| 4 | `now < expiry <= now + maxDuration` | `BadExpiry` |
| 5 | `targetPaise > 0` | `BadTarget` |
| 6 | `item` is 2..60 bytes | `BadItem` |
| 7 | `unit` is 0 (per kg/litre), 1 (per piece) or 2 (per pack) | `BadUnit` |
| 8 | `getHumanNullifier(id) != 0` | `NotHumanBacked` |
| 9 | `openCount[nullifier] < maxOpenPerHuman` | `HumanCapReached` |
| 10 | the contract received exactly `fee` (refuses fee-on-transfer tokens) | `FeeNotReceived` |

It stores opener, agentId, nullifier, `keccak256(item)`, target, unit, openedAt, expiry; then pulls `fee` with
`safeTransferFrom` and emits `Opened`.

**`fill(id, pricePaise, observedAt, store, sku, signature)`**, callable by anyone: the watch is `Open`
(`NotOpen`); `openedAt <= observedAt <= min(now, expiry)` (`BadObservation`); `pricePaise <= target`
(`PriceAboveTarget`); the signature is the attester's EIP-712 signature (`BadSignature`) over

```
PriceAttestation(uint256 watchId,bytes32 itemHash,uint32 pricePaise,uint8 unit,uint40 observedAt,bytes32 storeHash,bytes32 skuHash)
domain: name "BhavWatch", version "1", chainId, verifyingContract
```

`storeHash`/`skuHash` are `keccak256` of the strings. Recovery uses OpenZeppelin `ECDSA.tryRecover`, which refuses
high-s (malleable) signatures, `v` other than 27/28 and any length but 65. Then status `Filled`, the human's
count goes down, and the fee goes to `payee`.

**`refund(id)`**, callable by anyone: `Open` (`NotOpen`) and `now > expiry` (`NotExpired`); status `Refunded`,
count down, fee back to the opener.

State changes always happen before the token transfer, and the three functions also carry OpenZeppelin's
transient-storage `nonReentrant`.

Views: `watches(id)` (flat tuple), `getWatch(id)` (struct), `openCount(nullifier)`, `nextId`, `hashAttestation(...)`
(the digest to sign), `DOMAIN_SEPARATOR()`, `eip712Domain()`, and every constructor value.

### Things to know

- A watch can be filled after its expiry as long as `observedAt <= expiry` and nobody has refunded it yet: Bhav
  saw the hit in time. Whoever comes first (a late fill or a refund) settles it.
- USD₮ has a blocklist. If the opener is blocked later, their refund reverts and the fee stays in the contract; if
  `payee` is blocked, fills revert until the watch can be refunded. Nothing else is affected.
- The attester key is the trust point for fills: whoever holds it can claim any open watch whose target looks met.
  It cannot touch refunds, other people's money, or the cap.

## Deploy values

| Parameter | Value |
|---|---|
| registry | `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944` (Self Agent ID, Celo mainnet) |
| token | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` (USD₮, 6 decimals) |
| attester, payee | `0x33A80697Ac038279ca8d70F4c2Cef82672683b9F` (Bhav, Self agent #211) |
| fee | `20000` (0.02 USD₮) |
| maxOpenPerHuman | `3` |
| maxDuration | `604800` (7 days) |

Compiled with solc 0.8.28, `evm_version = cancun` (Celo mainnet runs Cancun: `TLOAD`/`MCOPY` checked live),
optimizer 200 runs. Runtime size 8,141 bytes, initcode 9,721 bytes.

```sh
cd contracts && forge build
node contracts/script/deploy.mjs                                   # dry run, reads no key
BHAV_ENV_FILE=/path/to/bhav.env node contracts/script/deploy.mjs --yes
```

The script prints the `forge verify-contract` commands (Sourcify and Blockscout) with the encoded constructor
arguments. It adds no attribution suffix to the creation transaction.

## Tests

Needs Foundry (`forge`, `anvil`) on `PATH` and Node 22+.

```sh
npm run contracts:build    # forge build --sizes
npm run contracts:test     # forge test -vv, then the Node test against a local anvil
```

- `test/BhavWatch.fork.t.sol` (13): forks Celo mainnet at block 84,662,935 (RPC from `CELO_RPC_URL`, default
  `https://forno.celo.org`; `https://celo.drpc.org` works too) and runs against the **live** registry and USD₮ with
  live agents 211 and 212 (one human) and 248 (another human): unregistered address refused; 212 opens 3, then 211
  hits the cap and 248 does not; a fill pays the payee exactly the fee and lets 211 open again; bad signer, price
  above target, observation before opening / in the future / after expiry, double fill, fill after refund all revert;
  refund only after expiry, back to the opener; expiry beyond 7 days or beyond the proof's expiry refused, and a
  really expired proof refused although `isVerifiedAgent` still says true; the production constructor values; a gas run of the success paths.
- `test/BhavWatch.unit.t.sol` (20): a mock registry for what the live chain cannot show on demand: stale proof,
  another provider, unverified agent, zero nullifier, input bounds, constructor checks, fee-on-transfer token,
  malleable/short signatures, a signature replayed on a second deployment, and two fuzz tests of the fill rules.
- `node-test/watch-chain.test.mjs` (2): deploys on a local anvil and proves that `src/watch-chain.mjs`'s viem
  digest equals `hashAttestation()`, that an `attest()` signature fills a watch, that a wrong-chain signature is
  refused, and that `readWatch`/`listOpen` follow the status.

## Gas

From `forge test --match-test test_gasSuccessPaths --isolate --gas-report` (each call as its own transaction,
21,000 intrinsic included, on the Celo fork with the live registry and USD₮):

| Call | Gas |
|---|---|
| `open`, first watch of a human (and the contract's first USD₮) | 250,759 |
| `open`, a later watch | 216,559 |
| `fill` (payee's USD₮ balance starting at zero) | 94,032 |
| `refund` | 52,223 |

`open` is mostly five new storage slots for the watch, seven registry reads and the token pull.
Sizes (`forge build --sizes`): runtime 8,141 bytes, initcode 9,721 bytes.

## Server helpers

`src/watch-chain.mjs` (viem only): `attest(fields, account, opts)` signs a `PriceAttestation`,
`readWatch(id)` and `listOpen({ fromBlock })` read the chain. Set `BHAV_WATCH_ADDRESS` (and optionally
`BHAV_WATCH_RPC`, `BHAV_WATCH_CHAIN_ID`) or pass `{ address, chainId, rpcUrl }`.

## Dependencies

Vendored in `lib/` (no submodules), trimmed to the files the build uses: OpenZeppelin Contracts v5.4.0 and
forge-std v1.10.0. See `lib/VENDORED.md`.
