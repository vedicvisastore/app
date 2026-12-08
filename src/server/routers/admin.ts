import { TRPCError } from "@trpc/server";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, ne, notInArray, or, sql, sum } from "drizzle-orm";
import { z } from "zod";
import {
  addresses,
  bundleItems,
  categories,
  discounts,
  FESTIVAL_ACCENTS,
  festivalProducts,
  festivals,
  orderEvents,
  orderItems,
  orders,
  pincodeGeo,
  products,
  stockMovements,
  users,
  webhookEvents,
  type OrderStatus,
} from "@/db/schema";
import { importSheet } from "@/lib/excel-apply";
import { ROW_LIMIT, type RawRow } from "@/lib/catalogue-sheet";
import { importCatalogue } from "../catalogue-import";
import { festivalState } from "@/lib/festival-status";
import { safeRibbonHref } from "@/lib/settings-defaults";
import { normSku, SKU_RE, skuBase, uniqueSku } from "@/lib/sku";
import { slugify } from "@/lib/utils";
import { availability, listStoreProducts } from "../catalog";
import { automaticHeroSlides, HERO_MAX_SLIDES, HERO_PRODUCTS } from "@/lib/hero-slides";
import { getSite } from "../site-config";
import { env } from "../env";
import { nextStates } from "@/lib/order-machine";
import { CONTENT_KEYS } from "@/content/defaults";
import { DEFAULT_IMAGES, isImageKey, safeImageSrc } from "@/content/images";
import { cleanDesign } from "@/lib/design";
import { THEMES } from "@/lib/themes";
import { getSiteConfig, saveSiteConfig, siteConfigStorage } from "../site-config";
import { transitionOrder } from "../order-transition";
import { getSettings, saveSettings } from "../settings";
import { productSalesDetail, productSalesTable } from "../product-analytics";
import { clearEditCookie, clearPreviewCookie, editCookie, encodePreview, previewCookie } from "../content-preview";
import { moveStock, setStock } from "../stock";
import { restockReport } from "../restock";
import { businessInfo, invoiceData, labelData } from "../documents";
import { ALLOWED_MEDIA, deleteMedia, mediaBucket, presignUpload } from "../storage";
import { adminProcedure, protectedProcedure, router } from "../trpc";
import { FAQ_A_MAX, FAQ_LIMIT, FAQ_Q_MAX } from "@/lib/rich-text";
import { processStockAlerts } from "../stock-alerts";
import { parseVideo, VIDEO_LIMIT } from "@/lib/video-embed";
import { boxWorth } from "@/lib/box-worth";
import { ratingSummaries } from "../reviews";
import { MAX_COST, refreshBoxCosts } from "../box-cost";

/** After stock or visibility changes: send any back-in-stock mails now instead of waiting for the hourly run. */
const nudgeAlerts = (db: Parameters<typeof processStockAlerts>[0]) => processStockAlerts(db).catch((e) => console.warn("stock alerts", e));

/** Custom pages that can sit in the store menu at once (keeps the menu short). */
const MAX_MENU_PAGES = 2;
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const STATUSES = ["pending_payment", "paid", "packed", "shipped", "delivered", "cancelled", "refunded"] as const;

async function uniqueSlug(db: Parameters<typeof importSheet>[0], base: string, selfId?: number) {
  let s = base || "product";
  for (let i = 2; ; i++) {
    const [f] = await db.select({ id: products.id }).from(products).where(eq(products.slug, s)).limit(1);
    if (!f || f.id === selfId) return s;
    s = `${base}-${i}`;
  }
}

const productInput = z.object({
  id: z.number().optional(),
  name: z.string().trim().min(2).max(120),
  adminName: z.string().trim().max(120).nullable().optional(),
  /** Empty: made from the name (src/lib/sku.ts). */
  sku: z.string().trim().max(40).optional(),
  slug: z.string().trim().max(120).optional(),
  kind: z.enum(["single", "bundle"]),
  bundleGroup: z.string().trim().max(60).nullable().optional(),
  categoryId: z.number().nullable().optional(),
  tagline: z.string().trim().max(140).nullable().optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  /** The longer narrative. Omitted = unchanged. */
  story: z.string().trim().max(6000).nullable().optional(),
  /** Omitted = unchanged. */
  faqs: z.array(z.object({ q: z.string().trim().min(1).max(FAQ_Q_MAX), a: z.string().trim().min(1).max(FAQ_A_MAX) })).max(FAQ_LIMIT).optional(),
  price: z.number().int().min(0),
  mrp: z.number().int().min(0).nullable().optional(),
  /** PoP, original price per unit. Items only (a box's PoP comes from its contents). Omitted = unchanged. */
  originalCost: z.number().int().min(0).max(MAX_COST).optional(),
  /** POC, other costs per unit. Omitted = unchanged. Your cost = PoP + POC, worked out on the server. */
  otherCost: z.number().int().min(0).max(MAX_COST).optional(),
  stock: z.number().int().min(0).nullable().optional(),
  visibility: z.enum(["public", "hidden", "internal"]),
  images: z.array(z.string().max(500)).max(24).default([]),
  /** Instagram / YouTube links (stored in their clean form). Omitted = unchanged. */
  videos: z
    .array(z.string().trim().max(300))
    .max(VIDEO_LIMIT)
    .transform((l, c) => {
      const out: string[] = [];
      for (const u of l.filter(Boolean)) {
        const v = parseVideo(u);
        if (!v) {
          c.addIssue({ code: "custom", message: `“${u}” is not an Instagram or YouTube video link.` });
          return z.NEVER;
        }
        out.push(v.url);
      }
      return out;
    })
    .optional(),
  pinRank: z.number().int().min(1).max(999).nullable().optional(),
  boost: z.number().int().min(-1000).max(1000).default(0),
  featured: z.boolean().default(false),
  comingSoon: z.boolean().default(false),
  boxOnly: z.boolean().default(false),
  launchAt: z.date().nullable().optional(),
  components: z.array(z.object({ productId: z.number(), qty: z.number().int().min(1).max(50) })).default([]),
});


/** Filters shared by the Orders list and bulk label printing. */
const orderFilter = z.object({
  status: z.enum(STATUSES).optional(),
  q: z.string().max(100).optional(),
  includePending: z.boolean().default(false),
  /** Order placed in [from, to). */
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  state: z.string().max(60).optional(),
  productId: z.number().int().positive().optional(),
  minTotal: z.number().int().min(0).optional(),
  maxTotal: z.number().int().min(0).optional(),
  offer: z.enum(["coupon", "discount", "none"]).optional(),
  sort: z.enum(["new", "old", "high", "low"]).default("new"),
});
const ORDER_SORT = { new: desc(orders.createdAt), old: asc(orders.createdAt), high: desc(orders.total), low: asc(orders.total) };
function orderWhere(input: z.infer<typeof orderFilter>) {
  return and(
    input.status ? eq(orders.status, input.status) : input.includePending ? undefined : sql`${orders.status} <> 'pending_payment'`,
    input.q
      ? or(ilike(orders.number, `%${input.q}%`), ilike(orders.email, `%${input.q}%`), sql`${orders.shippingAddress}->>'phone' ilike ${"%" + input.q + "%"}`, sql`${orders.shippingAddress}->>'name' ilike ${"%" + input.q + "%"}`, ilike(orders.trackingNumber, `%${input.q}%`))
      : undefined,
    input.from ? gte(orders.createdAt, new Date(input.from)) : undefined,
    input.to ? sql`${orders.createdAt} < ${input.to}` : undefined,
    input.state ? sql`${orders.shippingAddress}->>'state' = ${input.state}` : undefined,
    input.productId ? sql`exists (select 1 from ${orderItems} where ${orderItems.orderId} = ${orders.id} and ${orderItems.productId} = ${input.productId})` : undefined,
    input.minTotal != null ? gte(orders.total, input.minTotal) : undefined,
    input.maxTotal != null ? sql`${orders.total} <= ${input.maxTotal}` : undefined,
    input.offer === "coupon" ? isNotNull(orders.couponCode) : input.offer === "discount" ? sql`${orders.discountTotal} > 0` : input.offer === "none" ? eq(orders.discountTotal, 0) : undefined,
  );
}

export const adminRouter = router({
  dashboard: adminProcedure.query(async ({ ctx }) => {
    const db = ctx.db;
    const day = (n: number) => new Date(Date.now() - n * 864e5);
    const paid = and(isNotNull(orders.paidAt), notInArray(orders.status, ["cancelled", "refunded"]));
    const revenue = async (since: Date) => {
      const [r] = await db.select({ total: sum(orders.total).mapWith(Number), n: count() }).from(orders).where(and(paid, gte(orders.paidAt, since)));
      return { total: r.total ?? 0, orders: r.n };
    };
    const [today, week, month, byStatus, recent, top] = await Promise.all([
      revenue(new Date(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30")),
      revenue(day(7)),
      revenue(day(30)),
      db.select({ status: orders.status, n: count() }).from(orders).groupBy(orders.status),
      db.select().from(orders).where(sql`${orders.status} <> 'pending_payment'`).orderBy(desc(orders.createdAt)).limit(8),
      db
        .select({ name: orderItems.name, qty: sum(orderItems.qty).mapWith(Number), revenue: sum(orderItems.lineTotal).mapWith(Number) })
        .from(orderItems)
        .innerJoin(orders, eq(orders.id, orderItems.orderId))
        .where(and(paid, gte(orders.paidAt, day(30))))
        .groupBy(orderItems.name)
        .orderBy(desc(sum(orderItems.qty)))
        .limit(6),
    ]);
    return { today, week, month, byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s.n])) as Record<string, number>, recent, top };
  }),

  // ── Products & bundles ─────────────────────────────────
  products: adminProcedure
    .input(z.object({ q: z.string().optional(), kind: z.enum(["single", "bundle"]).optional(), visibility: z.enum(["public", "hidden", "internal"]).optional(), categoryId: z.number().optional() }))
    .query(async ({ ctx, input }) => {
      const where = and(
        input.q ? or(ilike(products.name, `%${input.q}%`), ilike(products.adminName, `%${input.q}%`), ilike(products.sku, `%${input.q}%`)) : undefined,
        input.kind ? eq(products.kind, input.kind) : undefined,
        input.visibility ? eq(products.visibility, input.visibility) : undefined,
        input.categoryId ? eq(products.categoryId, input.categoryId) : undefined,
      );
      const rows = await ctx.db
        .select({ p: products, catName: categories.name })
        .from(products)
        .leftJoin(categories, eq(categories.id, products.categoryId))
        .where(where)
        .orderBy(sql`${products.pinRank} asc nulls last`, products.kind, products.name);
      const ids = rows.map((r) => r.p.id);
      const comps = ids.length
        ? await ctx.db
            .select({ bundleId: bundleItems.bundleId, productId: bundleItems.productId, qty: bundleItems.qty, name: sql<string>`coalesce(${products.adminName}, ${products.name})`, cost: products.cost, price: products.price, visibility: products.visibility, stock: products.stock })
            .from(bundleItems)
            .innerJoin(products, eq(products.id, bundleItems.productId))
            .where(or(inArray(bundleItems.bundleId, ids), inArray(bundleItems.productId, ids)))
        : [];
      const bundleNames = new Map(rows.filter((r) => r.p.kind === "bundle").map((r) => [r.p.id, r.p.adminName ?? r.p.name]));
      const avail = await availability(ctx.db, rows.map((r) => r.p));
      return rows.map(({ p, catName }) => {
        const mine = comps.filter((c) => c.bundleId === p.id);
        return {
          ...p,
          categoryName: catName,
          available: avail.get(p.id) ?? null,
          components: mine,
          /** Items that stop this box from being packed right now. */
          shortItems: mine.filter((c) => c.stock != null && c.stock < c.qty).map((c) => ({ id: c.productId, name: c.name, stock: Math.max(0, c.stock ?? 0) })),
          componentCost: mine.reduce((s, c) => s + c.cost * c.qty, 0),
          /** "Worth if bought separately" as shoppers see it (items + packing, not delivery). */
          componentValue: boxWorth(mine),
          inBundles: comps.filter((c) => c.productId === p.id).map((c) => bundleNames.get(c.bundleId)).filter(Boolean) as string[],
        };
      });
    }),
  product: adminProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    const [p] = await ctx.db.select().from(products).where(eq(products.id, input.id)).limit(1);
    if (!p) throw new TRPCError({ code: "NOT_FOUND" });
    const components = await ctx.db.select({ productId: bundleItems.productId, qty: bundleItems.qty }).from(bundleItems).where(eq(bundleItems.bundleId, p.id));
    return { ...p, components };
  }),
  saveProduct: adminProcedure.input(productInput).mutation(async ({ ctx, input }) => {
    const { id, components, ...data } = input;
    let sku = normSku(data.sku ?? "");
    if (sku) {
      if (!SKU_RE.test(sku)) throw new TRPCError({ code: "BAD_REQUEST", message: "SKU should be 2 to 40 letters, numbers or dashes." });
      const [skuClash] = await ctx.db.select({ id: products.id }).from(products).where(eq(products.sku, sku)).limit(1);
      if (skuClash && skuClash.id !== id) throw new TRPCError({ code: "CONFLICT", message: `SKU ${sku} is already used by another product.` });
    } else {
      const taken = await ctx.db.select({ sku: products.sku }).from(products).where(and(ilike(products.sku, `${skuBase(data.name)}%`), id ? ne(products.id, id) : undefined));
      sku = uniqueSku(data.name, new Set(taken.map((t) => t.sku.toUpperCase())));
    }
    if (data.kind === "bundle" && components.some((c) => c.productId === id)) throw new TRPCError({ code: "BAD_REQUEST", message: "A bundle can't contain itself." });
    if (data.kind === "bundle" && components.length) {
      // Box costs and stock are worked out one level deep, so a box can only hold single items.
      const boxes = await ctx.db.select({ name: products.name }).from(products).where(and(inArray(products.id, components.map((c) => c.productId)), eq(products.kind, "bundle")));
      if (boxes.length) throw new TRPCError({ code: "BAD_REQUEST", message: `A box can't contain another box (${boxes.map((b) => b.name).join(", ")}).` });
    }

    const { originalCost, ...dataRest } = data;
    const values = {
      ...dataRest,
      // A box's original price is worked out from its contents (refreshBoxCosts), never taken from the form.
      ...(data.kind === "single" && originalCost !== undefined ? { originalCost } : {}),
      adminName: data.adminName?.trim() && data.adminName.trim() !== data.name.trim() ? data.adminName.trim() : null,
      sku,
      slug: await uniqueSlug(ctx.db, slugify(data.slug || data.name), id),
      mrp: data.mrp && data.mrp > data.price ? data.mrp : null,
      bundleGroup: data.kind === "bundle" ? data.bundleGroup || null : null,
      boxOnly: data.kind === "single" && data.boxOnly,
      updatedAt: new Date(),
    };
    const { stock, ...rest } = values;
    const saved = await ctx.db.transaction(async (tx) => {
      let pid = id;
      if (id) await tx.update(products).set(rest).where(eq(products.id, id));
      else pid = (await tx.insert(products).values({ ...rest, stock: null }).returning())[0].id;
      await setStock(tx, pid!, stock ?? null, ctx.user.id, "Stock count corrected in the product editor");
      await tx.delete(bundleItems).where(eq(bundleItems.bundleId, pid!));
      if (data.kind === "bundle" && components.length) {
        const merged = new Map<number, number>();
        for (const c of components) merged.set(c.productId, (merged.get(c.productId) ?? 0) + c.qty);
        await tx.insert(bundleItems).values([...merged].map(([productId, qty]) => ({ bundleId: pid!, productId, qty })));
      }
      // Your cost = PoP + POC, worked out here (never trusted from the form); a box's PoP follows its contents; boxes holding this item too.
      await refreshBoxCosts(tx, data.kind === "bundle" ? { boxIds: [pid!] } : { itemIds: [pid!] });
      return { id: pid! };
    });
    await nudgeAlerts(ctx.db);
    return saved;
  }),
  quickUpdate: adminProcedure
    .input(
      z.object({
        id: z.number(),
        pinRank: z.number().int().min(1).max(999).nullable().optional(),
        boost: z.number().int().min(-1000).max(1000).optional(),
        stock: z.number().int().min(0).nullable().optional(),
        price: z.number().int().min(0).optional(),
        /** PoP (items only; a box's PoP comes from its contents). */
        originalCost: z.number().int().min(0).max(MAX_COST).optional(),
        /** POC. */
        otherCost: z.number().int().min(0).max(MAX_COST).optional(),
        visibility: z.enum(["public", "hidden", "internal"]).optional(),
        featured: z.boolean().optional(),
        comingSoon: z.boolean().optional(),
        boxOnly: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { id, stock, originalCost, ...patch } = input;
      if (originalCost !== undefined) {
        const [p] = await ctx.db.select({ kind: products.kind }).from(products).where(eq(products.id, id)).limit(1);
        if (p?.kind === "single") Object.assign(patch, { originalCost });
      }
      await ctx.db.transaction(async (tx) => {
        if (Object.keys(patch).length) await tx.update(products).set({ ...patch, updatedAt: new Date() }).where(eq(products.id, id));
        if (stock !== undefined) await setStock(tx, id, stock, ctx.user.id, "Stock count corrected from the products table");
        // Your cost = PoP + POC: worked out again for this product and every box that holds it.
        if (originalCost !== undefined || patch.otherCost !== undefined) await refreshBoxCosts(tx, { itemIds: [id], boxIds: [id] });
      });
      if (stock !== undefined || patch.visibility || patch.comingSoon === false) await nudgeAlerts(ctx.db);
      return { ok: true };
    }),
  deleteProduct: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const usedIn = await ctx.db
      .select({ name: products.name })
      .from(bundleItems)
      .innerJoin(products, eq(products.id, bundleItems.bundleId))
      .where(eq(bundleItems.productId, input.id));
    if (usedIn.length)
      throw new TRPCError({ code: "CONFLICT", message: `It's inside ${usedIn.map((u) => u.name).join(", ")}. Remove it from those bundles first, or hide it instead.` });
    const [p] = await ctx.db.delete(products).where(eq(products.id, input.id)).returning();
    // Copies (Duplicate) and past orders can share the same photo files: only delete files nothing else uses.
    if (p?.images.length) {
      const [others, pages, ordered] = await Promise.all([
        ctx.db.select({ images: products.images }).from(products).where(sql`${products.images} ?| array[${sql.join(p.images.map((u) => sql`${u}`), sql`, `)}]`),
        ctx.db.select({ image: festivals.image }).from(festivals).where(inArray(festivals.image, p.images)),
        ctx.db.select({ image: orderItems.image }).from(orderItems).where(inArray(orderItems.image, p.images)),
      ]);
      const used = new Set([...others.flatMap((o) => o.images), ...pages.map((x) => x.image), ...ordered.map((x) => x.image)]);
      await Promise.allSettled(p.images.filter((u) => !used.has(u)).map(deleteMedia));
    }
    return { ok: true };
  }),
  /**
   * A copy of a product or box to start from: same photos (shared files), text, FAQs, videos, prices, category and
   * box contents. The copy is hidden, has its own URL and SKU, starts at 0 stock (if the original tracks stock; 0 with
 * an empty ledger, so the ledger stays complete) and
   * is not pinned or featured. Sales, views and the stock ledger are not copied.
   */
  duplicateProduct: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const [p] = await ctx.db.select().from(products).where(eq(products.id, input.id)).limit(1);
    if (!p) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found" });
    const taken = await ctx.db.select({ sku: products.sku }).from(products).where(ilike(products.sku, `${skuBase(p.name)}%`));
    const sku = uniqueSku(p.name, new Set(taken.map((t) => t.sku.toUpperCase())));
    const slug = await uniqueSlug(ctx.db, p.slug.replace(/-\d+$/, "") || slugify(p.name));
    const comps = p.kind === "bundle" ? await ctx.db.select().from(bundleItems).where(eq(bundleItems.bundleId, p.id)) : [];
    const { id: _id, createdAt: _c, updatedAt: _u, viewCount: _v, stock, ...rest } = p;
    return ctx.db.transaction(async (tx) => {
      const [copy] = await tx
        .insert(products)
        .values({ ...rest, name: `${p.name} (Copy)`, adminName: p.adminName ? `${p.adminName} (Copy)` : null, sku, slug, visibility: "hidden", stock: stock == null ? null : 0, pinRank: null, boost: 0, featured: false })
        .returning({ id: products.id });
      if (comps.length) await tx.insert(bundleItems).values(comps.map((c) => ({ bundleId: copy.id, productId: c.productId, qty: c.qty })));
      return { id: copy.id };
    });
  }),

  // ── Analytics: where orders come from ──────────────────
  productAnalytics: adminProcedure.input(z.object({ days: z.number().int().min(0).max(3650) })).query(({ ctx, input }) => productSalesTable(ctx.db, input.days)),
  productAnalyticsDetail: adminProcedure.input(z.object({ id: z.number().int(), days: z.number().int().min(0).max(3650) })).query(async ({ ctx, input }) => {
    const d = await productSalesDetail(ctx.db, input.id, input.days);
    if (!d) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found" });
    return d;
  }),
  geoAnalytics: adminProcedure.input(z.object({ days: z.number().int().min(0).max(3650) })).query(async ({ ctx, input }) => {
    const since = input.days ? new Date(Date.now() - input.days * 864e5) : null;
    const rows = await ctx.db
      .select({
        pincode: sql<string>`${orders.shippingAddress}->>'pincode'`,
        orders: count(),
        revenue: sum(orders.total).mapWith(Number),
        lat: pincodeGeo.lat,
        lng: pincodeGeo.lng,
        district: pincodeGeo.district,
        state: pincodeGeo.state,
        city: sql<string>`max(${orders.shippingAddress}->>'city')`,
        addrState: sql<string>`max(${orders.shippingAddress}->>'state')`,
      })
      .from(orders)
      .leftJoin(pincodeGeo, eq(pincodeGeo.pincode, sql`${orders.shippingAddress}->>'pincode'`))
      .where(and(isNotNull(orders.paidAt), notInArray(orders.status, ["cancelled", "refunded"]), since ? gte(orders.paidAt, since) : undefined))
      .groupBy(sql`${orders.shippingAddress}->>'pincode'`, pincodeGeo.lat, pincodeGeo.lng, pincodeGeo.district, pincodeGeo.state);
    const points = rows.map((r) => ({
      pincode: r.pincode,
      orders: r.orders,
      revenue: r.revenue ?? 0,
      lat: r.lat,
      lng: r.lng,
      district: r.district || r.city || "Unknown",
      state: r.state || r.addrState || "Unknown",
    }));
    const total = points.reduce((s, p) => s + p.orders, 0);
    const group = (key: "state" | "district") => {
      const m = new Map<string, { name: string; state: string; orders: number; revenue: number }>();
      for (const p of points) {
        const k = key === "state" ? p.state : `${p.district}|${p.state}`;
        const e = m.get(k) ?? { name: key === "state" ? p.state : p.district, state: p.state, orders: 0, revenue: 0 };
        e.orders += p.orders;
        e.revenue += p.revenue;
        m.set(k, e);
      }
      return [...m.values()].sort((a, b) => b.orders - a.orders);
    };
    return { total, revenue: points.reduce((s, p) => s + p.revenue, 0), points, states: group("state"), districts: group("district").slice(0, 25), unmapped: points.filter((p) => p.lat == null).reduce((s, p) => s + p.orders, 0) };
  }),
  /** Every pincode's location, packed as [lat*100, lng*100, ...]. Draws the map's shape at any zoom. */
  pincodeGrid: adminProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db.select({ lat: pincodeGeo.lat, lng: pincodeGeo.lng }).from(pincodeGeo).where(isNotNull(pincodeGeo.lat));
    const out: number[] = [];
    for (const r of rows) out.push(Math.round(r.lat! * 100), Math.round(r.lng! * 100));
    return out;
  }),

  // ── Look and copy (saved as one JSON file in R2, not the database) ──
  siteConfig: adminProcedure.query(async () => {
    const cfg = await getSiteConfig();
    return { theme: cfg.theme, customTheme: cfg.customTheme, content: cfg.content, images: cfg.images ?? {}, design: cfg.design ?? {}, updatedAt: cfg.updatedAt ?? null, storage: siteConfigStorage() };
  }),
  saveTheme: adminProcedure
    .input(
      z.object({
        theme: z.string().regex(/^[a-z0-9-]{2,30}$/),
        customTheme: z.object({ field: hex, primary: hex, button: hex, accent: hex, paper: hex }).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      if (input.theme !== "custom" && !THEMES.some((t) => t.key === input.theme)) throw new TRPCError({ code: "BAD_REQUEST", message: "Unknown theme." });
      const cfg = await getSiteConfig();
      // A new theme replaces the colour tweaks made in the visual editor (fonts, look and block styles stay).
      const design = cfg.design ? { ...cfg.design, colors: undefined } : undefined;
      await saveSiteConfig({ ...cfg, theme: input.theme, customTheme: input.customTheme ?? cfg.customTheme, design });
      return { ok: true };
    }),
  /** Design from the visual editor: colours, fonts, look and per-block styles (validated in cleanDesign). */
  saveDesign: adminProcedure.input(z.object({ design: z.record(z.string(), z.unknown()) })).mutation(async ({ input }) => {
    const cfg = await getSiteConfig();
    await saveSiteConfig({ ...cfg, design: cleanDesign(input.design) });
    return { ok: true };
  }),
  /** Live preview: unsaved text goes into a short-lived cookie that only admins' page views honour. */
  // protectedProcedure + inline admin check: adminProcedure would clear the catalogue cache on every keystroke.
  previewContent: protectedProcedure.input(z.object({ content: z.record(z.string(), z.string().max(600)) })).mutation(({ ctx, input }) => {
    if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Admins only." });
    const value = encodePreview(input.content);
    if (!value) throw new TRPCError({ code: "PAYLOAD_TOO_LARGE", message: "Too much unsaved text to preview. Save first, then keep editing." });
    ctx.setCookie(previewCookie(value));
    return { ok: true };
  }),
  endPreview: protectedProcedure.mutation(({ ctx }) => {
    ctx.setCookie(clearPreviewCookie());
    return { ok: true };
  }),
  /** Visual editor: store pages tag their text (admins only) until endVisualEdit or two hours pass. */
  startVisualEdit: protectedProcedure.mutation(({ ctx }) => {
    if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Admins only." });
    ctx.setCookie(editCookie());
    return { ok: true };
  }),
  endVisualEdit: protectedProcedure.mutation(({ ctx }) => {
    ctx.setCookie(clearEditCookie());
    ctx.setCookie(clearPreviewCookie());
    return { ok: true };
  }),
  saveContent: adminProcedure
    .input(z.object({ content: z.record(z.string(), z.string().max(600)) }))
    .mutation(async ({ input }) => {
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(input.content)) {
        if (!CONTENT_KEYS.has(k)) continue;
        const text = v.trim();
        if (text) clean[k] = text;
      }
      const cfg = await getSiteConfig();
      await saveSiteConfig({ ...cfg, content: clean });
      return { ok: true, saved: Object.keys(clean).length };
    }),
  /** Store pictures (logo, paintings) swapped in the visual editor. Only changed ones are stored. */
  saveImages: adminProcedure
    .input(z.object({ images: z.record(z.string(), z.string().max(500)) }))
    .mutation(async ({ input }) => {
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(input.images)) {
        if (!isImageKey(k)) continue;
        const src = safeImageSrc(v.trim());
        if (v.trim() && !src) throw new TRPCError({ code: "BAD_REQUEST", message: "That picture link isn't allowed. Upload the picture instead." });
        if (src && src !== DEFAULT_IMAGES[k]) clean[k] = src;
      }
      const cfg = await getSiteConfig();
      await saveSiteConfig({ ...cfg, images: clean });
      return { ok: true };
    }),

  // ── Stock ledger ───────────────────────────────────────
  stockLedger: adminProcedure.input(z.object({ productId: z.number() })).query(async ({ ctx, input }) => {
    const [p] = await ctx.db.select({ id: products.id, name: sql<string>`coalesce(${products.adminName}, ${products.name})`, sku: products.sku, stock: products.stock, cost: products.cost, originalCost: products.originalCost, otherCost: products.otherCost, kind: products.kind }).from(products).where(eq(products.id, input.productId)).limit(1);
    if (!p) throw new TRPCError({ code: "NOT_FOUND" });
    const rows = await ctx.db
      .select({ m: stockMovements, orderNumber: orders.number, by: users.email })
      .from(stockMovements)
      .leftJoin(orders, eq(orders.id, stockMovements.orderId))
      .leftJoin(users, eq(users.id, stockMovements.userId))
      .where(eq(stockMovements.productId, p.id))
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
      .limit(300);
    const totals = { in: 0, out: 0 };
    for (const r of rows) r.m.delta > 0 ? (totals.in += r.m.delta) : (totals.out -= r.m.delta);
    return { product: p, totals, movements: rows.map((r) => ({ ...r.m, orderNumber: r.orderNumber, by: r.by })) };
  }),
  moveStock: adminProcedure
    .input(
      z.object({
        productId: z.number(),
        qty: z.number().int().min(1).max(100000),
        direction: z.enum(["in", "out"]),
        reason: z.enum(["restock", "return", "damaged", "adjustment"]),
        note: z.string().trim().max(200).optional(),
        unitCost: z.number().int().min(0).nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const delta = input.direction === "in" ? input.qty : -input.qty;
      const mv = await ctx.db.transaction((tx) =>
        moveStock(tx, { productId: input.productId, delta, reason: input.reason, note: input.note || null, unitCost: input.unitCost ?? null, userId: ctx.user.id }),
      );
      if (!mv) throw new TRPCError({ code: "BAD_REQUEST", message: "This product doesn't track stock. Add stock as a restock to start tracking it." });
      if (delta > 0) await nudgeAlerts(ctx.db);
      return mv;
    }),

  /** Items to refill (sold out / running low) with the boxes they stop. Admin → Restock. */
  restock: adminProcedure.query(({ ctx }) => restockReport(ctx.db)),
  /** Sidebar badge: items that stop something from selling. */
  restockCount: adminProcedure.query(async ({ ctx }) => (await restockReport(ctx.db)).soldOut.length),

  // ── Media (Cloudflare R2) ──────────────────────────────
  presignUpload: adminProcedure
    .input(z.object({ filename: z.string().max(200), contentType: z.string(), size: z.number().int().positive(), responsive: z.boolean().optional() }))
    .mutation(async ({ input }) => {
      const maxMb = ALLOWED_MEDIA[input.contentType];
      if (!maxMb) throw new TRPCError({ code: "BAD_REQUEST", message: "Upload JPG, PNG, WebP, AVIF, GIF, MP4, WebM or MOV files." });
      if (input.size > maxMb * 1024 * 1024) throw new TRPCError({ code: "BAD_REQUEST", message: `That file is over ${maxMb} MB.` });
      if (!env.r2Configured()) {
        // On Workers the bucket is bound directly: the browser sends the file to /api/upload, which streams it into R2.
        if (mediaBucket() && env.r2().publicUrl) return { mode: "local" as const };
        if (env.isProd) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Media storage isn't set up (R2_PUBLIC_URL or the bucket binding is missing)." });
        return { mode: "local" as const };
      }
      return { mode: "r2" as const, ...(await presignUpload(input.filename, input.contentType, input.responsive === true && input.contentType === "image/webp")) };
    }),

  // ── Categories ─────────────────────────────────────────
  categories: adminProcedure.query(({ ctx }) =>
    ctx.db
      .select({ id: categories.id, name: categories.name, slug: categories.slug, description: categories.description, sortOrder: categories.sortOrder, count: count(products.id) })
      .from(categories)
      .leftJoin(products, eq(products.categoryId, categories.id))
      .groupBy(categories.id)
      .orderBy(categories.sortOrder, categories.name),
  ),
  saveCategory: adminProcedure
    .input(z.object({ id: z.number().optional(), name: z.string().trim().min(2).max(60), description: z.string().trim().max(300).nullable().optional(), sortOrder: z.number().int().default(0) }))
    .mutation(async ({ ctx, input }) => {
      const { id, ...data } = input;
      const slug = slugify(data.name);
      const [clash] = await ctx.db.select({ id: categories.id }).from(categories).where(eq(categories.slug, slug)).limit(1);
      if (clash && clash.id !== id) throw new TRPCError({ code: "CONFLICT", message: "A category with this name already exists." });
      if (id) await ctx.db.update(categories).set({ ...data, slug }).where(eq(categories.id, id));
      else await ctx.db.insert(categories).values({ ...data, slug });
      return { ok: true };
    }),
  deleteCategory: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    await ctx.db.delete(categories).where(eq(categories.id, input.id));
    return { ok: true };
  }),

  // ── Orders ─────────────────────────────────────────────
  orders: adminProcedure
    .input(
      orderFilter.extend({
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(1).max(100).default(50),
      }),
    )
    .query(async ({ ctx, input }) => {
      const where = orderWhere(input);
      const order = ORDER_SORT[input.sort];
      const [list, [sum]] = await Promise.all([
        ctx.db.select().from(orders).where(where).orderBy(order, desc(orders.id)).limit(input.pageSize).offset((input.page - 1) * input.pageSize),
        ctx.db.select({ count: sql<number>`count(*)`.mapWith(Number), total: sql<number>`coalesce(sum(${orders.total}), 0)`.mapWith(Number) }).from(orders).where(where),
      ]);
      const items = list.length
        ? await ctx.db.select({ orderId: orderItems.orderId, qty: orderItems.qty, name: orderItems.name }).from(orderItems).where(inArray(orderItems.orderId, list.map((o) => o.id)))
        : [];
      return { count: sum.count, total: sum.total, orders: list.map((o) => ({ ...o, items: items.filter((i) => i.orderId === o.id) })) };
    }),
  // ── Customers ──────────────────────────────────────────
  /** Everyone who has an account or has ordered, one row per email: orders, spend, open orders, last seen. */
  customers: adminProcedure
    .input(
      z.object({
        q: z.string().max(80).optional(),
        who: z.enum(["ordered", "never", "open", "repeat", "guest", "account"]).optional(),
        state: z.string().max(60).optional(),
        last: z.enum(["30d", "90d", "365d", "over90", "over365"]).optional(),
        minSpent: z.number().int().min(0).optional(),
        maxSpent: z.number().int().min(0).optional(),
        sort: z.enum(["recent", "spent", "orders", "name"]).default("recent"),
      }),
    )
    .query(async ({ ctx, input }) => {
    const live = sql`${orders.status} in ('paid','packed','shipped','delivered')`;
    const [agg, accounts] = await Promise.all([
      ctx.db
        .select({
          email: sql<string>`lower(${orders.email})`,
          orders: sql<number>`count(*) filter (where ${orders.status} <> 'pending_payment')`.mapWith(Number),
          open: sql<number>`count(*) filter (where ${orders.status} in ('paid','packed','shipped'))`.mapWith(Number),
          spent: sql<number>`coalesce(sum(${orders.total}) filter (where ${live}), 0)`.mapWith(Number),
          lastOrder: sql<Date | null>`max(${orders.createdAt}) filter (where ${orders.status} <> 'pending_payment')`,
          name: sql<string | null>`(array_agg(${orders.shippingAddress}->>'name' order by ${orders.createdAt} desc))[1]`,
          phone: sql<string | null>`(array_agg(${orders.shippingAddress}->>'phone' order by ${orders.createdAt} desc))[1]`,
          city: sql<string | null>`(array_agg(${orders.shippingAddress}->>'city' order by ${orders.createdAt} desc))[1]`,
          state: sql<string | null>`(array_agg(${orders.shippingAddress}->>'state' order by ${orders.createdAt} desc))[1]`,
        })
        .from(orders)
        .groupBy(sql`lower(${orders.email})`),
      ctx.db.select({ id: users.id, email: users.email, name: users.name, phone: users.phone, role: users.role, createdAt: users.createdAt }).from(users),
    ]);
    const byEmail = new Map<string, { email: string; name: string | null; phone: string | null; city: string | null; state: string | null; orders: number; open: number; spent: number; lastOrder: Date | null; joined: Date | null; account: boolean; admin: boolean }>();
    for (const a of agg) byEmail.set(a.email, { ...a, lastOrder: a.lastOrder ? new Date(a.lastOrder) : null, joined: null, account: false, admin: false });
    for (const u of accounts) {
      const key = u.email.toLowerCase();
      const row = byEmail.get(key) ?? { email: key, name: null, phone: null, city: null, state: null, orders: 0, open: 0, spent: 0, lastOrder: null, joined: null, account: false, admin: false };
      byEmail.set(key, { ...row, name: u.name ?? row.name, phone: u.phone ?? row.phone, joined: u.createdAt, account: true, admin: u.role === "admin" });
    }
    const t = input.q?.trim().toLowerCase();
    const DAY = 86_400_000;
    const age = (c: { lastOrder: Date | null }) => (c.lastOrder ? Date.now() - c.lastOrder.getTime() : Infinity);
    const lastOk: Record<NonNullable<typeof input.last>, (c: { lastOrder: Date | null }) => boolean> = {
      "30d": (c) => age(c) <= 30 * DAY,
      "90d": (c) => age(c) <= 90 * DAY,
      "365d": (c) => age(c) <= 365 * DAY,
      over90: (c) => !!c.lastOrder && age(c) > 90 * DAY,
      over365: (c) => !!c.lastOrder && age(c) > 365 * DAY,
    };
    const recent = (c: { lastOrder: Date | null; joined: Date | null }) => c.lastOrder?.getTime() ?? c.joined?.getTime() ?? 0;
    const sorts = {
      recent: (a, b) => recent(b) - recent(a),
      spent: (a, b) => b.spent - a.spent || recent(b) - recent(a),
      orders: (a, b) => b.orders - a.orders || b.spent - a.spent,
      name: (a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email, "en", { sensitivity: "base" }),
    } satisfies Record<typeof input.sort, (a: CustomerRow, b: CustomerRow) => number>;
    type CustomerRow = typeof byEmail extends Map<string, infer R> ? R : never;
    const all = [...byEmail.values()].filter(
      (c) =>
        (!t || `${c.email} ${c.name ?? ""} ${c.phone ?? ""} ${c.city ?? ""}`.toLowerCase().includes(t)) &&
        (input.who !== "ordered" || c.orders > 0) &&
        (input.who !== "never" || c.orders === 0) &&
        (input.who !== "open" || c.open > 0) &&
        (input.who !== "repeat" || c.orders >= 2) &&
        (input.who !== "guest" || !c.account) &&
        (input.who !== "account" || c.account) &&
        (!input.state || c.state === input.state) &&
        (!input.last || lastOk[input.last](c)) &&
        (input.minSpent == null || c.spent >= input.minSpent) &&
        (input.maxSpent == null || c.spent <= input.maxSpent),
    );
    return {
      count: all.length,
      buyers: all.filter((c) => c.orders > 0).length,
      spent: all.reduce((s, c) => s + c.spent, 0),
      customers: all.sort(sorts[input.sort]).slice(0, 1000),
    };
  }),
  /** One customer: account details, saved addresses, every order (open first) and totals. */
  customer: adminProcedure.input(z.object({ email: z.string().max(200) })).query(async ({ ctx, input }) => {
    const email = input.email.trim().toLowerCase();
    const [user] = await ctx.db.select().from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
    const [list, saved] = await Promise.all([
      ctx.db
        .select()
        .from(orders)
        .where(user ? or(sql`lower(${orders.email}) = ${email}`, eq(orders.userId, user.id)) : sql`lower(${orders.email}) = ${email}`)
        .orderBy(desc(orders.createdAt))
        .limit(200),
      user ? ctx.db.select().from(addresses).where(eq(addresses.userId, user.id)).orderBy(desc(addresses.isDefault)) : Promise.resolve([]),
    ]);
    if (!user && !list.length) throw new TRPCError({ code: "NOT_FOUND", message: "No customer with that email." });
    const items = list.length ? await ctx.db.select({ orderId: orderItems.orderId, qty: orderItems.qty, name: orderItems.name }).from(orderItems).where(inArray(orderItems.orderId, list.map((o) => o.id))) : [];
    const withItems = list.map((o) => ({ ...o, items: items.filter((i) => i.orderId === o.id) }));
    const counted = withItems.filter((o) => ["paid", "packed", "shipped", "delivered"].includes(o.status));
    const spent = counted.reduce((s, o) => s + o.total, 0);
    const latest = list.find((o) => o.status !== "pending_payment")?.shippingAddress ?? list[0]?.shippingAddress ?? null;
    return {
      email,
      account: user ? { id: user.id, name: user.name, phone: user.phone, role: user.role, joined: user.createdAt } : null,
      name: user?.name ?? latest?.name ?? null,
      phone: user?.phone ?? latest?.phone ?? null,
      latestAddress: latest,
      addresses: saved,
      stats: {
        orders: withItems.filter((o) => o.status !== "pending_payment").length,
        spent,
        average: counted.length ? Math.round(spent / counted.length) : 0,
        firstOrder: counted.at(-1)?.createdAt ?? null,
        lastOrder: counted[0]?.createdAt ?? null,
      },
      open: withItems.filter((o) => ["paid", "packed", "shipped"].includes(o.status)),
      past: withItems.filter((o) => !["paid", "packed", "shipped"].includes(o.status)),
    };
  }),

  /** Invoice for one order (built into a PDF in the browser). Only for orders that were paid. */
  invoice: adminProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    const [o] = await ctx.db.select().from(orders).where(eq(orders.id, input.id)).limit(1);
    if (!o) throw new TRPCError({ code: "NOT_FOUND" });
    if (!o.paidAt) throw new TRPCError({ code: "BAD_REQUEST", message: "This order hasn't been paid, so there's no invoice yet." });
    return invoiceData(ctx.db, o);
  }),
  /** Shipping labels: chosen orders, or every order matching the Orders filters (unpaid and cancelled ones left out), at most 200. */
  labels: adminProcedure
    .input(z.object({ ids: z.array(z.number().int()).max(200).optional(), filter: orderFilter.optional() }))
    .query(async ({ ctx, input }) => {
      const printable = sql`${orders.status} not in ('pending_payment','cancelled','refunded')`;
      const where = input.ids ? and(inArray(orders.id, input.ids.length ? input.ids : [-1]), printable) : and(orderWhere(input.filter ?? orderFilter.parse({})), printable);
      const list = await ctx.db.select().from(orders).where(where).orderBy(ORDER_SORT[input.filter?.sort ?? "old"], asc(orders.id)).limit(201);
      if (list.length > 200) throw new TRPCError({ code: "BAD_REQUEST", message: "That's more than 200 orders. Narrow the filters (for example the Paid tab or a date) and try again." });
      const [business, labels] = await Promise.all([businessInfo(ctx.db), labelData(ctx.db, list)]);
      return { business, labels };
    }),
  order: adminProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    const [o] = await ctx.db.select().from(orders).where(eq(orders.id, input.id)).limit(1);
    if (!o) throw new TRPCError({ code: "NOT_FOUND" });
    const [items, events, customer] = await Promise.all([
      ctx.db.select().from(orderItems).where(eq(orderItems.orderId, o.id)),
      ctx.db.select().from(orderEvents).where(eq(orderEvents.orderId, o.id)).orderBy(desc(orderEvents.createdAt)),
      o.userId ? ctx.db.select().from(users).where(eq(users.id, o.userId)).limit(1) : Promise.resolve([]),
    ]);
    // What to pack: expand bundles into components (incl. packing material)
    const pick = new Map<string, number>();
    for (const it of items) {
      const comps = it.productId
        ? await ctx.db.select({ name: sql<string>`coalesce(${products.adminName}, ${products.name})`, qty: bundleItems.qty }).from(bundleItems).innerJoin(products, eq(products.id, bundleItems.productId)).where(eq(bundleItems.bundleId, it.productId))
        : [];
      if (!comps.length) pick.set(it.name, (pick.get(it.name) ?? 0) + it.qty);
      for (const c of comps) pick.set(c.name, (pick.get(c.name) ?? 0) + c.qty * it.qty);
    }
    // The same customer's other orders (by email or account), newest first, for context while packing.
    const others = await ctx.db
      .select({ id: orders.id, number: orders.number, status: orders.status, total: orders.total, createdAt: orders.createdAt })
      .from(orders)
      .where(and(sql`${orders.id} <> ${o.id}`, o.userId ? or(sql`lower(${orders.email}) = lower(${o.email})`, eq(orders.userId, o.userId)) : sql`lower(${orders.email}) = lower(${o.email})`, sql`${orders.status} <> 'pending_payment'`))
      .orderBy(desc(orders.createdAt))
      .limit(50);
    const otherSpent = others.filter((x) => ["paid", "packed", "shipped", "delivered"].includes(x.status)).reduce((sum, x) => sum + x.total, 0);
    return { ...o, items, events, customer: customer[0] ?? null, otherOrders: others.slice(0, 8), customerTotals: { orders: others.length + 1, spent: otherSpent + (["paid", "packed", "shipped", "delivered"].includes(o.status) ? o.total : 0) }, pickList: [...pick].map(([name, qty]) => ({ name, qty })), allowedNext: nextStates(o.status, "admin") };
  }),
  updateOrder: adminProcedure
    .input(
      z.object({
        id: z.number(),
        status: z.enum(STATUSES).optional(),
        trackingNumber: z.string().trim().max(40).nullable().optional(),
        message: z.string().trim().max(300).optional(),
        location: z.string().trim().max(100).optional(),
        adminNote: z.string().trim().max(1000).nullable().optional(),
        restock: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [o] = await ctx.db.select().from(orders).where(eq(orders.id, input.id)).limit(1);
      if (!o) throw new TRPCError({ code: "NOT_FOUND" });

      // Plain field edits (not part of the lifecycle)
      const patch: Partial<typeof orders.$inferInsert> = {};
      const tracking = input.trackingNumber === undefined ? undefined : input.trackingNumber?.toUpperCase() || null;
      if (tracking !== undefined && tracking !== o.trackingNumber) patch.trackingNumber = tracking;
      if (input.adminNote !== undefined) patch.adminNote = input.adminNote;
      if (Object.keys(patch).length) await ctx.db.update(orders).set(patch).where(eq(orders.id, o.id));

      // Lifecycle moves go through the state machine
      if (input.status && input.status !== o.status) {
        const r = await transitionOrder(ctx.db, {
          orderId: o.id,
          to: input.status,
          actor: "admin",
          source: "admin",
          trackingNumber: tracking ?? undefined,
          message: input.message,
          location: input.location,
          restock: input.restock,
        });
        if (!r.ok) throw new TRPCError({ code: r.reason === "not_found" ? "NOT_FOUND" : r.reason === "conflict" ? "CONFLICT" : "BAD_REQUEST", message: r.message });
        return { ok: true };
      }

      // A note on the timeline without a status change
      if (input.message || (patch.trackingNumber && o.trackingNumber !== patch.trackingNumber)) {
        await ctx.db.insert(orderEvents).values({
          orderId: o.id,
          status: null,
          message: input.message || `India Post tracking: ${patch.trackingNumber}`,
          location: input.location || null,
          source: "admin",
        });
      }
      return { ok: true };
    }),

  // ── Discounts ──────────────────────────────────────────
  discounts: adminProcedure.query(({ ctx }) => ctx.db.select().from(discounts).orderBy(desc(discounts.active), desc(discounts.createdAt))),
  saveDiscount: adminProcedure
    .input(
      z.object({
        id: z.number().optional(),
        kind: z.enum(["sale", "coupon", "auto_cart"]),
        name: z.string().trim().min(2).max(80),
        code: z.string().trim().max(30).nullable().optional(),
        type: z.enum(["percent", "flat", "free_shipping"]),
        value: z.number().int().min(0),
        productIds: z.array(z.number()).default([]),
        categoryIds: z.array(z.number()).default([]),
        minSubtotal: z.number().int().min(0).default(0),
        maxDiscount: z.number().int().min(0).nullable().optional(),
        usageLimit: z.number().int().min(1).nullable().optional(),
        perUserLimit: z.number().int().min(1).nullable().optional(),
        startsAt: z.date().nullable().optional(),
        endsAt: z.date().nullable().optional(),
        active: z.boolean().default(true),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { id, ...d } = input;
      if (d.type === "percent" && (d.value < 1 || d.value > 90)) throw new TRPCError({ code: "BAD_REQUEST", message: "Percent off must be between 1 and 90." });
      if (d.kind === "sale" && d.type === "free_shipping") throw new TRPCError({ code: "BAD_REQUEST", message: "A sale changes product prices. Use a coupon or automatic cart offer for free shipping." });
      const code = d.kind === "coupon" ? d.code?.toUpperCase().replace(/\s+/g, "") || null : null;
      if (d.kind === "coupon" && !code) throw new TRPCError({ code: "BAD_REQUEST", message: "Coupons need a code." });
      if (code) {
        const [clash] = await ctx.db.select({ id: discounts.id }).from(discounts).where(sql`upper(${discounts.code}) = ${code}`).limit(1);
        if (clash && clash.id !== id) throw new TRPCError({ code: "CONFLICT", message: `Code ${code} already exists.` });
      }
      const values = { ...d, code };
      if (id) await ctx.db.update(discounts).set(values).where(eq(discounts.id, id));
      else await ctx.db.insert(discounts).values(values);
      return { ok: true };
    }),
  toggleDiscount: adminProcedure.input(z.object({ id: z.number(), active: z.boolean() })).mutation(async ({ ctx, input }) => {
    await ctx.db.update(discounts).set({ active: input.active }).where(eq(discounts.id, input.id));
    return { ok: true };
  }),
  deleteDiscount: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    await ctx.db.delete(discounts).where(eq(discounts.id, input.id));
    return { ok: true };
  }),

  // ── Festivals ──────────────────────────────────────────
  festivals: adminProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db
      .select({ f: festivals, count: count(festivalProducts.productId) })
      .from(festivals)
      .leftJoin(festivalProducts, eq(festivalProducts.festivalId, festivals.id))
      .groupBy(festivals.id)
      .orderBy(festivals.sortOrder, festivals.festivalDate);
    return rows.map(({ f, count }) => ({ ...f, productCount: count, state: festivalState(f) }));
  }),
  festival: adminProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    const [f] = await ctx.db.select().from(festivals).where(eq(festivals.id, input.id)).limit(1);
    if (!f) throw new TRPCError({ code: "NOT_FOUND", message: "Page not found" });
    const links = await ctx.db.select().from(festivalProducts).where(eq(festivalProducts.festivalId, f.id)).orderBy(festivalProducts.sortOrder);
    return { ...f, productIds: links.map((l) => l.productId) };
  }),
  /** Light product list for pickers (festivals, etc.). */
  productPicker: adminProcedure.query(({ ctx }) =>
    ctx.db
      .select({ id: products.id, name: sql<string>`coalesce(${products.adminName}, ${products.name})`, kind: products.kind, visibility: products.visibility, image: sql<string | null>`${products.images}->>0`, price: products.price })
      .from(products)
      .where(notInArray(products.visibility, ["internal"]))
      .orderBy(products.name),
  ),
  saveFestival: adminProcedure
    .input(
      z.object({
        id: z.number().optional(),
        name: z.string().trim().min(2, "Give the page a name").max(60),
        slug: z.string().trim().max(60).optional(),
        tagline: z.string().trim().max(140).nullable(),
        description: z.string().trim().max(1200).nullable(),
        festivalDate: z.date().nullable(),
        showFrom: z.date().nullable(),
        showUntil: z.date().nullable(),
        image: z.string().trim().max(500).nullable(),
        accent: z.enum(FESTIVAL_ACCENTS),
        showInMenu: z.boolean(),
        active: z.boolean(),
        sortOrder: z.number().int().min(0).max(999),
        productIds: z.array(z.number().int()).max(200),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { id, productIds, slug: rawSlug, ...data } = input;
      if (data.showFrom && data.showUntil && data.showUntil <= data.showFrom)
        throw new TRPCError({ code: "BAD_REQUEST", message: "“Hide after” must be later than “Show from”." });
      if (data.image && !/^(https:\/\/|\/)/.test(data.image)) throw new TRPCError({ code: "BAD_REQUEST", message: "Banner must be an uploaded image." });
      const slug = slugify(rawSlug || data.name);
      if (!slug) throw new TRPCError({ code: "BAD_REQUEST", message: "Give the page a name with letters." });
      const [clash] = await ctx.db.select({ id: festivals.id }).from(festivals).where(eq(festivals.slug, slug)).limit(1);
      if (clash && clash.id !== id) throw new TRPCError({ code: "CONFLICT", message: `Another page already uses the link /c/${slug}.` });
      if (data.showInMenu) {
        const others = await ctx.db.select({ id: festivals.id, name: festivals.name }).from(festivals).where(and(eq(festivals.showInMenu, true), eq(festivals.active, true)));
        const inMenu = others.filter((o) => o.id !== id);
        if (inMenu.length >= MAX_MENU_PAGES)
          throw new TRPCError({ code: "BAD_REQUEST", message: `Only ${MAX_MENU_PAGES} pages fit in the store menu. Turn off “Show in the store menu” on ${inMenu.map((o) => o.name).join(" or ")} first.` });
      }
      const unique = [...new Set(productIds)];
      return ctx.db.transaction(async (tx) => {
        let fid = id;
        if (fid) {
          const r = await tx.update(festivals).set({ ...data, slug }).where(eq(festivals.id, fid)).returning({ id: festivals.id });
          if (!r.length) throw new TRPCError({ code: "NOT_FOUND", message: "Page not found" });
        } else {
          const [r] = await tx.insert(festivals).values({ ...data, slug }).returning({ id: festivals.id });
          fid = r.id;
        }
        await tx.delete(festivalProducts).where(eq(festivalProducts.festivalId, fid));
        if (unique.length) await tx.insert(festivalProducts).values(unique.map((productId, i) => ({ festivalId: fid!, productId, sortOrder: i })));
        return { id: fid, slug };
      });
    }),
  deleteFestival: adminProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    await ctx.db.delete(festivals).where(eq(festivals.id, input.id));
    return { ok: true };
  }),

  // ── Top ribbon ────────────────────────────────────────
  saveRibbon: adminProcedure
    .input(
      z.object({
        items: z.array(z.object({ text: z.string().trim().min(1).max(120), href: z.string().trim().max(300).optional() })).max(12),
        seconds: z.number().int().min(10).max(120),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const ribbon = input.items.map((i) => {
        const href = safeRibbonHref(i.href);
        if (i.href?.trim() && !href) throw new TRPCError({ code: "BAD_REQUEST", message: `Link “${i.href}” must start with / (a store page) or https://` });
        return href ? { text: i.text, href } : { text: i.text };
      });
      await saveSettings(ctx.db, { ribbon, ribbonSeconds: input.seconds, announcement: ribbon.map((r) => r.text).join(" · ") });
      return { ok: true };
    }),

  // ── Shop menu ─────────────────────────────────────────
  saveMenu: adminProcedure
    .input(z.object({ categories: z.array(z.string().regex(/^[a-z0-9-]{1,80}$/)).max(40) }))
    .mutation(async ({ ctx, input }) => {
      await saveSettings(ctx.db, { menuCategories: [...new Set(input.categories)] });
      return { ok: true };
    }),

  // ── Home banner (hero carousel) ───────────────────────
  /** Saved slides, plus what the automatic banner shows right now (the starting point when setting it up). */
  heroSlides: adminProcedure.query(async ({ ctx }) => {
    const [settings, all, { content }, named] = await Promise.all([
      getSettings(ctx.db),
      listStoreProducts(ctx.db),
      getSite(),
      ctx.db.select({ id: products.id, adminName: products.adminName }).from(products).where(isNotNull(products.adminName)),
    ]);
    const adminNames = new Map(named.map((n) => [n.id, n.adminName!]));
    return {
      saved: settings.heroSlides,
      automatic: automaticHeroSlides(all, content.home, content.nav.boxes),
      products: all.map((p) => ({ id: p.id, name: adminNames.get(p.id) ?? p.name, image: p.image, price: p.price, kind: p.kind, group: p.bundleGroup, category: p.categoryName, soldOut: p.available === 0 })),
    };
  }),
  saveHeroSlides: adminProcedure
    .input(
      z.object({
        slides: z
          .array(
            z.object({
              id: z.string().regex(/^[\w-]{1,40}$/),
              kind: z.enum(["brand", "feature", "trio"]),
              label: z.string().trim().max(40).optional(),
              title: z.string().trim().min(1, "Every slide needs a headline").max(80),
              lede: z.string().trim().max(200).optional(),
              action: z.string().trim().min(1, "Every slide needs button words").max(32),
              href: z.string().trim().min(1).max(300),
              secondaryLabel: z.string().trim().max(32).optional(),
              secondaryHref: z.string().trim().max(300).optional(),
              productIds: z.array(z.number().int()).max(3),
              hidden: z.boolean().optional(),
            }),
          )
          .max(HERO_MAX_SLIDES),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const slides = input.slides.map((s, i) => {
        const n = i + 1;
        const href = safeRibbonHref(s.href);
        if (!href) throw new TRPCError({ code: "BAD_REQUEST", message: `Slide ${n}: the button link must start with / (a store page) or https://` });
        const secondaryHref = s.secondaryLabel ? safeRibbonHref(s.secondaryHref) : undefined;
        if (s.secondaryLabel && !secondaryHref) throw new TRPCError({ code: "BAD_REQUEST", message: `Slide ${n}: the second link must start with / or https://` });
        const need = HERO_PRODUCTS[s.kind];
        if (s.productIds.length < need) throw new TRPCError({ code: "BAD_REQUEST", message: `Slide ${n}: pick ${need === 1 ? "a product" : `${need} products`}` });
        return {
          id: s.id,
          kind: s.kind,
          ...(s.label ? { label: s.label } : {}),
          title: s.title,
          ...(s.lede && s.kind !== "trio" ? { lede: s.lede } : {}),
          action: s.action,
          href,
          ...(s.secondaryLabel && secondaryHref ? { secondaryLabel: s.secondaryLabel, secondaryHref } : {}),
          productIds: s.productIds.slice(0, need),
          ...(s.hidden ? { hidden: true } : {}),
        };
      });
      await saveSettings(ctx.db, { heroSlides: slides });
      return { ok: true };
    }),

  // ── Settings & import ──────────────────────────────────
  settings: adminProcedure.query(async ({ ctx }) => ({
    ...(await getSettings(ctx.db)),
    integrations: {
      razorpay: env.razorpayConfigured(),
      razorpayWebhook: !!env.razorpay().webhookSecret,
      r2: env.r2Configured(),
      email: !!env.resendKey(),
      shippingWebhook: !!env.shippingWebhookSecret(),
    },
  })),
  saveSettings: adminProcedure
    .input(
      z.object({
        shippingFee: z.number().int().min(0),
        freeShippingThreshold: z.number().int().min(0),
        announcement: z.string().max(200).optional(),
        deliveryDaysMin: z.number().int().min(1).max(30),
        deliveryDaysMax: z.number().int().min(1).max(45),
        supportEmail: z.string().max(120),
        supportPhone: z.string().max(20),
        instagram: z.string().max(200),
        creatorInstagram: z.string().max(200).optional(),
        youtube: z.string().max(200),
        businessName: z.string().trim().max(120).optional(),
        businessAddress: z.string().trim().max(400).optional(),
        businessPhone: z.string().trim().max(20).optional(),
        ticketCopyEmail: z.union([z.literal(""), z.email("Enter a valid email for ticket copies")]).optional(),
        assistant: z.boolean().optional(),
        gstin: z
          .string()
          .trim()
          .toUpperCase()
          .refine((v) => v === "" || /^[0-9]{2}[A-Z0-9]{13}$/.test(v), "A GST number has 15 letters and digits, like 07ABCDE1234F1Z5")
          .optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await saveSettings(ctx.db, input);
      return { ok: true };
    }),
  importSheet: adminProcedure
    .input(
      z.object({
        products: z.array(z.object({ sku: z.string(), name: z.string(), category: z.string(), cost: z.number(), price: z.number() })).max(2000),
        bundles: z.array(z.object({ name: z.string(), group: z.string(), items: z.array(z.string()), mrp: z.number().nullable(), price: z.number().nullable() })).max(200),
        warnings: z.array(z.string()).default([]),
      }),
    )
    .mutation(({ ctx, input }) => importSheet(ctx.db, input)),
  // ── Excel: catalogue upload (upsert by URL), catalogue download, stock & sales report ──
  importCatalogue: adminProcedure
    .input(
      z.object({
        apply: z.boolean(),
        rows: z
          .array(z.object({ sheet: z.enum(["Products", "Boxes"]), row: z.number().int(), cells: z.record(z.string(), z.string().max(20000)) }))
          .max(ROW_LIMIT),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const plan = await importCatalogue(ctx.db, input.rows as RawRow[], { apply: input.apply, userId: ctx.user.id });
      if (plan.applied) await nudgeAlerts(ctx.db);
      return plan;
    }),
  /** Everything needed to write the catalogue file (same columns as the upload). */
  exportCatalogue: adminProcedure.query(async ({ ctx }) => {
    const [rows, cats, comps, ratings] = await Promise.all([
      ctx.db.select().from(products).orderBy(products.kind, products.name),
      ctx.db.select({ id: categories.id, name: categories.name }).from(categories).orderBy(categories.sortOrder, categories.name),
      ctx.db.select().from(bundleItems),
      ratingSummaries(ctx.db),
    ]);
    const catName = new Map(cats.map((c) => [c.id, c.name]));
    const slugOf = new Map(rows.map((p) => [p.id, p.slug]));
    const byId = new Map(rows.map((p) => [p.id, p]));
    return {
      categories: cats.map((c) => c.name),
      products: rows.map((p) => ({
        url: p.slug,
        sku: p.sku,
        kind: p.kind,
        name: p.name,
        adminName: p.adminName,
        group: p.bundleGroup,
        category: p.categoryId ? (catName.get(p.categoryId) ?? null) : null,
        tagline: p.tagline,
        description: p.description,
        story: p.story,
        faqs: p.faqs,
        price: p.price,
        mrp: p.mrp,
        cost: p.cost,
        originalCost: p.originalCost,
        otherCost: p.otherCost,
        stock: p.stock,
        visibility: p.visibility,
        pinRank: p.pinRank,
        boost: p.boost,
        featured: p.featured,
        comingSoon: p.comingSoon,
        boxOnly: p.boxOnly,
        launchAt: p.launchAt,
        photos: p.images,
        videos: p.videos,
        contents: comps.filter((c) => c.bundleId === p.id).map((c) => ({ url: slugOf.get(c.productId) ?? "?", qty: c.qty })),
        worth:
          p.kind === "bundle"
            ? boxWorth(comps.filter((c) => c.bundleId === p.id).flatMap((c) => { const it = byId.get(c.productId); return it ? [{ ...it, qty: c.qty }] : []; }))
            : null,
        rating: ratings.get(p.id) ?? null,
      })),
    };
  }),
  /** Raw numbers for the stock & sales workbook (built in the browser). Dates are ISO; money in paise. */
  reportData: adminProcedure.input(z.object({ from: z.string().datetime(), to: z.string().datetime(), sales: z.boolean().default(true), stock: z.boolean().default(true) })).query(async ({ ctx, input }) => {
    const from = new Date(input.from);
    const to = new Date(input.to);
    const counted = ["paid", "packed", "shipped", "delivered"] as const;
    const [prods, before, moves, ords] = await Promise.all([
      ctx.db
        .select({ id: products.id, sku: products.sku, name: products.name, kind: products.kind, cost: products.cost, price: products.price, visibility: products.visibility, stock: products.stock, views: products.viewCount, category: categories.name, group: products.bundleGroup })
        .from(products)
        .leftJoin(categories, eq(categories.id, products.categoryId))
        .orderBy(products.kind, products.name),
      // Stock at the start: each product's balance after its last movement before the period.
      // Only what the chosen sheets need is read (stock sheets need movements; sales and stock sheets need orders).
      !input.stock ? Promise.resolve([]) : ctx.db.execute(sql`select distinct on (product_id) product_id as "productId", balance_after as "balance" from stock_movements where created_at < ${from.toISOString()} order by product_id, created_at desc, id desc`),
      !input.stock ? Promise.resolve([]) : ctx.db
        .select({ id: stockMovements.id, productId: stockMovements.productId, delta: stockMovements.delta, balanceAfter: stockMovements.balanceAfter, reason: stockMovements.reason, note: stockMovements.note, createdAt: stockMovements.createdAt, orderNumber: orders.number })
        .from(stockMovements)
        .leftJoin(orders, eq(orders.id, stockMovements.orderId))
        .where(and(gte(stockMovements.createdAt, from), sql`${stockMovements.createdAt} < ${to.toISOString()}`))
        .orderBy(stockMovements.createdAt, stockMovements.id),
      !input.sales ? Promise.resolve([]) : ctx.db
        .select()
        .from(orders)
        .where(and(isNotNull(orders.paidAt), gte(orders.paidAt, from), sql`${orders.paidAt} < ${to.toISOString()}`))
        .orderBy(orders.paidAt),
    ]);
    const [lines, contents] = await Promise.all([
      ords.length ? ctx.db.select().from(orderItems).where(inArray(orderItems.orderId, ords.map((o) => o.id))) : Promise.resolve([]),
      ctx.db.select({ bundleId: bundleItems.bundleId, productId: bundleItems.productId, qty: bundleItems.qty }).from(bundleItems),
    ]);
    const beforeRows = ((before as unknown as { rows?: { productId: number; balance: number }[] }).rows ?? (before as unknown as { productId: number; balance: number }[])) as { productId: number; balance: number }[];
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      products: prods,
      opening: Object.fromEntries(beforeRows.map((b) => [b.productId, Number(b.balance)])),
      movements: moves,
      orders: ords.map((o) => ({
        id: o.id,
        number: o.number,
        status: o.status,
        counted: (counted as readonly string[]).includes(o.status),
        paidAt: o.paidAt!,
        email: o.email,
        name: o.shippingAddress.name,
        city: o.shippingAddress.city,
        state: o.shippingAddress.state,
        subtotal: o.subtotal,
        discount: o.discountTotal,
        shipping: o.shippingFee,
        total: o.total,
        coupon: o.couponCode,
        offers: o.discountLines.map((d) => ({ label: d.label, amount: d.amount, code: d.code ?? null })),
        userId: o.userId,
      })),
      contents,
      lines: lines.map((l) => ({ orderId: l.orderId, productId: l.productId, sku: l.sku, name: l.name, qty: l.qty, unitPrice: l.unitPrice, lineTotal: l.lineTotal })),
    };
  }),
  webhookLog: adminProcedure.query(({ ctx }) => ctx.db.select().from(webhookEvents).orderBy(desc(webhookEvents.receivedAt)).limit(50)),
});
