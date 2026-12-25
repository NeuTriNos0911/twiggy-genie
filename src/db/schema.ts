import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

export const DIET_VALUES = ["veg", "nonveg", "jain", "eggetarian"] as const;
export type DietType = (typeof DIET_VALUES)[number];

export const DISH_VEG_VALUES = ["veg", "egg", "nonveg"] as const;
export type DishVegType = (typeof DISH_VEG_VALUES)[number];

export const ORDER_STATUS_VALUES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUS_VALUES)[number];

export const CONVERSATION_STATE_VALUES = [
  "DISCOVERY",
  "CART_READY",
  "AWAITING_CONFIRMATION",
  "AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT",
  "ORDER_PLACED",
] as const;
export type ConversationState = (typeof CONVERSATION_STATE_VALUES)[number];

export const MESSAGE_ROLE_VALUES = ["system", "user", "assistant", "tool"] as const;
export type MessageRole = (typeof MESSAGE_ROLE_VALUES)[number];

export const GROUP_ORDER_STATUS_VALUES = [
  "OPEN",
  "LOCKED",
  "PLACED",
  "CANCELLED",
  "EXPIRED",
] as const;
export type GroupOrderStatus = (typeof GROUP_ORDER_STATUS_VALUES)[number];

export const GROUP_PARTICIPANT_ROLE_VALUES = ["HOST", "PARTICIPANT"] as const;
export type GroupParticipantRole = (typeof GROUP_PARTICIPANT_ROLE_VALUES)[number];

export const GROUP_PARTICIPANT_APPROVAL_VALUES = ["APPROVED", "PENDING", "REJECTED"] as const;
export type GroupParticipantApproval = (typeof GROUP_PARTICIPANT_APPROVAL_VALUES)[number];

export const dietEnum = pgEnum("diet_type", DIET_VALUES);
export const dishVegTypeEnum = pgEnum("dish_veg_type", DISH_VEG_VALUES);
export const orderStatusEnum = pgEnum("order_status", ORDER_STATUS_VALUES);
export const conversationStateEnum = pgEnum("conversation_state", CONVERSATION_STATE_VALUES);
export const messageRoleEnum = pgEnum("message_role", MESSAGE_ROLE_VALUES);
export const groupOrderStatusEnum = pgEnum("group_order_status", GROUP_ORDER_STATUS_VALUES);
export const groupParticipantRoleEnum = pgEnum(
  "group_participant_role",
  GROUP_PARTICIPANT_ROLE_VALUES,
);
export const groupParticipantApprovalEnum = pgEnum(
  "group_participant_approval",
  GROUP_PARTICIPANT_APPROVAL_VALUES,
);

// ---------------------------------------------------------------------------
// 1. Users, Delivery Addresses, User Profiles & Token Revocations
// ---------------------------------------------------------------------------

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email"),
    passwordHash: text("password_hash"),
    name: text("name").notNull(),
    isEval: boolean("is_eval").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("users_email_unique_idx").on(table.email),
    index("users_is_eval_idx").on(table.isEval),
    check(
      "users_credentials_check",
      sql`(${table.isEval} = true) OR (${table.email} IS NOT NULL AND ${table.passwordHash} IS NOT NULL)`,
    ),
  ],
);

export const deliveryAddresses = pgTable(
  "delivery_addresses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    label: text("label").notNull().default("Primary"),
    addressLine: text("address_line").notNull(),
    city: text("city").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    isDefault: boolean("is_default").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("delivery_addresses_user_id_idx").on(table.userId),
    check("delivery_addresses_lat_check", sql`${table.lat} >= -90 AND ${table.lat} <= 90`),
    check("delivery_addresses_lng_check", sql`${table.lng} >= -180 AND ${table.lng} <= 180`),
  ],
);

export const userProfiles = pgTable(
  "user_profiles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    diet: dietEnum("diet").notNull(),
    allergens: text("allergens")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    defaultBudgetPaise: integer("default_budget_paise"),
    city: text("city").notNull(),
    defaultAddressId: uuid("default_address_id").references(() => deliveryAddresses.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("user_profiles_city_idx").on(table.city),
    check(
      "user_profiles_budget_check",
      sql`${table.defaultBudgetPaise} IS NULL OR ${table.defaultBudgetPaise} > 0`,
    ),
  ],
);

export const revokedTokens = pgTable(
  "revoked_tokens",
  {
    jti: text("jti").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("revoked_tokens_expires_at_idx").on(table.expiresAt)],
);

export const evalRateLimits = pgTable(
  "eval_rate_limits",
  {
    bucketKey: text("bucket_key").primaryKey(),
    requestCount: integer("request_count").notNull().default(1),
    windowExpiresAt: timestamp("window_expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("eval_rate_limits_expires_idx").on(table.windowExpiresAt)],
);

// ---------------------------------------------------------------------------
// 2. Catalog: Restaurants & Dishes (Dataset v1 IDs preserved verbatim)
// ---------------------------------------------------------------------------

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("restaurants_city_open_idx").on(table.city, table.isOpen),
    index("restaurants_cuisine_idx").on(table.cuisine),
    check("restaurants_rating_check", sql`${table.rating} >= 0 AND ${table.rating} <= 5`),
    check("restaurants_price_band_check", sql`${table.priceBand} >= 1 AND ${table.priceBand} <= 4`),
    check("restaurants_lat_check", sql`${table.lat} >= -90 AND ${table.lat} <= 90`),
    check("restaurants_lng_check", sql`${table.lng} >= -180 AND ${table.lng} <= 180`),
  ],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    vegType: dishVegTypeEnum("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(),
    allergens: text("allergens")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    pricePaise: integer("price_paise").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("dishes_restaurant_id_idx").on(table.restaurantId),
    index("dishes_veg_jain_idx").on(table.vegType, table.jainFriendly),
    index("dishes_price_paise_idx").on(table.pricePaise),
    index("dishes_allergens_gin_idx").using("gin", table.allergens),
    check("dishes_spice_level_check", sql`${table.spiceLevel} >= 0 AND ${table.spiceLevel} <= 5`),
    check("dishes_price_paise_check", sql`${table.pricePaise} >= 0`),
    check("dishes_prep_minutes_check", sql`${table.prepMinutes} > 0`),
    check("dishes_rating_check", sql`${table.rating} >= 0 AND ${table.rating} <= 5`),
  ],
);

// ---------------------------------------------------------------------------
// 3. Carts & Cart Items
// ---------------------------------------------------------------------------

export const carts = pgTable(
  "carts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id").references(() => restaurants.id, {
      onDelete: "set null",
    }),
    statedAllergens: jsonb("stated_allergens").$type<string[]>().notNull().default([]),
    orderBudgetPaise: integer("order_budget_paise"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("carts_user_id_unique_idx").on(table.userId),
    check(
      "carts_order_budget_check",
      sql`${table.orderBudgetPaise} IS NULL OR ${table.orderBudgetPaise} > 0`,
    ),
  ],
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("cart_items_cart_dish_unique_idx").on(table.cartId, table.dishId),
    index("cart_items_cart_id_idx").on(table.cartId),
    check("cart_items_quantity_check", sql`${table.quantity} > 0`),
  ],
);

// ---------------------------------------------------------------------------
// 4. Order Confirmations, Orders, Order Items & Order Status History
// ---------------------------------------------------------------------------

export const orderConfirmations = pgTable(
  "order_confirmations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cartId: uuid("cart_id").references(() => carts.id, { onDelete: "cascade" }),
    groupOrderId: uuid("group_order_id").references((): AnyPgColumn => groupOrders.id, {
      onDelete: "cascade",
    }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "restrict" }),
    cartHash: text("cart_hash").notNull(),
    subtotalPaise: integer("subtotal_paise").notNull(),
    totalPaise: integer("total_paise").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    requiresHighValueConfirm: boolean("requires_high_value_confirm").notNull().default(false),
    snapshotJson: jsonb("snapshot_json").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("order_confirmations_user_id_idx").on(table.userId),
    index("order_confirmations_expires_at_idx").on(table.expiresAt),
    index("order_confirmations_group_order_id_idx").on(table.groupOrderId),
    check(
      "order_confirmations_target_check",
      sql`${table.cartId} IS NOT NULL OR ${table.groupOrderId} IS NOT NULL`,
    ),
    check("order_confirmations_subtotal_check", sql`${table.subtotalPaise} >= 0`),
    check("order_confirmations_total_check", sql`${table.totalPaise} >= 0`),
    check("order_confirmations_eta_check", sql`${table.etaMinutes} > 0`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "restrict" }),
    confirmationId: uuid("confirmation_id")
      .notNull()
      .references(() => orderConfirmations.id, { onDelete: "restrict" }),
    deliveryAddressId: uuid("delivery_address_id").references(() => deliveryAddresses.id, {
      onDelete: "set null",
    }),
    status: orderStatusEnum("status").notNull().default("PLACED"),
    subtotalPaise: integer("subtotal_paise").notNull(),
    totalPaise: integer("total_paise").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    deliveryAddressSnapshot: text("delivery_address_snapshot").notNull(),
    deliveryLat: doublePrecision("delivery_lat").notNull(),
    deliveryLng: doublePrecision("delivery_lng").notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancellationReason: text("cancellation_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("orders_confirmation_id_unique_idx").on(table.confirmationId),
    index("orders_user_id_placed_idx").on(table.userId, table.placedAt),
    index("orders_status_idx").on(table.status),
    check("orders_subtotal_check", sql`${table.subtotalPaise} >= 0`),
    check("orders_total_check", sql`${table.totalPaise} >= 0`),
    check("orders_eta_check", sql`${table.etaMinutes} > 0`),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "restrict" }),
    dishNameSnapshot: text("dish_name_snapshot").notNull(),
    unitPricePaise: integer("unit_price_paise").notNull(),
    quantity: integer("quantity").notNull(),
    lineTotalPaise: integer("line_total_paise").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("order_items_order_id_idx").on(table.orderId),
    check("order_items_unit_price_check", sql`${table.unitPricePaise} >= 0`),
    check("order_items_quantity_check", sql`${table.quantity} > 0`),
    check("order_items_line_total_check", sql`${table.lineTotalPaise} >= 0`),
  ],
);

export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: orderStatusEnum("from_status"),
    toStatus: orderStatusEnum("to_status").notNull(),
    actor: text("actor").notNull(),
    note: text("note"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("order_status_history_order_occurred_idx").on(table.orderId, table.occurredAt)],
);

// ---------------------------------------------------------------------------
// 5. Conversation Sessions & Messages
// ---------------------------------------------------------------------------

export const conversationSessions = pgTable(
  "conversation_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("New conversation"),
    state: conversationStateEnum("state").notNull().default("DISCOVERY"),
    stateJson: jsonb("state_json").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("conversation_sessions_user_updated_idx").on(table.userId, table.updatedAt)],
);

export const conversationMessages = pgTable(
  "conversation_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => conversationSessions.id, { onDelete: "cascade" }),
    role: messageRoleEnum("role").notNull(),
    content: text("content").notNull(),
    toolCallsJson: jsonb("tool_calls_json"),
    metadataJson: jsonb("metadata_json"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("conversation_messages_session_created_idx").on(table.sessionId, table.createdAt),
  ],
);

// ---------------------------------------------------------------------------
// Relations
// ---------------------------------------------------------------------------

export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(userProfiles, {
    fields: [users.id],
    references: [userProfiles.userId],
  }),
  addresses: many(deliveryAddresses),
  cart: one(carts, {
    fields: [users.id],
    references: [carts.userId],
  }),
  orders: many(orders),
  confirmations: many(orderConfirmations),
  conversations: many(conversationSessions),
}));

export const userProfilesRelations = relations(userProfiles, ({ one }) => ({
  user: one(users, {
    fields: [userProfiles.userId],
    references: [users.id],
  }),
  defaultAddress: one(deliveryAddresses, {
    fields: [userProfiles.defaultAddressId],
    references: [deliveryAddresses.id],
  }),
}));

export const deliveryAddressesRelations = relations(deliveryAddresses, ({ one }) => ({
  user: one(users, {
    fields: [deliveryAddresses.userId],
    references: [users.id],
  }),
}));

export const restaurantsRelations = relations(restaurants, ({ many }) => ({
  dishes: many(dishes),
}));

export const dishesRelations = relations(dishes, ({ one }) => ({
  restaurant: one(restaurants, {
    fields: [dishes.restaurantId],
    references: [restaurants.id],
  }),
}));

export const cartsRelations = relations(carts, ({ one, many }) => ({
  user: one(users, {
    fields: [carts.userId],
    references: [users.id],
  }),
  restaurant: one(restaurants, {
    fields: [carts.restaurantId],
    references: [restaurants.id],
  }),
  items: many(cartItems),
}));

export const cartItemsRelations = relations(cartItems, ({ one }) => ({
  cart: one(carts, {
    fields: [cartItems.cartId],
    references: [carts.id],
  }),
  dish: one(dishes, {
    fields: [cartItems.dishId],
    references: [dishes.id],
  }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, {
    fields: [orders.userId],
    references: [users.id],
  }),
  restaurant: one(restaurants, {
    fields: [orders.restaurantId],
    references: [restaurants.id],
  }),
  confirmation: one(orderConfirmations, {
    fields: [orders.confirmationId],
    references: [orderConfirmations.id],
  }),
  items: many(orderItems),
  statusHistory: many(orderStatusHistory),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  dish: one(dishes, {
    fields: [orderItems.dishId],
    references: [dishes.id],
  }),
}));

export const orderStatusHistoryRelations = relations(orderStatusHistory, ({ one }) => ({
  order: one(orders, {
    fields: [orderStatusHistory.orderId],
    references: [orders.id],
  }),
}));

export const conversationSessionsRelations = relations(conversationSessions, ({ one, many }) => ({
  user: one(users, {
    fields: [conversationSessions.userId],
    references: [users.id],
  }),
  messages: many(conversationMessages),
}));

export const conversationMessagesRelations = relations(conversationMessages, ({ one }) => ({
  session: one(conversationSessions, {
    fields: [conversationMessages.sessionId],
    references: [conversationSessions.id],
  }),
}));

// ---------------------------------------------------------------------------
// 6. Group Orders (Bonus B3)
// ---------------------------------------------------------------------------

export const groupOrders = pgTable(
  "group_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    inviteCode: text("invite_code").notNull(),
    hostUserId: uuid("host_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "restrict" }),
    title: text("title").notNull().default("Group Order"),
    status: groupOrderStatusEnum("status").notNull().default("OPEN"),
    requireHostApproval: boolean("require_host_approval").notNull().default(true),
    version: integer("version").notNull().default(1),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    placedOrderId: uuid("placed_order_id").references(() => orders.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("group_orders_invite_code_unique_idx").on(table.inviteCode),
    index("group_orders_host_user_id_idx").on(table.hostUserId),
    index("group_orders_expires_at_idx").on(table.expiresAt),
    check("group_orders_version_check", sql`${table.version} > 0`),
  ],
);

export const groupOrderParticipants = pgTable(
  "group_order_participants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupOrderId: uuid("group_order_id")
      .notNull()
      .references(() => groupOrders.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: groupParticipantRoleEnum("role").notNull().default("PARTICIPANT"),
    approvalStatus: groupParticipantApprovalEnum("approval_status").notNull().default("PENDING"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("group_participants_group_user_unique_idx").on(table.groupOrderId, table.userId),
    index("group_participants_user_id_idx").on(table.userId),
  ],
);

export const groupOrderItems = pgTable(
  "group_order_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    groupOrderId: uuid("group_order_id")
      .notNull()
      .references(() => groupOrders.id, { onDelete: "cascade" }),
    participantUserId: uuid("participant_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("group_items_group_user_dish_unique_idx").on(
      table.groupOrderId,
      table.participantUserId,
      table.dishId,
    ),
    index("group_items_group_order_id_idx").on(table.groupOrderId),
    check("group_items_quantity_check", sql`${table.quantity} > 0 AND ${table.quantity} <= 50`),
  ],
);
