// BhavWatch on chain: sign price attestations and read watches (contracts/src/BhavWatch.sol).
//
// attest() builds the exact EIP-712 PriceAttestation the contract recovers in fill(); a node test
// (contracts/node-test/watch-chain.test.mjs) checks it against hashAttestation() and a real fill()
// on a local anvil deployment. Only viem is used. Nothing here sends a transaction.
import { createPublicClient, http, keccak256, parseAbi, parseAbiItem, stringToBytes, getAddress } from 'viem';
import { celo } from 'viem/chains';

export const UNITS = Object.freeze({ perKgOrLitre: 0, perPiece: 1, perPack: 2 });
export const STATUS = Object.freeze(['none', 'open', 'filled', 'refunded']);

export const BHAV_WATCH_ABI = parseAbi([
  'struct Watch { address opener; uint40 openedAt; uint40 expiry; uint8 unit; uint8 status; uint256 agentId; uint256 nullifier; bytes32 itemHash; uint32 targetPaise; }',
  'function open(string item, uint32 targetPaise, uint8 unit, uint40 expiry) returns (uint256 id)',
  'function fill(uint256 id, uint32 pricePaise, uint40 observedAt, string store, string sku, bytes signature)',
  'function refund(uint256 id)',
  'function getWatch(uint256 id) view returns (Watch)',
  'function openCount(uint256 nullifier) view returns (uint256)',
  'function nextId() view returns (uint256)',
  'function fee() view returns (uint256)',
  'function attester() view returns (address)',
  'function payee() view returns (address)',
  'function token() view returns (address)',
  'function registry() view returns (address)',
  'function maxOpenPerHuman() view returns (uint8)',
  'function maxDuration() view returns (uint40)',
  'function hashAttestation(uint256 watchId, bytes32 itemHash, uint32 pricePaise, uint8 unit, uint40 observedAt, bytes32 storeHash, bytes32 skuHash) view returns (bytes32)',
  'function DOMAIN_SEPARATOR() view returns (bytes32)',
  'event Opened(uint256 indexed id, uint256 indexed agentId, uint256 indexed nullifier, address opener, string item, uint32 targetPaise, uint8 unit, uint40 expiry)',
  'event Filled(uint256 indexed id, uint32 pricePaise, string store, string sku, uint40 observedAt)',
  'event Refunded(uint256 indexed id, address indexed opener, uint256 amount)',
  'error NotHumanBacked()',
  'error NotFromSelf()',
  'error StaleProof()',
  'error BadExpiry()',
  'error BadTarget()',
  'error BadItem()',
  'error BadUnit()',
  'error HumanCapReached()',
  'error FeeNotReceived()',
  'error NotOpen()',
  'error BadSignature()',
  'error PriceAboveTarget()',
  'error BadObservation()',
  'error NotExpired()',
]);

const OPENED = parseAbiItem(
  'event Opened(uint256 indexed id, uint256 indexed agentId, uint256 indexed nullifier, address opener, string item, uint32 targetPaise, uint8 unit, uint40 expiry)',
);

export const PRICE_ATTESTATION_TYPES = Object.freeze({
  PriceAttestation: [
    { name: 'watchId', type: 'uint256' },
    { name: 'itemHash', type: 'bytes32' },
    { name: 'pricePaise', type: 'uint32' },
    { name: 'unit', type: 'uint8' },
    { name: 'observedAt', type: 'uint40' },
    { name: 'storeHash', type: 'bytes32' },
    { name: 'skuHash', type: 'bytes32' },
  ],
});

/** keccak256 of the UTF-8 bytes, as the contract's keccak256(bytes(s)). */
export const hashText = (s) => keccak256(stringToBytes(String(s)));

function config(opts = {}) {
  const address = opts.address ?? process.env.BHAV_WATCH_ADDRESS;
  if (!address) throw new Error('BhavWatch address missing: pass { address } or set BHAV_WATCH_ADDRESS');
  return {
    address: getAddress(address),
    chainId: Number(opts.chainId ?? process.env.BHAV_WATCH_CHAIN_ID ?? celo.id),
    rpcUrl: opts.rpcUrl ?? process.env.BHAV_WATCH_RPC ?? 'https://forno.celo.org',
  };
}

function client(opts) {
  if (opts.client) return opts.client;
  const { rpcUrl, chainId } = config(opts);
  return createPublicClient({ chain: chainId === celo.id ? celo : undefined, transport: http(rpcUrl) });
}

function u(name, v, bits) {
  const n = BigInt(v);
  if (n < 0n || n >= 1n << BigInt(bits)) throw new Error(`${name} out of range for uint${bits}: ${v}`);
  return n;
}

/** The EIP-712 typed data for one attestation (also handy for viem's hashTypedData). */
export function attestationTypedData({ id, itemHash, item, pricePaise, unit, observedAt, store, sku }, opts = {}) {
  const { address, chainId } = config(opts);
  if (itemHash == null && item == null) throw new Error('pass itemHash or item');
  const ih = itemHash ?? hashText(item);
  if (!/^0x[0-9a-fA-F]{64}$/.test(ih)) throw new Error('itemHash must be 32 bytes hex');
  if (store == null || sku == null) throw new Error('store and sku are required');
  return {
    domain: { name: 'BhavWatch', version: '1', chainId, verifyingContract: address },
    types: PRICE_ATTESTATION_TYPES,
    primaryType: 'PriceAttestation',
    message: {
      watchId: u('id', id, 256),
      itemHash: ih,
      pricePaise: Number(u('pricePaise', pricePaise, 32)),
      unit: Number(u('unit', unit, 8)),
      observedAt: Number(u('observedAt', observedAt, 40)),
      storeHash: hashText(store),
      skuHash: hashText(sku),
    },
  };
}

/**
 * Sign a PriceAttestation for fill(). `account` is a viem Account (e.g. privateKeyToAccount) whose
 * address is the contract's attester. Returns the 65-byte signature hex.
 * opts: { address, chainId } (defaults: env BHAV_WATCH_ADDRESS, Celo mainnet 42220).
 * Field `unit` and `itemHash` must equal the watch's stored values (see readWatch).
 */
export async function attest(fields, account, opts = {}) {
  if (!account?.signTypedData) throw new Error('attest needs a viem account that can signTypedData');
  return account.signTypedData(attestationTypedData(fields, opts));
}

/** One watch, decoded. Returns null for an id that was never opened. */
export async function readWatch(id, opts = {}) {
  const { address } = config(opts);
  const w = await client(opts).readContract({ address, abi: BHAV_WATCH_ABI, functionName: 'getWatch', args: [BigInt(id)] });
  if (w.status === 0) return null;
  return {
    id: BigInt(id),
    opener: w.opener,
    openedAt: Number(w.openedAt),
    expiry: Number(w.expiry),
    unit: w.unit,
    status: STATUS[w.status],
    agentId: w.agentId,
    nullifier: w.nullifier,
    itemHash: w.itemHash,
    targetPaise: w.targetPaise,
  };
}

/**
 * Watches that are still open, from Opened events joined with their current on-chain status.
 * opts: { fromBlock (the deploy block; default 0n), toBlock, step (blocks per getLogs, default 50_000) }.
 * getLogs ranges are walked in chunks and halved on RPC range errors.
 */
export async function listOpen(opts = {}) {
  const { address } = config(opts);
  const c = client(opts);
  const toBlock = opts.toBlock ?? (await c.getBlockNumber());
  let from = BigInt(opts.fromBlock ?? 0n);
  let step = BigInt(opts.step ?? 50_000);
  const opened = [];
  while (from <= toBlock) {
    const to = from + step - 1n > toBlock ? toBlock : from + step - 1n;
    let logs;
    try {
      logs = await c.getLogs({ address, event: OPENED, fromBlock: from, toBlock: to });
    } catch (e) {
      if (step <= 1n) throw e;
      step /= 2n;
      continue;
    }
    opened.push(...logs);
    from = to + 1n;
  }
  const out = [];
  for (const log of opened) {
    const w = await readWatch(log.args.id, { ...opts, client: c });
    if (w?.status === 'open') out.push({ ...w, item: log.args.item, txHash: log.transactionHash, blockNumber: log.blockNumber });
  }
  return out;
}
