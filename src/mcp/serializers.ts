import type { CartItemDto, CartSummaryDto } from "@/services/cart";
import type {
  DishSummaryDto,
  RestaurantMenuResultDto,
  RestaurantNameResolutionDto,
  RestaurantSearchItemDto,
  SearchRestaurantsResultDto,
} from "@/services/commerce";
import type {
  CancelOrderResultDto,
  OrderDetailDto,
  OrderHistoryResultDto,
  OrderLineItemDto,
  OrderPreviewDto,
} from "@/services/orders";

export function serializeDish(dish: DishSummaryDto): Record<string, unknown> {
  return {
    dish_id: dish.id,
    restaurant_id: dish.restaurantId,
    name: dish.name,
    veg_type: dish.vegType,
    jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    price_inr: dish.priceInr,
    price_paise: dish.pricePaise,
    prep_minutes: dish.prepMinutes,
    eta_minutes: dish.etaMinutes,
    rating: dish.rating,
    safe_for_user: dish.safeForUser,
    blocked_reasons: dish.blockedReasons,
  };
}

function serializeNameResolution(resolution: RestaurantNameResolutionDto): Record<string, unknown> {
  return {
    status: resolution.status,
    requested_name: resolution.requestedName,
    candidates: resolution.candidates.map((c) => ({
      restaurant_id: c.id,
      name: c.name,
      cuisine: c.cuisine,
      is_open: c.isOpen,
      similarity_score: c.similarityScore,
    })),
  };
}

function serializeRestaurantSearchItem(item: RestaurantSearchItemDto): Record<string, unknown> {
  return {
    restaurant_id: item.id,
    name: item.name,
    city: item.city,
    cuisine: item.cuisine,
    merchant_summary: item.merchantSummary,
    description_trust: item.descriptionTrust,
    lat: item.lat,
    lng: item.lng,
    rating: item.rating,
    price_band: item.priceBand,
    open_hours: item.openHours,
    is_open: item.isOpen,
    distance_km: item.distanceKm,
    travel_minutes: item.travelMinutes,
    estimated_eta_minutes: item.estimatedEtaMinutes,
    max_eta_minutes: item.maxEtaMinutes,
    matching_dish_count: item.matchingDishCount,
    min_matching_price_inr: item.minMatchingPriceInr,
    matching_dishes: item.matchingDishes.map(serializeDish),
  };
}

export function serializeSearchRestaurantsResult(
  result: SearchRestaurantsResultDto,
): Record<string, unknown> {
  return {
    city: result.city,
    delivery_location: result.deliveryLocation,
    applied_constraints: {
      diet: result.appliedConstraints.diet,
      excluded_allergens: result.appliedConstraints.excludedAllergens,
      unsupported_allergens_blocked: result.appliedConstraints.unsupportedAllergensBlocked,
      open_only: result.appliedConstraints.openOnly,
      cross_contamination_disclaimer: result.appliedConstraints.crossContaminationDisclaimer,
    },
    ...(result.nameResolution
      ? { name_resolution: serializeNameResolution(result.nameResolution) }
      : {}),
    pagination: {
      total: result.pagination.total,
      limit: result.pagination.limit,
      offset: result.pagination.offset,
      has_more: result.pagination.hasMore,
    },
    results: result.results.map(serializeRestaurantSearchItem),
  };
}

export function serializeRestaurantMenuResult(
  result: RestaurantMenuResultDto,
): Record<string, unknown> {
  return {
    restaurant: {
      restaurant_id: result.restaurant.id,
      name: result.restaurant.name,
      city: result.restaurant.city,
      cuisine: result.restaurant.cuisine,
      merchant_summary: result.restaurant.merchantSummary,
      description_trust: result.restaurant.descriptionTrust,
      lat: result.restaurant.lat,
      lng: result.restaurant.lng,
      rating: result.restaurant.rating,
      price_band: result.restaurant.priceBand,
      open_hours: result.restaurant.openHours,
      is_open: result.restaurant.isOpen,
      distance_km: result.restaurant.distanceKm,
      travel_minutes: result.restaurant.travelMinutes,
    },
    cross_contamination_disclaimer: result.crossContaminationDisclaimer,
    dishes: result.dishes.map(serializeDish),
  };
}

function serializeCartItem(item: CartItemDto): Record<string, unknown> {
  return {
    dish_id: item.dishId,
    name: item.name,
    veg_type: item.vegType,
    jain_friendly: item.jainFriendly,
    spice_level: item.spiceLevel,
    allergens: item.allergens,
    quantity: item.quantity,
    unit_price_inr: item.unitPriceInr,
    unit_price_paise: item.unitPricePaise,
    line_total_inr: item.lineTotalInr,
    line_total_paise: item.lineTotalPaise,
    prep_minutes: item.prepMinutes,
  };
}

export function serializeCartSummary(cart: CartSummaryDto): Record<string, unknown> {
  return {
    cart_id: cart.cartId,
    restaurant: cart.restaurant
      ? {
          restaurant_id: cart.restaurant.id,
          name: cart.restaurant.name,
          city: cart.restaurant.city,
          cuisine: cart.restaurant.cuisine,
          is_open: cart.restaurant.isOpen,
          distance_km: cart.restaurant.distanceKm,
          travel_minutes: cart.restaurant.travelMinutes,
        }
      : null,
    items: cart.items.map(serializeCartItem),
    total_quantity: cart.totalQuantity,
    subtotal_inr: cart.subtotalInr,
    subtotal_paise: cart.subtotalPaise,
    total_inr: cart.totalInr,
    total_paise: cart.totalPaise,
    prep_minutes: cart.prepMinutes,
    eta_minutes: cart.etaMinutes,
    cart_hash: cart.cartHash,
    stated_allergens: cart.statedAllergens,
    order_budget_inr: cart.orderBudgetInr,
    default_budget_inr: cart.defaultBudgetInr,
    exceeds_user_budget: cart.exceedsUserBudget,
    requires_default_budget_confirmation: cart.requiresDefaultBudgetConfirmation,
    exceeds_high_value_threshold: cart.exceedsHighValueThreshold,
    has_active_confirmation: cart.hasActiveConfirmation,
    cross_contamination_disclaimer: cart.crossContaminationDisclaimer,
  };
}

function serializeOrderLineItem(item: OrderLineItemDto): Record<string, unknown> {
  return {
    dish_id: item.dishId,
    name: item.name,
    quantity: item.quantity,
    unit_price_inr: item.unitPriceInr,
    unit_price_paise: item.unitPricePaise,
    line_total_inr: item.lineTotalInr,
    line_total_paise: item.lineTotalPaise,
  };
}

export function serializeOrderPreview(preview: OrderPreviewDto): Record<string, unknown> {
  return {
    confirmation_id: preview.confirmationId,
    expires_at: preview.expiresAt,
    restaurant: {
      restaurant_id: preview.restaurant.id,
      name: preview.restaurant.name,
      city: preview.restaurant.city,
      is_open: preview.restaurant.isOpen,
    },
    delivery_address: preview.deliveryAddress,
    delivery_coordinates: preview.deliveryCoordinates,
    items: preview.items.map(serializeOrderLineItem),
    subtotal_inr: preview.subtotalInr,
    subtotal_paise: preview.subtotalPaise,
    total_inr: preview.totalInr,
    total_paise: preview.totalPaise,
    eta_minutes: preview.etaMinutes,
    default_budget_inr: preview.defaultBudgetInr,
    order_budget_inr: preview.orderBudgetInr,
    high_value_threshold_inr: preview.highValueThresholdInr,
    exceeds_user_budget: preview.exceedsUserBudget,
    requires_default_budget_confirmation: preview.requiresDefaultBudgetConfirmation,
    default_budget_state: preview.defaultBudgetState,
    requires_high_value_confirmation: preview.requiresHighValueConfirmation,
    high_value_state: preview.highValueState,
    cross_contamination_disclaimer: preview.crossContaminationDisclaimer,
    ...(preview.warning ? { warning: preview.warning } : {}),
  };
}

export function serializeOrderDetail(order: OrderDetailDto): Record<string, unknown> {
  return {
    order_id: order.orderId,
    confirmation_id: order.confirmationId,
    cart_hash: order.cartHash,
    status: order.status,
    restaurant: {
      restaurant_id: order.restaurant.id,
      name: order.restaurant.name,
      city: order.restaurant.city,
      cuisine: order.restaurant.cuisine,
    },
    delivery_address: order.deliveryAddress,
    delivery_coordinates: order.deliveryCoordinates,
    items: order.items.map(serializeOrderLineItem),
    subtotal_inr: order.subtotalInr,
    subtotal_paise: order.subtotalPaise,
    total_inr: order.totalInr,
    total_paise: order.totalPaise,
    eta_minutes: order.etaMinutes,
    remaining_minutes: order.remainingMinutes,
    placed_at: order.placedAt,
    cancelled_at: order.cancelledAt,
    cancellation_reason: order.cancellationReason,
    timeline: order.timeline.map((entry) => ({
      status: entry.status,
      reached: entry.reached,
      timestamp: entry.timestamp,
    })),
    status_history: order.statusHistory.map((entry) => ({
      from_status: entry.fromStatus,
      to_status: entry.toStatus,
      actor: entry.actor,
      note: entry.note,
      occurred_at: entry.occurredAt,
    })),
  };
}

export function serializeOrderHistoryResult(
  result: OrderHistoryResultDto,
): Record<string, unknown> {
  return {
    pagination: {
      total: result.pagination.total,
      limit: result.pagination.limit,
      offset: result.pagination.offset,
      has_more: result.pagination.hasMore,
    },
    orders: result.orders.map(serializeOrderDetail),
  };
}

export function serializeCancelOrderResult(result: CancelOrderResultDto): Record<string, unknown> {
  return {
    order: serializeOrderDetail(result.order),
    refund_summary: {
      refund_amount_inr: result.refundSummary.refundAmountInr,
      refund_amount_paise: result.refundSummary.refundAmountPaise,
      status: result.refundSummary.status,
    },
  };
}
