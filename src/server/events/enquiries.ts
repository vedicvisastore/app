import "server-only";
/**
 * Event enquiries: the public submit (save first, then alert the owner) and the admin inbox.
 * Status changes go ONLY through setEnquiryStatus (compare-and-set + a history row), like transitionOrder for orders.
 */
import { createHash, randomInt } from "node:crypto";
import { and, asc, count, desc, eq, ilike, inArray, isNull, lte, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { enquiryNotes, enquiryStatusHistory, eventEnquiries, eventTypes, notificationAttempts, notificationJobs, users, type EnquiryStatus } from "@/db/schema";
import { canMoveEnquiry, ENQUIRY_CLOSED, ENQUIRY_WAITING, type EnquiryData } from "@/lib/events";
import { logAudit } from "./audit";
import { estimateDistance } from "./distance";
import { ENQUIRY_JOB, enqueueEnquiryAlerts, refreshEnquiryNotificationStatus, sendJob } from "./notify";
import { currentRules } from "./rules";

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const newEnquiryRef = () => "VE-" + Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

export async function enquiryByKey(db: DB, key: string) {
  const [r] = await db.select({ id: eventEnquiries.id, ref: eventEnquiries.ref }).from(eventEnquiries).where(eq(eventEnquiries.idempotencyKey, key)).limit(1);
  return r ?? null;
}

/** Visible event types for the store, in order. */
export async function visibleEventTypes(db: DB) {
  return db.select({ id: eventTypes.id, slug: eventTypes.slug, name: eventTypes.name, description: eventTypes.description }).from(eventTypes).where(eq(eventTypes.visible, true)).orderBy(asc(eventTypes.sortOrder), asc(eventTypes.id));
}

/**
 * Saves the enquiry (once per idempotency key) and then tries the owner alerts inline with a short time limit.
 * A failed alert never fails the enquiry: the cron retries it.
 */
export async function submitEnquiry(db: DB, input: EnquiryData, userId: number | null) {
  const existing = await enquiryByKey(db, input.idempotencyKey);
  if (existing) return { ref: existing.ref, duplicate: true };

  const types = await db.select({ id: eventTypes.id, name: eventTypes.name }).from(eventTypes).where(and(inArray(eventTypes.id, input.eventTypeIds), eq(eventTypes.visible, true)));
  if (!types.length) throw new Error("NO_TYPES");
  const ordered = input.eventTypeIds.map((id) => types.find((t) => t.id === id)).filter((t) => !!t);

  const { origin, roadFactor } = await currentRules(db).catch(() => ({ origin: undefined, roadFactor: undefined }));
  const distance = await estimateDistance(db, { pincode: input.pincode, city: input.city, state: input.state }, origin, roadFactor).catch(() => null);

  const fixed = input.dateMode === "fixed";
  const range = input.dateMode === "range";
  const values = {
    idempotencyKey: input.idempotencyKey,
    userId,
    name: input.name,
    phone: input.phone,
    whatsapp: input.whatsapp && input.whatsapp !== input.phone ? input.whatsapp : null,
    email: input.email?.toLowerCase() ?? null,
    eventTypeIds: ordered.map((t) => t.id),
    eventTypeNames: ordered.map((t) => t.name),
    dateMode: input.dateMode,
    eventDate: fixed ? input.eventDate! : null,
    startTime: fixed ? input.startTime! : null,
    durationMinutes: fixed ? input.durationMinutes! : null,
    dateFrom: range ? input.dateFrom! : null,
    dateTo: range ? input.dateTo! : null,
    venueName: input.venueName ?? null,
    address: input.address ?? null,
    city: input.city,
    state: input.state,
    pincode: input.pincode ?? null,
    audience: input.audience ?? null,
    venueType: input.venueType ?? null,
    setting: input.setting ?? null,
    days: input.days ?? null,
    soundAvailable: input.soundAvailable ?? null,
    accommodationByClient: input.accommodationByClient ?? null,
    message: input.message ?? null,
    consentAt: new Date(),
    distance,
  };

  let row: { id: number; ref: string } | undefined;
  for (let i = 0; i < 5 && !row; i++) {
    const inserted = await db
      .insert(eventEnquiries)
      .values({ ...values, ref: newEnquiryRef() })
      .onConflictDoNothing()
      .returning({ id: eventEnquiries.id, ref: eventEnquiries.ref });
    row = inserted[0];
    if (!row) {
      // Either the same key arrived twice at once (return that one) or the random ref clashed (try another).
      const [same] = await db.select({ id: eventEnquiries.id, ref: eventEnquiries.ref }).from(eventEnquiries).where(eq(eventEnquiries.idempotencyKey, input.idempotencyKey)).limit(1);
      if (same) return { ref: same.ref, duplicate: true };
    }
  }
  if (!row) throw new Error("Could not save the enquiry");
  await db.insert(enquiryStatusHistory).values({ enquiryId: row.id, fromStatus: null, toStatus: "new", note: "Enquiry received on the website" });

  // Alerts: after the save, never blocking the customer's answer for long, never failing it.
  try {
    const jobs = await enqueueEnquiryAlerts(db, row.id);
    if (!jobs.length) await refreshEnquiryNotificationStatus(db, row.id);
    await Promise.all(jobs.map((j) => sendJob(db, j, 4000).catch(() => null)));
  } catch (e) {
    console.warn("enquiry alerts", row.ref, e instanceof Error ? e.message : e);
  }
  return { ref: row.ref, duplicate: false };
}

/* ───────────────────────────── Admin ───────────────────────────── */

export type EnquiryFilter = {
  view?: "open" | "waiting" | "closed" | "all";
  status?: EnquiryStatus;
  typeId?: number;
  /** yyyy-mm-dd: event date (or range start) on/after, on/before. */
  from?: string;
  to?: string;
  city?: string;
  state?: string;
  q?: string;
  followUp?: "due";
};

export function enquiryWhere(f: EnquiryFilter): SQL | undefined {
  const w: SQL[] = [];
  if (f.status) w.push(eq(eventEnquiries.status, f.status));
  else if (f.view === "open") w.push(notInArray(eventEnquiries.status, ENQUIRY_CLOSED));
  else if (f.view === "waiting") w.push(inArray(eventEnquiries.status, ENQUIRY_WAITING));
  else if (f.view === "closed") w.push(inArray(eventEnquiries.status, ENQUIRY_CLOSED));
  if (f.typeId) w.push(sql`${eventEnquiries.eventTypeIds} @> ${JSON.stringify([f.typeId])}::jsonb`);
  const eventDay = sql`coalesce(${eventEnquiries.eventDate}, ${eventEnquiries.dateFrom})`;
  if (f.from) w.push(sql`${eventDay} >= ${f.from}`);
  if (f.to) w.push(sql`${eventDay} <= ${f.to}`);
  if (f.city) w.push(ilike(eventEnquiries.city, `%${f.city}%`));
  if (f.state) w.push(eq(eventEnquiries.state, f.state));
  if (f.followUp === "due") w.push(lte(eventEnquiries.followUpAt, sql`now()`));
  if (f.q) {
    const q = `%${f.q.replace(/[%_]/g, "")}%`;
    const digits = f.q.replace(/\D/g, "");
    w.push(or(ilike(eventEnquiries.ref, q), ilike(eventEnquiries.name, q), ilike(eventEnquiries.email, q), ilike(eventEnquiries.city, q), ...(digits.length >= 4 ? [ilike(eventEnquiries.phone, `%${digits.slice(-10)}%`)] : []))!);
  }
  return w.length ? and(...w) : undefined;
}

export async function listEnquiries(db: DB, f: EnquiryFilter, page = 1, pageSize = 50) {
  const where = enquiryWhere(f);
  const [rows, [{ n }], byStatus] = await Promise.all([
    db
      .select({
        id: eventEnquiries.id,
        ref: eventEnquiries.ref,
        status: eventEnquiries.status,
        name: eventEnquiries.name,
        eventTypeNames: eventEnquiries.eventTypeNames,
        dateMode: eventEnquiries.dateMode,
        eventDate: eventEnquiries.eventDate,
        startTime: eventEnquiries.startTime,
        dateFrom: eventEnquiries.dateFrom,
        dateTo: eventEnquiries.dateTo,
        city: eventEnquiries.city,
        state: eventEnquiries.state,
        roadKm: sql<number | null>`(${eventEnquiries.distance}->>'roadKm')::int`,
        notificationStatus: eventEnquiries.notificationStatus,
        followUpAt: eventEnquiries.followUpAt,
        seenAt: eventEnquiries.seenAt,
        createdAt: eventEnquiries.createdAt,
      })
      .from(eventEnquiries)
      .where(where)
      .orderBy(desc(eventEnquiries.createdAt), desc(eventEnquiries.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(eventEnquiries).where(where),
    db.select({ status: eventEnquiries.status, n: count() }).from(eventEnquiries).groupBy(eventEnquiries.status),
  ]);
  return { rows, count: n, counts: Object.fromEntries(byStatus.map((r) => [r.status, r.n])) as Partial<Record<EnquiryStatus, number>> };
}

/** Sidebar / dashboard: enquiries nobody has opened yet, and the ones waiting for first contact. */
export async function enquiryCounts(db: DB) {
  const [r] = await db
    .select({
      unseen: sql<number>`count(*) filter (where ${eventEnquiries.seenAt} is null and ${eventEnquiries.status} not in ('cancelled','not_proceeding','completed'))`.mapWith(Number),
      waiting: sql<number>`count(*) filter (where ${eventEnquiries.status} in ('new','contact_pending'))`.mapWith(Number),
      followUps: sql<number>`count(*) filter (where ${eventEnquiries.followUpAt} <= now() and ${eventEnquiries.status} not in ('cancelled','not_proceeding','completed'))`.mapWith(Number),
    })
    .from(eventEnquiries);
  const [f] = await db.select({ n: count() }).from(notificationJobs).where(and(eq(notificationJobs.kind, ENQUIRY_JOB), eq(notificationJobs.status, "failed")));
  return { unseen: r?.unseen ?? 0, waiting: r?.waiting ?? 0, followUps: r?.followUps ?? 0, failedAlerts: f?.n ?? 0 };
}

/** Full enquiry for the admin page. Opening it is logged (who viewed which enquiry, when). */
export async function enquiryDetail(db: DB, id: number, viewerId: number) {
  const [e] = await db.select().from(eventEnquiries).where(eq(eventEnquiries.id, id)).limit(1);
  if (!e) return null;
  if (!e.seenAt) await db.update(eventEnquiries).set({ seenAt: new Date() }).where(and(eq(eventEnquiries.id, id), isNull(eventEnquiries.seenAt)));
  await logAudit(db, viewerId, "view", "event_enquiry", id);
  const by = { name: users.name, email: users.email };
  const [history, notes, jobs, attempts] = await Promise.all([
    db.select({ id: enquiryStatusHistory.id, from: enquiryStatusHistory.fromStatus, to: enquiryStatusHistory.toStatus, note: enquiryStatusHistory.note, at: enquiryStatusHistory.createdAt, ...by }).from(enquiryStatusHistory).leftJoin(users, eq(users.id, enquiryStatusHistory.byUserId)).where(eq(enquiryStatusHistory.enquiryId, id)).orderBy(desc(enquiryStatusHistory.createdAt), desc(enquiryStatusHistory.id)),
    db.select({ id: enquiryNotes.id, kind: enquiryNotes.kind, body: enquiryNotes.body, followUpAt: enquiryNotes.followUpAt, at: enquiryNotes.createdAt, ...by }).from(enquiryNotes).leftJoin(users, eq(users.id, enquiryNotes.byUserId)).where(eq(enquiryNotes.enquiryId, id)).orderBy(desc(enquiryNotes.createdAt), desc(enquiryNotes.id)),
    db.select().from(notificationJobs).where(and(eq(notificationJobs.kind, ENQUIRY_JOB), eq(notificationJobs.subjectId, id))).orderBy(asc(notificationJobs.channel)),
    db
      .select({ jobId: notificationAttempts.jobId, ok: notificationAttempts.ok, error: notificationAttempts.error, at: notificationAttempts.createdAt })
      .from(notificationAttempts)
      .innerJoin(notificationJobs, eq(notificationJobs.id, notificationAttempts.jobId))
      .where(and(eq(notificationJobs.kind, ENQUIRY_JOB), eq(notificationJobs.subjectId, id)))
      .orderBy(desc(notificationAttempts.createdAt))
      .limit(50),
  ]);
  return { enquiry: { ...e, seenAt: e.seenAt ?? new Date() }, history, notes, jobs: jobs.map((j) => ({ id: j.id, channel: j.channel, status: j.status, attempts: j.attempts, lastError: j.lastError, sentAt: j.sentAt, deliveredAt: j.deliveredAt, nextAt: j.nextAt })), attempts };
}

export type StatusResult = { ok: true } | { ok: false; message: string };

/** The only place an enquiry's status changes. Compare-and-set on the current status, plus a history row. */
export async function setEnquiryStatus(db: DB, args: { id: number; from: EnquiryStatus; to: EnquiryStatus; note?: string; byUserId: number | null; viaQuote?: boolean }): Promise<StatusResult> {
  if (!canMoveEnquiry(args.from, args.to)) return { ok: false, message: "That status change isn’t allowed from here." };
  if ((args.to === "quote_approved" || args.to === "quote_shared") && !args.viaQuote) return { ok: false, message: "Approve or share a saved quote to move to this status." };
  const [row] = await db
    .update(eventEnquiries)
    .set({ status: args.to, updatedAt: new Date() })
    .where(and(eq(eventEnquiries.id, args.id), eq(eventEnquiries.status, args.from)))
    .returning({ id: eventEnquiries.id });
  if (!row) return { ok: false, message: "Someone changed this enquiry just now. Reload and try again." };
  await db.insert(enquiryStatusHistory).values({ enquiryId: args.id, fromStatus: args.from, toStatus: args.to, note: args.note?.trim() || null, byUserId: args.byUserId });
  return { ok: true };
}

/** Adds a note or call log. False when the enquiry doesn't exist. */
export async function addEnquiryNote(db: DB, args: { id: number; kind: "note" | "call"; body: string; followUpAt: Date | null; byUserId: number }) {
  const [e] = await db.select({ id: eventEnquiries.id }).from(eventEnquiries).where(eq(eventEnquiries.id, args.id)).limit(1);
  if (!e) return false;
  await db.insert(enquiryNotes).values({ enquiryId: args.id, kind: args.kind, body: args.body, followUpAt: args.followUpAt, byUserId: args.byUserId });
  // The latest note decides the follow-up date (a note without one clears it only when asked: see setFollowUp).
  if (args.followUpAt) await db.update(eventEnquiries).set({ followUpAt: args.followUpAt, updatedAt: new Date() }).where(eq(eventEnquiries.id, args.id));
  return true;
}

/** Sets or clears the follow-up date. False when the enquiry doesn't exist. */
export async function setFollowUp(db: DB, id: number, at: Date | null) {
  const r = await db.update(eventEnquiries).set({ followUpAt: at, updatedAt: new Date() }).where(eq(eventEnquiries.id, id)).returning({ id: eventEnquiries.id });
  return r.length > 0;
}

/** CSV of the filtered list (admin export). Logged. Cells are quoted; formulas are neutralised for spreadsheets. */
export async function enquiriesCsv(db: DB, f: EnquiryFilter, viewerId: number) {
  const rows = await db.select().from(eventEnquiries).where(enquiryWhere(f)).orderBy(desc(eventEnquiries.createdAt)).limit(5000);
  await logAudit(db, viewerId, "export_csv", "event_enquiry", null, { rows: rows.length });
  const cell = (v: unknown) => {
    let s = v == null ? "" : v instanceof Date ? v.toISOString() : Array.isArray(v) ? v.join("; ") : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const cols: [string, (e: (typeof rows)[number]) => unknown][] = [
    ["Reference", (e) => e.ref],
    ["Received", (e) => e.createdAt],
    ["Status", (e) => e.status],
    ["Name", (e) => e.name],
    ["Mobile", (e) => e.phone],
    ["WhatsApp", (e) => e.whatsapp],
    ["Email", (e) => e.email],
    ["Event types", (e) => e.eventTypeNames],
    ["Date mode", (e) => e.dateMode],
    ["Event date", (e) => e.eventDate],
    ["Start time", (e) => e.startTime],
    ["Duration (min)", (e) => e.durationMinutes],
    ["From", (e) => e.dateFrom],
    ["To", (e) => e.dateTo],
    ["Venue", (e) => e.venueName],
    ["Address", (e) => e.address],
    ["City", (e) => e.city],
    ["State", (e) => e.state],
    ["Pincode", (e) => e.pincode],
    ["Road km (estimate)", (e) => e.distance?.roadKm],
    ["Audience", (e) => e.audience],
    ["Venue type", (e) => e.venueType],
    ["Indoor/outdoor", (e) => e.setting],
    ["Days", (e) => e.days],
    ["Sound available", (e) => e.soundAvailable],
    ["Stay by client", (e) => e.accommodationByClient],
    ["Follow up", (e) => e.followUpAt],
    ["About the event", (e) => e.message],
  ];
  return [cols.map(([h]) => cell(h)).join(","), ...rows.map((e) => cols.map(([, get]) => cell(get(e))).join(","))].join("\r\n");
}

/** Recalculate the distance estimate (after the base or road factor changes). */
export async function refreshDistance(db: DB, id: number) {
  const [e] = await db.select({ pincode: eventEnquiries.pincode, city: eventEnquiries.city, state: eventEnquiries.state }).from(eventEnquiries).where(eq(eventEnquiries.id, id)).limit(1);
  if (!e) return null;
  const { origin, roadFactor } = await currentRules(db);
  const distance = await estimateDistance(db, e, origin, roadFactor);
  await db.update(eventEnquiries).set({ distance }).where(eq(eventEnquiries.id, id));
  return distance;
}

/** Short, non-reversible id for rate limits (we never store raw IPs or use phones as cache keys in plain text). */
export const hashId = (s: string) => createHash("sha256").update(`vv-enq:${s}`).digest("hex").slice(0, 24);

