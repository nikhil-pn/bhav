// The household agent's Kerala grocery account through Agent Vault: keralaspicesonline.com (Kerala spices, dry fruits).
// Why this store: it signs up with email + password in ONE form (WooCommerce, no emailed link), so Agent Vault mints the
// password, the proxy types it, and the agent never sees it. dailyfish.in (Kochi) was tried first: its account and
// password-reset emails never arrive, so no password can be set there (docs/proof/dailyfish-2026-12-06.log).
// Rules: tunnelled browser (owner's own connection); a captcha is always the owner's; nothing is ever ordered here.
import { tokensForUrl, createLogin, awaitSignupApproval } from '@agentvault/playwright';
import { vaultEnv, API_URL } from './vault.mjs';
import { captchaToOwner } from './vault-dailyfish.mjs';
export { openBrowser } from './vault-dailyfish.mjs';

export const KS = { site: 'keralaspicesonline.com', account: 'https://www.keralaspicesonline.com/my-account/' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function ksLogin() {
  const { apiKey } = vaultEnv();
  const { logins = [] } = await tokensForUrl(KS.account, { apiKey, baseUrl: API_URL });
  return logins[0] || null;
}

/** File (or resume) a signup request; the account holder approves it in Agent Vault. Tokens only come back. */
export async function requestKsLogin(email, { log = () => {}, timeoutMs = 15 * 60_000, stateFile } = {}) {
  const { apiKey } = vaultEnv();
  const existing = await ksLogin();
  if (existing) return existing;
  const { readFileSync, writeFileSync, existsSync } = await import('node:fs');
  let requestId = stateFile && existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')).requestId : null;
  if (requestId) log('signup_resumed');
  else {
    const r = await createLogin({ website: KS.site, email, apiKey, baseUrl: API_URL });
    requestId = r.requestId;
    if (stateFile) writeFileSync(stateFile, JSON.stringify({ requestId, at: new Date().toISOString() }), { mode: 0o600 });
    log('signup_requested', { status: r.status });
  }
  const { login } = await awaitSignupApproval({ requestId, apiKey, baseUrl: API_URL, timeoutMs });
  log('signup_approved');
  return login;
}

/** Signed in: the WooCommerce account navigation is on the page and the login form is not. */
export async function isSignedIn(page) {
  await page.goto(KS.account, { waitUntil: 'domcontentloaded' });
  await sleep(3000);
  const nav = await page.locator('.woocommerce-MyAccount-navigation, a[href*="customer-logout"]').count().catch(() => 0);
  const form = await page.locator('#username').count().catch(() => 0);
  return nav > 0 && form === 0;
}

/** Register with the vault's email + password tokens (one form), then confirm the account page. */
export async function register(page, login, log = () => {}) {
  await page.goto(KS.account, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#reg_email', { state: 'visible', timeout: 30000 });
  await page.fill('#reg_email', login.tokens.email);
  await page.fill('#reg_password', login.tokens.password);
  const h = await captchaToOwner(page, log);
  if (h && !['solved', 'completed'].includes(h.outcome)) return { ok: false, step: 'captcha_' + h.outcome };
  await page.click('button[name="register"]');
  log('register_submitted');
  await sleep(6000);
  const seen = await page.observe().catch(() => ({}));
  const text = (seen.errorText || []).join(' ');
  if (/already registered/i.test(text)) { log('already_registered'); return { ok: true, existing: true }; }
  const ok = await isSignedIn(page);
  log(ok ? 'signed_in_after_register' : 'register_not_confirmed', { siteText: text.slice(0, 160) || null });
  return { ok };
}

/** Sign in with the vault login. */
export async function signIn(page, login, log = () => {}) {
  await page.goto(KS.account, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#username', { state: 'visible', timeout: 30000 });
  await page.fill('#username', login.tokens.email);
  await page.fill('#password', login.tokens.password);
  const h = await captchaToOwner(page, log);
  if (h && !['solved', 'completed'].includes(h.outcome)) return { ok: false, step: 'captcha_' + h.outcome };
  await page.click('button[name="login"]');
  log('login_submitted');
  await sleep(6000);
  const ok = await isSignedIn(page);
  log(ok ? 'signed_in' : 'not_signed_in');
  return { ok };
}
