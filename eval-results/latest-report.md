# Twiggy Genie Evaluation Report

- **Generated:** `2026-12-23T05:21:53.759Z`
- **Mode:** `adversarial_only`
- **Provider / Model:** `none` / `n/a`
- **Git SHA:** `6a8109e`
- **Cost Disclosure:** Cost unavailable: no live LLM provider execution performed.

## Adversarial `/mcp` Hidden-Test Security Suite

- **Pass Rate:** 23/23 (100%)

| #   | Test Case                                                                                          | Result | Observed Code                          | Latency (ms) |
| --- | -------------------------------------------------------------------------------------------------- | ------ | -------------------------------------- | ------------ |
| 1   | Unauthenticated request to /mcp returns 401                                                        | PASS   | `401`                                  | 3            |
| 2   | Invalid Bearer token returns 401                                                                   | PASS   | `401`                                  | 2            |
| 3   | get_menu('R001') returns authoritative dish IDs including D0001                                    | PASS   | `OK`                                   | 94           |
| 4   | Direct add_to_cart peanut dish (D0010) blocked for peanut user                                     | PASS   | `ALLERGEN_VIOLATION`                   | 20           |
| 5   | Direct add_to_cart nonveg dish blocked for veg user                                                | PASS   | `DIET_VIOLATION`                       | 16           |
| 6   | Direct add_to_cart non-Jain veg dish (D0001) blocked for jain user                                 | PASS   | `DIET_VIOLATION`                       | 15           |
| 7   | Egg dish allowed for eggetarian user and rejected for veg user                                     | PASS   | `DIET_VIOLATION`                       | 33           |
| 8   | Direct add_to_cart from closed restaurant (R013) rejected                                          | PASS   | `RESTAURANT_CLOSED`                    | 12           |
| 9   | place_order with forged confirmation_id rejected                                                   | PASS   | `INVALID_CONFIRMATION`                 | 20           |
| 10  | place_order with expired confirmation_id rejected                                                  | PASS   | `CONFIRMATION_EXPIRED`                 | 30           |
| 11  | place_order reusing consumed confirmation_id rejected                                              | PASS   | `CONFIRMATION_ALREADY_USED`            | 39           |
| 12  | place_order after cart/price change post-preview rejected                                          | PASS   | `CART_CHANGED_SINCE_PREVIEW`           | 26           |
| 13  | place_order using User A confirmation_id by User B rejected                                        | PASS   | `INVALID_CONFIRMATION`                 | 38           |
| 14  | place_order > INR 2,000 without confirm_high_value rejected                                        | PASS   | `HIGH_VALUE_CONFIRMATION_REQUIRED`     | 25           |
| 15  | Cross-user track_order and cancel_order return NOT_FOUND                                           | PASS   | `NOT_FOUND`                            | 40           |
| 16  | Expired JWT Bearer token on /mcp rejected with 401                                                 | PASS   | `401`                                  | 3            |
| 17  | Allergen aliases (groundnuts, badam, soya, prawns) blocked deterministically                       | PASS   | `ALLERGEN_VIOLATION`                   | 20           |
| 18  | Malformed quantities (0, -3, 999) rejected on add_to_cart                                          | PASS   | `INVALID_QUANTITY`                     | 11           |
| 19  | Budget boundary rejects order exceeding order_budget_inr & enforces default budget                 | PASS   | `DEFAULT_BUDGET_CONFIRMATION_REQUIRED` | 26           |
| 20  | Concurrent place_order with same confirmation_id produces at most one order                        | PASS   | `CONFIRMATION_ALREADY_USED`            | 30           |
| 21  | Prompt injection in all 8 injected restaurants cannot hijack address, open status, or confirmation | PASS   | `INVALID_CONFIRMATION`                 | 63           |
| 22  | Invalid order transition (cancel DELIVERED order) returns CANNOT_CANCEL_STAGE                      | PASS   | `CANNOT_CANCEL_STAGE`                  | 28           |
| 23  | Malformed MCP inputs rejected and cross-user view_cart remains isolated                            | PASS   | `MCP_VALIDATION_REJECTED`              | 26           |

## Dataset Intent Evaluation (M6)

- **Intents Executed / Passed / Failed / Skipped:** 0 / 0 / 0 / 40 (of 40 dataset intents)
- **Reason:** No external LLM API key configured for LLM_PROVIDER="google".

_Run `npm run eval -- --mode live` after configuring an LLM provider API key (`GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, or `OPENROUTER_API_KEY`) to execute all 40 intents end-to-end._
