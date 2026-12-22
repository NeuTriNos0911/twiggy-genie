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

## Evaluation Results (M6)

- **Adversarial `/mcp` Hidden-Test Suite ([`eval-results/latest-report.md`](./eval-results/latest-report.md)):** **15/15 (100%)** verified via `npm run eval -- adversarial` against PGlite PostgreSQL (`120` restaurants, `3,000` dishes) and `@modelcontextprotocol/client` over `/mcp`.
- **Playwright Browser E2E (`tests/e2e/twiggy-genie.spec.ts`):** **5/5** passed in headless Google Chrome against `next start` (landing/health/unauthenticated redirect, signup + login + profile address update, `/discover` -> cart `+`/`−` edits -> `/chat` `"Your Usual"` & preview with redacted tool trace -> explicit `OrderConfirmationCard` -> live `/orders/[id]` tracker + cancel, `> ₹2,000` high-value checkbox gate, and mobile `390x844` responsive cart drawer + `503` provider `Retry` flow).
- **Live Order Tracking SSE & Preference Memory (`tests/integration/order-stream.test.ts`, `tests/integration/preferences-bonus.test.ts`):** Verified `GET /api/orders/[id]/stream` (`401` unauth, `404` cross-user, `200 text/event-stream`) and `GET /api/profile/preferences` (`401`/`403` isolation, cancelled-order exclusion, dynamic diet/allergen revalidation) against PGlite PostgreSQL (**15/15 Vitest files, 77/77 tests passed**).
- **Live 40-Intent LLM Run (`npm run eval -- live`):** `0/0` executed so far because no external LLM API key (`GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`) is configured in the environment. Run `npm run eval -- live` after setting a provider key to publish measured task success, latency (`P50`/`P95`), token usage, and USD cost without fabricated metrics.

---

## Web Application Routes

| Route               | Purpose                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `/`                 | Twiggy Genie warm cream/orange showcase (`AppNav`), CTAs, and interactive architecture overview                    |
| `/login`, `/signup` | Session cookie + JWT Bearer authentication flows                                                                   |
| `/profile`          | Name, city, delivery address, coordinates, dietary policy, allergens, and default budget settings                  |
| `/discover`         | Restaurant & dish search with cuisine/budget/spice/open filters, pagination, `+ Add` cart & single-restaurant swap |
| `/chat`             | Desktop 3-column / mobile drawer workspace: history, starter prompts, redacted MCP traces, cards, live cart        |
| `/orders`           | Order history with lifecycle badges, cancellation for `PLACED`/`ACCEPTED`, and links to live tracking              |
| `/orders/[id]`      | Live order tracker subscribing to `GET /api/orders/[id]/stream` (SSE) with reconnect & 4s polling fallback         |
