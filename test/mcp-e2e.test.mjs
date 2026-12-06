// The MCP server end to end: a real MCP client calls every Bhav tool, the MCP server signs with a real
// Self Agent ID key, and a real Bhav app answers (local fake registry + facilitator, stub prices).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { SelfAgentVerifier } from '@selfxyz/agent-sdk';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createApp } from '../src/app.mjs';
import { createServer } from '../src/mcp.mjs';
import { startFakeRegistry, fakeFacilitator } from './fakes.mjs';

process.env.BHAV_PAY_TOKEN = 'USDC'; // no balance lookup on a real chain
let registry; let server; let dir; let base;
const prices = { perEgg: 9 };

before(async () => {
  registry = await startFakeRegistry();
  dir = mkdtempSync(join(tmpdir(), 'bhav-mcp-'));
  const app = createApp({
    net: 'mainnet', payTo: '0x33A80697Ac038279ca8d70F4c2Cef82672683b9F', dataDir: join(dir, 'data'),
    verifier: SelfAgentVerifier.create().network('mainnet').rpc(registry.url).sybilLimit(10).includeCredentials().build(),
    facilitator: fakeFacilitator(), freePerDay: 3, householdFreePerDay: 5,
    quote: async (q) => {
      const best = { platform: 'zepto', name: 'Eggs 30', price: prices.perEgg * 30, perUnit: prices.perEgg };
      return { query: q, by: 'perUnit', answer: `Cheapest ${q}: ₹${prices.perEgg}/egg on Zepto`, best, offers: [best] };
    },
  });
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); registry.close(); rmSync(dir, { recursive: true, force: true }); });

async function connectAs(human, cred) {
  const key = generatePrivateKey();
  registry.agents.set(privateKeyToAccount(key).address.toLowerCase(), { id: 700 + registry.agents.size, human, cred });
  const keyFile = join(dir, `agent-${human}-${registry.agents.size}.env`);
  writeFileSync(keyFile, `BUYER_PRIVATE_KEY=${key}\n`);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-agent', version: '1.0.0' });
  await Promise.all([createServer({ base, keyFile, buyerOptions: { rpcUrl: registry.url } }).connect(a), client.connect(b)]);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    try { return JSON.parse(r.content[0].text); } catch { return r.content[0].text; }
  };
  return { call, address: privateKeyToAccount(key).address };
}

test('through MCP: price, tier, a watch that fires, shared by the human\'s second agent, then stopped', async () => {
  const first = await connectAs(4242, { olderThan: 18, nationality: 'IND' });
  const second = await connectAs(4242, { olderThan: 18, nationality: 'IND' });

  const me = await first.call('my_agent');
  assert.equal(me.agentAddress, first.address);
  assert.equal(me.me.tier, 'household');
  assert.equal(me.me.freeLeftToday, 5);
  assert.deepEqual(me.bhav, { up: true, price: '$0.01 USDC or USD₮' });

  const price = await first.call('get_price', { item: 'eggs 30' });
  assert.match(price.answer, /₹9\/egg on Zepto/);
  assert.equal(price.billing.kind, 'free');

  const w = await first.call('watch_price', { item: 'eggs 30', below: 8 });
  assert.equal(w.watch.status, 'watching');
  assert.equal((await second.call('my_agent')).me.freeLeftToday, 3, 'the second agent sees the same human\'s allowance');

  const listed = await second.call('my_watches');
  assert.equal(listed.watches.length, 1);
  assert.equal(listed.watches[0].id, w.watch.id);

  const stopped = await second.call('stop_watch', { id: w.watch.id });
  assert.equal(stopped.watch.status, 'stopped');
});

test('through MCP: an agent without a human behind it is told how to fix it', async () => {
  const key = generatePrivateKey(); // never registered with Self
  const keyFile = join(dir, 'unregistered.env');
  writeFileSync(keyFile, `BUYER_PRIVATE_KEY=${key}\n`);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'bot', version: '1.0.0' });
  await Promise.all([createServer({ base, keyFile, buyerOptions: { rpcUrl: registry.url } }).connect(a), client.connect(b)]);
  const r = await client.callTool({ name: 'get_price', arguments: { item: 'eggs 30' } });
  assert.match(r.content[0].text, /Refused: .*npm run agent:link/);
});
