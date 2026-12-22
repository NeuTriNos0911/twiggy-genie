import { z } from "zod";
import { DIET_VALUES, DISH_VEG_VALUES } from "@/db/schema";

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
    quantity: z
      .number()
      .int()
      .default(1)
      .describe("Integer quantity between 1 and 50 (default 1)."),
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

export const cancelOrderToolSchema = z
  .object({
    order_id: optionalTrimmedString(128).describe(
      "Order UUID belonging to the authenticated user.",
    ),
    reason: optionalTrimmedString(300).optional().describe("Optional cancellation reason."),
  })
  .strict();
