# Use Bhav with your own agent (10 minutes)

You will make your own AI agent, prove to Self that a real person stands behind it, and let it ask Bhav for
live grocery prices in Kochi: 5 answers a day are free if you verify as an Indian adult (Aadhaar or an Indian passport), 3 otherwise,
then each answer costs $0.01 USDC or USD₮, paid by your agent on Celo.
Everything is yours: your key, your phone, your wallet. Nobody else can spend your money.

## You need
- A phone with the **Self** app ([self.xyz](https://self.xyz), App Store / Play Store) and your **passport or Aadhaar**.
- A laptop (Mac or Linux) with **Node 22+** (`node -v`; if older: `nvm install 22`) and git.
- About **$0.10 of USDC or USD₮ on Celo**. Easiest: during the hackathon, claim free USD₮ from Celo's faucet (step 5). Or use your own wallet (MiniPay, Valora, MetaMask on Celo).

## Steps
1. **Get the code**
   ```bash
   git clone https://github.com/nikhil-pn/bhav && cd bhav && npm i
   ```
2. **Make your agent**
   ```bash
   npm run agent:new
   ```
   It saves your agent's key to `my-agent.env` (only on your laptop) and prints your **agent address** (`0x…`). Copy it.
3. **Prove a human is behind it (Self Agent ID)**
   ```bash
   npm run agent:link
   ```
   Open the printed link on your phone (or open it on the laptop and scan the QR with the Self app), and confirm in the Self app.
   It shares only that you are a unique person, over 18, and your ID's country; no name, no document number. Then check:
   ```bash
   npm run agent:status        # wait until it says verified true
   ```
4. **Ask for a price (free)**
   ```bash
   npm run ask -- "eggs 30"
   npm run ask -- "chicken curry cut"
   npm run ask -- "milk 1 litre"
   ```
   Each answer says the cheapest shop, the price per kg or per piece, and whether it is a deal.
5. **Fund your agent** (no CELO needed for gas), either:
   - **free:** open Celo's hackathon faucet https://app.faucetdrops.io/faucet/celo-agentic-hackathons-usdt-c654 , enter code **QXO4ND**
     (the third character is the letter O) and claim **0.10 USD₮** to your agent address (open until 7 Dec, first come, first served); or
   - send **0.10 USDC or USD₮ on Celo** from your own wallet to your agent address (step 2).
   Your agent pays with whichever of the two it holds.
6. **Use up the free answers, then ask once more (paid)**
   `npm run ask` prints `freeLeftToday`; ask until it is 0 (5 with an Indian ID, 3 otherwise), then once more:
   ```bash
   npm run ask -- "onion 1kg"
   ```
   This time Bhav answers `402 Payment Required`, your agent pays $0.01 USDC on Celo by itself (never more than $0.02), and you get the
   answer plus a transaction link. Copy that link.
7. **Optional: watch a price.** Through the MCP tools below, ask your assistant "tell me when 30 eggs are ₹8 each or less" (`watch_price`).
   Bhav checks every 30 minutes for a week; `my_watches` shows the hit.
8. **Optional: give it to your AI assistant.** Add Bhav as MCP tools to Claude Code (or any MCP agent):
   ```bash
   claude mcp add bhav -- node "$PWD/src/mcp.mjs"
   ```
   Then just ask your assistant "where is chicken curry cut cheapest in Kochi right now?". It calls `get_price` with your agent, and pays
   the cent itself when needed.
9. **Tell us in one line** what you would use it for (e.g. "checking chicken prices before ordering for the weekend"), and send
   us your agent address and the transaction link. We add you to the README as a user, with your permission.

## If something goes wrong
| You see | Do this |
|---|---|
| `403 not_a_verified_human_backed_agent` | step 3 is not finished: run `npm run agent:status` until `verified true` |
| `402` and no answer | your agent has no USDC or USD₮: do step 5 (on **Celo**, not another chain) |
| `my-agent.env already exists` | fine: it shows your existing agent address |
| anything else | send the whole output to Nikhil |

Your key stays in `my-agent.env` on your laptop; do not share that file. Delete it when you are done if you like.
