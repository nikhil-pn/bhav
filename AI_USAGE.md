# How AI built Bhav

Bhav is built by Nikhil P N working with an AI coding agent, [Claude Code](https://claude.com/claude-code) (Anthropic),
running in a terminal on our own always-on Linux machine and driven from a phone.

- **Written by the agent:** the code, tests, scripts, website and docs in this repository.
- **Done by the human:** choosing what to build, product and design decisions, reviewing the work, and every step only a
  person can do: signing in, the Self identity proof, typing OTPs and approving any payment.
- **Commits:** made by the agent in small steps during the hackathon, under the owner's git name with a `Co-Authored-By` line.

This file will grow as the build goes on: where the agent was wrong, and how each part was checked on Celo mainnet.

## 6 Dec: what was added, and how it was checked
- **Identity tiers, `/v1/me`, price watches, agent card, reputation readout, MCP tools** were written by the agent after two research
  passes (the live track pages and rival projects). Each has tests against the real Self verifier and x402 libraries (`test/features.test.mjs`,
  `test/mcp-e2e.test.mjs`); two tests were mutation-checked (the watch privacy check and the adult rule were broken on purpose and the
  tests failed). Then real runs on Celo mainnet: `npm run demo:two-agents` (Self #212 and #211, one human, one count) and a price watch
  created through the MCP server over stdio.

## How each part was checked
| Part | How the agent checked it | Where |
|---|---|---|
| Self Agent ID gate, free quota per human, x402 | 24 tests run the real verifier and x402 libraries against a local registry and a facilitator that check signatures; the agent then broke the code four ways on purpose (gate open, quota per agent, never charging, ignoring the verifier) and the tests failed every time | `test/service.test.mjs` |
| Live mainnet service | a read-only check: health, the refusal, and every listed settlement confirmed on Celo | `npm run test:live` |
| Agent Vault payments and limits | tests against a fake Agent Vault that answers like the live one; then live: a $0.04 payment refused by the $0.02 cap, a $0.005 Buy payment settled on Celo | `test/vault.test.mjs`, `docs/proof/` |
| CI | `npm ci && npm test` on every push | `.github/workflows/test.yml` |

## The website
The agent redesigned https://bhav.exprmnts.fun on 28 Nov at the owner's request: a sticker style, an original logo (a rupee price tag,
`web/public/brand/`), one short page instead of two, no emojis, and partner marks from their official sources (`web/public/brand/partners/CREDITS.txt`).
It checked the build at phone and desktop widths with screenshots and confirmed the live site after each deploy.

## Where the agent was wrong (and what fixed it)
| When | Mistake | Caught by | Fix |
|---|---|---|---|
| 28 Nov | README said Agent Vault wallet payments were live before any had settled | an independent judge agent asked to review the repo | docs now say exactly what is proven; a payment settled later that night |
| 28 Nov | the first live smoke test failed on a settlement tx that does exist | re-reading the tx on three RPCs | public RPCs drop requests: the check now retries and falls back |
| 28 Nov | the agent's own smoke-test refusals were counted as real refused agents in the public stats | reading `/v1/stats` before and after | checks send `x-bhav-check: smoke` and are left out |
| 28 Nov | the amazon.in sign-in looked successful (no sign-in form on the page) | adding a positive check (order links) | it was Amazon's automated-access block page; see below |
| 28 Nov | the deal-posts step used Buy's X search, whose seller failed twice after payment | Agent Vault answered `payment_outcome_unknown` (both later "released, not paid") | switched to Buy's Reddit search, which settled |
| 28 Nov | the Reddit step returned community names, not posts: filler with no job | a live run and an independent judge | replaced by a Google Places lookup of open supermarkets nearby, a real household job; field mask sent as `fields=` because Agent Vault cannot send headers |
| 6 Dec | `npm audit` showed 1 critical and 4 high advisories (cross-spawn; `ws` under ethers and viem) | an independent review of rival projects' AskBots reviews, which check this | `npm audit fix` + an `overrides` pin of `ws` 8.23.1; 0 vulnerabilities, tests re-run |
| 6 Dec | README and docs links pointed at old line numbers in `src/app.mjs` after the new features moved the code | re-reading every `#L` link against `grep -n` | links recomputed; judges follow these to "the file and line" the Self track asks for |
| 6 Dec | the first `rate_bhav` run failed with a raw viem gas error | a live MCP run on mainnet from a wallet with 0.019 CELO | the tool now checks the balance first and says how much CELO to add |
| 6 Dec | a cold standalone price lookup took over 150 s and was killed | timing the live service instead (warm browser): 21.6 s for all three stores | added a gentle 15-minute warm-up of five everyday items and a 20-minute cache, so common answers return in about a second |

## Things that did not work, on purpose left in
- **amazon.in through Agent Vault.** The proxy reaches the sign-in form and types the email and password, then Amazon serves its
  automated-access block page (no form, two links, two images). Agent Vault's own registry marks amazon.in "partial". The agent does
  not try to get past bot walls, so the household agent signs in to a site Agent Vault has verified instead.
- **instacart.com through Agent Vault, first try.** Instacart showed a reCAPTCHA; the owner's live view on his phone dropped and he
  released the page unsolved. Second try (same night): he solved it on the live page and the agent finished the sign-in itself.
  The agent never sees the captcha, the code or the password; a human check is always the owner's.
