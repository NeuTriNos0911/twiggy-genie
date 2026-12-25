# Twiggy Genie UI direction

Status: the owner-approved conversation-first chat revision is pushed and deployed. It supersedes the earlier three-column chat layout. GitHub CI, two live production audits, 12 deployed-assets UI tests and eight additional safety checks passed; release evidence is in [SUBMISSION.md](./SUBMISSION.md). The broader discovery, account and tracking visual pass remains future work.

## Product and journey

Twiggy is a food-ordering app for people choosing meals across six Indian cities. Genie supports English, Hindi and Hinglish. The main journey is: describe a meal, compare suitable dishes, edit the cart, review the exact total and address, explicitly confirm, then track the order.

Design for a person deciding what to eat on a phone. Food names, price, arrival estimate and the next action should be easy to find. The chat and cart are the first implementation scope; discovery, account pages and tracking follow afterward.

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

## Chat workspace

- Use one conversation column, capped at 820px including its gutters. Assistant messages have no outer card; user messages use a quiet rounded bubble.
- At 768px and wider, show a collapsible 256px sidebar containing New chat, discovery, groups, orders, recent chats and account actions. Keep history titles on a single line, without repeated state badges. At smaller widths, open that navigation in a left modal drawer.
- Keep the cart closed by default on every viewport. The header always exposes Cart with its item count; the right modal drawer preserves the draft and transcript position. Recent orders are reached through Orders. Show one compact tracking strip only when an order is active.
- Center one meal-time greeting and three short starter chips in an empty conversation. Show up to two eligible usual dishes as quiet links. Once messages exist, move the composer to the bottom and remove the welcome content.
- Grow the textarea from one row with content, up to 160px. Keep microphone and voice-settings icons beside a round Send/Stop button. Voice settings open in a small popover; final dictation fills the editable input rather than adding another transcript panel.
- Display compact tool activity such as "Finding restaurants" and "Updating your cart". Preserve the real tool name and execution state in an expandable disclosure, and keep useful recommendation cards visible.
- Preserve composition-safe Enter, Shift+Enter, inline retry, failed-message draft recovery, live streaming and SSE tracking. Stored conversation states and server transitions retain their existing meaning without raw state badges in the interface.

## Cart and checkout

Give each dish a clear name, quantity control and line total. Keep the restaurant and estimated delivery time together. Distinguish subtotal, fees and total; make the total and next action prominent. Use real service responses for all amounts and availability.

The main cart action is "Review order". The confirmation surface shows items, exact total, delivery address and required acknowledgements. Its final action says "Place order" with the amount. Budget and high-value acknowledgements remain explicit and separately enforced. Prevent repeated submissions while placement is in progress.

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
