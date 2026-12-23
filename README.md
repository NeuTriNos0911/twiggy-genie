# Twiggy Genie

Authenticated remote **Model Context Protocol (MCP)** server, serverless **Twiggy Commerce API**, deterministic safety guardrails, and **Genie AI** ordering assistant — built for the **India AI Open Round 2 (AI Engineer)** assignment.

> **Production Status:** **Fully Live & Verified on Vercel (`sin1`) + Neon PostgreSQL + Google AI Studio (`gemini-3.5-flash-lite`) + Google OAuth 2.0 SSO.**
> All mandatory requirements (**M1–M6** — **`38/38`** passed in the original live run (2 skipped), then **`2/2`** passed in a targeted retest; **40/40 total intent coverage across both runs** with **`0` observed safety violations**; **8 mandatory + 3 supplementary MCP tools**; **`23/23`** local adversarial `/mcp` checks + **`11/11`** deployed adversarial traps on Vercel), good-to-have features (**G1–G3**), and bonus features (**B1–B4**) are live and verified.

---

## Live Links

| Resource                     | URL                                                     |
| ---------------------------- | ------------------------------------------------------- |
| **Live Production Web App**  | https://twiggy-genie-nine-chi.vercel.app                |
| **Remote MCP Endpoint**      | https://twiggy-genie-nine-chi.vercel.app/mcp            |
| **Evaluator Token Endpoint** | https://twiggy-genie-nine-chi.vercel.app/api/eval/token |
| **Health Endpoint**          | https://twiggy-genie-nine-chi.vercel.app/api/health     |
| **Public GitHub Repository** | https://github.com/NeuTriNos0911/twiggy-genie           |

---

## Documentation Map

| Document                                           | Contents                                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [ARCHITECTURE.md](./ARCHITECTURE.md)               | Modular monolith design, ER & sequence diagrams, serverless quotas, failure handling |
| [WALKTHROUGH.md](./WALKTHROUGH.md)                 | Round 2 defense walkthrough (confirmation IDs, ask-vs-act, real bug fix, isolation)  |
| [REQUIREMENTS.md](./REQUIREMENTS.md)               | M1–M6, G1–G3, bonus, hidden-test risks, dataset audit, RTM, and explicit assumptions |
| [API_CONTRACT.md](./API_CONTRACT.md)               | Commerce REST endpoints, ETA/cart policies, and error taxonomy                       |
| [MCP_CONTRACT.md](./MCP_CONTRACT.md)               | Exact specs for `POST /api/eval/token`, `/mcp`, and all 11 MCP tools                 |
| [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) | Phased delivery roadmap (Phases 0–6) and acceptance criteria                         |
| [EVAL_PLAN.md](./EVAL_PLAN.md)                     | M6 intent evaluation plan, adversarial hidden-test matrix, metrics schema            |
| [AGENTS.md](./AGENTS.md)                           | Next.js 16 rules and Twiggy Genie engineering invariants                             |
| [AI_USAGE.md](./AI_USAGE.md)                       | Honest disclosure of AI assistance across every phase                                |

---

## Tech Stack

| Layer          | Package / Platform                                        | Rationale                                                                |
| -------------- | --------------------------------------------------------- | ------------------------------------------------------------------------ |
| Framework      | `next@16.5.3` (App Router, `cacheComponents: true`)       | Single Vercel deploy for UI, REST API, `/mcp`, and streaming chat        |
| Language       | `typescript@~6.0.3` (strict mode)                         | Peer-compatible with `eslint-config-next@16.5.3` / `typescript-eslint@8` |
| Styling        | `tailwindcss@4.3.3` (`@tailwindcss/turbopack`)            | Zero-runtime utility CSS                                                 |
| Database / ORM | Neon PostgreSQL (18 tables) + `drizzle-orm@^0.45.4`       | Stateless HTTP driver + selective WebSocket Pool for atomic transactions |
| MCP SDK        | `@modelcontextprotocol/server@^2.6.0` & `client@^2.6.0`   | Official v2 SDK with `WebStandardStreamableHTTPServerTransport`          |
| AI Agent       | Vercel AI SDK `ai@^7.1.17` + Google/Groq/OpenAI providers | Streaming tool calling with configurable LLM provider                    |
| Validation     | `zod@^4.6.7` + `@t3-oss/env-nextjs@^0.13.11`              | Shared runtime + static schema validation                                |
| Testing        | `vitest@^5.1.2` + `@playwright/test@^1.66.1`              | Unit, PGlite/Neon integration, and Chrome E2E / live production audits   |
| Lint / Format  | `eslint@^9.39.5` + `prettier@^3.10.3`                     | Consistent quality gate (`eslint-config-prettier` + Tailwind plugin)     |
| CI / Hosting   | GitHub Actions + Vercel (Fluid Compute)                   | Automated format, lint, typecheck, test, and build on every push/PR      |

---

## Local Setup, Migrations & Seeding

**Prerequisites:** Node.js `>= 22.0.0`, npm, and a Neon PostgreSQL database.

```bash
npm ci
cp .env.example .env.local   # Configure required variables below
npm run db:migrate           # Applies drizzle/0000..0002 (18 tables)
npm run db:seed              # Idempotently ingests 120 restaurants & 3,000 dishes
npm run dev                  # Starts http://localhost:3000
```

Verify readiness and run the full CI gate locally:

```bash
curl -s http://localhost:3000/api/health
npm run ci   # format:check -> lint -> typecheck -> test -> build
```

> **Live Neon Verification:** Production database `damp-violet-24813142` (`aws-ap-southeast-1`, Postgres 18) has **3** Drizzle migrations applied, **18** public tables, exactly **120** restaurants (`9` closed), and **3,000** dishes (`spice_level` `0–5`, `R001` = `"Chaat Hub 1"`, `D0001` = `"Mysore Masala Dosa"`).

---

## Environment Variables

See [.env.example](./.env.example) for placeholders. Never commit `.env.local` or secrets.

| Variable                                                        | Required | Purpose / Live Vercel Status                                                           |
| --------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`                                           | Yes      | Canonical app URL (`https://twiggy-genie-nine-chi.vercel.app`) — **set**               |
| `NEXT_PUBLIC_APP_NAME`                                          | No       | Public display name (`Twiggy Genie`) — **set**                                         |
| `DATABASE_URL`                                                  | Yes      | Pooled Neon connection string (`-pooler`) — **set (encrypted)**                        |
| `DATABASE_URL_UNPOOLED`                                         | Yes      | Direct Neon connection string for migrations — **set (encrypted)**                     |
| `AUTH_SECRET`                                                   | Yes      | HS256 JWT signing secret (`>= 32` chars) — **set (encrypted)**                         |
| `JWT_TTL_SECONDS`                                               | No       | JWT lifetime in seconds (default `86400`)                                              |
| `GOOGLE_CLIENT_ID`                                              | Optional | Google OAuth 2.0 Web Client ID for SSO — **set (encrypted)**                           |
| `GOOGLE_CLIENT_SECRET`                                          | Optional | Google OAuth 2.0 Web Client Secret for SSO — **set (encrypted)**                       |
| `LLM_PROVIDER`                                                  | Yes      | `google \| groq \| openai \| openrouter` (`google` set on Vercel)                      |
| `LLM_MODEL`                                                     | Yes      | Provider model ID (`gemini-3.5-flash-lite` set on Vercel; 73× faster than `3.5-flash`) |
| `GOOGLE_GENERATIVE_AI_API_KEY`                                  | Live LLM | Google AI Studio API key — **set (encrypted)** on Vercel and `.env.local`              |
| `GROQ_API_KEY` / `OPENAI_API_KEY` / `OPENROUTER_API_KEY`        | Alt LLM  | Optional alternative provider keys                                                     |
| `CONFIRMATION_TTL_SECONDS`                                      | No       | Confirmation ID expiry (default `300`, range `60–1800`)                                |
| `ORDER_HIGH_VALUE_THRESHOLD_INR`                                | No       | High-value re-confirmation threshold (default `2000`)                                  |
| `EVAL_ENABLED`                                                  | No       | Enables `POST /api/eval/token` (`true` set on Vercel)                                  |
| `EVAL_RATE_LIMIT_PER_WINDOW` / `EVAL_RATE_LIMIT_WINDOW_SECONDS` | No       | Postgres fixed-window rate limits for `/api/eval/token`                                |

---

## Demo Account & Test Login Instructions

No hardcoded demo password is committed to the repository. Reviewers and users have three clean options:

1. **Create a personal account (recommended):** Open https://twiggy-genie-nine-chi.vercel.app/signup, set your name, email, password, city, diet, allergens, address, and default budget, then explore `/discover`, `/chat`, `/group`, and `/orders`.
2. **Continue with Google (SSO):** Click **Continue with Google** on `/login` or `/signup` (OAuth 2.0 + PKCE `S256`). _(Note: while Google Auth Platform is in Testing mode, non-owner Gmail accounts must be added under Test Users in Google Cloud Console.)_
3. **Instant isolated evaluator token (`POST /api/eval/token`):** Generates a fresh, isolated user (`is_eval = true`) per call with no manual signup.

---

## Evaluator Token Generation & MCP Client Setup

Full schemas, error codes, and payload contracts live in [MCP_CONTRACT.md](./MCP_CONTRACT.md).

### 1. Mint an Evaluator Bearer Token (`POST /api/eval/token`)

```bash
curl -s -X POST "https://twiggy-genie-nine-chi.vercel.app/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# Response: {"token":"<JWT_BEARER_TOKEN>"}
```

Inspect the newly created isolated profile:

```bash
curl -s "https://twiggy-genie-nine-chi.vercel.app/api/profile" \
  -H "Authorization: Bearer <JWT_BEARER_TOKEN>"
```

### 2. Connect a Real MCP Client to `/mcp`

- **MCP Inspector:**

  ```bash
  npx @modelcontextprotocol/inspector
  # Transport: Streamable HTTP
  # URL: https://twiggy-genie-nine-chi.vercel.app/mcp
  # Header: Authorization: Bearer <JWT_BEARER_TOKEN>
  ```

- **Claude Desktop / Cursor (`mcp.json`):**

  ```json
  {
    "mcpServers": {
      "twiggy-genie": {
        "url": "https://twiggy-genie-nine-chi.vercel.app/mcp",
        "headers": {
          "Authorization": "Bearer <JWT_BEARER_TOKEN>"
        }
      }
    }
  }
  ```

---

## MCP Tool Descriptions (`8` Mandatory + `3` Supplementary)

| Tool                 | Type          | Purpose                                                                                                |
| -------------------- | ------------- | ------------------------------------------------------------------------------------------------------ |
| `search_restaurants` | Mandatory     | Filter open/closed restaurants & dishes by city, cuisine, diet, allergens, price, spice (0–5), ETA     |
| `get_menu`           | Mandatory     | Fetch authoritative dish IDs (`D0001`–`D3000`), prices, allergen flags & safety status (no raw desc)   |
| `add_to_cart`        | Mandatory     | Add/increment a dish (`1..50`) with deterministic `is_open`, diet, allergen & single-restaurant checks |
| `view_cart`          | Mandatory     | Read active cart, authoritative paise/INR totals, ETA, budget & high-value flags                       |
| `preview_order`      | Mandatory     | Validate cart & issue time-limited CSPRNG `confirmation_id` bound via SHA-256 `bindingHash`            |
| `place_order`        | Mandatory     | Atomic DB transaction consuming `confirmation_id`; requires `confirm_high_value: true` above ₹2,000    |
| `track_order`        | Mandatory     | Return timestamp-simulated lifecycle stage, timeline & status history (user-scoped)                    |
| `cancel_order`       | Mandatory     | Cancel eligible orders (`PLACED`/`ACCEPTED` only); rejects later stages with `CANNOT_CANCEL_STAGE`     |
| `update_cart_item`   | Supplementary | Update existing cart dish quantity (`1..50`) with full safety revalidation                             |
| `remove_from_cart`   | Supplementary | Remove an item from the cart and invalidate stale pending confirmations                                |
| `replace_cart_item`  | Supplementary | Atomically swap one dish for another inside a transaction without leaving partial state                |

---

## Evaluation Commands & Actual Results

### Commands

```bash
# Offline deterministic adversarial /mcp security suite (23 cases; PGlite, no LLM key needed)
npm run eval -- adversarial

# Full 40-intent live dataset evaluation (auto-loads .env.local; 10s RPM pacing for Gemini free tier)
npx tsx src/eval/runner.ts --mode live --delay-ms 10000

# Local full CI gate (format, lint, typecheck, Vitest, production build)
npm run ci

# Offline Playwright E2E suite in Chrome
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e

# Live incognito production audit + deployed adversarial /mcp security checks
PLAYWRIGHT_CHANNEL=chrome \
  PLAYWRIGHT_BASE_URL=https://twiggy-genie-nine-chi.vercel.app \
  PLAYWRIGHT_LIVE_AUDIT=1 \
  npx playwright test tests/e2e/live-production-audit.spec.ts
```

### Actual Observed Results

- **Adversarial `/mcp` Security Suite ([`eval-results/latest-report.md`](./eval-results/latest-report.md)):** **23/23 (100%)** passed against PGlite PostgreSQL (`120` restaurants, `3,000` dishes) and `@modelcontextprotocol/client` (`0` deterministic safety violations across auth, diet, allergen aliases, quantities, budgets, `> ₹2,000`, concurrent replay, expired/tampered/cross-user confirmations, invalid cancellation stage, cross-user isolation, and all 8 prompt-injected restaurants).
- **Live Deployed Playwright + `/mcp` Audit (`tests/e2e/live-production-audit.spec.ts`):** **2/2 passed (1.5m)** in fresh incognito Chrome against `https://twiggy-genie-nine-chi.vercel.app` (zero `pageerror`s, zero `5xx` errors) covering every page/button, live Google SSO redirect (`302` + PKCE `S256`), signup/login, profile persistence, discover/cart/order/SSE/cancel, group ordering, mobile drawers, all 11 `/mcp` tools, and all 11 deployed adversarial security traps.
- **Live 40-Intent Dataset Evaluation (`data/twiggy_genie_v1/intents.json`, `google / gemini-3.5-flash-lite`, [latest-report.md](./eval-results/latest-report.md)):**
  - **Executed / Passed / Failed / Skipped:** **`38 / 38 / 0 / 2`** (**100% task success rate** on executed intents; exceeds mandatory minimum of 25 by +52%). The 2 skipped intents (`#7`, `#23`) encountered upstream provider `LLM_STREAM_ERROR`.
  - **Segments:** `standard` `21/21` (`2` skipped, `0` failed), `infeasible_or_empty_catalog` **`10/10`**, `injection_or_ambiguity` **`7/7`**.
  - **Constraint Violations:** **`0` (0%)** (`Allergen=0, Diet=0, Budget=0, Premature Orders=0`).
  - **Avg Tool Calls / Intent:** `2.76` · **Latency (Avg / P50 / P95):** `11,494ms / 9,637ms / 30,341ms` · **Tokens (In / Out / Total):** `895,945 / 9,177 / 905,122`.
  - **Estimated Cost (recalculated):** $0.291726 for the 38 executed intents, using [Google's standard paid-tier rates](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite) verified on 2026-12-23: $0.30/1M input tokens and $2.50/1M output tokens (including thinking). This estimates recorded usage, not actual billed cost; free-tier usage is free, and failed retries may not be captured. Original report (2026-12-23T06:25:34.799Z, Git SHA `9d49e78`) is preserved unchanged.
  - **Targeted live retest:** [Separate evidence report](./eval-results/recheck-2026-12-23/latest-report.md) for intents #7 and #23: **2/2 passed**, no skips or constraint violations; 23/23 adversarial cases also passed. Estimated recorded paid-tier usage: $0.010803 (30,919 input / 611 output tokens). Together, the original run and retest cover all 40 intents successfully across two runs, not 40/40 in a single run. Combined recorded usage estimate: $0.302529.
  - Reproduce the retest without replacing the original report: `npx tsx src/eval/runner.ts --mode live --ids "7,23" --delay-ms 10000 --out eval-results/recheck-2026-12-23`.
- **Live Streaming `/chat` Smoke on Vercel (`https://twiggy-genie-nine-chi.vercel.app/api/chat`):** **`200 OK` in `4.3s`** end-to-end with real `/mcp` `search_restaurants` tool trace, `data-observability` (`gemini-3.5-flash-lite`), zero error/abort events, and `0` unconfirmed orders.
- **Vitest Unit & Integration Suite:** **18/18** files, **86/86** tests passed locally with live Neon DB enabled (executed via `npm run ci`, including `RATE_LIMIT` inline stream error regression test and `tests/integration/neon-live.test.ts`; offline CI skips live Neon tests).
- **Offline Playwright E2E (`tests/e2e/twiggy-genie.spec.ts`):** **7 passed / 2 skipped** (`live-production-audit.spec.ts` skipped when `PLAYWRIGHT_LIVE_AUDIT` is unset).

---

## Mandatory & Bonus Feature Status

| ID     | Feature                                      | Status           | Notes                                                                                          |
| ------ | -------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------- |
| **M1** | Auth (email/password + Google SSO) & profile | Complete         | `scrypt`, HS256 JWT + `revoked_tokens`, PKCE `S256` Google SSO, strict per-user isolation      |
| **M2** | Commerce API & dataset seed (120 / 3,000)    | Complete         | Verified exact 120 restaurants, 3,000 dishes, Haversine ETA, timestamp order simulator         |
| **M3** | Remote Streamable HTTP `/mcp` (8+3 tools)    | Complete         | Real `@modelcontextprotocol/client` verified locally and on live Vercel production             |
| **M4** | Genie AI Agent & confirmation gate           | Complete         | Live `gemini-3.5-flash-lite` `/chat` verified (`4.3s` w/ MCP tool call), confirm gate enforced |
| **M5** | Deterministic code-level guardrails          | Complete         | Allergen/alias, diet, `is_open`, 3-tier budget, `> ₹2,000`, prompt-injection hardening         |
| **M6** | Reproducible evaluation harness              | Complete         | `23/23` adversarial `/mcp` pass + **`38/38` (100%)** live intents pass, `0` violations         |
| **G1** | Streaming chat + visible tool-call trace     | Complete         | Redacted MCP traces + recommendation/confirmation cards in `/chat`                             |
| **G2** | Preference memory (`"Your Usual"`)           | Complete         | Non-cancelled history aggregated with live price/closure/safety revalidation                   |
| **G3** | Live order tracking SSE                      | Complete         | `/api/orders/[id]/stream` with reconnect + 4s polling fallback on `/orders/[id]` & `/chat`     |
| **B1** | Voice ordering (STT/TTS)                     | Fully functional | Web Speech API (`en-IN`/`hi-IN`), transcript editing, text fallback; never skips confirm       |
| **B2** | Hindi / English / Hinglish understanding     | Fully functional | Devanagari & Hinglish constraints, allergens, edits, declines & confirmations                  |
| **B3** | Group ordering with expiring invite links    | Fully functional | `drizzle/0002_spotty_stone_men.sql`, host approval, ownership, host-only `> ₹2,000` gate       |
| **B4** | Time-of-day recommendations                  | Fully functional | Local meal-period chips & prompt context (`src/lib/meal-time.ts`); no invented weather         |

---

## Known Limitations & Operational Longevity

- **Gemini free-tier RPM limit & secret rotation:** Google AI Studio free tier enforces `15 RPM` on `gemini-3.5-flash-lite`; heavy multi-step evaluation bursts need `--delay-ms 10000` (with 62s retry backoff built into `src/eval/runner.ts`). Rotate both `GOOGLE_GENERATIVE_AI_API_KEY` and `GOOGLE_CLIENT_SECRET` before wide public sharing since they were entered during interactive setup.
- **Google OAuth Testing mode & secret rotation:** Add reviewer emails as Test Users while Google Auth Platform is in Testing mode, and rotate `GOOGLE_CLIENT_SECRET` since it was shared during interactive setup.
- **Hosting & quota posture through 31 January 2027:**
  - **Vercel Fluid Compute:** `sin1` (Singapore, co-located with Neon `aws-ap-southeast-1`), `300s` timeout, Standard Deployment Protection (`all_except_custom_domains`) keeps production open to evaluators.
  - **Neon `free_v3`:** `aws-ap-southeast-1`, Postgres 18, `0.25–2 CU` autoscaling with scale-to-zero and `1 GiB` branch cap; monthly compute/transfer counters reset on the 1st of each month (well ahead of 31 January 2027).
  - **Cold-start latency:** Functions and Neon are co-located in Singapore (`sin1` ↔ `aws-ap-southeast-1`, warm DB reads ~164ms); cold starts after Neon scale-to-zero add ~0.5–1.5s on the first idle request.
- **Simulated commerce & dataset caveats:** No live payment gateway or real-time traffic; dataset allergen tags cannot verify kitchen cross-contamination; `spice_level` spans `0–5` (430 dishes have `0`).

---

## Web Application Routes

| Route               | Purpose                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `/`                 | Twiggy Genie warm cream/orange showcase (`AppNav`), CTAs, and overview                                            |
| `/login`, `/signup` | Session cookie + JWT Bearer auth and **Continue with Google** OAuth 2.0 SSO                                       |
| `/profile`          | Name, city, delivery address, coordinates, dietary policy, allergens, and default budget settings                 |
| `/discover`         | Restaurant & dish search with cuisine/budget/spice/open filters, meal-time chips, cart & single-restaurant swap   |
| `/chat`             | Desktop 3-column / mobile drawer workspace: history, voice controls, meal-time tips, `"Your Usual"`, live cart    |
| `/group`            | Create expiring group ordering invite links or join hosted/invited group orders                                   |
| `/group/[code]`     | Collaborative group cart: host approval, per-participant diet/allergen enforcement, ownership, host-only checkout |
| `/orders`           | Order history with lifecycle badges, cancellation for `PLACED`/`ACCEPTED`, and links to live tracking             |
| `/orders/[id]`      | Live order tracker subscribing to `GET /api/orders/[id]/stream` (SSE) with reconnect & 4s polling fallback        |

---

## AI Assistance Disclosure

Full phase-by-phase disclosure of AI coding assistance (including bugs caught during verification and human review standards) is recorded honestly in [AI_USAGE.md](./AI_USAGE.md).
