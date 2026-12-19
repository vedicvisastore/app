/** Public side of event enquiries (/events, /events/enquire). No prices are ever returned. */
import { TRPCError } from "@trpc/server";
import { enquiryInput } from "@/lib/events";
import { sharedCached } from "../cache";
import { enquiryByKey, hashId, newEnquiryRef, submitEnquiry, visibleEventTypes } from "../events/enquiries";
import { enforce, LIMITS } from "../rate-limit";
import { publicProcedure, router } from "../trpc";

export const eventsRouter = router({
  types: publicProcedure.query(({ ctx }) => sharedCached("event-types:v1", { memoryMs: 30_000, maxSeconds: 600 }, () => visibleEventTypes(ctx.db))),
  submit: publicProcedure.input(enquiryInput).mutation(async ({ ctx, input }) => {
    // Honeypot filled in: answer like a success so the bot learns nothing, save nothing.
    if (input.website?.trim()) return { ref: newEnquiryRef() };
    // A repeat of the same submission (double tap, retry after a timeout) returns the first one, uncounted.
    const again = await enquiryByKey(ctx.db, input.idempotencyKey);
    if (again) return { ref: again.ref };
    await enforce(LIMITS.enquiryIp, hashId(ctx.ip), "Too many enquiries from this network. Please try again in an hour, or email us.");
    await enforce(LIMITS.enquiryPhone, hashId(input.phone), "We already have enquiries from this number today. We’ll be in touch soon.");
    try {
      const r = await submitEnquiry(ctx.db, input, ctx.user?.id ?? null);
      return { ref: r.ref };
    } catch (e) {
      if (e instanceof Error && e.message === "NO_TYPES") throw new TRPCError({ code: "BAD_REQUEST", message: "Please choose the kind of event again." });
      throw e;
    }
  }),
});
