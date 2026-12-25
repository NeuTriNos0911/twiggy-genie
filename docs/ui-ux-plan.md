# UI/UX skill selection and implementation brief

Prepared 26 December 2026. The skill-selection phase is complete. The owner-approved chat/cart UI pass is deployed. Release and production verification evidence is recorded in [SUBMISSION.md](../SUBMISSION.md).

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
Use the proposed warm food-led direction in DESIGN.md and the existing fonts.

Create a clear conversation hierarchy, readable food and price details, a reachable
composer, useful starter requests, compact readable tool activity, friendly status
labels and comfortable touch targets. Give the cart one clear Review order action.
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

## Local implementation verification

- `npm run ci` passed: formatting, lint, type checking, 134 isolated tests and production build. The 2 opt-in live database tests stayed disabled.
- The Chrome browser suite passed 11 tests; the 2 production-only audits stayed disabled for this local UI pass. Regressions cover drawer focus/Escape/backdrop behaviour, draft retention, composition-safe Enter and multiline input, rejected cart edits, the sign-in return path, high-value confirmation, retry, voice and SSE reconnection.
- Before/after Chrome captures were inspected at 1440, 768, 390 and 320px using mocked commerce data. Additional captures cover cart review, provider failure, an active order and a long Hindi/English dish name. All four viewport checks reported no horizontal overflow and a reachable Send button with a 44px target.
- The static UI audit reported one review-level finding for the cart's quantity and removal controls. These remain direct actions because editing and removing a cart item are core tasks. No fix-level findings were reported in the five audited workspace components.
- After owner approval, the UI was pushed and deployed. Refreshed live production audits passed 2/2, live safety checks passed 8/8, and the deployed-assets UI suite passed 11/11 with mocked API responses. Safari/WebKit and physical-device keyboard behaviour remain unverified; WebKit is not installed in the current test environment. Release evidence is in `SUBMISSION.md`.
