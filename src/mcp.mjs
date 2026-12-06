// Bhav as an MCP server: any MCP agent (Claude Code, Claude Desktop, Cursor, Codex…) gets Bhav as tools.
// The agent's own key signs each request with its Self Agent ID and pays x402 under a hard cap,
// exactly like src/buyer.mjs. The key stays in a local file; the model never sees it.
//
//   npm run agent:new && npm run agent:link            # once: your agent key + Self Agent ID
//   claude mcp add bhav -- node /path/to/bhav/src/mcp.mjs
//
// Tools: get_price · watch_price · my_watches · stop_watch · my_agent · rate_bhav · watch_on_chain · my_onchain_watches
// Env: BHAV_BUYER_ENV (default ./my-agent.env next to the repo), BHAV_URL, BHAV_BUYER_MAX (USDC base units, default 20000 = $0.02),
//      BHAV_PAY_TOKEN (USDC | USDT; default: whichever the agent holds)
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createBuyerFetch, readReceipt, pickToken } from './agent.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const BHAV_AGENT_ID = 10088n;                                         // Bhav on the ERC-8004 Identity Registry
const REPUTATION_REGISTRY = '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63';    // ERC-8004 Reputation Registry, Celo mainnet
const BHAV_WATCH = '0x99561167749860957A6FD20302e1f531742972A6';            // BhavWatch (deployments/celo.json)
const BHAV_WATCH_BLOCK = 84663873n;

const text = (o) => ({ content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o, null, 2) }] });

/**
 * @param {object} [o]
 * @param {string} [o.base]     Bhav's URL (default BHAV_URL or the public API)
 * @param {string} [o.keyFile]  file with BUYER_PRIVATE_KEY=0x… (default BHAV_BUYER_ENV or ./my-agent.env)
 * @param {object} [o.buyerOptions]  extra createBuyerFetch options (tests point it at a local registry)
 */
export function createServer(o = {}) {
  const BASE = (o.base || process.env.BHAV_URL || 'https://devbox.tail84790b.ts.net').replace(/\/+$/, '');
  const KEY_FILE = o.keyFile || (() => { const f = process.env.BHAV_BUYER_ENV || 'my-agent.env'; return isAbsolute(f) ? f : join(ROOT, f); })();

  let buyer = null;
  let token = process.env.BHAV_PAY_TOKEN || null;
  const readKey = () => {
    if (!existsSync(KEY_FILE)) throw new Error(`No agent key at ${KEY_FILE}. Run "npm run agent:new" and "npm run agent:link" in the bhav folder first (see docs/JOIN.md).`);
    const key = readFileSync(KEY_FILE, 'utf8').match(/^BUYER_PRIVATE_KEY=(.*)$/m)?.[1]?.trim();
    if (!key) throw new Error(`${KEY_FILE} has no BUYER_PRIVATE_KEY line.`);
    return key;
  };
  async function getBuyer() {
    if (buyer) return buyer;
    const key = readKey();
    if (!token) {
      const { privateKeyToAccount } = await import('viem/accounts');
      token = await pickToken(privateKeyToAccount(key).address);
    }
    buyer = createBuyerFetch({ privateKey: key, net: 'mainnet', token, maxPerPayment: process.env.BHAV_BUYER_MAX || '20000', ...o.buyerOptions });
    return buyer;
  }
  /** Signed (and, when needed, paid) call to Bhav; returns {res, body} or a ready MCP error text. */
  async function call(path, init) {
    const b = await getBuyer();
    const res = await b.fetch(`${BASE}${path}`, init);
    const body = await res.json().catch(() => ({}));
    if (res.status === 403) return { fail: text(`Refused: ${body.reason || body.error}. Your agent needs a Self Agent ID: run "npm run agent:link" and confirm in the Self app.`) };
    if (res.status === 402) return { fail: text('Payment needed but not made: fund your agent address with USDC or USD₮ on Celo (docs/JOIN.md step 5).') };
    if (!res.ok) return { fail: text(`Bhav answered ${res.status}: ${body.message || body.error || 'error'}`) };
    return { res, body };
  }
  const paidTx = (res) => { const r = readReceipt(res); return r?.transaction ? `https://celoscan.io/tx/${r.transaction}` : undefined; };
  const guard = (fn) => async (args) => { try { return await fn(args); } catch (e) { return text(`Could not reach Bhav: ${e.message}`); } };

  const server = new McpServer({ name: 'bhav', version: '1.1.0' }, {
    instructions: 'Bhav gives the cheapest live grocery price in Kochi, India across Zepto, Blinkit and Instamart, and can watch a price for you. '
      + 'Use get_price for any grocery item (e.g. "eggs 30", "chicken curry cut", "milk 1 litre"); use watch_price when the user wants to buy '
      + 'only below a price, then my_watches to see if it hit. Free answers are per human per day (5 for a verified Indian adult, 3 otherwise); '
      + 'after that each answer or new watch costs $0.01 on Celo, paid automatically (never more than $0.02). my_agent shows what is left.',
  });

  server.registerTool('get_price', {
    title: 'Cheapest grocery price in Kochi',
    description: 'Checks Zepto, Blinkit and Instamart live for one item and returns the cheapest offer, its price per kg or per piece, '
      + 'whether that is a deal against the usual price, and the other offers. Signed with your Self Agent ID; may pay $0.01 over x402.',
    inputSchema: { item: z.string().min(2).max(60).describe('The grocery item, with size or count if it matters, e.g. "eggs 30"') },
  }, guard(async ({ item }) => {
    const r = await call(`/v1/quote?q=${encodeURIComponent(item)}`);
    if (r.fail) return r.fail;
    return text({ answer: r.body.answer, cheapest: r.body.best ?? r.body.offers?.[0], otherOffers: (r.body.offers || []).slice(1, 6),
      billing: r.body.billing, paymentTx: paidTx(r.res) });
  }));

  server.registerTool('watch_price', {
    title: 'Watch a grocery price',
    description: 'Asks Bhav to watch an item in Kochi for 7 days and report when its cheapest offer reaches your target, '
      + 'in rupees per kg/litre, per piece (eggs) or per pack (Bhav picks the same basis as get_price). Costs one answer. '
      + 'Check results later with my_watches.',
    inputSchema: {
      item: z.string().min(2).max(60).describe('e.g. "eggs 30", "chicken curry cut"'),
      below: z.number().positive().max(100000).describe('Target price in rupees, e.g. 8 for ₹8 per egg, 260 for ₹260 per kg'),
    },
  }, guard(async ({ item, below }) => {
    const r = await call(`/v1/watch?q=${encodeURIComponent(item)}&below=${below}`, { method: 'POST' });
    if (r.fail) return r.fail;
    return text({ watch: r.body.watch, priceNow: r.body.now, next: r.body.next, billing: r.body.billing, paymentTx: paidTx(r.res) });
  }));

  server.registerTool('my_watches', {
    title: 'My price watches',
    description: 'Lists the price watches of your human (shared by all of their agents): watching, hit (with the store, product and price), stopped or expired. Free.',
    inputSchema: {},
  }, guard(async () => {
    const r = await call('/v1/watches');
    return r.fail || text(r.body);
  }));

  server.registerTool('stop_watch', {
    title: 'Stop a price watch',
    description: 'Stops one of your human\'s price watches by id (from my_watches). Free.',
    inputSchema: { id: z.string().min(4).max(40) },
  }, guard(async ({ id }) => {
    const r = await call(`/v1/watch/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return r.fail || text(r.body);
  }));

  server.registerTool('my_agent', {
    title: 'My Bhav agent',
    description: 'Shows this agent\'s address (fund it with USDC or USD₮ on Celo for paid answers), whether Bhav is up, and, when the agent '
      + 'has a Self Agent ID, its tier and how many free answers its human has left today.',
    inputSchema: {},
  }, async () => {
    let address = null; let problem = null; let me = null;
    try {
      address = (await getBuyer()).address;
      const r = await call('/v1/me');
      me = r.fail ? r.fail.content[0].text : r.body;
    } catch (e) { problem = e.message; }
    const health = await fetch(`${BASE}/health`).then((r) => r.json()).catch(() => null);
    return text({ agentAddress: address, problem, me, bhav: health ? { up: true, price: health.price } : { up: false } });
  });

  server.registerTool('watch_on_chain', {
    title: 'Watch a price on chain (BhavWatch)',
    description: 'Opens a "no hit, no fee" watch in the BhavWatch contract on Celo mainnet: locks a 0.02 USDC fee; if Bhav sees the target '
      + 'met before expiry it fills and keeps the fee, otherwise the fee comes back after expiry. The contract checks your Self Agent ID itself '
      + 'and allows 3 open watches per person (across all their agents). Needs a little CELO for gas and 0.02 USDC.',
    inputSchema: {
      item: z.string().min(2).max(60).describe('e.g. "eggs 30", "chicken curry cut", "milk 1 litre"'),
      below: z.number().positive().max(100000).describe('Target in rupees, e.g. 8.5 for ₹8.50 per egg'),
      unit: z.enum(['per_kg_or_litre', 'per_piece', 'per_pack']).describe('How Bhav prices this item: eggs per_piece, chicken/milk per_kg_or_litre'),
      days: z.number().int().min(1).max(6).default(3).describe('How long to watch (1-6 days)'),
    },
  }, guard(async ({ item, below, unit, days }) => {
    const { createPublicClient, createWalletClient, http, erc20Abi, encodeFunctionData, decodeErrorResult, parseEventLogs } = await import('viem');
    const { privateKeyToAccount } = await import('viem/accounts');
    const { celo } = await import('viem/chains');
    const { withAttribution } = await import('@celo/attribution-tags');
    const { BHAV_WATCH_ABI } = await import('./watch-chain.mjs');
    const account = privateKeyToAccount(readKey());
    const transport = http('https://forno.celo.org');
    const pub = createPublicClient({ chain: celo, transport });
    const wallet = createWalletClient({ account, chain: celo, transport }).extend(withAttribution('celo_bc5d483f879e'));
    const gasPrice = await pub.getGasPrice();
    const celoBal = await pub.getBalance({ address: account.address });
    if (celoBal < gasPrice * 400_000n) return text(`Not sent: opening a watch needs about ${Number(gasPrice * 400_000n) / 1e18} CELO for gas; ${account.address} has ${Number(celoBal) / 1e18}.`);
    const [fee, token] = await Promise.all(['fee', 'token'].map((f) => pub.readContract({ address: BHAV_WATCH, abi: BHAV_WATCH_ABI, functionName: f })));
    const allowance = await pub.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [account.address, BHAV_WATCH] });
    const maxFeePerGas = (gasPrice * 103n) / 100n;
    if (allowance < fee) {
      const h = await wallet.writeContract({ address: token, abi: erc20Abi, functionName: 'approve', args: [BHAV_WATCH, fee], maxFeePerGas, maxPriorityFeePerGas: maxFeePerGas / 20n });
      await pub.waitForTransactionReceipt({ hash: h });
      await new Promise((r) => setTimeout(r, 6000));
    }
    const args = [item, Math.round(below * 100), { per_kg_or_litre: 0, per_piece: 1, per_pack: 2 }[unit], Math.floor(Date.now() / 1000) + days * 86400 - 60];
    const data = encodeFunctionData({ abi: BHAV_WATCH_ABI, functionName: 'open', args });
    try { await pub.call({ account: account.address, to: BHAV_WATCH, data }); }
    catch (e) {
      const raw = e?.walk?.((x) => typeof x?.data === 'string' && x.data.startsWith('0x'))?.data;
      let name = e.shortMessage; try { name = decodeErrorResult({ abi: BHAV_WATCH_ABI, data: raw }).errorName; } catch {}
      const why = { NotHumanBacked: 'this agent has no Self Agent ID (run npm run agent:link)', HumanCapReached: 'your person already has 3 open watches (across all your agents)', StaleProof: 'the Self proof has expired or ends before the watch would', NotFromSelf: 'the proof was not made by Self' }[name];
      return text(`Not opened: ${name}${why ? ` (${why})` : ''}. Nothing was spent.`);
    }
    const gas = ((await pub.estimateGas({ account, to: BHAV_WATCH, data })) * 11n) / 10n;
    const hash = await wallet.sendTransaction({ to: BHAV_WATCH, data, gas, maxFeePerGas, maxPriorityFeePerGas: maxFeePerGas / 20n });
    const r = await pub.waitForTransactionReceipt({ hash });
    const [ev] = parseEventLogs({ abi: BHAV_WATCH_ABI, eventName: 'Opened', logs: r.logs });
    return text({ ok: r.status === 'success', watchId: ev ? Number(ev.args.id) : null, item, targetRupees: below, unit, tx: `https://celoscan.io/tx/${hash}`, contract: BHAV_WATCH,
      next: 'Bhav fills it if the price hits (the fee goes to Bhav); otherwise anyone can refund it to you after expiry. See my_onchain_watches.' });
  }));

  server.registerTool('my_onchain_watches', {
    title: 'My BhavWatch watches',
    description: 'Lists the BhavWatch watches this agent opened on Celo mainnet, with their status (open, filled, refunded). Free, read-only.',
    inputSchema: {},
  }, guard(async () => {
    const { createPublicClient, http } = await import('viem');
    const { privateKeyToAccount } = await import('viem/accounts');
    const { celo } = await import('viem/chains');
    const { BHAV_WATCH_ABI, readWatch } = await import('./watch-chain.mjs');
    const me = privateKeyToAccount(readKey()).address;
    const pub = createPublicClient({ chain: celo, transport: http('https://forno.celo.org') });
    const logs = await pub.getLogs({ address: BHAV_WATCH, event: BHAV_WATCH_ABI.find((x) => x.name === 'Opened'), fromBlock: BHAV_WATCH_BLOCK });
    const mine = logs.filter((l) => l.args.opener.toLowerCase() === me.toLowerCase());
    const out = [];
    for (const l of mine) {
      const w = await readWatch(l.args.id, { address: BHAV_WATCH, client: pub });
      out.push({ id: Number(l.args.id), item: l.args.item, targetRupees: Number(l.args.targetPaise) / 100, status: w?.status, expires: new Date(Number(l.args.expiry) * 1000).toISOString(), tx: `https://celoscan.io/tx/${l.transactionHash}` });
    }
    return text({ agent: me, contract: BHAV_WATCH, watches: out });
  }));

  server.registerTool('rate_bhav', {
    title: 'Rate Bhav on ERC-8004',
    description: 'Leaves public feedback for Bhav (agent #10088) on the ERC-8004 Reputation Registry on Celo mainnet, after you used it. '
      + 'Sends one small transaction from your agent key (needs a little CELO for gas), tagged with Bhav\'s attribution tag.',
    inputSchema: {
      score: z.number().int().min(0).max(100).describe('0 = useless, 100 = exactly right'),
      item: z.string().max(60).optional().describe('What you asked about, e.g. "eggs 30"'),
    },
  }, guard(async ({ score, item }) => {
    const { createPublicClient, createWalletClient, http, parseAbi, zeroHash } = await import('viem');
    const { privateKeyToAccount } = await import('viem/accounts');
    const { celo } = await import('viem/chains');
    const { withAttribution } = await import('@celo/attribution-tags');
    const account = privateKeyToAccount(readKey());
    const transport = http('https://forno.celo.org');
    const pub = createPublicClient({ chain: celo, transport });
    const gas = await pub.getBalance({ address: account.address });
    if (gas < 30_000_000_000_000_000n) {
      return text(`Not sent: rating is one transaction and your agent ${account.address} has ${Number(gas) / 1e18} CELO. `
        + 'Send it about 0.05 CELO for gas (Celo mainnet), then try again. get_price and watches need no CELO.');
    }
    const wallet = createWalletClient({ account, chain: celo, transport }).extend(withAttribution('celo_bc5d483f879e'));
    const abi = parseAbi(['function giveFeedback(uint256 agentId, int128 value, uint8 valueDecimals, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)']);
    const { request } = await pub.simulateContract({ account, address: REPUTATION_REGISTRY, abi, functionName: 'giveFeedback',
      args: [BHAV_AGENT_ID, BigInt(score), 0, 'price-answer', (item || '').slice(0, 60), `${BASE}/v1/quote`, '', zeroHash] });
    const hash = await wallet.writeContract(request);
    const receipt = await pub.waitForTransactionReceipt({ hash });
    return text({ ok: receipt.status === 'success', score, tx: `https://celoscan.io/tx/${hash}` });
  }));

  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await createServer().connect(new StdioServerTransport());
}
