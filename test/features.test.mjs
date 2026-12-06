// Tests for what identity changes in Bhav (tiers, the shared per-human view) and for price watches,
// the agent card and the reputation readout. Same rig as service.test.mjs: the real app, buyer agent,
// Self verifier and x402 libraries against a local registry + facilitator. No network, keys or money.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { SelfAgentVerifier } from '@selfxyz/agent-sdk';
import { createApp } from '../src/app.mjs';
import { createBuyerFetch } from '../src/agent.mjs';
import { startFakeRegistry, fakeFacilitator } from './fakes.mjs';

const PAY_TO = '0x33A80697Ac038279ca8d70F4c2Cef82672683b9F';
let registry;
const dirs = [];
const servers = [];
// Bhav itself is a Self-verified seller (as on mainnet: Self #211), so buyers that check their payee will pay it.
before(async () => { registry = await startFakeRegistry(); registry.agents.set(PAY_TO.toLowerCase(), { id: 211, human: 1 }); });
after(() => { registry.close(); for (const s of servers) s.close(); for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

/** A price stub whose cheapest egg price the test can move. */
function priceStub(start = 9) {
  const s = { perEgg: start, calls: 0 };
  s.quote = async (q) => {
    s.calls++;
    if (s.fail) throw new Error('stores down');
    const best = { platform: 'blinkit', name: 'Eggs 30', price: +(s.perEgg * 30).toFixed(2), perUnit: s.perEgg, url: 'https://blinkit.com/x' };
    return { query: q, by: 'perUnit', answer: `Cheapest ${q}: ₹${s.perEgg}/egg on Blinkit`, best, offers: [best] };
  };
  return s;
}

async function startBhav(opts = {}) {
  const dataDir = opts.dataDir ?? mkdtempSync(join(tmpdir(), 'bhav-feat-'));
  dirs.push(dataDir);
  const facilitator = fakeFacilitator();
  const verifier = SelfAgentVerifier.create().network('mainnet').rpc(registry.url).sybilLimit(10).includeCredentials().build();
  const prices = opts.prices ?? priceStub();
  const app = createApp({
    net: 'mainnet', payTo: PAY_TO, verifier, facilitator, dataDir, quote: prices.quote,
    freePerDay: opts.freePerDay ?? 3, householdFreePerDay: opts.householdFreePerDay, maxWatches: opts.maxWatches,
    watchDays: opts.watchDays, now: opts.now, reputation: opts.reputation,
    card: { publicUrl: 'https://bhav.example', erc8004: { agentId: 10088 }, selfAgentId: 211 },
  });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  servers.push(server);
  return { base: `http://127.0.0.1:${server.address().port}`, app, facilitator, prices, dataDir };
}

let nextId = 900;
function newAgent({ human, ...flags } = {}) {
  const key = generatePrivateKey();
  const address = privateKeyToAccount(key).address;
  if (human !== undefined) registry.agents.set(address.toLowerCase(), { id: nextId++, human, ...flags });
  return { key, address };
}
const buyerFor = (agent) => createBuyerFetch({ privateKey: agent.key, net: 'mainnet', rpcUrl: registry.url });
const INDIAN_ADULT = { olderThan: 18, nationality: 'IND' };
const get = async (buyer, url, init) => { const r = await buyer.fetch(url, init); return { status: r.status, body: await r.json() }; };
const watch = (bhav, q, below) => `${bhav.base}/v1/watch?q=${encodeURIComponent(q)}&below=${below}`;

// ── Identity changes the product ────────────────────────────────────────────

test('a verified Indian adult gets the household tier; any other verified human gets the standard tier', async () => {
  const bhav = await startBhav({ freePerDay: 3, householdFreePerDay: 5 });
  const household = buyerFor(newAgent({ human: 9001, cred: INDIAN_ADULT }));
  const visitor = buyerFor(newAgent({ human: 9002, cred: { olderThan: 18, nationality: 'DEU' } }));
  const minor = buyerFor(newAgent({ human: 9003, cred: { olderThan: 0, nationality: 'IND' } }));
  const me = async (b) => (await get(b, `${bhav.base}/v1/me`)).body;
  assert.deepEqual([(await me(household)).tier, (await me(household)).freePerDay], ['household', 5]);
  assert.deepEqual([(await me(visitor)).tier, (await me(visitor)).freePerDay], ['standard', 3]);
  assert.equal((await me(minor)).tier, 'standard', 'an Indian ID alone is not enough: the household tier is for adults');
  for (let i = 0; i < 5; i++) assert.equal((await get(household, `${bhav.base}/v1/quote?q=eggs`)).body.billing.kind, 'free');
  for (let i = 0; i < 3; i++) assert.equal((await get(visitor, `${bhav.base}/v1/quote?q=eggs`)).body.billing.kind, 'free');
  assert.equal((await get(visitor, `${bhav.base}/v1/quote?q=eggs`)).body.billing.kind, 'paid');
  const s = await (await fetch(`${bhav.base}/v1/stats`)).json();
  assert.equal(s.totals.householdTierHumans, 1);
});

test('/v1/me is free, and two agents of one human see the same shared allowance', async () => {
  const bhav = await startBhav({ freePerDay: 3 });
  const a = buyerFor(newAgent({ human: 9010 }));
  const b = buyerFor(newAgent({ human: 9010 }));
  assert.equal((await get(a, `${bhav.base}/v1/me`)).body.freeLeftToday, 3);
  assert.equal((await get(a, `${bhav.base}/v1/me`)).body.freeLeftToday, 3, 'reading /v1/me spends nothing');
  await get(a, `${bhav.base}/v1/quote?q=milk`);
  await get(a, `${bhav.base}/v1/quote?q=milk`);
  const seenByB = (await get(b, `${bhav.base}/v1/me`)).body;
  assert.equal(seenByB.freeLeftToday, 1, 'agent B sees what agent A used');
  assert.equal(seenByB.human.agentsRegistered, 2);
  assert.equal((await get(b, `${bhav.base}/v1/quote?q=milk`)).body.billing.freeLeftToday, 0);
  assert.equal((await get(a, `${bhav.base}/v1/quote?q=milk`)).body.billing.kind, 'paid');
});

test('a request body is refused: the Self signature covers the URL only, so nothing unsigned is read', async () => {
  const bhav = await startBhav();
  // A raw request with Self headers and a body: refused before any signature or price work.
  const r = await fetch(watch(bhav, 'eggs 30', 8), {
    method: 'POST', body: '{"below":1}',
    headers: { 'content-type': 'application/json', 'x-self-agent-signature': '0x00', 'x-self-agent-timestamp': String(Date.now()) },
  });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'body_not_allowed');
  assert.equal(bhav.prices.calls, 0);
});

test('health and stats state the tiers and both coins', async () => {
  const bhav = await startBhav({ freePerDay: 3, householdFreePerDay: 5 });
  const h = await (await fetch(`${bhav.base}/health`)).json();
  assert.deepEqual([h.freePerDay, h.price], [{ household: 5, standard: 3 }, '$0.01 USDC or USD₮']);
  const s = await (await fetch(`${bhav.base}/v1/stats`)).json();
  assert.deepEqual(s.freePerHumanPerDay, { household: 5, standard: 3 });
});

test('/v1/me refuses an agent with no human behind it', async () => {
  const bhav = await startBhav();
  assert.equal((await fetch(`${bhav.base}/v1/me`)).status, 403);
  assert.equal((await buyerFor(newAgent()).fetch(`${bhav.base}/v1/me`)).status, 403);
});

// ── Price watches ───────────────────────────────────────────────────────────

test('a watch costs one answer, is shared by the human\'s agents, and fires when the price drops', async () => {
  const bhav = await startBhav({ freePerDay: 3 });
  const a = buyerFor(newAgent({ human: 9020 }));
  const b = buyerFor(newAgent({ human: 9020 }));
  const made = await get(a, watch(bhav, 'eggs 30', 8), { method: 'POST' });
  assert.equal(made.status, 201);
  assert.equal(made.body.watch.status, 'watching');
  assert.equal(made.body.watch.unit, 'per piece');
  assert.equal(made.body.watch.lastPrice, 9);
  assert.equal(made.body.billing.freeLeftToday, 2, 'the watch used one free answer');
  const listB = (await get(b, `${bhav.base}/v1/watches`)).body.watches;
  assert.equal(listB.length, 1, 'the second agent of the same human sees the watch');
  // Nothing changes while the price stays up…
  assert.deepEqual(await bhav.app.locals.checkWatches(), { checked: 1, hits: 0, failed: 0 });
  // …then eggs drop to ₹7.90 and the next check reports it.
  bhav.prices.perEgg = 7.9;
  assert.deepEqual(await bhav.app.locals.checkWatches(), { checked: 1, hits: 1, failed: 0 });
  const [w] = (await get(b, `${bhav.base}/v1/watches`)).body.watches;
  assert.equal(w.status, 'hit');
  assert.equal(w.hit.price, 7.9);
  assert.equal(w.hit.store, 'blinkit');
  const s = await (await fetch(`${bhav.base}/v1/stats`)).json();
  assert.deepEqual(s.totals.watches, { created: 1, active: 0, hits: 1 });
});

test('a watch already at its target is reported at once', async () => {
  const bhav = await startBhav();
  const made = await get(buyerFor(newAgent({ human: 9030 })), watch(bhav, 'eggs 30', 10), { method: 'POST' });
  assert.equal(made.body.watch.status, 'hit');
});

test('watches are private to their human: another person cannot list or stop them', async () => {
  const bhav = await startBhav();
  const owner = buyerFor(newAgent({ human: 9040 }));
  const stranger = buyerFor(newAgent({ human: 9041 }));
  const { body } = await get(owner, watch(bhav, 'eggs 30', 5), { method: 'POST' });
  assert.equal((await get(stranger, `${bhav.base}/v1/watches`)).body.watches.length, 0);
  assert.equal((await get(stranger, `${bhav.base}/v1/watch/${body.watch.id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await get(owner, `${bhav.base}/v1/watch/${body.watch.id}`, { method: 'DELETE' })).body.watch.status, 'stopped');
  assert.deepEqual(await bhav.app.locals.checkWatches(), { checked: 0, hits: 0, failed: 0 }, 'a stopped watch is not checked');
});

test('a human has at most N live watches, and a refused watch costs nothing', async () => {
  const bhav = await startBhav({ maxWatches: 2, freePerDay: 5 });
  const a = buyerFor(newAgent({ human: 9050 }));
  assert.equal((await get(a, watch(bhav, 'eggs 30', 5), { method: 'POST' })).status, 201);
  assert.equal((await get(a, watch(bhav, 'milk', 5), { method: 'POST' })).status, 201);
  const third = await get(a, watch(bhav, 'onion', 5), { method: 'POST' });
  assert.equal(third.status, 429);
  assert.equal((await get(a, `${bhav.base}/v1/me`)).body.freeLeftToday, 3, 'only the two accepted watches were counted');
});

test('watches are validated and gated', async () => {
  const bhav = await startBhav();
  const a = buyerFor(newAgent({ human: 9060 }));
  assert.equal((await get(a, `${bhav.base}/v1/watch?q=eggs`, { method: 'POST' })).status, 400, 'no target');
  assert.equal((await get(a, `${bhav.base}/v1/watch?q=eggs&below=-1`, { method: 'POST' })).status, 400);
  assert.equal((await get(a, `${bhav.base}/v1/watch?below=5`, { method: 'POST' })).status, 400, 'no item');
  assert.equal((await fetch(watch(bhav, 'eggs', 5), { method: 'POST' })).status, 403, 'no Self Agent ID');
  assert.equal(bhav.prices.calls, 0);
});

test('over the free quota a watch is paid over x402, and a failed lookup charges nothing', async () => {
  const bhav = await startBhav({ freePerDay: 0 });
  const a = buyerFor(newAgent({ human: 9070 }));
  const made = await get(a, watch(bhav, 'eggs 30', 8), { method: 'POST' });
  assert.equal(made.status, 201);
  assert.equal(made.body.billing.kind, 'paid');
  assert.equal(bhav.facilitator.settled.length, 1);
  bhav.prices.fail = true;
  const failed = await get(a, watch(bhav, 'milk', 8), { method: 'POST' });
  assert.equal(failed.status, 502);
  assert.equal(bhav.facilitator.settled.length, 1, 'x402 settles only after a successful answer');
});

test('a watch expires after its lifetime and is no longer checked', async () => {
  let t = new Date('2026-12-06T10:00:00Z');
  const bhav = await startBhav({ watchDays: 7, now: () => t });
  const a = buyerFor(newAgent({ human: 9080 }));
  await get(a, watch(bhav, 'eggs 30', 5), { method: 'POST' });
  t = new Date('2026-12-14T10:00:00Z');
  bhav.prices.perEgg = 4;
  assert.deepEqual(await bhav.app.locals.checkWatches(), { checked: 0, hits: 0, failed: 0 });
  assert.equal((await get(a, `${bhav.base}/v1/watches`)).body.watches[0].status, 'expired');
});

test('a store failure during a check leaves the watch running', async () => {
  const bhav = await startBhav();
  const a = buyerFor(newAgent({ human: 9090 }));
  await get(a, watch(bhav, 'eggs 30', 5), { method: 'POST' });
  bhav.prices.fail = true;
  assert.deepEqual(await bhav.app.locals.checkWatches(), { checked: 0, hits: 0, failed: 1 });
  assert.equal((await get(a, `${bhav.base}/v1/watches`)).body.watches[0].status, 'watching');
});

// ── Discovery and reputation ────────────────────────────────────────────────

test('the agent card is public and says how to prove a human and how to pay', async () => {
  const bhav = await startBhav({ householdFreePerDay: 5 });
  const card = await (await fetch(`${bhav.base}/.well-known/agent-card.json`)).json();
  assert.equal(card.name, 'Bhav');
  assert.equal(card.payments.protocol, 'x402');
  assert.equal(card.payments.payTo, PAY_TO);
  assert.equal(card.payments.network, 'eip155:42220');
  assert.deepEqual(card.payments.free.map((f) => [f.tier, f.freePerDay]), [['household', 5], ['standard', 3]]);
  assert.deepEqual(card.skills.map((s) => s.id), ['get_price', 'watch_price', 'my_watches', 'me']);
  assert.equal(card.identity.selfAgentId, 211);
});

test('the savings numbers are public, and the committed file has the weekly basket', async () => {
  const { readFileSync } = await import('node:fs');
  const savings = JSON.parse(readFileSync(new URL('../data/savings.json', import.meta.url), 'utf8'));
  assert.ok(savings.weeklyBasket.savedVsDearestApp > 0);
  assert.deepEqual(Object.keys(savings.items).sort(), ['chicken breast', 'chicken curry cut', 'eggs']);
  const dir = mkdtempSync(join(tmpdir(), 'bhav-sav-')); dirs.push(dir);
  const app = createApp({ net: 'mainnet', payTo: PAY_TO, verifier: { verify: async () => ({ valid: false }) }, facilitator: fakeFacilitator(), quote: async () => ({}), dataDir: dir, savings });
  const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); }); servers.push(s);
  const body = await (await fetch(`http://127.0.0.1:${s.address().port}/v1/savings`)).json();
  assert.equal(body.available, true);
  assert.equal(body.weeklyBasket.savedVsDearestApp, savings.weeklyBasket.savedVsDearestApp);
});

test('the reputation readout is cached and says when it is unavailable', async () => {
  let reads = 0;
  const bhav = await startBhav({ reputation: async () => { reads++; return { agentId: 10088, count: 2, average: 100 }; } });
  assert.deepEqual(await (await fetch(`${bhav.base}/v1/reputation`)).json(), { available: true, agentId: 10088, count: 2, average: 100 });
  await fetch(`${bhav.base}/v1/reputation`);
  assert.equal(reads, 1);
  const none = await startBhav();
  assert.deepEqual(await (await fetch(`${none.base}/v1/reputation`)).json(), { available: false });
});

// ── Know your seller: identity decides who gets paid, too ───────────────────

test('the buyer refuses to pay a seller whose payTo has no human behind it, and nothing is settled', async () => {
  const strangerPayTo = privateKeyToAccount(generatePrivateKey()).address; // not in the Self registry
  const dataDir = mkdtempSync(join(tmpdir(), 'bhav-payee-')); dirs.push(dataDir);
  const facilitator = fakeFacilitator();
  const verifier = SelfAgentVerifier.create().network('mainnet').rpc(registry.url).sybilLimit(10).includeCredentials().build();
  const app = createApp({ net: 'mainnet', payTo: strangerPayTo, verifier, facilitator, dataDir, quote: priceStub().quote, freePerDay: 0 });
  const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); }); servers.push(s);
  const buyer = buyerFor(newAgent({ human: 9100 }));
  await assert.rejects(async () => { const r = await buyer.fetch(`http://127.0.0.1:${s.address().port}/v1/quote?q=eggs`); if (r.status !== 200) throw new Error(`status ${r.status}`); });
  assert.equal(facilitator.settled.length, 0, 'no payment was made to an unverified payee');
  assert.equal(buyer.payeeChecks.get(strangerPayTo).ok, false);
  assert.match(buyer.payeeChecks.get(strangerPayTo).reason, /no Self Agent ID/);
});

test('…and pays a seller that is Self-verified (the check is cached per payee)', async () => {
  const bhav = await startBhav({ freePerDay: 0 });
  const buyer = buyerFor(newAgent({ human: 9101 }));
  assert.equal((await buyer.fetch(`${bhav.base}/v1/quote?q=eggs`)).status, 200);
  assert.equal((await buyer.fetch(`${bhav.base}/v1/quote?q=milk`)).status, 200);
  assert.deepEqual(buyer.payeeChecks.get(PAY_TO), { ok: true, agentId: '211' });
  assert.equal(bhav.facilitator.settled.length, 2);
});

test('/v1/me shows when the human proof expires, and a watch never outlives it', async () => {
  const bhav = await startBhav();
  const inTwoDays = Math.floor(Date.now() / 1000) + 2 * 86400;
  const a = buyerFor(newAgent({ human: 9110, expiresAt: inTwoDays }));
  const me = (await get(a, `${bhav.base}/v1/me`)).body;
  assert.equal(me.proof.expiresAt, new Date(inTwoDays * 1000).toISOString());
  assert.ok(me.proof.daysLeft >= 1 && me.proof.daysLeft <= 2);
  const w = (await get(a, watch(bhav, 'eggs 30', 5), { method: 'POST' })).body.watch;
  assert.equal(w.expiresAt, new Date(inTwoDays * 1000).toISOString(), 'capped at the proof expiry, not 7 days');
});

test('a price answer says when the item is usually cheapest, and says so when there is no pattern', async () => {
  const { readFileSync } = await import('node:fs');
  const savings = JSON.parse(readFileSync(new URL('../data/savings.json', import.meta.url), 'utf8'));
  const dir = mkdtempSync(join(tmpdir(), 'bhav-win-')); dirs.push(dir);
  const verifier = SelfAgentVerifier.create().network('mainnet').rpc(registry.url).sybilLimit(10).includeCredentials().build();
  const app = createApp({ net: 'mainnet', payTo: PAY_TO, verifier, facilitator: fakeFacilitator(), quote: priceStub().quote, dataDir: dir, savings });
  const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); }); servers.push(s);
  const a = buyerFor(newAgent({ human: 9120 }));
  const curry = (await get(a, `http://127.0.0.1:${s.address().port}/v1/quote?q=chicken%20curry%20cut`)).body.buyWindow;
  assert.equal(curry.pattern, true);
  assert.ok(curry.gapPct >= 2 && curry.medianAtDearest > curry.median);
  const eggs = (await get(a, `http://127.0.0.1:${s.address().port}/v1/quote?q=eggs%2030`)).body.buyWindow;
  assert.equal(eggs.pattern, false);
  assert.equal((await get(a, `http://127.0.0.1:${s.address().port}/v1/quote?q=onion`)).body.buyWindow, null);
});

test('parallel requests from one person cannot all pass as free (the free answer is reserved before the lookup)', async () => {
  const slow = priceStub();
  const inner = slow.quote;
  slow.quote = async (q) => { await new Promise((r) => setTimeout(r, 300)); return inner(q); };
  const bhav = await startBhav({ freePerDay: 3, prices: slow });
  const a = buyerFor(newAgent({ human: 9130 }));
  const b = buyerFor(newAgent({ human: 9130 }));
  const results = await Promise.all([a, b, a, b, a].map((x, i) => get(x, `${bhav.base}/v1/quote?q=eggs%20${i}`)));
  const kinds = results.map((r) => r.body.billing.kind).sort();
  assert.deepEqual(kinds, ['free', 'free', 'free', 'paid', 'paid']);
  assert.equal(bhav.facilitator.settled.length, 2);
});

test('a failed lookup gives the reserved free answer back', async () => {
  const bhav = await startBhav({ freePerDay: 1 });
  const a = buyerFor(newAgent({ human: 9131 }));
  bhav.prices.fail = true;
  assert.equal((await get(a, `${bhav.base}/v1/quote?q=eggs`)).status, 502);
  assert.equal((await get(a, `${bhav.base}/v1/me`)).body.freeLeftToday, 1);
  bhav.prices.fail = false;
  assert.equal((await get(a, `${bhav.base}/v1/quote?q=eggs`)).body.billing.kind, 'free');
});

test('stats split the team\'s own use from outside use', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bhav-team-')); dirs.push(dir);
  const verifier = SelfAgentVerifier.create().network('mainnet').rpc(registry.url).sybilLimit(10).includeCredentials().build();
  const app = createApp({ net: 'mainnet', payTo: PAY_TO, verifier, facilitator: fakeFacilitator(), quote: priceStub().quote, dataDir: dir, freePerDay: 1, teamHumans: ['9140'] });
  const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); }); servers.push(s);
  const base = `http://127.0.0.1:${s.address().port}`;
  const team = buyerFor(newAgent({ human: 9140 }));
  const outsider = buyerFor(newAgent({ human: 9141 }));
  await get(team, `${base}/v1/quote?q=eggs`); await get(team, `${base}/v1/quote?q=milk`);   // 1 free + 1 paid
  await get(outsider, `${base}/v1/quote?q=eggs`); await get(outsider, `${base}/v1/quote?q=milk`);
  await new Promise((r) => setTimeout(r, 200)); // paid answers are logged after the response
  const w = (await (await fetch(`${base}/v1/stats`)).json()).totals.byWho;
  assert.deepEqual(w.answers, { team: 2, outside: 2 });
  assert.deepEqual(w.paid, { team: 1, outside: 1 });
  assert.equal(w.outsideHumans, 1);
  assert.equal(w.outsideUsdc, 0.01);
});
