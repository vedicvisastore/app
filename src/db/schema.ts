import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/** All money values are stored in paise (₹1 = 100). */

export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type ProductKind = "single" | "bundle";
/** public: shown in store. hidden: draft, not shown. internal: packing/delivery components, admin-only. */
export type Visibility = "public" | "hidden" | "internal";

export const products = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    sku: text("sku").notNull().unique(),
    name: text("name").notNull(),
    /** Admin-only friendly name (e.g. "Hari box, blue 2026 pack"); shoppers always see `name`. Null = same as name. */
    adminName: text("admin_name"),
    slug: text("slug").notNull().unique(),
    kind: text("kind").$type<ProductKind>().notNull().default("single"),
    /** Group label for bundles, e.g. "Bhakti Boxes", "Japa Sets", "Shringar Kits". */
    bundleGroup: text("bundle_group"),
    categoryId: integer("category_id").references(() => categories.id, { onDelete: "set null" }),
    tagline: text("tagline"),
    /** Page text: "## Heading" lines, paragraphs, "- " bullets (src/lib/rich-text.ts). The short, plain facts. */
    description: text("description"),
    /** The longer narrative (history, meaning, how it's made), shown as its own "story" section further down the page. Same text format. */
    story: text("story"),
    /** Questions and answers on the product page (also FAQ structured data for search engines). */
    faqs: jsonb("faqs").$type<{ q: string; a: string }[]>().notNull().default([]),
    price: integer("price").notNull(),
    /** Strike-through price (MRP). Null = no MRP shown. */
    mrp: integer("mrp"),
    /** "Your cost" per unit = originalCost + otherCost. Only written by the server (src/server/box-cost.ts), never by a form. */
    cost: integer("cost").notNull().default(0),
    /** PoP, original price: what one unit costs from the supplier. Boxes: sum of their contents' costs (worked out). */
    originalCost: integer("original_cost").notNull().default(0),
    /** POC, other costs per unit (freight in, labelling, wastage; for a box: assembly and the like). */
    otherCost: integer("other_cost").notNull().default(0),
    /** Null = stock not tracked (unlimited). */
    stock: integer("stock"),
    visibility: text("visibility").$type<Visibility>().notNull().default("public"),
    images: jsonb("images").$type<string[]>().notNull().default([]),
    /** YouTube / Instagram links shown as embedded players on the product page (src/lib/video-embed.ts). */
    videos: jsonb("videos").$type<string[]>().notNull().default([]),
    /** Manual lift: lower number shows first. Null = not pinned. */
    pinRank: integer("pin_rank"),
    /** Added to the trending score. */
    boost: integer("boost").notNull().default(0),
    featured: boolean("featured").notNull().default(false),
    /** Shown in the store with a "Launching soon" tag; can't be bought until it launches. */
    comingSoon: boolean("coming_soon").notNull().default(false),
    /** Single item that only comes inside boxes/sets: its page can be viewed, but it can't be bought on its own. */
    boxOnly: boolean("box_only").notNull().default(false),
    /** Optional launch moment: after it passes, the product goes on sale by itself. */
    launchAt: timestamp("launch_at", { withTimezone: true }),
    viewCount: integer("view_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("products_category_idx").on(t.categoryId), index("products_visibility_idx").on(t.visibility)],
);

export const bundleItems = pgTable(
  "bundle_items",
  {
    bundleId: integer("bundle_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    qty: integer("qty").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.bundleId, t.productId] })],
);

export type Role = "customer" | "admin";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name"),
  phone: text("phone"),
  role: text("role").$type<Role>().notNull().default("customer"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const otpCodes = pgTable(
  "otp_codes",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull(),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("otp_email_idx").on(t.email)],
);

export const sessions = pgTable("sessions", {
  /** sha256 of the cookie token */
  id: text("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const addresses = pgTable("addresses", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  line1: text("line1").notNull(),
  line2: text("line2"),
  landmark: text("landmark"),
  city: text("city").notNull(),
  state: text("state").notNull(),
  pincode: text("pincode").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * sale      – automatic price drop on products/categories (shown as sale price in the shop)
 * coupon    – code entered at checkout
 * auto_cart – applied automatically at checkout when the cart qualifies
 */
export type DiscountKind = "sale" | "coupon" | "auto_cart";
export type DiscountType = "percent" | "flat" | "free_shipping";

export const discounts = pgTable(
  "discounts",
  {
    id: serial("id").primaryKey(),
    kind: text("kind").$type<DiscountKind>().notNull(),
    name: text("name").notNull(),
    code: text("code"),
    type: text("type").$type<DiscountType>().notNull(),
    /** percent: 1–100. flat: paise. free_shipping: ignored. */
    value: integer("value").notNull().default(0),
    /** Empty arrays = applies to everything. */
    productIds: jsonb("product_ids").$type<number[]>().notNull().default([]),
    categoryIds: jsonb("category_ids").$type<number[]>().notNull().default([]),
    minSubtotal: integer("min_subtotal").notNull().default(0),
    maxDiscount: integer("max_discount"),
    usageLimit: integer("usage_limit"),
    perUserLimit: integer("per_user_limit"),
    usedCount: integer("used_count").notNull().default(0),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("discounts_code_idx").on(t.code)],
);

export type OrderStatus =
  | "pending_payment"
  | "paid"
  | "packed"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "refunded";

export type AddressSnapshot = {
  name: string;
  phone: string;
  line1: string;
  line2?: string | null;
  landmark?: string | null;
  city: string;
  state: string;
  pincode: string;
};

export type DiscountLine = { id: number; label: string; amount: number; code?: string | null };

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    number: text("number").notNull().unique(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    status: text("status").$type<OrderStatus>().notNull().default("pending_payment"),
    subtotal: integer("subtotal").notNull(),
    discountTotal: integer("discount_total").notNull().default(0),
    shippingFee: integer("shipping_fee").notNull().default(0),
    total: integer("total").notNull(),
    couponCode: text("coupon_code"),
    discountLines: jsonb("discount_lines").$type<DiscountLine[]>().notNull().default([]),
    shippingAddress: jsonb("shipping_address").$type<AddressSnapshot>().notNull(),
    razorpayOrderId: text("razorpay_order_id"),
    razorpayPaymentId: text("razorpay_payment_id"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    carrier: text("carrier").notNull().default("India Post"),
    trackingNumber: text("tracking_number"),
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    adminNote: text("admin_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("orders_user_idx").on(t.userId),
    index("orders_status_idx").on(t.status),
    index("orders_rzp_idx").on(t.razorpayOrderId),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: integer("product_id").references(() => products.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    sku: text("sku").notNull(),
    image: text("image"),
    unitPrice: integer("unit_price").notNull(),
    unitMrp: integer("unit_mrp"),
    qty: integer("qty").notNull(),
    lineTotal: integer("line_total").notNull(),
  },
  (t) => [index("order_items_order_idx").on(t.orderId), index("order_items_product_idx").on(t.productId)],
);

export const orderEvents = pgTable(
  "order_events",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    status: text("status"),
    message: text("message").notNull(),
    location: text("location"),
    source: text("source").notNull().default("admin"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("order_events_order_idx").on(t.orderId)],
);

export const discountUsages = pgTable("discount_usages", {
  id: serial("id").primaryKey(),
  discountId: integer("discount_id")
    .notNull()
    .references(() => discounts.id, { onDelete: "cascade" }),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  orderId: integer("order_id").references(() => orders.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

export const webhookEvents = pgTable("webhook_events", {
  id: serial("id").primaryKey(),
  provider: text("provider").notNull(),
  eventType: text("event_type"),
  payload: jsonb("payload").notNull(),
  processed: boolean("processed").notNull().default(false),
  error: text("error"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Product = typeof products.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;
export type Discount = typeof discounts.$inferSelect;
export type Address = typeof addresses.$inferSelect;
export type User = typeof users.$inferSelect;

/** Stock ledger: every change to a product's stock, with the balance after it. */
export type StockReason = "opening" | "restock" | "order" | "cancel" | "adjustment" | "damaged" | "return";

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    delta: integer("delta").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    reason: text("reason").$type<StockReason>().notNull(),
    orderId: integer("order_id").references(() => orders.id, { onDelete: "set null" }),
    note: text("note"),
    /** cost per unit in paise, for restocks */
    unitCost: integer("unit_cost"),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("stock_movements_product_idx").on(t.productId, t.createdAt)],
);

export type StockMovement = typeof stockMovements.$inferSelect;

/** Pincode → location, from India Post's directory (data/pincodes.json). Used by order analytics. */
export const pincodeGeo = pgTable("pincode_geo", {
  pincode: text("pincode").primaryKey(),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  district: text("district").notNull().default(""),
  state: text("state").notNull().default(""),
});

/** Accent colours a festival page can use. Theme tokens, so every admin theme still applies. */
export const FESTIVAL_ACCENTS = ["gulal", "gold", "royal", "peacock", "mor"] as const;
export type FestivalAccent = (typeof FESTIVAL_ACCENTS)[number];

/**
 * Custom pages ("festivals" table name kept): a festival or any collection, e.g. Holi 2027 or Corporate gifting, at /c/<slug> with hand-picked products.
 * At most MAX_MENU_PAGES of them can be in the store menu.
 * Visible in the store between showFrom and showUntil while active (see src/lib/festival-status.ts).
 */
export const festivals = pgTable("festivals", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  /** Short line under the name, e.g. "Colours, gulal and Radha-Krishna bhakti". */
  tagline: text("tagline"),
  description: text("description"),
  /** The festival day itself, shown as "Holi is on 4 March". */
  festivalDate: timestamp("festival_date", { withTimezone: true }),
  showFrom: timestamp("show_from", { withTimezone: true }),
  showUntil: timestamp("show_until", { withTimezone: true }),
  image: text("image"),
  accent: text("accent").$type<FestivalAccent>().notNull().default("gulal"),
  showInMenu: boolean("show_in_menu").notNull().default(true),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const festivalProducts = pgTable(
  "festival_products",
  {
    festivalId: integer("festival_id")
      .notNull()
      .references(() => festivals.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.festivalId, t.productId] })],
);

export type Festival = typeof festivals.$inferSelect;

/**
 * "Notify me when it's back": one row per product + email (src/server/stock-alerts.ts).
 * waiting → (back in stock) notified, mails at day 0, 3 and 7 while they haven't bought → done.
 * Out of stock again before they buy → back to waiting. Unsubscribe link → unsubscribed.
 */
export type StockAlertStatus = "waiting" | "notified" | "done" | "unsubscribed";
export const stockAlerts = pgTable(
  "stock_alerts",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    /** Random, for the unsubscribe link. */
    token: text("token").notNull().unique(),
    status: text("status").$type<StockAlertStatus>().notNull().default("waiting"),
    /** Mails sent since it last came back in stock (0 to 3). */
    sentCount: integer("sent_count").notNull().default(0),
    nextSendAt: timestamp("next_send_at", { withTimezone: true }),
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("stock_alerts_product_email_idx").on(t.productId, t.email), index("stock_alerts_status_idx").on(t.status)],
);
export type StockAlert = typeof stockAlerts.$inferSelect;

/** Browser push subscriptions of logged-in shoppers (Web Push, no payload: the service worker fetches the text). */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// ── Support tickets ────────────────────────────────────────
/** open = waiting for us · answered = we replied, waiting for the shopper · closed. */
export type TicketStatus = "open" | "answered" | "closed";
export const TICKET_TOPICS = ["order", "damaged", "payment", "product", "other"] as const;
export type TicketTopic = (typeof TICKET_TOPICS)[number];

/** A logged-in shopper's question; the conversation lives in support_messages. */
export const supportTickets = pgTable(
  "support_tickets",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Copy of the account email when the ticket was raised (replies go here). */
    email: text("email").notNull(),
    topic: text("topic").$type<TicketTopic>().notNull(),
    subject: text("subject").notNull(),
    orderId: integer("order_id").references(() => orders.id, { onDelete: "set null" }),
    status: text("status").$type<TicketStatus>().notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("support_tickets_user_idx").on(t.userId), index("support_tickets_status_idx").on(t.status, t.lastMessageAt)],
);
export type SupportTicket = typeof supportTickets.$inferSelect;

export const supportMessages = pgTable(
  "support_messages",
  {
    id: serial("id").primaryKey(),
    ticketId: integer("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    author: text("author").$type<"customer" | "admin">().notNull(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** When this message went out in the hourly copy to the support inbox (null = not yet). */
    copiedAt: timestamp("copied_at", { withTimezone: true }),
  },
  (t) => [index("support_messages_ticket_idx").on(t.ticketId), index("support_messages_copy_idx").on(t.copiedAt)],
);

/**
 * Product reviews (see src/lib/reviews.ts). source "shopper" = written on the store by userId;
 * other sources = real feedback the owner received elsewhere, typed in by admin; "demo" is never shown in the store.
 * One review per product per account (NULL userIds are distinct in Postgres, so admin-added rows don't clash).
 */
export const productReviews = pgTable(
  "product_reviews",
  {
    id: serial("id").primaryKey(),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    /** Shown name: first name + initial ("Manthan S."). */
    name: text("name").notNull(),
    rating: integer("rating").notNull(),
    title: text("title"),
    body: text("body").notNull(),
    source: text("source").$type<"shopper" | "whatsapp" | "instagram" | "in_person" | "phone" | "other" | "demo">().notNull().default("shopper"),
    /** Shopper reviews only: the account had a paid, not cancelled/refunded order with this product. */
    verified: boolean("verified").notNull().default(false),
    status: text("status").$type<"pending" | "approved" | "hidden">().notNull().default("pending"),
    hideReason: text("hide_reason"),
    pinned: boolean("pinned").notNull().default(false),
    /** Up to 4 photo URLs on our own media host (shoppers: only under reviews/<their user id>/). */
    images: jsonb("images").$type<string[]>().notNull().default([]),
    /** When the review was written (shopper) or received (WhatsApp etc.). Shown as the review date. */
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("product_reviews_product_user_idx").on(t.productId, t.userId),
    index("product_reviews_product_status_idx").on(t.productId, t.status),
    index("product_reviews_status_idx").on(t.status, t.createdAt),
  ],
);
export type ProductReview = typeof productReviews.$inferSelect;

/* ───────────────────────── Events (Vedic Sankirtan enquiries, quotes, notifications) ───────────────────────── */

/** Kinds of event shown on /events and in the enquiry form. Admin-managed (Admin → Events → Event Types). */
export const eventTypes = pgTable("event_types", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  visible: boolean("visible").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export type EventType = typeof eventTypes.$inferSelect;

/** Enquiry lifecycle (src/lib/events.ts ENQUIRY_STATUSES / ENQUIRY_NEXT). Changed only by src/server/events/enquiries.ts setEnquiryStatus. */
export type EnquiryStatus =
  | "new"
  | "contact_pending"
  | "contacted"
  | "discussion"
  | "requirements_received"
  | "quote_prepared"
  | "quote_approved"
  | "quote_shared"
  | "confirmed"
  | "completed"
  | "cancelled"
  | "not_proceeding";

/** Admin-only travel estimate from the venue pincode / city (src/server/events/distance.ts). Never a price promise. */
export type EnquiryDistance = {
  straightKm: number;
  roadKm: number;
  factor: number;
  from: string;
  source: "pincode" | "city";
  lat: number;
  lng: number;
  at: string;
};

export const eventEnquiries = pgTable(
  "event_enquiries",
  {
    id: serial("id").primaryKey(),
    /** Shown to the customer, e.g. VE-7K2M9Q. */
    ref: text("ref").notNull().unique(),
    /** Random key the form sends once per enquiry, so a double submit makes one row. */
    idempotencyKey: text("idempotency_key").notNull().unique(),
    status: text("status").$type<EnquiryStatus>().notNull().default("new"),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    /** 10-digit Indian mobile (no +91). */
    phone: text("phone").notNull(),
    whatsapp: text("whatsapp"),
    email: text("email"),
    eventTypeIds: jsonb("event_type_ids").$type<number[]>().notNull().default([]),
    /** Names at the time of the enquiry (types can be renamed later). */
    eventTypeNames: jsonb("event_type_names").$type<string[]>().notNull().default([]),
    dateMode: text("date_mode").$type<"fixed" | "range" | "undecided">().notNull(),
    /** yyyy-mm-dd */
    eventDate: text("event_date"),
    /** hh:mm (24 h) */
    startTime: text("start_time"),
    durationMinutes: integer("duration_minutes"),
    dateFrom: text("date_from"),
    dateTo: text("date_to"),
    venueName: text("venue_name"),
    address: text("address"),
    city: text("city").notNull(),
    state: text("state").notNull(),
    pincode: text("pincode"),
    audience: text("audience"),
    venueType: text("venue_type"),
    setting: text("setting"),
    days: integer("days"),
    soundAvailable: text("sound_available"),
    accommodationByClient: text("accommodation_by_client"),
    message: text("message"),
    consentAt: timestamp("consent_at", { withTimezone: true }),
    distance: jsonb("distance").$type<EnquiryDistance | null>(),
    /** Summary of the owner alerts (separate from status): none, pending, sent, partial, failed. */
    notificationStatus: text("notification_status").notNull().default("pending"),
    followUpAt: timestamp("follow_up_at", { withTimezone: true }),
    /** First time an admin opened it (the "New" badge goes when set). */
    seenAt: timestamp("seen_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("event_enquiries_status_idx").on(t.status, t.createdAt), index("event_enquiries_phone_idx").on(t.phone), index("event_enquiries_follow_idx").on(t.followUpAt)],
);
export type EventEnquiry = typeof eventEnquiries.$inferSelect;

export const enquiryStatusHistory = pgTable(
  "enquiry_status_history",
  {
    id: serial("id").primaryKey(),
    enquiryId: integer("enquiry_id")
      .notNull()
      .references(() => eventEnquiries.id, { onDelete: "cascade" }),
    fromStatus: text("from_status").$type<EnquiryStatus>(),
    toStatus: text("to_status").$type<EnquiryStatus>().notNull(),
    note: text("note"),
    byUserId: integer("by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("enquiry_status_history_enquiry_idx").on(t.enquiryId, t.createdAt)],
);

export const enquiryNotes = pgTable(
  "enquiry_notes",
  {
    id: serial("id").primaryKey(),
    enquiryId: integer("enquiry_id")
      .notNull()
      .references(() => eventEnquiries.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"note" | "call">().notNull().default("note"),
    body: text("body").notNull(),
    followUpAt: timestamp("follow_up_at", { withTimezone: true }),
    byUserId: integer("by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("enquiry_notes_enquiry_idx").on(t.enquiryId, t.createdAt)],
);

/** Private pricing values (never in the repo). The value in force for a key = latest effective_from ≤ now. */
export const eventPricingRules = pgTable(
  "event_pricing_rules",
  {
    id: serial("id").primaryKey(),
    key: text("key").notNull(),
    value: jsonb("value").$type<unknown>().notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: integer("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("event_pricing_rules_key_idx").on(t.key, t.effectiveFrom)],
);

export const eventPricingAudit = pgTable("event_pricing_audit", {
  id: serial("id").primaryKey(),
  key: text("key").notNull(),
  oldValue: jsonb("old_value").$type<unknown>(),
  newValue: jsonb("new_value").$type<unknown>(),
  reason: text("reason").notNull(),
  byUserId: integer("by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type QuoteStatus = "draft" | "approved" | "shared";

/** A saved quote version. rules_snapshot + inputs + result are frozen once the quote is approved or shared. */
export const eventQuotes = pgTable(
  "event_quotes",
  {
    id: serial("id").primaryKey(),
    enquiryId: integer("enquiry_id")
      .notNull()
      .references(() => eventEnquiries.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    status: text("status").$type<QuoteStatus>().notNull().default("draft"),
    inputs: jsonb("inputs").$type<unknown>().notNull(),
    rulesSnapshot: jsonb("rules_snapshot").$type<unknown>().notNull(),
    result: jsonb("result").$type<unknown>().notNull(),
    /** paise. Sum of the known line amounts (internal cost). */
    internalTotal: integer("internal_total").notNull().default(0),
    /** paise. What the admin proposes to quote. */
    proposedTotal: integer("proposed_total"),
    /** paise. Set when approved; the only figure ever shared with the customer. */
    finalTotal: integer("final_total"),
    complete: boolean("complete").notNull().default(false),
    note: text("note"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    approvedBy: integer("approved_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    sharedAt: timestamp("shared_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("event_quotes_enquiry_version_idx").on(t.enquiryId, t.version)],
);
export type EventQuote = typeof eventQuotes.$inferSelect;

export const eventQuoteItems = pgTable(
  "event_quote_items",
  {
    id: serial("id").primaryKey(),
    quoteId: integer("quote_id")
      .notNull()
      .references(() => eventQuotes.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    key: text("key").notNull(),
    label: text("label").notNull(),
    /** paise; null = needs an amount from the admin. */
    amount: integer("amount"),
    status: text("status").notNull(),
    note: text("note"),
    overrideReason: text("override_reason"),
  },
  (t) => [index("event_quote_items_quote_idx").on(t.quoteId, t.position)],
);

export type NotificationStatus = "pending" | "sent" | "delivered" | "failed" | "retry_scheduled";
export type NotificationChannel = "email" | "telegram" | "whatsapp";

/** One alert to the owner on one channel. dedupe_key (e.g. enquiry:12:email) makes enqueueing idempotent. */
export const notificationJobs = pgTable(
  "notification_jobs",
  {
    id: serial("id").primaryKey(),
    channel: text("channel").$type<NotificationChannel>().notNull(),
    kind: text("kind").notNull(),
    subjectId: integer("subject_id").notNull(),
    dedupeKey: text("dedupe_key").notNull().unique(),
    status: text("status").$type<NotificationStatus>().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAt: timestamp("next_at", { withTimezone: true }).notNull().defaultNow(),
    lastError: text("last_error"),
    /** Provider's message id (Resend id, Telegram message id, WhatsApp wamid). */
    providerId: text("provider_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notification_jobs_due_idx").on(t.status, t.nextAt), index("notification_jobs_subject_idx").on(t.kind, t.subjectId), index("notification_jobs_provider_idx").on(t.providerId)],
);
export type NotificationJob = typeof notificationJobs.$inferSelect;

export const notificationAttempts = pgTable(
  "notification_attempts",
  {
    id: serial("id").primaryKey(),
    jobId: integer("job_id")
      .notNull()
      .references(() => notificationJobs.id, { onDelete: "cascade" }),
    ok: boolean("ok").notNull(),
    /** Short error code/text only: never a phone number, token or message body. */
    error: text("error"),
    providerId: text("provider_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notification_attempts_job_idx").on(t.jobId)],
);

/** Generic log of sensitive admin actions (viewing an enquiry, changing pricing rules, approving quotes…). */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: serial("id").primaryKey(),
    actorId: integer("actor_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_logs_entity_idx").on(t.entity, t.entityId, t.createdAt), index("audit_logs_actor_idx").on(t.actorId, t.createdAt)],
);

/* Scriptures (Bhagavad Gita reader): own file, see schema-scripture.ts. */
export * from "./schema-scripture";
