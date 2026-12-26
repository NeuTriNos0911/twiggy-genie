# Twiggy Genie UI direction

Status: the approved workspace header spacing was deployed from `6d72da1` on 26 December 2026, with author and committer neutrinos. GitHub CI, 39 hosted UI checks, both live app/MCP audits and ten real header cases passed. [Current production evidence](./eval-results/header-release-2026-12-26/README.md) records responsive rendering, safety checks, voice recovery and remaining verification limits. The food discovery landing design remains in place.

## Product and journey

Twiggy is a food-ordering app for people choosing meals across six Indian cities. Genie supports English, Hindi and Hinglish. The main journey is: describe a meal, compare suitable dishes, edit the cart, review the exact total and address, explicitly confirm, then track the order.

Design for a person deciding what to eat on a phone. Food names, price, arrival estimate and the next action should be easy to find. Meal discovery, group ordering and order history belong in the same workspace as chat, with the cart available on demand throughout.

## Visual direction

Use the familiar conversational structure requested by the owner: a quiet sidebar, a centered conversation, plain assistant replies and a compact composer. Twiggy keeps its name, logo and existing fonts. The chat uses a pale neutral canvas and dark Send button; orange commerce actions and green confirmation states remain in the existing cart and checkout components. Use typography and spacing to establish hierarchy; reserve containers for things that function as a unit.

Keep Fraunces for page headings and Plus Jakarta Sans for body text and controls, loaded through the existing root layout. Use tabular numerals for prices. Reserve monospace for optional technical details. Keep the current fonts rather than importing another pairing from a generic recommendation.

| Role           | Value     | Usage                                                                       |
| -------------- | --------- | --------------------------------------------------------------------------- |
| Chat canvas    | `#FAF9F6` | Conversation workspace                                                      |
| Chat sidebar   | `#F0EEE8` | Navigation and recent chat history                                          |
| Surface        | `#FFFFFF` | Composer, cart and forms                                                    |
| User message   | `#EDEAE4` | Quiet user bubbles                                                          |
| Chat text      | `#292824` | Chat headings, replies and Send button                                      |
| Secondary text | `#6B6861` | Chat navigation and supporting information                                  |
| Page canvas    | `#FAF6EE` | Existing sibling pages and commerce drawer                                  |
| Brand accent   | `#E8520E` | Existing decorative accent; white normal-size text on this colour is 3.72:1 |
| Primary action | `#C74108` | Default button fill with white text, calculated contrast 5.01:1             |
| Success        | `#157347` | Completed or positive states; white text contrast 5.87:1                    |
| Hairline       | `#E7DEC9` | Decorative separation; choose a stronger boundary where a control needs one |

These ratios are calculations for solid colours, not a complete accessibility audit. Verify actual rendered hover, focus, disabled and error states during implementation.

Use 15px chat replies with 28px line height, 16px input text, 14px navigation and controls, and 13px short metadata. Use larger headings only for the empty-state greeting and commerce hierarchy. Use the existing spacing scale with clear 8/16/24px relationships. Send and sidebar toggles have 44px targets; the cart and voice triggers are at least 40px. Quantity controls retain their existing touch sizing.

## Public landing page

Lead with food discovery: a bold Plus Jakarta Sans headline, a city and dish search, and a large biryani photograph. Keep the existing brand mark and orange action colour. Use white (`#FFFFFF`) with dark green-black text (`#22251F`) in light mode, and the existing near-black canvas (`#171715`) with pale text (`#F4F3EC`) in dark mode. Use peach (`#FFF1E7`, dark `#30261E`) for the Genie section and forest green (`#173E2E`) for shared ordering. Avoid inverted global text/background tokens, which made the previous feature band lose contrast in dark mode. Use the existing strong control border for the search form.

The search uses a native GET form to `/discover`, carrying a selected city and bounded query through existing sign-in continuation. Cuisine photo buttons submit that same form with their cuisine, preserving the chosen city and current search. Discovery initializes its query from that URL and keeps the existing eligibility checks. The public form chooses a browsing city, not a delivery address or automatic location. Six city links, Genie prompts and group entry points navigate to their corresponding real flows. Show no invented discounts, ratings, delivery promises, cart contents or customer testimonials. Technical endpoint details and photo attribution remain in footer disclosures.

Use a four-column cuisine row on desktop and a two-column grid on phones. Stack the hero and group feature at 760px, retain visible focus and at least 44px action targets, and keep the theme control in the public header. Hero photography uses Next Image preloading and responsive image sizes; secondary images remain lazy-loaded. Source and licence details are in [image credits](./docs/image-credits.md). These choices apply to the public landing page. The conversation workspace keeps its existing typography and interactions.

## Chat workspace

- Use one conversation column, capped at 820px including its gutters. Assistant messages have no outer card; user messages use a quiet rounded bubble.
- Give the workspace header a 76px desktop height, 20px gaps between its action controls and matching 44px theme/cart targets. The city uses a location icon and padded profile link. On phones, use a 72px header and 12px action gaps, retaining the existing desktop-only city label.
- At 768px and wider, show a collapsible 256px sidebar containing New chat, discovery, groups, orders, recent chats and account actions. Keep history titles on a single line, without repeated state badges. At smaller widths, open that navigation in a left modal drawer.
- Keep the cart closed by default on every viewport. The header always exposes Cart with its item count; the right modal drawer preserves the draft and transcript position. Recent orders are reached through Orders. Show one compact tracking strip only when an order is active.
- Center one meal-time greeting in an empty conversation. Show up to two eligible usual dishes as quiet links, followed by three short starter chips directly above the composer. Once messages exist, move the composer to the bottom and remove the welcome content.
- Grow the textarea from one row with content, up to 160px. Keep microphone and read-aloud icons beside a round Send/Stop button. Voice input detects the spoken language automatically; final dictation fills the editable input. Starting the mic enables spoken replies without replaying the previous answer. Keep Stop audio available during playback.
- Display compact tool activity such as "Finding restaurants" and "Updating your cart". Preserve the real tool name and execution state in an expandable disclosure, and keep useful recommendation cards visible.
- Preserve composition-safe Enter, Shift+Enter, inline retry, failed-message draft recovery, live streaming and SSE tracking. Stored conversation states and server transitions retain their existing meaning without raw state badges in the interface.
- Follow the latest reply as streamed text, tool results and order review change height. Observe the actual message layout as well as message updates. Scrolling up pauses following; a Jump to latest control resumes it. Keep this behaviour when the viewport or composer changes height.
- Browsing and recommendations show eligible choices and wait for a selection. Constraints such as a ₹300 budget do not authorize adding a dish. A bare dish name or a natural follow-up such as "I choose Rava Upma" selects the exact previously offered dish. Direct Add controls and conversational selections add the dish and open a centred review popup. Final placement uses the explicit Place order control or a later chat confirmation. If a provider reply stops after a successful add, the UI requests the review through the existing REST service without adding again.

## Shared panels and discovery

The App Router route group `(workspace)` keeps one sidebar, header and cart mounted while replacing the centre panel. Public URLs remain `/chat`, `/discover`, `/group`, `/orders` and `/profile`, including existing group and order detail URLs. Returning to chat retains its transcript and draft. Navigating away stops voice capture and speech playback.

A small sun/moon control in the workspace header switches the entire interface between warm light and charcoal dark palettes. It remembers an explicit choice in local storage and otherwise starts with the device preference. Shared tokens cover chat, menus, group rooms, forms, carts and review dialogs; photographs and the brand mark keep their original colours. The control has a 44px target, a descriptive accessible name and reduced-motion support.

Automatic voice input uses a short browser recording and the existing Gemini provider to transcribe and identify the language. It stops after a pause or another mic tap, with a 30-second recording cap. An authenticated, byte-limited endpoint applies a durable per-user rate limit and returns no-store responses. Transcription fills the existing draft for review before Send. Browser speech synthesis selects a matching reply voice when available. Users can mute replies or stop playback; every new mic use enables spoken replies again. Navigating away or changing chats stops capture and cancels pending transcription. Audio is not saved by the application. This adds a Gemini request per transcription and shares the existing provider quota.

A transient upload failure retries once with the same clip. The browser gives each upload 40 seconds, including time outside the server's 25-second model deadline. Show Retrying while recovering; after both attempts fail, offer Retry recording above the composer without clearing the draft or reopening the microphone. Keep Cancel available while waiting for permission, transcribing or retrying. Retain audio only in tab memory for recovery and discard it on success, permanent failure, cancellation, replacement or navigation. Do not automatically retry quota, permission or permanent input/configuration errors. A successful recovery fills the editable draft once and never sends it automatically.

Discover restaurants in one native horizontal scroll-snap rail with varied restaurant and café interior photographs. Use the same stable image for each outlet in discovery and group rooms; credits and source licences are in [docs/image-credits.md](./docs/image-credits.md). Load the full supplied city's collection using the existing API's 50-result limit (the dataset has 20 restaurants per city), with no separate pagination row or position counter. Phone users can swipe either way; desktop and keyboard users have arrow controls and arrow keys. Show the restaurant, cuisine, rating, estimated arrival and eligible starting price, with dish additions and a full-menu drawer. Respect reduced motion. Images are illustrative stock photography, not verified photographs of individual catalogue outlets.

Search only the selected city. An empty result says "No matches found." without additional city suggestions or background cross-city lookups. The existing city filter remains available for an intentional change. Retain price, spice, open-only, query and cuisine parameters, and continue enforcing stored diet and allergens in the service. Never silently change the city or invent unavailable dishes. Only real catalogue cuisines appear in the filter.

Profile asks for a city, delivery address and food preferences. Do not expose latitude or longitude fields or resubmit hidden coordinate values. The existing service retains coordinates for an unchanged city and applies its city defaults when the city changes without explicit coordinates.

Group history and personal order history have bounded, keyboard-scrollable regions so older entries remain reachable without stretching the entire workspace. Completed orders use a View order action. Group creation begins with the same restaurant cards as discovery; a setup drawer holds the group name, invite expiry and host-approval choice. Inside a group, show the selected restaurant and a searchable menu as the main content. Keep member approvals and the shared cart in separate native drawers. Switching restaurants with items requires explicit confirmation before clearing the cart. Group review shows item totals, address and the required budget and high-value acknowledgements before placement. All panels share the on-demand personal cart, and menu additions refresh its count.

Open group rooms notify the host when someone requests approval or joins directly. A small red unread dot on Members accompanies a short notice with a View members action. The existing five-second foreground refresh picks up joins. Opening Members acknowledges the current people; members arriving while that drawer is open are already viewed. Read state survives refresh and navigation within the same browser tab. Existing pending requests also appear when the host first opens the room. Guests do not receive host notices.

Historical Chrome verification of `a54e757` covers 26 browser regressions, including retained draft/transcript, mobile navigation, native touch swipes, keyboard carousel controls, scrolling to the final history entry, full-city results, city-only empty states, review popups, interrupted-reply recovery, group setup and group confirmation gates. Its mocked captures at 1920, 1440, 768, 390 and 320px showed no document or inner-panel horizontal overflow. No dependencies, service rules or database contracts changed in that revision. The earlier `a9346ef` checks and voice limitations are in [the release record](./eval-results/voice-theme-release-2026-12-26/README.md). Safari, physical-device soft keyboards and a complete screen-reader audit remain unverified.

## Cart and checkout

Give each dish a clear name, quantity control and line total. Keep the restaurant and estimated delivery time together. Distinguish subtotal, fees and total; make the total and next action prominent. Use real service responses for all amounts and availability.

The main cart action is "Review order". The confirmation surface is capped at 560px, with compact restaurant, ETA, expiry, address, item and total rows. Desktop actions share one row; narrow phones stack them with 44px targets. Keep all required acknowledgements and allergen information readable. Its final action says "Place order" with the amount. Budget and high-value acknowledgements remain explicit and separately enforced. Prevent repeated submissions while placement is in progress.

Show the current total cap and allergen exclusions where they affect the decision. Keep their real editing paths: explicit chat updates for the total cap and the profile flow for allergen changes. An invalidated preview should lead clearly to a fresh review. Failed edits retain the actual cart and show the reason beside the relevant action.

## Copy and trust

Use direct language such as "Your cart", "Review order" and "Arrives in about 25 min" when supported by actual data. Keep raw IDs, `/mcp`, enum names and implementation details in optional technical views or documentation.

Replace "We check every ingredient" in the landing page and metadata. Suggested headline: "Tell Genie what you're craving." Supporting copy can describe diet and budget matching and review before ordering. The catalogue tracks seven allergen categories; it does not establish complete ingredient verification or eliminate cross-contamination risk. Preserve the required checkout information and refusal behaviour.

## Interaction quality

Every control has an accessible name and visible keyboard focus. Drawer focus moves inside on open, stays inside, closes with Escape and returns to its trigger. Keep the focused control visible around sticky regions. Support reduced motion, text zoom, long dish names and Devanagari text. Use colour together with words or symbols for status.

Commerce continues through the shared service layer. Keep confirmation IDs, preview invalidation, allergy and diet checks, budget caps, per-user isolation, streaming and order tracking intact throughout UI work.

## Acceptance evidence

Capture before and after states at 1920px, 1440px, 768px, 390px and 320px. Inspect realistic populated conversations as well as empty chat, populated cart, preview, failed edit, provider retry, mobile drawers and an active order. Check for horizontal overflow, clipped text, obscured focus and unreachable final actions. Label mocked content in review evidence.

Run `npm run ci` and the existing isolated browser suite after implementation. Exercise quantity changes, explicit confirmation, high-value acknowledgements, retry and SSE reconnection. Production deployment is a separate release action after local review.
