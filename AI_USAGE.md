# AI Usage Disclosure

> Submission update, 25 December 2026: see [SUBMISSION.md](./SUBMISSION.md) for current verification and release gates. Earlier deployment and evaluation numbers below describe historical runs using the previous grader; they do not certify this working tree or its live agent task success.

This file tracks honest, transparent disclosure of AI assistance across every phase of **Twiggy Genie**.

## Phase 0 — Foundation & Architecture

**AI Tools Used:** Antigravity coding assistant (Claude Opus & Gemini models during Phase 0 execution).

### How AI Was Used

- **Requirements & Dataset Analysis:** Parsed the assignment specification and ran local Node.js inspection scripts over `data/twiggy_genie_v1/` to verify record counts, CSV/JSON parity, `spice_level`/`price_band` range mismatches, overnight hours vs. `is_open`, duplicate dish names, cuisine/name mismatches, city coverage gaps across `intents.json`, and all 8 prompt-injection descriptions.
- **Dependency Verification:** Queried live npm registry metadata and Next.js 16.5.3 bundled docs (`node_modules/next/dist/docs/`) to confirm peer-dependency compatibility (pinning `typescript@~6.0.3` and `eslint@^9.39.5`, selecting `@modelcontextprotocol/server@2.6.0` + `zod@4.6.7`, handling `cacheComponents: true` with `connection()`).
- **Scaffolding & Configuration:** Generated Next.js project config, `tsconfig.json` strict flags, `eslint.config.mjs`, Prettier configs, Vitest/Playwright configs, `.github/workflows/ci.yml`, `src/lib/env.ts`, `src/app/api/health/route.ts`, minimal landing page, and Phase 0 unit tests.
- **Documentation:** Drafted `REQUIREMENTS.md`, `ARCHITECTURE.md` (with Mermaid diagrams), `MCP_CONTRACT.md`, `IMPLEMENTATION_PLAN.md`, `EVAL_PLAN.md`, `AGENTS.md` repository rules, `.env.example`, and `README.md`.

### Verification & Human Review Standards

- All dataset statistics and anomalies were computed directly via executable scripts and cross-checked with `tests/unit/dataset.test.ts` (never guessed).
- All verification outputs reported in the Phase 0 summary come directly from actual command runs (`npm run ci`, `npm audit`, `gh repo view`).
- No fabricated metrics, mock implementations, or fake evaluation scores were added.

---

## Phase 1 — Database, Authentication & Dataset Ingestion

**AI Tools Used:** Antigravity coding assistant (Gemini model during Phase 1 execution) + Neon CLI (`neon@9.22.5`).

### How AI Was Used

- **Neon Project Setup:** Linked existing Neon project `damp-violet-24813142` (`org-winter-tooth-32006890`), configured pooled (`DATABASE_URL`) and direct (`DATABASE_URL_UNPOOLED`) connection variables in `.env.local` without logging secrets, and installed user-level Neon skills.
- **Database Schema & Migrations:** Authored normalized 15-table Drizzle PostgreSQL schema (`src/db/schema.ts`), integer minor-unit paise conversion helpers (`src/lib/money.ts`), Neon HTTP + WebSocket Pool clients (`src/db/index.ts`), and programmatic migration runner (`src/db/migrate.ts`), generating `drizzle/0000_glorious_sugar_man.sql`.
- **Idempotent Dataset Ingestion:** Implemented Zod-validated, batched transactional upserts (`src/db/seed.ts`) preserving `R001`–`R120`, `D0001`–`D3000`, `spice_level` `0..5`, and untrusted descriptions as inert text.
- **JWT Auth & Evaluator Endpoint:** Implemented `scrypt` password hashing (`src/lib/crypto.ts`), HS256 JWT signing/verification with canonical RFC 7515 base64url anti-malleability checks (`src/lib/jwt.ts`), `revoked_tokens` logout invalidation, isolated user profiles, PostgreSQL fixed-window rate limiting, and `/api/auth/{signup,login,logout}`, `/api/profile`, and `POST /api/eval/token`.
- **Testing & Bug Fixes Caught During Verification:** Wrote unit tests (`tests/unit/crypto-jwt-money.test.ts`), hermetic PGlite PostgreSQL integration tests (`tests/integration/db-seed-auth.test.ts`), and live Neon integration tests (`tests/integration/neon-live.test.ts`). Test execution caught and fixed three real defects: (1) Zod v4 `.trim()` ordering before `z.email()`, (2) runtime `process.env` fallback in `requireAuthSecret` / `requireDatabaseUrl`, and (3) non-canonical trailing base64url signature bit malleability in JWT verification.

---

## Phase 2 — Twiggy Commerce API, Guardrails & Order Simulator

**AI Tools Used:** Antigravity coding assistant (Gemini model during Phase 2 execution).

### How AI Was Used

- **Geospatial ETA & Search Matching:** Implemented Haversine distance + simulated 25 km/h (1.3x detour) travel minutes, parallel kitchen `max(prepMinutes)` aggregation (`src/services/geo.ts`), and numeric-safe Levenshtein/token matching (`src/lib/fuzzy.ts`) that rejects silent substitution on uncertain restaurant names.
- **Deterministic Guardrails & Shared Domain Services:** Built `src/services/guardrails.ts`, `src/services/commerce.ts`, `src/services/cart.ts`, `src/services/order-simulator.ts`, and `src/services/orders.ts` enforcing diet, allergen, `is_open`, single-restaurant cart, authoritative paise pricing, >₹2,000 re-confirmation, and confirmation-ID invariants in PostgreSQL transactions.
- **Commerce REST Routes & API Docs:** Exposed authenticated endpoints under `/api/restaurants`, `/api/cart`, and `/api/orders`, and documented contracts and assumptions in `API_CONTRACT.md`, `README.md`, and `IMPLEMENTATION_PLAN.md`.
- **Tests & Self-Review:** Added 10 unit tests (`tests/unit/commerce-geo-guardrails.test.ts`) and 6 full-stack PGlite PostgreSQL integration tests (`tests/integration/commerce-api.test.ts`) covering filtering, ETA, closed restaurants, concurrent cart edits, atomic swaps, confirmation enforcement, order lifecycle, and cross-user isolation.

---

## Guardrails & Confirmation Hardening

**AI Tools Used:** Antigravity coding assistant (Gemini model during guardrails & confirmation hardening).

### How AI Was Used

- **Dietary & Allergen Hardening:** Added strictness ordering preventing conversational requests from weakening stored diets (`resolveEffectiveDietPolicy`), allergen alias/plural normalization (`peanuts`, `tree nuts`, `milk`, `soya`, `prawns`, etc.), and fail-safe blocking when unsupported allergen terms or unknown dish allergen metadata are encountered (`src/services/guardrails.ts`, `src/services/commerce.ts`, `src/services/cart.ts`).
- **3-Tier Budget & Cryptographic Confirmation Binding:** Differentiated explicit `orderBudgetInr`, stored `defaultBudgetPaise`, and `> ₹2,000` high-value orders with persisted two-step acknowledgement state (`POST /api/orders/confirmations/[id]/acknowledge`), CSPRNG confirmation IDs, and SHA-256 `bindingHash` invalidating confirmations on cart, price, profile restriction, or delivery address changes (`src/services/orders.ts`).
- **Prompt Injection Defense:** Withheld unnecessary free-form restaurant descriptions from default search/menu responses (`description: null` unless `includeMerchantDescription=true` for sanitized plain-text UI display), enforced strict Zod mutation schemas, and documented third-party MCP client trust guarantees vs. limitations (`ARCHITECTURE.md`, `API_CONTRACT.md`).
- **Adversarial Verification:** Authored `tests/integration/guardrails-adversarial.test.ts` and expanded `tests/unit/commerce-geo-guardrails.test.ts` covering all adversarial vectors.

---

## Phase 3 — Authenticated Remote MCP Server (`/mcp`)

**AI Tools Used:** Antigravity coding assistant (Gemini model during Phase 3 execution).

### How AI Was Used

- **Stateless Streamable HTTP MCP Endpoint:** Built `/mcp` (`POST`, `GET`, `DELETE`) backed by `@modelcontextprotocol/server@2.6.0` (`createMcpHandler` + `McpServer`) wrapped cleanly with per-request JWT Bearer verification (`requireAuthenticatedRequest`) and `401 WWW-Authenticate: Bearer` challenges (`src/mcp/handler.ts`, `src/app/mcp/route.ts`).
- **Mandatory & Supplementary MCP Tool Surface & Typed Contracts:** Registered all 8 mandatory tools plus 3 supplementary cart tools (`update_cart_item`, `remove_from_cart`, `replace_cart_item`) with strict Zod input and output schemas (`outputSchema`), MCP `annotations`, snake_case structured outputs (`src/mcp/serializers.ts`), and typed error mapping (`src/mcp/errors.ts`, `INVALID_QUANTITY`), delegating exclusively to shared `src/services/*` without exposing raw untrusted merchant descriptions.
- **Integration & Adversarial Testing:** Added end-to-end tests (`tests/integration/mcp-server.test.ts`) using `@modelcontextprotocol/client` (`Client` + `StreamableHTTPClientTransport`) both directly against Next.js Route Handlers and over a live loopback HTTP socket backed by PGlite PostgreSQL, covering auth rejection, all 12 workflow steps from `POST /api/eval/token` through `cancel_order`, supplementary cart edits, and adversarial guardrail/confirmation traps.

---

## Phase 4 — Genie AI Agent & Web Experience

**AI Tools Used:** Antigravity coding assistant (Gemini model during Phase 4 execution).

### How AI Was Used

- **Schema & State Persistence (`drizzle/0001_superb_the_phantom.sql`):** Extended `conversation_sessions` (`state`, `state_json`) and `conversation_messages` (`metadata_json`) to persist the server-side conversation state machine (`DISCOVERY`, `CART_READY`, `AWAITING_CONFIRMATION`, `AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT`, `ORDER_PLACED`), active constraints, cart revision, pending preview bindings, and redacted telemetry.
- **Genie Orchestration (`src/agent/*`):** Implemented configurable AI SDK v7 provider resolution (`google`, `groq`, `openai`, `openrouter`), authenticated `/mcp` client consumption (`connectGenieMcpClient`), ask-vs-act prompt framing (`buildGenieSystemPrompt`), `prepareStep` + `evaluatePlaceOrderGate` confirmation enforcement, constraint extraction, and redacted logging/streaming (`observability.ts`).
- **Web Routes & UI:** Built `POST /api/chat`, `GET /api/chat/sessions`, `GET /api/chat/sessions/[id]`, and frontend views (`/login`, `/signup`, `/profile`, `/chat`) using `@ai-sdk/react` `useChat` with live tool-call traces, cart/orders sidebar, and telemetry display.
- **Verification & Bugs Caught:** Added unit tests (`tests/unit/agent-state-observability.test.ts`) and PGlite + real `/mcp` integration tests (`tests/integration/genie-agent.test.ts`) using `MockLanguageModelV4`; test execution caught and fixed a constraint regex collision (`within 25 min` matching price) and token-key over-redaction (`inputTokens`/`outputTokens`/`totalTokens`).

---

## Phase 5 — Reproducible Evaluation Harness & Playwright E2E

**AI Tools Used:** Antigravity coding assistant (Gemini model during Phase 5 execution).

### How AI Was Used

- **Deterministic Graders & Eval Runner (`src/eval/*`):** Implemented `eval-graders`, 15-case `/mcp` adversarial hidden-test runner (`runAdversarialMcpSuite`), JSON/Markdown reporting (`writeEvalReport`), and `npm run eval` CLI (`src/eval/runner.ts`) supporting `--mode live` (real LLM when configured) and `--mode adversarial`.
- **Tests & Browser Verification:** Added `tests/unit/eval-graders.test.ts`, `tests/integration/eval-harness.test.ts`, and Playwright E2E tests (`tests/e2e/twiggy-genie.spec.ts`) executed against `next start` in headless Chrome.
- **Phase 5 & Security Suite Upgrade:** Expanded `src/eval/{types,graders,runner,report}.ts` with per-category violation counts (`allergenViolations`, `dietViolations`, `budgetViolations`, `prematureOrderPlacements`), `skipped` accounting on provider failures, `constraintViolationRate`, explicit pricing disclosure (`getProviderPricingAssumptions`), and multi-turn `POST /api/eval/token` + preview-then-confirm verification. Expanded `src/eval/adversarial.ts` from 15 to **23** deterministic hidden-test simulations covering expired JWTs, allergen aliases, malformed quantities, budget boundaries, concurrent replay, all 8 prompt-injected restaurants, invalid `CANNOT_CANCEL_STAGE` transitions, and cross-user isolation.
- **Bugs Caught & Fixed During Verification:** Caught `"peanuts".includes("nuts")` false-positive `tree_nut` constraint injection in `src/agent/state.ts` and fixed `src/eval/runner.ts` tracking of `LLM_STREAM_ERROR` under `skipped`; re-ran full test, build, and `23/23` adversarial report (`eval-results/latest-report.{json,md}`).

---

## Frontend Polish & Live SSE Order Tracking (G3)

**AI Tools Used:** Antigravity coding assistant (Gemini model during frontend & SSE implementation).

### How AI Was Used

- **Visual Identity & Shared UI (`src/components/*`, `src/app/globals.css`, `src/app/layout.tsx`):** Established original warm Twiggy palette (`#FCF9F2` cream, `#EA580C` orange, `#1C1917` charcoal, `#15803D` green) and built `AppNav`, `CartSidebar`, `OrderConfirmationCard`, and `ChatToolOutputCards` so cart edits invalidate previews and `> ₹2,000` orders enforce a mandatory disabled-until-checked confirmation step.
- **Required Web Pages (`src/app/discover/page.tsx`, `/orders`, `/orders/[id]`, `/chat`, `/profile`, `/login`, `/signup`):** Built full restaurant/menu discovery with single-restaurant conflict replacement (`POST /api/cart/replace`), order history + cancellation, 3-column desktop & mobile drawer `/chat` workspace (starter prompts, redacted tool traces, Stop/Retry, recommendation cards), and live `/orders/[id]` tracker.
- **Authenticated SSE Endpoint (`src/app/api/orders/[id]/stream/route.ts`):** Added Vercel-safe SSE endpoint streaming `event: order`, `heartbeat`, and `reconnect` events driven by persisted timestamps via shared `getOrder(auth, id)`, paired with automatic `EventSource` reconnect + 4s polling fallback.
- **Verification & Real Fixes Caught:** Verified `format:check`, `lint`, `typecheck`, `next build`, 14 Vitest files (`75` tests including `tests/integration/order-stream.test.ts`), and 5/5 Playwright Chrome E2E tests (`tests/e2e/twiggy-genie.spec.ts`). Next.js 16 `cacheComponents` caught missing `<Suspense>` isolation around `useParams()`/`AppNav` on `/orders/[id]`, React 19 ESLint caught synchronous effect state calls, and Playwright E2E caught route-matcher shadowing on `/api/orders/preview` and multi-element mobile drawer strict locators.

---

## Phase 6 — Good-to-Have (`G2`/`G3` in Chat), Hinglish & Meal-Timing Bonus

**AI Tools Used:** Antigravity coding assistant (Gemini model during final Phase 6 completion).

### How AI Was Used

- **G2 Preference Memory (`src/services/preferences.ts`, `src/app/api/profile/preferences/route.ts`):** Built server-side non-cancelled order aggregation computing favorite cuisines, restaurants, and dishes re-checked dynamically against current diet/allergen policies via `assessDishSafetyForUser`, surfaced as `"Your Usual"` quick-reorder pills in `/chat` and read-only prompt memory in `buildGenieSystemPrompt`.
- **G3 Live Order SSE inside `/chat` (`src/app/chat/page.tsx`):** Subscribed active orders inside `/chat` to `EventSource("/api/orders/[id]/stream")` with automatic reconnect and a live status banner.
- **Bonus B2 (Hinglish) & B4 (Time-of-Day IST):** Extended `src/agent/state.ts` with Hinglish spice/price/ETA/confirmation/decline normalization and added `getTimeOfDayMealContext` (`Asia/Kolkata`) to `src/agent/prompt.ts`.
- **Tests & Bug Caught:** Added `tests/integration/preferences-bonus.test.ts`, Hinglish/IST prompt unit assertions in `tests/unit/agent-state-observability.test.ts`, and `"Your Usual"` Playwright verification (`15/15` Vitest files, `77/77` tests, `5/5` Playwright Chrome E2E). Caught and fixed Hinglish confirmation regex missing `"haanji order kar do"` while ensuring mutating phrases like `"haan badal do"` remain blocked.

---

## Bonus Features Suite (B1 Voice, B2 Hindi/Hinglish, B3 Group Ordering, B4 Time-of-Day & G2 Price Revalidation)

**AI Tools Used:** Antigravity coding assistant (Gemini model).

### How AI Was Used

- **B2 Hindi/English/Hinglish (`src/agent/state.ts`, `src/agent/prompt.ts`):** Added Devanagari & Hinglish decline/refusal, quantity-edit guard (`"Isko do kar do"` stays `"neutral"`), price (`"300 ke andar"`), suffix allergen (`"Peanuts nahi hone chahiye"`, `"moongfali"`, `"kaju"`), and confirmation (`"Haan, order kar do"`, `"हाँ, ऑर्डर कर दो"`) rules under identical server guardrails.
- **G2 Preference Revalidation (`src/services/preferences.ts`):** Added live price drift tracking (`lastPaidPriceInr`, `priceChanged`) and excluded closed restaurants and unsafe dishes from eligible `'your usual'` recommendations.
- **B4 Time-of-Day (`src/lib/meal-time.ts`, `/chat`, `/discover`):** Added deterministic local-time meal period recommendations (`breakfast`, `lunch`, `evening_snack`, `dinner`, `late_night`) grounded solely in dataset cuisines without inventing weather or availability.
- **B1 Voice Ordering (`src/components/VoiceControls.tsx`, `/chat`):** Added Web Speech API STT + TTS with `en-IN`/`hi-IN` selector, mic permission handling, visible editable transcript, start/stop controls, and unsupported-browser text fallback; voice never skips confirmation.
- **B3 Group Ordering (`drizzle/0002_spotty_stone_men.sql`, `src/services/group-orders.ts`, `/api/groups/*`, `/group`, `/group/[code]`):** Built expiring CSPRNG invite links, host participant approval, per-participant diet/allergen checks, item ownership enforcement, optimistic version locking, host-only `> ₹2,000` confirmation, and single-user confirmation isolation in `src/services/orders.ts`.
- **Verification & Bugs Caught:** Fixed circular Drizzle FK inference (`(): AnyPgColumn => groupOrders.id`), `calculateTravelMinutes` point-object arguments, and participant sort comparator typo (`rankA - rankB`). Verified `format:check`, `lint`, `typecheck`, `16/16` Vitest files (`80/80` tests), `next build` (`29/29` routes), `23/23` adversarial `/mcp` suite, and `7/7` Playwright Chrome E2E tests.

---

## Google OAuth 2.0 / OIDC SSO & Live Production Audit

**AI Tools Used:** Antigravity coding assistant (Gemini model).

### How AI Was Used

- **Google SSO Backend (`src/lib/google-oauth.ts`, `/api/auth/providers`, `/api/auth/google`, `/api/auth/google/callback`, `signInOrCreateGoogleUser`):** Implemented OAuth 2.0 Authorization Code flow with PKCE `S256`, HMAC-signed `state` cookie (`HttpOnly`, `SameSite=Lax`), `jose` remote JWKS ID-token verification (`email_verified === true`, issuer & audience checks), and zero-migration SSO-only sentinel hash blocking password login.
- **UI (`src/components/GoogleSignInButton.tsx`, `/login`, `/signup`):** Added accessible `"Continue with Google"` button with honest server-readiness notice and `<Suspense>`-wrapped error banner mapping for Next.js 16 `cacheComponents`.
- **Tests (`tests/integration/google-sso.test.ts`, `tests/e2e/live-production-audit.spec.ts`):** Added PGlite SSO security tests plus an opt-in unmocked Playwright audit verifying every button, page, group/cart/order flow, and all 12 live `/mcp` tools & guardrails on Vercel.

---

## Final Production Readiness Review, Release Engineering & Walkthrough

**AI Tools Used:** Antigravity coding assistant (Gemini model) + Vercel MCP + Neon MCP + GitHub CLI.

### How AI Was Used

- **Repository, Security & Quota Audit:** Verified public GitHub repository metadata (`NeuTriNos0911/twiggy-genie`, created `2026-12-22T09:47:15Z`), commit history, `.env*` tracking, Git-history secret scan (only a synthetic unit-test token string in `tests/unit/agent-state-observability.test.ts`), Vercel deployment protection (`all_except_custom_domains`), Fluid Compute settings, and Neon `free_v3` production DB (`3` migrations, `18` tables, `120` restaurants, `3,000` dishes).
- **Public Production Config:** Uploaded `NEXT_PUBLIC_APP_URL` and `NEXT_PUBLIC_APP_NAME` to Vercel (`production` & `preview`); Google OAuth SSO credentials were uploaded earlier during interactive setup (client secret rotation recommended).
- **Release Documentation:** Created `WALKTHROUGH.md` covering all 8 defense questions, added the 18-table Mermaid `erDiagram`, deployment/quota longevity analysis (through 31 Jan 2027), and failure-handling matrix to `ARCHITECTURE.md`, and refreshed `README.md` and `IMPLEMENTATION_PLAN.md` with verified production URLs and honest eval disclosures.
- **Live Deployed Validation:** Expanded `tests/e2e/live-production-audit.spec.ts` to verify Google SSO redirect (`302` + PKCE `S256` + HttpOnly state cookie) and execute deployed adversarial `/mcp` traps (allergen/alias, closed `R013`, Jain diet, invalid quantity, forged/replayed/mutated confirmations, `> ₹2,000` gate, cross-user isolation, and `R007/R023/R041` prompt-injection metadata checks) against live Vercel + Neon.

---

## Live Gemini Setup, Performance Tuning & 40-Intent M6 Evaluation

**AI Tools Used:** Antigravity coding assistant (Gemini model) + Vercel MCP.

### How AI Was Used

- **Provider Configuration & `sin1` Co-location:** Discovered `gemini-2.5-flash` returned `404` for new Google AI Studio keys and `gemini-3.5-flash` spent ~60s/step on reasoning tokens; benchmarked `gemini-3.5-flash-lite` at `817ms` (73× faster), updated `src/lib/env.ts`, `.env.example`, `tests/unit/env.test.ts`, local `.env.local`, and Vercel env vars (`GOOGLE_GENERATIVE_AI_API_KEY` encrypted), and moved Vercel functions to `sin1` alongside Neon (`aws-ap-southeast-1`).
- **Silent Stream Error Fix & RPM Pacing:** Diagnosed inline `429` stream errors resolving as `status: "completed"` with `totalTokens: 0` in `src/agent/run.ts`; added `capturedStreamError` tracking (`RATE_LIMIT` / `LLM_STREAM_ERROR`), raised `DEFAULT_AGENT_TIMEOUT_MS` to `90_000`, added `62s`/`65s` backoff + `10s` pacing + `.env.local` loading in `src/eval/runner.ts`, and added a regression test in `tests/integration/eval-harness.test.ts`.
- **Live Verification & M6 Results:** Verified live streaming `/api/chat` on production (`200 OK` in `4.3s`, real `/mcp` `search_restaurants` trace, `0` unconfirmed orders) and executed the full 40-intent live M6 dataset evaluation (`23/23` adversarial `/mcp`, **`38/38` (100%)** executed intents passed, `0` failed, `2` skipped on upstream `LLM_STREAM_ERROR`, **`0` safety violations**).

---

## Remaining Follow-Up Hygiene

Rotate `GOOGLE_GENERATIVE_AI_API_KEY` and `GOOGLE_CLIENT_SECRET` before wide public distribution (shared during interactive setup), and publish Google Auth Platform / add reviewer Test Users for external Google SSO logins.

## Submission audit corrections (25 December 2026)

AI assistance was used to inspect the original assignment/dataset and reproduce safety failures in isolated PGlite with mock language models, then implement regression tests before fixes. Changes cover persistent cross-adapter checkout restrictions, conservative confirmation parsing, stale-session budget protection, merchant/client message trust boundaries, positive eval completion, failure classification and synchronization-call metrics, SSE reconnection, opt-in live database tests, browser CI and current documentation. The new additive migration is prepared locally. Production migration/deployment, credential rotation and a fresh real-provider evaluation are pending owner action/approval; see `SUBMISSION.md` for actual verification status.

## Authorized release work (26 December 2026)

The owner authorized live provider calls, push, Neon migration, deployment and production checks, and requested contribution attribution to `neutrinos`. Live evaluation exposed incomplete agent behavior that mock-only checks did not detect. The actionable-meal policy and bounded catalogue lookup rule were refined and verified through actual provider runs; the original failures and all follow-up reports remain recorded. Migration 0003 was applied and verified against the intended database, including unchanged catalogue counts and two passing live Neon tests. Production deployment/audit status is tracked in `SUBMISSION.md`; credential rotation and evaluator OAuth access are not inferred from successful API calls.

## Local UI refinement (26 December 2026)

The owner approved the chat/cart implementation brief. AI assistance used the installed UI UX Pro Max skill to guide typography, contrast, responsive layout, focus management and interaction feedback. Changes include a viewport-sized chat workspace, multiline/composition-safe input, native modal drawers, clearer tool/status labels, readable cart controls and totals, explicit order review, retained drafts after provider failures and corrected ingredient-verification copy. Checkout continues through the existing services and confirmation gates. Before/after screenshots use mocked data; local CI and 11 Chrome browser tests passed. After owner approval, the UI was pushed and deployed as `neutrinos`. Refreshed production audits passed 2/2, live safety checks passed 8/8 with evaluator cleanup, and deployed-assets UI tests passed 11/11 with mocked API responses. Release evidence is recorded in `SUBMISSION.md`. Safari and physical-device keyboard checks remain unverified.

## Conversation-first UI revision (local review)

After reviewing a populated-chat screenshot, the owner requested a simpler layout resembling the familiar ChatGPT/Claude conversation structure. AI assistance inspected the real components, the installed Next.js guides, official reference documentation and relevant UI/React skills. The revision introduces a collapsible navigation sidebar, single-line chat history, centered replies, an on-demand cart on every viewport and a smaller auto-growing composer with compact voice controls. Existing commerce services, confirmation gates and message escaping remain intact. A new browser regression was verified failing against the old permanent cart before passing with the new layout. `npm run ci` passed, including 134 isolated tests and the production build; two opt-in live database tests were skipped. All 12 isolated Chrome browser tests passed, with two production-only tests skipped. Mocked before/after captures were reviewed at five widths from 320 to 1920px, including a realistic populated conversation and separate checkout states. The composer form at rest measured 133px instead of 212px; no document horizontal overflow was observed in those captures. The local preview was restarted with the final build and passed HTTP smoke checks. The revision was then presented locally for owner review. Safari/WebKit, physical-device keyboard behaviour and a full screen-reader audit remain unverified.

## Conversation-first UI release (26 December 2026)

The owner approved the revision and explicitly authorized push as `neutrinos`, deployment and production checks. AI assistance corrected the live audit's old header-specific Sign out locator for the new sidebar, reran local CI and 12 browser tests, and pushed source commit `c98ac22` with both author and committer `neutrinos`, linked to `NeuTriNos0911`. Vercel deployment and GitHub CI succeeded. The live production audits passed 2/2, exercising all 12 MCP tools and 11 adversarial scenarios; the deployed-assets UI suite passed 12/12 with mocked API responses. Separate live allergy, budget and confirmation checks passed 8/8, and cleanup of their fresh evaluator users was verified. Hosted mocked-data captures were reviewed at five viewport widths. Sanitized evidence is recorded in `eval-results/conversation-ui-release-2026-12-26/production-regressions.json` and `SUBMISSION.md`. No service/schema/dependency changes or new 40-intent evaluation are part of this UI release. Credential rotation, full evaluator Google login and the existing owner confirmations remain unverified.

## Google credential replacement verification (26 December 2026)

AI assistance inspected the signed-in Google/Vercel dashboards and prepared the existing credential settings. The owner manually created replacement credentials and entered them into Vercel for Production and Preview; no credential values were added to repository files or this evidence. The owner explicitly chose to use a replacement Gemini key after sharing it in a screenshot. The resulting production redeployment succeeded, and fresh verification passed two live production audits, 12 deployed-assets UI tests with mocked API responses, and eight additional live safety checks with cleanup verified for their fresh evaluator users. A fresh project-owner Google account selection and callback reached authenticated production chat. Local CI also passed, including 134 isolated tests and the production build, with two opt-in live database tests skipped. A local suffix-only check found both original values still present in `.env.local`; synchronization is pending before their retirement. Old-credential revocation, a separate non-owner evaluator login and Preview verification remain unverified. Sanitized results are in `eval-results/credential-update-2026-12-26/production-regressions.json` and `SUBMISSION.md`; this configuration update did not rerun the 40-intent evaluation.

## Shared workspace and swipeable discovery (local review)

The owner requested discovery, group orders and order history within the conversation frame, scrollable histories, swipeable restaurant cards and suggestions above the composer. AI assistance inspected the repository and installed Next.js guides, used the cook workflow and relevant product UI/React guidance, and moved the existing pages into a persistent route-group layout. Conversation state and drafts survive panel navigation; the existing cart drawer is shared across panels. Discovery reuses existing cuisine images and native scroll snapping with touch, button and keyboard controls. Existing commerce services, database contracts and dependencies were unchanged. Navigation and suggestion-placement regressions were observed failing against the old UI before passing with the implementation. Local validation covers 134 isolated tests, the production build and 17 Chrome browser regressions, including native touch swipes and long-history keyboard scrolling. Mocked before/after captures at four widths from 320 to 1440px showed no document or inner-panel horizontal overflow. No unresolved static UI findings remained. This phase is local for owner review; no push, deployment, live evaluation or production mutation is included. Safari, physical-device keyboards and a full screen-reader audit remain unverified.

## Discovery and group ordering follow-up (local review)

The owner requested one continuous restaurant swipe row, a fix for the empty Biryani search and a cleaner group experience. AI assistance reproduced the 10-card pagination limit and the missing city guidance in failing browser regressions before implementing the fixes. Dataset inspection found no biryani dishes in Bengaluru despite R031's Biryani Express branding; an isolated API integration check verifies its dessert menu and real filtered biryani availability in Hyderabad. No catalogue records were changed. Discover uses the existing 50-result API limit for the supplied 20-restaurant cities, debounces and cancels stale requests, and offers explicit matching-city choices without relaxing filters. Group entry and restaurant switching share the discovery cards. Setup, members and cart use native drawers, while the room has a searchable menu and a compact restaurant summary. Existing switch-clear confirmation and both checkout acknowledgements remain explicit. Local validation covers 135 isolated tests, the production build and 21 Chrome browser checks, with live database/production checks disabled. Mocked rendered checks at five widths from 320 to 1920px reported no document or inner-panel overflow or browser errors. The UI audit found no unresolved findings across 16 files. This work remains local; no push, deployment or live evaluation was performed. Safari, physical-device keyboards and a full screen-reader audit remain unverified.

## Chat scrolling, compact review and explicit dish choice (local review)

The owner reported that the chat stopped following replies and that browsing automatically added a dish. AI assistance reproduced both issues in failing browser/integration regressions. The prompt had explicitly delegated dish selection for constrained meal searches; that policy now presents choices and waits for a selection. An initial action-keyword permission check was added in this phase; it was later removed because it blocked natural dish selections (see correction below). Existing placement, diet/allergen, budget and high-value checks remain in force. The chat observes actual content and viewport size changes, preserves deliberate scrollback and exposes Jump to latest. The shared order review is capped at 560px and uses compact rows while keeping address, expiry, totals, acknowledgements and allergen information. Mocked Chrome captures at five widths from 320 to 1920px verified late content growth, manual scrollback, recovery and no horizontal overflow. The sample one-item review measured 281px high on desktop and 380px at 320px width. This candidate remains local; fresh real-provider evaluation and production verification were not performed. Historical live evaluation evidence is source-specific and does not certify the revised browsing policy.

## City-only discovery and simpler profile (local review)

The owner requested removal of carousel counters, manual coordinate fields and cross-city menu suggestions, plus replacement of the repeated plate images. AI assistance removed the counter from the shared discovery/group carousel, removed latitude/longitude state and payload fields from the profile form, and deleted the alternate-city lookup and empty-state actions. Empty searches now say "No matches found." within the selected city. Seven free Unsplash restaurant/café photographs were downloaded as local assets after checking their source pages and licence; attribution and illustrative-use context are recorded in `docs/image-credits.md`. Existing food images remain for the public landing page. Updated browser checks were observed failing against the previous build for counters, empty-state copy and hidden coordinate submission before verifying the new candidate. Existing service-layer location handling and safety contracts were preserved. This work remains local for review.

## Natural dish selection and review popup correction (local review)

The owner reported that choosing a suggested item failed because cart tools disappeared. Two natural-selection regressions reproduced the failure before the fix. AI assistance removed the action-keyword whitelist, retained the prompt instruction to wait for a choice, and persisted bounded catalogue references as untrusted context so the next turn can use the exact previously offered dish ID, variant, restaurant and price. Selected dishes and recommendation Add buttons now open a compact native review dialog. A completed cart mutation followed by an interrupted model reply falls back to the shared REST preview endpoint without duplicating the add. Existing service-layer placement, allergy/diet, budget and confirmation checks were preserved. All 12 MCP tools were exercised over authenticated loopback HTTP; the adversarial suite passed 23/23. Targeted Gemini tests passed the original ₹228 Rava Upma flow through explicit placement/tracking/history/cancellation and a separate "I choose" flow. The remaining Hinglish live test was blocked by the provider's daily free-tier quota, after an earlier per-minute limit. Isolated validation passed 141 tests and 26 Chrome browser checks; opt-in database/production audits stayed skipped. Mocked screenshots at 1920, 1440, 768, 390 and 320px, plus a 320×480 window, verified popup layout, scroll reachability and no horizontal overflow. Reports preserve both successful turns and quota failures. No push or production deployment is included in this local revision.

## Shared workspace release and production audit

The owner authorized push, deployment and production checks. AI assistance verified the staged tree and reran local CI, then pushed source a54e757 with both author and committer set to neutrinos. Vercel deployed through its existing GitHub integration, and GitHub CI passed. Production UI regressions passed 26/26 with mocked API responses; the separate live MCP audit passed all 12 tools and 11 adversarial scenarios. The live browser audit completed real auth, profile, individual ordering and group ordering before Gemini chat failed. A separate agent safety script also failed on its first model response and cleaned its single fresh evaluator. Read-only inspection of the owner's Vercel runtime logs confirmed Google's 500-request/day free-tier quota and RATE_LIMIT failures. Further provider requests were stopped, and no billing, credentials or schema settings were changed. Release evidence records the blocked checks without treating them as passed. The current release status is in SUBMISSION.md.

## Production verification after the free quota reset

The owner chose to wait for the free Gemini reset. A device-local follow-up resumed verification and first confirmed a real production greeting with nonzero model token usage. Both existing live production audits passed, followed sequentially by all eight extra agent safety checks and two real-model browser selection scenarios. Desktop bare-name selection and mobile Hinglish selection each added exactly one D0009 at ₹228 and opened review without premature placement; explicit desktop placement, tracking and cancellation passed. New model calls were paced, and only this run's captured fresh signup/evaluator accounts and their orders were cleaned up. A temporary wrapper retained the production audit assertions and added exact account capture for cleanup; deleting orders before users respected the schema's restrictive foreign key. Real UI screenshots and sanitized provider/tool metrics are recorded under eval-results/quota-reset-2026-12-26. The previously completed two deterministic guard checks were incorporated. Billing, credentials, schema and application code were unchanged; earlier quota failures were preserved rather than overwritten. The owner authorized release-evidence updates as neutrinos. A fresh complete 40-intent evaluation was not performed.

## Group member notifications (local review)

The owner requested host notices for join requests and direct joins, plus a small red dot on Members. AI assistance reused the group room's five-second foreground refresh, adding an accessible status notice and a Members action that acknowledges unread arrivals. Read member IDs are scoped by group and host in browser session storage; names and credentials are not stored there. Existing pending requests alert the host on first visit, while existing approved members form the initial baseline. Guests receive no host notice. Three browser regressions reproduced the missing notification before implementation and passed after the change; coverage includes approval-required and direct joins, failed background refresh, read acknowledgement, navigation and arrivals while Members is open. The complete isolated browser suite passed 29 tests, with the two opt-in production audits skipped. Mocked captures for both approval settings at 1440, 390 and 320px showed no document or group-panel horizontal overflow or browser errors. This feature remains local and has not been pushed or deployed. No service, database, credential or provider changes are included.

## Automatic voice language and appearance (local review)

The owner requested automatic spoken-language detection, spoken replies enabled on mic use, and a remembered light/dark control. Browser speech recognition requires a preset language, so AI assistance replaced its language dropdown with short MediaRecorder clips transcribed by the existing Gemini model. A new authenticated endpoint bounds audio bytes, rejects cross-origin browser requests and unsupported types, uses the existing durable rate-limit store, applies timeouts and redacts provider failures. The app does not retain audio. Every mic start enables read-aloud without replaying old answers; reply language selects a matching installed browser voice. Silence or another tap finishes capture, and navigation or changing chats releases microphone tracks and cancels pending transcription. The theme toggle uses shared colour tokens across workspace, commerce drawers and public/auth pages, preserving the brand and photographs. Two new browser regressions were observed failing against the old build before implementation. Local CI passed 156 tests with five opt-in tests skipped; the isolated browser suite passed 32 checks with the two production audits skipped. The rendered matrix covered 40 light/dark page states at 1440, 768, 390 and 320px without document overflow or browser errors. Real Gemini checks passed generated English and Hinglish WAVs and a Chrome-recorded WebM fixture; sanitized results and their generated-audio provenance are in [the local report](./eval-results/voice-ui-local/live-transcription.json). The static UI audit's existing developer endpoint reference and essential cart quantity/remove controls were reviewed as intentional. Human microphone input, physical-device playback and Safari remain unverified. These changes have not been pushed or deployed; billing, credentials, schema and existing commerce/MCP contracts remain unchanged.

## Voice, theme and notification production release

The owner authorized push, deployment and another production audit. AI assistance reviewed the staged release across four cleanup angles, removed an unused mock option and prevented unchanged member read-state writes on every poll. A proposed generic rate-limit extraction was deferred because it would expand this release into auth refactoring; the existing durable limiter and evaluator bucket contract were retained. Final CI and browser checks passed before application source a9346ef was committed and pushed with both identities set to neutrinos. Vercel deployment and GitHub CI succeeded. Hosted UI passed 32 checks; separate live audits passed all 12 MCP tools and 11 adversarial scenarios, with eight additional agent safety checks and two deterministic guards. Live checks verified saved appearance and both group join-notification modes. A temporary feature wrapper first used an incorrect restaurant response property and was corrected without application changes. English/Hinglish audio uploads passed, but a browser draft wait and a subsequent Hinglish 503 failed; all are retained. A diagnostic recording and the final focused production recording-to-Gemini-to-read-aloud flow passed. Speech dispatch was observed with audible playback suppressed; physical devices remain unverified. Each run cleaned only its exact fresh test accounts and simulated records. [Sanitized release evidence](./eval-results/voice-theme-release-2026-12-26/README.md) distinguishes successful follow-ups from the original failures. No new credentials, billing, schema changes or full 40-intent evaluation were included.

## Voice timeout and 503 recovery (local follow-up)

The owner requested reliable recovery from the observed voice failures. AI assistance inspected the installed SDK's retry/error contracts and reproduced a temporary 503 leaving the draft unchanged, plus timeout and permanent-error misclassification, in failing regressions. The historical production cause remains unverified; new baseline English/Hinglish service probes both succeeded. The browser now owns one abortable retry with identical audio bytes and a 40-second upload deadline, leaving margin outside the 25-second model deadline. A failed transient result retains one in-memory clip for manual retry; cancellation, navigation and chat changes clear it. Permission waits are cancellable, late streams are released, and successful recovery appends once without sending a message. API responses distinguish temporary, timeout, quota and permanent failures, with safe metadata-only diagnostics instead of raw provider content. Local CI passed 177 tests; Chrome passed 38 browser checks, with opt-in live audits skipped. Four small-screen light/dark cases showed no overflow or browser errors. Native Chrome generated English and Hinglish speech each recovered from a deliberately injected 503 using one real Gemini call on retry; authentication/catalogue responses in that local UI check were mocked. [Evidence](./eval-results/voice-reliability-local/README.md) labels those boundaries. This paragraph records pre-release local verification; the deployment follow-up below supersedes its local status. Existing production records, credentials, billing and schema were unchanged during those local checks. Physical microphone/speaker playback and provider availability remain unverified.

## Voice recovery production release

The owner authorized push, deployment and production verification. Four cleanup reviews led to shared transcript limits, one derived waiting state and immediate clip disposal on permanent errors; combining all error state was deferred to keep the change focused. Application source `9092e0d` was pushed with author and committer neutrinos, linked to NeuTriNos0911. Vercel and GitHub CI succeeded. Local CI passed 177 tests, and local and hosted Chrome each passed 38 browser checks. Both live app/MCP audits passed all 12 tools and 11 adversarial scenarios; eight extra live safety checks and two deterministic guards also passed. Native Chrome recordings of generated English and Hinglish each recovered from an injected first-upload 503, reusing identical bytes through the authenticated production endpoint and real Gemini. The draft remained editable and no automatic Send occurred. After Send, the English reply dispatched for speech while cart and orders stayed empty. Audible playback was suppressed. Each run cleaned its exact fresh test accounts and simulated records. One premature local browser launch lacked a finished build; the subsequent full suite passed. [Sanitized release evidence](./eval-results/voice-recovery-release-2026-12-26/README.md) preserves the boundaries and historical failures. Physical devices and the existing owner confirmations remain unverified; no full 40-intent rerun, credential, billing, dependency or schema change was made.

## Food-focused public landing page (local review)

The owner requested a stronger food-ordering identity before a final submission review. AI assistance used the installed frontend design guidance, retained the existing brand and fonts, and rebuilt the public landing page around a city and dish search, cuisine photography, Genie suggestions and shared ordering. The earlier pale feature section lost contrast in dark mode; scoped theme colours replace that inversion. A licensed biryani photograph adds variety, with attribution in the page and image-credits document. A native GET form carries the city, search and selected cuisine into discovery and through existing sign-in continuation, without adding a client-state framework or bypassing eligibility checks. The new browser regression first failed on the previous page. Two test-harness issues, an ambiguous label and incomplete signed-out API mocking, were corrected. The existing browser suite and the new search workflow then passed. Generated captures cover light/dark desktop, 390px and 320px layouts with decoded images, no horizontal overflow and no browser errors. Keyboard entry, theme persistence, mobile navigation and footer disclosures were exercised. This paragraph records local verification before the approved production release below. Those local changes did not alter credentials, billing, the database or order services.

## Food discovery frontend production release

The owner approved the frontend and authorized push, deployment and production checks. Four cleanup reviews aligned responsive image sizes with the cuisine grid and removed a duplicate CSS declaration. A shared navigation styling hook was deferred to avoid broader component refactoring. Source `548036e` was committed and pushed with author and committer neutrinos, both linked by GitHub to NeuTriNos0911. Vercel deployed it successfully and GitHub CI passed. Local CI passed 177 tests; local and hosted Chrome each passed 39 browser checks. Both live app/MCP audits passed all 12 tools and 11 adversarial scenarios, with eight additional safety checks and two deterministic guards. Five real landing-flow checks verified email sign-in continuation, selected-city search and cuisine submission, and unchanged empty carts/orders. Four public interaction checks and six visually inspected light/dark captures at 1440px, 390px and 320px passed. English and Hinglish native recordings of generated speech each recovered from an injected first-upload 503 through the real authenticated endpoint and Gemini; English speech dispatch followed Send with audible playback suppressed. All scoped fresh-account and simulated-record cleanups passed. [Release evidence](./eval-results/frontend-release-2026-12-26/README.md) distinguishes mocked responses, real services and unverified physical devices. No full 40-intent rerun, credential, billing, dependency or schema change was included.

## Workspace header spacing and release

The owner requested more space between theme, city and cart controls. The update increases header padding and action gaps, aligns the theme and cart at 44px, and gives the city a location icon and padded profile link. It retains the existing city visibility breakpoint and drawer/navigation behaviour. Local CI passed 177 tests with five opt-in tests skipped. Chrome passed all 39 browser regressions with two production-only audits skipped. Six local light/dark captures at 1440px, 390px and 320px confirmed spacing and no overflow or browser errors; cart dismissal and city navigation used mocked account APIs in that local review.

The owner approved push as neutrinos, deployment and production checks. Four cleanup reviews found no changes needed. Source `6d72da1` was pushed with both author and committer neutrinos, linked by GitHub to NeuTriNos0911. Vercel and GitHub CI succeeded. Hosted UI passed 39 checks with mocked APIs; both live app/MCP audits passed all 12 tools and 11 adversarial scenarios. Ten header cases used real authenticated services across five widths and both themes; they verified control sizes/gaps, cart Escape dismissal, draft retention and desktop city navigation. Six full production captures were visually inspected. Eight additional safety checks, two deterministic guards, and English/Hinglish voice recovery through the real endpoint and Gemini passed. English speech dispatch followed Send with audible playback suppressed. All scoped fresh test data was cleaned up. [Release evidence](./eval-results/header-release-2026-12-26/README.md) distinguishes live services, mocked APIs and physical-device limits. No full 40-intent rerun, credentials, billing, schema or dependency changes were included.

## Final submission documentation correction

The owner authorized documentation fixes, push as neutrinos, deployment and final checks. AI assistance aligned the authentication diagram and context type with the verified HS256 JWT implementation; corrected voice capture, Gemini transcription and browser playback descriptions; clarified the shared in-process/remote MCP transport; updated the verified model and M3 evidence; and replaced the outdated Google Testing-mode claim with the basic-identity-scope exception and explicit login limits. Repository eligibility was checked against the organizer's brief-ready email and public GitHub creation metadata. The private email and credentials were not added to the repository. Historical evaluation results, owner-only confirmations and physical-device limits remain explicit. This change updates documentation only.
