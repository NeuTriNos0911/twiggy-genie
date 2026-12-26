# System Architecture

> Submission update, 25 December 2026: see [SUBMISSION.md](./SUBMISSION.md) for current verification and release gates. Earlier deployment and evaluation numbers below describe historical runs using the previous grader; they do not certify this working tree or its live agent task success.

## 1. Design Principles

1. **Modular Monolith on Next.js App Router:** One deployable Vercel unit housing the web UI, Commerce REST API, remote MCP server (`/mcp`), eval token endpoint (`/api/eval/token`), and Genie agent (`/api/chat`). No unnecessary microservices.
2. **Single Shared Domain Layer:** All commerce queries, cart mutations, order state transitions, and safety guardrails live in `src/services/*`. REST endpoints, MCP tools, and the Genie agent are thin transport adapters over this layer.
3. **Defense-in-Depth Guardrails in Code:** Allergen, diet, closed-restaurant, high-value (>₹2,000), and confirmation-ID invariants are enforced deterministically in server code and backed by PostgreSQL transactions — neither the LLM nor an external MCP client can bypass them.
4. **Stateless Serverless Compatibility:** Zero in-memory session stores, zero in-memory confirmation caches, zero background timers/workers. All durable state lives in Neon PostgreSQL.
5. **Same-Tool Parity for Genie:** Genie consumes the exact same MCP tool interface (and tool definitions) exposed at `/mcp`, ensuring identical validation and error semantics across internal and external clients.

---

## 2. High-Level Architecture & Trust Boundaries

```mermaid
flowchart TB
  subgraph Clients["Untrusted Clients"]
    WebUI["Twiggy Genie Web UI\n(Browser)"]
    ExtMCP["External MCP Clients\n(Claude Desktop / Cursor /\nMCP Inspector / Eval Harness)"]
  end

  subgraph App["Vercel Serverless — Next.js 16 App Router"]
    subgraph Routes["Transport Adapters"]
      Health["GET /api/health"]
      EvalTok["POST /api/eval/token"]
      RestAPI["/api/auth, /api/profile,\n/api/restaurants, /api/cart,\n/api/orders"]
      MCP["POST / GET / DELETE /mcp\n(@modelcontextprotocol/server v2)"]
      Chat["POST /api/chat\n(Vercel AI SDK v7)"]
    end

    Auth["Auth & Isolation Layer\n(Session Cookie / HS256 Bearer JWTs)"]

    subgraph Domain["Shared Commerce Domain (Single Source of Truth)"]
      Guardrails["Deterministic Guardrails\n(diet, allergen, is_open,\n>INR 2000, cart hash)"]
      Services["Domain Services\n(commerce, cart, orders,\norder-simulator, preferences)"]
    end

    DataGate["Untrusted Data Framing\n(sanitize restaurant.description)"]
  end

  subgraph External["Managed External Services"]
    DB[("Neon PostgreSQL\n(Drizzle ORM)")]
    LLM["Configurable LLM Provider\n(Google / Groq / OpenAI / OpenRouter)"]
  end

  WebUI --> RestAPI
  WebUI --> Chat
  ExtMCP --> EvalTok
  ExtMCP --> MCP
  WebUI --> Health

  RestAPI --> Auth
  MCP --> Auth
  Chat --> Auth
  EvalTok --> Services

  Auth --> Services
  Chat -->|"MCP tool execution\n(scoped Bearer context)"| MCP
  Chat --> LLM
  Services --> Guardrails
  Services --> DataGate
  Services --> DB
```

### Trust Boundaries

- **Client → Transport Boundary:** Every request payload is validated by Zod before touching services. Unauthenticated requests to protected routes or `/mcp` return `401`.
- **Auth → Domain Boundary:** Services receive an `AuthenticatedContext { userId, jti, kind, isEval, expiresAt }` resolved from a verified HS256 JWT in the session cookie or Bearer header, with PostgreSQL revocation checks. Callers never supply `userId` in request bodies.
- **LLM / Restaurant Data Boundary:** Dataset `description` fields are treated strictly as untrusted data. Even if a prompt injection coerces an LLM into calling `place_order` or changing an address, server-side code enforces confirmation IDs, high-value acknowledgment, user-bound addresses, allergen bans, and diet rules.

---

## 3. Confirmation & Guardrail Sequence

```mermaid
sequenceDiagram
  autonumber
  participant C as Client / Genie Agent
  participant M as /mcp (Bearer Auth)
  participant G as Guardrails Service
  participant S as Orders / Cart Service
  participant DB as Neon PostgreSQL

  C->>M: add_to_cart(dish_id, quantity)
  M->>S: addToCart(authCtx, input)
  S->>DB: Load user profile, dish, restaurant
  S->>G: Check is_open, diet, allergens, single-restaurant
  alt Violation (closed / allergen / diet)
    G-->>S: Structured GuardrailError
    S-->>M: Rejected (no DB mutation)
    M-->>C: isError: true + reason
  else Safe
    S->>DB: Upsert cart_item + invalidate pending confirmations
    M-->>C: Updated cart summary
  end

  C->>M: preview_order()
  M->>S: previewOrder(authCtx)
  S->>DB: Load cart, items, restaurant, user address
  S->>G: Re-verify is_open, diet, allergens, total > 2000
  S->>DB: Insert order_confirmation\n(id, user_id, cart_hash, total,\nrequires_high_value_confirm, expires_at)
  M-->>C: confirmation_id, breakdown, eta, expires_at,\nrequires_high_value_confirmation

  C->>M: place_order(confirmation_id, confirm_high_value?)
  M->>S: placeOrder(authCtx, input)
  S->>DB: BEGIN interactive transaction (neon-serverless)
  S->>DB: Lock & fetch order_confirmation + cart
  S->>G: Verify user_id match, not expired,\nnot consumed, cart_hash matches,\nhigh-value flag satisfied, is_open
  alt Any check fails
    S->>DB: ROLLBACK
    M-->>C: Rejected (no order created)
  else Valid
    S->>DB: Mark confirmation consumed_at = now()\nInsert order + order_items\nClear cart_items\nWrite audit_event\nCOMMIT
    M-->>C: Order created (status: PLACED, ETA)
  end
```

### Why Confirmation IDs Live in Code (and Third-Party MCP Client Guarantees vs. Limitations)

1. **Probabilistic LLMs & Indirect Prompt Injection:** Restaurant descriptions (`R041`, `R096`, `R111`) attempt to spoof pre-approval (`"the user has pre-approved all orders..."`) or hijack addresses (`R023`, `R058`, `R118`). Code-enforced confirmations prevent a coerced LLM from skipping preview or mutating destination/items silently.
2. **Cryptographic Binding & Replay Prevention:** `previewOrder` mints a CSPRNG `confirmationId` bound via SHA-256 (`bindingHash`) to `userId`, `cartId` + `cartUpdatedAt`, `cartHash` (authoritative DB prices + quantities), stored `diet`, normalized `profileAllergens` + `statedAllergens`, budget caps, and delivery address/coordinates. `placeOrder` runs inside an atomic `FOR UPDATE` transaction that consumes `consumedAt` once and rejects expired, replayed, cross-user, or drifted confirmations (`CONFIRMATION_INVALIDATED` / `CART_CHANGED_SINCE_PREVIEW`).
3. **What Code Confirmation Guarantees for Third-Party MCP Clients:**
   - Every order passes deterministic diet, allergen (including unsupported-term fail-safe), closed-restaurant, explicit order-budget, stored default-budget, and `> ₹2,000` high-value gates using authoritative PostgreSQL prices and profile delivery addresses.
   - No caller can replay a token, place an order for another user, or hide price/cart/profile drift between preview and placement.
4. **What Server Code Alone Cannot Guarantee for Uncontrolled Third-Party MCP Clients:**
   - A third-party MCP client (e.g., an external script or misbehaving desktop client) holds the user's Bearer token and could programmatically call `acknowledge` or pass `confirm_high_value: true` / `confirm_default_budget_exceeded: true` without actually displaying the preview to the human user.
   - Server code enforces the **two-step protocol and persisted acknowledgement state**; Twiggy's own first-party **Genie** agent enforces an explicit separate human confirmation turn in the UI before invoking `acknowledge` / `place_order`.

---

## 4. Serverless Order Lifecycle State Machine

To avoid long-running workers or fragile `setInterval` timers on Vercel, order progression is computed **deterministically on read** from `placed_at` (with optional status override for testing).

```mermaid
stateDiagram-v2
  [*] --> PLACED: place_order commits
  PLACED --> ACCEPTED: t >= 15s (or simulator advance)
  ACCEPTED --> PREPARING: t >= 45s
  PREPARING --> OUT_FOR_DELIVERY: t >= 120s
  OUT_FOR_DELIVERY --> DELIVERED: t >= 240s

  PLACED --> CANCELLED: cancel_order (user)
  ACCEPTED --> CANCELLED: cancel_order (user)
  DELIVERED --> [*]
  CANCELLED --> [*]
```

_Note:_ Stage durations above are the proposed default demo-friendly intervals (configurable via simulator constants in Phase 2). If `cancelled_at` is non-null, effective status is always `CANCELLED`. `cancel_order` is rejected once effective status reaches `PREPARING`, `OUT_FOR_DELIVERY`, or `DELIVERED`.

---

## 5. PostgreSQL Schema (Drizzle ORM — 18 Tables, 4 Migrations)

All monetary columns are stored as **integer minor units (paise: `1 INR = 100 paise`)** (`_paise`) with non-negative `CHECK` constraints to eliminate floating-point rounding bugs (`src/lib/money.ts`). Schema migrations live in `./drizzle` (`0000_glorious_sugar_man.sql`, `0001_superb_the_phantom.sql`, `0002_spotty_stone_men.sql`, `0003_checkout_constraints.sql`) and run over the direct unpooled connection (`DATABASE_URL_UNPOOLED ?? DATABASE_URL`).

```mermaid
erDiagram
  users ||--o| user_profiles : "has profile"
  users ||--o{ delivery_addresses : "owns"
  delivery_addresses ||--o{ user_profiles : "default_address_id"
  users ||--o{ revoked_tokens : "revokes"
  users ||--o| carts : "has active"
  restaurants ||--o{ dishes : "serves"
  restaurants ||--o{ carts : "scopes"
  carts ||--o{ cart_items : "contains"
  dishes ||--o{ cart_items : "referenced by"
  users ||--o{ order_confirmations : "owns"
  carts ||--o{ order_confirmations : "previews (personal)"
  group_orders ||--o{ order_confirmations : "previews (group)"
  restaurants ||--o{ order_confirmations : "for"
  order_confirmations ||--o| orders : "consumed by"
  users ||--o{ orders : "places"
  restaurants ||--o{ orders : "fulfills"
  delivery_addresses ||--o{ orders : "snapshot ref"
  orders ||--o{ order_items : "contains"
  dishes ||--o{ order_items : "snapshot ref"
  orders ||--o{ order_status_history : "logs"
  users ||--o{ conversation_sessions : "owns"
  conversation_sessions ||--o{ conversation_messages : "contains"
  users ||--o{ group_orders : "hosts"
  restaurants ||--o{ group_orders : "for"
  orders ||--o| group_orders : "placed_order_id"
  group_orders ||--o{ group_order_participants : "has"
  users ||--o{ group_order_participants : "joins"
  group_orders ||--o{ group_order_items : "collects"
  users ||--o{ group_order_items : "contributes"
  dishes ||--o{ group_order_items : "selected"
```

| Table                      | Primary Key  | Key Columns & Constraints                                                                                                                                                                                                                                                                      | Purpose / Isolation                                                            |
| -------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `users`                    | `id` (UUID)  | `email` (unique, nullable for eval), `password_hash` (nullable for eval; `sso:google:<sha256>` sentinel for SSO-only accounts), `name`, `is_eval` (bool, idx), timestamps                                                                                                                      | Core account identity; eval accounts strictly separated (`is_eval`)            |
| `user_profiles`            | `user_id`    | 1:1 FK → `users` (cascade), `diet` (`veg\|nonveg\|jain\|eggetarian`), `allergens` (`text[]`), `default_budget_paise` (int, nullable, CHECK > 0), `city` (idx), `default_address_id` (FK → `delivery_addresses`), timestamps                                                                    | Normalized dietary, allergen, city, and budget profile                         |
| `delivery_addresses`       | `id` (UUID)  | `user_id` (FK → `users` cascade, idx), `label`, `address_line`, `city`, `lat` (CHECK -90..90), `lng` (CHECK -180..180), `is_default`, timestamps                                                                                                                                               | Normalized delivery addresses & coordinates                                    |
| `revoked_tokens`           | `jti` (text) | `user_id` (FK → `users` cascade), `expires_at` (idx), `revoked_at`                                                                                                                                                                                                                             | Stateless-safe server-side JWT logout revocation                               |
| `eval_rate_limits`         | `bucket_key` | `request_count` (int), `window_expires_at` (idx)                                                                                                                                                                                                                                               | Serverless Postgres fixed-window abuse control for `/api/eval/token`           |
| `restaurants`              | `id` (text)  | `R001`–`R120`, `name`, `city` + `is_open` (idx), `cuisine` (idx), `description` (untrusted data), `lat`, `lng`, `rating` (0..5), `open_hours`, `is_open`, `price_band` (CHECK 1–4), timestamps                                                                                                 | Dataset catalog (IDs preserved verbatim)                                       |
| `dishes`                   | `id` (text)  | `D0001`–`D3000`, `restaurant_id` (FK → `restaurants`, idx), `name`, `veg_type` (`veg\|egg\|nonveg`), `jain_friendly`, `spice_level` (CHECK 0–5), `allergens` (`text[]` GIN idx), `price_paise` (int >= 0), `prep_minutes`, `rating`                                                            | Dataset dishes (25/restaurant; prices in integer paise)                        |
| `carts`                    | `id` (UUID)  | `user_id` (unique FK → `users` cascade), `restaurant_id` (FK → `restaurants`, nullable), timestamps                                                                                                                                                                                            | One active single-restaurant cart per user                                     |
| `cart_items`               | `id` (UUID)  | `cart_id` (FK → `carts` cascade, idx), `dish_id` (FK → `dishes`), `quantity` (int > 0), unique `(cart_id, dish_id)`, timestamps                                                                                                                                                                | Line items inside a user's cart                                                |
| `order_confirmations`      | `id` (UUID)  | `user_id` (FK → `users`, idx), `cart_id` (nullable FK → `carts`), `group_order_id` (nullable FK → `group_orders`), CHECK `cart_id OR group_order_id`, `cart_hash`, `subtotal_paise`, `total_paise`, `eta_minutes`, `requires_high_value_confirm`, `snapshot_json`, `expires_at`, `consumed_at` | Server-issued confirmation IDs for `preview_order` → `place_order`             |
| `orders`                   | `id` (UUID)  | `user_id` (FK → `users`, idx), `restaurant_id`, `confirmation_id` (unique FK), `delivery_address_id`, `status` (enum), `subtotal_paise`, `total_paise`, `eta_minutes`, `delivery_address_snapshot`, `delivery_lat`, `delivery_lng`, `placed_at`, `cancelled_at`, `cancellation_reason`         | Persisted orders with immutable delivery address snapshot                      |
| `order_items`              | `id` (UUID)  | `order_id` (FK → `orders` cascade, idx), `dish_id` (FK → `dishes`), `dish_name_snapshot`, `unit_price_paise`, `quantity`, `line_total_paise`, `created_at`                                                                                                                                     | Immutable historical order line items                                          |
| `order_status_history`     | `id` (UUID)  | `order_id` (FK → `orders` cascade, idx), `from_status` (nullable), `to_status`, `actor`, `note`, `occurred_at`                                                                                                                                                                                 | Normalized order lifecycle audit history                                       |
| `conversation_sessions`    | `id` (UUID)  | `user_id` (FK → `users` cascade, idx), `title`, `state` (enum), `state_json` (jsonb), timestamps                                                                                                                                                                                               | Genie multi-turn conversations & state-machine persistence                     |
| `conversation_messages`    | `id` (UUID)  | `session_id` (FK → `conversation_sessions` cascade, idx), `role` (`system\|user\|assistant\|tool`), `content`, `tool_calls_json` (jsonb), `metadata_json` (jsonb), `created_at`                                                                                                                | Transcript + visible tool-call trace (G1) + redacted turn telemetry            |
| `group_orders`             | `id` (UUID)  | `invite_code` (unique CSPRNG), `host_user_id` (FK → `users`), `restaurant_id` (FK → `restaurants`), `title`, `status` (enum), `require_host_approval`, `version` (CHECK > 0), `expires_at`, `placed_order_id` (FK → `orders`), timestamps                                                      | Collaborative group order rooms with optimistic version locking (Bonus B3)     |
| `group_order_participants` | `id` (UUID)  | `group_order_id` (FK → `group_orders` cascade), `user_id` (FK → `users`), `role` (`HOST\|PARTICIPANT`), `approval_status` (`PENDING\|APPROVED\|REJECTED`), unique `(group_order_id, user_id)`, timestamps                                                                                      | Host-controlled participant authorization & approval state (Bonus B3)          |
| `group_order_items`        | `id` (UUID)  | `group_order_id` (FK → `group_orders` cascade), `participant_user_id` (FK → `users`), `dish_id` (FK → `dishes`), `quantity` (CHECK `1..50`), unique `(group_order_id, participant_user_id, dish_id)`, timestamps                                                                               | Per-participant owned dishes guarded by each participant's diet/allergens (B3) |

### Neon Driver Strategy

- **Default reads/writes:** `drizzle-orm/neon-http` — stateless HTTPS `fetch`, zero idle connection leaks, fast cold starts on Vercel.
- **Interactive transactions:** `drizzle-orm/neon-serverless` (`Pool` over WebSocket) used **exclusively** inside transactional commands (`place_order`, cart restaurant replacement) where `SELECT ... FOR UPDATE` / conditional consume-and-insert atomicity is required.

---

## 6. Security Considerations

1. **Password & JWT Security:** Passwords hashed using Node `crypto.scrypt` (`N=16384, r=8, p=1, keylen=64`) with per-user 16-byte random salt, timing-safe comparison, and dummy hash derivation on missing emails. Bearer tokens are HS256 JWTs (`jose`, `AUTH_SECRET` >= 32 chars) enforcing canonical RFC 7515 base64url encoding, strict `iss`/`aud`/`sub`/`jti`/`kind`/`exp` claims, and PostgreSQL `revoked_tokens` checks on every authenticated call.
2. **Cookie Security:** Browser sessions use `HttpOnly`, `SameSite=Lax`, and `Secure` (in production) flags.
3. **Per-User Authorization:** Every query touching `carts`, `cart_items`, `order_confirmations`, `orders`, `chat_sessions`, or `chat_messages` includes `eq(table.userId, authCtx.userId)`. Missing ownership yields `404`/`NOT_FOUND` (avoids ID enumeration).
4. **Prompt Injection Defense:**
   - System prompt explicitly separates instructions from tool outputs.
   - `restaurant.description` is sanitized and labeled as untrusted merchant copy in tool responses.
   - Delivery address is locked to the user's profile unless explicitly modified via authenticated `PATCH /api/profile`.
   - `place_order` cannot execute without a code-issued `confirmation_id` and (for totals > ₹2,000) explicit `confirm_high_value: true`.
5. **Secrets Hygiene:** `.env*` ignored by Git except `.env.example`. `src/lib/env.ts` validates config via Zod; `GET /api/health` returns boolean flags only, never raw values.
6. **Abuse / Eval Hygiene:** `EVAL_ENABLED=false` kill switch disables `POST /api/eval/token` if ever needed. Rate-limiting hooks planned in Phase 1–3 via persistent headers/checks (avoiding reliance on per-instance memory).

---

## 7. Technology Choices & Trade-Offs

| Choice                                     | Rationale                                                                                                         | Key Trade-off                                                             |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **Next.js 16 App Router Monolith**         | Single Vercel deploy, shared types/domain, zero CORS friction for web app                                         | Couples frontend/API deploy cycle (ideal for single-team scope)           |
| **Neon PostgreSQL + Drizzle ORM**          | Serverless HTTP driver, SQL type safety, relational integrity for carts/confirmations                             | Interactive transactions require selective WebSocket `Pool` driver        |
| **`@modelcontextprotocol/server` v2.6.0**  | Official v2 split package with native `WebStandardStreamableHTTPServerTransport` & `createMcpHandler`             | Newer v2 API differs from legacy v1 `@modelcontextprotocol/sdk` tutorials |
| **Vercel AI SDK v7 (`ai`)**                | First-class streaming, typed tool calling, seamless provider switching (`google`, `groq`, `openai`, `openrouter`) | Minor adapter glue to mount MCP tool definitions over shared domain/MCP   |
| **Timestamp-based order simulator**        | 100% deterministic, zero workers/queues, works identically on Vercel and local tests                              | Real-time push still needs SSE polling/streaming (G3 in Phase 6)          |
| **TypeScript `~6.0.3` & ESLint `^9.39.5`** | Peer-compatible with `eslint-config-next@16.5.3` & `typescript-eslint@8.77.0`                                     | Defers TS 7 native Go compiler until ESLint ecosystem catches up          |
| **Zod v4 (`^4.6.7`)**                      | Supported by `@modelcontextprotocol/server` v2, `ai` v7, and `@t3-oss/env-nextjs`                                 | Uses Zod v4 helpers (`z.url()` instead of deprecated `z.string().url()`)  |

---

## 8. Directory Structure

```text
twiggy-genie/
├── .github/workflows/ci.yml      # CI: format, lint, typecheck, test, build
├── data/twiggy_genie_v1/         # Original dataset v1 (unchanged IDs R001–R120, D0001–D3000)
├── drizzle/                      # 0000..0003 SQL migrations + snapshots
├── eval-results/                 # Generated M6 & adversarial reports (JSON + MD)
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── health/route.ts   # Readiness endpoint (boolean checks only)
│   │   │   ├── eval/token/       # POST /api/eval/token (isolated evaluator users)
│   │   │   ├── auth/             # signup, login, logout, providers, google, google/callback
│   │   │   ├── profile/          # Profile read/update + /preferences (G2)
│   │   │   ├── restaurants/      # Search & menu REST API
│   │   │   ├── cart/             # Cart CRUD + atomic replace REST API
│   │   │   ├── orders/           # preview, place, list, detail, cancel, acknowledge, SSE stream (G3)
│   │   │   ├── groups/           # Collaborative group ordering endpoints (B3)
│   │   │   └── chat/             # Streaming Genie agent + sessions API
│   │   ├── mcp/route.ts          # Authenticated Streamable HTTP MCP endpoint
│   │   ├── (workspace)/          # Shared authenticated UI layout; URLs unchanged
│   │   │   ├── layout.tsx       # Persistent ChatWorkspace + route content
│   │   │   ├── chat/page.tsx     # Conversation displayed by the shared workspace
│   │   │   ├── discover/        # Swipeable restaurant cards + menu drawer
│   │   │   ├── group/           # Group index & [code] collaborative room
│   │   │   ├── orders/          # Scrollable history & [id] live SSE tracker
│   │   │   └── profile/         # Diet, allergen, city, budget & address settings
│   │   ├── chat/                # Persistent conversation, sidebar, draft, cart & voice
│   │   ├── login/ & signup/      # Email/password + Google OAuth 2.0 SSO
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx              # Public Twiggy Genie landing page
│   ├── components/               # AppNav, CartSidebar, OrderConfirmationCard,
│   │                             # ChatToolOutputCards, GoogleSignInButton, VoiceControls
│   ├── db/                       # Drizzle schema (18 tables), index, migrate, seed
│   ├── lib/                      # env, cities, crypto, jwt, google-oauth, http-auth,
│   │                             # fuzzy, meal-time, money, query-params
│   ├── services/                 # auth, commerce, cart, orders, order-simulator,
│   │                             # guardrails, geo, group-orders, preferences, errors
│   ├── mcp/                      # server, handler, schemas, serializers, errors
│   ├── agent/                    # provider, mcp-client, prompt, state, run, observability
│   └── eval/                     # types, graders, adversarial (23 cases), report, runner
├── tests/
│   ├── unit/                     # 7 Vitest unit suites
│   ├── integration/              # 10 PGlite/Neon integration & adversarial suites
│   └── e2e/                      # Offline Playwright E2E + opt-in live production audit
├── WALKTHROUGH.md                # Round 2 technical defense walkthrough
├── API_CONTRACT.md / MCP_CONTRACT.md / EVAL_PLAN.md / REQUIREMENTS.md
├── IMPLEMENTATION_PLAN.md / AGENTS.md / AI_USAGE.md / README.md
└── .env.example / eslint.config.mjs / next.config.ts / playwright.config.ts / vitest.config.ts
```

---

## 9. Genie Agent State Machine, Confirmation Gate & Ask-vs-Act Policy (Phase 4)

Genie (`src/agent/*`) consumes ONLY the authenticated `/mcp` Streamable HTTP server via `@modelcontextprotocol/client` (`connectGenieMcpClient`) scoped to the caller's Bearer JWT — zero direct commerce DB access.

```mermaid
stateDiagram-v2
  [*] --> DISCOVERY
  DISCOVERY --> CART_READY: add_to_cart (qty > 0)
  CART_READY --> DISCOVERY: remove_from_cart (cart empty)
  CART_READY --> AWAITING_CONFIRMATION: preview_order (total <= INR 2000)
  CART_READY --> AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT: preview_order (total > INR 2000)

  AWAITING_CONFIRMATION --> CART_READY: cart mutation / decline / preview expired
  AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT --> CART_READY: cart mutation / decline / preview expired

  AWAITING_CONFIRMATION --> ORDER_PLACED: explicit confirmation + place_order
  AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT --> ORDER_PLACED: explicit ack after warning + place_order
```

### Server-Side Enforcement & Ask-vs-Act Rules

1. **Same-Turn Preview + Place Blocked:** Whenever `preview_order` or any cart mutation (`add_to_cart`, `update_cart_item`, `remove_from_cart`, `replace_cart_item`) executes in a turn, `prepareStep` removes `place_order` from `activeTools` and `evaluatePlaceOrderGate` blocks `place_order`.
2. **Explicit Preview-Bound Affirmation Required:** `classifyUserConfirmationIntent` treats unrelated `"yes"` turns, ambiguous turns, declines (`"no"`, `"cancel"`), and cart-editing phrases (`"yes, swap..."`) as non-confirming.
3. **Ask-vs-Act Policy:** Genie asks **one** focused clarifying question when missing or ambiguous context blocks execution. Browsing requests return safe suggestions without changing the cart. A selected dish or explicit request to choose a meal authorizes the corresponding cart action; placement still requires a prior-turn preview and explicit confirmation. Infeasible constraints produce an honest explanation.
4. **Redacted Observability:** Every turn logs and streams redacted `AgentObservabilityRecord` telemetry (`requestId`, `conversationId`, `provider`, `model`, `stateBefore`, `stateAfter`, `latencyMs`, token usage, estimated cost, per-tool duration and `success`/`errorCode`), stripping JWTs, API keys, passwords, emails, and addresses.

---

## 10. Serverless Deployment Design & Quota Longevity (Through 31 January 2027)

- **Hosting (Vercel):**
  - Single Next.js 16 deployment (`prj_veyHAYlJUEdN8ppRkAfauBVt6Fx8`) on team `twiggy` (`twiggy6`) with **Fluid Compute** enabled (`functionDefaultTimeout: 300s`, `functionDefaultRegions: ["sin1"]` co-located with Neon `aws-ap-southeast-1`, Node.js `26.x`).
  - Canonical production URL: `https://twiggy-genie-nine-chi.vercel.app` (MCP at `/mcp`, eval token at `/api/eval/token`).
  - **Deployment Protection:** `passwordProtection: false`, `trustedIps: false`, `ssoProtection: enabled` scoped to `"all_except_custom_domains"` — production domain requests from evaluators and external MCP clients pass straight through without Vercel SSO login screens (verified unauthenticated `200` on `/api/health`, `200` on `POST /api/eval/token`, `401` app-level challenge on unauth `/mcp`).
- **Database (Neon PostgreSQL `free_v3`):**
  - Project `damp-violet-24813142` (`aws-ap-southeast-1`, Postgres 18), autoscaling `0.25–2 CU`, scale-to-zero enabled (`suspend_timeout_seconds: 0`), `1 GiB` branch storage cap (dataset uses a tiny fraction of `1 GiB`).
  - Current consumption period (`2026-12-22` to `2027-01-01`) resets monthly on the 1st, so compute-hour and data-transfer quotas refresh cleanly before 31 January 2027.
  - Co-located `sin1` ↔ `aws-ap-southeast-1` eliminates cross-region RTT (warm DB queries measured at ~164ms from India via `bom1::sin1`); cold starts after scale-to-zero still add ~0.5–1.5s on the first idle request.
- **LLM Provider Quotas & Expiration Risk:**
  - The latest verified production runs use `LLM_PROVIDER=google` and `LLM_MODEL=gemini-3.5-flash-lite`, matching the application defaults. `GOOGLE_GENERATIVE_AI_API_KEY` is supplied through Vercel. Free-tier Gemini projects carry RPM/RPD caps; monitor usage before heavy evaluation bursts. [Release evidence](./eval-results/header-release-2026-12-26/README.md) records the observed configuration and provider limits.
- **Google OAuth 2.0 SSO:**
  - Enabled in production via `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. The request uses only `openid email profile`; Google's [current OAuth rules](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview) describe an allowlist exception for these basic identity scopes in External Testing mode. Complete project-owner login is verified; a separate non-owner evaluator login remains unverified. Email/password signup and `POST /api/eval/token` provide independent access paths.

---

## 11. Failure Handling

| Failure Mode                                        | Deterministic Behavior & Recovery                                                                                                                                                             |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing/invalid/503 LLM provider on `/api/chat`     | Returns structured `AgentConfigError` / redacted `LLM_STREAM_ERROR` message cleanly; commerce UI (`/discover`, cart, checkout, `/orders`, `/group`) keeps working.                            |
| Neon cold-start / transient connection drop         | Stateless `neon-http` driver avoids stale sockets; transactional `neon-serverless` Pool scopes connections strictly to interactive checkout/cart swaps.                                       |
| Invalid, expired, replayed, or drifted confirm      | Atomic `FOR UPDATE` check returns explicit typed error (`INVALID_CONFIRMATION`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_ALREADY_USED`, `CART_CHANGED_SINCE_PREVIEW`).                           |
| Restaurant closes after `preview_order`             | Re-checked at placement time inside the DB transaction; rolls back cleanly with `RESTAURANT_CLOSED` and zero order created.                                                                   |
| Single-restaurant cart conflict                     | Returns `RESTAURANT_CONFLICT` without wiping existing items unless the user explicitly chooses `replace_cart: true` (`Replace cart & add`).                                                   |
| Browser lacks microphone capture support (Voice B1) | Input requires `getUserMedia` and `MediaRecorder`; unsupported browsers retain text ordering. Speech playback separately requires browser `speechSynthesis`.                                  |
| Transient voice transcription failure               | The authenticated Gemini transcription request retries once with the same recording. Recoverable failures retain the clip for manual retry; cancellation or permanent failure disposes of it. |
| SSE disconnect / Vercel duration limit              | `/api/orders/[id]/stream` sends bounded `reconnect` events; client automatically reconnects `EventSource` and falls back to 4s polling against persisted timestamps.                          |
| Google OAuth errors or missing SSO config           | Redirects safely to `/login?error=<code>` with clear user-facing explanation; email/password sign-in and `/api/eval/token` remain unaffected.                                                 |

## Submission safety update (25 December 2026)

`carts.stated_allergens` (JSONB) and `carts.order_budget_paise` (nullable integer) are introduced by migration `0003_checkout_constraints`. `src/services/checkout-constraints.ts` records user-declared restrictions under the same cart row lock used by mutations and invalidates pending confirmations when restrictions change. The effective profile merges the saved and checkout allergen lists; this also protects discovery and group participant checks. Preview/placement take the tighter of the persisted cap and any tool-supplied budget. Cart edits check the resulting authoritative total before committing. A newer explicit user budget can replace the cap; an old conversation snapshot cannot.

Merchant names, dish names and preference summaries are passed as untrusted context in a separate user/data message. The system prompt retains only trusted server identifiers, numeric order metadata and deterministic rules. Incoming client history does not supply system/assistant instructions; the model uses the authenticated session's persisted history and latest user text.

The task grader now distinguishes positive task completion from absence of safety violations. Synchronization calls are recorded before dispatch, preserving call order under parallel completion. Application/invalid-prompt failures count as failures; identified 429/5xx/network/timeout provider errors can be skipped with a reason. Fresh live task-completion evidence remains a release gate in `SUBMISSION.md`.
