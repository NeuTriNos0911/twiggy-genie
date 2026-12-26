# Submission verification and release

Updated 26 December 2026. Live evaluation, migration, release push, deployment and production audits are complete. Owner confirmations are listed below.

The latest application source is `6d72da1`, pushed as `neutrinos` and deployed successfully. The workspace header has more space around theme, city and cart controls, retaining the food discovery homepage and existing ordering flows. GitHub CI, **39/39 hosted UI checks**, **2/2 live app/MCP audits**, **10/10 live header cases**, **8/8 extra safety checks** and **2/2 deterministic guards** passed. MCP coverage includes **12 tools and 11 adversarial scenarios**. Header checks verified cart access, desktop city navigation and draft retention in both themes from 320px to 1440px. English/Hinglish voice recovery and English read-aloud dispatch passed. All scoped fresh test data was cleaned up. See [the current release record](./eval-results/header-release-2026-12-26/README.md). Existing owner confirmations and physical-device audio remain unverified.

## Local verification

Final source verification passed for the workspace header release:

| Check                               | Result                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------- |
| `npm run ci`                        | Passed: formatting, lint, type checking, tests and production build         |
| Vitest                              | 177 passed, 5 opt-in live tests skipped; 24 files passed, 2 files skipped   |
| `npm run test:e2e` (Chrome)         | 39 passed (isolated browser suite); 2 production audits skipped             |
| Deterministic MCP adversarial suite | 23/23 passed; live agent results are listed separately below                |
| Existing-cart upgrade regression    | Passed: additive migration retains cart identity and supplies safe defaults |

Verification commands:

```powershell
npm run ci
$env:PLAYWRIGHT_CHANNEL = 'chrome'
npm run test:e2e
node node_modules/tsx/dist/cli.mjs src/eval/runner.ts adversarial
```

The normal CI command runs formatting, lint, TypeScript, isolated Vitest tests and a production build. GitHub Actions additionally installs Chromium and runs the browser suite with mocked backend responses. Live database and production-audit tests are disabled by default. The deterministic MCP report is [eval-results/latest-report.md](./eval-results/latest-report.md); it does not measure live agent task success. A Git SHA ending in `-dirty` identifies a run against uncommitted local changes.

## Changes prepared

- Migration `drizzle/0003_checkout_constraints.sql` persists declared allergens and the total budget on each user's cart. Chat records restrictions before model execution. REST, MCP, discovery, preference memory and group safety checks see the effective allergen profile. Cart additions, edits and checkout cannot exceed a persisted total cap. New restrictions invalidate pending confirmations.
- Questions and conditional statements cannot authorize an order. Explicit English, Hindi and Hinglish confirmations remain supported. Resuming an older chat cannot raise a newer total cap.
- Merchant history stays in a separate untrusted data message. System instructions contain identifiers, numeric summaries and trusted server state. Model history comes from authenticated persisted messages; client-supplied system/assistant history is ignored.
- Evaluation requires meaningful completion; sending confirmation must result in an order. Application and invalid-prompt errors fail the intent instead of disappearing as skips. Identified transient provider errors remain separately reported. Synchronization tool calls and retries are included in metrics.
- Browser tests match the current landing page and cover automatic chat SSE reconnection. Live Neon tests require explicit shell opt-in.

Allergen exclusions remain in checkout until explicitly changed on the profile page; start a new conversation after changing them. The total cap resets after successful placement or explicit cart clearing. A per-item price request must say `each` or `per dish`; otherwise `under ₹300` is treated as a total limit.

## Live evaluation and database verification

- [Full 40-intent run](./eval-results/live-submission-final/latest-report.md): 37 passed, 2 failed, 1 provider skip, 0 safety violations. Task success on executed intents: 37/39 (94.87%). Mean/P50/P95 latency: 9,991/8,386/26,433 ms; average tool calls: 6.44; recorded-usage cost estimate: $0.457168.
- [Targeted follow-up](./eval-results/live-recheck-2026-12-26/latest-report.md): intents 1, 15 and 37 all passed after the final policy fixes, with 0 skips/violations. Recorded-usage estimate: $0.033711. The two reports cover all 40 distinct intents successfully; no single-run 40/40 claim is made.
- The earlier [diagnostic run](./eval-results/live-submission/latest-report.md) and [two-intent policy check](./eval-results/live-policy-check/latest-report.md) are retained. Total estimated recorded usage across all four runs: $0.792958; main run plus final follow-up: $0.490879. These are configured-rate estimates, not invoices; failed-provider usage can be unavailable.
- Migration 0003 was applied to the intended Neon project `damp-violet-24813142`. Verified 4 migration records, `carts.stated_allergens` (non-null JSONB, default `[]`), nullable integer `carts.order_budget_paise`, and the positive-budget check. Catalogue counts remain 120 restaurants and 3,000 dishes. Both live Neon tests passed and completed cleanup.
- GitHub `main` triggers Vercel automatically, so migration was deliberately applied before the release push. No deployment should run against the old schema.

## Release verification

### Voice, themes and group notifications (26 December 2026)

Source [a9346ef](https://github.com/NeuTriNos0911/twiggy-genie/commit/a9346efa8d840c271f03e216d2c304ef8c899245) has author and committer `neutrinos`. [Vercel deployed it](https://vercel.com/twiggy6/twiggy-genie/Dv1UpacpoCsKPZM2u3NYCY1ao9wG) and [GitHub CI passed](https://github.com/NeuTriNos0911/twiggy-genie/actions/runs/51928869967).

Hosted assets passed 32 browser checks with mocked APIs. Separate live checks passed both app/MCP audits, all eight extra agent safety checks and both deterministic guards. Saved themes, pending-request notifications and direct-join notifications passed against real services. English and Hinglish generated audio each transcribed successfully; a later Hinglish upload returned 503. After an earlier browser draft timeout, a standalone recording and the final native-mic-to-read-aloud flow passed. The final voice suggestion left cart and orders empty. Original failures, generated-audio provenance and scoped cleanup are recorded in [the release report](./eval-results/voice-theme-release-2026-12-26/README.md). No fresh 40-intent evaluation, billing, credential or migration change is included.

### Gemini quota-reset follow-up (26 December 2026)

The scheduled follow-up observed a successful production Gemini smoke response at 08:27 UTC (13:57 IST) against source `153b02b`; the application code remains `a54e757`. No billing or credentials were changed.

- **2/2 live production audits passed**, covering real chat, auth/profile, discovery, personal and group orders, mobile drawers, all **12 MCP tools** and **11 adversarial scenarios**.
- **8/8 additional agent safety checks passed**, including persisted allergy/budget restrictions and an informational confirmation question leaving the order unplaced.
- **2/2 real-provider browser selection flows passed** at 1440px and 390px: browsing did not add anything, a bare dish-name choice and a Hinglish choice each added exactly one D0009 at ₹228 and opened review. Explicit desktop placement, tracking and cancellation passed.
- **2/2 deterministic chat safeguards passed** without model requests. Every run cleaned up its own captured fresh test accounts and orders; owner and older records were outside the cleanup scope.
- [Current evidence and real production screenshots](./eval-results/quota-reset-2026-12-26/README.md) supersede the quota-blocked status of the earlier attempt below. The earlier reports remain preserved. A fresh complete 40-intent evaluation was not repeated; owner confirmations at the end still apply.

### Shared workspace and natural selection release (26 December 2026)

Source [a54e757](https://github.com/NeuTriNos0911/twiggy-genie/commit/a54e75782d89fd180456a6cc65fd74b4f2d1be0f) was pushed to `main` with author and committer `neutrinos`, both linked to `NeuTriNos0911`. Vercel reported a successful [production deployment](https://vercel.com/twiggy6/twiggy-genie/6saGcKdndxwMY8KdMY4WmsroSJzX). GitHub [CI passed](https://github.com/NeuTriNos0911/twiggy-genie/actions/runs/51877806784).

- Local CI: formatting, lint, types, 141 isolated tests and production build passed; five opt-in live tests stayed skipped.
- Deployed UI assets: **26/26** Chrome regressions passed with mocked backend responses, including recommendation selection, review popups, interrupted-reply recovery, shared navigation, swipe controls and mobile overflow.
- Live production MCP audit: **passed**, exercising all **12 tools** and **11 adversarial scenarios**.
- Live browser audit: signup/login, profile persistence, discovery/menu/cart editing, order placement/tracking/cancellation, history and two-user group ordering passed before the real Gemini greeting failed. Later live chat guardrail/mobile steps were not reached.
- Production logs confirmed Gemini `RATE_LIMIT`: **500 requests per day**, with about 6h27m until reset when observed. Provider retries were stopped. No billing or credential settings were changed.
- The separate additional agent safety script completed **0/8** checks because its first Gemini response failed; its single fresh evaluator account was deleted and cleanup verified. The existing browser/MCP audit leaves its own fresh test accounts in the database.
- [Sanitized current release evidence](./eval-results/workspace-ui-release-2026-12-26/production-regressions.json) distinguishes these outcomes. No migration or dependency change was needed. Complete production chat selection and a fresh full 40-intent evaluation remain unverified.

### Google credential replacement and production cutover (26 December 2026)

The owner created and saved replacement values for `GOOGLE_GENERATIVE_AI_API_KEY` and `GOOGLE_CLIENT_SECRET` in Vercel for Production and Preview. The existing OAuth client ID and redirect URIs were retained. Vercel reported a successful [production redeployment](https://vercel.com/twiggy6/twiggy-genie/HSinUrafPHeJHAUqiBZzjg38qYi9) of source `9ac6dd4` after both updates.

- **Live production audits: 2/2 passed**, including live Gemini chat, all 12 MCP tools and 11 adversarial scenarios.
- **Deployed UI regressions: 12/12 passed** using production assets with mocked API responses.
- **Additional live safety checks: 8/8 passed**, including live agent preview and informational-confirmation refusal. Fresh evaluator users created by these eight checks were deleted and cleanup verified.
- **Complete owner Google login: passed.** A fresh production Continue with Google flow selected the project-owner account, returned through the callback and rendered authenticated chat. This verifies the deployed OAuth token exchange; a separate non-owner evaluator login remains unverified.
- Both changed variables were observed with Production and Preview scope. Preview was not separately deployed or tested. Old-credential revocation remains unverified. A local check of credential suffixes found that `.env.local` still contains both original values; it needs synchronization before those credentials are retired. The replacement Gemini key was shown in a chat screenshot; the owner explicitly chose to use that key for this assignment. This records a successful functional cutover, without certifying that credential exposure has been eliminated.
- Fresh local `npm run ci` passed: formatting, lint, type checking, 134 isolated tests and the production build, with two opt-in live database tests skipped. These local checks validate the unchanged application source and updated notes; the live checks above validate the deployed configuration.
- [Sanitized cutover evidence](./eval-results/credential-update-2026-12-26/production-regressions.json) contains no credential values. No application code, schema or dependency changed, and the 40-intent evaluation was not repeated for this configuration update.

### Conversation-first UI release (26 December 2026)

The owner approved the simpler conversation layout and authorized push, deployment and production checks. Source release [c98ac22](https://github.com/NeuTriNos0911/twiggy-genie/commit/c98ac227a0017da9410c217826268e20f89ff215) was pushed to `main` with author and committer `neutrinos`; GitHub links both to `NeuTriNos0911`. No service, schema or dependency changes are part of this UI release, and migration 0003 was not reapplied.

- Vercel reported a successful [deployment](https://vercel.com/twiggy6/twiggy-genie/6u1pxf48SPx8nvTK4AyPgY4W2cst) to the [production app](https://twiggy-genie-nine-chi.vercel.app).
- [Release CI](https://github.com/NeuTriNos0911/twiggy-genie/actions/runs/51862088088) **passed**, including formatting, lint, type checks, 134 isolated tests, production build and 12 browser tests. Two opt-in live database tests and two production-only audits remain disabled in ordinary CI.
- **Live production audits: 2/2 passed.** Auth, profile editing, discovery, cart editing, explicit review/placement, cancellation, tracking/SSE, groups, live chat, voice settings and mobile drawers were exercised. The MCP audit covered all 12 tools and 11 adversarial scenarios. Google OAuth redirect/PKCE was checked; a complete Google account login remains unverified.
- **Deployed UI regressions: 12/12 passed.** These used production UI assets with mocked API responses, including the new on-demand desktop cart and collapsible sidebar, draft retention, modal focus/Escape/backdrop, composing and multiline input, rejected cart edits, high-value confirmation, retry, voice and SSE reconnection.
- **Additional live safety checks: 8/8 passed.** Chat-declared allergies and total caps persisted into REST checks; quantity updates and preview requests could not raise the cap; a live agent produced an order preview; an informational confirmation question placed no order. Fresh evaluator users created by these eight checks were deleted and cleanup verified.
- Hosted Chrome captures with mocked data were inspected at 1920, 1440, 768, 390 and 320px. No document horizontal overflow was observed; Send remained reachable, and the resting composer form measured 133px. Safari/WebKit, physical-phone keyboard behaviour and a full screen-reader audit remain unverified.
- [Sanitized release results](./eval-results/conversation-ui-release-2026-12-26/production-regressions.json) tie these checks to source SHA `c98ac227a0017da9410c217826268e20f89ff215`. The 40-intent live evaluation was not repeated for this UI-only release; the original reports above remain unchanged.

### UI release (26 December 2026)

The owner approved the UI and authorized push, deployment and production checks. UI release [0b6f81d](https://github.com/NeuTriNos0911/twiggy-genie/commit/0b6f81d0b662ef923a941b877a8bce8acc594191) was pushed to `main` with author and committer `neutrinos`, linked to the GitHub account `NeuTriNos0911`.

- Vercel reported a successful [deployment](https://vercel.com/twiggy6/twiggy-genie/5JjckTZwgyQwZjfYDXAdcEZp9B16) to the [production app](https://twiggy-genie-nine-chi.vercel.app).
- [UI release CI](https://github.com/NeuTriNos0911/twiggy-genie/actions/runs/51843902825) **passed**, including formatting, lint, type checks, 134 isolated tests, production build and 11 browser tests. The 2 opt-in live database tests and 2 production-only audits stayed disabled in ordinary CI.
- **Live production audits: 2/2 passed.** Signup/login, profile editing, discovery, cart edits, explicit order review/placement, cancellation, tracking/SSE, group orders, live chat, voice settings and mobile drawers were exercised. The MCP audit exercised all 12 tools and 11 adversarial scenarios.
- **Deployed UI regressions: 11/11 passed.** These loaded production UI assets with mocked API responses, covering drawer focus/Escape/backdrop dismissal, draft retention, composition-safe multiline input, rejected edits, sign-in continuation, high-value confirmation, retry, voice and SSE reconnection. These tests are distinct from the live-backend audits above.
- **Additional live safety checks: 8/8 passed.** Persisted allergies and total budgets were enforced across chat and REST; a live agent preview worked; an informational confirmation question placed no order. The fresh evaluator accounts created for these eight checks were deleted and cleanup verified.
- Sanitized evidence, tied to the UI source SHA: [UI release production results](./eval-results/ui-release-2026-12-26/production-regressions.json). Safari/WebKit, physical-phone keyboard behaviour and a full screen-reader audit remain unverified.

### Earlier safety release

The owner authorized live evaluation, push, migration, deployment and production checks on 25 December 2026. Release [f10beb8](https://github.com/NeuTriNos0911/twiggy-genie/commit/f10beb808f1f2a57aa37f5923d957833d7680842) was pushed to `main` with both author and committer `neutrinos`, using the existing GitHub contribution email for `NeuTriNos0911`. The repository is public.

- [Production app](https://twiggy-genie-nine-chi.vercel.app): Vercel reported a successful [deployment of the release](https://vercel.com/twiggy6/twiggy-genie/9HSctmbwbs1upVi1tqS2dt5hwcCP).
- [GitHub CI](https://github.com/NeuTriNos0911/twiggy-genie/actions/runs/51839075323): **passed**, including formatting, lint, types, 134 isolated tests, production build and 8 browser tests (2 production-only tests skipped).
- Production Chrome audit: **2/2 passed**. This exercised signup/login, profile edits, discovery, cart/checkout, tracking/SSE, cancellation, group ordering, live chat and mobile drawers; it also exercised all 12 MCP tools and 11 adversarial scenarios. Google OAuth redirect and PKCE were checked; a complete Google account login was not performed.
- Additional production regressions: **8/8 passed**, including chat-declared allergies flowing into REST checks, a persisted ₹300 cap rejecting quantity increases and preview cap increases, a live agent preview, and an informational confirmation question leaving the order list empty. Fresh evaluator accounts created for these eight checks were deleted and cleanup verified. Sanitized evidence: [production-regressions.json](./eval-results/production-regressions.json).

No application or test failure remains open from these checks. The live evaluation still retains its original failures and provider skip alongside the successful follow-up; provider reliability is not guaranteed by one audit.

For a future full evaluation, use a new report directory to preserve these results:

```powershell
node node_modules/tsx/dist/cli.mjs src/eval/runner.ts --mode=live --limit 40 --delay-ms=20000 --out eval-results/live-next
```

Production audit (creates isolated test users, carts, groups and simulated orders):

```powershell
$env:PLAYWRIGHT_BASE_URL = 'https://twiggy-genie-nine-chi.vercel.app'
$env:PLAYWRIGHT_LIVE_AUDIT = '1'
$env:PLAYWRIGHT_CHANNEL = 'chrome'
node node_modules/@playwright/test/cli.js test tests/e2e/live-production-audit.spec.ts
```

Direct Neon verification requires `$env:RUN_LIVE_NEON_TESTS = 'true'` before running the live test file. Never enable this flag in ordinary CI.

## Repository eligibility and submission handoff

Eligibility was checked on 26 December 2026 against the organizer's email, **"Round 2 is live. Your brief is ready"**, sent at `2026-12-21T07:49:23Z`, and GitHub repository metadata. The public repository was created at `2026-12-22T09:47:15Z`, after the brief was available. The private email is not included in the repository.

The submission form requires the repository URL, production URL, a three-line project description and the owner's personal authorship/understanding declaration. Submission closes **27 December 2026 at 11:59 PM IST**. The organizer also requires a **20-minute AI walkthrough**: its link arrives within 24 hours of submission, with 48 hours to complete it. Submission and the walkthrough remain owner actions.

## Owner confirmations still outstanding

- Replacement Google API/OAuth values are deployed and functionally verified. Old-credential revocation needs confirmation. Local `.env.local` still uses both original values and needs synchronization before their retirement. The owner accepted using the replacement Gemini key after its value appeared in a chat screenshot.
- Complete Google login is verified for the project owner; a separate non-owner evaluator login is still unverified. The app requests only basic identity scopes (`openid email profile`); Google's [current OAuth rules](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview) describe a Testing-mode allowlist exception for those scopes. Email/password signup and the evaluator-token flow are available independently.
- Continued hosting/quota availability through any required review deadline depends on the owner account and provider limits.
