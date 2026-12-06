// The household buyer agent's HTTP client, shared by src/buyer.mjs and the tests.
// Every request is signed with the agent's Self Agent ID key (proves a human is behind it);
// when Bhav answers 402, it pays the x402 price in USDC on Celo, but never more than its cap
// and never in any other asset or network.
import { SelfAgent } from '@selfxyz/agent-sdk';
import { x402Client, wrapFetchWithPayment } from '@x402/fetch';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import { privateKeyToAccount } from 'viem/accounts';
import { getAddress } from 'viem';
import { NETWORKS } from './app.mjs';

const RPC = { mainnet: 'https://forno.celo.org', testnet: 'https://forno.celo-sepolia.celo-testnet.org' };

/**
 * @param {object} o
 * @param {`0x${string}`} o.privateKey   the agent's key (also its Self Agent ID key)
 * @param {'mainnet'|'testnet'} [o.net]  payment network (default mainnet)
 * @param {boolean} [o.withSelf]        sign requests with Self Agent ID (default true; false = show the refusal)
 * @param {string|number} [o.maxPerPayment]  hard cap per answer in USDC base units (default 20000 = $0.02)
 * @param {object} [o.selfOptions]      extra SelfAgent options (tests point it at a local registry)
 * @param {string} [o.rpcUrl]           RPC for the payment scheme
 * @param {typeof fetch} [o.fetchImpl]
 */
export function createBuyerFetch(o) {
  const net = o.net === 'testnet' ? 'testnet' : 'mainnet';
  const caip = NETWORKS[net].caip;
  // Pay in one stablecoin only: o.token (USDC | USDT), default USDC. pickToken() chooses the one the agent holds.
  const token = (o.token || 'USDC').toUpperCase();
  const asset = getAddress(token === 'USDT' && NETWORKS[net].usdt ? NETWORKS[net].usdt : NETWORKS[net].usdc);
  const baseFetch = o.fetchImpl ?? fetch;
  const withSelf = o.withSelf !== false;

  // 1. Identity: Self Agent ID lives on Celo mainnet (real human proof).
  const self = new SelfAgent({ privateKey: o.privateKey, network: 'mainnet', ...o.selfOptions });
  // Sign every attempt fresh (the x402 retry is a new request with a new timestamp).
  const signedFetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init.method || (typeof input === 'string' ? 'GET' : input.method) || 'GET').toUpperCase();
    const headers = new Headers(init.headers || (typeof input === 'string' ? undefined : input.headers));
    if (withSelf) for (const [k, v] of Object.entries(await self.signRequest(method, url))) headers.set(k, v);
    return baseFetch(url, { ...init, method, headers });
  };

  // 2. Payment: x402, one stablecoin on one network only, with a strict cap.
  // The x402 client always allows its default stablecoins with a $1 cap unless told otherwise, so set BOTH the
  // global USD cap and our asset's atomic cap, and accept only offers in our one chosen asset on our one network.
  const account = privateKeyToAccount(o.privateKey);
  const client = new x402Client();
  const cap = String(o.maxPerPayment ?? 20000);
  client.setSpendControls({ maxAmountPerPayment: `$${Number(cap) / 1e6}`, allowedAssets: [{ network: caip, asset, maxAmountPerPayment: cap }] });
  client.registerPolicy((_v, reqs) => reqs.filter((r) => r.network === caip && getAddress(r.asset) === asset));
  client.register('eip155:*', new ExactEvmScheme(account, { rpcUrl: o.rpcUrl ?? RPC[net] }));

  // 3. Know your seller: identity decides who gets PAID too. Before signing any payment, check on chain that the
  // payee is a Self-verified agent with a fresh proof; otherwise refuse and pay nothing. (o.checkPayee: false skips it.)
  const checked = new Map();
  if (o.checkPayee !== false) {
    client.onBeforePaymentCreation(async ({ selectedRequirements }) => {
      const payTo = getAddress(selectedRequirements.payTo);
      if (!checked.has(payTo)) checked.set(payTo, await payeeIsHumanBacked(payTo, o.registryRpc ?? o.rpcUrl ?? RPC.mainnet).catch((e) => ({ ok: false, reason: `registry unreachable: ${e.shortMessage || e.message}` })));
      const c = checked.get(payTo);
      if (!c.ok) return { abort: true, reason: `payee ${payTo} is not a human-backed agent (${c.reason})` };
    });
  }
  return { fetch: wrapFetchWithPayment(signedFetch, client), address: account.address, token, payeeChecks: checked };
}

const SELF_REGISTRY = '0xaC3DF9ABf80d0F5c020C06B04Cced27763355944';
/** Is this address a Self Agent ID agent with a human proof that is still fresh? (Celo mainnet registry, read-only) */
export async function payeeIsHumanBacked(address, rpcUrl = RPC.mainnet) {
  const { createPublicClient, http, parseAbi, pad } = await import('viem');
  const c = createPublicClient({ transport: http(rpcUrl) });
  const abi = parseAbi([
    'function getAgentId(bytes32 agentKey) view returns (uint256)',
    'function isVerifiedAgent(bytes32 agentKey) view returns (bool)',
    'function isProofFresh(uint256 agentId) view returns (bool)',
  ]);
  const key = pad(address, { size: 32 });
  const agentId = await c.readContract({ address: SELF_REGISTRY, abi, functionName: 'getAgentId', args: [key] });
  if (agentId === 0n) return { ok: false, reason: 'no Self Agent ID' };
  if (!(await c.readContract({ address: SELF_REGISTRY, abi, functionName: 'isVerifiedAgent', args: [key] }))) return { ok: false, reason: 'not verified' };
  if (!(await c.readContract({ address: SELF_REGISTRY, abi, functionName: 'isProofFresh', args: [agentId] }))) return { ok: false, reason: 'proof expired' };
  return { ok: true, agentId: agentId.toString() };
}

/** Which stablecoin to pay with: the first of USDC, USD₮ that holds at least `need` base units (default $0.01). */
export async function pickToken(address, { net = 'mainnet', need = 10000n, rpcUrl } = {}) {
  const { createPublicClient, http, erc20Abi } = await import('viem');
  const c = createPublicClient({ transport: http(rpcUrl ?? RPC[net === 'testnet' ? 'testnet' : 'mainnet']) });
  for (const [token, addr] of [['USDC', NETWORKS[net].usdc], ['USDT', NETWORKS[net].usdt]]) {
    if (!addr) continue;
    const bal = await c.readContract({ address: addr, abi: erc20Abi, functionName: 'balanceOf', args: [address] }).catch(() => 0n);
    if (bal >= need) return token;
  }
  return 'USDC';
}

/** Decode the base64 `payment-response` header x402 returns after settlement. */
export function readReceipt(res) {
  const h = res.headers.get('payment-response');
  return h ? JSON.parse(Buffer.from(h, 'base64').toString()) : undefined;
}
