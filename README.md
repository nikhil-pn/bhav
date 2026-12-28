<div align="center">

<img src="web/public/brand/bhav-mark.svg" width="72" alt="Bhav logo: a rupee price tag" />

# Bhav

**Know the bhav.**

Live grocery prices from Zepto, Blinkit and Instamart (Kochi), sold to AI agents per answer over x402 on Celo.<br />
Only agents with a real, unique human behind them get an answer. And the household agent acts through Agent Vault, with its secrets out of reach and a budget it cannot pass.

**[Open the site](https://bhav.exprmnts.fun)** · [Use it from your agent](docs/JOIN.md) · [One-minute check for judges](AGENTS.md) · [Live stats](https://devbox.tail84790b.ts.net/v1/stats)

[![test](https://github.com/nikhil-pn/bhav/actions/workflows/test.yml/badge.svg)](https://github.com/nikhil-pn/bhav/actions/workflows/test.yml)
[![Celo mainnet](https://img.shields.io/badge/Celo-mainnet-FCFF52)](https://celoscan.io/address/0x33A80697Ac038279ca8d70F4c2Cef82672683b9F)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

### ▶️ Watch the 2½-minute demo

[![Bhav demo video: bots get refused, humans' agents get the price](docs/images/video-thumb.jpg)](https://youtu.be/TivL0FYLznk)

*Presented by Hina Hanan (product, ideation and design). Everything in it runs on Celo mainnet: [watch on YouTube](https://youtu.be/TivL0FYLznk) · [the X post](https://x.com/NikhilEth/status/2129668916289118542).*

![The Bhav site: "Know the bhav."](docs/images/hero.jpg)

<p align="center">
<a href="#bhav-in-30-seconds">In 30 seconds</a> ·
<a href="#how-it-works">How it works</a> ·
<a href="#try-it">Try it</a> ·
<a href="#celo-and-self-technology">Technology</a> ·
<a href="#how-it-fits-each-track">Tracks</a> ·
<a href="#security">Security</a>
</p>

## Bhav in 30 seconds

- **Bhav (भाव) means price.** Ask for "chicken curry cut" or "eggs 30" and Bhav checks Zepto, Blinkit and Instamart in Kochi right now, prices everything per kg or per piece, and says whether the cheapest is a deal against our own price archive.
- **No human behind it? No answer.** Every request must be signed with a [Self Agent ID](https://docs.self.xyz/docs/agent-id/overview/), a zero-knowledge proof that a real, unique person stands behind the agent. Bots get `403`.
- **Who is behind the agent changes what it gets.** A verified Indian adult, the household Bhav is built for, gets 5 free answers a day; any other verified human gets 3. The allowance belongs to the person, not the agent: ten agents from one person share it. After that, each answer costs $0.01 USDC or USD₮, paid by the agent over [x402](https://x402.celo.org) on Celo mainnet. No account, no API key.
- **That count is now a tool anyone can use.** Bhav won first place in the Agent Vault track of [Agents Open for Business](https://www.loops.house/agents-open-for-business/winners) with this limit written by hand. After the event we took it out, tested it on its own and put it back as [HumanMeter](https://github.com/nikhil-pn/humanmeter), a shared Celo contract and an x402 gate. Bhav's free answers have been counted by it since 29 December 2026.
- **One person, three watches, enforced on chain.** [BhavWatch](#bhavwatch-the-per-person-rule-enforced-on-chain) reads the Self registry inside the contract: a bot can't open a watch, and the same person's fourth watch reverts, whichever agent sends it. No hit, no fee.
- **Buy only below your price.** "Tell me when eggs are ₹8 each or less": an agent sets a price watch for one answer, Bhav checks the three stores every 30 minutes for a week, and every agent of that person sees the hit.
- **The household agent's hands: [Agent Vault](https://agentvault.io).** It signs in to a store without ever seeing the password, pays for services from a capped wallet, and is refused when it hits the weekly budget its owner set.
- **Any AI assistant can use it.** An MCP server gives Claude, Cursor or any MCP agent eight tools (price, watch, watches, stop, my allowance, rate Bhav on ERC-8004, and a no-hit-no-fee watch on chain), and a public [agent card](https://devbox.tail84790b.ts.net/.well-known/agent-card.json) tells other agents what Bhav sells and how to pay.
- **Built and checked in public.** 61 Node tests run the real Self verifier, x402 libraries and MCP client, and 33 Foundry tests run BhavWatch against live Celo; a live check confirms every settlement on Celo; every claim below has a link.

Built during Celo's *Agents Open for Business* hackathon (from 21 Nov 2026). See [Hackathon notes](#hackathon-notes).

## Live on Celo mainnet

| What | Where |
|---|---|
| Website with a live demo and a live bot refusal | [bhav.exprmnts.fun](https://bhav.exprmnts.fun) |
| The API agents call | `https://devbox.tail84790b.ts.net/v1/quote?q=…` ([health](https://devbox.tail84790b.ts.net/health), [stats](https://devbox.tail84790b.ts.net/v1/stats)) |
| Bhav: ERC-8004 agent **#10088**, Self Agent ID **#211**, payTo `0x33A8…3b9F` | [registration](https://celoscan.io/tx/0xd041f1b77e5a7d1791dc0c3e4e6158cb3a4c44f2c4471d5e2c5d4c3c34d1bab4) · [Self proof](https://celoscan.io/tx/0x37226569553840e5e0afbbf2f62af16a2e6530c2b0eb79174beafde4ec51b71b) |
| Household agent: ERC-8004 agent **#10164**, Self Agent ID **#212** | [registration](https://celoscan.io/tx/0xea427047073fd4e17fd0a6dc36eb78de4dc989a723188415c4acca5609d01bc7) |
| Paid answers: 3 free, then $0.01 USDC over x402 | [CLI agent](https://celoscan.io/tx/0x6113bb79235a96b96b362d88002cb4eec62a2d1a59f68db9cb9d2ce7b37b7090) · [MCP agent](https://celoscan.io/tx/0x0c3b85edefffd6994bc3497e6bd8d402b71836e69db27a54eaf9a5c1e6ef699f) |
| Agent Vault wallet paying Buy (two store lookups) | [lookup 1](https://celoscan.io/tx/0xc2f9f9c9bcdd1986c130174e5220df4ac5ea8dec57f27288e4c7bd98624698bf) · [lookup 2](https://celoscan.io/tx/0x8fcb23fb4490a2046fe876f31be7270b0870b7140bac28e03d13fbaa9ccd1a54) |
| The third lookup refused by Agent Vault, over the weekly budget | [screenshot](docs/proof/agent-vault-weekly-budget-refusal.png) |
| Agent Vault account + sign-in at a Kerala grocery store (keralaspicesonline.com): vault-minted password, then a fresh-session sign-in | [log](docs/proof/keralaspices-2026-12-06.log) |
| Earlier: Agent Vault sign-in to instacart.com (US, passwordless) | [log](docs/proof/instacart-signin-2026-11-28.log) · [owner's live view](docs/proof/instacart-signed-in-via-agent-vault-live-page.png) |

On 7 December 2026 (00:30 IST), [`/v1/stats`](https://devbox.tail84790b.ts.net/v1/stats) showed 24 agent answers (20 free, 4 paid, $0.04 USDC), 1 price watch, 27 refused agent requests (most of them our own checks and reviewers' probes) plus 12 refusals from the website's bot button, and 4 humans. **Two of the four paid answers come from people outside the team, each with their own Self-verified agent: Bubu (Self #282, [tx](https://celoscan.io/tx/0x32e093d91ddf40d68896d458b12286f80cab0da98f66c5e405fa4abd0d9792ed)) and Gopu Prasad (Self #283, [tx](https://celoscan.io/tx/0x481d30850932cee8d3022fd18f28e9c04ea7f31662fc99fa8e3054cac41bb5ae)).** The other two are the builder's own household agent, which shows the mechanism, not revenue. `/v1/stats` keeps the two apart (`totals.byWho`: team vs outside answers, payments, humans and USDC), and `npm run judge` prints the split. [Outside users can join here](docs/JOIN.md). The link and the site always show the live numbers.

## How it works

```mermaid
flowchart LR
  A["Agent signs the request<br/>with its Self Agent ID"] -->|"no human behind it"| R["403 refused"]
  A -->|"human-backed"| T["Tier from the Self proof:<br/>Indian adult 5/day, others 3/day"]
  T --> Q{"Free answers left<br/>for this human?"}
  Q -->|"yes"| P["Live prices: Zepto,<br/>Blinkit, Instamart"]
  Q -->|"no"| X["402: $0.01 USDC or USD₮<br/>over x402 on Celo"]
  X -->|"agent pays, retries"| P
  P --> W["Price watch: checked<br/>every 30 min for 7 days"]
  P --> H["Household agent acts<br/>through Agent Vault"]
  H --> S["Store sign-in,<br/>no password seen"]
  H --> B["Paid lookups on Buy,<br/>under a weekly budget"]
```

1. **The gate.** Bhav verifies each request's Self Agent ID signature against the Self registry on Celo mainnet (`src/app.mjs`). It refuses a missing ID, an agent with no human proof, an expired proof, a proof from anyone but Self, and a replayed or re-targeted signature.
2. **The tier and the quota.** What the human disclosed sets the tier: an adult with an Indian ID gets the household tier (5 free a day), any other verified human the standard tier (3). Bhav reads only those two facts. Free answers are counted per *human* (the Self nullifier), so one person cannot multiply them with more agents; `GET /v1/me` shows any of their agents the same shared allowance.
3. **The price.** Bhav opens each store's real search page in headless Chrome and reads the JSON the page itself loads, then compares prices per kg or per piece with our archive (collected July to November 2026).
4. **The payment.** Over the quota, Bhav answers `402` with x402 terms: $0.01 USDC or USD₮ on Celo mainnet. The agent signs an EIP-3009 authorization (no gas) and retries; Celo's facilitator settles it.
5. **The watch.** `POST /v1/watch?q=eggs 30&below=8` costs one answer (free or x402). Bhav checks every live watch every 30 minutes for 7 days and marks the first price at or below the target; the human's agents poll `GET /v1/watches`. Bhav never calls a URL a caller gives it.
6. **The household agent.** It holds no password, card or wallet key. Agent Vault does: it types the store login into its own browser, pays Buy services from the owner's wallet, and stops the agent at the card's limits.

![The live demo: one question, three shops, priced per piece and compared with the usual price](docs/images/live-demo.jpg)

![How it pays: prove a human, free answers by who you are, then one cent](docs/images/tiers.jpg)

## BhavWatch: the per-person rule, enforced on chain

A "no hit, no fee" grocery limit order ([`contracts/src/BhavWatch.sol`](contracts/src/BhavWatch.sol), verified on
[Sourcify](https://repo.sourcify.dev/42220/0x99561167749860957a6fd20302e1f531742972a6) and
[Blockscout](https://celo.blockscout.com/address/0x99561167749860957a6fd20302e1f531742972a6)). An agent locks a 0.02 USDC fee on a
watch ("30 eggs at ₹8.50 each or less"). If Bhav sees the target met before expiry, it signs the price (EIP-712: store, SKU, time)
and the fee pays Bhav; otherwise anyone can return the fee to the agent after expiry. Refundable watches are only affordable
because Self caps them **per person**: the contract itself reads the Self registry, so the rule holds without trusting our server.

- `open()` refuses an address with no Self Agent ID (`NotHumanBacked`), a proof from anyone but Self (`NotFromSelf`), an expired
  proof (`StaleProof`), and a person's 4th open watch across **all** their agents (`HumanCapReached`, keyed on the Self nullifier).
- No owner, no admin, no upgrade: every rule is immutable. 33 Foundry tests, 13 of them on a fork of live Celo with our real agents.
- A keeper ([`scripts/watch-demo.mjs keep`](scripts/watch-demo.mjs), every 30 minutes) fills hits with a live, signed price and refunds expired watches.

Live on Celo mainnet, 6 Dec 2026 (contract [`0x9956…72a6`](https://celoscan.io/address/0x99561167749860957a6fd20302e1f531742972a6)):

| Step | Result | Tx |
|---|---|---|
| Household agent (Self #212) watches "eggs 30" at ≤ ₹8.50/egg | watch #1 | [0x050c…1de1](https://celoscan.io/tx/0x050c5801178d6122a28d6a3f29bbbc40b02f4f87b168ed421bdc1564de511de1) |
| The same person's other agent (#211) opens two more | watches #2, #3 | [0x1bed…989f](https://celoscan.io/tx/0x1bed20af639d027316d18134afc91b5ad2edb0b95230ba09460f808ff044989f) · [0xb43c…d76a](https://celoscan.io/tx/0xb43c6d0e67d250a418076bd1a7b7b0b1ae3e6997e07ce01def8e627335a4d76a) |
| #211 tries a 4th: one person, three watches | **reverted `HumanCapReached`** | [0x1723…ad04](https://celoscan.io/tx/0x1723896c2831e934d50b36f504ca45f163ff2245f422ff09e35e55eb57c0ad04) |
| Bhav signs the live price (₹8.47 on Blinkit) and fills #1 | fee to Bhav | [0x7c2b…8944](https://celoscan.io/tx/0x7c2bf817d32dba449dfb93ecd1935e8ba47a87e4bf3d42b6aa745e8ed5cf8944) |
| The keeper finds milk at ₹50/L on Zepto and fills #3 | fee to Bhav | [0x0956…07bf](https://celoscan.io/tx/0x0956d57d334092c71294831c12279bee270caa80678d832c389a1d536ec207bf) |

An address with no Self Agent ID is refused too (`NotHumanBacked`: `npm run judge` simulates it). Honest limits: Bhav signs the
prices it is paid on (store, SKU and time are in each `Filled` event for anyone to check), all of these watches are ours (the
same person as Bhav), and the fee is not x402: x402 stays the rail for answers, BhavWatch is the rail for watches.

## Try it

### 1. On the website (no setup)
Open [bhav.exprmnts.fun](https://bhav.exprmnts.fun), ask for an item (free, rate-limited website lane), then press **Ask without a human behind you** to watch a bot get refused live.

![A bot without a Self Agent ID gets 403](docs/images/gate-refusal.jpg)

### 2. As a bot (one command)
```bash
curl -si "https://devbox.tail84790b.ts.net/v1/quote?q=eggs" | head -1    # HTTP/2 403
curl -s https://devbox.tail84790b.ts.net/.well-known/agent-card.json      # what Bhav sells, tiers, how to pay
```

### 2b. Two agents, one person, one allowance (live, Celo mainnet)
```bash
npm run demo:two-agents -- --pay
```
```text
🤖 bot, no human behind it      → 403 human_backed_agents_only
🧑 agent A 0x964F…7334 (Self #212) → human 192698748124…, tier household, 5/5 free left today
🧑 agent B 0x33A8…3b9F (Self #211, the same person's other agent, also Bhav's seller key) → human 192698748124…, tier household, 5/5 free left today
   same person behind both agents → one shared allowance
   A asks "eggs 30" → 200 · free · 4 left · 0.6 s
     Cheapest eggs 30: ₹8.47/egg on Blinkit (Nila Eggs 30 pcs Fresh White Eggs, 30 pcs for ₹254), 5% below its usual ₹267, its lowest price on record — a real deal.
   now: A sees 4 free left, B sees 4 free left (1 used by this person today)
```
(First run, 6 Dec 2026. Agent B is the same person's other registered agent, which is also Bhav's own seller key, so it only asks free questions; with `--pay`, A and B alternate until the person's free answers are gone, then A, the household agent, pays $0.01 over x402.)

### 3. With your own agent (10 minutes, a few cents)
Follow **[docs/JOIN.md](docs/JOIN.md)**: make an agent key, link it to your Self app (passport or Aadhaar), ask three free questions, fund it with $0.10 USDC or USD₮ on Celo (Celo's hackathon faucet gives USD₮ free), and watch the fourth answer get paid over x402.
```bash
git clone https://github.com/nikhil-pn/bhav && cd bhav && npm i
npm run agent:new && npm run agent:link     # then confirm in the Self app
npm run ask -- "chicken curry cut"
```

### 4. From Claude, Cursor or any MCP agent
Bhav ships an MCP server ([`src/mcp.mjs`](src/mcp.mjs)) and an agent skill ([`SKILL.md`](SKILL.md)). After steps 3's `agent:new` and `agent:link`:
```bash
claude mcp add bhav -- node "$PWD/src/mcp.mjs"
```
Then ask the assistant "where is milk cheapest in Kochi right now?": it calls `get_price`, signs with its Self Agent ID and pays the cent itself. Live run: Milma milk at ₹54/L on Instamart, paid over x402 from MCP ([tx](https://celoscan.io/tx/0x0c3b85edefffd6994bc3497e6bd8d402b71836e69db27a54eaf9a5c1e6ef699f)).

| MCP tool | What it does | Costs |
|---|---|---|
| `get_price(item)` | cheapest offer now across the three stores, per kg or per piece, with the deal verdict | one answer |
| `watch_price(item, below)` | watch an item for 7 days; reports the first price at or below the target | one answer |
| `my_watches()` · `stop_watch(id)` | the person's watches and hits, shared by all their agents | free |
| `my_agent()` | the agent's address, tier, and free answers its person has left today | free |
| `rate_bhav(score)` | public feedback for Bhav (#10088) on the ERC-8004 Reputation Registry | one tagged tx, gas only |
| `watch_on_chain(item, below, unit)` · `my_onchain_watches()` | a BhavWatch watch on Celo: the contract checks the agent's Self ID and the person's 3-watch cap; no hit, no fee | 0.02 USDC (refunded if no hit) + gas |

![For agents: the buyer CLI, the MCP server and plain HTTP](docs/images/for-agents.jpg)

First ERC-8004 feedback for Bhav, sent through `rate_bhav` on 6 Dec 2026 ([tx](https://celoscan.io/tx/0x6267c96f575cad49a09fb9bd2a06dae3218efcbac1082a4d821c0ad3a6cc5623)); it comes from our own household agent, so it shows the mechanism, not reputation. `/v1/reputation` reads the live summary.

Live run through MCP on 6 Dec 2026: "tell me when 30 eggs are ₹8 each or less" → `watch_price` → watch `310f94cc`, eggs at ₹8.47 on Blinkit, checked every 30 minutes until 13 Dec.

### 5. The household agent, end to end
```bash
node scripts/household.mjs "chicken curry cut"
```
1. **Self Agent ID:** it asks Bhav for the cheapest price as Self Agent ID #212 (free answers first, then x402). Its buyer first checks on chain that Bhav is a Self-verified human too.
2. **Bhav decides:** in stock at a normal price on Zepto / Blinkit / Instamart → done (those apps sign in by phone OTP, which stays the owner's). Out of stock or above its usual price → Agent Vault acts (`--fallback` takes this path on purpose for a demo).
3. **Agent Vault wallet:** it pays $0.04 on [Buy](https://usebuy.ai) for a Google Places lookup of supermarkets open nearby (e.g. Finemart Supermarket, Kakkanad: open, 4.0).
4. **Agent Vault sign-in:** it signs in to the household's Kerala grocery account, [keralaspicesonline.com](https://www.keralaspicesonline.com), whose account Agent Vault opened on 6 Dec with a 24-character password minted in the vault: the account holder approved it, nobody has ever seen the password, and the agent held only `av_login_…` tokens ([log](docs/proof/keralaspices-2026-12-06.log)). Nothing is ordered.
5. **Agent Vault limit** (`--limit`): it keeps looking up; the lookup that would pass the $0.10 weekly budget is refused by Agent Vault (nothing paid) and the card pauses until the owner resumes it.

**Live run, 6 Dec 2026 (21:10 IST):** quote free as #212 (₹229/kg curry cut on Zepto, usually cheapest 16:30–17:30) → fallback forced for the demo → $0.04 Buy lookup paid from the Agent Vault wallet ([tx](https://celoscan.io/tx/0x88348cf6c3af835299b77e8dea3598e92087c8e728fa6131f7b99f9251f336b5); We Mart, Finemart, Daily Angaadi open in Kakkanad) → signed in to keralaspicesonline.com → the next payment refused by Agent Vault, nothing paid (this time by the Free plan's payment quota; the weekly-budget refusal is the [28 Nov screenshot](docs/proof/agent-vault-weekly-budget-refusal.png)). Log: [`docs/proof/household-run-2026-12-06.jsonl`](docs/proof/household-run-2026-12-06.jsonl).

Stores tried and why they are not used: instacart.com (signed in 28 Nov, but US-only and passwordless); amazon.in (answers the proxy with its automated-access page after the password); dailyfish.in (Kochi; the account was created but the site sends no emails, so no password could ever be set: [log](docs/proof/dailyfish-2026-12-06.log)).

![The household agent's four steps on the site, with proof links](docs/images/household-agent.jpg)

### 6. Run it locally
```bash
npm ci && npm test        # 61 tests, no network, no keys, no money
npm run contracts:test    # 33 Foundry tests (13 on a fork of live Celo) + 2 Node tests of the EIP-712 signer
npm run judge             # 18 read-only PASS/FAIL checks of every claim: gate, Self registry (sameHuman), ERC-8004, settlements, BhavWatch
npm run test:live         # read-only check of the live mainnet API; confirms each settlement on Celo
npm start                 # the service starts without secrets: gate, free answers, stats and 402 terms work
```

## Celo and Self technology

| Technology | Where in the code | Notes |
|---|---|---|
| Self Agent ID: signed requests verified against the Celo registry | [`src/app.mjs#L74`](src/app.mjs#L74) `selfGate`, [`src/server.mjs#L25`](src/server.mjs#L25) | `SelfAgentVerifier` with replay protection; refusals logged and counted |
| Identity changes the product: tier from the Self proof | [`src/app.mjs#L118`](src/app.mjs#L118) `tierOf` | adult + Indian ID → household tier (5/day), other verified humans 3/day |
| Free quota per human (Self nullifier), shared by all their agents | [`src/app.mjs#L130`](src/app.mjs#L130) `meter` ([HumanMeter](https://github.com/nikhil-pn/humanmeter)), [`#L225`](src/app.mjs#L225) `/v1/me` | persisted, resets at midnight UTC |
| Self disclosures (adult, country only) | [`src/app.mjs#L111`](src/app.mjs#L111) `disclosed` | name, date of birth and ID number never read into a request |
| x402 on Celo mainnet (server) | [`src/app.mjs#L147`](src/app.mjs#L147) `paymentMiddleware`, [`#L173`](src/app.mjs#L173) `freeOrPaid` | `exact` scheme, USDC or USD₮, Celo facilitator; quotes and watches |
| Price watches | [`src/app.mjs#L259`](src/app.mjs#L259) `POST /v1/watch`, [`#L309`](src/app.mjs#L309) `checkWatches`, [`src/server.mjs#L92`](src/server.mjs#L92) | one answer per watch; checked every 30 min for 7 days; private to the human |
| On-chain per-person cap (BhavWatch) | [`contracts/src/BhavWatch.sol`](contracts/src/BhavWatch.sol) `open`, [`src/watch-chain.mjs`](src/watch-chain.mjs) | reads `getAgentId`, `isVerifiedAgent`, `getProofProvider`, `isProofFresh`, `proofExpiresAt`, `getHumanNullifier` from the Self registry inside the contract |
| Agent card (discovery) | [`src/app.mjs#L337`](src/app.mjs#L337), [`agent.json`](agent.json) | A2A-style card: skills, tiers, x402 terms; listed in the ERC-8004 registration file |
| ERC-8004 reputation | [`src/server.mjs#L45`](src/server.mjs#L45) reader, [`src/mcp.mjs#L206`](src/mcp.mjs#L206) `rate_bhav` | Reputation Registry `0x8004BAa1…9b63`, read at `/v1/reputation` |
| x402 buyer with a spending cap | [`src/agent.mjs#L24`](src/agent.mjs#L24) `createBuyerFetch`, [`#L50`](src/agent.mjs#L50) `setSpendControls` + policy | never more than $0.02 per answer, one chosen coin on Celo only |
| Agent Vault wallet payments | [`src/vault.mjs#L38`](src/vault.mjs#L38) `pay`, [`src/household.mjs#L18`](src/household.mjs#L18) `nearbyStores` | `payRequest` from the owner's wallet under the agent card's limits |
| Agent Vault signup + sign-in with a vault-minted password | [`src/vault-keralaspices.mjs`](src/vault-keralaspices.mjs) `requestKsLogin`, `register`, `signIn` | account holder approves the signup; the proxy types the password; a captcha would go to the owner's phone |
| Agent Vault sign-in and owner handoff (earlier) | [`src/vault-instacart.mjs#L31`](src/vault-instacart.mjs#L31), [`#L43`](src/vault-instacart.mjs#L43) | vault-opened login; captcha and email code handed to the owner |
| MCP server and agent skill | [`src/mcp.mjs`](src/mcp.mjs), [`SKILL.md`](SKILL.md) | eight tools (table above); the key stays in a local file, never in the model |
| ERC-8004 identities | [`scripts/register-8004.mjs`](scripts/register-8004.mjs), [`agent.json`](agent.json), [`household-agent.json`](household-agent.json) | #10088 and #10164 on Celo mainnet |
| Attribution tag on every transaction we send | [`scripts/chain.mjs`](scripts/chain.mjs) `withAttribution` | tag `celo_bc5d483f879e` (Loops: tag seen, agent wallet on file) |

## How it fits each track

| Track | In one line |
|---|---|
| [Self Agent ID: Verified Agent Payments](#self-agent-id-verified-agent-payments) | Self Agent ID decides who is served, how much is free and who pays, with payments over x402 on Celo. |
| [Agent Vault: Online & Onchain Checkouts](#agent-vault-online--onchain-checkouts) | An agent that signs in without seeing a password and pays from a capped wallet that refuses it at the limit. |

### Self Agent ID: Verified Agent Payments
A know-your-agent gateway for a paid data API. Every request is signed; an agent with no human behind it is refused before any work is done; what the human proved sets the tier; the free allowance is per human, not per agent; and only then does x402 charge.

| Track requirement | Bhav |
|---|---|
| Agent registered with Self Agent ID on Celo mainnet | Bhav **#211**, household buyer **#212** ([`agent-api.self.xyz/…/211`](https://agent-api.self.xyz/api/agent/info/42220/211)) |
| x402 payment through Celo's facilitator | [settlement 1](https://celoscan.io/tx/0x6113bb79235a96b96b362d88002cb4eec62a2d1a59f68db9cb9d2ce7b37b7090) · [settlement 2 (from MCP)](https://celoscan.io/tx/0x0c3b85edefffd6994bc3497e6bd8d402b71836e69db27a54eaf9a5c1e6ef699f) |
| Identity changes what the product does | the gate [`src/app.mjs#L74`](src/app.mjs#L74) and the tier [`#L118`](src/app.mjs#L118): no human → 403; Indian adult → 5 free a day; other verified human → 3 |
| A verified agent pays and an unverified one is turned away | `npm run demo:two-agents -- --pay` and the website's bot button |
| Two agents of the same person share one limit | [`#L130`](src/app.mjs#L130) keyed on the Self nullifier; [test](test/features.test.mjs); demo above; **and on chain:** BhavWatch reverted the same person's 4th watch ([tx](https://celoscan.io/tx/0x1723896c2831e934d50b36f504ca45f163ff2245f422ff09e35e55eb57c0ad04)) |
| ERC-8004 identity | #10088 (Bhav), #10164 (household agent) |

**What it saves a Kochi household.** From our own archive (620,588 price records, 17 Jul – 10 Nov 2026), comparing each store's cheapest in-stock offer hour by hour ([`scripts/savings.mjs`](scripts/savings.mjs), re-run it; live at [`/v1/savings`](https://devbox.tail84790b.ts.net/v1/savings)):

| Item | Hours compared | Cheapest (median) | Dearest app's best (median) | Median gap | Which app was cheapest |
|---|---|---|---|---|---|
| Chicken curry cut | 2,626 | ₹284/kg | ₹330/kg | 17% | Zepto 61% · Blinkit 27% · Instamart 12% of hours |
| Chicken breast | 2,000 | ₹448/kg | ₹553/kg | 12% | Zepto 82% · Instamart 18% |
| Eggs | 2,285 | ₹8.13 each | ₹8.58 each | 4% | Zepto 62% · Instamart 38% |

No app is always cheapest, so checking one app is a guess. A weekly basket of 2 kg curry cut and 30 eggs costs **₹812 at the cheapest app vs ₹917 at the dearest (₹105 a week, about ₹5,500 a year)**, or ₹48 a week against a random app. A watch at the 10th-percentile price (₹250/kg curry cut) saves more. It also replaces opening three apps before every order. Caveats: across brands; delivery fees and coupons excluded; the archive ends 10 Nov 2026.

**Who uses it.** Besides our own household agent, **[Purser](https://github.com/Spagero763/purser)**, another team's agent in this hackathon, is a Self-verified buyer (Self Agent ID **#248**, ERC-8004 #10221). Its [Loops project page](https://www.loops.house/explore-projects/purser-34a45) says: *"Purser's own agent is Self-verified (agent #248), so sellers that only serve verified buyers, like PrimeSentinel and Bhav, sell to it."* It got its first Bhav answer on 3 Dec 2026 (`/v1/stats`). That answer was free. Two people outside the team then each set up their own agent with [docs/JOIN.md](docs/JOIN.md), verified it with Self (Aadhaar), used their free answers and paid Bhav one cent in USDC on Celo mainnet:

| Who | Self Agent ID | Paid answer (6–7 Dec 2026) | What they use it for |
|---|---|---|---|
| Bubu | #282 | "eggs 30" → ₹8.47 an egg on Blinkit, lowest on record · [tx](https://celoscan.io/tx/0x32e093d91ddf40d68896d458b12286f80cab0da98f66c5e405fa4abd0d9792ed) | "checking egg and chicken prices before ordering groceries for the week" |
| Gopu Prasad | #283 | "eggs 30" → ₹8.47 an egg on Blinkit · [tx](https://celoscan.io/tx/0x481d30850932cee8d3022fd18f28e9c04ea7f31662fc99fa8e3054cac41bb5ae) | "comparing chicken and vegetable prices across Blinkit and Zepto before ordering" |

**How they joined.** We onboarded Bubu and Gopu ourselves on the night of 6 Dec, the way any new household would join: each made their own agent and key, proved they are a real person with their own Aadhaar in the Self app, and used their free answers. The hackathon faucet was down that night, so we sent each new agent its first few cents of USDC to try the paid step. Because of that we list them as named users, not as independent users under the hackathon rule. What it shows is real: two new people went from zero to a Self-verified agent paying Bhav on Celo mainnet in about ten minutes each, with [docs/JOIN.md](docs/JOIN.md).

Anyone can join with [docs/JOIN.md](docs/JOIN.md).

**Why it matters, and how it differs from a plain gate.** Self's own [bull case for agentic commerce](https://self.xyz/blog/a-bull-case-for-agentic-commerce) names agents that "track price movements" and buy only below a price. Bhav is that, for Indian groceries: live prices from the three quick-commerce apps households actually use, a deal check against months of history, and price watches. The gate is how it stays fair: one person, one allowance, and identity that changes the product (the household tier), not just a yes/no.

### Agent Vault: Online & Onchain Checkouts
Self's six requirements, and where each one is met:

| Requirement (Self livestream, 24 Nov) | Bhav |
|---|---|
| Sign in or check out on a regular website through Agent Vault | keralaspicesonline.com: account opened with a vault-minted password, then a fresh-session sign-in ([log](docs/proof/keralaspices-2026-12-06.log)); earlier instacart.com ([log](docs/proof/instacart-signin-2026-11-28.log)) |
| At least one x402 payment on Celo | two Buy lookups from the Agent Vault wallet ([1](https://celoscan.io/tx/0xc2f9f9c9bcdd1986c130174e5220df4ac5ea8dec57f27288e4c7bd98624698bf), [2](https://celoscan.io/tx/0x8fcb23fb4490a2046fe876f31be7270b0870b7140bac28e03d13fbaa9ccd1a54)) |
| A spending limit, and the demo shows the agent hitting it | weekly budget refusal ([screenshot](docs/proof/agent-vault-weekly-budget-refusal.png)) |
| The agent never sees the card number or password | the keralaspicesonline.com password was minted in the vault and typed by the proxy; only `av_login_…` tokens and a wallet handle reach the agent |
| ERC-8004 identity | household agent #10164 |
| A public post with a demo clip and the repo | [X post](https://x.com/NikhilEth/status/2129668916289118542) by the builder, tagging @selfxyz and @Celo, with the demo video and repo link |

## Security

### What a stolen server key can do
The Bhav server holds no key that can move money: x402 payments arrive at Bhav's wallet and are settled by Celo's facilitator. A stolen server could serve wrong prices or stop serving, and could read the log of agent addresses and Self nullifier prefixes; it holds no names, dates of birth or ID numbers.

### What a stolen household-agent key can do
Step 1's buyer key can sign x402 payments of at most $0.02 each, only in its one chosen stablecoin (USDC or USD₮) on Celo (enforced in `src/agent.mjs`: a global cap, a per-coin cap and a one-coin policy, because the x402 client otherwise allows default stablecoins up to $1), from a wallet holding cents. Steps 2 to 4 hold no key: Agent Vault keeps the store password and the wallet key, and its agent card caps every payment ($0.05 each, $0.10 a week) and pauses at the limit.

### What the code guarantees
- No answer without a valid Self Agent ID signature; replayed or re-targeted signatures fail ([tests](test/service.test.mjs)).
- The free quota is per human, and a failed price lookup never uses one up.
- The buyer never pays more than its cap, in another coin, or on another network, even when a server offers several coins.
- The agent never fills a captcha or a code the site sent to the owner ([tests](test/instacart.test.mjs)).
- Watches belong to the person who made them: another person can neither list nor stop them, a person has at most 5 live off-chain watches (API) and 3 open BhavWatch watches on chain (the contract's own cap, since each locks a fee), and a refused or failed watch costs nothing ([tests](test/features.test.mjs)).
- Bhav never fetches a URL a caller supplies (watches are polled, not pushed), so it cannot be turned against other servers.

### What you trust us for
- That the prices are what the stores showed (each answer links to the product page; prices are scraped live, not stored).
- That the service is up: it runs on one home server in India, because the store pages need a real browser and an Indian location.
- The website demo lane (`/v1/demo`) answers without a Self Agent ID, rate-limited to one request every 12 seconds for everyone, so people can try it.

## Repository

```text
contracts/             BhavWatch (Solidity, Foundry): on-chain per-person cap from the Self registry; 33 tests incl. a live-Celo fork
src/watch-chain.mjs    sign BhavWatch price attestations (EIP-712), read watches
src/app.mjs            the service: Self gate, tiers, quota per human, x402, price watches, agent card, demo lane, stats
src/server.mjs         wires the real Self verifier, Celo facilitator and live prices
src/agent.mjs          the buyer agent's client: signs with Self Agent ID, pays x402 under a cap
src/buyer.mjs          CLI for the buyer agent (npm run ask)
src/mcp.mjs            MCP server: get_price, watch_price, my_watches, stop_watch, my_agent, rate_bhav, watch_on_chain, my_onchain_watches
src/prices/            live store search (Zepto, Blinkit, Instamart) and the price archive check
src/vault.mjs          Agent Vault wallet payments
src/household.mjs      the household agent's Buy lookups (open stores nearby)
src/vault-keralaspices.mjs, src/vault-dailyfish.mjs, src/vault-instacart.mjs, src/vault-signin.mjs   Agent Vault sign-ins
scripts/               two-agents demo, household agent run, ERC-8004 + Self registration, new users, live check
test/                  61 tests (real libraries against signature-checking fakes, incl. an end-to-end MCP client)
web/                   the website (Next.js)
docs/                  join guide, demo script, requirements map, proof
```

**Docs:**
- [docs/JOIN.md](docs/JOIN.md): use Bhav with your own agent.
- [AGENTS.md](AGENTS.md): a one-minute check for judges and AI screeners.
- [SKILL.md](SKILL.md): the agent skill: when to call Bhav and how to read the answer.
- [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md): every rule and track requirement, with proof.
- [docs/DEMO.md](docs/DEMO.md): the demo script.
- [AI_USAGE.md](AI_USAGE.md): how AI built this, how each part was checked, and where it was wrong.

## Hackathon notes

- **Built during the hackathon.** The repository's first commit is from 21 November 2026 and there is no earlier history. The price archive Bhav compares against is data collected by our own tracker from July 2026; all code here is new.
- **Tracks:** Self Agent ID (Verified Agent Payments), Agent Vault (Online & Onchain Checkouts).
- **Team:** **Nikhil P N** (builder: code, contracts, onchain setup) and **Hina Hanan** (product and ideation, design, and presenter of the [demo video](https://youtu.be/TivL0FYLznk)).
- **Written with AI assistance:** the code, tests and docs were written by Claude Code (Anthropic) working with Nikhil P N, who chose what to build and did every human step (Self proof, approvals, captchas). Details in [AI_USAGE.md](AI_USAGE.md).
- **Libraries:** `@selfxyz/agent-sdk`, `@x402/express`, `@x402/fetch`, `@x402/evm`, `@agentvault/playwright`, `@celo/attribution-tags`, `@modelcontextprotocol/sdk`, `viem`, `express`, `playwright-core`; website: Next.js, React, Tailwind.
- **External services:** Self registry (Celo), Celo x402 facilitator, Agent Vault, Buy (usebuy.ai), Zepto, Blinkit and Instamart (public search pages).
- **License:** MIT. See [LICENSE](LICENSE).
