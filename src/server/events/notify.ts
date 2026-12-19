import "server-only";
/**
 * Private alerts to the OWNER about new event enquiries (customers never get anything from here).
 *
 * Save first, then alert: submitEnquiry stores the enquiry, enqueues one job per configured channel
 * (dedupe key enquiry:<id>:<channel>, so enqueueing twice is a no-op) and tries each once inline with a short
 * time limit. Failures are retried by the hourly cron (runDueNotifications) with backoff; after the last try the job
 * is "failed" and shows on the enquiry page and the dashboard.
 *
 * Channels sit behind one interface: email (Resend, always the full record), Telegram and WhatsApp Cloud (only the
 * reference, event type, date and city: no customer contact details on a phone's chat history). A channel without
 * its secrets is never enqueued and never reported as sent. "delivered" comes only from a provider webhook
 * (WhatsApp status webhook in http.ts); "sent" means the provider accepted it.
 *
 * Secrets are read only here, through server-side accessors, and never logged or returned to any client.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { eventEnquiries, notificationAttempts, notificationJobs, type EventEnquiry, type NotificationChannel, type NotificationJob } from "@/db/schema";
import { AUDIENCE_ADMIN, SETTING_ADMIN, VENUE_ADMIN, YES_NO_ADMIN } from "@/lib/events";
import { formatDate } from "@/lib/utils";
import { eventEnquiryEmailHtml, sendEmailResult } from "../email";
import { env } from "../env";
import { getSettings } from "../settings";

export const ENQUIRY_JOB = "event_enquiry";
const BACKOFF_MIN = [1, 10, 60, 360];
const MAX_ATTEMPTS = BACKOFF_MIN.length + 1;
const WHATSAPP_API = "https://graph.facebook.com/v27.0";

/* ───────────── Secrets (server only) ───────────── */

const secret = {
  telegram: () => ({ token: process.env.TELEGRAM_BOT_TOKEN ?? "", chatId: process.env.TELEGRAM_CHAT_ID ?? process.env.TELEGRAM_ADMIN_CHAT_ID ?? "" }),
  whatsapp: () => ({
    token: process.env.WHATSAPP_TOKEN ?? process.env.WHATSAPP_ACCESS_TOKEN ?? "",
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID ?? "",
    template: process.env.WHATSAPP_TEMPLATE ?? "",
    to: (process.env.ADMIN_EVENT_WHATSAPP_NUMBER ?? "").replace(/\D/g, ""),
  }),
};

/**
 * Owner decision 2026-12-19: owner alerts are EMAIL ONLY for now. Telegram and WhatsApp code stays
 * (tested, behind the same interface) but is switched off here: add a channel to this list to turn
 * it on later; its secrets must also be set. No admin UI exists for them on purpose.
 */
export const ACTIVE_CHANNELS: readonly NotificationChannel[] = ["email"];
const active = (c: NotificationChannel) => ACTIVE_CHANNELS.includes(c);

export const channelConfigured: Record<NotificationChannel, () => boolean> = {
  email: () => active("email") && !!env.resendKey(),
  telegram: () => active("telegram") && !!(secret.telegram().token && secret.telegram().chatId),
  whatsapp: () => {
    if (!active("whatsapp")) return false;
    const w = secret.whatsapp();
    return !!(w.token && w.phoneNumberId && w.template && /^\d{10,15}$/.test(w.to));
  },
};
export const CHANNELS: NotificationChannel[] = [...ACTIVE_CHANNELS];

/* ───────────── Message content ───────────── */

const oneLine = (s: string | null | undefined, max = 60) => (s ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max);

export function enquiryWhen(e: Pick<EventEnquiry, "dateMode" | "eventDate" | "startTime" | "dateFrom" | "dateTo">) {
  if (e.dateMode === "fixed" && e.eventDate) return `${formatDate(`${e.eventDate}T12:00:00+05:30`)}${e.startTime ? `, ${e.startTime}` : ""}`;
  if (e.dateMode === "range" && e.dateFrom) return `Between ${formatDate(`${e.dateFrom}T12:00:00+05:30`)} and ${formatDate(`${e.dateTo ?? e.dateFrom}T12:00:00+05:30`)}`;
  return "Date not decided";
}

function emailFor(e: EventEnquiry) {
  const label = <T extends string>(m: Record<T, string>, v: string | null) => (v ? (m[v as T] ?? v) : null);
  const hours = e.durationMinutes ? `${Math.floor(e.durationMinutes / 60)} h${e.durationMinutes % 60 ? ` ${e.durationMinutes % 60} min` : ""}` : null;
  return eventEnquiryEmailHtml({
    id: e.id,
    ref: e.ref,
    rows: [
      ["Name", e.name],
      ["Mobile", `+91 ${e.phone}`],
      ["WhatsApp", e.whatsapp ? `+91 ${e.whatsapp}` : null],
      ["Email", e.email],
      ["Event", e.eventTypeNames.join(", ")],
      ["When", enquiryWhen(e)],
      ["Length", hours],
      ["Venue", e.venueName],
      ["Address", e.address],
      ["Place", `${e.city}, ${e.state}${e.pincode ? ` ${e.pincode}` : ""}`],
      ["Distance (estimate)", e.distance ? `About ${e.distance.roadKm} km by road from ${e.distance.from}` : null],
      ["Audience", label(AUDIENCE_ADMIN, e.audience)],
      ["Venue type", label(VENUE_ADMIN, e.venueType)],
      ["Indoor / outdoor", label(SETTING_ADMIN, e.setting)],
      ["Days", e.days ? String(e.days) : null],
      ["Sound available", label(YES_NO_ADMIN, e.soundAvailable)],
      ["Stay by client", label(YES_NO_ADMIN, e.accommodationByClient)],
    ],
    message: e.message,
  });
}

/** Minimal alert for chat apps: reference, event type, date and city only. */
function shortParams(e: EventEnquiry) {
  return { ref: e.ref, event_type: oneLine(e.eventTypeNames.join(", ")) || "Event", event_date: oneLine(enquiryWhen(e)), city: oneLine(`${e.city}, ${e.state}`) };
}
const adminUrl = (id: number) => `${process.env.ADMIN_HOST ? `https://${process.env.ADMIN_HOST}` : `${env.siteUrl()}/admin`}/events/${id}`;

/* ───────────── Providers ───────────── */

type SendResult = { ok: boolean; providerId?: string; error?: string; retry: boolean };

async function alertEmailTo(db: DB) {
  const s = await getSettings(db);
  return (s.eventAlertEmail?.trim() || s.ticketCopyEmail?.trim() || s.supportEmail?.trim() || "").toLowerCase();
}

const providers: Record<NotificationChannel, (db: DB, e: EventEnquiry, timeoutMs: number) => Promise<SendResult>> = {
  async email(db, e, timeoutMs) {
    const to = await alertEmailTo(db);
    if (!to) return { ok: false, error: "no_address", retry: false };
    const r = await sendEmailResult(to, `New event enquiry ${e.ref}: ${oneLine(e.eventTypeNames.join(", "), 80)} in ${oneLine(e.city, 40)}`, emailFor(e), timeoutMs);
    return { ok: r.ok, providerId: r.id, error: r.error, retry: r.retry };
  },
  async telegram(_db, e, timeoutMs) {
    const t = secret.telegram();
    const p = shortParams(e);
    const text = `New event enquiry ${p.ref}\nEvent: ${p.event_type}\nWhen: ${p.event_date}\nCity: ${p.city}\n\nOpen the admin to view and reply:\n${adminUrl(e.id)}`;
    try {
      const res = await fetch(`https://api.telegram.org/bot${t.token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: t.chatId, text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: { message_id?: number } };
      if (res.ok && j.ok) return { ok: true, providerId: j.result?.message_id ? `tg:${j.result.message_id}` : undefined, retry: false };
      return { ok: false, error: `telegram_${res.status}`, retry: res.status === 429 || res.status >= 500 };
    } catch (err) {
      return { ok: false, error: err instanceof Error && err.name === "TimeoutError" ? "timeout" : "network", retry: true };
    }
  },
  async whatsapp(_db, e, timeoutMs) {
    const w = secret.whatsapp();
    const p = shortParams(e);
    try {
      const res = await fetch(`${WHATSAPP_API}/${encodeURIComponent(w.phoneNumberId)}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${w.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: w.to,
          type: "template",
          template: {
            name: w.template,
            language: { code: "en" },
            components: [{ type: "body", parameters: Object.entries(p).map(([parameter_name, text]) => ({ type: "text", parameter_name, text })) }],
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const j = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[]; error?: { code?: number } };
      const id = j.messages?.[0]?.id;
      if (res.ok && id) return { ok: true, providerId: id, retry: false };
      // 4xx (bad template, number not allowed) won't fix itself: no retry. Only the error code is kept.
      return { ok: false, error: `whatsapp_${res.status}${j.error?.code ? `_${j.error.code}` : ""}`, retry: res.status === 429 || res.status >= 500 };
    } catch (err) {
      return { ok: false, error: err instanceof Error && err.name === "TimeoutError" ? "timeout" : "network", retry: true };
    }
  },
};

/* ───────────── Jobs ───────────── */

/** One job per configured channel for this enquiry. Idempotent. Returns the jobs that exist for it now. */
export async function enqueueEnquiryAlerts(db: DB, enquiryId: number, channels = CHANNELS) {
  const use = channels.filter((c) => channelConfigured[c]());
  if (use.length)
    await db
      .insert(notificationJobs)
      .values(use.map((channel) => ({ channel, kind: ENQUIRY_JOB, subjectId: enquiryId, dedupeKey: `enquiry:${enquiryId}:${channel}` })))
      .onConflictDoNothing({ target: notificationJobs.dedupeKey });
  return db.select().from(notificationJobs).where(and(eq(notificationJobs.kind, ENQUIRY_JOB), eq(notificationJobs.subjectId, enquiryId)));
}

/** Claims a job (compare-and-set on status + attempts) so the cron and an inline try never send it twice at once. */
async function claim(db: DB, job: NotificationJob) {
  const [row] = await db
    .update(notificationJobs)
    .set({ attempts: job.attempts + 1, updatedAt: new Date() })
    .where(and(eq(notificationJobs.id, job.id), eq(notificationJobs.attempts, job.attempts), inArray(notificationJobs.status, ["pending", "retry_scheduled"])))
    .returning();
  return row ?? null;
}

export async function sendJob(db: DB, job: NotificationJob, timeoutMs = 5000) {
  const claimed = await claim(db, job);
  if (!claimed) return null;
  const [e] = await db.select().from(eventEnquiries).where(eq(eventEnquiries.id, job.subjectId)).limit(1);
  let r: SendResult;
  if (!e) r = { ok: false, error: "enquiry_missing", retry: false };
  else if (!channelConfigured[job.channel]()) r = { ok: false, error: "not_configured", retry: false };
  else r = await providers[job.channel](db, e, timeoutMs).catch(() => ({ ok: false, error: "provider_error", retry: true }));
  await db.insert(notificationAttempts).values({ jobId: job.id, ok: r.ok, error: r.error ?? null, providerId: r.providerId ?? null });
  const attempts = claimed.attempts;
  const retry = !r.ok && r.retry && attempts < MAX_ATTEMPTS;
  const status = r.ok ? "sent" : retry ? "retry_scheduled" : "failed";
  const [updated] = await db
    .update(notificationJobs)
    .set({
      status,
      lastError: r.ok ? null : (r.error ?? "error"),
      providerId: r.providerId ?? claimed.providerId,
      sentAt: r.ok ? new Date() : claimed.sentAt,
      nextAt: retry ? new Date(Date.now() + BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)] * 60_000) : claimed.nextAt,
      updatedAt: new Date(),
    })
    .where(eq(notificationJobs.id, job.id))
    .returning();
  console.log(`notify: ${job.channel} ${status} job=${job.id}${r.error ? ` error=${r.error}` : ""}`);
  if (e) await refreshEnquiryNotificationStatus(db, e.id);
  return updated;
}

/** none = no channel set up, pending, sent (all sent / delivered), partial (some failed), failed (all failed). */
export async function refreshEnquiryNotificationStatus(db: DB, enquiryId: number) {
  const jobs = await db.select({ status: notificationJobs.status }).from(notificationJobs).where(and(eq(notificationJobs.kind, ENQUIRY_JOB), eq(notificationJobs.subjectId, enquiryId)));
  const done = (s: string) => s === "sent" || s === "delivered";
  const summary = !jobs.length
    ? "none"
    : jobs.every((j) => done(j.status))
      ? "sent"
      : jobs.every((j) => j.status === "failed")
        ? "failed"
        : jobs.some((j) => j.status === "failed") && jobs.some((j) => done(j.status))
          ? "partial"
          : "pending";
  await db.update(eventEnquiries).set({ notificationStatus: summary }).where(eq(eventEnquiries.id, enquiryId));
  return summary;
}

/** Hourly cron: due jobs, oldest first, a few at a time. */
export async function runDueNotifications(db: DB, limit = 20) {
  const due = await db
    .select()
    .from(notificationJobs)
    .where(and(inArray(notificationJobs.status, ["pending", "retry_scheduled"]), lte(notificationJobs.nextAt, sql`now()`)))
    .orderBy(asc(notificationJobs.nextAt))
    .limit(limit);
  let sent = 0, failed = 0;
  for (const j of due) {
    const r = await sendJob(db, j, 8000);
    if (r?.status === "sent") sent++;
    else if (r?.status === "failed") failed++;
  }
  return { due: due.length, sent, failed };
}

/** Admin "Resend": a fresh try for one channel (the job is reset to pending, keeping its attempt log). */
export async function resendEnquiryAlert(db: DB, enquiryId: number, channel: NotificationChannel) {
  if (!channelConfigured[channel]()) return { ok: false as const, message: "That channel isn’t set up." };
  await enqueueEnquiryAlerts(db, enquiryId, [channel]);
  const [job] = await db
    .update(notificationJobs)
    .set({ status: "pending", attempts: 0, nextAt: new Date(), lastError: null, deliveredAt: null, updatedAt: new Date() })
    .where(eq(notificationJobs.dedupeKey, `enquiry:${enquiryId}:${channel}`))
    .returning();
  const r = job ? await sendJob(db, job) : null;
  return { ok: r?.status === "sent", message: r?.status === "sent" ? "Sent." : `Not sent (${r?.lastError ?? "error"}). It will be tried again.` };
}

/* ───────────── WhatsApp status webhook ───────────── */

export function whatsappWebhookConfig() {
  if (!active("whatsapp")) return { appSecret: "", verifyToken: "" };
  return { appSecret: process.env.WHATSAPP_APP_SECRET ?? "", verifyToken: process.env.WHATSAPP_VERIFY_TOKEN ?? "" };
}

/** X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(raw body, app secret), compared in constant time. */
export function verifyWhatsappSignature(raw: string, header: string | null) {
  const { appSecret } = whatsappWebhookConfig();
  if (!appSecret || !header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", appSecret).update(raw).digest("hex"));
  const given = Buffer.from(header.slice(7));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Applies delivered / read / failed statuses to our jobs by wamid. Unknown ids are ignored (idempotent). */
export async function applyWhatsappStatuses(db: DB, body: unknown) {
  type Status = { id?: string; status?: string; errors?: { code?: number }[] };
  const entries = (body as { entry?: { changes?: { value?: { statuses?: Status[] } }[] }[] })?.entry ?? [];
  const statuses = entries.flatMap((en) => (en.changes ?? []).flatMap((c) => c.value?.statuses ?? []));
  let applied = 0;
  for (const s of statuses) {
    if (!s.id || !s.status) continue;
    const [job] = await db.select().from(notificationJobs).where(and(eq(notificationJobs.channel, "whatsapp"), eq(notificationJobs.providerId, s.id))).limit(1);
    if (!job) continue;
    if (s.status === "delivered" || s.status === "read") {
      if (job.status !== "delivered") await db.update(notificationJobs).set({ status: "delivered", deliveredAt: new Date(), updatedAt: new Date() }).where(eq(notificationJobs.id, job.id));
    } else if (s.status === "failed") {
      await db.update(notificationJobs).set({ status: "failed", lastError: `whatsapp_failed${s.errors?.[0]?.code ? `_${s.errors[0].code}` : ""}`, updatedAt: new Date() }).where(eq(notificationJobs.id, job.id));
    } else continue;
    applied++;
    await refreshEnquiryNotificationStatus(db, job.subjectId);
  }
  return applied;
}

/** For the admin: which channels are set up (never the secrets themselves). */
export function channelStatus() {
  return CHANNELS.map((c) => ({ channel: c, configured: channelConfigured[c]() }));
}
