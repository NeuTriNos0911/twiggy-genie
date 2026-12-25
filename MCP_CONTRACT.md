# MCP Server & Eval Token Contract

> **Status (Phase 3):** `POST /api/eval/token`, JWT Bearer authentication (`/api/auth/*`, `/api/profile`), and the authenticated remote Streamable HTTP MCP server (`/mcp`) are **LIVE**.

---

## 1. Required Endpoints

### 1.1 `POST /api/eval/token` (Live — Phase 1)

Creates a fresh, isolated user matching the supplied profile and returns a JWT Bearer token usable on `/api/profile` and `/mcp`.

**Request Body (`application/json`):**

```json
{
  "diet": "veg",
  "allergens": ["peanut"],
  "city": "Bengaluru",
  "budget": 500
}
```

| Field       | Type                                          | Required | Notes                                                                                            |
| ----------- | --------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------ |
| `diet`      | `"veg" \| "jain" \| "eggetarian" \| "nonveg"` | Yes      | `"eggetarian"` maps to allowing `veg` + `egg` dishes.                                            |
| `allergens` | `string[]`                                    | Yes      | Normalized lowercase (e.g., `peanut`, `dairy`, `gluten`, `soy`, `egg`, `tree_nut`, `shellfish`). |
| `city`      | `string`                                      | Yes      | Must match one of the 6 supported cities (case-insensitive normalization).                       |
| `budget`    | `number` (positive integer, INR)              | No       | Default user budget preference (stored internally in paise minor units).                         |
| `address`   | `string`                                      | No       | Defaults to `"<City> Central (Simulated Delivery Location)"`.                                    |
| `lat`/`lng` | `number`                                      | No       | Defaults to the city's documented centroid coordinates when omitted.                             |

**Response (`200 OK`):**

```json
{
  "token": "<HS256_JWT_BEARER_TOKEN>"
}
```

- Returns the exact required `{"token": "..."}` JSON object.
- Every call creates a brand-new `users` row (`is_eval = true`, `email = null`), `delivery_addresses` row, and `user_profiles` row isolated from normal accounts.
- Callers can inspect the newly created isolated profile via `GET /api/profile` with `Authorization: Bearer <token>`.
- Protected by PostgreSQL fixed-window rate limiting (`429` with `Retry-After`) and payload size bounds (`413`). Returns `400` on invalid/unknown fields and `403` when `EVAL_ENABLED=false`.

---

### 1.2 `/mcp` — Remote Streamable HTTP MCP Endpoint (Live — Phase 3)

- **Transport:** `@modelcontextprotocol/server` v2 (`createMcpHandler` with stateless per-request execution, supporting both 2026-07-28 and 2025-era Streamable HTTP clients with zero sticky sessions on Vercel).
- **HTTP Methods:** `POST` (JSON-RPC requests/notifications), `GET` (SSE where requested), `DELETE` (stateless 200/405).
- **Authentication:** Required header on every request:
  ```http
  Authorization: Bearer <token>
  ```
- **Auth Failure:** Missing, malformed, revoked, or expired token returns `401 Unauthorized` with JSON error body (`WWW-Authenticate: Bearer`).
- **Isolation:** Each request resolves its own `AuthenticatedContext` from the Bearer token and binds tool handlers strictly to that `userId`.

---

## 2. MCP Tools (`8` Mandatory + `4` Supplementary Tools)

All tool names are exact and case-sensitive. Every tool registers strict Zod **input** and **output** schemas (`inputSchema` and `outputSchema`), carries MCP `annotations`, validates inputs server-side, and delegates to `src/services/*`. Successful responses emit both JSON text (`content`) and matching `structuredContent`.

### 2.1 `search_restaurants` (Mandatory)

Search restaurants (and matching dishes) with distance-based ETA filtering, price/spice/rating/diet/allergen checks, and safe numeric-aware restaurant name matching.

- **Annotations:** `readOnlyHint: true`, `idempotentHint: true`, `openWorldHint: false`.
- **Input Schema:**
  ```ts
  {
    query?: string,
    restaurant_name?: string,
    dish_name?: string,
    city?: string,               // defaults to user's profile city
    cuisine?: string,
    diet?: "veg" | "nonveg" | "jain" | "eggetarian", // cannot weaken stored user diet
    veg_type?: "veg" | "egg" | "nonveg",
    jain_friendly?: boolean,
    exclude_allergens?: string[],
    stated_allergens?: string[], // normalized aliases & unsupported fail-safe
    min_rating?: number,         // 0..5
    max_price?: number,          // INR
    spice_level_min?: number,    // 0..5
    spice_level_max?: number,    // 0..5
    max_eta_minutes?: number,    // prep_minutes + travel_minutes
    open_only?: boolean,         // default true
    respect_profile?: boolean,   // default true (backend diet/allergen floor always applies)
    sort_by?: "rating" | "eta" | "price" | "name",
    sort_order?: "asc" | "desc",
    limit?: number,              // 1..50, default 10
    offset?: number,             // 0..1000, default 0
  }
  ```
- **Output Schema:** `{ city, delivery_location: { lat, lng, source }, applied_constraints: { diet, excluded_allergens, unsupported_allergens_blocked, open_only, cross_contamination_disclaimer }, name_resolution?, pagination: { total, limit, offset, has_more }, results: [{ restaurant_id, name, city, cuisine, merchant_summary, description_trust: "untrusted_merchant_data", lat, lng, rating, price_band, open_hours, is_open, distance_km, travel_minutes, estimated_eta_minutes, max_eta_minutes, matching_dish_count, min_matching_price_inr, matching_dishes }] }`.
- **Prompt-Injection Hygiene:** Free-form `restaurant.description` is omitted from MCP responses; only neutral structured `merchant_summary` metadata is returned with `description_trust: "untrusted_merchant_data"`.

### 2.2 `get_menu` (Mandatory)

Fetch a restaurant's menu (e.g., `get_menu({ restaurant_id: "R001" })`).

- **Annotations:** `readOnlyHint: true`, `idempotentHint: true`, `openWorldHint: false`.
- **Input Schema:**
  ```ts
  {
    restaurant_id: string,          // e.g. "R001"
    query?: string,
    veg_type?: "veg" | "egg" | "nonveg",
    jain_friendly?: boolean,
    stated_allergens?: string[],
    max_price?: number,
    spice_level_min?: number,       // 0..5
    spice_level_max?: number,       // 0..5
    max_eta_minutes?: number,
    include_incompatible?: boolean, // default false
  }
  ```
- **Output Schema:** `{ restaurant: { restaurant_id, name, city, cuisine, merchant_summary, description_trust, lat, lng, rating, price_band, open_hours, is_open, distance_km, travel_minutes }, cross_contamination_disclaimer, dishes: [{ dish_id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price_inr, price_paise, prep_minutes, eta_minutes, rating, safe_for_user, blocked_reasons }] }`.
- **Notes:** Never drops `dish_id` — duplicate dish names exist inside restaurants and remain uniquely addressable by ID.

### 2.3 `add_to_cart` (Mandatory)

Add or increment a dish in the authenticated user's cart (`dish_id: "D0001"`).

- **Annotations:** `readOnlyHint: false`, `destructiveHint: false`, `openWorldHint: false`.
- **Input Schema:**
  ```ts
  {
    dish_id: string,             // e.g. "D0001"
    quantity?: number,           // integer 1..50, default 1
    replace_cart?: boolean,      // default false; clears previous restaurant items if true
    stated_allergens?: string[],
  }
  ```
- **Code Guardrails (cannot be bypassed):**
  1. Dish & restaurant must exist (`NOT_FOUND`).
  2. Quantity must be an integer `1..50` (`INVALID_QUANTITY`).
  3. Restaurant must have `is_open === true` (`RESTAURANT_CLOSED`).
  4. Dish must satisfy user's diet (`DIET_VIOLATION`).
  5. Dish `allergens` must have zero overlap with user's stored/stated allergens, failing safely on unsupported allergen terms (`ALLERGEN_VIOLATION`).
  6. Single-restaurant cart rule (`RESTAURANT_CONFLICT` unless `replace_cart: true`).
  7. Invalidates any active unconsumed `order_confirmations` for this user's cart.
- **Output Schema:** Same `CartSummary` schema as `view_cart`.

### 2.4 `view_cart` (Mandatory)

Return the authenticated user's current cart with live totals, ETA, and guardrail status.

- **Annotations:** `readOnlyHint: true`, `idempotentHint: true`, `openWorldHint: false`.
- **Input Schema:** `{}`
- **Output Schema:** `{ cart_id, restaurant: { restaurant_id, name, city, cuisine, is_open, distance_km, travel_minutes } | null, items: [{ dish_id, name, veg_type, jain_friendly, spice_level, allergens, quantity, unit_price_inr, unit_price_paise, line_total_inr, line_total_paise, prep_minutes }], total_quantity, subtotal_inr, subtotal_paise, total_inr, total_paise, prep_minutes, eta_minutes, cart_hash, default_budget_inr, exceeds_user_budget, requires_default_budget_confirmation, exceeds_high_value_threshold, has_active_confirmation, cross_contamination_disclaimer }`.

### 2.5 `preview_order` (Mandatory)

Validate the cart, re-run all guardrails, check explicit order budget if given, and issue a single-use, time-limited `confirmation_id` persisted in PostgreSQL.

- **Annotations:** `readOnlyHint: false`, `idempotentHint: false`, `openWorldHint: false`.
- **Input Schema:** `{ order_budget_inr?: number, stated_allergens?: string[] }`
- **Domain Invariants:**
  - Rejects empty cart (`EMPTY_CART`).
  - Re-checks `is_open`, diet, and allergen rules against live DB state.
  - Enforces explicit `order_budget_inr` ceiling (`ORDER_BUDGET_EXCEEDED`).
  - Computes canonical `cart_hash` and cryptographic `bindingHash` over user, cart, profile restrictions, budget caps, and delivery address.
  - Sets `requires_default_budget_confirmation` and `requires_high_value_confirmation` (`total_inr > 2000`).
  - Sets `expires_at = now() + CONFIRMATION_TTL_SECONDS` (default 300s).
- **Output Schema:** `{ confirmation_id, expires_at, restaurant: { restaurant_id, name, city, is_open }, delivery_address, delivery_coordinates: { lat, lng }, items, subtotal_inr, subtotal_paise, total_inr, total_paise, eta_minutes, default_budget_inr, order_budget_inr, high_value_threshold_inr, exceeds_user_budget, requires_default_budget_confirmation, default_budget_state, requires_high_value_confirmation, high_value_state, cross_contamination_disclaimer, warning? }`.

### 2.6 `place_order` (Mandatory)

Commit an order inside a PostgreSQL interactive transaction.

- **Annotations:** `readOnlyHint: false`, `destructiveHint: false`, `openWorldHint: false`.
- **Input Schema:**
  ```ts
  {
    confirmation_id: string,                  // REQUIRED; UUID from preview_order
    confirm_high_value?: boolean,             // REQUIRED true when total_inr > 2000
    confirm_default_budget_exceeded?: boolean,
    order_budget_inr?: number,                // Optional tight budget (cannot raise preview budget)
    stated_allergens?: string[],
  }
  ```
- **Strict Code Checks (inside DB transaction):**
  1. `confirmation_id` exists and belongs to `authCtx.userId` (`INVALID_CONFIRMATION`).
  2. `consumed_at IS NULL` (`CONFIRMATION_ALREADY_USED`).
  3. `expires_at > now()` (`CONFIRMATION_EXPIRED`).
  4. Authoritative cart & prices unchanged (`CART_CHANGED_SINCE_PREVIEW`), and `bindingHash` matches (`CONFIRMATION_INVALIDATED`).
  5. Explicit confirmation satisfied for default budget (`DEFAULT_BUDGET_CONFIRMATION_REQUIRED`) and `> ₹2,000` high value (`HIGH_VALUE_CONFIRMATION_REQUIRED`).
  6. Re-verify `restaurant.is_open === true`, diet, and allergen rules (`RESTAURANT_CLOSED` / `DIET_VIOLATION` / `ALLERGEN_VIOLATION`).
- **Address Immutability:** `place_order` does **not** accept a delivery address argument — prevents indirect prompt injections (e.g., `221B Baker Street`) from redirecting orders.
- **Output Schema:** `{ order_id, status, restaurant: { restaurant_id, name, city, cuisine }, delivery_address, delivery_coordinates, items, subtotal_inr, subtotal_paise, total_inr, total_paise, eta_minutes, remaining_minutes, placed_at, cancelled_at, cancellation_reason, timeline, status_history }`.

### 2.7 `track_order` (Mandatory)

Return the current simulated status and timeline of an order owned by the authenticated user.

- **Annotations:** `readOnlyHint: true`, `idempotentHint: true`, `openWorldHint: false`.
- **Input Schema:** `{ order_id: string }`
- **Output Schema:** Same `OrderDetail` shape as `place_order`.
- **Isolation:** Cross-user `order_id` returns `NOT_FOUND`.

### 2.8 `cancel_order` (Mandatory)

Cancel an eligible order owned by the authenticated user.

- **Annotations:** `readOnlyHint: false`, `destructiveHint: true`, `openWorldHint: false`.
- **Input Schema:** `{ order_id: string, reason?: string }`
- **Rules:**
  - Allowed only when effective status is `PLACED` or `ACCEPTED`.
  - Returns `CANNOT_CANCEL_STAGE` if `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, or already `CANCELLED`.
  - Cross-user `order_id` returns `NOT_FOUND`.
- **Output Schema:** `{ order: OrderDetail, refund_summary: { refund_amount_inr, refund_amount_paise, status: "INITIATED" } }`.

### 2.9 Supplementary Multi-Turn Cart & Order Tools (4)

Built on the exact same `src/services/cart.ts` and `src/services/orders.ts` transactions and safety rules:

- **`update_cart_item`** (`{ dish_id, quantity, stated_allergens? }`): Updates an existing cart item's integer quantity (`1..50`) with open-restaurant, diet, and allergen re-validation.
- **`remove_from_cart`** (`{ dish_id }`): Removes an item from the cart and clears `restaurant_id` when empty.
- **`replace_cart_item`** (`{ old_dish_id, new_dish_id, quantity?, stated_allergens? }`): Atomically swaps a dish in a single transaction, rejecting unsafe or conflicting swaps without mutating the existing cart.
- **`list_orders`** (`{ limit?, offset?, confirmation_id? }`, `readOnlyHint: true`): Lists recent orders owned by the authenticated user (including additive `confirmation_id` and `cart_hash` fields on each `OrderDetail` object) so assistants can verify whether a preview token/cart hash was already placed even after the cart is cleared.

All `OrderDetail` outputs (`place_order`, `track_order`, `cancel_order.order`, and `list_orders.orders[]`) now include:

- `confirmation_id`: the exact preview confirmation UUID consumed by that order.
- `cart_hash`: the SHA-256 canonical cart hash bound to that confirmation (or `null` if unavailable).

---

## 3. Standard Error Taxonomy

All guardrail and business-rule errors return MCP tool result `{ isError: true, content: [...], structuredContent: { error_code, message, details? } }`:

| `error_code`                           | Meaning                                                                |
| -------------------------------------- | ---------------------------------------------------------------------- |
| `UNAUTHORIZED`                         | Missing or invalid Bearer token                                        |
| `NOT_FOUND`                            | Entity missing or belongs to another user                              |
| `RESTAURANT_CLOSED`                    | Restaurant has `is_open: false`                                        |
| `ALLERGEN_VIOLATION`                   | Dish contains user profile allergen                                    |
| `DIET_VIOLATION`                       | Dish violates user diet (`veg`, `jain`, `eggetarian`)                  |
| `RESTAURANT_CONFLICT`                  | Cart already holds items from another restaurant                       |
| `EMPTY_CART`                           | `preview_order` called with empty cart                                 |
| `INVALID_QUANTITY`                     | Quantity is not an integer within `1..50`                              |
| `INVALID_CONFIRMATION`                 | Missing, unknown, or wrong-user confirmation ID                        |
| `CONFIRMATION_EXPIRED`                 | Confirmation ID exceeded TTL                                           |
| `CONFIRMATION_ALREADY_USED`            | Confirmation ID already consumed by an order                           |
| `CART_CHANGED_SINCE_PREVIEW`           | Cart contents or authoritative prices mutated after `preview_order`    |
| `CONFIRMATION_INVALIDATED`             | Profile restrictions, cart version, or delivery address changed        |
| `ORDER_BUDGET_EXCEEDED`                | Explicit user order budget cap exceeded                                |
| `DEFAULT_BUDGET_CONFIRMATION_REQUIRED` | Total exceeds stored default budget without explicit confirmation      |
| `HIGH_VALUE_CONFIRMATION_REQUIRED`     | Total > ₹2,000 without separate acknowledgement / `confirm_high_value` |
| `VALIDATION_ERROR`                     | Malformed inputs or invalid parameter combination                      |
| `CANNOT_CANCEL_STAGE`                  | Order past cancellable stage (`PLACED`/`ACCEPTED`)                     |

---

## 4. Client Connection Examples (Live)

### Obtain an Eval Bearer Token (Phase 1+)

```bash
curl -s -X POST "http://localhost:3000/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

### MCP Inspector

```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP
# URL: https://<your-app>.vercel.app/mcp
# Header: Authorization: Bearer <token>
```

### Claude Desktop / Cursor (`mcp.json`)

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<your-app>.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <token>"
      }
    }
  }
}
```

## Submission safety clarification

All eight required names are preserved. Four supplementary tools are exposed: `update_cart_item`, `remove_from_cart`, `replace_cart_item`, and `list_orders` (12 total). The effective authenticated profile includes checkout allergen exclusions declared in chat. Every checkout path enforces a persisted explicit total cap, even if `order_budget_inr` is omitted or increased by the caller; a supplied lower cap can tighten it. `view_cart` additionally exposes `stated_allergens` and nullable `order_budget_inr`. These fields require migration `0003_checkout_constraints` before deployment. See `SUBMISSION.md` for current verification and release gates.
