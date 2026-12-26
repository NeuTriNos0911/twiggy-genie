# Chat selection verification — 26 December 2026

Local working-tree candidate based on `9ac6dd4`; no production deployment is included.

The intended flow is suggestions → user selects a dish → cart → review popup → explicit placement. Natural selections do not need an action keyword. The exact offered variant and price are retained across turns.

| Check                                 | Observed result                                                                                                                                                                                                               |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Regression before fix                 | Bare `Rava Upma` and `I choose Rava Upma` both failed to add a dish.                                                                                                                                                          |
| `npm run ci`                          | Passed: format, lint, types, 141 isolated tests and production build. Five opt-in live tests were skipped.                                                                                                                    |
| Chrome browser suite                  | 26 passed; two production audits skipped. Includes recommendation Add → popup, interrupted-model recovery without duplicate addition, explicit placement, cart editing and mobile scrolling.                                  |
| All 12 MCP tools                      | Passed through the real authenticated Streamable HTTP transport and loopback socket in `tests/integration/mcp-server.test.ts`, backed by isolated PostgreSQL/PGlite. No mocked tool results.                                  |
| MCP adversarial suite                 | 23/23 passed. [Report](./mcp-adversarial/latest-report.md).                                                                                                                                                                   |
| Original Gemini conversation          | Passed: breakfast suggestions under ₹250 left the cart empty; `Rava Upma (Regular)` added **D0009, one portion, ₹228** and previewed it; later explicit confirmation placed it; tracking, history and cancellation succeeded. |
| Gemini `I choose Rava Upma (Regular)` | Passed after the per-minute cooldown: correct D0009/₹228 cart and preview, no placement before confirmation.                                                                                                                  |
| Gemini Hinglish selection             | Incomplete: one attempt reached successful D0009 addition before a per-minute quota failure interrupted preview; the later attempt hit the daily free-tier quota. Do not count this as a passed live scenario.                |
| Rendered review                       | Mocked backend captures inspected at 1920, 1440, 768, 390 and 320px, plus 320×480. No horizontal overflow; final actions reachable by internal scrolling.                                                                     |

All live-model calls used the configured Google `gemini-3.5-flash-lite` model with fresh evaluator users in isolated PGlite. No production users, carts or orders were changed. Both [the initial run](./live-regression.json) and [the follow-up run](./selection-followups.json) retain successful turns and failed quota attempts. Quota errors were observed from the provider response: first a 15-request/minute limit, then a 500-request/day free-tier limit. Further provider retries were stopped after the daily limit.

The Hinglish path passes isolated agent integration coverage, alongside bare names, natural choices and ordinal selections. That does not replace the blocked real-provider check. A fresh complete 40-intent evaluation, production deployment and production verification of this candidate remain unverified.

Re-run the targeted live tests once provider quota is available:

```powershell
$env:RUN_LIVE_AGENT_TESTS = 'true'
$env:LIVE_AGENT_REPORT = 'eval-results/chat-selection-2026-12-26/rerun.json'
node node_modules/vitest/vitest.mjs run tests/integration/genie-agent-live.test.ts -t 'Hinglish choice'
```

Tests use `.env.local` without printing credentials. Separate scenario runs or allow a cooldown between runs on the free tier. The browser screenshots use mocked data and are local review artifacts, not proof of a real-model browser session.
