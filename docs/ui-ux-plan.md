# UI/UX skill selection and implementation brief

Prepared 26 December 2026. Skill selection and implementation are complete. The shared-workspace and natural dish-selection revision was released as `neutrinos` from source `a54e757`. Production UI regressions passed 26/26 and the live MCP audit passed all 12 tools/11 adversarial scenarios; The quota-reset follow-up also passed both live audits, eight agent safety checks and desktop/mobile real-model selection flows. Current design direction is in [DESIGN.md](../DESIGN.md); release evidence and limits are recorded in [SUBMISSION.md](../SUBMISSION.md).

## Shared-workspace revision (released)

### Current simplification

The owner requested removal of the carousel position counters, coordinate inputs and cross-city empty-state suggestions. Discover and group cards now retain only swipe/arrow navigation. Seven local restaurant/café interior photographs replace the repeated food plates, with stable per-outlet assignments and [source credits](./image-credits.md). Search remains within the chosen city and displays only "No matches found." for an empty result. Profile saves the delivery address and city without latitude/longitude fields or hidden coordinate submission; existing backend location defaults remain authoritative. Earlier cross-city suggestions described below are superseded by this revision. Validation checks the absent counters, varied image sources, absence of cross-city requests and coordinate-free profile payloads.

### Discovery and group follow-up

The owner identified the duplicate pagination controls, an unexplained empty Biryani filter and the group room's dense stacked panels. Discover now loads all supplied city restaurants into one swipe row through the existing 50-result API limit. An empty search names the city and looks for matching menus in other cities, offering explicit city buttons while retaining the current query, price, spice and availability filters. Stored safety restrictions continue to apply on the server. The supplied dataset has no biryani dishes in Bengaluru: R031's branding says Biryani Express 31, but its cuisine and menu are desserts. An isolated API integration check verifies this distinction and actual filtered biryani results in Hyderabad.

Group entry and restaurant switching now share Discover's restaurant-card component. Group creation settings, member approvals and the group cart use native drawers; the room itself shows a selected-restaurant summary and searchable menu. The final review retains the address, exact item totals, allergen information and explicit budget/high-value acknowledgements. Cancelling a restaurant switch keeps the shared items. Chrome verification passed 21 browser tests, with two production-only audits skipped. Captures at 1920, 1440, 768, 390 and 320px use linked sample records and mocked responses, and check the restaurant picker, setup, menu search, members, cart, confirmation and city choice. The static UI audit found no unresolved findings in 16 files. The existing 134 isolated tests plus the added catalogue/API check total 135. Push, deployment and live production checks remain separate release work.

The owner requested discovery, group orders and personal orders inside the existing chat frame, scrollable histories, swipeable restaurant cards and starter suggestions above the composer. A persistent App Router layout now retains the sidebar, cart and conversation state across those routes and profile/tracking details. Existing public URLs and service calls are preserved. Mobile navigation closes after a destination is selected; returning to chat retains the draft and transcript.

Discovery uses native scroll-snap cards with existing cuisine illustrations, 44px Previous/Next controls, keyboard arrows and touch swipes. Menus use the existing accessible drawer. Cart additions refresh the shared cart count. Group history and personal orders scroll within bounded regions, including keyboard access to older entries. The group form fits the 320px viewport. Empty-chat starter chips sit directly above the input.

Relevant product UI and React guidance, together with the installed Next.js shared-layout and route-group documentation, informed this pass. The static UI audit reported no unresolved findings across 15 files; the direct dish-add and menu actions have a documented intentional exception. Chrome browser regressions passed 17/17 with two production-only audits skipped. Before/after captures used mocked API data at 1440, 768, 390 and 320px; checks covered document and inner-panel overflow, retained drafts, menu/cart dialogs, long histories and native touch gestures. Local CI includes the existing 134 isolated tests and production build; two opt-in live database tests remain disabled. Safari, physical-device keyboards and a full screen-reader audit remain unverified. This revision has not been pushed or deployed.

## Released conversation-first revision

The owner's populated-chat screenshot showed competing history cards, header banners, a permanent cart/orders column and an oversized composer. The new layout removes those competing panels and gives the conversation one centered column. It uses a collapsible sidebar, single-line history entries, plain assistant replies, quiet user bubbles, an on-demand cart on every viewport, and a compact auto-growing composer. A single active-order strip retains live tracking. Voice settings use a small popover; final dictation remains editable in the input. Commerce guards and explicit order confirmation continue through the existing services.

The references are the familiar sidebar and conversation structure, using Twiggy's own implementation and identity. Official reference documentation reviewed: [ChatGPT history navigation](https://help.openai.com/en/articles/10056348-finding-your-chats-projects-and-files-in-chatgpt), [Claude sidebar and appearance](https://support.claude.com/en/articles/8887527-customizing-your-appearance-settings), and [Claude's new look](https://support.claude.com/en/articles/18694317-get-started-with-the-new-look-in-claude).

The installed UI UX Pro Max query `AI chatbot` matched AI/Chatbot Platform and supported a minimal conversational direction. The broader `conversational chat workspace` query had no match; the sidebar/information-density retries did not provide applicable layout rules. The concrete sidebar and disclosure choices follow the owner's references and inspected product UI guidance, rather than an irrelevant generated palette or glass treatment.

### Local and release evidence

- Chrome before/after captures use mocked API responses, 16 mixed-language history titles, six realistic messages and an active order. Captures at 1920, 1440, 768, 390 and 320px show no document horizontal overflow and a reachable Send button. Empty desktop/phone, mobile sidebar, voice settings, cart and order review were inspected separately.
- The composer form area at rest measured 133px after the revision, down from 212px before it, at all five captured widths. It still expands for multiline drafts.
- The Chrome browser suite passed 12 tests; two production-only audits were skipped. A new regression first failed against the previous layout because its cart was permanently mounted, then passed with the cart on demand, sidebar collapse and retained draft. Existing cart edits, high-value confirmation, typing, retry, voice and SSE checks passed with the new selectors.
- `npm run ci` passed on the revision: formatting, lint, type checking, 134 isolated tests and the production build. The two opt-in live database tests stayed disabled. The local preview was restarted with this build, and `/api/health` and `/chat` returned HTTP 200.
- The scoped static UI audit inspected six files and reported no findings. Safari/WebKit, a physical phone keyboard and a full screen-reader audit remain unverified.
- After owner approval, source commit `c98ac22` was pushed with both author and committer `neutrinos`, linked to `NeuTriNos0911`, and deployed successfully. GitHub CI passed. The production audits passed 2/2, the deployed-assets UI suite passed 12/12 with mocked API responses, and additional live allergy/budget/confirmation checks passed 8/8 with cleanup verified for their fresh evaluator users. Hosted visual checks at the same five widths reported no document horizontal overflow and the same 133px resting composer form. [Sanitized release evidence](../eval-results/conversation-ui-release-2026-12-26/production-regressions.json) identifies the source SHA and distinguishes live backend checks from mocked UI checks. The earlier production results below describe the first release only.

## Selected skill

Use [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) as the primary design-reference skill for Twiggy. It provides local searches for product patterns, accessibility, interaction, typography, colour and framework guidance. Its Python search runtime uses the standard library; an app dependency or build integration is not required.

Installed the skill from `.claude/skills/ui-ux-pro-max` at upstream revision [`320c80e692ff2a57f8a6ad53d3b300f57d0acc38`](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/tree/320c80e692ff2a57f8a6ad53d3b300f57d0acc38/.claude/skills/ui-ux-pro-max) in the user-level skills directory. The upstream MIT licence and source metadata are included in that installation. The five search-runtime source files match the reviewed revision after normalising line endings. The installed skill was used for the implementation and its search script was exercised directly.

## Comparison

| Candidate                                                                                          | Strength for this task                                                             | Decision                                                                                       |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill)                           | Searchable interaction rules and food-delivery patterns; targeted Next.js guidance | Selected for the ordering workspace and design brief                                           |
| [Impeccable](https://github.com/pbakaus/impeccable)                                                | Detailed critique, audit and refinement playbooks for an existing interface        | Strong alternative; current `impeccable` skill replaces its deprecated `frontend-design` entry |
| [Anthropic frontend-design](https://github.com/anthropics/skills/tree/main/skills/frontend-design) | Concise art direction, composition and typography guidance                         | Useful visual baseline; the current task also needs detailed interaction guidance              |
| [Taste Skill](https://github.com/Leonxlnx/taste-skill)                                             | Art direction, reference-led layouts and rendered review                           | Better suited to a larger visual-direction exploration than this first scoped refinement       |

Selection is based on the current task and inspected instructions, not a universal quality ranking. Popularity was checked as a discovery signal; no comparative output benchmark was run.

## Verified searches and fit

The first design-system query, `food delivery conversational ordering`, matched Restaurant/Food Service. A narrower retry, `food delivery mobile app`, matched Food Delivery / On-Demand and recommended touch-target improvements. The generated hero pattern belongs to the public landing page; it does not define the chat layout. Its automatic font and palette suggestions were not adopted. The existing product identity and [DESIGN.md](../DESIGN.md) govern the proposed refinement.

| Query                        | Mode          | Relevant result                                                              |
| ---------------------------- | ------------- | ---------------------------------------------------------------------------- |
| `food delivery mobile app`   | Design system | Food Delivery / On-Demand; optimise touch targets                            |
| `keyboard focus modal`       | UX            | Visible focus, dialog focus containment, Escape and focus return             |
| `chat message streaming`     | UX            | Streaming, composition-safe Enter handling and persistent errors             |
| `chat input mobile keyboard` | UX            | Appropriate input behaviour and visible labels                               |
| `responsive app layout`      | Next.js       | Existing App Router structure, responsive images and root-level font loading |

Repeat a focused search from the project directory, replacing `<skill-dir>` with the installed skill folder:

```powershell
python "<skill-dir>/scripts/search.py" "keyboard focus modal" --domain ux -n 3 --json
python "<skill-dir>/scripts/search.py" "food delivery mobile app" --design-system -p "Twiggy Genie" --json
python "<skill-dir>/scripts/search.py" "responsive app layout" --stack nextjs -n 3 --json
```

Use search results as recommendations. Repository rules and the installed Next.js documentation govern implementation details; the skill's framework catalogue is not the authority for this project's newer Next.js version.

## First implementation pass

| Priority | Change                                    | Source evidence                                                                        | Result to verify                                                                    |
| -------- | ----------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| P0       | Use an accessible primary button colour   | `src/app/globals.css` and repeated `#E8520E` fills; calculated white contrast 3.72:1   | Normal white button text reaches 4.5:1; proposed `#C74108` reaches 5.01:1           |
| P0       | Correct the ingredient-verification claim | `src/app/page.tsx` and `src/app/layout.tsx` claim every ingredient is checked          | Landing and metadata describe supported checks accurately                           |
| P1       | Improve chat hierarchy and status wording | `src/app/chat/page.tsx` shows raw conversation states and technical explanatory copy   | A first-time user can identify where to type, what Genie is doing and the next step |
| P1       | Enlarge cart text and quantity controls   | `src/components/CartSidebar.tsx` uses many 10–12px labels and compact quantity buttons | Names, quantities and totals are readable and usable by touch                       |
| P1       | Refine the order review surface           | `src/components/OrderConfirmationCard.tsx`                                             | Exact total, address, required acknowledgements and the final action remain clear   |
| P1       | Verify mobile drawers and composer        | `src/app/chat/page.tsx` and existing mobile browser tests                              | Focus, Escape, keyboard, safe areas, draft and scroll position work together        |
| P2       | Carry the pattern through sibling pages   | Navigation, discovery, auth and tracking components                                    | Consistent type, actions, feedback and responsive behaviour                         |

Review basis: live home captures at 1440×1000 and 390×844, login at 390×844, and the chat/cart/confirmation source. The local chat and cart were also reviewed against mocked commerce responses at 1440, 768, 390 and 320px, including confirmation and failure states. Physical-device soft-keyboard behaviour and a full screen-reader audit remain unverified. Existing functional audit results do not establish full accessibility compliance.

## Ready-to-use implementation prompt

```text
Refine Twiggy Genie's chat and cart UI using the installed ui-ux-pro-max skill.
Read AGENTS.md, DESIGN.md and docs/ui-ux-plan.md, inspect the existing components,
and read the relevant installed Next.js guides before editing.

The users are choosing meals on phones and desktop in English, Hindi or Hinglish.
Their journey is meal request, suitable options, cart edits, order review, explicit
confirmation and tracking. Start with chat, cart and the shared confirmation card.
Use the current conversation-first direction in DESIGN.md and the existing fonts.

Create one centered conversation column with plain assistant replies, quiet user
bubbles, a collapsible sidebar and a compact composer. Keep the cart on demand on
every viewport. Preserve useful starters, readable tool disclosures and comfortable
touch targets. Give the cart one clear Review order action.
Show the exact total and address before the final Place order action. Preserve all
required budget and high-value acknowledgements and honest allergen information.
Correct the unsupported every-ingredient claim in landing copy and metadata.

Search the skill by one relevant UX outcome at a time, then use a targeted Next.js
or React query for implementation guidance. Evaluate the results against the actual
screen. Reuse existing components and dependencies. Keep commerce in shared services
and preserve auth, MCP contracts, diet/allergen checks, budget enforcement, preview
invalidation, explicit confirmation, retry, streaming, voice and SSE tracking.

Inspect realistic empty, populated, loading and failed states. Verify focus and Escape
in drawers, composition-safe typing, long names, Devanagari text and reduced motion.
Capture before and after at 1440, 768, 390 and 320px and inspect the captures. Run
npm run ci and the existing isolated browser suite. Report observed results and any
unverified states, with screenshots for review. Keep the work local for this design
review; publishing is a later release step.
```

## First release verification (historical)

- `npm run ci` passed: formatting, lint, type checking, 134 isolated tests and production build. The 2 opt-in live database tests stayed disabled.
- The Chrome browser suite passed 11 tests; the 2 production-only audits stayed disabled for this local UI pass. Regressions cover drawer focus/Escape/backdrop behaviour, draft retention, composition-safe Enter and multiline input, rejected cart edits, the sign-in return path, high-value confirmation, retry, voice and SSE reconnection.
- Before/after Chrome captures were inspected at 1440, 768, 390 and 320px using mocked commerce data. Additional captures cover cart review, provider failure, an active order and a long Hindi/English dish name. All four viewport checks reported no horizontal overflow and a reachable Send button with a 44px target.
- The static UI audit reported one review-level finding for the cart's quantity and removal controls. These remain direct actions because editing and removing a cart item are core tasks. No fix-level findings were reported in the five audited workspace components.
- After owner approval, the UI was pushed and deployed. Refreshed live production audits passed 2/2, live safety checks passed 8/8, and the deployed-assets UI suite passed 11/11 with mocked API responses. Safari/WebKit and physical-device keyboard behaviour remain unverified; WebKit is not installed in the current test environment. Release evidence is in `SUBMISSION.md`.
