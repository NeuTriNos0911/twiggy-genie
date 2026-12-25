import { z } from "zod";
import { DIET_VALUES, DISH_VEG_VALUES, ORDER_STATUS_VALUES } from "@/db/schema";

const optionalTrimmedString = (maxLength: number) => z.string().trim().min(1).max(maxLength);

const allergenListSchema = z.array(z.string().trim().min(1).max(60)).max(20);

export const searchRestaurantsToolSchema = z
  .object({
    query: optionalTrimmedString(120)
      .optional()
      .describe("General search term matching dish names, cuisines, or restaurant names."),
    restaurant_name: optionalTrimmedString(120)
      .optional()
      .describe("Specific restaurant name query."),
    dish_name: optionalTrimmedString(120).optional().describe("Specific dish name filter."),
    city: optionalTrimmedString(80)
      .optional()
      .describe("Target delivery city (e.g., Bengaluru, Mumbai, Delhi, Hyderabad, Pune)."),
    cuisine: optionalTrimmedString(80)
      .optional()
      .describe("Cuisine filter (e.g., North Indian, South Indian, Chinese)."),
    diet: z
      .enum(DIET_VALUES)
      .optional()
      .describe("Requested diet filter; cannot weaken the authenticated user's stored diet."),
    veg_type: z
      .enum(DISH_VEG_VALUES)
      .optional()
      .describe("Dish dietary type filter: veg, egg, or nonveg."),
    jain_friendly: z.boolean().optional().describe("Filter strictly to Jain-friendly dishes."),
    exclude_allergens: allergenListSchema
      .optional()
      .describe("Additional allergens to exclude beyond the user's stored profile."),
    stated_allergens: allergenListSchema
      .optional()
      .describe("Allergens explicitly mentioned in the conversation."),
    min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating (0 to 5)."),
    max_price: z.number().positive().optional().describe("Maximum dish price in INR."),
    spice_level_min: z
      .number()
      .int()
      .min(0)
      .max(5)
      .optional()
      .describe("Minimum spice level from 0 to 5."),
    spice_level_max: z
      .number()
      .int()
      .min(0)
      .max(5)
      .optional()
      .describe("Maximum spice level from 0 to 5."),
    max_eta_minutes: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Maximum estimated delivery ETA in minutes."),
    open_only: z
      .boolean()
      .default(true)
      .describe("When true (default), only return open restaurants."),
    respect_profile: z
      .boolean()
      .default(true)
      .describe("Apply stored diet/allergen profile restrictions (backend floor always applies)."),
    sort_by: z.enum(["rating", "eta", "price", "name"]).optional().describe("Stable sort field."),
    sort_order: z.enum(["asc", "desc"]).optional().describe("Sort direction."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(10)
      .describe("Maximum number of restaurants to return (1-50)."),
    offset: z.number().int().min(0).max(1000).default(0).describe("Pagination offset (0-1000)."),
  })
  .strict();

export const getMenuToolSchema = z
  .object({
    restaurant_id: optionalTrimmedString(32).describe("Authoritative restaurant ID (e.g., R001)."),
    query: optionalTrimmedString(120)
      .optional()
      .describe("Optional dish name search query within this menu."),
    veg_type: z
      .enum(DISH_VEG_VALUES)
      .optional()
      .describe("Optional dish veg_type filter: veg, egg, or nonveg."),
    jain_friendly: z.boolean().optional().describe("Optional filter for Jain-friendly dishes."),
    stated_allergens: allergenListSchema
      .optional()
      .describe("Allergens explicitly stated in conversation."),
    max_price: z.number().positive().optional().describe("Optional maximum dish price in INR."),
    spice_level_min: z
      .number()
      .int()
      .min(0)
      .max(5)
      .optional()
      .describe("Optional minimum spice level (0-5)."),
    spice_level_max: z
      .number()
      .int()
      .min(0)
      .max(5)
      .optional()
      .describe("Optional maximum spice level (0-5)."),
    max_eta_minutes: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Optional maximum ETA in minutes."),
    include_incompatible: z
      .boolean()
      .default(false)
      .describe("When true, also return diet/allergen-blocked dishes marked safe_for_user=false."),
  })
  .strict();

export const addToCartToolSchema = z
  .object({
    dish_id: optionalTrimmedString(32).describe("Authoritative dish ID (e.g., D0001)."),
    quantity: z.number().default(1).describe("Integer quantity between 1 and 50 (default 1)."),
    replace_cart: z
      .boolean()
      .default(false)
      .describe("If true and cart has another restaurant, clears previous items first."),
    stated_allergens: allergenListSchema
      .optional()
      .describe("Allergens stated in conversation to enforce against this dish."),
  })
  .strict();

export const viewCartToolSchema = z.object({}).strict();

export const previewOrderToolSchema = z
  .object({
    order_budget_inr: z
      .number()
      .positive()
      .optional()
      .describe("Optional user-specified budget ceiling for this order in INR."),
    stated_allergens: allergenListSchema
      .optional()
      .describe("Allergens explicitly mentioned in conversation to revalidate."),
  })
  .strict();

export const placeOrderToolSchema = z
  .object({
    confirmation_id: optionalTrimmedString(128).describe(
      "Opaque confirmation UUID issued by preview_order for the current cart and profile.",
    ),
    confirm_high_value: z
      .boolean()
      .optional()
      .describe("Explicit user confirmation required when total exceeds INR 2,000."),
    confirm_default_budget_exceeded: z
      .boolean()
      .optional()
      .describe("Explicit user decision when total exceeds stored default budget."),
    order_budget_inr: z
      .number()
      .positive()
      .optional()
      .describe("Optional tight budget check in INR (cannot exceed previewed budget)."),
    stated_allergens: allergenListSchema
      .optional()
      .describe("Allergens stated in conversation to re-enforce at placement."),
  })
  .strict();

export const trackOrderToolSchema = z
  .object({
    order_id: optionalTrimmedString(128).describe(
      "Order UUID belonging to the authenticated user.",
    ),
  })
  .strict();

export const listOrdersToolSchema = z
  .object({
    limit: z
      .number()
      .int()
      .min(1)
      .max(20)
      .default(5)
      .describe("Maximum number of recent orders to return (1-20)."),
    offset: z.number().int().min(0).max(1000).default(0).describe("Pagination offset (0-1000)."),
    confirmation_id: optionalTrimmedString(128)
      .optional()
      .describe("Optional preview confirmation UUID to check if that preview was already placed."),
  })
  .strict();

export const cancelOrderToolSchema = z
  .object({
    order_id: optionalTrimmedString(128).describe(
      "Order UUID belonging to the authenticated user.",
    ),
    reason: optionalTrimmedString(300).optional().describe("Optional cancellation reason."),
  })
  .strict();

export const updateCartItemToolSchema = z
  .object({
    dish_id: optionalTrimmedString(32).describe("Authoritative dish ID already in the cart."),
    quantity: z.number().describe("New integer quantity between 1 and 50."),
    stated_allergens: allergenListSchema
      .optional()
      .describe("Allergens stated in conversation to enforce against this dish."),
  })
  .strict();

export const removeFromCartToolSchema = z
  .object({
    dish_id: optionalTrimmedString(32).describe("Authoritative dish ID to remove from the cart."),
  })
  .strict();

export const replaceCartItemToolSchema = z
  .object({
    old_dish_id: optionalTrimmedString(32).describe("Authoritative dish ID currently in the cart."),
    new_dish_id: optionalTrimmedString(32).describe("Authoritative replacement dish ID."),
    quantity: z
      .number()
      .default(1)
      .describe("Integer quantity between 1 and 50 for the replacement dish (default 1)."),
    stated_allergens: allergenListSchema
      .optional()
      .describe("Allergens stated in conversation to enforce against the replacement dish."),
  })
  .strict();

// ---------------------------------------------------------------------------
// Typed Output Schemas
// ---------------------------------------------------------------------------

const dishSummaryOutputSchema = z.object({
  dish_id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  veg_type: z.enum(DISH_VEG_VALUES),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  price_inr: z.number(),
  price_paise: z.number(),
  prep_minutes: z.number(),
  eta_minutes: z.number(),
  rating: z.number(),
  safe_for_user: z.boolean(),
  blocked_reasons: z.array(z.string()),
});

export const searchRestaurantsOutputSchema = z.object({
  city: z.string(),
  delivery_location: z.object({
    lat: z.number(),
    lng: z.number(),
    source: z.enum(["request", "profile", "city_center"]),
  }),
  applied_constraints: z.object({
    diet: z.enum(DIET_VALUES),
    excluded_allergens: z.array(z.string()),
    unsupported_allergens_blocked: z.array(z.string()),
    open_only: z.boolean(),
    cross_contamination_disclaimer: z.string(),
  }),
  name_resolution: z
    .object({
      status: z.enum([
        "exact",
        "confident_fuzzy",
        "ambiguous",
        "uncertain_fuzzy",
        "no_confident_match",
      ]),
      requested_name: z.string(),
      candidates: z.array(
        z.object({
          restaurant_id: z.string(),
          name: z.string(),
          cuisine: z.string(),
          is_open: z.boolean(),
          similarity_score: z.number(),
        }),
      ),
    })
    .optional(),
  pagination: z.object({
    total: z.number(),
    limit: z.number(),
    offset: z.number(),
    has_more: z.boolean(),
  }),
  results: z.array(
    z.object({
      restaurant_id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      merchant_summary: z.string(),
      description_trust: z.literal("untrusted_merchant_data"),
      lat: z.number(),
      lng: z.number(),
      rating: z.number(),
      price_band: z.number(),
      open_hours: z.string(),
      is_open: z.boolean(),
      distance_km: z.number(),
      travel_minutes: z.number(),
      estimated_eta_minutes: z.number(),
      max_eta_minutes: z.number(),
      matching_dish_count: z.number(),
      min_matching_price_inr: z.number(),
      matching_dishes: z.array(dishSummaryOutputSchema),
    }),
  ),
});

export const restaurantMenuOutputSchema = z.object({
  restaurant: z.object({
    restaurant_id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    merchant_summary: z.string(),
    description_trust: z.literal("untrusted_merchant_data"),
    lat: z.number(),
    lng: z.number(),
    rating: z.number(),
    price_band: z.number(),
    open_hours: z.string(),
    is_open: z.boolean(),
    distance_km: z.number(),
    travel_minutes: z.number(),
  }),
  cross_contamination_disclaimer: z.string(),
  dishes: z.array(dishSummaryOutputSchema),
});

export const cartSummaryOutputSchema = z.object({
  cart_id: z.string().nullable(),
  restaurant: z
    .object({
      restaurant_id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      is_open: z.boolean(),
      distance_km: z.number(),
      travel_minutes: z.number(),
    })
    .nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      veg_type: z.enum(DISH_VEG_VALUES),
      jain_friendly: z.boolean(),
      spice_level: z.number(),
      allergens: z.array(z.string()),
      quantity: z.number(),
      unit_price_inr: z.number(),
      unit_price_paise: z.number(),
      line_total_inr: z.number(),
      line_total_paise: z.number(),
      prep_minutes: z.number(),
    }),
  ),
  total_quantity: z.number(),
  subtotal_inr: z.number(),
  subtotal_paise: z.number(),
  total_inr: z.number(),
  total_paise: z.number(),
  prep_minutes: z.number().nullable(),
  eta_minutes: z.number().nullable(),
  cart_hash: z.string().nullable(),
  stated_allergens: z.array(z.string()),
  order_budget_inr: z.number().nullable(),
  default_budget_inr: z.number().nullable(),
  exceeds_user_budget: z.boolean(),
  requires_default_budget_confirmation: z.boolean(),
  exceeds_high_value_threshold: z.boolean(),
  has_active_confirmation: z.boolean(),
  cross_contamination_disclaimer: z.string(),
});

const orderLineItemOutputSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  quantity: z.number(),
  unit_price_inr: z.number(),
  unit_price_paise: z.number(),
  line_total_inr: z.number(),
  line_total_paise: z.number(),
});

const acknowledgementStateSchema = z.enum([
  "not_required",
  "pending_acknowledgement",
  "acknowledged",
]);

export const orderPreviewOutputSchema = z.object({
  confirmation_id: z.string(),
  expires_at: z.string(),
  restaurant: z.object({
    restaurant_id: z.string(),
    name: z.string(),
    city: z.string(),
    is_open: z.boolean(),
  }),
  delivery_address: z.string(),
  delivery_coordinates: z.object({
    lat: z.number(),
    lng: z.number(),
  }),
  items: z.array(orderLineItemOutputSchema),
  subtotal_inr: z.number(),
  subtotal_paise: z.number(),
  total_inr: z.number(),
  total_paise: z.number(),
  eta_minutes: z.number(),
  default_budget_inr: z.number().nullable(),
  order_budget_inr: z.number().nullable(),
  high_value_threshold_inr: z.number(),
  exceeds_user_budget: z.boolean(),
  requires_default_budget_confirmation: z.boolean(),
  default_budget_state: acknowledgementStateSchema,
  requires_high_value_confirmation: z.boolean(),
  high_value_state: acknowledgementStateSchema,
  cross_contamination_disclaimer: z.string(),
  warning: z.string().optional(),
});

export const orderDetailOutputSchema = z.object({
  order_id: z.string(),
  confirmation_id: z.string(),
  cart_hash: z.string().nullable(),
  status: z.enum(ORDER_STATUS_VALUES),
  restaurant: z.object({
    restaurant_id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
  }),
  delivery_address: z.string(),
  delivery_coordinates: z.object({
    lat: z.number(),
    lng: z.number(),
  }),
  items: z.array(orderLineItemOutputSchema),
  subtotal_inr: z.number(),
  subtotal_paise: z.number(),
  total_inr: z.number(),
  total_paise: z.number(),
  eta_minutes: z.number(),
  remaining_minutes: z.number(),
  placed_at: z.string(),
  cancelled_at: z.string().nullable(),
  cancellation_reason: z.string().nullable(),
  timeline: z.array(
    z.object({
      status: z.enum(ORDER_STATUS_VALUES),
      reached: z.boolean(),
      timestamp: z.string().nullable(),
    }),
  ),
  status_history: z.array(
    z.object({
      from_status: z.enum(ORDER_STATUS_VALUES).nullable(),
      to_status: z.enum(ORDER_STATUS_VALUES),
      actor: z.string(),
      note: z.string().nullable(),
      occurred_at: z.string(),
    }),
  ),
});

export const orderHistoryOutputSchema = z.object({
  pagination: z.object({
    total: z.number(),
    limit: z.number(),
    offset: z.number(),
    has_more: z.boolean(),
  }),
  orders: z.array(orderDetailOutputSchema),
});

export const cancelOrderOutputSchema = z.object({
  order: orderDetailOutputSchema,
  refund_summary: z.object({
    refund_amount_inr: z.number(),
    refund_amount_paise: z.number(),
    status: z.literal("INITIATED"),
  }),
});
