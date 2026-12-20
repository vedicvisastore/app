/**
 * Admin side of events: enquiry inbox, quotes, pricing rules and event types.
 * All procedures use `eventsStaff` (admins today). When roles arrive, swap this one procedure for an "events"
 * permission check; nothing else changes. Not adminProcedure: these writes don't touch the catalogue, so they
 * shouldn't clear the store cache (event type changes clear only their own cache key).
 */
import { TRPCError } from "@trpc/server";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { eventTypes, type EnquiryStatus } from "@/db/schema";
import { ENQUIRY_STATUSES } from "@/lib/events";
import { slugify } from "@/lib/utils";
import { clearCache } from "../cache";
import { logAudit } from "../events/audit";
import { addEnquiryNote, enquiriesCsv, enquiryCounts, enquiryDetail, listEnquiries, refreshDistance, setEnquiryStatus, setFollowUp } from "../events/enquiries";
import { channelStatus, resendEnquiryAlert } from "../events/notify";
import { MAX_INSTRUMENTS } from "../events/pricing";
import { approveQuote, deleteQuoteDraft, hasApprovedQuote, listQuotes, markQuoteShared, previewQuote, saveQuoteDraft } from "../events/quotes";
import { ALL_RULE_KEYS, currentRules, ruleAudit, saveRules, upcomingRules } from "../events/rules";
import { protectedProcedure, router } from "../trpc";

const eventsStaff = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Admins only." });
  return next({ ctx });
});

const status = z.enum(ENQUIRY_STATUSES as [EnquiryStatus, ...EnquiryStatus[]]);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const filter = z.object({
  view: z.enum(["open", "waiting", "closed", "all"]).optional(),
  status: status.optional(),
  typeId: z.number().int().positive().optional(),
  from: day.optional(),
  to: day.optional(),
  city: z.string().trim().max(60).optional(),
  state: z.string().trim().max(60).optional(),
  q: z.string().trim().max(80).optional(),
  followUp: z.literal("due").optional(),
});

/** Paise, ≤ ₹1 crore. */
const money = z.number().int().min(0).max(1e9);
const optMoney = money.nullable().optional();
const label = z.string().trim().max(80);
const quoteInputs = z.object({
  departureDate: day,
  returnDate: day,
  teamSize: z.number().int().min(1).max(40),
  travellingMembers: z.number().int().min(0).max(40).optional(),
  performanceDays: z.number().int().min(0).max(60),
  performanceMinutes: z.number().int().min(0).max(24 * 60),
  extraTimeApproved: z.boolean().optional(),
  customBaseFee: optMoney,
  travelMode: z.enum(["A", "B"]),
  travelCosts: z.array(z.object({ kind: z.enum(["road", "rail", "air", "local", "other"]), label, amount: money.nullable() })).max(12).optional(),
  accommodation: z.object({ mode: z.enum(["client", "admin", "pending"]), estimate: optMoney }),
  sound: z.object({ mode: z.enum(["client", "not_required", "admin", "pending"]), quote: optMoney }),
  instruments: z.array(z.object({ label, tier: z.enum(["local", "nearby", "further"]), quote: optMoney, supplier: z.string().trim().max(80).optional(), approved: z.boolean().optional() })).max(MAX_INSTRUMENTS).optional(),
  localMusicians: z.array(z.object({ label, amount: money.nullable() })).max(10).optional(),
  otherCosts: z.array(z.object({ label, amount: money.nullable(), approved: z.boolean().optional() })).max(10).optional(),
  overrides: z.record(z.string().max(40), z.object({ amount: money, reason: z.string().trim().min(3, "Give a reason for the override").max(200) })).optional(),
});

const ruleValue = z.object({
  baseFee: z.object({ d1: money.nullable(), d2: money.nullable(), d3: money.nullable(), d4: money.nullable() }).optional(),
  extensionPerDay: money.nullable().optional(),
  teamMemberPerDay: money.nullable().optional(),
  standardMinutes: z.number().int().min(30).max(24 * 60).optional(),
  extraIncrementMinutes: z.number().int().min(5).max(240).optional(),
  extraIncrementRate: money.nullable().optional(),
  modeBPerPerson: money.nullable().optional(),
  modeBBasis: z.literal("trip").optional(),
  foodPerDay: money.nullable().optional(),
  instrumentReference: z.object({ local: money.nullable(), nearby: money.nullable(), further: money.nullable() }).optional(),
  taxPercent: z.number().min(0).max(50).nullable().optional(),
  travelOrigin: z.object({ label: z.string().trim().min(2).max(40), lat: z.number().min(6).max(38), lng: z.number().min(68).max(98) }).optional(),
  roadFactor: z.number().min(1).max(3).optional(),
});

const asBad = (r: { ok: boolean; message?: string }) => {
  if (!r.ok) throw new TRPCError({ code: "BAD_REQUEST", message: r.message ?? "Not allowed." });
  return { ok: true as const };
};

export const eventsAdminRouter = router({
  counts: eventsStaff.query(({ ctx }) => enquiryCounts(ctx.db)),
  channels: eventsStaff.query(() => channelStatus()),
  list: eventsStaff
    .input(filter.extend({ page: z.number().int().min(1).default(1), pageSize: z.number().int().min(10).max(100).default(50) }))
    .query(({ ctx, input }) => {
      const { page, pageSize, ...f } = input;
      return listEnquiries(ctx.db, f, page, pageSize);
    }),
  csv: eventsStaff.input(filter).mutation(({ ctx, input }) => enquiriesCsv(ctx.db, input, ctx.user.id)),
  get: eventsStaff.input(z.object({ id: z.number().int() })).query(async ({ ctx, input }) => {
    const d = await enquiryDetail(ctx.db, input.id, ctx.user.id);
    if (!d) throw new TRPCError({ code: "NOT_FOUND", message: "Enquiry not found." });
    return d;
  }),
  setStatus: eventsStaff
    .input(z.object({ id: z.number().int(), from: status, to: status, note: z.string().trim().max(500).optional() }))
    .mutation(async ({ ctx, input }) => {
      // Confirming without an approved quote is allowed (a price agreed on the phone is real), but say what was agreed.
      if (input.to === "confirmed" && !input.note && !(await hasApprovedQuote(ctx.db, input.id))) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "There's no approved quote yet: add a note with what was agreed (amount, date) to confirm." });
      }
      return asBad(await setEnquiryStatus(ctx.db, { ...input, byUserId: ctx.user.id }));
    }),
  addNote: eventsStaff
    .input(z.object({ id: z.number().int(), kind: z.enum(["note", "call"]), body: z.string().trim().min(1, "Write the note").max(2000), followUpAt: z.date().nullable().optional() }))
    .mutation(async ({ ctx, input }) => {
      const found = await addEnquiryNote(ctx.db, { id: input.id, kind: input.kind, body: input.body, followUpAt: input.followUpAt ?? null, byUserId: ctx.user.id });
      if (!found) throw new TRPCError({ code: "NOT_FOUND", message: "Enquiry not found." });
      return { ok: true };
    }),
  setFollowUp: eventsStaff.input(z.object({ id: z.number().int(), at: z.date().nullable() })).mutation(async ({ ctx, input }) => {
    if (!(await setFollowUp(ctx.db, input.id, input.at))) throw new TRPCError({ code: "NOT_FOUND", message: "Enquiry not found." });
    return { ok: true };
  }),
  resendAlert: eventsStaff.input(z.object({ id: z.number().int(), channel: z.enum(["email"]).default("email") })).mutation(async ({ ctx, input }) => {
    await logAudit(ctx.db, ctx.user.id, "resend_alert", "event_enquiry", input.id, { channel: input.channel });
    return resendEnquiryAlert(ctx.db, input.id, input.channel);
  }),
  refreshDistance: eventsStaff.input(z.object({ id: z.number().int() })).mutation(({ ctx, input }) => refreshDistance(ctx.db, input.id)),

  /* Quotes */
  quotes: eventsStaff.input(z.object({ enquiryId: z.number().int() })).query(({ ctx, input }) => listQuotes(ctx.db, input.enquiryId)),
  previewQuote: eventsStaff.input(z.object({ inputs: quoteInputs })).mutation(({ ctx, input }) => previewQuote(ctx.db, input.inputs)),
  saveQuote: eventsStaff
    .input(z.object({ enquiryId: z.number().int(), quoteId: z.number().int().optional(), inputs: quoteInputs, proposedTotal: money.nullable(), note: z.string().max(1000).optional() }))
    .mutation(({ ctx, input }) => saveQuoteDraft(ctx.db, { ...input, byUserId: ctx.user.id })),
  approveQuote: eventsStaff
    .input(z.object({ enquiryId: z.number().int(), quoteId: z.number().int(), finalTotal: money.refine((v) => v > 0, "Enter the final approved amount") }))
    .mutation(async ({ ctx, input }) => asBad(await approveQuote(ctx.db, { ...input, byUserId: ctx.user.id }))),
  shareQuote: eventsStaff.input(z.object({ enquiryId: z.number().int(), quoteId: z.number().int() })).mutation(async ({ ctx, input }) => asBad(await markQuoteShared(ctx.db, { ...input, byUserId: ctx.user.id }))),
  deleteQuote: eventsStaff.input(z.object({ enquiryId: z.number().int(), quoteId: z.number().int() })).mutation(async ({ ctx, input }) => ({ ok: await deleteQuoteDraft(ctx.db, input.enquiryId, input.quoteId) })),

  /* Pricing rules (private values; only ever entered here) */
  rules: eventsStaff.query(async ({ ctx }) => {
    const [cur, audit, upcoming] = await Promise.all([currentRules(ctx.db), ruleAudit(ctx.db), upcomingRules(ctx.db)]);
    await logAudit(ctx.db, ctx.user.id, "view", "event_pricing_rules", null);
    return { rules: cur.rules, origin: cur.origin, roadFactor: cur.roadFactor, audit, upcoming };
  }),
  saveRules: eventsStaff
    .input(z.object({ changes: ruleValue, reason: z.string().trim().min(3, "Say why the rules are changing").max(300), effectiveFrom: z.date().optional() }))
    .mutation(async ({ ctx, input }) => {
      // Rules start now or later; a past date would rewrite what old quotes were worked out with.
      if (input.effectiveFrom && input.effectiveFrom.getTime() < Date.now() - 60_000) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Pick now or a later date: rules can't start in the past." });
      }
      const changes = Object.fromEntries(Object.entries(input.changes).filter(([k, v]) => (ALL_RULE_KEYS as readonly string[]).includes(k) && v !== undefined));
      const r = await saveRules(ctx.db, changes, input.reason, ctx.user.id, input.effectiveFrom);
      await logAudit(ctx.db, ctx.user.id, "change", "event_pricing_rules", null, { keys: r.changed });
      return r;
    }),

  /* Event types */
  types: eventsStaff.query(({ ctx }) => ctx.db.select().from(eventTypes).orderBy(asc(eventTypes.sortOrder), asc(eventTypes.id))),
  saveType: eventsStaff
    .input(z.object({ id: z.number().int().optional(), name: z.string().trim().min(2).max(60), description: z.string().trim().max(400), visible: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      if (input.id) {
        await ctx.db.update(eventTypes).set({ name: input.name, description: input.description, visible: input.visible, updatedAt: new Date() }).where(eq(eventTypes.id, input.id));
      } else {
        const all = await ctx.db.select({ slug: eventTypes.slug, sortOrder: eventTypes.sortOrder }).from(eventTypes);
        let slug = slugify(input.name) || "event";
        for (let i = 2; all.some((t) => t.slug === slug); i++) slug = `${slugify(input.name)}-${i}`;
        const order = Math.max(0, ...all.map((t) => t.sortOrder)) + 10;
        await ctx.db.insert(eventTypes).values({ slug, name: input.name, description: input.description, visible: input.visible, sortOrder: order });
      }
      await clearCache();
      return { ok: true };
    }),
  orderTypes: eventsStaff.input(z.object({ ids: z.array(z.number().int()).max(50) })).mutation(async ({ ctx, input }) => {
    await ctx.db.transaction(async (tx) => {
      for (const [i, id] of input.ids.entries()) await tx.update(eventTypes).set({ sortOrder: (i + 1) * 10 }).where(eq(eventTypes.id, id));
    });
    await clearCache();
    return { ok: true };
  }),
});
