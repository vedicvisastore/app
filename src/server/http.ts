/**
 * One fetch-style HTTP handler for the whole API:
 *   /api/trpc/*                       tRPC (store + admin)
 *   /api/webhooks/razorpay            Razorpay payment webhooks
 *   /api/webhooks/shipping/:provider  Generic shipping webhooks (Shiprocket etc., future)
 *   /api/upload                       Admin media upload (streams into the bound R2 bucket on Workers; public/uploads in dev)
 *   /api/review-photo?product=<id>    Shopper review photo, both sizes in one multipart request (logged-in buyers of that product; WebP/JPEG only)
 *   /api/cron/alerts                  Hourly Worker cron (keyed with AUTH_SECRET): back-in-stock mails, support-ticket copy, closing unpaid orders, event alert retries, deleting unbooked enquiries after 12 months
 *   /api/webhooks/whatsapp           WhatsApp Cloud status webhook for owner alerts (GET verify token, POST X-Hub-Signature-256); off unless configured
 *   /api/alerts/unsubscribe?t=        One-click unsubscribe from back-in-stock mails (List-Unsubscribe-Post)
 *   /api/health
 * Mounted by Next.js (src/app/api/[...path]/route.ts), Cloudflare Workers, or the standalone Node server.
 */
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { and, eq } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { orderEvents, orders, webhookEvents, type OrderStatus } from "@/db/schema";
import { parseCookies, SESSION_COOKIE, userFromSessionToken } from "./auth";
import { env } from "./env";
import { googleCallback, googleStart } from "./google";
import { transitionOrder } from "./order-transition";
import { expireStaleOrders, markOrderPaid } from "./orders";
import { verifyWebhookSignature } from "./razorpay";
import { appRouter } from "./root";
import { ALLOWED_MEDIA, mediaBucket, mediaKey, putMedia, reviewPhotoKey, smallKey } from "./storage";
import { canReview } from "./reviews";
import { REVIEW_PHOTO_MAX_BYTES } from "@/lib/reviews";
import { createContext } from "./trpc";
import { hit, LIMITS } from "./rate-limit";
import { processStockAlerts, unsubscribeAlert } from "./stock-alerts";
import { sendTicketCopies } from "./support";
import { deleteExpiredEnquiries } from "./events/retention";
import { applyWhatsappStatuses, runDueNotifications, verifyWhatsappSignature, whatsappWebhookConfig } from "./events/notify";

/** Key the Worker cron sends to /api/cron/alerts: derived from AUTH_SECRET, so no extra secret to manage. */
export async function cronKey() {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${env.authSecret()}:cron`));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

export function clientIp(req: Request) {
  return req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
}

export async function handleApi(req: Request, db: DB): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;

  // Coarse per-IP flood guard for the whole API (in memory: costs nothing). Webhooks are exempt.
  if (!path.startsWith("/api/webhooks/") && !(await hit(LIMITS.apiIp, clientIp(req))).ok) {
    return new Response(JSON.stringify({ error: "Too many requests" }), { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "30" } });
  }

  // Key- or token-authorised endpoints that other servers call (mail providers, the cron) skip the origin check.
  const machine = path.startsWith("/api/webhooks/") || path === "/api/cron/alerts" || path === "/api/alerts/unsubscribe";
  if (req.method !== "GET" && req.method !== "HEAD" && !machine) {
    const origin = req.headers.get("origin");
    const sameHost = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (origin) {
      let host = "";
      try { host = new URL(origin).host; } catch {}
      if (host !== sameHost && !env.allowedHosts().has(host)) return json({ error: "Cross-site request blocked" }, 403);
    } else if (req.headers.get("sec-fetch-site") === "cross-site") {
      return json({ error: "Cross-site request blocked" }, 403);
    }
  }

  if (path.startsWith("/api/trpc")) {
    return fetchRequestHandler({
      endpoint: "/api/trpc",
      req,
      router: appRouter,
      createContext: ({ resHeaders }) =>
        createContext(db, req.headers.get("cookie"), (c) => resHeaders.append("Set-Cookie", c), clientIp(req)),
      onError: ({ error, path: p }) => {
        if (error.code === "INTERNAL_SERVER_ERROR") console.error(`tRPC ${p}:`, error);
      },
    });
  }
  if (path === "/api/health") return json({ ok: true });
  if (path === "/api/cron/alerts" && req.method === "POST") {
    if (req.headers.get("x-cron-key") !== (await cronKey())) return json({ error: "Forbidden" }, 403);
    const [alerts, tickets, unpaid, notifications, enquiryRetention] = await Promise.all([
      processStockAlerts(db),
      sendTicketCopies(db).catch((e) => (console.warn("ticket copies", e), { copied: 0 })),
      expireStaleOrders(db).catch((e) => (console.warn("unpaid expiry", e), null)),
      runDueNotifications(db).catch((e) => (console.warn("notification retries", e instanceof Error ? e.message : e), null)),
      deleteExpiredEnquiries(db).catch((e) => (console.warn("enquiry retention", e instanceof Error ? e.message : e), null)),
    ]);
    return json({ ...alerts, ticketCopies: tickets.copied, unpaid, notifications, enquiryRetention });
  }
  if (path === "/api/alerts/unsubscribe" && req.method === "POST") {
    const r = await unsubscribeAlert(db, url.searchParams.get("t") ?? "");
    return json({ ok: !!r });
  }
  if (path === "/api/auth/google") return googleStart(req);
  if (path === "/api/auth/google/callback") return googleCallback(req, db);
  if (path === "/api/webhooks/razorpay" && req.method === "POST") return razorpayWebhook(req, db);
  if (path === "/api/webhooks/whatsapp") return whatsappWebhook(req, db);
  const ship = path.match(/^\/api\/webhooks\/shipping\/([a-z0-9_-]{2,30})$/);
  if (ship && req.method === "POST") return shippingWebhook(req, db, ship[1]);
  if (path === "/api/upload" && req.method === "POST") return localUpload(req, db);
  if (path === "/api/review-photo" && req.method === "POST") return reviewPhotoUpload(req, db);
  return json({ error: "Not found" }, 404);
}

async function razorpayWebhook(req: Request, db: DB) {
  const raw = await req.text();
  if (!verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature") ?? "")) return json({ error: "Bad signature" }, 401);
  const evt = JSON.parse(raw) as {
    event: string;
    payload: { payment?: { entity: { id: string; order_id: string; status: string } }; order?: { entity: { id: string } } };
  };
  const [log] = await db.insert(webhookEvents).values({ provider: "razorpay", eventType: evt.event, payload: evt }).returning();
  try {
    if (evt.event === "payment.captured" || evt.event === "order.paid") {
      const rzpOrderId = evt.payload.payment?.entity.order_id ?? evt.payload.order?.entity.id;
      const [o] = rzpOrderId ? await db.select().from(orders).where(eq(orders.razorpayOrderId, rzpOrderId)).limit(1) : [];
      const paid = (evt.payload.payment?.entity as { amount?: number } | undefined)?.amount;
      if (o && paid !== undefined && paid !== o.total) {
        await db.update(webhookEvents).set({ error: `Amount mismatch: paid ${paid}, order ${o.total}` }).where(eq(webhookEvents.id, log.id));
        return json({ ok: true, flagged: true });
      }
      if (o) {
        const r = await markOrderPaid(db, o.id, evt.payload.payment?.entity.id ?? null, "webhook");
        if (!r.ok) await db.update(webhookEvents).set({ error: `Payment received but ${r.message} Refund it from Razorpay if needed.` }).where(eq(webhookEvents.id, log.id));
      }
    }
    await db.update(webhookEvents).set({ processed: true }).where(eq(webhookEvents.id, log.id));
  } catch (e) {
    await db.update(webhookEvents).set({ error: String(e) }).where(eq(webhookEvents.id, log.id));
    return json({ error: "Processing failed" }, 500);
  }
  return json({ ok: true });
}

/**
 * WhatsApp Cloud API status webhook (owner alerts only). Off (404) unless WHATSAPP_APP_SECRET and
 * WHATSAPP_VERIFY_TOKEN are set. GET = Meta's subscribe check; POST must carry a valid X-Hub-Signature-256 over the
 * raw body. Statuses are applied by wamid (repeats are harmless); always 200 quickly so Meta doesn't retry.
 */
async function whatsappWebhook(req: Request, db: DB) {
  const cfg = whatsappWebhookConfig();
  if (!cfg.appSecret || !cfg.verifyToken) return json({ error: "Not found" }, 404);
  const q = new URL(req.url).searchParams;
  if (req.method === "GET") {
    const ok = q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === cfg.verifyToken;
    return ok ? new Response(q.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } }) : json({ error: "Forbidden" }, 403);
  }
  if (req.method !== "POST") return json({ error: "Not found" }, 404);
  const raw = await req.text();
  if (!verifyWhatsappSignature(raw, req.headers.get("x-hub-signature-256"))) return json({ error: "Bad signature" }, 401);
  try {
    await applyWhatsappStatuses(db, JSON.parse(raw));
  } catch (e) {
    console.warn("whatsapp webhook", e instanceof Error ? e.message : e);
  }
  return json({ ok: true });
}

/**
 * Accepts any JSON. Recognised fields (Shiprocket-style or our own):
 *   order_number | order_id | channel_order_id   → our order number (VV-XXXXXX)
 *   awb | tracking_number                        → tracking number
 *   status | current_status | shipment_status    → mapped to shipped / delivered / cancelled
 *   message | location | scans[]
 * Auth: header "x-webhook-secret" (or ?secret=) must equal SHIPPING_WEBHOOK_SECRET.
 */
async function shippingWebhook(req: Request, db: DB, provider: string) {
  const secret = env.shippingWebhookSecret();
  const given = req.headers.get("x-webhook-secret") ?? req.headers.get("x-api-key") ?? new URL(req.url).searchParams.get("secret");
  if (!secret || given !== secret) return json({ error: "Unauthorized" }, 401);
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const [log] = await db.insert(webhookEvents).values({ provider, eventType: String(body.event ?? body.current_status ?? body.status ?? ""), payload: body }).returning();

  const s = (k: string) => (body[k] == null ? undefined : String(body[k]));
  const number = s("order_number") ?? s("order_id") ?? s("channel_order_id");
  const awb = s("awb") ?? s("tracking_number");
  const rawStatus = (s("status") ?? s("current_status") ?? s("shipment_status") ?? "").toUpperCase();
  const status: OrderStatus | null = /DELIVERED/.test(rawStatus) && !/UNDELIVERED|RTO/.test(rawStatus)
    ? "delivered"
    : /CANCEL/.test(rawStatus)
      ? "cancelled"
      : /SHIPPED|TRANSIT|PICKED|DISPATCH|OUT FOR/.test(rawStatus)
        ? "shipped"
        : null;

  const [o] = number
    ? await db.select().from(orders).where(eq(orders.number, number)).limit(1)
    : awb
      ? await db.select().from(orders).where(eq(orders.trackingNumber, awb)).limit(1)
      : [];
  if (!o) {
    await db.update(webhookEvents).set({ error: "No matching order" }).where(eq(webhookEvents.id, log.id));
    return json({ ok: true, matched: false });
  }
  if (awb && !o.trackingNumber) await db.update(orders).set({ trackingNumber: awb }).where(eq(orders.id, o.id));
  const message = s("message") ?? (rawStatus ? `Courier update: ${rawStatus.toLowerCase()}` : "Courier update");
  // Couriers may only move an order along the shipping part of the lifecycle (paid/packed → shipped → delivered).
  const moved = status
    ? await transitionOrder(db, { orderId: o.id, to: status, actor: "courier", source: `webhook:${provider}`, trackingNumber: awb, message, location: s("location") ?? null })
    : null;
  if (!moved?.ok || !moved.changed) {
    // Not a lifecycle move (or not one a courier may make): keep it as a timeline note.
    await db.insert(orderEvents).values({ orderId: o.id, status: null, message, location: s("location") ?? null, source: `webhook:${provider}` });
    if (moved && !moved.ok) await db.update(webhookEvents).set({ error: moved.message }).where(eq(webhookEvents.id, log.id));
  }
  await db.update(webhookEvents).set({ processed: true }).where(eq(webhookEvents.id, log.id));
  return json({ ok: true, matched: true });
}

/**
 * Admin media upload through our own server: the raw file is the request body (?name=<filename>, Content-Type = file type).
 * On Workers it streams straight into the bound R2 bucket (no S3 keys needed); in local dev it's written to public/uploads.
 */
async function localUpload(req: Request, db: DB) {
  const user = await userFromSessionToken(db, parseCookies(req.headers.get("cookie"))[SESSION_COOKIE]);
  if (user?.role !== "admin") return json({ error: "Admins only" }, 403);
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim();
  const size = Number(req.headers.get("content-length") ?? 0);
  const q = new URL(req.url).searchParams;
  const name = q.get("name") ?? "file";
  const maxMb = ALLOWED_MEDIA[type];
  if (!maxMb) return json({ error: "Upload JPG, PNG, WebP, AVIF, GIF, MP4, WebM or MOV files." }, 400);
  if (!size || size > maxMb * 1024 * 1024) return json({ error: `That file is over ${maxMb} MB.` }, 400);
  if (!req.body) return json({ error: "No file" }, 400);
  // ?responsive=1: the big WebP of a shrunk photo; ?smallOf=<its key>: the 640 px copy stored beside it.
  const smallOf = q.get("smallOf");
  // Admin copies only for admin photo keys (never a shopper review photo under reviews/).
  const key = smallOf ? (smallOf.startsWith("products/") ? smallKey(smallOf) : null) : mediaKey(name, q.get("responsive") === "1" && type === "image/webp");
  if (!key || (smallOf && type !== "image/webp")) return json({ error: "Bad upload" }, 400);
  const bucket = mediaBucket();
  const publicUrl = env.r2().publicUrl;
  if (bucket && publicUrl) {
    await bucket.put(key, req.body, { httpMetadata: { contentType: type, cacheControl: "public, max-age=31536000, immutable" } });
    return json({ url: `${publicUrl}/${key}`, key });
  }
  if (env.isProd) return json({ error: "Media storage isn't set up." }, 500);
  const { mkdir, writeFile } = await import("node:fs/promises");
  const dir = `${process.cwd()}/public/uploads/${key.split("/").slice(0, -1).join("/")}`;
  await mkdir(dir, { recursive: true });
  await writeFile(`${process.cwd()}/public/uploads/${key}`, Buffer.from(await req.arrayBuffer()));
  return json({ url: `/uploads/${key}`, key });
}

/** Reads at most `max` bytes of the body; null when it is bigger (stops reading as soon as it passes the cap). */
async function readCapped(req: Request, max: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

/** Checks the file really is what it says from its first bytes (a renamed SVG/HTML/GIF won't pass). */
function looksLike(bytes: Uint8Array, type: string) {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (type === "image/webp") return bytes.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
  if (type === "image/jpeg") return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return false;
}

/**
 * Shopper review photo, ONE multipart request with both sizes: "big" (WebP ≤1600 px, or JPEG from old Safari) and,
 * for WebP, "small" (its 640 px copy). The browser has already shrunk them (lib/image-compress.ts).
 * Logged-in accounts only, and only for a product they may review (bought it, or already reviewed it). WebP/JPEG only,
 * checked by the files' first bytes, each at most REVIEW_PHOTO_MAX_BYTES, rate limited per account. Both files get a
 * new random name under reviews/<userId>/ and are written together; nothing can ever be written over an existing file
 * (no separate "small copy" step), so a photo the admin checked or removed can't be swapped or brought back.
 */
async function reviewPhotoUpload(req: Request, db: DB) {
  const user = await userFromSessionToken(db, parseCookies(req.headers.get("cookie"))[SESSION_COOKIE]);
  if (!user) return json({ error: "Please log in to add photos." }, 401);
  const productId = Number(new URL(req.url).searchParams.get("product"));
  if (!Number.isInteger(productId) || productId <= 0) return json({ error: "Bad upload" }, 400);
  if (!(await hit(LIMITS.reviewPhotoUser, String(user.id))).ok) return json({ error: "You’ve added a lot of photos just now. Please try again in an hour." }, 429);
  if (!(await canReview(db, user.id, productId))) return json({ error: "Only shoppers who bought this can add photos to a review." }, 403);
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.startsWith("multipart/form-data")) return json({ error: "Bad upload" }, 400);
  // Two files plus multipart overhead; read with a hard cap (also for bodies sent without Content-Length).
  const cap = REVIEW_PHOTO_MAX_BYTES * 2 + 64 * 1024;
  if (Number(req.headers.get("content-length") ?? 0) > cap) return json({ error: "That photo is too large." }, 413);
  const raw = await readCapped(req, cap);
  if (!raw) return json({ error: "That photo is too large." }, 413);
  let form: FormData;
  try {
    form = await new Response(raw.slice().buffer as ArrayBuffer, { headers: { "Content-Type": contentType } }).formData();
  } catch {
    return json({ error: "Bad upload" }, 400);
  }
  const fileOf = async (name: string) => {
    const f = form.get(name);
    if (!f || typeof f === "string") return null;
    return { type: f.type.split(";")[0].trim(), bytes: new Uint8Array(await f.arrayBuffer()) };
  };
  const big = await fileOf("big");
  const small = await fileOf("small");
  if (!big) return json({ error: "Bad upload" }, 400);
  const files = small ? [big, small] : [big];
  if (files.some((f) => f.bytes.byteLength > REVIEW_PHOTO_MAX_BYTES)) return json({ error: "That photo is too large." }, 413);
  if (big.type !== "image/webp" && big.type !== "image/jpeg") return json({ error: "Please add a photo (JPG, PNG or WebP)." }, 415);
  // A WebP needs its 640 px copy (cards use it), also WebP; a JPEG goes up alone.
  if (big.type === "image/webp" ? small?.type !== "image/webp" : !!small) return json({ error: "Bad upload" }, 400);
  if (files.some((f) => !looksLike(f.bytes, f.type))) return json({ error: "Please add a photo (JPG, PNG or WebP)." }, 415);
  const key = reviewPhotoKey(user.id, big.type);
  const smallK = small ? smallKey(key) : null;
  if (small && !smallK) return json({ error: "Bad upload" }, 400);
  try {
    if (small && smallK) await putMedia(smallK, small.bytes, small.type);
    return json({ url: await putMedia(key, big.bytes, big.type), key });
  } catch (e) {
    console.error("review photo upload", e);
    return json({ error: "The photo didn’t upload. Please try again." }, 500);
  }
}
