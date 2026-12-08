/**
 * Product reviews. Rules in src/lib/reviews.ts. Shoppers see only approved, non-demo reviews.
 * Store reads are cached (sharedCached); approving, hiding, pinning or auto-published reviews clear the cache.
 */
import { and, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { bundleItems, festivals, orderItems, orders, productReviews, products, type ProductReview } from "@/db/schema";
import {
  BOUGHT_STATUSES,
  MAX_PINNED,
  REVIEWS_PAGE,
  REVIEW_PHOTOS_MAX,
  reviewerName,
  type AdminSource,
  type HideReason,
  type RatingSummary,
  type ReviewHistogram,
  type ReviewSource,
  type ReviewStatus,
} from "@/lib/reviews";
import { clearCache, sharedCached } from "./cache";
import { getSettings } from "./settings";
import { deleteMedia, isOwnMedia, isOwnReviewPhoto } from "./storage";

export class ReviewError extends Error {}

/** What a shopper sees for one review (no email, no user id, no moderation details). */
export type PublicReview = { id: number; name: string; rating: number; title: string | null; body: string; images: string[]; source: ReviewSource; verified: boolean; pinned: boolean; date: string };

const isPublic = and(eq(productReviews.status, "approved"), ne(productReviews.source, "demo"));

const toPublic = (r: ProductReview): PublicReview => ({
  id: r.id,
  name: r.name,
  rating: r.rating,
  title: r.title,
  body: r.body,
  images: r.images ?? [],
  source: r.source,
  verified: r.source === "shopper" && r.verified,
  pinned: r.pinned,
  date: r.receivedAt.toISOString(),
});

/** Reviews show only on products shoppers can open (public; "Only in boxes" items are public too). */
async function isShown(db: DB, productId: number) {
  const [p] = await db.select({ visibility: products.visibility }).from(products).where(eq(products.id, productId)).limit(1);
  return p?.visibility === "public";
}

const EMPTY_PAGE = { items: [] as PublicReview[], hasMore: false };

async function publicPage(db: DB, productId: number, offset: number, limit = REVIEWS_PAGE) {
  const rows = await db
    .select()
    .from(productReviews)
    .where(and(eq(productReviews.productId, productId), isPublic))
    .orderBy(desc(productReviews.pinned), desc(productReviews.receivedAt), desc(productReviews.id))
    .limit(limit + 1)
    .offset(offset);
  return { items: rows.slice(0, limit).map(toPublic), hasMore: rows.length > limit };
}

/**
 * Summary + histogram + first page for the product page (server rendered, so reviews are in the HTML).
 * `ld` = the same figures from reviews written on this store only (source "shopper"), for search engine
 * structured data: Google wants ratings collected directly from users of the site, so feedback the admin
 * typed in (WhatsApp etc.) stays visible on the page but never goes into AggregateRating / Review.
 */
export function productReviewData(db: DB, productId: number) {
  return sharedCached(`reviews:v3:${productId}`, { memoryMs: 30_000 }, async () => {
    const empty = { average: 0, count: 0, histogram: [0, 0, 0, 0, 0] as ReviewHistogram, ...EMPTY_PAGE, ld: { average: 0, count: 0, items: [] as PublicReview[] } };
    if (!(await isShown(db, productId))) return empty;
    const where = and(eq(productReviews.productId, productId), isPublic);
    const [counts, first, ldItems] = await Promise.all([
      db
        .select({ rating: productReviews.rating, source: productReviews.source, n: sql<number>`count(*)`.mapWith(Number) })
        .from(productReviews)
        .where(where)
        .groupBy(productReviews.rating, productReviews.source),
      publicPage(db, productId, 0),
      db
        .select()
        .from(productReviews)
        .where(and(where, eq(productReviews.source, "shopper")))
        .orderBy(desc(productReviews.pinned), desc(productReviews.receivedAt), desc(productReviews.id))
        .limit(3),
    ]);
    const summarise = (rows: typeof counts) => {
      const histogram: ReviewHistogram = [0, 0, 0, 0, 0];
      for (const c of rows) if (c.rating >= 1 && c.rating <= 5) histogram[c.rating - 1] += c.n;
      const count = histogram.reduce((s, n) => s + n, 0);
      const average = count ? histogram.reduce((s, n, i) => s + n * (i + 1), 0) / count : 0;
      return { histogram, count, average };
    };
    const all = summarise(counts);
    const own = summarise(counts.filter((c) => c.source === "shopper"));
    return { ...all, ...first, ld: { average: own.average, count: own.count, items: ldItems.map(toPublic) } };
  });
}
export type ProductReviewData = Awaited<ReturnType<typeof productReviewData>>;

export async function moreReviews(db: DB, productId: number, offset: number) {
  if (!(await isShown(db, productId))) return EMPTY_PAGE;
  return publicPage(db, productId, Math.max(0, offset));
}

/** Average + count per product, for cards and the catalogue (approved, non-demo only). */
export async function ratingSummaries(db: DB): Promise<Map<number, RatingSummary>> {
  const rows = await db
    .select({
      productId: productReviews.productId,
      average: sql<number>`avg(${productReviews.rating})`.mapWith(Number),
      count: sql<number>`count(*)`.mapWith(Number),
    })
    .from(productReviews)
    .where(isPublic)
    .groupBy(productReviews.productId);
  return new Map(rows.map((r) => [r.productId, { average: Math.round(r.average * 10) / 10, count: r.count }]));
}

/**
 * True when the account has a paid (not cancelled/refunded) order containing this product, either on its own
 * or inside a box/set that holds it today (current bundle_items). So box buyers can review the items they got,
 * which also makes "Only in boxes" items reviewable.
 */
export async function hasBought(db: DB, userId: number, productId: number) {
  const boxesWithIt = db.select({ id: bundleItems.bundleId }).from(bundleItems).where(eq(bundleItems.productId, productId));
  const [row] = await db
    .select({ id: orders.id })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(
      and(
        eq(orders.userId, userId),
        inArray(orders.status, [...BOUGHT_STATUSES]),
        or(eq(orderItems.productId, productId), inArray(orderItems.productId, boxesWithIt)),
      ),
    )
    .limit(1);
  return !!row;
}

/** May this account write (or edit) a review of this product: public product, and bought it or already reviewed it. */
export async function canReview(db: DB, userId: number, productId: number) {
  const [p] = await db.select({ visibility: products.visibility }).from(products).where(eq(products.id, productId)).limit(1);
  if (p?.visibility !== "public") return false;
  if (await hasBought(db, userId, productId)) return true;
  const [mine] = await db
    .select({ id: productReviews.id })
    .from(productReviews)
    .where(and(eq(productReviews.productId, productId), eq(productReviews.userId, userId)))
    .limit(1);
  return !!mine;
}

/** Photo files from `urls` that nothing in the database points at any more (reviews, products, custom pages, orders). */
async function unusedFiles(db: DB, urls: string[]) {
  if (!urls.length) return [];
  const arr = sql`array[${sql.join(urls.map((u) => sql`${u}`), sql`, `)}]`;
  const [reviews, prods, pages, ordered] = await Promise.all([
    db.select({ images: productReviews.images }).from(productReviews).where(sql`${productReviews.images} ?| ${arr}`),
    db.select({ images: products.images }).from(products).where(sql`${products.images} ?| ${arr}`),
    db.select({ image: festivals.image }).from(festivals).where(inArray(festivals.image, urls)),
    db.select({ image: orderItems.image }).from(orderItems).where(inArray(orderItems.image, urls)),
  ]);
  const used = new Set([...reviews.flatMap((r) => r.images), ...prods.flatMap((p) => p.images), ...pages.map((x) => x.image), ...ordered.map((x) => x.image)]);
  return urls.filter((u) => !used.has(u));
}

/** Deletes the files of photos taken off a review, unless something else still uses them. Never throws. */
async function dropFiles(db: DB, urls: string[]) {
  const gone = await unusedFiles(db, urls).catch(() => []);
  await Promise.allSettled(gone.map(deleteMedia));
}

/** Clean list of review photos: unique, at most REVIEW_PHOTOS_MAX, each passing `ok`. */
function cleanPhotos(urls: string[], ok: (u: string) => boolean) {
  const list = [...new Set(urls.map((u) => u.trim()))];
  if (list.length > REVIEW_PHOTOS_MAX) throw new ReviewError(`Add at most ${REVIEW_PHOTOS_MAX} photos.`);
  if (list.some((u) => !ok(u))) throw new ReviewError("One of the photos isn’t valid. Remove it and add it again.");
  return list;
}

/** For the logged-in shopper on a product page: may they write, and what did they write before. */
export async function myReview(db: DB, userId: number, productId: number) {
  const [bought, [mine]] = await Promise.all([
    hasBought(db, userId, productId),
    db.select().from(productReviews).where(and(eq(productReviews.productId, productId), eq(productReviews.userId, userId))).limit(1),
  ]);
  return {
    canReview: bought || !!mine,
    review: mine ? { rating: mine.rating, title: mine.title ?? "", body: mine.body, images: mine.images ?? [], status: mine.status as ReviewStatus } : null,
  };
}

type Who = { id: number; name: string | null };

/** Write or edit the shopper's own review. Buyers only. Goes to "Needs Approval" unless auto-publish is on. */
export async function submitReview(db: DB, who: Who, input: { productId: number; rating: number; title?: string; body: string; images?: string[] }) {
  const [p] = await db.select({ id: products.id, visibility: products.visibility }).from(products).where(eq(products.id, input.productId)).limit(1);
  if (!p || p.visibility !== "public") throw new ReviewError("This product can’t be reviewed.");
  const [bought, [mine]] = await Promise.all([
    hasBought(db, who.id, input.productId),
    db.select().from(productReviews).where(and(eq(productReviews.productId, input.productId), eq(productReviews.userId, who.id))).limit(1),
  ]);
  if (!bought && !mine) throw new ReviewError("Only shoppers who bought this can review it.");
  // A review that was hidden keeps its hide reason until the admin publishes it again, and its rewrites always
  // wait for approval (auto-publish never brings a hidden review back on its own).
  const wasHidden = !!mine?.hideReason || mine?.status === "hidden";
  const auto = (await getSettings(db)).reviewsAutoPublish && !wasHidden;
  const status: ReviewStatus = auto ? "approved" : "pending";
  // Photos: only files this account uploaded through the review upload (never someone else's or a foreign URL).
  // Omitted = keep the ones already on the review.
  const before = mine?.images ?? [];
  const images = input.images === undefined ? before : cleanPhotos(input.images, (u) => isOwnReviewPhoto(u, who.id) || before.includes(u));
  const values = {
    images,
    rating: input.rating,
    title: input.title?.trim() || null,
    body: input.body.trim(),
    name: reviewerName(who.name),
    // "Verified Buyer" is decided when the review is written or edited, from the orders at that moment.
    // A later refund or a box changing its contents doesn't change an existing review.
    verified: bought,
    status,
    hideReason: mine?.hideReason ?? null,
    // An edit is checked again (unless auto-publish), and loses its pin: the pinned text was the old one.
    pinned: auto ? (mine?.pinned ?? false) : false,
    updatedAt: new Date(),
  };
  // One review per shopper per product (unique index): two sends at once end up as one row, never an error.
  await db
    .insert(productReviews)
    .values({ ...values, productId: input.productId, userId: who.id, source: "shopper" })
    .onConflictDoUpdate({ target: [productReviews.productId, productReviews.userId], set: values });
  if (auto || mine?.status === "approved") await clearCache();
  await dropFiles(db, before.filter((u) => !images.includes(u)));
  return { status };
}

// ── Admin ──

export type AdminReviewFilter = { view: "pending" | "approved" | "hidden" | "all"; productId?: number; rating?: number; source?: ReviewSource; page: number; pageSize: number };

export async function adminReviews(db: DB, f: AdminReviewFilter) {
  const conds = [
    f.view !== "all" ? eq(productReviews.status, f.view) : undefined,
    f.productId ? eq(productReviews.productId, f.productId) : undefined,
    f.rating ? eq(productReviews.rating, f.rating) : undefined,
    f.source ? eq(productReviews.source, f.source) : undefined,
  ].filter((c) => !!c);
  const where = conds.length ? and(...conds) : undefined;
  const [rows, [{ n }], byStatus] = await Promise.all([
    db
      .select({ r: productReviews, productName: products.name, adminName: products.adminName, slug: products.slug })
      .from(productReviews)
      .innerJoin(products, eq(products.id, productReviews.productId))
      .where(where)
      .orderBy(desc(productReviews.pinned), desc(productReviews.createdAt), desc(productReviews.id))
      .limit(f.pageSize)
      .offset((f.page - 1) * f.pageSize),
    db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(productReviews).where(where),
    db.select({ status: productReviews.status, n: sql<number>`count(*)`.mapWith(Number) }).from(productReviews).groupBy(productReviews.status),
  ]);
  const counts = { pending: 0, approved: 0, hidden: 0, all: 0 };
  for (const s of byStatus) {
    counts[s.status as ReviewStatus] = s.n;
    counts.all += s.n;
  }
  return {
    count: n,
    counts,
    reviews: rows.map(({ r, productName, adminName, slug }) => ({
      id: r.id,
      productId: r.productId,
      productName: adminName || productName,
      slug,
      name: r.name,
      rating: r.rating,
      title: r.title,
      body: r.body,
      images: r.images ?? [],
      source: r.source,
      verified: r.verified,
      status: r.status,
      hideReason: r.hideReason as HideReason | null,
      pinned: r.pinned,
      fromAccount: r.userId != null,
      receivedAt: r.receivedAt,
      createdAt: r.createdAt,
      edited: r.updatedAt.getTime() - r.createdAt.getTime() > 60_000,
    })),
  };
}
export type AdminReview = Awaited<ReturnType<typeof adminReviews>>["reviews"][number];

export async function pendingReviewCount(db: DB) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(productReviews).where(eq(productReviews.status, "pending"));
  return n;
}

async function getReview(db: DB, id: number) {
  const [r] = await db.select().from(productReviews).where(eq(productReviews.id, id)).limit(1);
  if (!r) throw new ReviewError("Review not found.");
  return r;
}

export async function approveReview(db: DB, id: number) {
  await getReview(db, id);
  await db.update(productReviews).set({ status: "approved", hideReason: null, updatedAt: new Date() }).where(eq(productReviews.id, id));
}

export async function hideReview(db: DB, id: number, reason: HideReason) {
  await getReview(db, id);
  await db.update(productReviews).set({ status: "hidden", hideReason: reason, pinned: false, updatedAt: new Date() }).where(eq(productReviews.id, id));
}

/** Pinned reviews show first on the product page. Published, non-demo only; at most MAX_PINNED per product. */
export async function pinReview(db: DB, id: number, pinned: boolean) {
  const r = await getReview(db, id);
  if (pinned) {
    if (r.status !== "approved") throw new ReviewError("Publish the review before pinning it.");
    if (r.source === "demo") throw new ReviewError("Demo reviews are never shown, so they can’t be pinned.");
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(productReviews)
      .where(and(eq(productReviews.productId, r.productId), eq(productReviews.pinned, true), ne(productReviews.id, id)));
    if (n >= MAX_PINNED) throw new ReviewError(`At most ${MAX_PINNED} pinned reviews per product. Unpin one first.`);
  }
  await db.update(productReviews).set({ pinned }).where(eq(productReviews.id, id));
}

export type ReceivedReviewInput = { productId: number; name: string; rating: number; title?: string; body: string; images?: string[]; source: AdminSource; receivedAt: Date };

/** Real feedback received outside the store (WhatsApp, Instagram…), or a Demo row for layout tests. Published at once. */
export async function addReceivedReview(db: DB, input: ReceivedReviewInput) {
  const [p] = await db.select({ id: products.id }).from(products).where(eq(products.id, input.productId)).limit(1);
  if (!p) throw new ReviewError("Pick a product.");
  if (input.receivedAt.getTime() > Date.now() + 864e5) throw new ReviewError("The date received can’t be in the future.");
  const [row] = await db
    .insert(productReviews)
    .values({
      productId: input.productId,
      userId: null,
      name: reviewerName(input.name, "Customer"),
      rating: input.rating,
      title: input.title?.trim() || null,
      body: input.body.trim(),
      images: cleanPhotos(input.images ?? [], isOwnMedia),
      source: input.source,
      verified: false,
      status: "approved",
      receivedAt: input.receivedAt,
    })
    .returning({ id: productReviews.id });
  return row.id;
}

/**
 * Edit a review the admin typed in. Shopper reviews can't be edited by admin (only approved or hidden).
 * A Demo row can never become real feedback (or the other way round): its text was made up for testing,
 * and Demo rows are stored as approved, so switching the source would publish it at once.
 */
export async function editReceivedReview(db: DB, id: number, input: ReceivedReviewInput) {
  const r = await getReview(db, id);
  if (r.source === "shopper") throw new ReviewError("Shopper reviews can’t be changed, only published or hidden.");
  if ((r.source === "demo") !== (input.source === "demo"))
    throw new ReviewError(r.source === "demo" ? "A Demo review can’t be turned into real feedback. Add the real review as a new one." : "Real feedback can’t be turned into a Demo review. Delete it instead.");
  if (input.receivedAt.getTime() > Date.now() + 864e5) throw new ReviewError("The date received can’t be in the future.");
  const images = input.images === undefined ? r.images : cleanPhotos(input.images, (u) => isOwnMedia(u) || r.images.includes(u));
  await db
    .update(productReviews)
    .set({
      productId: input.productId,
      name: reviewerName(input.name, "Customer"),
      rating: input.rating,
      title: input.title?.trim() || null,
      body: input.body.trim(),
      images,
      source: input.source,
      receivedAt: input.receivedAt,
      pinned: input.source === "demo" ? false : r.pinned,
      updatedAt: new Date(),
    })
    .where(eq(productReviews.id, id));
  await dropFiles(db, r.images.filter((u) => !images.includes(u)));
}

/**
 * Takes one photo off any review (abuse, personal details in the picture). The rest of the review stays as it is;
 * the file is deleted when nothing else uses it.
 */
export async function removeReviewPhoto(db: DB, id: number, url: string) {
  const r = await getReview(db, id);
  if (!r.images.includes(url)) throw new ReviewError("That photo isn’t on this review any more.");
  await db
    .update(productReviews)
    .set({ images: r.images.filter((u) => u !== url) })
    .where(eq(productReviews.id, id));
  await dropFiles(db, [url]);
  return { published: r.status === "approved" };
}

/** Only reviews the admin typed in can be deleted. Shopper reviews can only be hidden (with a reason). */
export async function deleteReview(db: DB, id: number) {
  const r = await getReview(db, id);
  if (r.source === "shopper") throw new ReviewError("Shopper reviews can’t be deleted. Hide it with a reason instead.");
  await db.delete(productReviews).where(eq(productReviews.id, id));
  await dropFiles(db, r.images);
}

/** Remove every Demo review (after layout testing). */
export async function deleteDemoReviews(db: DB) {
  const rows = await db.delete(productReviews).where(eq(productReviews.source, "demo")).returning({ id: productReviews.id, images: productReviews.images });
  await dropFiles(db, rows.flatMap((r) => r.images));
  return rows.length;
}
