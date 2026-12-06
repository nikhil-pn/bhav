// BhavWatch on Celo mainnet, step by step (every transaction carries Bhav's attribution tag).
//
//   node scripts/watch-demo.mjs status
//   node scripts/watch-demo.mjs open  --as household --item "eggs 30" --target 850 --unit 1 [--days 3]
//   node scripts/watch-demo.mjs try   --as bhav|bot  --item "milk 1 litre" --target 6000 --unit 0
//        sends the open on chain WITHOUT pre-flight, so a refusal is a real reverted transaction on Celoscan
//   node scripts/watch-demo.mjs fill  --id 1      live price from Bhav → EIP-712 attestation by Bhav → fill()
//   node scripts/watch-demo.mjs keep             fill every open watch that hit, refund every expired one (the timer runs this)
//
// Agents: household = Self #212 (~/.config/pi/bhav-buyer.env BUYER_PRIVATE_KEY), bhav = Self #211, the same person
// (~/.config/pi/bhav.env BHAV_AGENT_PRIVATE_KEY, also the attester), bot = a wallet with no Self Agent ID
// (BHAV_BOT_ENV file with BOT_PRIVATE_KEY). Units: 0 per kg/litre, 1 per piece, 2 per pack. Targets in paise.
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { createPublicClient, createWalletClient, http, fallback, encodeFunctionData, decodeErrorResult, erc20Abi, getAddress, parseEventLogs } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { celo } from 'viem/chains';
import { withAttribution } from '@celo/attribution-tags';
import { BHAV_WATCH_ABI, attest, readWatch, listOpen, hashText } from '../src/watch-chain.mjs';

const DEPLOY = JSON.parse(readFileSync(new URL('../deployments/celo.json', import.meta.url), 'utf8')).BhavWatch;
const WATCH = getAddress(DEPLOY.address);
const TAG = 'celo_bc5d483f879e';
const args = process.argv.slice(2);
const cmd = args[0] || 'status';
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const keyFrom = (file, name) => readFileSync(file, 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1]?.trim();
const KEYS = {
  household: () => keyFrom(`${homedir()}/.config/pi/bhav-buyer.env`, 'BUYER_PRIVATE_KEY'),
  bhav: () => keyFrom(`${homedir()}/.config/pi/bhav.env`, 'BHAV_AGENT_PRIVATE_KEY'),
  bot: () => { const f = process.env.BHAV_BOT_ENV || `${homedir()}/.config/pi/bhav-bot.env`; if (!existsSync(f)) throw new Error(`no bot key at ${f}`); return keyFrom(f, 'BOT_PRIVATE_KEY'); },
};
const transport = fallback([http('https://forno.celo.org', { retryCount: 3 }), http('https://celo.drpc.org', { retryCount: 3 })]);
const pub = createPublicClient({ chain: celo, transport });
const walletFor = (who) => {
  const account = privateKeyToAccount(KEYS[who]());
  return { account, wallet: createWalletClient({ account, chain: celo, transport }).extend(withAttribution(TAG)) };
};
const tx = (h) => `https://celoscan.io/tx/${h}`;
const fromBlock = BigInt(DEPLOY.block);

async function why(account, data) {
  try { await pub.call({ account: account.address, to: WATCH, data }); return null; }
  catch (e) {
    const raw = e?.walk?.((x) => typeof x?.data === 'string' && x.data.startsWith('0x'))?.data ?? e?.cause?.data ?? e?.data;
    try { return decodeErrorResult({ abi: BHAV_WATCH_ABI, data: raw }).errorName; } catch { return e.shortMessage || 'reverted'; }
  }
}

if (cmd === 'status') {
  const next = await pub.readContract({ address: WATCH, abi: BHAV_WATCH_ABI, functionName: 'nextId' });
  console.log(`BhavWatch ${WATCH} · next id ${next}`);
  for (let i = 1n; i < next; i++) { const w = await readWatch(i, { address: WATCH }); console.log(`  #${i} ${w.status} agent ${w.agentId} target ${w.targetPaise} paise unit ${w.unit} expiry ${new Date(w.expiry * 1000).toISOString()}`); }
  const open = await listOpen({ address: WATCH, fromBlock });
  console.log(`open: ${open.map((w) => `#${w.id} "${w.item}"`).join(', ') || 'none'}`);
} else if (cmd === 'open' || cmd === 'try') {
  const who = opt('--as', 'household');
  const { account, wallet } = walletFor(who);
  const item = opt('--item', 'eggs 30');
  const target = Number(opt('--target', 850));
  const unit = Number(opt('--unit', 1));
  const expiry = Math.floor(Date.now() / 1000) + Number(opt('--days', 3)) * 86400;
  const data = encodeFunctionData({ abi: BHAV_WATCH_ABI, functionName: 'open', args: [item, target, unit, expiry] });
  if (cmd === 'open') {
    const fee = await pub.readContract({ address: WATCH, abi: BHAV_WATCH_ABI, functionName: 'fee' });
    const token = await pub.readContract({ address: WATCH, abi: BHAV_WATCH_ABI, functionName: 'token' });
    const allowance = await pub.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [account.address, WATCH] });
    if (allowance < fee) {
      const h = await wallet.writeContract({ address: token, abi: erc20Abi, functionName: 'approve', args: [WATCH, fee * 3n] });
      await pub.waitForTransactionReceipt({ hash: h });
      console.log(`approve ${Number(fee * 3n) / 1e6} USDC · ${tx(h)}`);
      await new Promise((r) => setTimeout(r, 6000)); // let every RPC node see the allowance before the pre-flight read
    }
    const reason = await why(account, data);
    if (reason) { console.log(`would revert: ${reason} (not sent; use "try" to send it anyway)`); process.exit(1); }
  } else {
    console.log(`expected: ${await why(account, data) ?? 'success'}`);
  }
  // Price from the live gas price (+3%), not a high default cap; estimate gas when it will succeed, fix it when it won't.
  const maxFeePerGas = ((await pub.getGasPrice()) * 103n) / 100n;
  const gas = cmd === 'open' ? ((await pub.estimateGas({ account, to: WATCH, data })) * 11n) / 10n : 120_000n;
  const hash = await wallet.sendTransaction({ to: WATCH, data, gas, maxFeePerGas, maxPriorityFeePerGas: maxFeePerGas / 20n });
  const r = await pub.waitForTransactionReceipt({ hash });
  const [ev] = r.status === 'success' ? parseEventLogs({ abi: BHAV_WATCH_ABI, eventName: 'Opened', logs: r.logs }) : [];
  console.log(`${who} ${account.address} open("${item}", ${target} paise, unit ${unit}) → ${r.status}${ev ? ` · watch #${ev.args.id} (Self agent ${ev.args.agentId})` : ''} · ${tx(hash)}`);
} else if (cmd === 'fill') {
  const id = BigInt(opt('--id', 1));
  const w = await readWatch(id, { address: WATCH });
  if (!w || w.status !== 'open') throw new Error(`watch #${id} is ${w?.status ?? 'missing'}`);
  const ev = (await pub.getLogs({ address: WATCH, event: BHAV_WATCH_ABI.find((x) => x.name === 'Opened'), args: { id }, fromBlock })).at(0);
  const item = ev.args.item;
  if (hashText(item) !== w.itemHash) throw new Error('item does not match the watch');
  const base = process.env.BHAV_URL || 'http://127.0.0.1:3420';
  const q = await (await fetch(`${base}/v1/demo?q=${encodeURIComponent(item)}`, { headers: { 'x-bhav-check': 'smoke' } })).json();
  if (!q.best) throw new Error(`no live price: ${q.error || q.message}`);
  const by = ['perKg', 'perUnit', 'price'][w.unit];
  if (q.by !== by) throw new Error(`Bhav priced "${item}" ${q.by}, the watch is ${by}`);
  const pricePaise = Math.round(Number(q.best[by]) * 100);
  console.log(`live: ${q.answer}`);
  console.log(`watch #${id}: target ${w.targetPaise} paise · now ${pricePaise} paise on ${q.best.platform}`);
  if (pricePaise > w.targetPaise) { console.log('not hit yet: no fill'); process.exit(0); }
  const { account, wallet } = walletFor('bhav');
  const observedAt = Math.floor(Date.now() / 1000) - 5;
  const store = q.best.platform; const sku = String(q.best.variantId ?? q.best.id ?? q.best.name);
  const signature = await attest({ id, itemHash: w.itemHash, pricePaise, unit: w.unit, observedAt, store, sku }, account, { address: WATCH });
  const hash = await wallet.writeContract({ address: WATCH, abi: BHAV_WATCH_ABI, functionName: 'fill', args: [id, pricePaise, observedAt, store, sku, signature] });
  const r = await pub.waitForTransactionReceipt({ hash });
  console.log(`fill #${id} at ${pricePaise} paise (${store} ${q.best.name}) → ${r.status} · ${tx(hash)}`);
} else if (cmd === 'keep') {
  // The keeper (bhav-watch-keeper.timer): fill every open watch whose target is met, refund every expired one.
  // One live lookup per distinct item, through Bhav's own website lane (spaced past its 12 s gap).
  const base = process.env.BHAV_URL || 'http://127.0.0.1:3420';
  const now = Math.floor(Date.now() / 1000);
  const open = await listOpen({ address: WATCH, fromBlock });
  const { account, wallet } = walletFor('bhav');
  const quotes = new Map();
  const send = async (fn, a) => {
    const maxFeePerGas = ((await pub.getGasPrice()) * 103n) / 100n;
    const hash = await wallet.writeContract({ address: WATCH, abi: BHAV_WATCH_ABI, functionName: fn, args: a, maxFeePerGas, maxPriorityFeePerGas: maxFeePerGas / 20n });
    return { hash, status: (await pub.waitForTransactionReceipt({ hash })).status };
  };
  console.log(`${new Date().toISOString()} keeper: ${open.length} open watch(es)`);
  for (const w of open) {
    try {
      if (w.expiry < now) { const r = await send('refund', [w.id]); console.log(`  #${w.id} "${w.item}" expired → refund ${r.status} · ${tx(r.hash)}`); continue; }
      if (!quotes.has(w.item.toLowerCase())) {
        if (quotes.size) await new Promise((r) => setTimeout(r, 13_000));
        quotes.set(w.item.toLowerCase(), await (await fetch(`${base}/v1/demo?q=${encodeURIComponent(w.item)}`, { headers: { 'x-bhav-check': 'smoke' } })).json());
      }
      const q = quotes.get(w.item.toLowerCase());
      const by = ['perKg', 'perUnit', 'price'][w.unit];
      if (!q.best || q.by !== by) { console.log(`  #${w.id} "${w.item}": no comparable price now (${q.error || q.by})`); continue; }
      const pricePaise = Math.round(Number(q.best[by]) * 100);
      if (pricePaise > w.targetPaise) { console.log(`  #${w.id} "${w.item}": ${pricePaise} > target ${w.targetPaise} paise, still watching`); continue; }
      const observedAt = Math.floor(Date.now() / 1000) - 5;
      const store = q.best.platform; const sku = String(q.best.variantId ?? q.best.id ?? q.best.name);
      const signature = await attest({ id: w.id, itemHash: w.itemHash, pricePaise, unit: w.unit, observedAt, store, sku }, account, { address: WATCH });
      const r = await send('fill', [w.id, pricePaise, observedAt, store, sku, signature]);
      console.log(`  #${w.id} "${w.item}": HIT ${pricePaise} ≤ ${w.targetPaise} paise on ${store} → fill ${r.status} · ${tx(r.hash)}`);
    } catch (e) { console.log(`  #${w.id}: ${e.shortMessage || e.message}`); }
  }
} else {
  throw new Error(`unknown command ${cmd}`);
}
