// The household agent's whole job, end to end: Bhav decides, Agent Vault acts only when the apps can't.
//   1. Self Agent ID: it proves a real human is behind it and asks Bhav for the cheapest price
//      (free answers first, then $0.01 USDC over x402 on Celo). Its buyer checks Bhav is a verified human too.
//   2. Decide: in stock at a normal price on Zepto / Blinkit / Instamart → done. Those apps sign in by phone OTP,
//      which stays the owner's, so the agent tells the owner where to order and spends nothing more.
//      Out of stock, or above its usual price → fall back:
//   3. Agent Vault wallet: it pays $0.04 on Buy (Google Places) for supermarkets open nearby, from the owner's
//      Agent Vault wallet, under the agent card's weekly grocery-research budget.
//   4. Agent Vault store: it signs in to dailyfish.in (Kochi) with a vault-minted password and prepares the order with
//      the owner's name, phone and address as vault tokens; cash on delivery. --place places it (once).
//   5. Agent Vault limit (--limit): it keeps looking up until the weekly budget would be passed; Agent Vault refuses.
// Usage: node scripts/household.mjs "chicken curry cut" [--fallback] [--place] [--limit] [--qty 1]
//   --fallback : take the fallback path even if the apps are fine (to show it end to end; the log says so)
// Env: AGENTVAULT_API_KEY (~/.config/pi/bhav.env), BHAV_BUYER_ENV (Self Agent ID key), BHAV_URL, BHAV_AREA.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBuyerFetch, readReceipt } from '../src/agent.mjs';
import { nearbyStores } from '../src/household.mjs';
import { DAILYFISH, openBrowser, dailyfishLogin, signIn, checkout } from '../src/vault-dailyfish.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const item = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--qty') || 'chicken curry cut';
const base = process.env.BHAV_URL || 'https://devbox.tail84790b.ts.net';

for (const f of [`${homedir()}/.config/pi/bhav.env`]) {
  try { for (const l of readFileSync(f, 'utf8').split('\n')) { const m = l.match(/^(AGENTVAULT_API_KEY)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim(); } } catch {}
}
mkdirSync(join(ROOT, '.data'), { recursive: true });
const record = (step, detail = {}) => appendFileSync(join(ROOT, '.data', 'household.jsonl'), JSON.stringify({ ts: new Date().toISOString(), item, step, ...detail }) + '\n');
const say = (n, text) => console.log(`\n[${n}] ${text}`);
const results = {};

// 1. Ask Bhav as a human-backed agent.
say(1, `Asking Bhav for "${item}" as Self Agent ID #212 (human-backed; it also checks Bhav is a verified human before paying)…`);
const key = readFileSync(process.env.BHAV_BUYER_ENV || `${homedir()}/.config/pi/bhav-buyer.env`, 'utf8').match(/^BUYER_PRIVATE_KEY=(.*)$/m)[1].trim();
const buyer = createBuyerFetch({ privateKey: key, net: 'mainnet' });
const res = await buyer.fetch(`${base}/v1/quote?q=${encodeURIComponent(item)}`);
const body = await res.json().catch(() => ({}));
const receipt = readReceipt(res);
results.self = { status: res.status, answer: body.answer, verdict: body.best?.deal?.verdict, store: body.best?.platform, billing: body.billing, tx: receipt?.transaction, buyWindow: body.buyWindow };
console.log(`    ${res.status} · ${body.answer ?? body.error}`);
console.log(`    billing: ${JSON.stringify(body.billing)}${receipt?.transaction ? ` · x402 tx ${receipt.transaction}` : ''}`);
if (body.buyWindow?.pattern) console.log(`    usually cheapest around ${body.buyWindow.cheapestAround} (${body.buyWindow.gapPct}% below its dearest hour)`);
record('self_agent_id_quote', results.self);
if (res.status !== 200) process.exit(1);

// 2. Decide.
const appsCanServe = !!body.best && results.self.verdict !== 'pricier';
const fallback = !appsCanServe || flag('--fallback');
say(2, appsCanServe
  ? `The apps can serve it: ${body.best.platform} is cheapest${results.self.verdict === 'deal' ? ' and it is a deal' : ''}. ${flag('--fallback') ? 'Taking the fallback anyway (--fallback, for the demo).' : 'Order there (your phone OTP); nothing more to spend.'}`
  : `The apps can't serve it well (${body.best ? 'above its usual price' : 'not in stock'}): falling back to Agent Vault.`);
record('decision', { appsCanServe, fallback, forced: flag('--fallback') });

if (fallback) {
  // 3. Pay for a store lookup from the Agent Vault wallet.
  say(3, 'Paying $0.04 on Buy (Google Places) from the Agent Vault wallet: supermarkets open nearby…');
  const r = await nearbyStores(process.env.BHAV_AREA || 'Kakkanad, Kochi', { waitSeconds: 120 });
  results.stores = { paid: r.paid, refused: r.refused, code: r.code, message: r.message, amount: r.amount, tx: r.txHash, stores: r.stores };
  console.log(r.paid ? `    paid ${r.amount} ${r.token} · tx ${r.txHash}` : `    not paid: ${r.code || ''} ${r.message || ''}`);
  for (const st of r.stores || []) console.log(`      ${st.openNow ? 'open  ' : 'closed'} ${st.name} (${st.rating ?? '-'}) · ${st.address}`);
  record('agent_vault_buy_payment', results.stores);

  // 4. Order at a Kochi store through Agent Vault.
  say(4, `Signing in to ${DAILYFISH.site} with the vault login and preparing ${opt('--qty', 1)} × ${DAILYFISH.product.name} (cash on delivery)…`);
  const login = await dailyfishLogin();
  if (!login) { console.log('    no dailyfish.in login in Agent Vault yet: run `node scripts/dailyfish.mjs signup`'); }
  else {
    const { listTokens } = await import('@agentvault/playwright');
    const browser = await openBrowser();
    const page = await browser.newPage();
    const log = (step, d) => { console.log(`    · ${step}${d && Object.keys(d).length ? ' ' + JSON.stringify(d) : ''}`); record('dailyfish_' + step, d); };
    try {
      const si = await signIn(page, login, log);
      if (si.ok) {
        const catalog = await listTokens({ url: DAILYFISH.checkout });
        results.order = await checkout(page, catalog, { qty: Number(opt('--qty', 1)), place: flag('--place'), log });
        console.log(`    → ${results.order.step}${results.order.message ? ': ' + results.order.message : ''}`);
      } else results.order = { ok: false, step: si.step };
    } finally { await browser.close().catch(() => {}); }
  }
}

// 5. The weekly budget, hit on purpose.
if (flag('--limit')) {
  say(5, 'Looking up again until the weekly grocery-research budget runs out…');
  for (let i = 1; i <= 4; i++) {
    const r = await nearbyStores('Edappally, Kochi');
    if (r.paid) { console.log(`    lookup ${i}: paid ${r.amount} USDC · tx ${r.txHash}`); continue; }
    results.limit = { lookup: i, refused: r.refused, code: r.code, message: r.message };
    console.log(r.refused ? `    lookup ${i}: refused by Agent Vault: ${r.code} · ${r.message}` : `    lookup ${i}: ${r.pending ? 'waiting for the owner' : 'not paid'}`);
    break;
  }
  record('agent_vault_limit', results.limit ?? { refused: false });
}

console.log('\n' + JSON.stringify(results, null, 1).slice(0, 3000));
