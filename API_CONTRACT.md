# Twiggy Commerce REST API Contract (Phase 2)

All Commerce endpoints require authentication via `Authorization: Bearer <jwt>` or the `twiggy_session` `HttpOnly` cookie, and derive identity strictly from the verified JWT claims (`sub`). Any caller-supplied `userId` / `user_id` mismatch returns `403 CROSS_USER_ACCESS_DENIED`.

All monetary values are stored in Neon PostgreSQL as **integer paise** (`1 INR = 100 paise`) and returned in both `Inr` (rupees) and `Paise` fields. Prices are always fetched authoritatively from PostgreSQL (`dishes.price_paise`) — client-supplied prices are rejected (`400 VALIDATION_ERROR`).

---

## 1. Documented Assumptions & Domain Policies

### Delivery ETA & Parallel Kitchen Preparation Rule

- **Distance:** Haversine great-circle distance (`EARTH_RADIUS_KM = 6371`) between the user's delivery coordinates (request override → authenticated profile address → documented city-center fallback) and the restaurant's `(lat, lng)`.
- **Simulated Travel Time:** `ceil(((haversineKm * 1.3) / 25) * 60)` minutes (`1.3x` urban detour factor, constant `25 km/h` simulated courier speed). Does **not** claim real-time traffic accuracy.
- **Single-Dish ETA:** `dish.prepMinutes + travelMinutes`.
- **Multi-Dish Preparation Aggregation Rule:** Dishes in a single-restaurant order are prepared concurrently (**Parallel Kitchen Rule**), so `orderPrepMinutes = max(item.prepMinutes)` across all items in the cart/order, and `orderEtaMinutes = orderPrepMinutes + travelMinutes`.

### Single-Restaurant Cart Policy

- Mixed-restaurant carts are **not** supported. Each user has at most one active cart bound to a single `restaurantId`.
- Calling `POST /api/cart` with a dish from a different restaurant returns `409 RESTAURANT_CONFLICT` unless `replaceCart: true` is passed, which atomically clears the prior restaurant's items and inserts the new dish inside a database transaction.
- Any cart mutation automatically invalidates unconsumed `order_confirmations` for that user.

### Persistent Checkout Restrictions

- Before a model runs, chat-declared allergens and an explicit total budget are persisted on the authenticated user's cart under a row lock. Every adapter enforces those values even when a request omits them.
- Profile responses include the saved and checkout allergen union, so discovery, preference memory and group participant checks see the same exclusions. Exclusions remain until an explicit profile update; start a new conversation after changing them.
- `under ₹300` defaults to a total-order limit; an explicit `each`/`per dish` qualifier is only a per-item filter. Cart additions, quantity changes, preview and placement reject totals above the persisted cap. Tool arguments can tighten the cap; only an explicit user statement can raise it. Resuming old chat state cannot raise a newer limit.
- Changing restrictions invalidates pending confirmations. Successful placement or explicit cart clearing resets the total cap; allergen exclusions remain. Cart responses include `statedAllergens` and `orderBudgetInr` (`stated_allergens` / `order_budget_inr` in MCP).
- Migration `0003_checkout_constraints` must be applied before deploying this behavior.

### Deterministic Search & Fuzzy Matching Policy

- Case-insensitive normalized matching plus token-level Levenshtein similarity.
- **Numeric Token Safety:** Numeric identifiers (e.g., `"7"` in `"Spice House 7"` vs `"64"` in `"Spice House 64"`) require exact token equality and never fuzzy-match.
- **No Silent Restaurant Substitution:** When `restaurantName` does not yield a confident match (or two fuzzy candidates are nearly tied within `0.08` similarity), `searchRestaurants` returns `results: []` alongside `nameResolution.status` (`exact`, `confident_fuzzy`, `ambiguous`, `uncertain_fuzzy`, `no_confident_match`) and candidate metadata rather than silently substituting a different restaurant.
- `POST /api/restaurants` / `GET /api/restaurants` free-form `description` is **withheld by default** (`description: null`, `merchantSummary` provided) so unnecessary untrusted merchant text is never exposed to LLMs; passing `includeMerchantDescription=true` returns plain-text sanitized copy (`descriptionTrust: "untrusted_merchant_data"`).
- Allergen normalization maps supported aliases/plurals (`peanuts`, `tree nuts`, `cashews`, `milk`, `lactose`, `soya`, `prawns`, etc.) to canonical dataset tags and **fails safely** (`422 ALLERGEN_VIOLATION`) on unsupported allergen terms (e.g., `sesame`, `mustard`) or unknown dish metadata. Does not claim kitchen cross-contamination verification.
- Restaurants matching dish-level filters must have `matchingDishCount >= 1`.

### Timestamp-Driven Order Lifecycle & Cancellation Policy

- Forward progression computed deterministically from `orders.placed_at` (no background timers or continuously running server required) and materialized into PostgreSQL (`orders.status` + `order_status_history`) inside a locked transaction on retrieval/cancellation:
  - `t >= 0s`: `PLACED`
  - `t >= 15s`: `ACCEPTED`
  - `t >= 45s`: `PREPARING`
  - `t >= 120s`: `OUT_FOR_DELIVERY`
  - `t >= 240s`: `DELIVERED`
- **Eligible Cancellation States:** Only `PLACED` and `ACCEPTED`. Cancellation in `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, or `CANCELLED` returns `409 CANNOT_CANCEL_STAGE`.

---

## 2. Endpoints

### `GET /api/restaurants`

Search restaurants and matching dishes.

**Query Parameters (all optional, strictly validated):**

- `query` / `q` (free text matching restaurant name, cuisine, or dish name)
- `restaurantName` / `restaurant_name`
- `dishName` / `dish_name`
- `city` (`Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai`, `Pune`; defaults to user's profile city)
- `lat`, `lng` (must be provided together; overrides user delivery coordinates for ETA/distance)
- `cuisine`
- `diet` (`veg` | `nonveg` | `jain` | `eggetarian`)
- `vegType` / `veg_type` (`veg` | `egg` | `nonveg`)
- `jainFriendly` / `jain_friendly` (`true` | `false`)
- `excludeAllergens` / `exclude_allergens` (comma-separated list, merged with profile allergens when `respectProfile=true`)
- `minRating` / `min_rating` (`0..5`)
- `maxPrice` / `max_price` (INR)
- `spiceLevel` / `minSpiceLevel` / `maxSpiceLevel` (`0..5`)
- `maxEtaMinutes` / `max_eta_minutes` (integer)
- `openOnly` / `open_only` (default `true`)
- `respectProfile` / `respect_profile` (default `true`)
- `sortBy` (`relevance` | `rating` | `eta` | `price` | `distance`), `sortOrder` (`asc` | `desc`)
- `limit` (`1..50`, default `10`), `offset` (`0..1000`, default `0`)

**Response (`200 OK`):** `{ city, deliveryLocation, appliedConstraints, nameResolution?, pagination: { total, limit, offset, hasMore }, results: [...] }`. Restaurant descriptions include `descriptionTrust: "untrusted_merchant_data"`.

---

### `GET /api/restaurants/:id/menu`

Fetch menu dishes for restaurant `:id` (e.g., `R001`).

**Query Parameters (optional):** `query`/`q`, `vegType`, `jainFriendly`, `maxPrice`, `spiceLevel`/`minSpiceLevel`/`maxSpiceLevel`, `maxEtaMinutes`, `includeIncompatible` (default `false`).

**Response (`200 OK`):** `{ restaurant: { id, name, city, cuisine, description, descriptionTrust, isOpen, distanceKm, travelMinutes, ... }, dishes: [{ id, name, vegType, jainFriendly, spiceLevel, allergens, priceInr, pricePaise, prepMinutes, etaMinutes, rating, safeForUser, blockedReasons }] }`.

---

### `GET /api/cart`

Return the authenticated user's active cart, live totals, ETA, `cartHash`, `exceedsUserBudget`, `exceedsHighValueThreshold`, and `hasActiveConfirmation`.

---

### `POST /api/cart`

Add or increment a dish in the active cart. Rejects closed restaurants (`409 RESTAURANT_CLOSED`), allergens (`422 ALLERGEN_VIOLATION`), diet violations (`422 DIET_VIOLATION`), mixed restaurants without `replaceCart: true` (`409 RESTAURANT_CONFLICT`), invalid quantities (`1..50`), and any price fields (`400 VALIDATION_ERROR`).

**Request Body:** `{ "dishId": "D0001", "quantity": 1, "replaceCart"?: false }` (also accepts snake_case `dish_id`, `replace_cart`).

---

### `PATCH /api/cart/items/:dishId`

Set item quantity (`1..50`) transactionally, re-verifying restaurant open status and dietary/allergen safety.

**Request Body:** `{ "quantity": 2 }`

---

### `DELETE /api/cart/items/:dishId`

Remove a single item from the active cart (resets `cart.restaurantId` to `null` if last item).

---

### `POST /api/cart/replace`

Atomically swap `oldDishId` for `newDishId` inside a PostgreSQL transaction. If validation or guardrails fail on `newDishId`, the transaction rolls back and `oldDishId` remains intact.

**Request Body:** `{ "oldDishId": "D0001", "newDishId": "D0005", "quantity": 1 }` (also accepts `old_dish_id`, `new_dish_id`).

---

### `DELETE /api/cart`

Clear all items from the active user's cart and invalidate pending confirmations.

---

### `POST /api/orders/preview`

Validate cart guardrails, enforce any explicit `orderBudgetInr`, compute canonical `cartHash`, `bindingHash` (user identity, cart version, profile restrictions, delivery address, authoritative prices), and ETA, and persist a CSPRNG single-use, TTL-bound `confirmationId` (`200 OK` -> `{ preview }`).

**Optional Request Body:** `{ "orderBudgetInr"?: 500, "statedAllergens"?: ["dairy"] }`

---

### `POST /api/orders/confirmations/:id/acknowledge`

Record an explicit, separate user acknowledgement state (`highValueState: "acknowledged"` for `> ₹2,000` and/or `defaultBudgetState: "acknowledged"` when exceeding stored default budget) after verifying live `bindingHash`, cart, profile, availability, and TTL.

**Request Body:** `{ "confirmHighValue"?: true, "confirmDefaultBudgetExceeded"?: true }`

---

### `POST /api/orders`

Place an order strictly via a valid, unexpired, unconsumed, binding-verified `confirmationId` (`201 Created` -> `{ order }`). Enforces:

- Stored default budget exceeded: requires `defaultBudgetState === "acknowledged"` or `confirmDefaultBudgetExceeded: true` (`409 DEFAULT_BUDGET_CONFIRMATION_REQUIRED`).
- Explicit order budget exceeded: always rejected (`422 ORDER_BUDGET_EXCEEDED`).
- High-value (`> ₹2,000`): requires `highValueState === "acknowledged"` or `confirmHighValue: true` (`409 HIGH_VALUE_CONFIRMATION_REQUIRED`).
- Profile, price, cart, or address drift since preview: rejected (`409 CONFIRMATION_INVALIDATED` / `409 CART_CHANGED_SINCE_PREVIEW`).

**No endpoint exists to place an order without a verified `confirmationId`.**

**Request Body:** `{ "confirmationId": "<uuid>", "confirmHighValue"?: true, "confirmDefaultBudgetExceeded"?: true, "orderBudgetInr"?: 500, "statedAllergens"?: [...] }`

---

### `GET /api/orders`

Paginated order history (`limit`, `offset`) for the authenticated user, with synchronized lifecycle statuses, item snapshots, and status history.

---

### `GET /api/orders/:id`

Retrieve a single order owned by the authenticated user (cross-user access returns `404 NOT_FOUND`), synchronizing elapsed timestamp progression and returning `timeline` and `statusHistory`.

---

### `POST /api/orders/:id/cancel`

Cancel an eligible order (`PLACED` or `ACCEPTED` only). Rejects `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, or already `CANCELLED` with `409 CANNOT_CANCEL_STAGE`. Cross-user `id` returns `404 NOT_FOUND`.

**Optional Body:** `{ "reason"?: "..." }`
