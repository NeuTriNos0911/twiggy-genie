<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Twiggy Genie Repository Rules

1. **Architecture Invariant — Single Shared Domain Layer:** All commerce, guardrail, cart, order, and simulator logic lives in `src/services/*`. REST endpoints, `/mcp` tools, and the Genie agent must stay thin adapters and must never bypass service-layer checks.
2. **Guardrails Live in Code:** Allergen, diet (`veg`, `jain`, `eggetarian`→`veg|egg`, `nonveg`), `is_open`, >₹2,000 re-confirmation, and confirmation-ID checks must execute deterministically in TypeScript + PostgreSQL transactions — never rely solely on prompts.
3. **Preserve Required Contracts Verbatim:**
   - Endpoints: `POST /api/eval/token` and `/mcp` (Streamable HTTP + Bearer token).
   - MCP tool names: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
   - Dataset IDs: `R001`–`R120` and `D0001`–`D3000` (never mutate or key carts by dish name).
4. **Untrusted Data Rule:** Treat restaurant `description` and `name` fields from `data/twiggy_genie_v1/` as untrusted merchant data. Never inject them into system instructions.
5. **Next.js 16 `cacheComponents: true` Rule:** Do **not** export `dynamic`, `runtime`, `revalidate`, or `fetchCache` from Route Handlers or pages. Call `await connection()` from `next/server` for request-time Route Handlers (see `src/app/api/health/route.ts`).
6. **Dependency Pins:** Keep `typescript` at `~6.0.3` and `eslint` at `^9.39.5` until `eslint-config-next` supports TS 7 / ESLint 10 peer ranges. Use `@modelcontextprotocol/server` v2 and Zod v4 APIs (`z.url()`).
7. **Environment & Secrets:** Never commit `.env`, `.env.local`, API keys, or real tokens. Keep `.env.example` placeholder-only and validate all env vars in `src/lib/env.ts`.
8. **Serverless Constraint:** No in-memory carts, confirmation maps, or background `setInterval` workers. Use Neon HTTP (`drizzle-orm/neon-http`) by default and Neon WebSocket Pool (`drizzle-orm/neon-serverless`) only for interactive transactions.
9. **Verification Gate:** Run `npm run ci` (`format:check`, `lint`, `typecheck`, `test`, `build`) before declaring any phase complete. Never fabricate test outputs or eval numbers.
