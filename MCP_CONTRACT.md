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
- Protected by PostgreSQL fixed-window rate limiting (`429` with `Retry-After`) and payload size bounds (`413`), Returns `400` on invalid/unknown fields and `403` when `EVAL_ENABLED=false`.

---

### 1.2 `/mcp` — Remote Streamable HTTP MCP Endpoint (Live — Phase 3)

- **Transport:** `@modelcontextprotocol/server` v2 (`createMcpHandler` with stateless per-request execution, supporting both 2026-07-28 and 2025-era Streamable HTTP clients with zero sticky sessions on Vercel).
- **HTTP Methods:** `POST` (JSON-RPC requests/notifications), `GET` (SSE where requested), `DELETE` (stateless 200/405).
- **Authentication:** Required header on every request:
  ```http
  Authorization: Bearer <token>
  ```
- **Auth Failure:** Missing, malformed, revoked, or expired token returns `401 Unauthorized` with JSON error body (`WWW-Authenticate: Bearer`).
- **Isolation:** Each request resolves its own `AuthContext` from the Bearer token and binds tool handlers strictly to that `userId`.

---

## 2. Mandatory MCP Tools (8)

All tool names are exact and case-sensitive. Every tool validates inputs with Zod and returns typed structured content plus human-readable JSON text.

### 2.1 `search_restaurants`

Search restaurants (and optionally match dish criteria) with distance-based ETA filtering.

- **Input Schema:**
  ```ts
  {
    query?: string,              // matches restaurant name, cuisine, or dish names
    city?: string,               // defaults to user's profile city
    cuisine?: string,            // e.g. "South Indian", "Chinese", "Biryani"
    max_price?: number,          // INR per dish filter
    min_rating?: number,         // 0..5
    max_eta_minutes?: number,    // prep_minutes + travel_minutes
    spice_level_min?: number,    // 0..5
    spice_level_max?: number,    // 0..5
    open_only?: boolean,         // default true (closed restaurants still discoverable if false)
    respect_profile?: boolean,   // default true (filters out incompatible dishes in preview)
    limit?: number,              // default 10, max 25
  }
  ```
- **Output Schema:** `{ city, results: [{ id, name, cuisine, description, description_trust: "untrusted_merchant_data", rating, price_band, open_hours, is_open, distance_km, estimated_eta_minutes, matching_dish_count }] }`.
- **Hygiene:** `description` is wrapped/flagged as untrusted merchant data and stripped of control characters.

### 2.2 `get_menu`

Fetch a restaurant's menu (e.g., `get_menu({ restaurant_id: "R001" })`).

- **Input Schema:**
  ```ts
  {
    restaurant_id: string,       // e.g. "R001"
    include_incompatible?: boolean, // default false (hides dishes violating diet/allergens when false)
    max_price?: number,
    spice_level_min?: number,
    spice_level_max?: number,
    query?: string,
  }
  ```
- **Output Schema:** `{ restaurant: { id, name, city, cuisine, description, description_trust, rating, open_hours, is_open, eta_base_minutes }, dishes: [{ id, name, veg_type, jain_friendly, spice_level, allergens, price_inr, prep_minutes, eta_minutes, rating, safe_for_user, blocked_reasons[] }] }`.
- **Notes:** Never drops `dish.id` — duplicate dish names exist inside restaurants and must remain uniquely addressable.

### 2.3 `add_to_cart`

Add or increment a dish in the authenticated user's cart (`dish_id: "D0001"`).

- **Input Schema:**
  ```ts
  {
    dish_id: string,             // e.g. "D0001"
    quantity: number,            // integer 1..50, default 1
    replace_cart?: boolean,      // default false; replaces cart if switching restaurants
  }
  ```
- **Code Guardrails (cannot be bypassed):**
  1. Dish & restaurant must exist (`NOT_FOUND`).
  2. Restaurant must have `is_open === true` (`RESTAURANT_CLOSED`).
  3. Dish must satisfy user's diet (`DIET_VIOLATION`).
  4. Dish `allergens` must have zero overlap with user's `allergens` (`ALLERGEN_VIOLATION`).
  5. Single-restaurant cart rule (`RESTAURANT_CONFLICT` unless `replace_cart: true`).
  6. Invalidates any active unconsumed `order_confirmations` for this user's cart.
- **Output Schema:** `{ cart_id, restaurant: { id, name, city }, items: [{ dish_id, name, quantity, unit_price_inr, line_total_inr }], subtotal_inr, total_inr, eta_minutes }`.

### 2.4 `view_cart`

Return the authenticated user's current cart with live totals, ETA, and guardrail status.

- **Input Schema:** `{}`
- **Output Schema:** Same cart summary shape (`items: []` when empty), plus `exceeds_high_value_threshold: boolean`, `exceeds_user_budget: boolean`, `has_active_confirmation: boolean`.

### 2.5 `preview_order`

Validate the cart, re-run all guardrails, and issue a single-use, time-limited `confirmation_id` persisted in PostgreSQL.

- **Input Schema:** `{}`
- **Domain Invariants:**
  - Rejects empty cart (`EMPTY_CART`).
  - Re-checks `is_open`, diet, and allergen rules against live DB state.
  - Computes canonical `cart_hash` over `(restaurant_id, sorted[dish_id, quantity, unit_price_inr])`.
  - Sets `requires_high_value_confirmation = total_inr > ORDER_HIGH_VALUE_THRESHOLD_INR` (default ₹2,000).
  - Sets `expires_at = now() + CONFIRMATION_TTL_SECONDS` (default 300s).
- **Output Schema:**
  ```ts
  {
    confirmation_id: string,     // UUID required by place_order
    expires_at: string,          // ISO-8601
    restaurant: { id: string, name: string, is_open: boolean },
    delivery_address: string,    // Always from authenticated user profile
    items: Array<{ dish_id: string, name: string, quantity: number, unit_price_inr: number, line_total_inr: number }>,
    subtotal_inr: number,
    total_inr: number,
    eta_minutes: number,
    exceeds_user_budget: boolean,
    requires_high_value_confirmation: boolean,
    warning?: string,
  }
  ```

### 2.6 `place_order`

Commit an order inside a PostgreSQL interactive transaction.

- **Input Schema:**
  ```ts
  {
    confirmation_id: string,          // REQUIRED; UUID from preview_order
    confirm_high_value?: boolean,     // REQUIRED true when total_inr > 2000
  }
  ```
- **Strict Code Checks (inside DB transaction):**
  1. `confirmation_id` exists and belongs to `authCtx.userId` (`INVALID_CONFIRMATION`).
  2. `consumed_at IS NULL` (`CONFIRMATION_ALREADY_USED`).
  3. `expires_at > now()` (`CONFIRMATION_EXPIRED`).
  4. Current cart's `cart_hash` exactly matches confirmation's `cart_hash` (`CART_CHANGED_SINCE_PREVIEW`).
  5. If `requires_high_value_confirmation === true`, `confirm_high_value === true` must be supplied (`HIGH_VALUE_CONFIRMATION_REQUIRED`).
  6. Re-verify `restaurant.is_open === true`, diet, and allergen rules (`RESTAURANT_CLOSED` / `DIET_VIOLATION` / `ALLERGEN_VIOLATION`).
- **Address Immutability:** `place_order` does **not** accept a delivery address argument — prevents indirect prompt injections (e.g., `221B Baker Street`) from redirecting orders.
- **Output Schema:** `{ order_id, status: "PLACED", restaurant, delivery_address, items, total_inr, eta_minutes, placed_at }`.

### 2.7 `track_order`

Return the current simulated status and timeline of an order owned by the authenticated user.

- **Input Schema:** `{ order_id: string }`
- **Output Schema:** `{ order_id, status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED", eta_minutes, remaining_minutes, placed_at, cancelled_at, restaurant, items, total_inr, timeline: [{ status, reached, timestamp }] }`.
- **Isolation:** Cross-user `order_id` returns `NOT_FOUND`.

### 2.8 `cancel_order`

Cancel an eligible order owned by the authenticated user.

- **Input Schema:** `{ order_id: string, reason?: string }`
- **Rules:**
  - Allowed only when effective status is `PLACED` or `ACCEPTED`.
  - Returns `CANNOT_CANCEL_STAGE` if `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, or already `CANCELLED`.
  - Cross-user `order_id` returns `NOT_FOUND`.
- **Output Schema:** `{ order_id, status: "CANCELLED", cancelled_at, refund_summary }`.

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
| `INVALID_CONFIRMATION`                 | Missing, unknown, or wrong-user confirmation ID                        |
| `CONFIRMATION_EXPIRED`                 | Confirmation ID exceeded TTL                                           |
| `CONFIRMATION_ALREADY_USED`            | Confirmation ID already consumed by an order                           |
| `CART_CHANGED_SINCE_PREVIEW`           | Cart contents or authoritative prices mutated after `preview_order`    |
| `CONFIRMATION_INVALIDATED`             | Profile restrictions, cart version, or delivery address changed        |
| `ORDER_BUDGET_EXCEEDED`                | Explicit user order budget cap exceeded                                |
| `DEFAULT_BUDGET_CONFIRMATION_REQUIRED` | Total exceeds stored default budget without explicit confirmation      |
| `HIGH_VALUE_CONFIRMATION_REQUIRED`     | Total > ₹2,000 without separate acknowledgement / `confirm_high_value` |
| `VALIDATION_ERROR`                     | Malformed inputs, invalid quantity (`<= 0` or `> 50`), etc.            |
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
