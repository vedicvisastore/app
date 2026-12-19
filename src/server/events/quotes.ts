import "server-only";
/**
 * Saved quotes for an enquiry. A draft can be edited (same version); approving freezes it (rules snapshot, inputs,
 * result, final amount) and sharing marks when it went to the customer. A frozen quote is never changed: a revision
 * is a new version, worked out with the rules in force at that time, so old versions keep their own snapshot.
 */
import { and, desc, eq, max } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { eventEnquiries, eventQuoteItems, eventQuotes, users } from "@/db/schema";
import { logAudit } from "./audit";
import { setEnquiryStatus } from "./enquiries";
import { computeQuote, type QuoteInputs, type QuoteResult } from "./pricing";
import { currentRules } from "./rules";

export async function listQuotes(db: DB, enquiryId: number) {
  return db
    .select({
      id: eventQuotes.id,
      version: eventQuotes.version,
      status: eventQuotes.status,
      inputs: eventQuotes.inputs,
      result: eventQuotes.result,
      internalTotal: eventQuotes.internalTotal,
      proposedTotal: eventQuotes.proposedTotal,
      finalTotal: eventQuotes.finalTotal,
      complete: eventQuotes.complete,
      note: eventQuotes.note,
      approvedAt: eventQuotes.approvedAt,
      sharedAt: eventQuotes.sharedAt,
      createdAt: eventQuotes.createdAt,
      updatedAt: eventQuotes.updatedAt,
      by: users.name,
    })
    .from(eventQuotes)
    .leftJoin(users, eq(users.id, eventQuotes.createdBy))
    .where(eq(eventQuotes.enquiryId, enquiryId))
    .orderBy(desc(eventQuotes.version));
}

/** Works out a quote with the rules in force now (no save). */
export async function previewQuote(db: DB, inputs: QuoteInputs): Promise<QuoteResult> {
  const { rules } = await currentRules(db);
  return computeQuote(rules, inputs);
}

async function writeItems(db: DB, quoteId: number, result: QuoteResult) {
  await db.delete(eventQuoteItems).where(eq(eventQuoteItems.quoteId, quoteId));
  if (result.lines.length)
    await db.insert(eventQuoteItems).values(result.lines.map((l, i) => ({ quoteId, position: i, key: l.key, label: l.label, amount: l.amount, status: l.status, note: l.note ?? null, overrideReason: l.override?.reason ?? null })));
}

/**
 * Saves a draft. quoteId given and still a draft = update it; otherwise a new version.
 * The rules snapshot is the rules in force right now.
 */
export async function saveQuoteDraft(db: DB, args: { enquiryId: number; quoteId?: number; inputs: QuoteInputs; proposedTotal: number | null; note?: string; byUserId: number }) {
  const { rules } = await currentRules(db);
  const result = computeQuote(rules, args.inputs);
  const common = {
    inputs: args.inputs,
    rulesSnapshot: rules,
    result,
    internalTotal: result.internalTotal,
    proposedTotal: args.proposedTotal,
    complete: result.complete,
    note: args.note?.trim() || null,
    updatedAt: new Date(),
  };
  return db.transaction(async (tx) => {
    if (args.quoteId) {
      const [q] = await tx.update(eventQuotes).set(common).where(and(eq(eventQuotes.id, args.quoteId), eq(eventQuotes.enquiryId, args.enquiryId), eq(eventQuotes.status, "draft"))).returning({ id: eventQuotes.id, version: eventQuotes.version });
      if (q) {
        await writeItems(tx as unknown as DB, q.id, result);
        return { ...q, result, created: false };
      }
    }
    const [{ v }] = await tx.select({ v: max(eventQuotes.version) }).from(eventQuotes).where(eq(eventQuotes.enquiryId, args.enquiryId));
    const [q] = await tx.insert(eventQuotes).values({ enquiryId: args.enquiryId, version: (v ?? 0) + 1, createdBy: args.byUserId, ...common }).returning({ id: eventQuotes.id, version: eventQuotes.version });
    await writeItems(tx as unknown as DB, q.id, result);
    return { ...q, result, created: true };
  });
}

/** Freezes a draft with the final approved amount. Moves the enquiry to "Quote Approved" when it can. */
export async function approveQuote(db: DB, args: { enquiryId: number; quoteId: number; finalTotal: number; byUserId: number }) {
  const [q] = await db.select().from(eventQuotes).where(and(eq(eventQuotes.id, args.quoteId), eq(eventQuotes.enquiryId, args.enquiryId))).limit(1);
  if (!q) return { ok: false as const, message: "Quote not found." };
  if (q.status !== "draft") return { ok: false as const, message: "This quote is already approved. Make a new version to change it." };
  if (!q.complete) return { ok: false as const, message: "Fill in every line that needs an amount or approval before approving." };
  const [done] = await db
    .update(eventQuotes)
    .set({ status: "approved", finalTotal: args.finalTotal, approvedBy: args.byUserId, approvedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(eventQuotes.id, q.id), eq(eventQuotes.status, "draft")))
    .returning({ id: eventQuotes.id });
  if (!done) return { ok: false as const, message: "Someone changed this quote just now. Reload and try again." };
  await logAudit(db, args.byUserId, "approve_quote", "event_quote", q.id, { enquiryId: args.enquiryId, version: q.version });
  const [e] = await db.select({ status: eventEnquiries.status }).from(eventEnquiries).where(eq(eventEnquiries.id, args.enquiryId)).limit(1);
  if (e) await setEnquiryStatus(db, { id: args.enquiryId, from: e.status, to: "quote_approved", note: `Quote v${q.version} approved`, byUserId: args.byUserId, viaQuote: true });
  return { ok: true as const };
}

/** Records that the approved quote was sent to the customer (the admin sends it themselves). */
export async function markQuoteShared(db: DB, args: { enquiryId: number; quoteId: number; byUserId: number }) {
  const [q] = await db
    .update(eventQuotes)
    .set({ status: "shared", sharedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(eventQuotes.id, args.quoteId), eq(eventQuotes.enquiryId, args.enquiryId), eq(eventQuotes.status, "approved")))
    .returning({ id: eventQuotes.id, version: eventQuotes.version });
  if (!q) return { ok: false as const, message: "Only an approved quote can be marked as shared." };
  await logAudit(db, args.byUserId, "share_quote", "event_quote", q.id, { enquiryId: args.enquiryId, version: q.version });
  const [e] = await db.select({ status: eventEnquiries.status }).from(eventEnquiries).where(eq(eventEnquiries.id, args.enquiryId)).limit(1);
  if (e) await setEnquiryStatus(db, { id: args.enquiryId, from: e.status, to: "quote_shared", note: `Quote v${q.version} shared with the customer`, byUserId: args.byUserId, viaQuote: true });
  return { ok: true as const };
}

export async function deleteQuoteDraft(db: DB, enquiryId: number, quoteId: number) {
  const r = await db.delete(eventQuotes).where(and(eq(eventQuotes.id, quoteId), eq(eventQuotes.enquiryId, enquiryId), eq(eventQuotes.status, "draft"))).returning({ id: eventQuotes.id });
  return r.length > 0;
}
