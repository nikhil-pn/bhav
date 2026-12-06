// Proves src/watch-chain.mjs signs exactly what BhavWatch verifies: deploys BhavWatch (with the mock
// registry and token from contracts/test/mocks) on a throwaway local anvil, then checks that viem's
// EIP-712 digest equals hashAttestation(), that an attest() signature fills a watch, and that
// readWatch/listOpen see it. Needs `forge build` first (npm run contracts:test does both).
// Uses anvil's public, well-known dev accounts only; nothing leaves this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createPublicClient, createWalletClient, http, hashTypedData, defineChain } from 'viem';
import { mnemonicToAccount, generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { attest, attestationTypedData, readWatch, listOpen, hashText, BHAV_WATCH_ABI } from '../../src/watch-chain.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, '..', 'out');
const artifact = (file, name) => JSON.parse(readFileSync(join(OUT, file, `${name}.json`), 'utf8'));
const ANVIL = process.env.ANVIL_BIN || join(homedir(), '.foundry', 'bin', 'anvil');
const PORT = 18545 + Math.floor(Math.random() * 1000);
const RPC = `http://127.0.0.1:${PORT}`;
const chain = defineChain({
  id: 31337,
  name: 'anvil',
  nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
// anvil's default public test mnemonic
const MNEMONIC = 'test test test test test test test test test test test junk';
const deployer = mnemonicToAccount(MNEMONIC, { addressIndex: 0 });
const agent = mnemonicToAccount(MNEMONIC, { addressIndex: 1 });
const relayer = mnemonicToAccount(MNEMONIC, { addressIndex: 2 });
const attester = privateKeyToAccount(generatePrivateKey());
const payee = '0x000000000000000000000000000000000000bEEF';
const selfProvider = '0x0000000000000000000000000000000000005e1f';
const FEE = 20_000n;

let anvil, pub, watchAddr, tokenAddr;

async function waitForRpc() {
  for (let i = 0; i < 100; i++) {
    try {
      await pub.getChainId();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error('anvil did not start');
}

async function deploy(wallet, art, args) {
  const hash = await wallet.deployContract({ abi: art.abi, bytecode: art.bytecode.object, args });
  const r = await pub.waitForTransactionReceipt({ hash });
  assert.equal(r.status, 'success');
  return r.contractAddress;
}

async function send(wallet, address, abi, functionName, args) {
  const hash = await wallet.writeContract({ address, abi, functionName, args });
  const r = await pub.waitForTransactionReceipt({ hash });
  return r;
}

before(async () => {
  anvil = spawn(ANVIL, ['--port', String(PORT), '--silent', '--hardfork', 'cancun'], { stdio: 'ignore' });
  pub = createPublicClient({ chain, transport: http(RPC) });
  await waitForRpc();

  const dWallet = createWalletClient({ account: deployer, chain, transport: http(RPC) });
  const aWallet = createWalletClient({ account: agent, chain, transport: http(RPC) });
  const Reg = artifact('Mocks.sol', 'MockRegistry');
  const Tok = artifact('Mocks.sol', 'MockToken');
  const Watch = artifact('BhavWatch.sol', 'BhavWatch');

  const regAddr = await deploy(dWallet, Reg, [selfProvider]);
  tokenAddr = await deploy(dWallet, Tok, []);
  watchAddr = await deploy(dWallet, Watch, [regAddr, tokenAddr, attester.address, payee, FEE, 3, 7 * 24 * 3600]);

  const block = await pub.getBlock();
  await send(dWallet, regAddr, Reg.abi, 'setAgent', [
    agent.address,
    7n,
    { verified: true, fresh: true, expiresAt: block.timestamp + 365n * 86400n, nullifier: 4242n, provider: selfProvider },
  ]);
  await send(dWallet, tokenAddr, Tok.abi, 'mint', [agent.address, 1_000_000n]);
  await send(aWallet, tokenAddr, Tok.abi, 'approve', [watchAddr, FEE * 10n]);
});

after(() => anvil?.kill());

const opts = () => ({ address: watchAddr, chainId: chain.id, rpcUrl: RPC });

test('viem digest equals hashAttestation, attest() fills, reads follow the status', async () => {
  const aWallet = createWalletClient({ account: agent, chain, transport: http(RPC) });
  const block = await pub.getBlock();
  const expiry = Number(block.timestamp) + 86400;
  const r = await send(aWallet, watchAddr, BHAV_WATCH_ABI, 'open', ['eggs 30', 800, 1, expiry]);
  assert.equal(r.status, 'success');

  const w = await readWatch(1n, opts());
  assert.equal(w.status, 'open');
  assert.equal(w.opener, agent.address);
  assert.equal(w.itemHash, hashText('eggs 30'));
  assert.equal(w.targetPaise, 800);
  assert.equal(w.unit, 1);
  assert.equal(w.agentId, 7n);
  assert.equal(w.nullifier, 4242n);
  assert.equal(await readWatch(2n, opts()), null);

  const open = await listOpen({ ...opts(), step: 2 });
  assert.equal(open.length, 1);
  assert.equal(open[0].item, 'eggs 30');

  const fields = { id: 1n, itemHash: w.itemHash, pricePaise: 790, unit: w.unit, observedAt: w.openedAt, store: 'zepto', sku: 'zepto:eggs-30' };
  const onChain = await pub.readContract({
    address: watchAddr,
    abi: BHAV_WATCH_ABI,
    functionName: 'hashAttestation',
    args: [1n, w.itemHash, 790, 1, w.openedAt, hashText('zepto'), hashText('zepto:eggs-30')],
  });
  assert.equal(hashTypedData(attestationTypedData(fields, opts())), onChain);
  // `item` instead of `itemHash` gives the same typed data.
  const { itemHash, ...rest } = fields;
  assert.equal(hashTypedData(attestationTypedData({ ...rest, item: 'eggs 30' }, opts())), onChain);

  // A signature for another chain id must not fill.
  const wrongChain = await attest(fields, attester, { ...opts(), chainId: 42220 });
  const rWallet = createWalletClient({ account: relayer, chain, transport: http(RPC) });
  await assert.rejects(
    rWallet.writeContract({
      address: watchAddr,
      abi: BHAV_WATCH_ABI,
      functionName: 'fill',
      args: [1n, 790, w.openedAt, 'zepto', 'zepto:eggs-30', wrongChain],
    }),
    /BadSignature/,
  );

  const sig = await attest(fields, attester, opts());
  const fr = await send(rWallet, watchAddr, BHAV_WATCH_ABI, 'fill', [1n, 790, w.openedAt, 'zepto', 'zepto:eggs-30', sig]);
  assert.equal(fr.status, 'success');

  const Tok = artifact('Mocks.sol', 'MockToken');
  assert.equal(await pub.readContract({ address: tokenAddr, abi: Tok.abi, functionName: 'balanceOf', args: [payee] }), FEE);
  assert.equal((await readWatch(1n, opts())).status, 'filled');
  assert.equal((await listOpen(opts())).length, 0);
});

test('attestationTypedData refuses out-of-range fields', () => {
  const base = { id: 1n, item: 'eggs 30', pricePaise: 790, unit: 1, observedAt: 1, store: 's', sku: 'k' };
  assert.throws(() => attestationTypedData({ ...base, pricePaise: 2 ** 32 }, opts()), /uint32/);
  assert.throws(() => attestationTypedData({ ...base, unit: 256 }, opts()), /uint8/);
  assert.throws(() => attestationTypedData({ ...base, observedAt: -1 }, opts()), /uint40/);
  assert.throws(() => attestationTypedData({ ...base, store: undefined }, opts()), /store/);
  assert.throws(() => attestationTypedData(base, {}), /address missing/);
});
