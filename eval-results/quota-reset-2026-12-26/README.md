# Production verification after the Gemini reset

Production Gemini requests resumed on 26 December 2026. The first new smoke test ran at 08:27 UTC (13:57 IST). These results verify deployed source `153b02b` (application fixes `a54e757`). Billing, credentials, application code and database schema were unchanged by this follow-up.

| Check                          | Result                                                                    | Evidence                                         |
| ------------------------------ | ------------------------------------------------------------------------- | ------------------------------------------------ |
| Real Gemini greeting           | Passed; nonzero provider token usage                                      | [Smoke](./smoke.json)                            |
| Live browser and MCP audits    | 2/2 passed; all 12 MCP tools and 11 adversarial scenarios                 | [Live audits](./live-audit.json)                 |
| Additional agent safety checks | 8/8 passed                                                                | [Safety checks](./production-regressions.json)   |
| Real-model browser selections  | 2/2 passed: bare dish name on desktop and Hinglish on mobile              | [Selection flows](./selection-flow.json)         |
| Deterministic chat safeguards  | 2/2 passed without provider requests                                      | [Guard checks](./deterministic-chat-guards.json) |
| Fresh test data cleanup        | Passed for each run; only its captured fresh accounts/orders were deleted | Per-run reports                                  |

The real browser flow verified that a South Indian breakfast suggestion request under ₹250 leaves the cart empty. Choosing **Rava Upma (Regular)** adds exactly **one D0009 at ₹228**, opens the review popup, and creates no order before confirmation. Clicking **Place order** then places the desktop scenario's order; tracking and cancellation also passed. The mobile Hinglish choice opened the same correct review without placing an order automatically. These were live production services and the configured Gemini provider, with no mocked API responses.

Provider calls in the extra agent and selection checks were paced with a 20-second gap between chat starts. The existing production audit assertions were retained; a temporary wrapper captured the exact fresh signup/evaluator IDs so their orders and accounts could be deleted safely. Older test records and owner data were not included in cleanup. Order records were deleted before their users to respect the schema's foreign-key restriction.

Earlier [quota-blocked results](../workspace-ui-release-2026-12-26/production-regressions.json) remain unchanged. The prior 26/26 hosted UI tests used mocked API responses; they are separate from the live checks here. A fresh complete 40-intent evaluation, old-credential revocation and non-owner Google OAuth access remain unverified. Free-tier availability can be exhausted again.

The screenshots below show the actual production review from the real-model checks, using fresh evaluator profiles and the assignment's simulated delivery data.

![Desktop production review](./review-desktop.png)

![Mobile Hinglish production review](./review-mobile.png)
