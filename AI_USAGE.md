# AI Usage Disclosure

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

## Future Phases (Template)

Append entries for Phases 1–6 noting: tool/model used, scope assisted, manual architectural decisions/overrides, and verification performed.
