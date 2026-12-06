// The household agent's Kochi grocery account through Agent Vault: dailyfish.in (Ernakulam).
// Why Dailyfish: it delivers in Kochi and sells the item Bhav tracks (chicken skinless curry cut, 450 g), and it signs in
// with a password (WooCommerce), so Agent Vault holds a secret the agent never sees. Zepto, Blinkit and Instamart sign in
// with a phone OTP only, which leaves the vault nothing to hold.
//
// Rules the code keeps: the browser exits from the owner's own connection (Agent Vault tunnel, required); a captcha, an
// emailed code, a CVV or a bank OTP is always the owner's (handed to their phone); the agent reads only the site's own
// confirmation email (the set-password link), as Agent Vault's agent-signup guide describes; it never clicks "place
// order" twice; every price it reads is a single page view a person would make, not a scrape.
import { chromium, tokensForUrl, createLogin, awaitSignupApproval } from '@agentvault/playwright';
import { vaultEnv, API_URL } from './vault.mjs';

export const DAILYFISH = {
  site: 'dailyfish.in',
  account: 'https://dailyfish.in/my-account/',
  cart: 'https://dailyfish.in/cart/',
  checkout: 'https://dailyfish.in/checkout/',
  // Suguna Chicken Skinless Curry Cut 450 g (the item Bhav watches on the three quick-commerce apps)
  product: { id: 62, name: 'Suguna Chicken Skinless Curry Cut 450 g', url: 'https://dailyfish.in/product/suguna-chicken-skinless-curry-cut-450-gm/' },
};
const PAYMENT_METHODS = ['cod', 'razorpay', 'phonepe', 'cashfree', 'payu', 'paytm', 'stripe', 'ccavenue', 'easebuzz', 'instamojo', 'bacs', 'cheque', 'ppcp-gateway', 'paypal'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A proxy browser that exits from the owner's connection (fails closed if the tunnel is down). */
export async function openBrowser({ tunnel = true } = {}) {
  const { apiKey, proxyUrl } = vaultEnv();
  return chromium.launch({ apiKey, proxyUrl, tunnel });
}

/** The dailyfish.in login this key may use (tokens only), or null. */
export async function dailyfishLogin() {
  const { apiKey } = vaultEnv();
  const { logins = [] } = await tokensForUrl(DAILYFISH.account, { apiKey, baseUrl: API_URL });
  return logins[0] || null;
}

/** File a signup request (once); the owner approves it in Agent Vault. Returns the approved login (tokens only). */
export async function requestDailyfishLogin(email, { log = () => {}, timeoutMs = 15 * 60_000 } = {}) {
  const { apiKey } = vaultEnv();
  const existing = await dailyfishLogin();
  if (existing) return existing;
  const { requestId, status } = await createLogin({ website: DAILYFISH.site, email, apiKey, baseUrl: API_URL });
  log('signup_requested', { status });
  const { login } = await awaitSignupApproval({ requestId, apiKey, baseUrl: API_URL, timeoutMs });
  log('signup_approved');
  return login;
}

/** A captcha on screen goes to the owner's phone; returns the handoff outcome or null if none was needed. */
export async function captchaToOwner(page, log = () => {}) {
  const d = await page.detectChallenge().catch(() => ({ detected: false }));
  if (!d.detected || d.ambiguousOnly || !(d.types || [d.type]).includes('captcha')) return null;
  log('captcha_to_owner');
  const h = await page.requestChallengeHandoff();
  log('owner_finished_captcha', { outcome: h.outcome, seconds: Math.round(h.durationMs / 1000) });
  return h;
}

/** Guest look at the checkout with NO vault values filled (snapshots still allowed): payment methods and total. */
export async function inspectCheckout(page, { qty = 1, log = () => {} } = {}) {
  await page.goto(`https://dailyfish.in/?add-to-cart=${DAILYFISH.product.id}&quantity=${qty}`, { waitUntil: 'domcontentloaded' });
  await sleep(2500);
  await page.goto(DAILYFISH.cart, { waitUntil: 'domcontentloaded' });
  const items = await page.locator('.woocommerce-cart-form__cart-item, .cart_item').count().catch(() => 0);
  log('cart', { items });
  await page.goto(DAILYFISH.checkout, { waitUntil: 'domcontentloaded' });
  await sleep(4000);
  const methods = [];
  for (const m of PAYMENT_METHODS) if (await page.locator(`#payment_method_${m}`).count().catch(() => 0)) methods.push(m);
  const snap = await page.snapshot().catch((e) => ({ error: e.code || e.message }));
  return { items, methods, snapshot: snap };
}

/** Register with an email token; Dailyfish then emails a set-password link to the account holder's inbox. */
export async function register(page, login, log = () => {}) {
  await page.goto(DAILYFISH.account, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#reg_email', { state: 'visible', timeout: 30000 });
  await page.fill('#reg_email', login.tokens.email);          // a token; the proxy types the real address
  const h = await captchaToOwner(page, log);
  if (h && !['solved', 'completed'].includes(h.outcome)) return { ok: false, step: 'captcha_' + h.outcome };
  await page.click('button[name="register"]');
  log('register_submitted');
  await sleep(5000);
  return { ok: true };
}

/** Open the emailed set-password link in THIS session and set the vault-minted password (both fields). */
export async function setPassword(page, link, login, log = () => {}) {
  await page.goto(link, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#password_1', { state: 'visible', timeout: 30000 });
  await page.fill('#password_1', login.tokens.password);
  await page.fill('#password_2', login.tokens.password);
  const h = await captchaToOwner(page, log);
  if (h && !['solved', 'completed'].includes(h.outcome)) return { ok: false, step: 'captcha_' + h.outcome };
  await page.click('form.woocommerce-ResetPassword button[type="submit"], button[value="Save"]');
  log('password_set_submitted');
  await sleep(5000);
  return { ok: true };
}

/** Signed-in marker: the account navigation / logout link (never recordOutcome here). */
export async function isSignedIn(page) {
  await page.goto(DAILYFISH.account, { waitUntil: 'domcontentloaded' });
  await sleep(2500);
  const nav = await page.locator('.woocommerce-MyAccount-navigation, a[href*="customer-logout"]').count().catch(() => 0);
  const loginForm = await page.locator('#username').count().catch(() => 0);
  return nav > 0 && loginForm === 0;
}

/** Sign in with the vault login (email + password tokens). */
export async function signIn(page, login, log = () => {}) {
  await page.goto(DAILYFISH.account, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#username', { state: 'visible', timeout: 30000 });
  await page.fill('#username', login.tokens.email);
  await page.fill('#password', login.tokens.password);
  const h = await captchaToOwner(page, log);
  if (h && !['solved', 'completed'].includes(h.outcome)) return { ok: false, step: 'captcha_' + h.outcome };
  await page.click('button[name="login"]');
  log('login_submitted');
  await sleep(5000);
  const ok = await isSignedIn(page);
  log(ok ? 'signed_in' : 'not_signed_in');
  return { ok, step: ok ? 'signed_in' : 'not_signed_in' };
}
