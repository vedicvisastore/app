import "server-only";
/**
 * Retention (owner decision 2026-12-19, see project-docs/SECURITY_AND_PRIVACY.md): an enquiry that never became a
 * booking is deleted 12 months after its last activity. A booking (status confirmed or completed now, or ever in its
 * history) is kept. Runs from the hourly cron in small batches; each deletion is written to audit_logs with ids and
 * short words only (never a name, phone or email). Notes, status history, quotes and quote items go with the
 * enquiry (FK cascade); its alert jobs (no FK) are deleted here, their attempts cascade.
 */
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { eventEnquiries, notificationJobs, type EnquiryStatus } from "@/db/schema";
import { logAudit } from "./audit";
import { ENQUIRY_JOB } from "./notify";

export const RETENTION_MONTHS = 12;
export const RETENTION_BATCH = 25;
/** Statuses that make an enquiry a booking. */
export const BOOKED: EnquiryStatus[] = ["confirmed", "completed"];

/** Last activity = the latest of the enquiry's own update, any note, any status change and any quote change. */
const lastActivity = sql<Date>`greatest(
  ${eventEnquiries.updatedAt},
  ${eventEnquiries.createdAt},
  coalesce((select max(n.created_at) from enquiry_notes n where n.enquiry_id = ${eventEnquiries.id}), ${eventEnquiries.createdAt}),
  coalesce((select max(h.created_at) from enquiry_status_history h where h.enquiry_id = ${eventEnquiries.id}), ${eventEnquiries.createdAt}),
  coalesce((select max(q.updated_at) from event_quotes q where q.enquiry_id = ${eventEnquiries.id}), ${eventEnquiries.createdAt})
)`;

const everBooked = sql`exists (select 1 from enquiry_status_history h where h.enquiry_id = ${eventEnquiries.id} and h.to_status in ('confirmed', 'completed'))`;

/** Enquiries due for deletion (oldest activity first), at most `limit`. */
export function retentionCutoff(now = new Date()) {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - RETENTION_MONTHS);
  return cutoff;
}

export async function dueForDeletion(db: DB, now = new Date(), limit = RETENTION_BATCH) {
  const cutoff = retentionCutoff(now);
  return db
    .select({ id: eventEnquiries.id, ref: eventEnquiries.ref, status: eventEnquiries.status, last: lastActivity })
    .from(eventEnquiries)
    .where(and(notInArray(eventEnquiries.status, BOOKED), sql`not ${everBooked}`, sql`${lastActivity} < ${cutoff.toISOString()}`))
    .orderBy(lastActivity)
    .limit(limit);
}

/** One cron pass: deletes up to RETENTION_BATCH unbooked enquiries past the retention window. */
export async function deleteExpiredEnquiries(db: DB, now = new Date()) {
  const due = await dueForDeletion(db, now);
  const cutoff = retentionCutoff(now).toISOString();
  let deleted = 0;
  for (const e of due) {
    const gone = await db.transaction(async (tx) => {
      // Re-check inside the transaction: it may have been booked or touched since the select.
      const [still] = await (tx as unknown as DB)
        .select({ id: eventEnquiries.id })
        .from(eventEnquiries)
        .where(and(eq(eventEnquiries.id, e.id), notInArray(eventEnquiries.status, BOOKED), sql`not ${everBooked}`, sql`${lastActivity} < ${cutoff}`))
        .limit(1);
      if (!still) return false;
      await tx.delete(notificationJobs).where(and(eq(notificationJobs.kind, ENQUIRY_JOB), inArray(notificationJobs.subjectId, [e.id])));
      await tx.delete(eventEnquiries).where(eq(eventEnquiries.id, e.id));
      return true;
    });
    if (!gone) continue;
    deleted++;
    await logAudit(db, null, "retention_delete", "event_enquiry", e.id, { ref: e.ref, status: e.status, lastActivity: new Date(e.last).toISOString().slice(0, 10), months: RETENTION_MONTHS });
  }
  return { checked: due.length, deleted };
}
