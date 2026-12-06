# Bhav demo (about 2:45): script and shot list

For the Agents Open for Business submission and the public post the Self tracks ask for (demo clip + repo link, tagging
@selfxyz and @Celo, the track page's wording). Every shot is a real run on Celo mainnet; nothing is mocked. Times are targets.

| Track page asks the demo to show | Scene |
|---|---|
| A verified agent paying and an unverified agent turned away (Self Agent ID) | 4, 5 |
| Two agents of the same person sharing one limit (Self Agent ID) | 5, and on chain in 6 |
| Identity changing what the product does (Self Agent ID) | 4 |
| Sign-in on a regular website through Agent Vault, never seeing the password or card (Agent Vault) | 7 |
| A spending limit in Agent Vault, and the agent hitting it (Agent Vault) | 7 |
| An x402 payment through Celo's facilitator (both) | 5, 7 |

## 1 · 0:00 The problem
**Say:** "In Kochi, the price of a kilo of chicken can change three times in a day, and it is different on Zepto, Blinkit and
Instamart. More and more, an AI agent does this shopping for us. So who should a price service for agents serve, and how do
you let an agent act for your family without handing it your password or your money?"

## 2 · 0:20 Meet Bhav
**Show:** https://bhav.exprmnts.fun hero. **Say:** "This is Bhav. Bhav means price… It checks all three apps live and sells the
answer to other AI agents, one answer at a time, on Celo."

## 3 · 0:32 The live answer
**Show:** "Ask Bhav" → `eggs 30` → the three-store answer, per egg, with the deal line.

## 4 · 0:47 The gate, and identity changes the product
**Show:** the "Ask without a human behind you" button → `403 human_backed_agents_only`; then
`curl -s https://devbox.tail84790b.ts.net/.well-known/agent-card.json` → the two tiers (household 5/day, standard 3/day).
**Say:** "…an adult with an Indian ID, the household Bhav is built for, gets five free answers a day; anyone else verified gets three."

## 5 · 1:12 One person, one allowance, then one cent
**Show:** `npm run demo:two-agents -- --pay`
```text
🤖 bot, no human behind it      → 403 human_backed_agents_only
🧑 agent A 0x964F…7334 (Self #212) → human 192698748124…, tier household, 5/5 free left today
🧑 agent B 0x33A8…3b9F (Self #211, the same person's other agent, also Bhav's seller key) → human 192698748124…, tier household, 5/5 free left today
   same person behind both agents → one shared allowance
   A asks … 4 left · B asks … 3 left · …
💸 A asks again → 402 → signs $0.01 USDC (EIP-3009, no gas) → 200 · paid
   settled on Celo: https://celoscan.io/tx/0x…
```
Then open the celoscan link.

## 6 · 1:34 BhavWatch: the per-person rule on chain
**Show:** Celoscan: the same person's 4th watch reverted `HumanCapReached`
([0x1723…ad04](https://celoscan.io/tx/0x1723896c2831e934d50b36f504ca45f163ff2245f422ff09e35e55eb57c0ad04)), then the fill with Bhav's signed
price ([0x7c2b…8944](https://celoscan.io/tx/0x7c2bf817d32dba449dfb93ecd1935e8ba47a87e4bf3d42b6aa745e8ed5cf8944), `Filled`: 847 paise, blinkit),
then the verified source on Sourcify. Optional: Claude calling `watch_price`.
**Say:** "…a bot can't open one, and my second agent's fourth watch reverts: one person, three watches. No hit, no fee."

## 7 · 1:52 The household agent's hands: Agent Vault
**Show:** `node scripts/household.mjs "eggs 30"`:
1. Instacart sign-in through Agent Vault: the agent holds only `av_login_…` tokens; the captcha goes to the phone (phone screen recording).
2. $0.04 paid on Buy (Google Places) from the Agent Vault wallet → tx on celoscan.
3. The third lookup → **refused: over the weekly limit** ($0.10/week), card paused (Agent Vault Activity page).

## 8 · 2:19 Proof and close
**Show:** `/v1/stats`, the README proof table, `npm test` (58 passing) and `forge test` (33), ERC-8004 #10088 and Self #211, then the end card
(site + repo). **Say:** "…another team's agent already uses it. That is Bhav: the grocery price, from one agent to another."

## Before recording
- Agent Vault → Agent cards → **Resume** "Bhav household agent" (it pauses itself at the weekly limit).
- Household agent #212 holds ≥ $0.05 USDC; the person has 3–5 free answers left today (UTC day), so the countdown shows.
- MCP for Claude Code: `claude mcp add bhav -- env BHAV_BUYER_ENV=$HOME/.config/pi/bhav-buyer.env node "$PWD/src/mcp.mjs"`.

## The post (builder)
> Bhav: live Indian grocery prices for AI agents, on @Celo.
> Only agents with a real human behind them get answers (@selfxyz Agent ID). An Indian adult gets 5 free a day, anyone else verified 3,
> shared by all their agents; then $0.01 over x402. Agents can watch a price ("eggs at ₹8 or less"), from Claude via MCP.
> The household agent signs in and pays through Agent Vault, and is stopped at its spending cap.
> Demo below · Repo: github.com/nikhil-pn/bhav · Live: bhav.exprmnts.fun
> @selfxyz @Celo @CeloDevs #AgentsOpenForBusiness
