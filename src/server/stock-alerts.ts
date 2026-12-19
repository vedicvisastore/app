/**
 * Back-in-stock alerts. A shopper taps "Notify Me" on a sold-out product (account email, or the email a guest types).
 * When it can be bought again we email them that day, then remind them after 3 and 7 days unless they have bought
 * it, unsubscribed, or it sold out again (then the alert waits for the next restock). Logged-in shoppers who allowed
 * notifications also get a browser push with the first email.
 *
 * processStockAlerts() is safe to run any time: hourly from the Worker cron (/api/cron/alerts) and right after an
 * admin changes stock. Each run sends at most BATCH mails; the rest go out on the next run.
 */
import { and, eq, gt, inArray, lte, or, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { orderItems, orders, products, pushSubscriptions, stockAlerts, type StockAlert } from "@/db/schema";
import { inr } from "@/lib/utils";
import { availability, effectivePrice, isUpcoming, liveDiscounts, promotionsOn } from "./catalog";
import { alertEmail } from "./email";
import { env } from "./env";
import { ringPush } from "./web-push";

const DAY = 86400_000;
/** Gap before the next mail, by mails already sent: the back-in-stock mail, then +3 days, then +4 (day 7). */
const NEXT_GAP = [0, 3 * DAY, 4 * DAY];
export const ALERT_MAILS = 3;
const BATCH = 60;
const MAX_WAITING_PER_EMAIL = 30;

const newToken = () => {
  const b = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export async function subscribeAlert(db: DB, productId: number, email: string, userId: number | null) {
  const e = email.trim().toLowerCase();
  const [p] = await db.select({ id: products.id, visibility: products.visibility, kind: products.kind, boxOnly: products.boxOnly }).from(products).where(eq(products.id, productId)).limit(1);
  if (!p || p.visibility !== "public" || (p.kind === "single" && p.boxOnly)) return { ok: false as const, message: "This item can't be followed." };
  const [{ n }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(stockAlerts).where(and(eq(stockAlerts.email, e), eq(stockAlerts.status, "waiting")));
  if (n >= MAX_WAITING_PER_EMAIL) return { ok: false as const, message: "You're already waiting for a lot of items." };
  await db
    .insert(stockAlerts)
    .values({ productId, email: e, userId, token: newToken() })
    .onConflictDoUpdate({
      target: [stockAlerts.productId, stockAlerts.email],
      set: { status: "waiting", sentCount: 0, nextSendAt: null, userId: sql`coalesce(${userId}, ${stockAlerts.userId})` },
    });
  return { ok: true as const, email: e };
}

/** Is this email (or account) waiting for this product? */
export async function alertStatus(db: DB, productId: number, email: string) {
  const [a] = await db.select({ status: stockAlerts.status }).from(stockAlerts).where(and(eq(stockAlerts.productId, productId), eq(stockAlerts.email, email.toLowerCase()))).limit(1);
  return a?.status === "waiting" || a?.status === "notified";
}

export async function unsubscribeAlert(db: DB, token: string) {
  const [a] = await db
    .update(stockAlerts)
    .set({ status: "unsubscribed", nextSendAt: null })
    .where(eq(stockAlerts.token, token))
    .returning({ productId: stockAlerts.productId });
  if (!a) return null;
  const [p] = await db.select({ name: products.name }).from(products).where(eq(products.id, a.productId)).limit(1);
  return { name: p?.name ?? "this item" };
}

/** Did this email buy this product (paid order) since the alert was made? */
async function boughtSince(db: DB, a: StockAlert) {
  const [r] = await db
    .select({ id: orders.id })
    .from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .where(and(eq(orders.email, a.email), eq(orderItems.productId, a.productId), gt(orders.createdAt, a.createdAt), inArray(orders.status, ["paid", "packed", "shipped", "delivered"])))
    .limit(1);
  return !!r;
}

export async function processStockAlerts(db: DB, now = new Date()) {
  const due = await db
    .select()
    .from(stockAlerts)
    .where(or(eq(stockAlerts.status, "waiting"), and(eq(stockAlerts.status, "notified"), lte(stockAlerts.nextSendAt, now))))
    .limit(500);
  if (!due.length) return { sent: 0, pushed: 0 };

  const ids = [...new Set(due.map((a) => a.productId))];
  const rows = await db.select().from(products).where(inArray(products.id, ids));
  const byId = new Map(rows.map((p) => [p.id, p]));
  const avail = await availability(db, rows);
  const sales = (await liveDiscounts(db)).filter((d) => d.kind === "sale");
  const promos = await promotionsOn(db);
  const buyable = (id: number) => {
    const p = byId.get(id);
    return !!p && p.visibility === "public" && !isUpcoming(p) && !(p.kind === "single" && p.boxOnly) && avail.get(id) !== 0;
  };

  let sent = 0;
  let pushed = 0;
  for (const a of due) {
    const p = byId.get(a.productId);
    if (!p) continue;
    if (!buyable(a.productId)) {
      // Sold out (or hidden) again before they bought: wait for the next restock and start the mails over.
      if (a.status === "notified") await db.update(stockAlerts).set({ status: "waiting", sentCount: 0, nextSendAt: null }).where(eq(stockAlerts.id, a.id));
      continue;
    }
    if (sent >= BATCH) break;
    if (a.sentCount > 0 && (await boughtSince(db, a))) {
      await db.update(stockAlerts).set({ status: "done", nextSendAt: null }).where(eq(stockAlerts.id, a.id));
      continue;
    }
    const n = a.sentCount + 1;
    const ep = effectivePrice(p, sales, promos);
    const ok = await alertEmail(a.email, {
      n,
      name: p.name,
      price: inr(ep.price),
      mrp: ep.mrp && ep.mrp > ep.price ? inr(ep.mrp) : null,
      image: p.images.find((i) => !/\.(mp4|webm|mov)$/i.test(i)) ?? null,
      url: `${env.siteUrl()}/p/${p.slug}`,
      unsubscribe: `${env.siteUrl()}/alerts/unsubscribe?t=${a.token}`,
      unsubscribePost: `${env.siteUrl()}/api/alerts/unsubscribe?t=${a.token}`,
    });
    if (!ok) continue; // try again next run
    sent++;
    await db
      .update(stockAlerts)
      .set(n >= ALERT_MAILS ? { status: "done", sentCount: n, lastSentAt: now, nextSendAt: null } : { status: "notified", sentCount: n, lastSentAt: now, nextSendAt: new Date(now.getTime() + NEXT_GAP[n]) })
      .where(eq(stockAlerts.id, a.id));
    if (n === 1 && a.userId) {
      const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, a.userId));
      for (const s of subs) {
        const r = await ringPush(s.endpoint);
        if (r === "sent") pushed++;
        if (r === "gone") await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
      }
    }
  }
  return { sent, pushed };
}

/** What the service worker shows after a push: the newest back-in-stock item for this account (last 3 days). */
export async function latestNotice(db: DB, userId: number) {
  const [r] = await db
    .select({ name: products.name, slug: products.slug, images: products.images })
    .from(stockAlerts)
    .innerJoin(products, eq(products.id, stockAlerts.productId))
    .where(and(eq(stockAlerts.userId, userId), eq(stockAlerts.sentCount, 1), gt(stockAlerts.lastSentAt, new Date(Date.now() - 3 * DAY))))
    .orderBy(sql`${stockAlerts.lastSentAt} desc`)
    .limit(1);
  return r ? { name: r.name, url: `/p/${r.slug}`, image: r.images[0] ?? null } : null;
}

export async function savePushSubscription(db: DB, userId: number, endpoint: string) {
  await db.insert(pushSubscriptions).values({ userId, endpoint }).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId } });
}

