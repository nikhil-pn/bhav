// The household agent at dailyfish.in through Agent Vault, one stage at a time.
//
//   node scripts/dailyfish.mjs inspect [--qty 1]   guest look at checkout, no vault values (payment methods, total)
//   node scripts/dailyfish.mjs signup               vault login (owner approves) → register → set-password link from
//                                                   the owner's inbox (BHAV_MAIL_LINK_CMD) → sign in
//   node scripts/dailyfish.mjs signin               sign in with the vault login and confirm
//   node scripts/dailyfish.mjs checkout [--qty 1] [--address home] [--place]   vault-filled checkout, cash on delivery
//
// Env: AGENTVAULT_API_KEY (or SELF_AGENT_PAY_API_KEY), BHAV_OWNER_EMAIL (signup), BHAV_MAIL_LINK_CMD (prints the link).
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { DAILYFISH, openBrowser, inspectCheckout, requestDailyfishLogin, dailyfishLogin, register, requestReset, setPassword, signIn, isSignedIn, checkout } from '../src/vault-dailyfish.mjs';

const [stage = 'inspect', ...rest] = process.argv.slice(2);
const opt = (n, d) => (rest.includes(n) ? rest[rest.indexOf(n) + 1] : d);
mkdirSync('docs/proof', { recursive: true });
const LOG = `docs/proof/dailyfish-${new Date().toISOString().slice(0, 10)}.log`;
const log = (step, extra = {}) => {
  const line = JSON.stringify({ ts: new Date().toISOString(), site: DAILYFISH.site, stage, step, ...extra });
  console.log(line); appendFileSync(LOG, line + '\n');
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await openBrowser({ tunnel: rest.includes('--no-tunnel') ? false : true });
const page = await browser.newPage();
try {
  if (stage === 'inspect') {
    const r = await inspectCheckout(page, { qty: Number(opt('--qty', 1)), log });
    log('inspected', { items: r.items, methods: r.methods });
    console.log(typeof r.snapshot === 'string' ? r.snapshot.slice(0, 6000) : JSON.stringify(r.snapshot).slice(0, 6000));
  } else if (stage === 'signup') {
    const email = process.env.BHAV_OWNER_EMAIL;
    if (!email) throw new Error('set BHAV_OWNER_EMAIL (the inbox Dailyfish will write to)');
    const login = await requestDailyfishLogin(email, { log, stateFile: process.env.BHAV_DAILYFISH_STATE || `${process.env.HOME}/.config/pi/bhav-dailyfish-signup.json` });
    const reg = await register(page, login, log);
    if (!reg.ok) throw new Error(reg.step);
    // Dailyfish emails a set-password link. Read it from the owner's inbox (the site's own confirmation email).
    let link = null;
    for (let i = 0; i < 24 && !link; i++) {
      await sleep(10_000);
      try { link = execFileSync('sh', ['-c', process.env.BHAV_MAIL_LINK_CMD], { encoding: 'utf8' }).trim() || null; } catch { link = null; }
    }
    if (!link) throw new Error('no set-password email from Dailyfish within 4 minutes');
    log('set_password_link_received');                       // the link itself is never logged
    const sp = await setPassword(page, link, login, log);
    if (!sp.ok) throw new Error(sp.step);
    const si = await signIn(page, login, log);
    log('done', { signedIn: si.ok });
  } else if (stage === 'reset') {
    // The account exists but no set-password email came: lost-password → emailed link → vault password → sign in.
    const login = await dailyfishLogin();
    if (!login) throw new Error('no dailyfish.in login in Agent Vault yet: run signup first');
    const rr = await requestReset(page, login, log);
    if (!rr.ok) throw new Error('reset refused by the site');
    let link = null;
    for (let i = 0; i < 36 && !link; i++) {
      await sleep(10_000);
      try { link = execFileSync('sh', ['-c', process.env.BHAV_MAIL_LINK_CMD], { encoding: 'utf8' }).trim() || null; } catch { link = null; }
    }
    if (!link) throw new Error('no reset email from Dailyfish within 6 minutes');
    log('reset_link_received');                               // the link itself is never logged
    const sp = await setPassword(page, link, login, log);
    if (!sp.ok) throw new Error(sp.step);
    const si = await signIn(page, login, log);
    log('done', { signedIn: si.ok });
  } else if (stage === 'signin') {
    const login = await dailyfishLogin();
    if (!login) throw new Error('no dailyfish.in login in Agent Vault yet: run signup first');
    const si = await signIn(page, login, log);
    log('done', { signedIn: si.ok, confirmed: si.ok ? await isSignedIn(page) : false });
  } else if (stage === 'checkout') {
    // node scripts/dailyfish.mjs checkout [--qty 1] [--address home] [--place]
    const { listTokens } = await import('@agentvault/playwright');
    const login = await dailyfishLogin();
    if (!login) throw new Error('no dailyfish.in login in Agent Vault yet: run signup first');
    const si = await signIn(page, login, log);
    if (!si.ok) throw new Error(si.step);
    const catalog = await listTokens({ url: DAILYFISH.checkout });
    const r = await checkout(page, catalog, { qty: Number(opt('--qty', 1)), addressLabel: opt('--address', 'home'), place: rest.includes('--place'), log });
    log('done', r);
  } else {
    throw new Error(`unknown stage ${stage}`);
  }
} catch (e) {
  log('error', { code: e.code, message: String(e.message).slice(0, 300) });
  process.exitCode = 1;
} finally {
  await browser.close().catch(() => {});
}
