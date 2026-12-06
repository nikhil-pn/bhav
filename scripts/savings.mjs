// What Bhav saves a Kochi household, computed from our own price archive (re-run it yourself).
//
//   node scripts/savings.mjs [archive.jsonl] [--out data/savings.json]
//
// Method (stated in the output too):
// - For each item and each hour, take each store's cheapest IN-STOCK offer on a comparable basis
//   (₹ per kg for chicken, ₹ per egg for eggs). Hours where fewer than two stores answered are skipped.
// - "cheapest" = the best of the stores that hour; "dearest store's best" = the worst of those per-store bests,
//   i.e. what you pay if you always open the wrong app; "typical" = the average of the per-store bests (a random app).
// - Comparison is across brands; delivery fees and coupons are not included.
// - Buy windows: median cheapest price by IST hour of day.
import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname } from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const FILE = args.find((a) => !a.startsWith('--') && a !== opt('--out')) || process.env.BHAV_PRICE_ARCHIVE
  || `${process.env.HOME}/personal-intelligence/tools/pricewatch/state/history.jsonl`;
const OUT = opt('--out', null);

const ITEMS = {
  'chicken curry cut': { match: (w) => /curry-cut/.test(w) && !/-link-/.test(w), field: 'pricePerKg', unit: '₹/kg', sane: [100, 1500] },
  'chicken breast': { match: (w) => /chicken-breast/.test(w) && !/-link-/.test(w), field: 'pricePerKg', unit: '₹/kg', sane: [150, 2000] },
  eggs: { match: (w) => /eggs-/.test(w), field: 'pricePerUnit', unit: '₹/egg', sane: [3, 30] },
};
// item -> hour -> platform -> best price
const best = Object.fromEntries(Object.keys(ITEMS).map((k) => [k, new Map()]));
let rows = 0; let first = null; let last = null;

const rl = createInterface({ input: createReadStream(FILE), crlfDelay: Infinity });
for await (const line of rl) {
  if (!line) continue;
  let r; try { r = JSON.parse(line); } catch { continue; }
  rows++;
  if (r.outOfStock) continue;
  for (const [item, spec] of Object.entries(ITEMS)) {
    if (!spec.match(r.watch || '')) continue;
    const v = Number(r[spec.field]);
    if (!(v >= spec.sane[0] && v <= spec.sane[1])) continue;
    const hour = r.ts.slice(0, 13);
    first ??= r.ts; last = r.ts;
    const h = best[item].get(hour) || {};
    if (h[r.platform] === undefined || v < h[r.platform]) h[r.platform] = v;
    best[item].set(hour, h);
  }
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const r2 = (x) => Math.round(x * 100) / 100;

const items = {};
for (const [item, hours] of Object.entries(best)) {
  const cheap = []; const dear = []; const avg = []; const gaps = []; const wins = {}; const byIstHour = {};
  for (const [hour, stores] of hours) {
    const v = Object.values(stores);
    if (v.length < 2) continue;
    const lo = Math.min(...v); const hi = Math.max(...v);
    cheap.push(lo); dear.push(hi); avg.push(v.reduce((s, x) => s + x, 0) / v.length); gaps.push((hi - lo) / hi);
    const winners = Object.entries(stores).filter(([, x]) => x === lo).map(([p]) => p); // ties share the hour
    for (const w of winners) wins[w] = (wins[w] || 0) + 1 / winners.length;
    // IST = UTC+5:30, so the UTC hour h covers (h+5):30 to (h+6):30 IST; keep the UTC bucket and label it in IST.
    (byIstHour[Number(hour.slice(11, 13))] ||= []).push(lo);
  }
  const n = cheap.length;
  const perStore = {};
  for (const [, stores] of hours) for (const [p, x] of Object.entries(stores)) (perStore[p] ||= []).push(x);
  const istLabel = (h) => `${String((h + 5) % 24).padStart(2, '0')}:30–${String((h + 6) % 24).padStart(2, '0')}:30 IST`;
  const hourMedians = Object.entries(byIstHour).filter(([, a]) => a.length >= 20).map(([h, a]) => [Number(h), median(a)]).sort((a, b) => a[1] - b[1]);
  items[item] = {
    unit: ITEMS[item].unit, hoursCompared: n,
    medianCheapest: r2(median(cheap)), medianDearestStoreBest: r2(median(dear)), medianTypical: r2(median(avg)),
    medianGapPct: r2(median(gaps) * 100), p10Cheapest: r2(pct(cheap, 0.1)),
    medianBestByStore: Object.fromEntries(Object.entries(perStore).map(([p, a]) => [p, r2(median(a))])),
    cheapestStoreShare: Object.fromEntries(Object.entries(wins).sort((a, b) => b[1] - a[1]).map(([k, c]) => [k, r2((c / n) * 100)])),
    bestIstHours: hourMedians.slice(0, 3).map(([h, v]) => ({ hour: istLabel(h), medianCheapest: r2(v) })),
    worstIstHour: hourMedians.length ? { hour: istLabel(hourMedians.at(-1)[0]), medianCheapest: r2(hourMedians.at(-1)[1]) } : null,
  };
}

// A weekly basket for one Kochi household: 2 kg chicken curry cut + 30 eggs.
const basket = [['chicken curry cut', 2], ['eggs', 30]];
const cost = (k) => basket.reduce((s, [it, q]) => s + items[it][k] * q, 0);
const week = { cheapest: r2(cost('medianCheapest')), typicalApp: r2(cost('medianTypical')), dearestApp: r2(cost('medianDearestStoreBest')) };
const out = {
  source: 'Bhav price archive (our own tracker of Zepto, Blinkit, Instamart in Kochi)', rows, from: first, to: last,
  method: 'Per hour, each store\'s cheapest in-stock offer per kg / per egg; hours with ≥2 stores. Across brands; delivery fees and coupons excluded.',
  items,
  weeklyBasket: {
    contents: '2 kg chicken curry cut + 30 eggs', costAtCheapest: week.cheapest, costAtTypicalApp: week.typicalApp, costAtDearestApp: week.dearestApp,
    savedVsTypicalApp: r2(week.typicalApp - week.cheapest), savedVsDearestApp: r2(week.dearestApp - week.cheapest),
    savedPerYearVsTypicalApp: Math.round((week.typicalApp - week.cheapest) * 52), savedPerYearVsDearestApp: Math.round((week.dearestApp - week.cheapest) * 52),
  },
  generatedAt: new Date().toISOString(),
};
if (OUT) { mkdirSync(dirname(OUT), { recursive: true }); writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n'); }
console.log(JSON.stringify(out, null, 2));
