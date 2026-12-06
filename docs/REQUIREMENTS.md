# Requirements map

Official text: https://www.loops.house/agents-open-for-business (read 21 Nov 2026; track tabs re-read 6 Dec 2026). Each row gets a proof link when it is done.

## All tracks
| Requirement | Status | Proof |
|---|---|---|
| Celo mainnet only | done | agent #10088 on mainnet |
| Agent registered on ERC-8004 | done | Bhav #10088 [tx](https://celoscan.io/tx/0xd041f1b77e5a7d1791dc0c3e4e6158cb3a4c44f2c4471d5e2c5d4c3c34d1bab4); household agent #10164 [tx](https://celoscan.io/tx/0xea427047073fd4e17fd0a6dc36eb78de4dc989a723188415c4acca5609d01bc7) |
| Self Agent ID (recommended for all, required for the Self Agent ID track) | done | Self Agent ID #211, [tx](https://celoscan.io/tx/0x37226569553840e5e0afbbf2f62af16a2e6530c2b0eb79174beafde4ec51b71b) |
| Public GitHub repo at registration | done | this repo |
| Attribution tag in every counted transaction; x402 PayTo address registered | partial | PayTo/agent wallet `0x33A8…3b9F` on file with Loops, tag seen on-chain, ERC-8004 registered (Loops "Celo: all set", 28 Nov). Every transaction Bhav and the household agent send is tagged. x402 settlements are submitted by Celo's facilitator, which does not yet support the x402 `builder-code` extension (`api.x402.celo.org/supported`, 28 Nov), so those carry no tag; asked Celo DevRel. |
| Code written from 20 Nov | done | `git log` |
| Named user, real job done | done | the builder's household in Kochi: household agent #212 checks the cheapest of Zepto, Blinkit and Instamart before ordering ([paid answers](https://celoscan.io/tx/0x0c3b85edefffd6994bc3497e6bd8d402b71836e69db27a54eaf9a5c1e6ef699f)); Bubu (Self #282, [paid](https://celoscan.io/tx/0x32e093d91ddf40d68896d458b12286f80cab0da98f66c5e405fa4abd0d9792ed)) and Gopu Prasad (Self #283, [paid](https://celoscan.io/tx/0x481d30850932cee8d3022fd18f28e9c04ea7f31662fc99fa8e3054cac41bb5ae)) check grocery prices before ordering, with their own agents set up via [JOIN.md](JOIN.md) |
| Independent users (wallets outside the team, not funded by us) | in progress | Purser, another team's agent (Self Agent ID #248, ERC-8004 #10221), served a free answer on 3 Dec 2026 (`/v1/stats`) |

## Self Agent ID: Verified Agent Payments
Judging: integration 30%, innovation and value 30%, named user and real job 25%, real use 15%.
| Requirement | Status | Proof |
|---|---|---|
| A service where Self Agent ID decides who is served, paid or limited | done | `src/app.mjs` gate + free quota per human (Self nullifier); live at https://devbox.tail84790b.ts.net/v1/quote; `npm test` |
| Payments through x402 on Celo | done | $0.01 USDC on mainnet, [settlement tx](https://celoscan.io/tx/0x6113bb79235a96b96b362d88002cb4eec62a2d1a59f68db9cb9d2ce7b37b7090); `npm run test:live` confirms it on chain |
| Demo shows an agent with no human behind it being refused or limited (host's tip) | done | refusal button on https://bhav.exprmnts.fun; `curl -si https://devbox.tail84790b.ts.net/v1/quote?q=eggs` → 403 |
| Identity changes what the product does (track page) | done | gate `src/app.mjs` `selfGate`; tier `tierOf`: Indian adult → household tier 5 free/day, other verified human → 3, no human → 403; tests in `test/features.test.mjs` |
| If anything is limited per person, two agents of the same person share one limit (track page) | done, also on chain | BhavWatch `0x9956…72a6` reverted the same person's 4th watch (`HumanCapReached`, tx `0x1723896c…ad04`) after agents #212 and #211 opened three;  quota keyed on the Self nullifier (`spendFree`); `/v1/me`; `npm run demo:two-agents` on mainnet (Self #212 and #211, same human, one count: README "Try it" 2b) |
| Submit the agentId and an x402 tx hash | ready | Self Agent ID 211 (household buyer 212); tx `0x6113bb79235a96b96b362d88002cb4eec62a2d1a59f68db9cb9d2ce7b37b7090` |
| Public X post with demo clip + repo, tagging @selfxyz and @Celo (track page) | done | [X post](https://x.com/NikhilEth/status/2129668916289118542) with the [demo video](https://youtu.be/TivL0FYLznk) and repo link |

## Agent Vault: Online & Onchain Checkouts
Judging: same as above.
| Requirement | Status | Proof |
|---|---|---|
| The agent signs in on a regular website through Agent Vault (meets the requirement) | done | keralaspicesonline.com (Kerala groceries), 6 Dec: signup approved by the account holder, account opened with a vault-minted 24-character password nobody has seen, then a fresh-session sign-in ([log](proof/keralaspices-2026-12-06.log)). Earlier: instacart.com, 28 Nov ([log](proof/instacart-signin-2026-11-28.log)) |
| Optional: a real, low-value checkout | — | not planned |
| A spending limit or rule in Agent Vault, and the demo shows the agent hitting it (livestream, 24 Nov) | done | agent card $0.05/payment, $0.10/week: two $0.04 store lookups paid, the third refused "over the weekly limit", card auto-paused ([screenshot](proof/agent-vault-weekly-budget-refusal.png)); earlier with a $0.02 cap, refused "over the per-transaction cap" ([screenshot](proof/agent-vault-cap-refusal.png)) |
| The agent never sees the card number or password | yes, by design | agent holds tokens only; Agent Vault pays and signs in (`src/vault.mjs`, `src/vault-signin.mjs`); test checks no secret crosses `pay()` |
| A public post by a team member with demo clip + repo link, tagging @selfxyz and @Celo (track page) | done | [X post](https://x.com/NikhilEth/status/2129668916289118542) with the [demo video](https://youtu.be/TivL0FYLznk) and repo link |
| Pays onchain with x402 | done | from the Agent Vault wallet on Buy: [tx 1](https://celoscan.io/tx/0xc2f9f9c9bcdd1986c130174e5220df4ac5ea8dec57f27288e4c7bd98624698bf), [tx 2](https://celoscan.io/tx/0x8fcb23fb4490a2046fe876f31be7270b0870b7140bac28e03d13fbaa9ccd1a54), [6 Dec run](https://celoscan.io/tx/0x88348cf6c3af835299b77e8dea3598e92087c8e728fa6131f7b99f9251f336b5) |
