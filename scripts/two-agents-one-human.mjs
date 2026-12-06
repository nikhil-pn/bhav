// Demo: two agents of ONE human share ONE free allowance; a bot with no human gets nothing; past the
// allowance the agent pays $0.01 over x402. Live on Celo mainnet against the public Bhav API.
//
//   node scripts/two-agents-one-human.mjs [--item "eggs 30"] [--asks N] [--pay]
//     --asks N : how many free answers to use, alternating agent A and agent B (default: all that are left)
//     --pay    : after the free answers, ask once more and pay (otherwise stop and show the 402 terms)
//
// Agent A = the household agent (Self Agent ID #212, key in ~/.config/pi/bhav-buyer.env).
// Agent B = a second agent of the same person: Self Agent ID #211, which is also Bhav's own seller key
// (key in ~/.config/pi/bhav.env). It only asks free questions here; it never pays, since it would pay itself.
// Env: BHAV_URL (default the public API), BHAV_A_ENV, BHAV_B_ENV.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createBuyerFetch, readReceipt } from '../src/agent.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const BASE = (process.env.BHAV_URL || 'https://devbox.tail84790b.ts.net').replace(/\/+$/, '');
const ITEM = opt('--item', 'eggs 30');
const keyFrom = (file, name) => readFileSync(file, 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1]?.trim();

const A = createBuyerFetch({ privateKey: keyFrom(process.env.BHAV_A_ENV || `${homedir()}/.config/pi/bhav-buyer.env`, 'BUYER_PRIVATE_KEY'), net: 'mainnet', token: 'USDC', maxPerPayment: '20000' });
const bKeyFile = process.env.BHAV_B_ENV || `${homedir()}/.config/pi/bhav.env`;
const B = createBuyerFetch({ privateKey: keyFrom(bKeyFile, 'BUYER_PRIVATE_KEY') || keyFrom(bKeyFile, 'BHAV_AGENT_PRIVATE_KEY'), net: 'mainnet', token: 'USDC', maxPerPayment: '20000' });
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const say = (s = '') => console.log(s);
const me = async (agent) => (await agent.fetch(`${BASE}/v1/me`)).json();

say(`Bhav · ${BASE} · Celo mainnet\n`);

// 1. A bot: no Self Agent ID.
const bot = await fetch(`${BASE}/v1/quote?q=${encodeURIComponent(ITEM)}`);
say(`🤖 bot, no human behind it      → ${bot.status} ${(await bot.json()).error}`);

// 2. Two agents, one person.
const [ma, mb] = [await me(A), await me(B)];
say(`🧑 agent A ${short(A.address)} (Self #${ma.selfAgentId}) → human ${ma.human.id}…, tier ${ma.tier}, ${ma.freeLeftToday}/${ma.freePerDay} free left today`);
say(`🧑 agent B ${short(B.address)} (Self #${mb.selfAgentId}, the same person's other agent, also Bhav's seller key) → human ${mb.human.id}…, tier ${mb.tier}, ${mb.freeLeftToday}/${mb.freePerDay} free left today`);
say(ma.human.id === mb.human.id ? '   same person behind both agents → one shared allowance\n' : '   ⚠️ different people: run this with two agents of the same human\n');

// 3. Use the free answers, alternating A and B: the count drops for both.
const asks = Math.min(Number(opt('--asks', ma.freeLeftToday)), ma.freeLeftToday);
for (let i = 0; i < asks; i++) {
  const [who, agent] = i % 2 === 0 ? ['A', A] : ['B', B];
  const t0 = Date.now();
  const r = await agent.fetch(`${BASE}/v1/quote?q=${encodeURIComponent(ITEM)}`);
  const body = await r.json();
  say(`   ${who} asks "${ITEM}" → ${r.status} · ${body.billing?.kind} · ${body.billing?.freeLeftToday ?? '-'} left · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  say(`     ${body.answer}`);
}
const [ea, eb] = [await me(A), await me(B)];
say(`\n   now: A sees ${ea.freeLeftToday} free left, B sees ${eb.freeLeftToday} free left (${ea.freeUsedToday} used by this person today)`);

// 4. Past the allowance: x402.
if (ea.freeLeftToday === 0) {
  // Agent A pays (agent B is Bhav's own key, which would only pay itself).
  if (args.includes('--pay')) {
    const r = await A.fetch(`${BASE}/v1/quote?q=${encodeURIComponent(ITEM)}`);
    const body = await r.json();
    const rec = readReceipt(r);
    say(`\n💸 A asks again → 402 → signs $0.01 USDC (EIP-3009, no gas) → ${r.status} · ${body.billing?.kind} ${body.billing?.price ?? ''}`);
    if (rec?.transaction) say(`   settled on Celo: https://celoscan.io/tx/${rec.transaction}`);
  } else {
    say('\n💸 the next answer for this person costs $0.01 over x402. Run with --pay to pay it from agent A.');
  }
}
