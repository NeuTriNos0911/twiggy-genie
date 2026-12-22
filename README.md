# Twiggy Genie

Authenticated remote **Model Context Protocol (MCP)** server, serverless **Twiggy Commerce API**, deterministic safety guardrails, and **Genie AI** ordering assistant — built for the **India AI Open Round 2 (AI Engineer)** assignment.

> **Current Status:** **Phase 4 Complete (Genie AI Agent, Confirmation Gate & Web Experience).**
> Genie (`/chat` + `POST /api/chat`) consumes the authenticated `/mcp` Streamable HTTP tools via `@modelcontextprotocol/client` and Vercel AI SDK v7 (`google`, `groq`, `openai`, `openrouter`), enforcing a server-side state machine (`DISCOVERY → CART_READY → AWAITING_CONFIRMATION / AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT → ORDER_PLACED`), redacted observability telemetry, and `/login`, `/signup`, `/profile`, `/chat` web views. Reproducible M6 evaluations follow in Phase 5 per [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md).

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

_Pending Phase 5 implementation — no evaluation runs have been executed in Phase 0._
Once Phase 5 completes, reproducible results (task success rate, constraint violations, average tool calls, P50/P95 latency, and estimated cost across ≥25 intents) will be published here.
