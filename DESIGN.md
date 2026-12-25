# Twiggy Genie UI direction

Status: chat, cart and shared confirmation refinement implemented and deployed on 26 December 2026. The broader discovery, account and tracking visual pass remains future work. This file records the implemented direction.

## Product and journey

Twiggy is a food-ordering app for people choosing meals across six Indian cities. Genie supports English, Hindi and Hinglish. The main journey is: describe a meal, compare suitable dishes, edit the cart, review the exact total and address, explicitly confirm, then track the order.

Design for a person deciding what to eat on a phone. Food names, price, arrival estimate and the next action should be easy to find. The chat and cart are the first implementation scope; discovery, account pages and tracking follow afterward.

## Visual direction

Retain the existing warm food-led identity: cream canvas, white working surfaces, orange actions and restrained green success states. Give the food and the conversation space. Use typography and spacing to establish hierarchy; reserve containers for things that function as a unit.

Keep Fraunces for page headings and Plus Jakarta Sans for body text and controls, loaded through the existing root layout. Use tabular numerals for prices. Reserve monospace for optional technical details. Keep the current fonts rather than importing another pairing from a generic recommendation.

| Role           | Value     | Usage                                                                       |
| -------------- | --------- | --------------------------------------------------------------------------- |
| Canvas         | `#FAF6EE` | Existing page background                                                    |
| Surface        | `#FFFFFF` | Chat, cart and forms                                                        |
| Warm surface   | `#F4EDE0` | Quiet secondary grouping                                                    |
| Main text      | `#191614` | Titles, food names and totals                                               |
| Secondary text | `#5A534C` | Descriptions and supporting information                                     |
| Brand accent   | `#E8520E` | Existing decorative accent; white normal-size text on this colour is 3.72:1 |
| Primary action | `#C74108` | Default button fill with white text, calculated contrast 5.01:1             |
| Success        | `#157347` | Completed or positive states; white text contrast 5.87:1                    |
| Hairline       | `#E7DEC9` | Decorative separation; choose a stronger boundary where a control needs one |

These ratios are calculations for solid colours, not a complete accessibility audit. Verify actual rendered hover, focus, disabled and error states during implementation.

Use a small type scale: 16px body and input text, 14px secondary text and controls, 13px for short metadata, and larger headings according to hierarchy. Use the existing spacing scale with clear 8/16/24px relationships. Aim for 44px touch targets on primary actions, quantity controls and drawer triggers.

## Chat workspace

- Make the conversation the dominant surface. Keep conversation history available without letting it compete with the active task.
- On wide screens, place the cart beside the conversation. At narrow widths, use one conversation column and a stable cart trigger with an item count; opening a drawer preserves the draft and scroll position.
- Use one concise greeting and a small set of useful meal starters. A starter continues into the same request after authentication.
- Keep the composer reachable as messages grow. Group typing, voice and Send in one input area. Keep Start Voice visible and place language/read-aloud preferences behind Voice options. Check the phone keyboard, safe area, zoom and focused-control visibility.
- Display compact, readable tool activity such as "Searching menus" and "Updating your cart". Preserve access to the actual tool trace required by the assignment.
- Keep streaming replies readable. Recover from a temporary failure with an inline action and preserve the typed draft.

Use presentation labels for stored conversation states. The stored values and agent transitions keep their existing meaning.

| Stored state                          | Suggested visible label   |
| ------------------------------------- | ------------------------- |
| `DISCOVERY`                           | Ready to help             |
| `CART_READY`                          | Cart ready                |
| `AWAITING_CONFIRMATION`               | Ready for review          |
| `AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT` | Extra confirmation needed |
| `ORDER_PLACED`                        | Order placed              |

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

Capture before and after states at 1440px, 768px, 390px and 320px. Inspect empty chat, populated cart, preview, failed edit, provider retry, mobile drawers and an active order. Check for horizontal overflow, clipped text, obscured focus and unreachable final actions. Label mocked content in review evidence.

Run `npm run ci` and the existing isolated browser suite after implementation. Exercise quantity changes, explicit confirmation, high-value acknowledgements, retry and SSE reconnection. Production deployment is a separate release action after local review.
