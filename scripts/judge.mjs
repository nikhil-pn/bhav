// One command for judges: every claim Bhav makes, checked live, read-only, no keys, no money.
//   npm run judge            (BHAV_URL=http://127.0.0.1:3420 npm run judge to check a local copy)
// Prints PASS / FAIL per claim and exits non-zero if anything fails.
import { createPublicClient, http, fallback, getAddress, parseAbi, parseAbiItem, decodeEventLog, pad } from 'viem';
import { celo } from 'viem/chains';

const BASE = (process.env.BHAV_URL || 'https://devbox.tail84790b.ts.net').replace(/\/+$/, '');
const SELF_REGISTRY = '0xaC3DF9ABf80d0F5c020C06B04Cced27763355944';
const ERC8004_IDENTITY = '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432';
const ERC8004_REPUTATION = '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63';
const USDC = getAddress('0xcebA9300f2b948710d2653dD7B07f33A8B32118C');
const AGENTS = { bhav: { self: 211n, erc8004: 10088n, key: '0x33A80697Ac038279ca8d70F4c2Cef82672683b9F' }, household: { self: 212n, erc8004: 10164n, key: '0x964F176C16f484C4D035b3958a20F5F648897334' }, purser: { self: 248n } };

const chain = createPublicClient({ chain: celo, transport: fallback([http('https://forno.celo.org', { retryCount: 3 }), http('https://celo.drpc.org', { retryCount: 3 })]) });
const selfAbi = parseAbi([
  'function getAgentId(bytes32 agentKey) view returns (uint256)',
  'function isVerifiedAgent(bytes32 agentKey) view returns (bool)',
  'function isProofFresh(uint256 agentId) view returns (bool)',
  'function sameHuman(uint256 a, uint256 b) view returns (bool)',
]);
const ownerAbi = parseAbi(['function ownerOf(uint256 tokenId) view returns (address)']);
const repAbi = parseAbi(['function getClients(uint256 agentId) view returns (address[])']);
const keyOf = (addr) => pad(addr, { size: 32 });

let failed = 0;
async function check(claim, fn) {
  try { const note = await fn(); console.log(`PASS  ${claim}${note ? `  (${note})` : ''}`); }
  catch (e) { failed++; console.log(`FAIL  ${claim}  → ${String(e.message || e).split('\n')[0].slice(0, 160)}`); }
}
const must = (cond, msg) => { if (!cond) throw new Error(msg); };
const get = async (path, init) => { const r = await fetch(`${BASE}${path}`, { ...init, headers: { 'x-bhav-check': 'smoke', ...(init?.headers || {}) } }); return { status: r.status, body: await r.json().catch(() => ({})) }; };

console.log(`Bhav judge check · ${BASE} · Celo mainnet\n`);

let health;
await check('the API is up on Celo mainnet', async () => { health = (await get('/health')).body; must(health.ok && health.network === 'mainnet', JSON.stringify(health)); return `${health.price}, free ${JSON.stringify(health.freePerDay)}`; });
await check('an agent with no Self Agent ID is refused before any work (403)', async () => { const r = await get('/v1/quote?q=eggs'); must(r.status === 403 && r.body.error === 'human_backed_agents_only', `got ${r.status}`); });
await check('price watches are gated the same way (403)', async () => { const r = await get('/v1/watch?q=eggs&below=8', { method: 'POST' }); must(r.status === 403, `got ${r.status}`); });
await check('the agent card says how to prove a human and how to pay', async () => { const c = (await get('/.well-known/agent-card.json')).body; must(c.payments?.protocol === 'x402' && getAddress(c.payments.payTo) === getAddress(AGENTS.bhav.key), 'card mismatch'); return `${c.skills.length} skills, tiers ${c.payments.free.map((f) => `${f.tier} ${f.freePerDay}`).join(' / ')}`; });
await check('Bhav is Self Agent ID #211, human-backed, proof fresh', async () => {
  const id = await chain.readContract({ address: SELF_REGISTRY, abi: selfAbi, functionName: 'getAgentId', args: [keyOf(AGENTS.bhav.key)] });
  const v = await chain.readContract({ address: SELF_REGISTRY, abi: selfAbi, functionName: 'isVerifiedAgent', args: [keyOf(AGENTS.bhav.key)] });
  const f = await chain.readContract({ address: SELF_REGISTRY, abi: selfAbi, functionName: 'isProofFresh', args: [id] });
  must(id === AGENTS.bhav.self && v && f, `id ${id}, verified ${v}, fresh ${f}`);
});
await check('one person, two agents: Self registry says #211 and #212 are the same human', async () => { must(await chain.readContract({ address: SELF_REGISTRY, abi: selfAbi, functionName: 'sameHuman', args: [AGENTS.bhav.self, AGENTS.household.self] }), 'not same human'); });
await check('…and #248 (Purser, another team) is a different human', async () => { must(!(await chain.readContract({ address: SELF_REGISTRY, abi: selfAbi, functionName: 'sameHuman', args: [AGENTS.bhav.self, AGENTS.purser.self] })), 'same human?'); });
await check('ERC-8004 #10088 is owned by Bhav\'s payTo, #10164 by the household agent', async () => {
  const a = await chain.readContract({ address: ERC8004_IDENTITY, abi: ownerAbi, functionName: 'ownerOf', args: [AGENTS.bhav.erc8004] });
  const b = await chain.readContract({ address: ERC8004_IDENTITY, abi: ownerAbi, functionName: 'ownerOf', args: [AGENTS.household.erc8004] });
  must(getAddress(a) === getAddress(AGENTS.bhav.key) && getAddress(b) === getAddress(AGENTS.household.key), `${a} ${b}`);
});
await check('Bhav has feedback on the ERC-8004 Reputation Registry', async () => { const c = await chain.readContract({ address: ERC8004_REPUTATION, abi: repAbi, functionName: 'getClients', args: [AGENTS.bhav.erc8004] }); must(c.length > 0, 'no clients'); return `${c.length} client(s); /v1/reputation reads the summary`; });

let stats;
await check('live stats are public', async () => { stats = (await get('/v1/stats')).body; must(stats.totals, 'no totals'); return `${stats.totals.agentAnswers} answers, ${stats.totals.paid} paid, ${stats.totals.humans} humans, ${stats.totals.watches?.created ?? 0} watches`; });
await check('stats separate our own demo use from outside use (no self-dealing counted as traction)', async () => { const w = stats.totals.byWho; must(w && w.answers, 'no split'); return `team ${w.answers.team} answers / ${w.paid.team} paid · outside ${w.answers.outside} answers / ${w.paid.outside} paid from ${w.outsideHumans} human(s)`; });
const transfer = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');
for (const s of stats?.settlements || []) {
  await check(`x402 settlement ${s.tx.slice(0, 10)}… is a USDC transfer to Bhav on Celo`, async () => {
    const r = await chain.waitForTransactionReceipt({ hash: s.tx, timeout: 30_000 });
    must(r.status === 'success', r.status);
    const paid = r.logs.filter((l) => getAddress(l.address) === USDC).flatMap((l) => { try { return [decodeEventLog({ abi: [transfer], ...l }).args]; } catch { return []; } })
      .find((a) => getAddress(a.to) === getAddress(AGENTS.bhav.key));
    must(paid, 'no transfer to Bhav');
    return `${Number(paid.value) / 1e6} USDC from ${paid.from.slice(0, 8)}…`;
  });
}
// BhavWatch: the per-person rule enforced on chain (contracts/src/BhavWatch.sol, deployments/celo.json).
const { readFileSync } = await import('node:fs');
const { BHAV_WATCH_ABI } = await import('../src/watch-chain.mjs');
const { encodeFunctionData, decodeErrorResult } = await import('viem');
const WATCH = JSON.parse(readFileSync(new URL('../deployments/celo.json', import.meta.url), 'utf8')).BhavWatch;
await check('BhavWatch is deployed with Self\'s registry, a 3-watch cap per person and Bhav as attester', async () => {
  const [reg, max, att] = await Promise.all(['registry', 'maxOpenPerHuman', 'attester'].map((f) => chain.readContract({ address: WATCH.address, abi: BHAV_WATCH_ABI, functionName: f })));
  must(getAddress(reg) === getAddress(SELF_REGISTRY) && Number(max) === 3 && getAddress(att) === getAddress(AGENTS.bhav.key), `${reg} ${max} ${att}`);
  return `${WATCH.address} (verified on Sourcify)`;
});
await check('on chain, an address with no Self Agent ID cannot open a watch (NotHumanBacked)', async () => {
  const data = encodeFunctionData({ abi: BHAV_WATCH_ABI, functionName: 'open', args: ['eggs 30', 800, 1, Math.floor(Date.now() / 1000) + 86400] });
  try { await chain.call({ account: '0x000000000000000000000000000000000000dEaD', to: WATCH.address, data }); throw new Error('did not revert'); }
  catch (e) { const raw = e?.walk?.((x) => typeof x?.data === 'string' && x.data.startsWith('0x'))?.data ?? e?.cause?.data ?? e?.data; const name = (() => { try { return decodeErrorResult({ abi: BHAV_WATCH_ABI, data: raw }).errorName; } catch { return e.shortMessage; } })(); must(name === 'NotHumanBacked', name); }
  return 'simulated eth_call';
});
for (const [claim, hash, want] of [
  ['the same person\'s 4th watch (agent #211 after #212 + #211 opened 3) reverted on chain', '0x1723896c2831e934d50b36f504ca45f163ff2245f422ff09e35e55eb57c0ad04', 'reverted'],
  ['a real hit was filled with Bhav\'s signed price (eggs ₹8.47 ≤ ₹8.50 on Blinkit)', '0x7c2bf817d32dba449dfb93ecd1935e8ba47a87e4bf3d42b6aa745e8ed5cf8944', 'success'],
]) {
  await check(claim, async () => { const r = await chain.getTransactionReceipt({ hash }); must(r.status === want && getAddress(r.to) === getAddress(WATCH.address), r.status); return `${hash.slice(0, 10)}… ${r.status}`; });
}

await check('the savings numbers are public and re-runnable', async () => { const s = (await get('/v1/savings')).body; must(s.available && s.weeklyBasket.savedVsDearestApp > 0, 'missing'); return `₹${s.weeklyBasket.savedVsDearestApp}/week vs the dearest app (scripts/savings.mjs)`; });

console.log(`\n${failed ? `${failed} FAILED` : 'all checks passed'}`);
process.exitCode = failed ? 1 : 0;
