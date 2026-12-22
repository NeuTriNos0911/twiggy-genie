# Implementation Plan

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
  - `src/agent/provider.ts` — Configurable Vercel AI SDK v7 provider factory (`google`, `groq`, `openai`, `openrouter`).
  - `src/agent/prompt.ts` — Minimal, disciplined system prompt (untrusted-data rules, one clarifying question on ambiguity, preview & wait for `"yes"`, summarize dietary/allergen refusals).
  - `src/agent/tools.ts` — Connects agent to the exact same MCP tool surface/handlers (same schemas, same Bearer auth context).
  - `src/app/api/chat/route.ts` — Streaming chat endpoint persisting `chat_sessions` / `chat_messages`.
  - UI routes: `/login`, `/signup`, `/profile`, `/chat` (streaming chat + visible tool-call trace + live cart panel + order tracker).
- **Acceptance Criteria:**
  - Multi-turn edits (`"make it two"`, `"swap paneer for something less spicy"`) work end-to-end.
  - Ambiguous inputs elicit exactly one clarifying question.
  - Agent always shows preview and awaits explicit `"yes"` before `place_order`.
  - G1: Readable tool-call trace rendered live alongside the cart panel.
- **Verification:** Playwright E2E tests (auth, multi-turn chat, cart sync, refusal UI), `npm run ci`.

---

## Phase 5 — Evaluation Harness (M6)

- **Dependencies:** Phase 4 complete.
- **Modules:**
  - `src/eval/runner.ts` — Runs 25–40 intents from `data/twiggy_genie_v1/intents.json` + 15 adversarial hidden-test simulations.
  - `src/eval/graders.ts` — Deterministic tool-trace & DB-state assertions plus constrained judge for natural-language checks.
  - `src/eval/report.ts` — Computes metrics & writes JSON + Markdown reports.
  - `npm run eval` script.
- **Acceptance Criteria:**
  - Reproducible run of ≥25 (target: 40) intents end-to-end.
  - Reports honest numbers for task success, constraint violations, avg tool calls, P50/P95 latency, and estimated cost in `README.md`.
  - At least one genuine eval failure investigated, fixed, and re-run for walkthrough readiness.
- **Verification:** Check-in latest anonymized eval summary in `README.md` + `eval-results/`.

---

## Phase 6 — Good-to-Have, Bonus & Production Launch

- **Dependencies:** M1–M6 complete and green.
- **Scope:**
  - **G2:** Preference memory from past orders.
  - **G3:** Live order tracking pushed into chat via SSE.
  - **Bonus (+30 pts, select high-impact working subset):** Hinglish support, time-of-day suggestions, voice ordering, or group ordering share links.
  - Production Vercel deployment with Neon production branch, real env vars, smoke tests against live `/api/health`, `/api/eval/token`, `/mcp`, and `/chat`.
  - Final walkthrough prep (architecture rationale, confirmation-ID defense, ask-vs-act policy, eval failure case study).
- **Acceptance Criteria:** Public live Vercel URL verified end-to-end; all rubric docs updated; `npm run ci` passes cleanly.
