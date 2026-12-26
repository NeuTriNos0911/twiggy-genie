# Twiggy Genie

Authenticated remote **Model Context Protocol (MCP)** server, serverless **Twiggy Commerce API**, deterministic safety guardrails, and **Genie AI** ordering assistant — built for the **India AI Open Round 2 (AI Engineer)** assignment.

> **Submission status (26 December 2026):** Historical live evaluation recorded **37 passed / 2 failed / 1 provider skip**, followed by a **3/3** targeted rerun: all **40 distinct intents have a passing result across those runs**, with **0 observed safety violations**. These are source-specific historical results, not a fresh single-run 40/40 certification. Migration `0003_checkout_constraints` is applied and verified in Neon.
>
> Voice recovery is deployed from **`9092e0d`** as **neutrinos**. GitHub CI, **38/38 hosted UI checks** (mocked backend) and **2/2 live app/MCP audits** passed, covering **12 tools / 11 adversarial scenarios**. English and Hinglish recordings each recovered from an injected 503 through the real production endpoint using identical audio bytes; the English reply was dispatched for speech after Send. See [the current release report](./eval-results/voice-recovery-release-2026-12-26/README.md). Physical-device audio and the owner confirmations in [SUBMISSION.md](./SUBMISSION.md) remain unverified.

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
| [MCP_CONTRACT.md](./MCP_CONTRACT.md)               | Exact specs for `POST /api/eval/token`, `/mcp`, and all 12 MCP tools                 |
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
npm run db:migrate           # Applies drizzle/0000..0003 (18 tables)
npm run db:seed              # Idempotently ingests 120 restaurants & 3,000 dishes
npm run dev                  # Starts http://localhost:3000
```

Verify readiness and run the full CI gate locally:

```bash
curl -s http://localhost:3000/api/health
npm run ci   # format:check -> lint -> typecheck -> test -> build
```

> **Database verification (26 December 2026):** All 4 migrations are applied to the intended Neon database. Both checkout columns and the positive-budget constraint were verified; the catalogue still contains exactly 120 restaurants and 3,000 dishes. Fresh installations must run all migrations before starting the app.

---

## Environment Variables

See [.env.example](./.env.example) for placeholders. Never commit `.env.local` or secrets.

| Variable                                                                               | Purpose                                                                 |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_APP_NAME`                                          | Canonical public URL and display name.                                  |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED`                                                | Pooled Neon runtime URL and direct migration URL.                       |
| `AUTH_SECRET`, `JWT_TTL_SECONDS`                                                       | JWT secret (at least 32 characters) and token lifetime.                 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                                             | Optional Google OAuth credentials.                                      |
| `LLM_PROVIDER`, `LLM_MODEL`                                                            | Provider (`google`, `groq`, `openai`, `openrouter`) and model ID.       |
| `GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY` | Set the key for the selected provider.                                  |
| `CONFIRMATION_TTL_SECONDS`                                                             | Preview token lifetime (default 300, range 60–1800 seconds).            |
| `ORDER_HIGH_VALUE_THRESHOLD_INR`                                                       | Secondary confirmation threshold (default ₹2,000).                      |
| `EVAL_ENABLED`                                                                         | Enables evaluator provisioning; must be true for assignment evaluation. |
| `EVAL_RATE_LIMIT_PER_WINDOW`, `EVAL_RATE_LIMIT_WINDOW_SECONDS`                         | PostgreSQL rate-limit window for evaluator tokens.                      |
| `RUN_LIVE_NEON_TESTS`                                                                  | Defaults to false; explicit shell opt-in permits live test writes.      |

Production credential values and rotation status are not certified by local tests. Configure secrets through the deployment provider and follow `SUBMISSION.md` before release.

---

## Demo Account & Test Login Instructions

No hardcoded demo password is committed to the repository. Reviewers and users have three clean options:

1. **Create a personal account (recommended):** Open https://twiggy-genie-nine-chi.vercel.app/signup, set your name, email, password, city, diet, allergens, address, and default budget, then explore `/discover`, `/chat`, `/group`, and `/orders`.
2. **Continue with Google (SSO):** Click **Continue with Google** on `/login` or `/signup` (OAuth 2.0 + PKCE `S256`). The app requests only `openid email profile`. Google's [current OAuth rules](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview) allow those basic identity scopes without a test-user allowlist in External Testing mode. A full owner login is verified; a separate non-owner evaluator login still needs verification.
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

## MCP Tool Descriptions (`8` Mandatory + `4` Supplementary)

| Tool                 | Type          | Purpose                                                                                                      |
| -------------------- | ------------- | ------------------------------------------------------------------------------------------------------------ |
| `search_restaurants` | Mandatory     | Filter open/closed restaurants & dishes by city, cuisine, diet, allergens, price, spice (0–5), ETA           |
| `get_menu`           | Mandatory     | Fetch authoritative dish IDs (`D0001`–`D3000`), prices, allergen flags & safety status (no raw desc)         |
| `add_to_cart`        | Mandatory     | Add/increment a dish (`1..50`) with deterministic `is_open`, diet, allergen & single-restaurant checks       |
| `view_cart`          | Mandatory     | Read active cart, authoritative paise/INR totals, ETA, budget & high-value flags                             |
| `preview_order`      | Mandatory     | Validate cart & issue time-limited CSPRNG `confirmation_id` bound via SHA-256 `bindingHash`                  |
| `place_order`        | Mandatory     | Atomic DB transaction consuming `confirmation_id`; requires `confirm_high_value: true` above ₹2,000          |
| `track_order`        | Mandatory     | Return timestamp-simulated lifecycle stage, timeline & status history (user-scoped)                          |
| `cancel_order`       | Mandatory     | Cancel eligible orders (`PLACED`/`ACCEPTED` only); rejects later stages with `CANNOT_CANCEL_STAGE`           |
| `update_cart_item`   | Supplementary | Update existing cart dish quantity (`1..50`) with full safety revalidation                                   |
| `remove_from_cart`   | Supplementary | Remove an item from the cart and invalidate stale pending confirmations                                      |
| `replace_cart_item`  | Supplementary | Atomically swap one dish for another inside a transaction without leaving partial state                      |
| `list_orders`        | Supplementary | List authenticated order history and reconcile an already consumed preview without creating duplicate orders |

---

## Evaluation Commands & Actual Results

### Commands

```bash
# Offline deterministic adversarial /mcp security suite (23 cases; PGlite, no LLM key needed)
npm run eval -- adversarial

# Full 40-intent live dataset evaluation (auto-loads .env.local; 10s RPM pacing for Gemini free tier)
node node_modules/tsx/dist/cli.mjs src/eval/runner.ts --mode=live --limit 40 --delay-ms=20000 --out eval-results/live-next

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

### Current verification evidence

- **Full live M6 run:** [40-intent report](./eval-results/live-submission-final/latest-report.md), Google `gemini-3.5-flash-lite`: **37 passed, 2 failed, 1 provider skip**, **0 constraint violations**, **6.44 tool calls/intent**, mean latency **9,991 ms** (P50 **8,386 ms**, P95 **26,433 ms**), **1,445,983 recorded tokens**, estimated recorded cost **$0.457168**.
- **Targeted follow-up after fixes:** [intents 1, 15 and 37](./eval-results/live-recheck-2026-12-26/latest-report.md): **3/3 passed**, **0 skips**, **0 violations**, **7 tool calls/intent**, mean latency **16,020 ms**, **105,507 recorded tokens**, estimated recorded cost **$0.033711**. This establishes passing coverage of all 40 distinct intents across the full run and follow-up; it does not turn the original run into 40/40.
- **Observed failures and fixes:** The [initial strict-grader run](./eval-results/live-submission/latest-report.md) had 20 passes, 19 failures and 1 provider skip. The agent was stopping at search results. An explicit search → select → add → preview policy improved the next full run. Its remaining failures were a catalogue-search loop and unnecessary cuisine clarification; a per-turn lookup bound and clearer diet-only meal policy addressed those in the targeted follow-up. [The first two policy checks](./eval-results/live-policy-check/latest-report.md) are preserved too.
- **Cost disclosure:** Main run plus targeted follow-up estimated recorded usage is **$0.490879**; all four diagnostic/evaluation runs total **$0.792958**. These use the configured rate assumptions, are not provider invoices, and may omit unavailable failed-provider usage. Provider quota failures are disclosed as skips.
- **Backend and local checks:** The deterministic MCP suite passed **23/23**. Live Neon tests passed **2/2** after migration. Current full CI/browser counts and production-audit evidence are in [SUBMISSION.md](./SUBMISSION.md). Ordinary tests remain isolated unless live execution is explicitly enabled.
- **Grading:** Safety alone is not success. The corrected grader requires meaningful completion; when the harness sends confirmation, success requires an order. Application and invalid-prompt errors fail; identified transient provider failures are separately skipped. Synchronization calls and retries are included in tool metrics. Reports retain redacted assistant responses, and `-dirty` identifies uncommitted source changes.
- **Historical evidence:** The [23 December report](https://github.com/NeuTriNos0911/twiggy-genie/blob/709be80e0acd452c9146009805ee22b132b81b99/eval-results/latest-report.md) and [old targeted retest](./eval-results/recheck-2026-12-23/latest-report.md) used the previous permissive grader. They are historical and are not current submission evidence.

---

## Mandatory & Bonus Feature Status

| ID    | Feature                                                               | Current evidence                                                                                                                                                                   |
| ----- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1    | Auth, profile and user isolation                                      | Implemented; local integration tests. Google OAuth access for reviewers needs confirmation.                                                                                        |
| M2    | Commerce API, 120 restaurants and 3,000 dishes                        | Implemented; seeded PGlite integration tests and original dataset IDs.                                                                                                             |
| M3    | Authenticated Streamable HTTP `/mcp`, 8 required + 4 additional tools | Official SDK client and loopback HTTP integration tests; repeat authenticated deployed checks after release.                                                                       |
| M4    | Streaming agent, edits and explicit confirmation                      | Regression tests cover informational questions, conditional consent and stale conversations. Live full run and targeted follow-up cover all 40 intents; see the exact split above. |
| M5    | Deterministic safety and budget rules                                 | Persistent checkout exclusions/caps shared by REST and MCP; migration 0003 applied and verified.                                                                                   |
| M6    | Reproducible evaluation                                               | Corrected completion grading; full and targeted live reports published with failures/skips disclosed.                                                                              |
| G1–G3 | Streaming traces, preference memory and tracking                      | Implemented; merchant memory stays outside system instructions; chat SSE retries network failures.                                                                                 |
| Bonus | Voice, Hindi/Hinglish, group ordering and meal timing                 | Implemented; local browser/integration coverage. Voice depends on browser support.                                                                                                 |

---

## Known Limitations & Operational Longevity

- **Gemini free-tier RPM limit:** Google AI Studio free tier enforces provider-specific RPM limits on `gemini-3.5-flash-lite`; heavy multi-step evaluation bursts need `--delay-ms 20000` (with 62s retry backoff built into `src/eval/runner.ts`).
- **Google credentials and evaluator access:** Replacement Google API/OAuth values are deployed and functionally verified. Old-credential revocation needs confirmation; local `.env.local` still uses both original values and needs synchronization before their retirement. The replacement Gemini key appeared in a chat screenshot and the owner chose to use it for the assignment. Complete owner Google login passed; a separate non-owner evaluator login remains unverified. See `SUBMISSION.md` for cutover evidence and remaining owner actions.
- **Historical hosting configuration (confirm before release; quotas and availability are not guaranteed):**
  - **Vercel Fluid Compute:** `sin1` (Singapore, co-located with Neon `aws-ap-southeast-1`), `300s` timeout, Standard Deployment Protection (`all_except_custom_domains`) keeps production open to evaluators.
  - **Neon `free_v3`:** `aws-ap-southeast-1`, Postgres 18, `0.25–2 CU` autoscaling with scale-to-zero and `1 GiB` branch cap; monthly compute/transfer counters reset on the 1st of each month (well ahead of 31 January 2027).
  - **Cold-start latency:** Functions and Neon are co-located in Singapore (`sin1` ↔ `aws-ap-southeast-1`, warm DB reads ~164ms); cold starts after Neon scale-to-zero add ~0.5–1.5s on the first idle request.
- **Simulated commerce & dataset caveats:** No live payment gateway or real-time traffic; dataset allergen tags cannot verify kitchen cross-contamination; `spice_level` spans `0–5` (430 dishes have `0`).

---

## Web Application Routes

| Route               | Purpose                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `/`                 | Twiggy Genie warm cream/orange showcase (`AppNav`), CTAs, and overview                                                 |
| `/login`, `/signup` | Session cookie + JWT Bearer auth and **Continue with Google** OAuth 2.0 SSO                                            |
| `/profile`          | Name, city, delivery address, dietary policy, allergens, and default budget settings                                   |
| `/discover`         | Restaurant & dish search with cuisine/budget/spice/open filters, meal-time chips, cart & single-restaurant swap        |
| `/chat`             | Shared conversation workspace: history, automatic-language voice input, meal-time tips, `"Your Usual"`, on-demand cart |
| `/group`            | Create expiring group ordering invite links or join hosted/invited group orders                                        |
| `/group/[code]`     | Collaborative group cart: host approval, per-participant diet/allergen enforcement, ownership, host-only checkout      |
| `/orders`           | Order history with lifecycle badges, cancellation for `PLACED`/`ACCEPTED`, and links to live tracking                  |
| `/orders/[id]`      | Live order tracker subscribing to `GET /api/orders/[id]/stream` (SSE) with reconnect & 4s polling fallback             |

The sun/moon button switches light and dark mode and remembers the choice. Mic input detects language through Gemini, fills the editable draft and enables spoken replies automatically. Pause or tap the mic to finish recording; Stop audio and the speaker control remain available. The authenticated `POST /api/voice/transcribe` endpoint accepts recordings up to 1 MB, with a client recording cap of 30 seconds and a per-user limit of six requests per minute. Transcription uses the existing Gemini key and quota; the app does not save recordings. Browser voice playback depends on installed voices. Generated-audio verification and the observed intermittent voice failure are in [the production release report](./eval-results/voice-theme-release-2026-12-26/README.md).

Voice input retries a temporary failure once and keeps the clip for **Retry recording** if recovery fails. Cancel stops pending capture/transcription, and the current draft is preserved. The browser allows upload and cold-start time outside the server's model deadline. Quota and permanent errors do not trigger automatic retries; permanent failures discard the clip. [Local verification](./eval-results/voice-reliability-local/README.md) covers the failure paths; [production recovery checks](./eval-results/voice-recovery-release-2026-12-26/README.md) cover English and Hinglish against the deployed endpoint. Earlier failure reports remain unchanged.

---

## AI Assistance Disclosure

Full phase-by-phase disclosure of AI coding assistance (including bugs caught during verification and human review standards) is recorded honestly in [AI_USAGE.md](./AI_USAGE.md).
