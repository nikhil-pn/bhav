// Bhav price service as an Express app, built from its parts so it can be tested.
// src/server.mjs wires the real parts (Self registry on Celo mainnet, Celo x402 facilitator,
// live store prices); test/ wires the same code to a local fake chain and facilitator.
//
// GET /v1/quote?q=<item>
//   1. Self Agent ID check (signed x-self-agent-* headers, verified against the Self registry).
//      No human behind the agent → 403, never served.
//   2. Free quota per HUMAN (the Self nullifier), not per agent: one person cannot multiply
//      their free quota by spinning up more agents.
//   3. Over the quota → x402: $0.01 USDC per answer, settled on Celo by the facilitator.
//   Identity changes the product: a verified Indian adult (the households Bhav is for) gets the
//   household tier (more free answers); any other verified human gets the standard tier.
//
// POST /v1/watch?q=<item>&below=<₹ per kg / per piece / per pack>   a price watch (costs one answer)
// GET  /v1/watches · DELETE /v1/watch/<id>                           the caller's human's watches (free)
// GET  /v1/me                                                        tier and free answers left (free)
// GET  /.well-known/agent-card.json                                  what Bhav sells and how to pay (public)
import express from 'express';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { getAddress } from 'viem';
import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { ExactEvmScheme } from '@x402/evm/exact/server';

export const NETWORKS = {
  mainnet: { caip: 'eip155:42220', usdc: '0xcebA9300f2b948710d2653dD7B07f33A8B32118C', usdt: '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e', facilitator: 'https://api.x402.celo.org', explorer: 'https://celoscan.io' },
  testnet: { caip: 'eip155:11142220', usdc: '0x01C5C0122039549AD1493B8220cABEdD739BC44E', facilitator: 'https://api.x402.sepolia.celo.org', explorer: 'https://celo-sepolia.blockscout.com' },
};

/**
 * @param {object} o
 * @param {'mainnet'|'testnet'} o.net
 * @param {string} o.payTo            address that receives USDC
 * @param {object} o.verifier         SelfAgentVerifier (or anything with the same verify())
 * @param {object} o.facilitator      x402 FacilitatorClient (verify / settle / getSupported)
 * @param {(q:string)=>Promise<object>} o.quote  price lookup
 * @param {string} o.dataDir          where quota.json and events.jsonl live
 * @param {string} [o.priceAtomic]    USDC base units per paid answer (default 10000 = $0.01)
 * @param {number} [o.freePerDay]     free answers per human per day (default 3)
 * @param {number} [o.demoGapMs] [o.demoPerDay]  website demo lane limits
 * @param {number} [o.householdFreePerDay]  free answers for a verified adult from o.householdCountry (default = freePerDay)
 * @param {string} [o.householdCountry]      ISO-3 country of the household tier (default IND)
 * @param {number} [o.maxWatches]       active price watches per human (default 5)
 * @param {number} [o.watchDays]        how long a watch lives (default 7)
 * @param {()=>Promise<object>} [o.reputation]  reads Bhav's ERC-8004 reputation summary (optional)
 * @param {object} [o.card]             extra agent-card fields: publicUrl, erc8004, selfAgentId, site, repo
 * @param {object} [o.savings]          output of scripts/savings.mjs (data/savings.json), served at /v1/savings
 * @param {string[]} [o.teamHumans]     Self nullifier prefixes (12 chars) of the team, so stats split team activity from outside use
 * @param {()=>Date} [o.now]          clock (tests move it across midnight)
 */
export function createApp(o) {
  const NET = o.net === 'mainnet' ? 'mainnet' : 'testnet';
  const X402 = NETWORKS[NET];
  const PAY_TO = getAddress(o.payTo);
  const PRICE_ATOMIC = String(o.priceAtomic ?? '10000');
  const FREE_PER_DAY = Number(o.freePerDay ?? 3);
  const HOUSEHOLD_FREE = Number(o.householdFreePerDay ?? FREE_PER_DAY);
  const HOUSEHOLD_COUNTRY = o.householdCountry ?? 'IND';
  const MAX_WATCHES = Number(o.maxWatches ?? 5);
  const WATCH_MS = Number(o.watchDays ?? 7) * 86400000;
  const DATA = o.dataDir;
  const now = o.now ?? (() => new Date());
  mkdirSync(DATA, { recursive: true });

  const log = (event) => appendFileSync(join(DATA, 'events.jsonl'), JSON.stringify({ ts: now().toISOString(), net: NET, ...event }) + '\n');

  // Who caused a refusal: the website's "try it" button, our own health check, or a real caller.
  const viaOf = (req) => (req.headers['x-bhav-check'] === 'smoke' ? 'smoke' : req.headers.origin ? 'browser' : 'api');

  // ── Self Agent ID gate ──────────────────────────────────────────────────────
  async function selfGate(req, res, next) {
    const h = req.headers;
    if (!h['x-self-agent-signature'] || !h['x-self-agent-timestamp']) {
      log({ kind: 'refused', reason: 'no_self_agent_id', path: req.path, via: viaOf(req) });
      return res.status(403).json({
        error: 'human_backed_agents_only',
        message: 'Bhav only serves AI agents that have a real, unique human behind them. Register your agent with Self Agent ID (zero-knowledge, no personal data shared), then sign your requests.',
        how: 'https://docs.self.xyz/docs/agent-id/overview/',
      });
    }
    // Bhav takes every input from the URL, which the signature covers. A request body would not be
    // covered (we verify against an empty body), so any body is refused instead of silently ignored.
    if (Number(h['content-length'] || 0) > 0 || h['transfer-encoding']) {
      return res.status(400).json({ error: 'body_not_allowed', message: 'Bhav reads everything from the URL (which your Self signature covers). Send no request body.' });
    }
    let r;
    try {
      r = await o.verifier.verify({
        signature: h['x-self-agent-signature'], timestamp: h['x-self-agent-timestamp'],
        method: req.method, url: req.originalUrl, body: '',
        keytype: h['x-self-agent-keytype'], agentKey: h['x-self-agent-key'],
      });
    } catch (e) {
      return res.status(503).json({ error: 'self_registry_unreachable', message: String(e.message || e) });
    }
    if (!r.valid) {
      log({ kind: 'refused', reason: r.error, agent: r.agentAddress, path: req.path, via: viaOf(req) });
      const status = r.retryAfterMs ? 429 : 403;
      return res.status(status).json({ error: 'not_a_verified_human_backed_agent', reason: r.error, retryAfterMs: r.retryAfterMs });
    }
    req.agent = { address: r.agentAddress, agentId: r.agentId.toString(), human: r.nullifier.toString(), agentsOfHuman: r.agentCount.toString(),
      proofExpiresAt: r.proofExpiresAt ? r.proofExpiresAt.toISOString() : null, ...disclosed(r.credentials) };
    next();
  }

  // Self disclosures we use, and only these two: is the human an adult, and which country issued their ID.
  // Name, date of birth and ID number are never read into a request, logged or returned.
  function disclosed(cr) {
    if (!cr) return { adult: null, country: null };
    const country = String(cr.nationality || '').replace(/\0/g, '').trim() || null;
    return { adult: BigInt(cr.olderThan ?? 0) >= 18n, country };
  }

  // What the human's Self proof changes. The quota stays per HUMAN (nullifier) in every tier.
  function tierOf(agent) {
    if (agent.adult === true && agent.country === HOUSEHOLD_COUNTRY && HOUSEHOLD_FREE !== FREE_PER_DAY) {
      return { tier: 'household', freePerDay: HOUSEHOLD_FREE, why: `verified adult with an ID issued in ${HOUSEHOLD_COUNTRY}, the households Bhav serves` };
    }
    return { tier: 'standard', freePerDay: FREE_PER_DAY, why: 'verified unique human' };
  }

  // ── Free quota per human per day (persisted, survives restarts) ─────────────
  const QUOTA_FILE = join(DATA, 'quota.json');
  const quota = existsSync(QUOTA_FILE) ? JSON.parse(readFileSync(QUOTA_FILE, 'utf8')) : {};
  const today = () => now().toISOString().slice(0, 10);
  const used = (human) => (quota[today()]?.[human] ?? 0);
  function spendFree(human) {
    const d = (quota[today()] ||= {});
    d[human] = (d[human] ?? 0) + 1;
    for (const k of Object.keys(quota)) if (k < today()) delete quota[k];
    writeFileSync(QUOTA_FILE, JSON.stringify(quota));
  }
  /** Give back a free answer reserved for a request that then failed. */
  function returnFree(human) {
    const d = quota[today()];
    if (d?.[human]) { d[human] -= 1; writeFileSync(QUOTA_FILE, JSON.stringify(quota)); }
  }

  // ── x402 (only reached when the human's free quota is used up) ──────────────
  const resourceServer = new x402ResourceServer(o.facilitator);
  resourceServer.register('eip155:*', new ExactEvmScheme());
  // USDC, or USD₮ on mainnet (Celo's faucet hands out USD₮ for exactly this). Both settle by EIP-3009.
  const accepts = [
    { scheme: 'exact', network: X402.caip, payTo: PAY_TO,
      price: { amount: PRICE_ATOMIC, asset: getAddress(X402.usdc), extra: { name: 'USDC', version: '2' } } },
    ...(X402.usdt ? [{ scheme: 'exact', network: X402.caip, payTo: PAY_TO,
      price: { amount: PRICE_ATOMIC, asset: getAddress(X402.usdt), extra: { name: 'Tether USD', version: '1' } } }] : []),
  ];
  const paid = paymentMiddleware({
    'GET /v1/quote': { accepts, mimeType: 'application/json',
      description: 'Cheapest live grocery price in Kochi (Zepto, Blinkit, Instamart) with a deal check against price history' },
    'POST /v1/watch': { accepts, mimeType: 'application/json',
      description: 'Watch a grocery price in Kochi for 7 days; reports when the cheapest offer drops to your target' },
  }, resourceServer);
  const priceText = `$${Number(PRICE_ATOMIC) / 1e6} ${X402.usdt ? 'USDC or USD₮' : 'USDC'}`;
  const billingOf = (req) => (req.bhavFree
    ? { kind: 'free', tier: tierOf(req.agent).tier, freeLeftToday: Math.max(0, tierOf(req.agent).freePerDay - used(req.agent.human)) }
    : { kind: 'paid', price: priceText, network: X402.caip });
  // Free while the human has answers left today, otherwise x402.
  // When in the day an item is usually cheapest, from the archive analysis (o.savings). Says so plainly when there is
  // no pattern (a gap under 2% between the best and worst hour), instead of inventing one.
  const WINDOW_ITEMS = [[/curry\s*cut/i, 'chicken curry cut'], [/breast/i, 'chicken breast'], [/\beggs?\b/i, 'eggs']];
  function buyWindowFor(q) {
    const name = WINDOW_ITEMS.find(([re]) => re.test(q))?.[1];
    const it = name && o.savings?.items?.[name];
    if (!it?.bestIstHours?.length || !it.worstIstHour) return null;
    const best = it.bestIstHours[0]; const worst = it.worstIstHour;
    const gapPct = Math.round(((worst.medianCheapest - best.medianCheapest) / worst.medianCheapest) * 1000) / 10;
    const basis = `${o.savings.from?.slice(0, 10)} to ${o.savings.to?.slice(0, 10)}, ${it.hoursCompared} hours`;
    return gapPct < 2
      ? { item: name, pattern: false, note: `No time-of-day pattern for ${name} (best and worst hour within ${gapPct}%).`, basis }
      : { item: name, pattern: true, cheapestAround: best.hour, median: best.medianCheapest, dearestAround: worst.hour, medianAtDearest: worst.medianCheapest, gapPct, unit: it.unit, basis };
  }

  const freeOrPaid = (req, res, next) => {
    // Reserve the free answer NOW (before the slow price lookup), so parallel requests from one person cannot all
    // pass as free; it is given back if the lookup fails.
    if (used(req.agent.human) < tierOf(req.agent).freePerDay) { spendFree(req.agent.human); req.bhavFree = true; return next(); }
    return paid(req, res, next);
  };

  const app = express();
  const tiersPublic = { household: HOUSEHOLD_FREE, standard: FREE_PER_DAY };
  app.get('/health', (_req, res) => res.json({ ok: true, network: NET, payTo: PAY_TO, freePerDay: tiersPublic, price: priceText, pays: accepts.map((a) => a.price.extra.name) }));

  // Anyone (and any browser) may read stats, try the demo, or watch a refusal happen.
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Expose-Headers', 'payment-required, payment-response');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  const short = (t, n = 220) => (t && t.length > n ? t.slice(0, n - 1) + '…' : t);
  function settlementOf(res) {
    const h = res.getHeader('payment-response');
    if (!h) return undefined;
    try { const j = JSON.parse(Buffer.from(String(h), 'base64').toString()); return { tx: j.transaction, payer: j.payer, network: j.network, ok: j.success }; }
    catch { return undefined; }
  }

  app.get('/v1/quote', selfGate, (req, res, next) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ error: 'missing_q', example: '/v1/quote?q=chicken%20curry%20cut' });
    return freeOrPaid(req, res, next);
  }, async (req, res) => {
    const q = String(req.query.q).trim();
    try {
      const answer = await o.quote(q);
      const base = { q, answer: short(answer.answer), agent: req.agent.address, agentId: req.agent.agentId, human: req.agent.human.slice(0, 12), adult: req.agent.adult, country: req.agent.country, tier: tierOf(req.agent).tier };
      if (req.bhavFree) log({ kind: 'free', ...base });
      // x402 settles after the handler; read the receipt once the response is out.
      else res.on('finish', () => log({ kind: 'paid', ...base, usdc: Number(PRICE_ATOMIC) / 1e6, settlement: settlementOf(res) }));
      res.json({
        ...answer,
        buyWindow: buyWindowFor(q),
        billing: billingOf(req),
        agent: { address: req.agent.address, selfAgentId: req.agent.agentId, human: { adult: req.agent.adult, country: req.agent.country } },
      });
    } catch (e) {
      if (req.bhavFree) returnFree(req.agent.human);
      res.status(502).json({ error: 'price_lookup_failed', message: String(e.message || e) });
    }
  });

  // ── Who am I to Bhav: tier and free answers left, shared by every agent of the same human ──
  app.get('/v1/me', selfGate, (req, res) => {
    const t = tierOf(req.agent);
    const watches = Object.values(watchStore).filter((w) => w.human === req.agent.human && w.status === 'watching').length;
    res.json({
      agent: req.agent.address, selfAgentId: req.agent.agentId,
      human: { id: req.agent.human.slice(0, 12), adult: req.agent.adult, country: req.agent.country, agentsRegistered: Number(req.agent.agentsOfHuman) },
      tier: t.tier, why: t.why, freePerDay: t.freePerDay,
      freeUsedToday: used(req.agent.human), freeLeftToday: Math.max(0, t.freePerDay - used(req.agent.human)),
      note: 'The free answers belong to the human, not the agent: every agent of this person shares them.',
      afterThat: `${priceText} per answer over x402 on Celo (${X402.caip})`,
      watches: { active: watches, max: MAX_WATCHES },
      proof: req.agent.proofExpiresAt
        ? { expiresAt: req.agent.proofExpiresAt, daysLeft: Math.floor((Date.parse(req.agent.proofExpiresAt) - now().getTime()) / 86400000),
            refresh: 'When it expires, Bhav refuses this agent until the human refreshes the proof in the Self app (https://docs.self.xyz/docs/agent-id/overview/).' }
        : { expiresAt: null },
    });
  });

  // ── Price watches: "tell me when eggs drop to ₹8 each" ──────────────────────
  // A watch costs one answer (free quota or x402) and is then checked by Bhav for WATCH_MS.
  // Agents poll GET /v1/watches; Bhav never calls out to a URL a caller gave it.
  const WATCH_FILE = join(DATA, 'watches.json');
  const watchStore = existsSync(WATCH_FILE) ? JSON.parse(readFileSync(WATCH_FILE, 'utf8')) : {};
  const saveWatches = () => writeFileSync(WATCH_FILE, JSON.stringify(watchStore));
  const UNIT = { perUnit: 'per piece', perKg: 'per kg (or litre)', price: 'per pack' };
  const offerOf = (best, by) => best && {
    price: best[by] ?? best.price, store: best.platform, product: best.name, packPrice: best.price, url: best.url,
  };
  const publicWatch = (w) => ({
    id: w.id, item: w.q, target: w.below, unit: UNIT[w.by] || w.by, status: w.status,
    createdAt: w.createdAt, expiresAt: w.expiresAt, lastChecked: w.lastCheckedAt, lastPrice: w.lastPrice, hit: w.hit,
  });

  app.post('/v1/watch', selfGate, (req, res, next) => {
    const q = String(req.query.q || '').trim();
    const below = Number(req.query.below);
    if (q.length < 2 || q.length > 60) return res.status(400).json({ error: 'missing_q', example: '/v1/watch?q=eggs%2030&below=8' });
    if (!(below > 0 && below < 100000)) return res.status(400).json({ error: 'bad_below', message: 'below = your target in rupees, per kg/litre, per piece or per pack (Bhav picks the basis like in /v1/quote)' });
    const active = Object.values(watchStore).filter((w) => w.human === req.agent.human && w.status === 'watching').length;
    if (active >= MAX_WATCHES) return res.status(429).json({ error: 'too_many_watches', max: MAX_WATCHES, message: 'Stop one with DELETE /v1/watch/<id> first.' });
    req.bhavWatch = { q, below };
    return freeOrPaid(req, res, next);
  }, async (req, res) => {
    const { q, below } = req.bhavWatch;
    try {
      const a = await o.quote(q);
      const by = a.by || 'price';
      const offer = offerOf(a.best, by);
      const t = now();
      const w = {
        id: randomUUID().slice(0, 8), human: req.agent.human, agent: req.agent.address, agentId: req.agent.agentId,
        // A watch never outlives the human proof behind it.
        q, below, by, status: 'watching', createdAt: t.toISOString(),
        expiresAt: new Date(Math.min(t.getTime() + WATCH_MS, req.agent.proofExpiresAt ? Date.parse(req.agent.proofExpiresAt) : Infinity)).toISOString(),
        lastCheckedAt: t.toISOString(), lastPrice: offer?.price ?? null, hit: null,
      };
      if (offer && offer.price <= below) Object.assign(w, { status: 'hit', hit: { at: w.createdAt, ...offer, answer: short(a.answer) } });
      watchStore[w.id] = w; saveWatches();
      const base = { q, below, watch: w.id, agent: req.agent.address, agentId: req.agent.agentId, human: req.agent.human.slice(0, 12), adult: req.agent.adult, country: req.agent.country, tier: tierOf(req.agent).tier };
      if (req.bhavFree) log({ kind: 'watch', billing: 'free', ...base });
      else res.on('finish', () => log({ kind: 'watch', billing: 'paid', ...base, usdc: Number(PRICE_ATOMIC) / 1e6, settlement: settlementOf(res) }));
      res.status(201).json({ watch: publicWatch(w), now: a.answer, billing: billingOf(req),
        next: w.status === 'hit' ? 'Already at or below your target.' : `Bhav checks it about every 30 minutes until ${w.expiresAt}. Poll GET /v1/watches.` });
    } catch (e) {
      if (req.bhavFree) returnFree(req.agent.human);
      res.status(502).json({ error: 'price_lookup_failed', message: String(e.message || e) });
    }
  });

  app.get('/v1/watches', selfGate, (req, res) => {
    const mine = Object.values(watchStore).filter((w) => w.human === req.agent.human)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20).map(publicWatch);
    res.json({ watches: mine, note: 'Watches belong to the human: every agent of this person sees the same list.' });
  });

  app.delete('/v1/watch/:id', selfGate, (req, res) => {
    const w = watchStore[req.params.id];
    if (!w || w.human !== req.agent.human) return res.status(404).json({ error: 'no_such_watch' });
    if (w.status === 'watching') { w.status = 'stopped'; saveWatches(); }
    res.json({ watch: publicWatch(w) });
  });

  /** Check every live watch once (src/server.mjs calls this on a timer). One lookup per distinct item. */
  async function checkWatches() {
    const t = now();
    const live = Object.values(watchStore).filter((w) => w.status === 'watching');
    for (const w of live) if (new Date(w.expiresAt) <= t) w.status = 'expired';
    const byItem = new Map();
    for (const w of live.filter((x) => x.status === 'watching')) byItem.set(w.q.toLowerCase(), [...(byItem.get(w.q.toLowerCase()) || []), w]);
    const result = { checked: 0, hits: 0, failed: 0 };
    for (const [, ws] of byItem) {
      let a;
      try { a = await o.quote(ws[0].q); } catch { result.failed++; continue; }
      for (const w of ws) {
        const offer = offerOf(a.best, w.by);
        result.checked++;
        w.lastCheckedAt = now().toISOString();
        w.lastPrice = offer?.price ?? w.lastPrice;
        if (offer && offer.price <= w.below) {
          Object.assign(w, { status: 'hit', hit: { at: w.lastCheckedAt, ...offer, answer: short(a.answer) } });
          result.hits++;
          log({ kind: 'watch_hit', watch: w.id, q: w.q, below: w.below, price: offer.price, store: offer.store, agentId: w.agentId });
        }
      }
    }
    saveWatches();
    return result;
  }

  // ── Discovery: what Bhav sells, how to prove a human, how to pay ────────────
  const card = o.card || {};
  app.get('/.well-known/agent-card.json', (_req, res) => {
    const url = card.publicUrl || '';
    res.json({
      name: 'Bhav',
      description: 'Live grocery prices in Kochi, India (Zepto, Blinkit, Instamart), per kg or per piece, with a deal check against price history. '
        + 'Sold to AI agents that have a real, unique human behind them (Self Agent ID), paid per answer over x402 on Celo.',
      url, version: '1.1.0',
      provider: { organization: 'Bhav', url: card.site || 'https://bhav.exprmnts.fun' },
      documentationUrl: card.repo || 'https://github.com/nikhil-pn/bhav',
      identity: {
        erc8004: card.erc8004 || null, selfAgentId: card.selfAgentId || null,
        requires: 'Self Agent ID on Celo mainnet: sign each request with @selfxyz/agent-sdk (x-self-agent-* headers). Agents with no human behind them get 403.',
      },
      payments: {
        protocol: 'x402', scheme: 'exact', network: X402.caip, payTo: PAY_TO, price: priceText,
        assets: accepts.map((a) => ({ asset: a.price.asset, name: a.price.extra.name })),
        free: [
          { tier: 'household', freePerDay: HOUSEHOLD_FREE, who: `verified adult, ID issued in ${HOUSEHOLD_COUNTRY}` },
          { tier: 'standard', freePerDay: FREE_PER_DAY, who: 'any other verified unique human' },
        ],
        rule: 'Free answers are counted per human (Self nullifier), shared by all of that person\'s agents.',
      },
      skills: [
        { id: 'get_price', http: 'GET /v1/quote?q=<item>', description: 'Cheapest offer now across the three stores, per kg or per piece, with deal verdict.' },
        { id: 'watch_price', http: 'POST /v1/watch?q=<item>&below=<rupees>', description: 'Watch an item for 7 days; reports when it reaches the target.' },
        { id: 'my_watches', http: 'GET /v1/watches', description: 'Your human\'s watches and hits (free).' },
        { id: 'me', http: 'GET /v1/me', description: 'Your tier and free answers left today (free).' },
      ],
      mcp: { stdio: 'node src/mcp.mjs', tools: ['get_price', 'watch_price', 'my_watches', 'stop_watch', 'my_agent', 'rate_bhav'] },
      reputation: { erc8004Registry: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63', summary: `${url}/v1/reputation` },
      region: 'Kochi, Kerala, India', currency: 'INR (prices) / USD stablecoins (payment)',
    });
  });

  // What Bhav saves a household, computed offline from the price archive by scripts/savings.mjs (re-runnable).
  app.get('/v1/savings', (_req, res) => res.json(o.savings ? { available: true, ...o.savings } : { available: false }));

  let repCache = { at: 0, v: null };
  app.get('/v1/reputation', async (_req, res) => {
    if (!o.reputation) return res.json({ available: false });
    if (Date.now() - repCache.at > 10 * 60 * 1000 || !repCache.v) {
      try { repCache = { at: Date.now(), v: await o.reputation() }; } catch (e) { return res.status(503).json({ error: 'reputation_unreachable', message: String(e.message || e) }); }
    }
    res.json({ available: true, ...repCache.v });
  });

  // ── Website demo: lets a person try the product without an agent. Free, slow lane,
  // globally rate-limited, never billed, clearly labelled. Agents must use /v1/quote.
  const DEMO_GAP_MS = Number(o.demoGapMs ?? 12000);
  const DEMO_PER_DAY = Number(o.demoPerDay ?? 120);
  let demoLast = 0; const demoDay = { day: '', n: 0 };
  app.get('/v1/demo', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (!q) return res.status(400).json({ error: 'missing_q' });
    if (demoDay.day !== today()) Object.assign(demoDay, { day: today(), n: 0 });
    const wait = demoLast + DEMO_GAP_MS - now().getTime();
    if (wait > 0 || demoDay.n >= DEMO_PER_DAY) {
      return res.status(429).json({ error: 'demo_busy', retryAfterMs: Math.max(wait, 0), message: 'The website demo is rate-limited. Agents get the full service at /v1/quote.' });
    }
    demoLast = now().getTime(); demoDay.n++;
    try {
      const a = await o.quote(q);
      log({ kind: 'demo', q, answer: short(a.answer) });
      res.json({ demo: true, note: `Website demo: free and rate-limited. Agents use /v1/quote with a Self Agent ID; after ${FREE_PER_DAY} free answers per human per day they pay $${Number(PRICE_ATOMIC) / 1e6} USDC over x402.`, ...a, offers: (a.offers || []).slice(0, 6) });
    } catch (e) {
      res.status(502).json({ error: 'price_lookup_failed', message: String(e.message || e) });
    }
  });

  // ── Live stats for the website and for judges ──────────────────────────────
  app.get('/v1/stats', (_req, res) => {
    const file = join(DATA, 'events.jsonl');
    const ev = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((e) => e && e.net === NET) : [];
    const count = (k) => ev.filter((e) => e.kind === k).length;
    const paidEv = ev.filter((e) => e.kind === 'paid' || (e.kind === 'watch' && e.billing === 'paid'));
    const served = ev.filter((e) => e.kind === 'free' || e.kind === 'paid' || e.kind === 'watch');
    const ws = Object.values(watchStore);
    res.json({
      network: X402.caip, explorer: X402.explorer, payTo: PAY_TO, price: priceText, pays: accepts.map((a) => a.price.extra.name), freePerHumanPerDay: tiersPublic,
      since: ev[0]?.ts,
      totals: {
        agentAnswers: served.length, free: count('free') + ev.filter((e) => e.kind === 'watch' && e.billing === 'free').length, paid: paidEv.length,
        watches: { created: count('watch'), active: ws.filter((w) => w.status === 'watching').length, hits: count('watch_hit') },
        householdTierHumans: new Set(served.filter((e) => e.tier === 'household').map((e) => e.human)).size,
        refused: ev.filter((e) => e.kind === 'refused' && (e.via ?? 'api') === 'api').length,
        refusedFromWebsiteButton: ev.filter((e) => e.kind === 'refused' && e.via === 'browser').length, demo: count('demo'),
        humans: new Set(served.map((e) => e.human)).size, agents: new Set(served.map((e) => e.agent)).size,
        humansByCountry: Object.fromEntries([...served.reduce((m, e) => (e.country ? m.set(e.country, (m.get(e.country) ?? new Set()).add(e.human)) : m), new Map())].map(([c, h]) => [c, h.size])),
        adultHumans: new Set(served.filter((e) => e.adult === true).map((e) => e.human)).size,
        usdcEarned: +(paidEv.reduce((s, e) => s + (e.usdc ?? Number(PRICE_ATOMIC) / 1e6), 0)).toFixed(6),
        // Our own agents are a demo of the mechanism, not traction: count them apart from everyone else.
        byWho: (() => {
          const team = new Set(o.teamHumans || []);
          const split = (list) => ({ team: list.filter((e) => team.has(e.human)).length, outside: list.filter((e) => !team.has(e.human)).length });
          const out = served.filter((e) => !team.has(e.human));
          return { answers: split(served), paid: split(paidEv), outsideHumans: new Set(out.map((e) => e.human)).size,
            outsideUsdc: +(out.filter((e) => paidEv.includes(e)).reduce((s, e) => s + (e.usdc ?? Number(PRICE_ATOMIC) / 1e6), 0)).toFixed(6),
            note: team.size ? 'team = the builder\'s own agents (one person, Self #211 and #212): a demo, not traction' : 'team not configured' };
        })(),
      },
      settlements: paidEv.filter((e) => e.settlement?.tx).slice(-10).reverse().map((e) => ({ ts: e.ts, tx: e.settlement.tx, payer: e.settlement.payer, q: e.q })),
      recent: ev.filter((e) => e.kind !== 'demo' && (e.via ?? 'api') === 'api').slice(-15).reverse().map((e) => ({
        ts: e.ts, kind: e.kind, q: e.q, answer: e.answer, agentId: e.agentId, agent: e.agent && `${e.agent.slice(0, 6)}…${e.agent.slice(-4)}`,
        reason: e.reason, tx: e.settlement?.tx,
      })),
    });
  });

  app.locals.checkWatches = checkWatches;
  return app;
}
