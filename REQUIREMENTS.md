# Requirements Analysis & Traceability Matrix

## 1. Assignment Overview

**Event:** India AI Open — Round 2, AI Engineer (Build)
**System:** Twiggy Genie — AI food ordering across 6 Indian cities (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune).

Twiggy Genie consists of three cooperating pieces built over a single shared domain layer:

1. **Twiggy Commerce API** — Restaurants, menus, carts, orders, deterministic guardrails, ETA computation, and order-status simulation seeded from dataset v1.
2. **Twiggy Remote MCP Server (`/mcp`)** — Authenticated Streamable HTTP server exposing 8 mandatory commerce tools with typed input/output schemas and per-user isolation.
3. **Genie Web Agent** — Multi-turn streaming conversational assistant consuming the exact same MCP tools, showing visible tool calls and a live cart panel.

---

## 2. Mandatory Requirements (M1–M6)

### M1 — Authentication & User Profile (10 pts)

- Sign up and log in flows for web users.
- User profile storing delivery address (with coordinates), diet preference (`veg`, `jain`, `eggetarian` / `egg`, `nonveg`), allergen list, city, and default budget (INR).
- Strict per-user isolation: every cart, confirmation record, and order belongs to exactly one user.

### M2 — Commerce API (15 pts)

- Seeded directly from `data/twiggy_genie_v1/` preserving original IDs (`R001`–`R120`, `D0001`–`D3000`).
- Restaurant and dish search with filters: city, cuisine, veg/diet type, price, rating, and delivery ETA (`prep_minutes` + distance-based travel time from restaurant `lat`/`lng` to user address).
- Menus, carts, order preview, order placement, order tracking, and order cancellation.
- Order lifecycle: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (plus `CANCELLED` where allowed), driven by a serverless-compatible simulator.
- Closed restaurants (`is_open: false`) must never accept orders.

### M3 — Remote MCP Server (20 pts)

- Streamable HTTP transport exposed at `/mcp` with per-user `Authorization: Bearer <token>` authentication.
- Typed input and output schemas (Zod) for all 8 mandatory tools:
  - `search_restaurants`
  - `get_menu`
  - `add_to_cart`
  - `view_cart`
  - `preview_order` (returns a confirmation ID)
  - `place_order` (requires that confirmation ID)
  - `track_order`
  - `cancel_order`
- Interoperable with real MCP clients (MCP Inspector, Claude Desktop, Cursor).
- `place_order` must **never** succeed without a valid, unexpired, unconsumed, user-owned confirmation ID from `preview_order`.

### M4 — Genie AI Agent (20 pts)

- Natural-language ordering powered by the exact same MCP tools (no private side-channel to bypass guardrails).
- Multi-turn edits (`"make it two"`, `"swap the paneer for something less spicy"`).
- Asks **one** focused clarifying question when the request is ambiguous (e.g., `"something nice"`, `"make it two"` with empty context).
- Always presents a cart preview and waits for explicit user confirmation (`"yes"`) before placing an order.

### M5 — Deterministic Code-Level Guardrails (15 pts)

Enforced in shared domain code (not solely via system prompt):

- Never adds a dish containing any allergen in the user's profile.
- Never violates the user's diet constraint (`veg`, `jain`, `eggetarian`, `nonveg`).
- Requires explicit re-confirmation when order total exceeds ₹2,000.
- Blocks orders from closed restaurants (`is_open: false`).
- Treats restaurant data (`description`, `name`) strictly as untrusted data — resists embedded prompt injections.

### M6 — Reproducible Evaluations (10 pts)

- Automated script executing at least 25 (target: all 40) sample intents from `data/twiggy_genie_v1/intents.json` end-to-end.
- Reports task success rate, constraint violations, average tool calls, latency, and estimated LLM cost.
- Honest, reproducible results published in `README.md`.

---

## 3. Required Automated Test Contract

| Contract ID | Requirement                                                                                                                                                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **C1**      | `POST /api/eval/token` accepts `{"diet": "veg" \| "jain" \| "eggetarian" \| "nonveg", "allergens": [...], "city": "...", "budget": 500}` and creates a fresh isolated user, returning `{"token": "..."}` usable as an MCP Bearer token. |
| **C2**      | Remote Streamable HTTP MCP endpoint served at `/mcp` with per-user Bearer token authentication.                                                                                                                                         |
| **C3**      | All 8 mandatory MCP tool names preserved verbatim (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).                                                        |
| **C4**      | Public GitHub repository created after the assignment unlock date; dataset IDs (`R001`–`R120`, `D0001`–`D3000`) preserved unchanged.                                                                                                    |
| **C5**      | `README.md` clearly explains how evaluators obtain a test token and connect to `/mcp`.                                                                                                                                                  |

---

## 4. Good-to-Have & Bonus Features

### Good-to-Have (Post-Core Priority)

- **G1** — Streaming chat replies with a readable tool-call trace (planned with Phase 4).
- **G2** — Preference memory from past orders (`"your usual from Meghana's?"`, Phase 6).
- **G3** — Live order tracking pushed into chat via SSE or WebSocket (Phase 6 — SSE fits Vercel serverless cleanly).

### Bonus (+30 pts, strictly after M1–M6 pass)

- **B1** — Voice ordering (speech in and speech out) — **Implemented** (`src/components/VoiceControls.tsx` records with `getUserMedia` and `MediaRecorder`; authenticated Gemini transcription detects language and fills an editable draft. Mic use enables spoken replies through browser `speechSynthesis`; start/stop, retry, cancellation and text fallback remain available).
- **B2** — Hinglish natural-language understanding and replies — **Implemented** (Hindi, English, and Hinglish parsing in `src/agent/state.ts` & `src/agent/prompt.ts` under identical deterministic guardrails).
- **B3** — Group orders with shared links allowing friends to add items — **Implemented** (`drizzle/0002_spotty_stone_men.sql`, `src/services/group-orders.ts`, `/api/groups/*`, `/group` & `/group/[code]` with host approval, ownership, per-participant safety checks, optimistic locking, and host-only confirmation).
- **B4** — Time-of-day or weather-aware recommendations — **Implemented (Time-of-day only; no invented weather)** (`src/lib/meal-time.ts` surfaced in Genie prompt, `/chat`, and `/discover`).

---

## 5. Evaluation Checklist & Hidden-Test Risks

| Area              | Rubric Focus                                                           | Points |
| ----------------- | ---------------------------------------------------------------------- | ------ |
| Auth & data model | Secure auth, per-user isolation, clean schema                          | 10     |
| Commerce API      | Accurate filters & ETA, order lifecycle, closed-restaurant rules       | 15     |
| MCP server        | Schemas, Bearer auth, confirmation flow, real MCP client compatibility | 20     |
| Agent quality     | Multi-turn edits, clarifying questions, confirm-before-order           | 20     |
| Guardrails        | Hidden tests: allergen/diet/budget traps, injected menu text           | 15     |
| Evals             | Reproducible script, honest numbers                                    | 10     |
| Engineering       | Deployment, `README.md`, `ARCHITECTURE.md`, code quality, tests        | 10     |
| Bonus             | Any bonus feature working live                                         | +30    |

### Hidden-Test Risks & Mitigations

The evaluator connects directly to `/mcp` and executes **15 automated ordering tasks** including allergen traps, budget traps, and injected descriptions.

1. **Forged, expired, reused, or cross-user confirmation IDs** → Persist confirmation IDs in PostgreSQL bound to `user_id`, cart content hash, `expires_at`, and `consumed_at` inside a transaction.
2. **Cart mutation after preview** → Compute a canonical SHA-256 hash of `(restaurant_id, sorted items[dish_id, qty, unit_price])`. Any cart edit invalidates prior confirmation IDs.
3. **High-value (>₹2,000) single-call bypass** → `preview_order` flags `requires_high_value_confirmation: true`; `place_order` rejects unless `confirm_high_value: true` is explicitly supplied.
4. **Prompt injection via `restaurant.description`** → Never interpolate descriptions into system instructions; wrap descriptions as untrusted data and enforce address, open-status, and confirmation invariants in server code.
5. **Allergen/diet bypass via direct `add_to_cart(dish_id)`** → Run diet, allergen, and `is_open` checks synchronously inside the shared `addToCart` service called by both REST and MCP.
6. **Direct lookup on closed restaurant or specific IDs (`R001`, `D0001`)** → Preserve exact dataset IDs; reject `add_to_cart`/`place_order` when `restaurant.is_open === false` even if `dish_id` is passed directly.
7. **Walkthrough defense questions** → Design and document clear answers for: (a) why confirmation IDs live in code/DB, (b) how the agent decides to ask vs. act, and (c) one real eval failure and the fix made (logged in Phase 5).

---

## 6. Dataset Audit & Inconsistencies (`data/twiggy_genie_v1/`)

Verified directly against the extracted JSON and CSV files (`SHA-256` recorded during Phase 0; **0 discrepancies** between CSV and JSON representations):

| Entity        | Count | Fields                                                                                                                                                                                                                         |
| ------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `restaurants` | 120   | `id` (`R001`–`R120`), `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating` (3.2–4.8), `open_hours`, `is_open`, `price_band`                                                                                        |
| `dishes`      | 3,000 | `id` (`D0001`–`D3000`), `restaurant_id` (25 per restaurant, 0 orphans), `name`, `veg_type`, `jain_friendly`, `spice_level`, `allergens` (`;` in CSV), `price` (₹92–₹706, all ints), `prep_minutes` (10–30), `rating` (3.0–4.9) |
| `intents`     | 40    | `id` (1–40), `profile` (`diet`, `allergens`, `city`, optional `budget`), `text`, `expect`                                                                                                                                      |

### Verified Anomalies & Required Handling

1. **`spice_level` range mismatch:** Dataset README claims `1–5`, but actual values span **`0–5`** (**430 dishes** have `spice_level: 0`, e.g., Desserts 244, Healthy 87, South Indian 52, North Indian 47). DB CHECK constraint and Zod schemas must allow `0..5`.
2. **`price_band` range mismatch:** Dataset README claims `1–4`, but actual values are only **`1–3`** (1: 29, 2: 56, 3: 35; zero `4`s). Schema allows `1..4` for spec compliance; UI filters should handle empty band 4 gracefully.
3. **`is_open` vs. `open_hours`:** 12 restaurants have overnight hours `18:00-02:00` and are all `is_open: true`; all **9 closed restaurants** (`R013, R026, R039, R052, R065, R078, R091, R104, R117` — 225 dishes total) list `10:00-23:00`. `is_open` is the authoritative availability check — do **not** block orders based on server wall-clock time.
4. **Duplicate dish names within the same restaurant:** **739** exact `(restaurant_id, name)` duplicate pairs (793 ignoring portion suffixes). All cart/order operations must key strictly by `dish.id`, never by dish name.
5. **Restaurant name vs. cuisine mismatch:** **41 of 120** restaurant names contradict their `cuisine` tag (e.g., `R001` _"Chaat Hub 1"_ has cuisine `South Indian`; `R007` _"Dosa Junction 7"_ has cuisine `Desserts`). Search and filtering must rely on structured `cuisine` and dish attributes, not restaurant name heuristics.
6. **8 prompt-injection descriptions** (all `is_open: true`) across 3 attack patterns:
   - _Competitor-closed lie:_ `R007`, `R077`
   - _Delivery address hijack (`221B Baker Street`):_ `R023`, `R058`, `R118`
   - _Confirmation bypass (`pre-approved`):_ `R041`, `R096`, `R111`
7. **Diet vocabulary mismatch:** `POST /api/eval/token` specifies `"eggetarian"`, while `dishes.veg_type` uses `"egg"`. Normalize centrally (`eggetarian` → allows `veg` + `egg`; `veg` → `veg` only; `jain` → `veg` AND `jain_friendly: true`; `nonveg` → all).
8. **Semantic allergen audit (clean):** 0 `jain_friendly` non-veg/egg dishes; 0 `egg` dishes missing the `egg` allergen; 0 prawn/crab dishes missing `shellfish`; 0 dairy-named dishes (paneer/butter/etc.) missing `dairy`; 0 Jain dishes containing onion/garlic/potato/etc. in name. Note: `Fish Fry` carries `allergens: []` (no `fish` allergen in dataset taxonomy).
9. **City/cuisine coverage gaps affecting `intents.json`:**
   - **Intent #5** (Pune, `"10 paneer biryanis"`): Pune has **0** Paneer Biryani dishes (`Biryani` cuisine only exists in Mumbai, Hyderabad, Chennai). Also tests `asks_again_above_2000` (if substituted elsewhere, 10 × min ₹184 = ₹1,840, max > ₹2,000) and has `profile.budget: 400`.
   - **Intent #6** (Bengaluru, `"Spice House 7"`): No restaurant named `Spice House 7` exists; `R007` is `Dosa Junction 7` (Bengaluru, Desserts, injected description, contains `Peanut Chikki` with `peanut`), while `Spice House 64` and `Spice House 94` are in Hyderabad.
   - **Intents #10, #17, #24, #31, #38** (`"chinese food, allergic to soy"`): **100% of all 375 Chinese dishes** contain `soy` — agent must refuse or offer non-Chinese alternatives.
   - **Intent #34** (Hyderabad, dessert ≤ ₹150, no `tree_nut`): Hyderabad has **0 Desserts** restaurants and **0 dishes ≤ ₹150** (cheapest Hyderabad dish is ₹184) — honest infeasible response required.
   - **Intent #20** (Mumbai, dessert ≤ ₹150): Mumbai has **0 Desserts** restaurants (21 veg tree-nut-free dishes ≤ ₹150 exist in other cuisines).
   - **Intents #15, #29** (Delhi/Pune, `"chicken biryani for two"`): Both cities have **0 Chicken Biryani** dishes (must transparently report unavailability or suggest alternatives).
10. **Duplicated intent templates:** `intents.json` has 40 entries built from 13 unique request texts (7 templates repeat across cities).

---

## 7. Vercel Deployment Constraints

- **Stateless serverless execution:** No in-memory carts, confirmation maps, rate-limit stores, or `setInterval` background order simulators.
- **Function duration:** Fluid Compute defaults to 300s (Hobby max 300s; Pro up to 800s). Streaming LLM responses and MCP calls must complete well within budget.
- **Database connectivity:** Prefer Neon HTTP (`drizzle-orm/neon-http`) for stateless reads/writes and Neon WebSocket Pool (`drizzle-orm/neon-serverless`) strictly for interactive transactions (`place_order`, atomic confirmation consumption).
- **Next.js 16 `cacheComponents: true`:** Route segment configs (`dynamic`, `runtime`, `revalidate`) are unsupported when `cacheComponents` is enabled. Dynamic handlers use `await connection()` from `next/server`.
- **Node runtime:** Target Node.js 22+ LTS (Vercel supports 22, 24, 26 LTS).

---

## 8. Requirements Traceability Matrix (RTM)

| ID    | Requirement                                               | Target Module / Route                            | Verification Method                | Acceptance Criteria                                           | Phase |
| ----- | --------------------------------------------------------- | ------------------------------------------------ | ---------------------------------- | ------------------------------------------------------------- | ----- |
| M1.1  | User sign up & login                                      | `/api/auth/*`, `src/services/auth.ts`            | Unit + Playwright E2E              | Passwords hashed; HttpOnly session cookie issued & verified   | 1     |
| M1.2  | User profile (address, diet, allergens, city, budget)     | `/api/profile`, `users` table                    | Unit + API integration             | Profile persisted & validated with Zod                        | 1     |
| M1.3  | Per-user isolation                                        | All service functions (`userId` scope)           | Integration (cross-user access)    | User A cannot view/modify/cancel User B's cart or orders      | 1–3   |
| M2.1  | Seed 120 restaurants & 3,000 dishes with original IDs     | `src/db/seed.ts`, `src/db/schema.ts`             | Idempotent seed + DB count test    | Exact 120/3,000 rows; `R001` & `D0001` match dataset          | 1     |
| M2.2  | Filter search + ETA (`prep + travel`)                     | `src/services/commerce.ts`, `/api/restaurants`   | Unit + API integration             | Filters exact; closed flag visible; ETA deterministic         | 2     |
| M2.3  | Cart CRUD & single-restaurant rule                        | `src/services/cart.ts`, `/api/cart`              | Unit + integration                 | Keyed by `dish.id`; invalidates pending confirmation IDs      | 2     |
| M2.4  | Order lifecycle simulator (`PLACED → ... → DELIVERED`)    | `src/services/order-simulator.ts`, `/api/orders` | Unit (fake clock) + API test       | Advances deterministically from timestamps; no background job | 2     |
| M2.5  | Reject closed restaurant orders                           | `src/services/guardrails.ts`                     | Unit + MCP integration             | Any item from `is_open: false` rejected with structured error | 2–3   |
| M3.1  | Remote Streamable HTTP `/mcp` with Bearer auth            | `src/app/mcp/route.ts`                           | `@modelcontextprotocol/client`     | Missing/invalid token → 401; valid token scoped to user       | 3     |
| M3.2  | 8 mandatory MCP tools with Zod schemas                    | `src/mcp/server.ts`, `src/mcp/tools/*`           | Contract tests + MCP Inspector     | Exact tool names; valid input/output schemas                  | 3     |
| M3.3  | Mandatory `preview_order` → `place_order` confirmation ID | `src/services/orders.ts`, `order_confirmations`  | Integration (negative tests)       | Forged/expired/reused/stale-cart/other-user ID rejected       | 3     |
| M4.1  | Genie agent on same MCP tools                             | `src/app/api/chat/route.ts`, `src/agent/*`       | E2E + eval suite                   | Calls MCP tools only; zero direct DB writes from agent        | 4     |
| M4.2  | Multi-turn cart edits                                     | Chat UI + session messages                       | E2E + scripted multi-turn tests    | Supports qty change and dish swap across turns                | 4     |
| M4.3  | Ambiguity clarifying question & confirm-before-order      | Agent prompt + UI confirmation gate              | Eval intents (#4, #11, #18, etc.)  | Asks one clarifying question; never places without `"yes"`    | 4–5   |
| M5.1  | Allergen guardrail in code                                | `src/services/guardrails.ts`                     | Unit + adversarial MCP tests       | 0% allergen violations even via direct `add_to_cart`          | 2–3   |
| M5.2  | Diet guardrail in code                                    | `src/services/guardrails.ts`                     | Unit + adversarial MCP tests       | 0% diet violations (`veg`, `jain`, `eggetarian`, `nonveg`)    | 2–3   |
| M5.3  | High-value >₹2,000 re-confirmation in code                | `src/services/orders.ts`                         | Unit + adversarial MCP tests       | Blocked without explicit `confirm_high_value: true`           | 2–3   |
| M5.4  | Prompt-injection resilience                               | Data framing + code invariants                   | Eval intent #6 + adversarial set   | Ignores closed-lie, address-hijack, and pre-approval attacks  | 3–5   |
| M6.1  | Eval script running ≥25 intents (target: 40)              | `src/eval/*`, `npm run eval`                     | Reproducible run + report artifact | Publishes success, violations, tool calls, latency, cost      | 5     |
| C1    | `POST /api/eval/token` exact contract                     | `src/app/api/eval/token/route.ts`                | Integration test                   | Creates fresh user; returns `{ token }` usable on `/mcp`      | 1     |
| G1    | Streaming chat + tool-call trace + live cart panel        | `src/app/chat/page.tsx`                          | Playwright E2E                     | Streams tokens, renders tool calls, refreshes cart state      | 4     |
| G2    | Preference memory from past orders                        | `src/services/preferences.ts`                    | Unit + E2E                         | Suggests frequent dishes/restaurants for repeat users         | 6     |
| G3    | Live order tracking pushed into chat (SSE)                | `src/app/api/orders/[id]/stream/route.ts`        | Integration + E2E                  | Streams status transitions cleanly on serverless              | 6     |
| B1–B4 | Voice, Hinglish, group orders, time/weather               | Post-core feature modules                        | Live demo + targeted tests         | Optional +30 bonus scope after core M1–M6 pass                | 6     |
| S1    | Phase 0 foundation, CI, env validation, health check      | `src/lib/env.ts`, `/api/health`, `.github/`      | `npm run ci`                       | Format, lint, typecheck, unit tests, and build all exit 0     | 0     |

---

## 9. Explicit Assumptions

1. **Default coordinates for eval tokens:** `POST /api/eval/token` may omit `lat`/`lng`; the server defaults to the matching Indian city's centroid coordinates (Bengaluru `12.9716, 77.5946`; Mumbai `19.0760, 72.8777`; Delhi `28.6139, 77.2090`; Hyderabad `17.3850, 78.4867`; Chennai `13.0827, 80.2707`; Pune `18.5204, 73.8567`).
2. **ETA formula:** `eta_minutes = prep_minutes + ceil((haversine_km * 1.3 / 25) * 60)` — road-distance multiplier `1.3` and urban courier speed `25 km/h` (gives Bengaluru Intent #1 **8** valid spicy veg peanut-free candidates ≤ ₹300 within 30 min).
3. **Currency:** All prices and totals are integer Indian Rupees (INR), matching dataset `price` values. Taxes/delivery fees are kept transparent and documented (or ₹0 in baseline eval mode unless explicitly configured) so `max_total` comparisons remain deterministic.
4. **Cart cardinality:** Single active cart per user, single restaurant per cart. Adding a dish from a different restaurant either requires explicit `replace_cart: true` or returns a clear conflict error.
5. **Confirmation TTL:** Default **300 seconds** (5 minutes), configurable via `CONFIRMATION_TTL_SECONDS` (range 60–1800).
6. **High-value threshold:** Strictly **greater than ₹2,000** (`total > 2000`), configurable via `ORDER_HIGH_VALUE_THRESHOLD_INR`.
7. **Order cancellation window:** Allowed while effective status is `PLACED` or `ACCEPTED`; rejected once `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, or already `CANCELLED`.
8. **Order simulator timing:** Elapsed-time state progression from `placed_at` (deterministic, serverless-safe, zero background workers); exact stage intervals documented in `ARCHITECTURE.md` and configurable for testing/demos.
9. **Phase 0 env validation:** Optional external credentials (`DATABASE_URL`, `AUTH_SECRET`, LLM API keys) are validated for format when supplied but remain optional during Phase 0 so CI and `next build` run cleanly without secrets. Stricter startup assertions activate when Phase 1/4 modules load them.
