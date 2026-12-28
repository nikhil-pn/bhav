// Bhav price service: grocery prices for agents that have a real human behind them.
// This file only wires the real parts together; the service itself is src/app.mjs.
//
// Env: X402_API_KEY, X402_NETWORK=testnet|mainnet, BHAV_PAY_TO, PORT, HOST, BHAV_FREE_PER_DAY,
//      BHAV_PRICE_ATOMIC, BHAV_DATA_DIR, BHAV_DEMO_GAP_MS, BHAV_DEMO_PER_DAY, BHAV_PRICES_MODULE.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SelfAgentVerifier } from '@selfxyz/agent-sdk';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { createApp, NETWORKS } from './app.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NET = process.env.X402_NETWORK === 'mainnet' ? 'mainnet' : 'testnet';
// Starts without secrets: the gate, free answers, the website demo, stats and the 402 price terms all work.
// Only settling a paid answer needs the facilitator key (X402_API_KEY). BHAV_PAY_TO is public: it defaults
// to Bhav's own agent wallet.
const PAY_TO = process.env.BHAV_PAY_TO || '0x33A80697Ac038279ca8d70F4c2Cef82672683b9F';
if (!process.env.X402_API_KEY) console.warn('X402_API_KEY not set: free answers and the gate work; paid answers cannot settle until it is set.');

// Humans are proven on Celo mainnet (real passports / Aadhaar), and payments settle on Celo mainnet.
// sybilLimit(10): accept up to 10 agents per person, so a household can run several agents; the free
// allowance is still ONE per person, because it is keyed on the Self nullifier (HumanMeter, src/app.mjs).
// includeCredentials(): read the human's disclosed age and nationality (src/app.mjs uses only those two).
const verifier = SelfAgentVerifier.create().network('mainnet').sybilLimit(10).includeCredentials().build();

const facilitator = new HTTPFacilitatorClient({
  url: NETWORKS[NET].facilitator,
  createAuthHeaders: async () => {
    const h = process.env.X402_API_KEY ? { 'X-API-Key': process.env.X402_API_KEY } : {};
    return { verify: h, settle: h, supported: h };
  },
});

let pricesMod;
async function quote(q) {
  pricesMod ||= await import(process.env.BHAV_PRICES_MODULE || './prices/index.mjs');
  return pricesMod.quote(q);
}

// Bhav's reputation on the ERC-8004 Reputation Registry (Celo mainnet), read-only.
// getSummary needs the list of clients (ERC-8004 v2 asks callers to choose whose feedback to trust).
const REPUTATION_REGISTRY = '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63';
const AGENT_ID = BigInt(process.env.BHAV_AGENT_ID || 10088);
async function reputation() {
  const { createPublicClient, http, parseAbi } = await import('viem');
  const { celo } = await import('viem/chains');
  const c = createPublicClient({ chain: celo, transport: http('https://forno.celo.org') });
  const abi = parseAbi([
    'function getClients(uint256 agentId) view returns (address[])',
    'function getSummary(uint256 agentId, address[] clientAddresses, string tag1, string tag2) view returns (uint64 count, int128 summaryValue, uint8 summaryValueDecimals)',
  ]);
  const clients = await c.readContract({ address: REPUTATION_REGISTRY, abi, functionName: 'getClients', args: [AGENT_ID] });
  if (!clients.length) return { agentId: Number(AGENT_ID), registry: REPUTATION_REGISTRY, count: 0, clients: 0, average: null };
  const [count, value, decimals] = await c.readContract({ address: REPUTATION_REGISTRY, abi, functionName: 'getSummary', args: [AGENT_ID, clients, '', ''] });
  return { agentId: Number(AGENT_ID), registry: REPUTATION_REGISTRY, count: Number(count), clients: clients.length,
    average: Number(value) / 10 ** Number(decimals), scale: '0-100' };
}

const PUBLIC_URL = process.env.BHAV_PUBLIC_URL || 'https://devbox.tail84790b.ts.net';
const app = createApp({
  net: NET,
  payTo: PAY_TO,
  verifier,
  facilitator,
  quote,
  dataDir: process.env.BHAV_DATA_DIR || join(ROOT, '.data'),
  priceAtomic: process.env.BHAV_PRICE_ATOMIC,
  freePerDay: process.env.BHAV_FREE_PER_DAY,
  householdFreePerDay: process.env.BHAV_HOUSEHOLD_FREE_PER_DAY ?? 5,
  demoGapMs: process.env.BHAV_DEMO_GAP_MS,
  demoPerDay: process.env.BHAV_DEMO_PER_DAY,
  reputation: NET === 'mainnet' ? reputation : undefined,
  // The builder's own person (Self agents #211 and #212 share this nullifier): stats count it as "team", apart from outside use.
  teamHumans: (process.env.BHAV_TEAM_HUMANS || '192698748124').split(',').map((s) => s.trim()).filter(Boolean),
  savings: (() => { try { return JSON.parse(readFileSync(join(ROOT, 'data', 'savings.json'), 'utf8')); } catch { return undefined; } })(),
  card: {
    publicUrl: PUBLIC_URL, site: 'https://bhav.exprmnts.fun', repo: 'https://github.com/nikhil-pn/bhav',
    erc8004: { agentId: Number(AGENT_ID), registry: 'eip155:42220:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432' },
    selfAgentId: Number(process.env.BHAV_SELF_AGENT_ID || 211),
  },
});

const port = Number(process.env.PORT || 3420);
app.listen(port, process.env.HOST || '127.0.0.1', () => {
  console.log(`bhav on :${port} · x402 ${NET} (${NETWORKS[NET].caip}) · payTo ${PAY_TO} · ${process.env.BHAV_FREE_PER_DAY || 3} free/human/day`);
});

// Background jobs (off with BHAV_JOBS=0, e.g. in CI):
// - price watches are checked every 30 min;
// - a few everyday items are looked up every 15 min so agents asking for them get an answer in about a second
//   (the store answers stay cached for BHAV_PRICE_CACHE_MS, 20 min in the service unit). Gentle on purpose:
//   one item at a time, a handful of items, the stores' own pacing in src/prices/live.mjs still applies.
if (process.env.BHAV_JOBS !== '0') {
  const WARM = (process.env.BHAV_WARM_ITEMS || 'eggs 30,milk 1 litre,chicken curry cut,onion 1kg,tomato 1kg').split(',').map((s) => s.trim()).filter(Boolean);
  let busy = false;
  const every = (ms, fn) => { setTimeout(fn, 20_000); setInterval(fn, ms); };
  every(15 * 60 * 1000, async () => {
    if (busy) return; busy = true;
    for (const item of WARM) { try { await quote(item); } catch { /* a store hiccup: the next round retries */ } }
    busy = false;
  });
  every(30 * 60 * 1000, async () => {
    try { const r = await app.locals.checkWatches(); if (r.checked || r.failed) console.log(`watches: ${JSON.stringify(r)}`); }
    catch (e) { console.warn(`watch check failed: ${e.message}`); }
  });
}
