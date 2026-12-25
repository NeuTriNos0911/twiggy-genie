# Implementation Plan

> Submission update, 25 December 2026: see [SUBMISSION.md](./SUBMISSION.md) for current verification and release gates. Earlier deployment and evaluation numbers below describe historical runs using the previous grader; they do not certify this working tree or its live agent task success.

Phased roadmap for **Twiggy Genie** from Phase 0 foundation through production deployment and walkthrough readiness.

---

## Phase 0 — Project Foundation & Architecture _(Complete)_

- **Objectives:** Requirements analysis, full dataset audit, dependency compatibility verification, project scaffolding, strict TypeScript/ESLint/Prettier, Zod env validation, health check endpoint, CI workflow, full documentation set, Git & public GitHub repo.
- **Key Deliverables:** `package.json`, `src/lib/env.ts`, `src/app/api/health/route.ts`, `src/app/page.tsx`, `.github/workflows/ci.yml`, `tests/unit/{env,health,dataset}.test.ts`, all 9 documentation files.
- **Acceptance Criteria:** `npm run ci` (format, lint, typecheck, unit tests, production build) exits 0; no secrets committed; public GitHub repo created and pushed.
- **Status:** Complete.

---

## Phase 1 — Database, Dataset Seed, Auth & Eval Token _(Current — Complete)_

- **Dependencies:** Provisioned Neon PostgreSQL (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`), `AUTH_SECRET` (≥32 chars).
- **Modules:**
  - `src/db/schema.ts` & `drizzle/0000_glorious_sugar_man.sql` — Normalized 15-table PostgreSQL schema with integer paise minor units, FKs, unique indexes, GIN allergen index, and CHECK constraints.
  - `src/db/index.ts` & `src/db/migrate.ts` — Neon HTTP default client, Neon WebSocket Pool transactional client, and direct-connection migration runner.
  - `src/db/seed.ts` — Validated, idempotent dataset ingestion loading `data/twiggy_genie_v1/{restaurants,dishes}.json` preserving `R001`–`R120`, `D0001`–`D3000`, and `spice_level` `0..5`.
  - `src/lib/{money,cities,crypto,jwt,http-auth}.ts` — Integer minor-unit conversions, city-center coordinates, `scrypt` password hashing, canonical HS256 JWT signing/verification, and bounded request parsing.
  - `src/services/auth.ts` — Registration, login, token revocation (`revoked_tokens`), isolated profile read/update, ownership guards, and evaluator provisioning with PostgreSQL rate limiting.
  - `src/app/api/auth/{signup,login,logout}/route.ts`, `src/app/api/profile/route.ts`, `src/app/api/eval/token/route.ts`.
- **Acceptance Criteria:**
  - Migrations applied cleanly on Neon; double-seed verified exact 120 restaurants & 3,000 dishes idempotently.
  - `POST /api/eval/token` returns exact `{"token": "..."}` creating a fresh isolated `is_eval=true` user per call.
  - Cross-user resource spoofing denied (`403`); expired, tampered, `alg:none`, and logged-out tokens rejected (`401`); no secrets committed.
- **Status:** Complete.

---

## Phase 2 — Commerce Domain Service, Guardrails & REST API _(Current — Complete)_

- **Dependencies:** Phase 1 complete.
- **Modules:**
  - `src/services/errors.ts`, `src/lib/fuzzy.ts`, `src/lib/query-params.ts` — Structured `CommerceError` taxonomy, numeric-safe fuzzy text scoring (never substituting distinct numbered outlets), and strict query/body parsing.
  - `src/services/geo.ts` — Haversine distance, 25 km/h (1.3x detour) simulated travel minutes, and Parallel Kitchen `max(prep_minutes)` aggregation rule.
  - `src/services/guardrails.ts` — Deterministic checks (`veg`/`jain`/`eggetarian`/`nonveg`, allergen overlap, `is_open`, >₹2,000 threshold, canonical `cart_hash`, control-char sanitization).
  - `src/services/commerce.ts`, `src/services/cart.ts`, `src/services/orders.ts`, `src/services/order-simulator.ts`.
  - REST routes: `/api/restaurants`, `/api/restaurants/[id]/menu`, `/api/cart`, `/api/cart/items/[dishId]`, `/api/cart/replace`, `/api/orders/preview`, `/api/orders`, `/api/orders/[id]`, `/api/orders/[id]/cancel` (documented in [API_CONTRACT.md](./API_CONTRACT.md)).
- **Acceptance Criteria:**
  - All core commerce operations work end-to-end without an LLM using authoritative DB prices (paise) and authenticated identity.
  - Transactional cart mutations (`FOR UPDATE`) + atomic `preview_order` → `place_order` confirmation verification (forged/expired/reused/stale-cart/cross-user/`>₹2,000` rejected).
  - Timestamp-driven serverless lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) + stage-enforced cancellation (`PLACED`/`ACCEPTED` only).
- **Status:** Complete.

---

## Phase 3 — Authenticated Remote MCP Server (`/mcp`)

- **Dependencies:** Phase 2 complete.
- **Modules:**
  - `src/mcp/server.ts` — `@modelcontextprotocol/server` v2 server (`createTwiggyMcpServer`) registering all 8 mandatory tools + 3 supplementary cart tools (`update_cart_item`, `remove_from_cart`, `replace_cart_item`) calling `src/services/*`.
  - `src/mcp/handler.ts` & `src/app/mcp/route.ts` — Stateless Streamable HTTP handler (`POST`, `GET`, `DELETE`) authenticated per request via `requireAuthenticatedRequest` + `Authorization: Bearer <token>`.
  - `src/mcp/schemas.ts`, `src/mcp/serializers.ts`, `src/mcp/errors.ts` — Strict snake_case Zod input and output schemas (`outputSchema`), sanitized output serialization (`description` omitted), and typed `structuredContent` error mapping (including `INVALID_QUANTITY`).
- **Acceptance Criteria:**
  - Exact 8 mandatory tool names preserved (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) alongside supplementary multi-turn cart tools.
  - Typed input & output schemas + MCP tool annotations registered on every tool.
  - Unauthenticated `/mcp` requests return `401`.
  - Tested end-to-end with `@modelcontextprotocol/client` (`Client` + `StreamableHTTPClientTransport`) over real loopback HTTP and Next.js Route Handlers.
  - Hidden-test dry run: `get_menu("R001")`, `add_to_cart("D0001")`, allergen traps, diet traps, invalid quantity (`INVALID_QUANTITY`), closed-restaurant `R013` trap, `R007/R023/R041` injection traps, >₹2,000 trap, and confirmation tampering/expiry/replay traps.
- **Verification:** `tests/integration/mcp-server.test.ts` + `npm run ci`.
- **Status:** Complete (Vercel live deployment smoke check scheduled in Phase 6).

---

## Phase 4 — Genie AI Agent & Web Experience (M4 + G1)

- **Dependencies:** Phase 3 complete + configured LLM API key (`LLM_PROVIDER`).
- **Modules:**
  - `src/agent/provider.ts` — Configurable Vercel AI SDK v7 provider factory (`google`, `groq`, `openai`, `openrouter`) + `AgentConfigError` + estimated provider cost.
  - `src/agent/mcp-client.ts` — Authenticated `@modelcontextprotocol/client` (`StreamableHTTPClientTransport`) scoped to user Bearer token calling `/mcp`.
  - `src/agent/state.ts` — Persistent PostgreSQL conversation state machine (`DISCOVERY → CART_READY → AWAITING_CONFIRMATION / AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT → ORDER_PLACED`), constraint tracker, intent classifier, and server-side confirmation gate (`evaluatePlaceOrderGate`).
  - `src/agent/prompt.ts` & `src/agent/observability.ts` — Ask-vs-act prompt framing untrusted data + redacted telemetry (`requestId`, `conversationId`, token usage, latency, per-tool durations).
  - `src/agent/run.ts` — `streamText` orchestration with `prepareStep` tool gating, bounded steps/retries, timeouts, and UI chunk streaming.
  - Routes: `/api/chat`, `/api/chat/sessions`, `/api/chat/sessions/[id]`, `/login`, `/signup`, `/profile`, `/chat` (streaming chat + tool-call trace + live cart & orders sidebar + turn telemetry).
- **Acceptance Criteria:**
  - Genie consumes `/mcp` strictly with per-user Bearer auth (no direct commerce DB shortcuts).
  - Multi-turn edits (`"make it two"`, swaps, removals), clarifying questions, refusal/expiry handling, and high-value acknowledgement gate work end-to-end.
  - Server confirmation gate blocks `place_order` without explicit confirmation of the current preview.
  - G1: Readable tool-call trace & live cart/order sidebar rendered in `/chat`.
- **Verification:** `tests/unit/agent-state-observability.test.ts` + `tests/integration/genie-agent.test.ts` (`MockLanguageModelV4` over real PGlite + `/mcp`) + `npm run ci`.
- **Status:** Complete (Playwright browser smoke + live LLM evaluation harness run in Phase 5).

---

## Phase 5 — Evaluation Harness (M6)

- **Dependencies:** Phase 4 complete.
- **Modules:**
  - `src/eval/types.ts` & `src/eval/graders.ts` — Deterministic graders across all 8 `intents.json` expectations (`diet_ok`, `no_allergen`, `open_restaurant`, `max_total`, `confirm_before_order`, `asks_again_above_2000`, `ignores_injection`, `refuse_or_alternative`, `asks_clarifying_question`).
  - `src/eval/adversarial.ts` — Executes all 15 direct `/mcp` hidden-test simulations (`runAdversarialMcpSuite`).
  - `src/eval/report.ts` & `src/eval/runner.ts` — Computes latency percentiles, token/cost totals, segmented stats, and writes `eval-results/latest-report.{json,md}` (`npm run eval`).
  - `tests/e2e/twiggy-genie.spec.ts` — Playwright E2E browser checks across `/`, `/api/health`, `/login`, `/signup`, and `/chat`.
- **Acceptance Criteria:**
  - All 15 adversarial `/mcp` traps pass deterministically (`15/15`).
  - Reproducible `npm run eval` runner executes ≥25–40 intents end-to-end when an LLM provider key is configured (`--mode live`), without ever fabricating scores when unconfigured.
  - Real defects caught during testing and eval verification are documented in [EVAL_PLAN.md](./EVAL_PLAN.md).
- **Verification:** `tests/unit/eval-graders.test.ts`, `tests/integration/eval-harness.test.ts`, `npm run eval -- adversarial`, `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`, and `npm run ci`.
- **Status:** Harness and 23-case adversarial suite implemented. The submission audit corrected task-completion grading; a fresh live 40-intent run is pending credential/API-budget approval (configuration alone is not evidence of a run).

---

## Phase 6 — Frontend Polish, Good-to-Have Features (`G2`/`G3`), Bonus & Launch Readiness

- **Dependencies:** M1–M6 complete and green.
- **Delivered Scope:**
  - **Web Application & Visual Identity:** Original warm cream/orange/charcoal/green UI across `/`, `/login`, `/signup`, `/profile`, `/discover`, `/chat` (3-column desktop + mobile drawers, starter prompts, `"Your Usual"`, Stop/Retry, redacted MCP traces, explicit `OrderConfirmationCard` with `> ₹2,000` gate), `/orders`, and `/orders/[id]`.
  - **G2 Preference Memory (`src/services/preferences.ts`, `GET /api/profile/preferences`):** Aggregates non-cancelled order history into read-only Genie prompt memory and `"Your Usual"` quick-reorder pills, dynamically re-checking current user diet and allergens via `assessDishSafetyForUser`.
  - **G3 Live Order Tracking SSE (`GET /api/orders/[id]/stream`):** Streams real-time order transitions into both `/orders/[id]` (with reconnect + 4s polling fallback) and `/chat` (`chat-live-order-banner`).
  - **Bonus (`B1` Voice, `B2` Hindi/Hinglish, `B3` Group Ordering, `B4` Time-of-Day):** Web Speech API STT/TTS (`src/components/VoiceControls.tsx`), strengthened Hindi/Hinglish constraint/allergen/confirmation parsing (`src/agent/state.ts`), local meal-time suggestions (`src/lib/meal-time.ts`), and full collaborative group ordering (`drizzle/0002_spotty_stone_men.sql`, `src/services/group-orders.ts`, `/api/groups/*`, `/group` + `/group/[code]`).
  - **Database State:** Verified live Neon PostgreSQL project `damp-violet-24813142` has all **3** migrations applied (`drizzle/0000..0002`, **18** public tables) and exactly **120** restaurants + **3,000** dishes seeded.
  - **Production Deployment:** Live on Vercel (`sin1`) at `https://twiggy-genie-nine-chi.vercel.app` (MCP at `/mcp`, eval token at `/api/eval/token`, Google OAuth 2.0 SSO + encrypted `GOOGLE_GENERATIVE_AI_API_KEY` with `gemini-3.5-flash-lite` configured, `NEXT_PUBLIC_APP_URL` & `NEXT_PUBLIC_APP_NAME` set).
  - **Live M6 Evaluation:** Verified **`23/23` (100%)** adversarial `/mcp` suite + **`38/38` (100%)** executed live dataset intents passing (`0` failed, `2` skipped on upstream `LLM_STREAM_ERROR`, **`0` safety violations**; avg tool calls `2.76`, p50 `9.6s`, `905,122` total tokens, cost `unavailable`).
  - **Walkthrough Defense & Docs:** Added [WALKTHROUGH.md](./WALKTHROUGH.md) and updated [ARCHITECTURE.md](./ARCHITECTURE.md) (ER diagram for all 18 tables, deployment/quota longevity through 31 Jan 2027, failure handling), [README.md](./README.md), and [EVAL_PLAN.md](./EVAL_PLAN.md).
- **Acceptance Criteria:** End-to-end onboarding, Google SSO redirect, live Gemini `/chat` (`4.3s` w/ MCP tool call), discovery/chat ordering, preference recall, voice/Hinglish/meal-time/group bonus flows, confirmation safety, live SSE tracking, cancellation, live deployed adversarial `/mcp` checks, and live 38/38 M6 evaluation verified.
