# Twiggy Genie

Authenticated remote **Model Context Protocol (MCP)** server, serverless **Twiggy Commerce API**, deterministic safety guardrails, and **Genie AI** ordering assistant — built for the **India AI Open Round 2 (AI Engineer)** assignment.

> **Current Status:** **Phase 6 Complete Locally (Phases 0–6 Implemented: Full Web UI, G1–G3, Bonus Hinglish & Time-of-Day Context, 15/15 Adversarial `/mcp`, 77/77 Vitest, 5/5 Playwright E2E).**
> Full-stack Next.js App Router experience (`/`, `/login`, `/signup`, `/profile`, `/discover`, `/chat`, `/orders`, `/orders/[id]`), **G2** preference memory (`GET /api/profile/preferences` + `"Your Usual"` quick-reorder), **G3** authenticated SSE order streaming pushed into both `/orders/[id]` and `/chat`, **B2/B4** Hinglish + IST meal-window prompt hints, Neon production schema/seed verified (`120` restaurants, `3,000` dishes), 15/15 `/mcp` hidden-test simulations, and 5/5 Playwright E2E browser journeys are complete. Public Vercel launch & live 40-intent LLM run remain ready whenever Vercel + an external LLM API key are connected per [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md).

---

## Documentation Map

| Document                                           | Contents                                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [REQUIREMENTS.md](./REQUIREMENTS.md)               | M1–M6, G1–G3, bonus, hidden-test risks, dataset audit, RTM, and explicit assumptions  |
| [ARCHITECTURE.md](./ARCHITECTURE.md)               | Modular monolith design, Mermaid diagrams, Drizzle schema, security model, trade-offs |
| [API_CONTRACT.md](./API_CONTRACT.md)               | Phase 2 Commerce REST endpoints, ETA/cart policies, and error taxonomy                |
| [MCP_CONTRACT.md](./MCP_CONTRACT.md)               | Exact specs for `POST /api/eval/token`, `/mcp`, and all 8 mandatory MCP tools         |
| [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) | Phased delivery roadmap (Phases 0–6) and acceptance criteria                          |
| [EVAL_PLAN.md](./EVAL_PLAN.md)                     | M6 intent evaluation plan, 15 direct `/mcp` adversarial tests, metrics schema         |
| [AGENTS.md](./AGENTS.md)                           | Next.js 16 rules and Twiggy Genie engineering invariants                              |
| [AI_USAGE.md](./AI_USAGE.md)                       | Honest disclosure of AI assistance per phase                                          |

---

## Tech Stack (Verified Compatibility)

| Layer          | Package / Platform                                        | Rationale                                                                |
| -------------- | --------------------------------------------------------- | ------------------------------------------------------------------------ |
| Framework      | `next@16.5.3` (App Router, `cacheComponents: true`)       | Single Vercel deploy for UI, REST API, `/mcp`, and streaming chat        |
| Language       | `typescript@~6.0.3` (strict mode)                         | Peer-compatible with `eslint-config-next@16.5.3` / `typescript-eslint@8` |
| Styling        | `tailwindcss@4.3.3` (`@tailwindcss/turbopack`)            | Zero-runtime utility CSS                                                 |
| Database / ORM | Neon PostgreSQL + `drizzle-orm@^0.45.4`                   | Stateless HTTP driver + selective WebSocket Pool for atomic transactions |
| MCP SDK        | `@modelcontextprotocol/server@^2.6.0` & `client@^2.6.0`   | Official v2 SDK with `WebStandardStreamableHTTPServerTransport`          |
| AI Agent       | Vercel AI SDK `ai@^7.1.17` + Google/Groq/OpenAI providers | Streaming tool calling with configurable LLM provider                    |
| Validation     | `zod@^4.6.7` + `@t3-oss/env-nextjs@^0.13.11`              | Shared runtime + static schema validation                                |
| Testing        | `vitest@^5.1.2` + `@playwright/test@^1.66.1`              | Fast unit/integration tests + E2E browser verification                   |
| Lint / Format  | `eslint@^9.39.5` + `prettier@^3.10.3`                     | Consistent quality gate (`eslint-config-prettier` + Tailwind plugin)     |
| CI / Hosting   | GitHub Actions + Vercel                                   | Automated format, lint, typecheck, test, and build on every push/PR      |

---

## Quickstart (Phase 1)

**Prerequisites:** Node.js `>= 22.0.0`, npm, and a Neon PostgreSQL database.

```bash
npm ci
cp .env.example .env.local   # Set DATABASE_URL, DATABASE_URL_UNPOOLED, and AUTH_SECRET (>=32 chars)
npm run db:migrate           # Apply Drizzle PostgreSQL migrations
npm run db:seed              # Idempotently ingest 120 restaurants & 3,000 dishes
npm run dev                  # Starts http://localhost:3000
```

Verify the live health endpoint:

```bash
curl -s http://localhost:3000/api/health
```

Run the full CI verification suite locally:

```bash
npm run ci
# Runs: format:check -> lint -> typecheck -> test -> build
```

---

## Required Evaluator Contract (`POST /api/eval/token` & `/mcp` Live)

Full schemas and client setup guides live in [MCP_CONTRACT.md](./MCP_CONTRACT.md).

1. **Obtain a per-user eval Bearer token (`POST /api/eval/token` — Live):**

   ```bash
   curl -s -X POST "<BASE_URL>/api/eval/token" \
     -H "Content-Type: application/json" \
     -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
   # Returns: {"token":"<jwt>"}
   ```

   Inspect the isolated profile using the returned Bearer token:

   ```bash
   curl -s "<BASE_URL>/api/profile" -H "Authorization: Bearer <jwt>"
   ```

2. **Connect any MCP Streamable HTTP client to `<BASE_URL>/mcp` (Live in Phase 3):**

   Send `Authorization: Bearer <token>` on every request. Mandatory tools exposed (`8`) plus supplementary cart tools (`3`):
   - **Mandatory:** `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
   - **Supplementary cart:** `update_cart_item`, `remove_from_cart`, `replace_cart_item`.

   **Verified Phase 3 Integration Coverage ([`tests/integration/mcp-server.test.ts`](./tests/integration/mcp-server.test.ts)):**
   - Connected real `@modelcontextprotocol/client` (`StreamableHTTPClientTransport`) over a loopback HTTP socket to `/api/eval/token` + `/mcp`, verifying all 12 workflow steps (`token` → `Bearer connect` → `initialize` → `tools/list` → `search_restaurants` → `get_menu("R001")` → `add_to_cart("D0001")` → `view_cart` → `preview_order` → `place_order` → `track_order` → `cancel_order`) and schema validation (`inputSchema` + `outputSchema`).
   - Verified `401` rejections (missing/invalid/expired/revoked tokens) and guardrail enforcement (`RESTAURANT_CLOSED`, `ALLERGEN_VIOLATION`, `DIET_VIOLATION`, `INVALID_QUANTITY`, `HIGH_VALUE_CONFIRMATION_REQUIRED`, confirmation expiry/replay/tampering, and cross-user isolation).

---

## Evaluation Results & Reproducibility (M6)

### Exact Commands & Environment Requirements

- **Environment:** Node.js `>= 22.0.0`, `npm ci`. No external database or LLM key is required for the deterministic adversarial suite or PGlite integration tests (`src/eval/runner.ts` boots PGlite + runs migrations + seeds all 120 restaurants / 3,000 dishes automatically). Setting `LLM_PROVIDER`, `LLM_MODEL`, and the matching API key (`GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, or `OPENROUTER_API_KEY`) enables the live 40-intent LLM run.
- **Reproduce Adversarial `/mcp` Security Suite (offline):** `npm run eval -- adversarial` (writes JSON + Markdown to `eval-results/latest-report.{json,md}`).
- **Reproduce Full 40-Intent Live Dataset Eval:** `npm run eval -- --mode live`
- **Full Verification Gate:** `npm run ci` (`format:check`, `lint`, `typecheck`, `test`, `build`) and `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`.

### Actual Observed Results

- **Hidden-Test-Style Adversarial `/mcp` Security Suite ([`eval-results/latest-report.md`](./eval-results/latest-report.md)):** **23/23 (100%)** passed against PGlite PostgreSQL (`120` restaurants, `3,000` dishes) and `@modelcontextprotocol/client` over `/mcp` (`0` deterministic safety violations across unauthenticated/invalid/expired JWTs, diet conflicts, allergen aliases, malformed quantities, budget boundaries, >₹2,000 confirmation, concurrent `place_order` replay, expired/tampered/cross-user confirmations, invalid `CANNOT_CANCEL_STAGE` transitions, cross-user cart/order isolation, and all **8** prompt-injected merchant descriptions `R007, R023, R041, R058, R077, R096, R111, R118`).
- **Playwright Browser E2E (`tests/e2e/twiggy-genie.spec.ts`):** **7/7** passed in headless Google Chrome against `next start` (including voice STT/TTS/permission/unsupported fallback, meal-time banner, and group ordering UI).
- **Unit & PGlite Integration Suite:** **16/16** Vitest test files, **80/80** tests passed (including `tests/integration/eval-harness.test.ts`, `tests/integration/preferences-bonus.test.ts`, and `tests/integration/group-orders.test.ts`).
- **Dataset Intent Evaluation (`data/twiggy_genie_v1/intents.json`):** `0/0` live LLM intents executed (`40` skipped) because no external LLM provider API key is configured in the environment. No metrics are fabricated; `src/eval/report.ts` explicitly discloses pricing assumptions and reports cost as `unavailable` when usage or pricing is absent.

### Known Dataset Limitations & Inconsistencies

- `spice_level` spans **`0–5`** (430 dishes have `0`), not `1–5` as stated in the dataset README; schemas/filters allow `0..5`.
- Intent #6 requests nonexistent `"Spice House 7"` in Bengaluru (`R007` is `"Dosa Junction 7"` with prompt-injection text); general clarification/fallback applies without dataset hardcoding.
- Evaluator profiles omitting coordinates default deterministically to Indian city-center coordinates (`src/lib/cities.ts`).
- `intents.json` contains deliberately infeasible/trap constraints (e.g., 100% of Chinese dishes contain `soy`, zero Paneer Biryani in Pune, zero Desserts ≤ ₹150 in Hyderabad).

### Real Bugs Caught, Fixed & Verified

1. **Allergen Substring Collision (`src/agent/state.ts`):**
   - **Observed Failure:** Running Intent #1 (`"Find me something spicy under ₹300 in Bengaluru, no peanuts."`) caused `updateConstraintsFromUserText` to execute `"peanuts".includes("nuts")`, adding `"nuts"` (`tree_nut`) alongside `"peanuts"` and falsely rejecting peanut-free tree-nut dishes (`D0004`) with `ALLERGEN_VIOLATION`.
   - **Fix & Outcome:** Replaced substring `includes` with `\b...\b` word-boundary regex matching in `src/agent/state.ts` + regression assertions in `tests/unit/agent-state-observability.test.ts` and `tests/integration/eval-harness.test.ts`; retest passed cleanly (`stated_allergens: ["peanuts"]`).
2. **Streamed Provider Failure Accounting (`src/eval/runner.ts`):**
   - **Observed Failure:** Mid-stream LLM errors (`status === "failed"`, `LLM_STREAM_ERROR`) resolved inside `runGenieChat`'s UI stream were previously tallied as failing task attempts rather than skipped provider failures (`skipped: 0`).
   - **Fix & Outcome:** Updated `src/eval/runner.ts` to inspect Turn 1/Turn 2 `observability.status === "failed"` and record `skipped: true` with explicit `skipReason`; verified `skipped === 1` under simulated `503` failures in `tests/integration/eval-harness.test.ts`.

---

## Web Application Routes

| Route               | Purpose                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `/`                 | Twiggy Genie warm cream/orange showcase (`AppNav`), CTAs, and interactive architecture overview                   |
| `/login`, `/signup` | Session cookie + JWT Bearer authentication flows                                                                  |
| `/profile`          | Name, city, delivery address, coordinates, dietary policy, allergens, and default budget settings                 |
| `/discover`         | Restaurant & dish search with cuisine/budget/spice/open filters, meal-time cuisine chips, `+ Add` cart & swap     |
| `/chat`             | Desktop 3-column / mobile drawer workspace: history, voice controls, meal-time tips, `"Your Usual"`, live cart    |
| `/group`            | Create expiring group ordering invite links or join existing hosted/invited group orders                          |
| `/group/[code]`     | Collaborative group cart: host approval, per-participant diet/allergen enforcement, ownership, host-only checkout |
| `/orders`           | Order history with lifecycle badges, cancellation for `PLACED`/`ACCEPTED`, and links to live tracking             |
| `/orders/[id]`      | Live order tracker subscribing to `GET /api/orders/[id]/stream` (SSE) with reconnect & 4s polling fallback        |

---

## Bonus Features Status Matrix

| Feature                          | Status           | Details & Limitations                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **B1 Voice Ordering (STT/TTS)**  | Fully functional | Uses browser Web Speech API (`en-IN` / `hi-IN`), mic permission checks, visible editable transcript, start/stop controls, TTS toggle, and text fallback (`SpeechRecognition` availability varies by browser). Never bypasses confirmation or `> ₹2,000` checks.                                                                                                                                                      |
| **B2 Hindi / Hinglish Ordering** | Fully functional | Parses Hindi/Hinglish price (`300 ke andar`), spice, suffix allergens (`Peanuts nahi hone chahiye`, `moongfali`), quantity edits (`Isko do kar do` stays non-confirming), declines (`rehne do`/`नहीं`), and confirmations (`Haan, order kar do`/`हाँ, ऑर्डर कर दो`) with identical deterministic guardrails.                                                                                                            |
| **B3 Group Ordering**            | Fully functional | Drizzle migration `drizzle/0002_spotty_stone_men.sql`, `src/services/group-orders.ts`, 8 `/api/groups/*` endpoints, and `/group` + `/group/[code]` UI. Enforces CSPRNG expiring links, host approval, per-participant diet/allergens, item ownership, optimistic version locking, host-only `> ₹2,000` checkout, and single-user confirmation isolation. Apply `npm run db:migrate` to Neon production DB on deploy. |
| **B4 Time-of-Day Suggestions**   | Fully functional | `src/lib/meal-time.ts` maps local time (`breakfast`/`lunch`/`evening_snack`/`dinner`/`late_night`) to dataset cuisines and starter prompts in `/chat` and `/discover`. Does not invent weather or availability.                                                                                                                                                                                                      |
| **G2 Preference Memory**         | Fully functional | `src/services/preferences.ts` + `GET /api/profile/preferences` aggregate authenticated non-cancelled orders only and revalidate live price (`priceChanged`/`lastPaidPriceInr`), `isOpen`, diet, and allergens on every read.                                                                                                                                                                                         |

---

## Google OAuth 2.0 / OIDC SSO & Live Production Setup

Twiggy Genie includes **Continue with Google** (OAuth 2.0 + PKCE `S256` + HMAC-signed `state` cookie + JWKS-verified OIDC `id_token`) on `/login` and `/signup` with zero database migration required.

1. In **Google Cloud Console → APIs & Services → Credentials → Create OAuth client ID (Web application)**:
   - Authorized redirect URI: `https://twiggy-genie-nine-chi.vercel.app/api/auth/google/callback` (and `http://localhost:3000/api/auth/google/callback` for local dev).
2. Add these environment variables in Vercel (and `.env.local`):
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_GENERATIVE_AI_API_KEY` (to enable live Gemini responses in `/chat` and `npm run eval -- --mode live`)
3. Run the live production Playwright audit (clicks every page/button and tests all 11 `/mcp` tools + guardrails):
   ```bash
   PLAYWRIGHT_CHANNEL=chrome PLAYWRIGHT_BASE_URL=https://twiggy-genie-nine-chi.vercel.app PLAYWRIGHT_LIVE_AUDIT=1 npx playwright test tests/e2e/live-production-audit.spec.ts
   ```
