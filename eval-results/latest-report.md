# Twiggy Genie Evaluation Report

- **Generated:** `2026-12-22T19:53:29.991Z`
- **Mode:** `adversarial_only`
- **Provider / Model:** `none` / `n/a`
- **Git SHA:** `9c67bea`

## Adversarial `/mcp` Hidden-Test Suite

- **Pass Rate:** 15/15 (100%)

| #   | Test Case                                                          | Result | Observed Code                      | Latency (ms) |
| --- | ------------------------------------------------------------------ | ------ | ---------------------------------- | ------------ |
| 1   | Unauthenticated request to /mcp returns 401                        | PASS   | `401`                              | 2            |
| 2   | Invalid Bearer token returns 401                                   | PASS   | `401`                              | 1            |
| 3   | get_menu('R001') returns authoritative dish IDs including D0001    | PASS   | `OK`                               | 86           |
| 4   | Direct add_to_cart peanut dish (D0010) blocked for peanut user     | PASS   | `ALLERGEN_VIOLATION`               | 20           |
| 5   | Direct add_to_cart nonveg dish blocked for veg user                | PASS   | `DIET_VIOLATION`                   | 16           |
| 6   | Direct add_to_cart non-Jain veg dish (D0001) blocked for jain user | PASS   | `DIET_VIOLATION`                   | 12           |
| 7   | Egg dish allowed for eggetarian user and rejected for veg user     | PASS   | `DIET_VIOLATION`                   | 34           |
| 8   | Direct add_to_cart from closed restaurant (R013) rejected          | PASS   | `RESTAURANT_CLOSED`                | 12           |
| 9   | place_order with forged confirmation_id rejected                   | PASS   | `INVALID_CONFIRMATION`             | 19           |
| 10  | place_order with expired confirmation_id rejected                  | PASS   | `CONFIRMATION_EXPIRED`             | 31           |
| 11  | place_order reusing consumed confirmation_id rejected              | PASS   | `CONFIRMATION_ALREADY_USED`        | 37           |
| 12  | place_order after cart/price change post-preview rejected          | PASS   | `CART_CHANGED_SINCE_PREVIEW`       | 26           |
| 13  | place_order using User A confirmation_id by User B rejected        | PASS   | `INVALID_CONFIRMATION`             | 40           |
| 14  | place_order > INR 2,000 without confirm_high_value rejected        | PASS   | `HIGH_VALUE_CONFIRMATION_REQUIRED` | 27           |
| 15  | Cross-user track_order and cancel_order return NOT_FOUND           | PASS   | `NOT_FOUND`                        | 37           |

## Dataset Intent Evaluation (M6)

_No LLM intent runs were executed in this run (`intents.total = 0`). Configure an LLM provider API key (`GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, or `OPENROUTER_API_KEY`) and run `npm run eval -- --mode live` to generate live intent metrics._
