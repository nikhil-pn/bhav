// The household agent at keralaspicesonline.com through Agent Vault. Nothing is ever ordered.
//   node scripts/keralaspices.mjs signup    vault login (account holder approves) → register (email + vault password) → signed in
//   node scripts/keralaspices.mjs signin    a fresh session signs in with the vault login and confirms the account page
// Env: AGENTVAULT_API_KEY (or SELF_AGENT_PAY_API_KEY), BHAV_OWNER_EMAIL (signup).
import { appendFileSync, mkdirSync } from 'node:fs';
import { KS, openBrowser, requestKsLogin, ksLogin, register, signIn } from '../src/vault-keralaspices.mjs';

const stage = process.argv[2] || 'signin';
mkdirSync('docs/proof', { recursive: true });
const LOG = `docs/proof/keralaspices-${new Date().toISOString().slice(0, 10)}.log`;
const log = (step, extra = {}) => {
  const line = JSON.stringify({ ts: new Date().toISOString(), site: KS.site, stage, step, ...extra });
  console.log(line); appendFileSync(LOG, line + '\n');
};

const browser = await openBrowser({ tunnel: true });
const page = await browser.newPage();
try {
  if (stage === 'signup') {
    const email = process.env.BHAV_OWNER_EMAIL;
    if (!email) throw new Error('set BHAV_OWNER_EMAIL');
    const login = await requestKsLogin(email, { log, stateFile: `${process.env.HOME}/.config/pi/bhav-keralaspices-signup.json` });
    const r = await register(page, login, log);
    const si = r.ok && !r.existing ? { ok: true } : await signIn(page, login, log);
    log('done', { signedIn: si.ok });
  } else if (stage === 'signin') {
    const login = await ksLogin();
    if (!login) throw new Error('no keralaspicesonline.com login in Agent Vault yet: run signup first');
    const si = await signIn(page, login, log);
    log('done', { signedIn: si.ok });
  } else throw new Error(`unknown stage ${stage}`);
} catch (e) {
  log('error', { code: e.code, message: String(e.message).slice(0, 300) });
  process.exitCode = 1;
} finally {
  await browser.close().catch(() => {});
}
