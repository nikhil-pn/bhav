#!/usr/bin/env node
// Deploy BhavWatch to Celo mainnet (chain 42220) with viem, from the compiled forge artifact.
//
//   cd contracts && forge build                      # writes out/BhavWatch.sol/BhavWatch.json
//   node contracts/script/deploy.mjs                 # dry run: checks + prints the plan, reads no key
//   BHAV_ENV_FILE=/path/to/bhav.env node contracts/script/deploy.mjs --yes    # really deploys
//
// The key file holds BHAV_AGENT_PRIVATE_KEY=0x...; it is read only with --yes.
// No attribution suffix is appended to the contract-creation data (it would end up in the initcode
// that verifiers compare). Prints the forge verify-contract commands to run afterwards.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createPublicClient, createWalletClient, http, encodeAbiParameters, formatEther, getAddress, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { celo } from 'viem/chains';

const here = dirname(fileURLToPath(import.meta.url));
const ARTIFACT = join(here, '..', 'out', 'BhavWatch.sol', 'BhavWatch.json');
const RPC = process.env.CELO_RPC_URL || 'https://forno.celo.org';
const YES = process.argv.includes('--yes');

// Deploy values (see contracts/README.md).
const ARGS = {
  registry: getAddress('0xaC3DF9ABf80d0F5c020C06B04Cced27763355944'), // Self Agent ID registry
  // The fee token: USDC on Celo by default (what our agents hold for x402), or BHAV_WATCH_TOKEN=usdt for USD₮. Both 6 decimals.
  token: getAddress(process.env.BHAV_WATCH_TOKEN === 'usdt' ? '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e' : '0xcebA9300f2b948710d2653dD7B07f33A8B32118C'),
  attester: getAddress('0x33A80697Ac038279ca8d70F4c2Cef82672683b9F'), // Bhav, Self agent 211
  payee: getAddress('0x33A80697Ac038279ca8d70F4c2Cef82672683b9F'),
  fee: 20_000n, // 0.02 of the token (USDC or USD₮)
  maxOpenPerHuman: 3,
  maxDuration: 7 * 24 * 3600, // 7 days
};
const ORDER = ['registry', 'token', 'attester', 'payee', 'fee', 'maxOpenPerHuman', 'maxDuration'];
const CTOR_TYPES = [
  { type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'address' },
  { type: 'uint256' }, { type: 'uint8' }, { type: 'uint40' },
];

function loadKey(path) {
  if (!path) throw new Error('set BHAV_ENV_FILE to the key file (BHAV_AGENT_PRIVATE_KEY=0x...)');
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^BHAV_AGENT_PRIVATE_KEY=(0x[0-9a-fA-F]{64})\s*$/);
    if (m) return m[1];
  }
  throw new Error(`no BHAV_AGENT_PRIVATE_KEY=0x<64 hex> line in ${path}`);
}

async function main() {
  const art = JSON.parse(readFileSync(ARTIFACT, 'utf8'));
  const bytecode = art.bytecode.object;
  const args = ORDER.map((k) => ARGS[k]);
  const ctorHex = encodeAbiParameters(CTOR_TYPES, args);

  const pub = createPublicClient({ chain: celo, transport: http(RPC) });
  const chainId = await pub.getChainId();
  if (chainId !== 42220) throw new Error(`RPC ${RPC} is chain ${chainId}, expected 42220`);

  // Pre-flight: the live contracts the constructor points at look right.
  const erc20 = parseAbi(['function decimals() view returns (uint8)', 'function symbol() view returns (string)']);
  const reg = parseAbi(['function selfProofProvider() view returns (address)', 'function getAgentId(bytes32) view returns (uint256)']);
  if (!(await pub.getCode({ address: ARGS.registry }))) throw new Error('registry has no code');
  const [decimals, symbol, provider, attesterId] = await Promise.all([
    pub.readContract({ address: ARGS.token, abi: erc20, functionName: 'decimals' }),
    pub.readContract({ address: ARGS.token, abi: erc20, functionName: 'symbol' }),
    pub.readContract({ address: ARGS.registry, abi: reg, functionName: 'selfProofProvider' }),
    pub.readContract({ address: ARGS.registry, abi: reg, functionName: 'getAgentId', args: [`0x${ARGS.attester.slice(2).toLowerCase().padStart(64, '0')}`] }),
  ]);
  if (decimals !== 6) throw new Error(`token decimals ${decimals}, expected 6`);

  console.log('BhavWatch deploy plan (Celo mainnet 42220)');
  for (const k of ORDER) console.log(`  ${k.padEnd(16)} ${ARGS[k]}`);
  console.log(`  token            ${symbol}, ${decimals} decimals; fee = ${Number(ARGS.fee) / 1e6} ${symbol}`);
  console.log(`  registry         selfProofProvider ${provider}; attester is Self agent #${attesterId}`);
  console.log(`  initcode         ${(bytecode.length - 2) / 2} bytes + ${(ctorHex.length - 2) / 2} bytes of args`);

  if (!YES) {
    console.log('\nDry run only. Re-run with --yes and BHAV_ENV_FILE set to deploy.');
    printVerify('<DEPLOYED_ADDRESS>', ctorHex);
    return;
  }

  const account = privateKeyToAccount(loadKey(process.env.BHAV_ENV_FILE));
  const bal = await pub.getBalance({ address: account.address });
  console.log(`  deployer         ${account.address} (${formatEther(bal)} CELO)`);
  if (bal === 0n) throw new Error('deployer has no CELO for gas');

  const wallet = createWalletClient({ account, chain: celo, transport: http(RPC) });
  // Plain contract creation: no dataSuffix / attribution tag.
  const hash = await wallet.deployContract({ abi: art.abi, bytecode, args });
  console.log(`  tx               ${hash}`);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success' || !receipt.contractAddress) throw new Error(`deploy failed: ${receipt.status}`);
  console.log(`\nBhavWatch deployed at ${receipt.contractAddress} (block ${receipt.blockNumber}, gas ${receipt.gasUsed})`);
  console.log(`  https://celoscan.io/address/${receipt.contractAddress}`);
  printVerify(receipt.contractAddress, ctorHex);
}

function printVerify(address, ctorHex) {
  const common = `forge verify-contract ${address} src/BhavWatch.sol:BhavWatch --chain 42220 --compiler-version 0.8.28 --constructor-args ${ctorHex} --watch`;
  console.log('\nVerify (run from contracts/):');
  console.log(`  ${common} --verifier sourcify`);
  console.log(`  ${common} --verifier blockscout --verifier-url https://celo.blockscout.com/api/`);
}

main().catch((e) => {
  console.error(e.shortMessage || e.message || e);
  process.exit(1);
});
