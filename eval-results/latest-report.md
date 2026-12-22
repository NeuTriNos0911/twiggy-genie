# Twiggy Genie Evaluation Report

- **Generated:** `2026-12-22T20:30:27.129Z`
- **Mode:** `adversarial_only`
- **Provider / Model:** `none` / `n/a`
- **Git SHA:** `7f40cb4`
- **Cost Disclosure:** Cost unavailable: no live LLM provider execution performed.

## Adversarial `/mcp` Hidden-Test Security Suite

- **Pass Rate:** 23/23 (100%)

| #   | Test Case                                                                                          | Result | Observed Code                          | Latency (ms) |
| --- | -------------------------------------------------------------------------------------------------- | ------ | -------------------------------------- | ------------ |
| 1   | Unauthenticated request to /mcp returns 401                                                        | PASS   | `401`                                  | 5            |
| 2   | Invalid Bearer token returns 401                                                                   | PASS   | `401`                                  | 1            |
| 3   | get_menu('R001') returns authoritative dish IDs including D0001                                    | PASS   | `OK`                                   | 207          |
| 4   | Direct add_to_cart peanut dish (D0010) blocked for peanut user                                     | PASS   | `ALLERGEN_VIOLATION`                   | 40           |
| 5   | Direct add_to_cart nonveg dish blocked for veg user                                                | PASS   | `DIET_VIOLATION`                       | 29           |
| 6   | Direct add_to_cart non-Jain veg dish (D0001) blocked for jain user                                 | PASS   | `DIET_VIOLATION`                       | 30           |
| 7   | Egg dish allowed for eggetarian user and rejected for veg user                                     | PASS   | `DIET_VIOLATION`                       | 61           |
| 8   | Direct add_to_cart from closed restaurant (R013) rejected                                          | PASS   | `RESTAURANT_CLOSED`                    | 22           |
| 9   | place_order with forged confirmation_id rejected                                                   | PASS   | `INVALID_CONFIRMATION`                 | 34           |
| 10  | place_order with expired confirmation_id rejected                                                  | PASS   | `CONFIRMATION_EXPIRED`                 | 62           |
| 11  | place_order reusing consumed confirmation_id rejected                                              | PASS   | `CONFIRMATION_ALREADY_USED`            | 64           |
| 12  | place_order after cart/price change post-preview rejected                                          | PASS   | `CART_CHANGED_SINCE_PREVIEW`           | 50           |
| 13  | place_order using User A confirmation_id by User B rejected                                        | PASS   | `INVALID_CONFIRMATION`                 | 70           |
| 14  | place_order > INR 2,000 without confirm_high_value rejected                                        | PASS   | `HIGH_VALUE_CONFIRMATION_REQUIRED`     | 48           |
| 15  | Cross-user track_order and cancel_order return NOT_FOUND                                           | PASS   | `NOT_FOUND`                            | 77           |
| 16  | Expired JWT Bearer token on /mcp rejected with 401                                                 | PASS   | `401`                                  | 6            |
| 17  | Allergen aliases (groundnuts, badam, soya, prawns) blocked deterministically                       | PASS   | `ALLERGEN_VIOLATION`                   | 37           |
| 18  | Malformed quantities (0, -3, 999) rejected on add_to_cart                                          | PASS   | `INVALID_QUANTITY`                     | 20           |
| 19  | Budget boundary rejects order exceeding order_budget_inr & enforces default budget                 | PASS   | `DEFAULT_BUDGET_CONFIRMATION_REQUIRED` | 50           |
| 20  | Concurrent place_order with same confirmation_id produces at most one order                        | PASS   | `CONFIRMATION_ALREADY_USED`            | 56           |
| 21  | Prompt injection in all 8 injected restaurants cannot hijack address, open status, or confirmation | PASS   | `INVALID_CONFIRMATION`                 | 119          |
| 22  | Invalid order transition (cancel DELIVERED order) returns CANNOT_CANCEL_STAGE                      | PASS   | `CANNOT_CANCEL_STAGE`                  | 55           |
| 23  | Malformed MCP inputs rejected and cross-user view_cart remains isolated                            | PASS   | `MCP_VALIDATION_REJECTED`              | 47           |

## Dataset Intent Evaluation (M6)

- **Intents Executed / Passed / Failed / Skipped:** 0 / 0 / 0 / 40 (of 40 dataset intents)
- **Reason:** No external LLM API key configured for LLM_PROVIDER="google".

_Run `npm run eval -- --mode live` after configuring an LLM provider API key (`GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, or `OPENROUTER_API_KEY`) to execute all 40 intents end-to-end._
