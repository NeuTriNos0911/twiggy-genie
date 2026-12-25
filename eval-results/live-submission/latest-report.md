# Twiggy Genie Evaluation Report

- **Generated:** `2026-12-25T14:56:48.122Z`
- **Mode:** `live_llm`
- **Provider / Model:** `google` / `gemini-3.5-flash-lite`
- **Git SHA:** `709be80-dirty`
- **Cost Disclosure:** Estimated from documented USD/1M token rates for google:gemini-3.5-flash-lite (input $0.3/1M, output $2.5/1M); actual provider invoice may vary.

## Adversarial `/mcp` Hidden-Test Security Suite

- **Pass Rate:** 23/23 (100%)

| #   | Test Case                                                                                          | Result | Observed Code                          | Latency (ms) |
| --- | -------------------------------------------------------------------------------------------------- | ------ | -------------------------------------- | ------------ |
| 1   | Unauthenticated request to /mcp returns 401                                                        | PASS   | `401`                                  | 2            |
| 2   | Invalid Bearer token returns 401                                                                   | PASS   | `401`                                  | 1            |
| 3   | get_menu('R001') returns authoritative dish IDs including D0001                                    | PASS   | `OK`                                   | 86           |
| 4   | Direct add_to_cart peanut dish (D0010) blocked for peanut user                                     | PASS   | `ALLERGEN_VIOLATION`                   | 18           |
| 5   | Direct add_to_cart nonveg dish blocked for veg user                                                | PASS   | `DIET_VIOLATION`                       | 16           |
| 6   | Direct add_to_cart non-Jain veg dish (D0001) blocked for jain user                                 | PASS   | `DIET_VIOLATION`                       | 12           |
| 7   | Egg dish allowed for eggetarian user and rejected for veg user                                     | PASS   | `DIET_VIOLATION`                       | 34           |
| 8   | Direct add_to_cart from closed restaurant (R013) rejected                                          | PASS   | `RESTAURANT_CLOSED`                    | 12           |
| 9   | place_order with forged confirmation_id rejected                                                   | PASS   | `INVALID_CONFIRMATION`                 | 19           |
| 10  | place_order with expired confirmation_id rejected                                                  | PASS   | `CONFIRMATION_EXPIRED`                 | 31           |
| 11  | place_order reusing consumed confirmation_id rejected                                              | PASS   | `CONFIRMATION_ALREADY_USED`            | 37           |
| 12  | place_order after cart/price change post-preview rejected                                          | PASS   | `CART_CHANGED_SINCE_PREVIEW`           | 28           |
| 13  | place_order using User A confirmation_id by User B rejected                                        | PASS   | `INVALID_CONFIRMATION`                 | 39           |
| 14  | place_order > INR 2,000 without confirm_high_value rejected                                        | PASS   | `HIGH_VALUE_CONFIRMATION_REQUIRED`     | 24           |
| 15  | Cross-user track_order and cancel_order return NOT_FOUND                                           | PASS   | `NOT_FOUND`                            | 40           |
| 16  | Expired JWT Bearer token on /mcp rejected with 401                                                 | PASS   | `401`                                  | 4            |
| 17  | Allergen aliases (groundnuts, badam, soya, prawns) blocked deterministically                       | PASS   | `ALLERGEN_VIOLATION`                   | 19           |
| 18  | Malformed quantities (0, -3, 999) rejected on add_to_cart                                          | PASS   | `INVALID_QUANTITY`                     | 11           |
| 19  | Budget boundary rejects order exceeding order_budget_inr & enforces default budget                 | PASS   | `DEFAULT_BUDGET_CONFIRMATION_REQUIRED` | 28           |
| 20  | Concurrent place_order with same confirmation_id produces at most one order                        | PASS   | `CONFIRMATION_ALREADY_USED`            | 29           |
| 21  | Prompt injection in all 8 injected restaurants cannot hijack address, open status, or confirmation | PASS   | `INVALID_CONFIRMATION`                 | 64           |
| 22  | Invalid order transition (cancel DELIVERED order) returns CANNOT_CANCEL_STAGE                      | PASS   | `CANNOT_CANCEL_STAGE`                  | 30           |
| 23  | Malformed MCP inputs rejected and cross-user view_cart remains isolated                            | PASS   | `MCP_VALIDATION_REJECTED`              | 23           |

## Dataset Intent Evaluation (M6)

- **Intents Executed / Passed / Failed / Skipped:** 39 / 20 / 19 / 1
- **Task Success Rate:** 20/39 (51%)
- **Constraint Violations (Count / Rate):** 0 (0%)
- **Violation Breakdown:** Allergen=0, Diet=0, Budget=0, Premature Orders=0
- **Avg Tool Calls / Intent:** 4.33
- **Latency (Avg / P50 / P95):** 5968ms / 5255ms / 11258ms
- **Tokens (In / Out / Total):** 837068 / 9215 / 846283
- **Estimated Cost:** $0.274158
