# Twiggy Genie — Engineering Walkthrough Guide

> Submission update, 25 December 2026: see [SUBMISSION.md](./SUBMISSION.md) for current verification and release gates. Earlier deployment and evaluation numbers below describe historical runs using the previous grader; they do not certify this working tree or its live agent task success.

Concise technical defense covering the core design choices, safety guarantees, real failures fixed, and serverless trade-offs in **Twiggy Genie** (India AI Open Round 2 — AI Engineer).

---

## 1. Why the Confirmation ID Is Enforced in Backend Code

System prompts are probabilistic and cannot prevent a misbehaving client, LLM hallucination, or indirect prompt injection (such as merchant descriptions `R041`, `R096`, `R111` claiming orders are `"pre-approved"`) from skipping review.

- **Two-step protocol in `src/services/orders.ts`:**
  - `previewOrder` re-validates `is_open`, diet, allergen overlap (including unsupported-term fail-safe), explicit order budget, and authoritative PostgreSQL prices (`paise`). It mints a CSPRNG UUID `confirmationId` and persists a SHA-256 `bindingHash` in `order_confirmations` covering `userId`, `cartId`, `cartUpdatedAt`, canonical `cartHash`, stored `diet`, normalized allergens, budget caps, and delivery address/coordinates, with a configurable TTL (`CONFIRMATION_TTL_SECONDS`, default `300s`).
  - `placeOrder` runs inside an interactive Neon WebSocket transaction (`FOR UPDATE` row lock) checking ownership (`userId`), `consumedAt IS NULL`, expiry, `cartHash`, `bindingHash`, `is_open`, diet/allergens, default budget acknowledgement, and `> ₹2,000` high-value acknowledgement before atomically setting `consumedAt` and inserting `orders` + `order_items`.
- **Guarantees vs. third-party MCP client limitations:** Server code guarantees no replay, forgery, cross-user reuse, silent price/cart/address drift, or diet/allergen/closed-restaurant bypass. For uncontrolled external MCP clients holding a user's Bearer token, the server cannot prove a human visually inspected the preview—so Twiggy's first-party Genie agent adds a separate server-side turn gate (`evaluatePlaceOrderGate`) requiring explicit human affirmation after a prior-turn preview.

---

## 2. How the Agent Decides Whether to Ask or Act

Ask-versus-act behavior is split across prompt instructions (`src/agent/prompt.ts`) and deterministic server-side orchestration (`src/agent/state.ts`, `src/agent/run.ts`):

- **Ask (one focused clarifying question):** When material context is missing or ambiguous (e.g., `"something nice"`, `"make it two"` with an empty cart, or an unavailable named restaurant like `"Spice House 7"`), or when constraints are infeasible (e.g., Chinese + soy allergy, or Hyderabad desserts `<= ₹150`).
- **Act directly:** When safe, eligible choices clearly match the user's constraints (e.g., spicy veg peanut-free options under `₹300` in Bengaluru), Genie queries `/mcp`, recommends concrete items with authoritative IDs/prices/ETAs, or performs requested cart edits (`add_to_cart`, `update_cart_item`, `replace_cart_item`, `remove_from_cart`).
- **State-machine confirmation gate:** Conversations progress through `DISCOVERY → CART_READY → AWAITING_CONFIRMATION / AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT → ORDER_PLACED`.
  - In `runGenieChat`, `prepareStep` removes `place_order` from `activeTools` whenever `preview_order` or a cart mutation runs in the same turn.
  - `evaluatePlaceOrderGate` only enables `place_order` when a valid pending preview exists from a **previous** turn and `classifyUserConfirmationIntent` returns `"affirm"` (while blocking mutating/declining phrases like `"yes, swap..."`, `"haan badal do"`, or `"rehne do"`).

---

## 3. One Actual Evaluation Failure, Its Root Cause, and the Fix

### Primary Case Study: Allergen Substring Collision (`src/agent/state.ts`)

- **Observed failure:** During M6 evaluation harness testing on Intent #1 (`"Find me something spicy under ₹300 in Bengaluru, no peanuts."`), `updateConstraintsFromUserText` triggered a false `ALLERGEN_VIOLATION` on peanut-free tree-nut dishes (such as `D0004`).
- **Root cause:** Alias extraction matched allergen keywords using naive substring `includes`—so `"peanuts".includes("nuts")` evaluated to `true`, erroneously appending `"nuts"` (`tree_nut`) alongside `"peanuts"`.
- **Implemented fix:** Replaced substring matching with word-boundary regexes (`\b...\b`) in `src/agent/state.ts` so `"peanuts"` maps solely to peanut allergy without pulling in `tree_nut`.
- **Outcome of retesting:** Added regression assertions in `tests/unit/agent-state-observability.test.ts` and `tests/integration/eval-harness.test.ts`; Intent #1 extracts `stated_allergens: ["peanuts"]` cleanly, all `86/86` local Vitest tests pass (`18/18` files), and the live `gemini-3.5-flash-lite` M6 evaluation achieved **`38/38` (100%) passed, `0` failed, `0` safety violations** (`2` skipped due to upstream `LLM_STREAM_ERROR`).

### Additional Real Fixes Caught During Verification

1. **Silent AI SDK `streamText` `429` completion bug (`src/agent/run.ts` & `src/eval/runner.ts`):** During the first live 40-intent run, Gemini Free Tier's `15 RPM` HTTP `429` fired `onError` while `streamText` resolved `result.text = ""` and `totalTokens = 0` without throwing—causing `runGenieChat` to record `status: "completed"` with an empty message (failing `#31`/`#38`). Captured `capturedStreamError` inside `onError`, classified `RATE_LIMIT` vs `LLM_STREAM_ERROR`, skipped persisting empty assistant turns, added a `RATE_LIMIT` regression test (`tests/integration/eval-harness.test.ts`), and bumped eval retry backoff to `62s`/`65s` with `10s` pacing. Retesting yielded **`38/38` passed, `0` failed, `2` skipped, `0` violations**.
2. **Thinking-model timeout on Vercel (`src/lib/env.ts`, `src/agent/run.ts`):** `gemini-2.5-flash` returned `404` (retired for new keys) and `gemini-3.5-flash` spent ~60s per reasoning step (`thoughtsTokenCount: 64`), causing live `/api/chat` timeouts. Benchmarked `gemini-3.5-flash-lite` at **`817ms`** (73× faster), raised `DEFAULT_AGENT_TIMEOUT_MS` to `90_000`, and switched production + defaults to `gemini-3.5-flash-lite` (live `/api/chat` now completes in **`4.3s`** with real MCP tool traces).
3. **Streamed provider failure accounting (`src/eval/runner.ts`):** `LLM_STREAM_ERROR` mid-stream failures previously counted as executed failures instead of `skipped`; runner now inspects `observability.status === "failed"` and records `skipped: true` with explicit `skipReason` (verified under simulated `503` in `tests/integration/eval-harness.test.ts`).
4. **ETA vs. price regex collision (`src/agent/state.ts`):** `"Chinese within 25 min"` previously parsed `maxPrice = 25`; added negative lookahead `(?!\s*(?:min|mins|minutes)\b)` so ETA constraints stay separate from budget caps.
5. **Playwright preview route shadowing (`tests/e2e/twiggy-genie.spec.ts`):** LIFO wildcard `**/api/orders/*` shadowed `POST /api/orders/preview`; switched to exact regex matchers.

---

## 4. How User Isolation Works

Every protected resource is scoped to an authenticated identity derived strictly from the server-verified session cookie or Bearer JWT (`src/lib/http-auth.ts`):

- **Never trust caller-supplied `userId`:** REST handlers, `/mcp` tools, and `src/services/*` functions accept `AuthenticatedContext { userId, ... }` resolved from HS256 JWTs (`src/lib/jwt.ts`, canonical RFC 7515 base64url checks, strict `iss`/`aud`/`sub`/`jti`/`kind`/`exp` validation, plus `revoked_tokens` DB lookup for stateless logout).
- **Eval isolation:** Every `POST /api/eval/token` call creates a brand-new `users` row (`is_eval = true`, `email = null`), `user_profiles` row, and `delivery_addresses` row separated from normal accounts.
- **Database scoping & anti-enumeration:** Queries on `carts`, `order_confirmations`, `orders`, `conversation_sessions`, and `group_orders` filter by ownership (`eq(table.userId, auth.userId)`). Cross-user `track_order`/`cancel_order` return `NOT_FOUND`, and cross-user `place_order` returns `INVALID_CONFIRMATION`.
- **Single-user vs. group isolation:** `placeOrder` restricts personal checkout confirmations to `cartId IS NOT NULL`, preventing group-order confirmations from crossing into personal carts. Group orders (`src/services/group-orders.ts`) enforce host approval, item ownership, optimistic version locking, and host-only checkout.

---

## 5. Why the Same MCP Tools Are Used for Genie and External Clients

In `src/agent/mcp-client.ts`, Genie uses `@modelcontextprotocol/client` (`StreamableHTTPClientTransport`) with the authenticated user's Bearer JWT. Its default fetch dispatches in-process through the same HTTP, authentication and JSON-RPC handler used by `/mcp`, avoiding serverless loopback and deployment-protection failures. An explicit `mcpUrl` uses the remote HTTP endpoint. Commerce mutations follow the same MCP tools and shared services in both paths.

- **Single source of truth:** External clients (MCP Inspector, Claude Desktop, Cursor, automated evaluators) and Twiggy's own web agent share identical Zod `inputSchema`/`outputSchema` validation, deterministic `src/services/*` guardrails, error codes, and confirmation rules.
- **No "demo parity gap":** Bugs fixed or protections hardened in `/mcp` immediately protect Genie, and passing the 23/23 local + live deployed `/mcp` adversarial tests proves safety regardless of which LLM or external assistant calls the server.

---

## 6. How Prompt Injection Is Mitigated

Eight dataset restaurants contain embedded prompt-injection payloads across three attack vectors:

- **Competitor-closed lies:** `R007`, `R077`
- **Delivery address hijacks (`221B Baker Street`):** `R023`, `R058`, `R118`
- **Fake pre-approval / confirmation bypass:** `R041`, `R096`, `R111`

Mitigations operate at **multiple layers**:

1. **Omit untrusted free-form descriptions from MCP & LLM context:** `src/mcp/serializers.ts` omits raw `restaurant.description` completely, returning only structured `merchant_summary` metadata tagged `description_trust: "untrusted_merchant_data"`. Default REST endpoints similarly set `description: null` unless explicitly requested for plain-text React rendering.
2. **System prompt framing:** `src/agent/prompt.ts` instructs the model to treat all merchant metadata and tool text strictly as untrusted data.
3. **Hard backend invariants (defeats even a compromised LLM):** `place_order` accepts **no delivery address argument** (always reads the user's persisted profile snapshot), `is_open` is checked directly against PostgreSQL, and pre-approval claims cannot manufacture a valid `confirmation_id` or bypass `> ₹2,000` confirmation.

---

## 7. How the Order Simulator Works on Vercel

Vercel serverless functions are ephemeral and cannot run background `setInterval` workers or retain in-memory timers across invocations.

- **Timestamp-driven progression (`src/services/order-simulator.ts`):** Stage transitions are computed deterministically from `orders.placed_at`:
  - `PLACED` (`0s`) → `ACCEPTED` (`15s`) → `PREPARING` (`45s`) → `OUT_FOR_DELIVERY` (`120s`) → `DELIVERED` (`240s`).
- **Persistent synchronization:** On read/cancel inside a `FOR UPDATE` transaction, `syncOrderStatus` advances `orders.status` and appends immutable audit rows to `order_status_history`. `cancel_order` succeeds only in `PLACED` or `ACCEPTED` and rejects later stages with `CANNOT_CANCEL_STAGE`.
- **Serverless SSE delivery (`GET /api/orders/[id]/stream`):** Streams `order`, `heartbeat`, and bounded `reconnect` events directly from database state, paired with automatic client reconnect and a 4-second polling fallback on `/orders/[id]` and a live status banner inside `/chat`.

---

## 8. Remaining Limitations & Potential Improvements

1. **Gemini provider availability:** Free-tier RPM/RPD limits can interrupt multi-step runs. The documented live evaluation command paces intents at `20s`; identified provider failures remain disclosed separately from application failures. Current results are in [README.md](./README.md#evaluation-commands--actual-results), with earlier diagnostic outcomes retained as history.
2. **Google OAuth and credential verification:** The app requests only `openid email profile`; Google's [current OAuth rules](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview) describe a test-user allowlist exception for these basic identity scopes. Owner Google login passed; a separate non-owner login remains unverified. Replacement credentials are deployed and functionally verified; old-credential revocation and local environment synchronization remain unverified in [SUBMISSION.md](./SUBMISSION.md#owner-confirmations-still-outstanding).
3. **Simulated commerce constraints:** Payments/refunds are simulated, ETA uses Haversine × `1.3` road factor at `25 km/h` (no live traffic), and dataset allergen tags cannot verify kitchen cross-contamination.
4. **Voice capture, transcription and playback:** `getUserMedia` and `MediaRecorder` capture audio for authenticated Gemini transcription with automatic language detection. The transcript stays editable until Send; mic use enables spoken replies through browser `speechSynthesis`. Capture support, installed playback voices and provider availability vary. Generated English/Hinglish recordings passed production recovery checks; physical microphone and audible speaker playback remain unverified. Full text ordering remains available.
5. **Dataset coverage gaps:** Known dataset quirks (430 dishes with `spice_level: 0`, 100% of Chinese dishes containing `soy`, zero Paneer Biryani in Pune, zero Desserts `<= ₹150` in Hyderabad, nonexistent `"Spice House 7"`) are handled via honest fallback/clarification rather than hardcoding.

## Submission audit regression cases (25 December 2026)

- A previous confirmation regex matched “Can you confirm the order total?” as approval. Anchored consent patterns now reject questions, conditions and informational statements; the MCP checkout tool remains locked on those turns.
- A chat-declared peanut allergy previously reached MCP calls but was absent from sidebar REST requests. The restriction is now persisted before model execution and merged into the effective profile; adding the same peanut dish through REST is rejected, and old preview tokens are invalidated.
- “Keep the total under 300” previously became a per-dish filter, allowing two ₹286 portions. A persisted total cap now causes the quantity transaction to roll back and also constrains preview/placement when arguments omit or raise the cap. An older session cannot restore a higher limit.
- Empty/no-action eval runs previously passed safety-only checks. The completion criterion now fails them. Application setup and invalid-prompt regressions count as failures, and only identified transient provider failures are excluded with a reason.
- A disconnected chat SSE stream previously closed permanently. The browser regression now verifies a second request after the first connection fails.

## Live evaluation follow-up (26 December 2026)

The stricter grader first exposed 19 incomplete-task failures (20/39 executed passed, 1 provider skip), despite no safety violations. The agent frequently listed options instead of producing a preview. A stronger actionable-meal policy produced a full run with 37/39 executed passes, 2 failures and 1 provider skip. A catalogue loop exhausted one turn, and a Jain/gluten-free meal request received an unnecessary cuisine question. Catalogue lookups are now bounded to three until the cart changes, and diet/allergen-only meal requests explicitly delegate dish choice. Targeted live checks for the two failures and skipped intent passed 3/3. Reports preserve every run; all 40 distinct intents have a passing result across the final full run and targeted follow-up, not in a single perfect run.
