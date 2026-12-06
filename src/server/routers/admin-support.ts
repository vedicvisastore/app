/** Admin side of support tickets. Not adminProcedure: replying shouldn't clear the catalogue cache. */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { TICKET_BODY_MAX } from "@/lib/support";
import { adminReply, adminTickets, getTicket, openTicketCount, setTicketStatus, TicketError } from "../support";
import { protectedProcedure, router } from "../trpc";

const staff = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Admins only." });
  return next({ ctx });
});
const asBadRequest = (e: unknown): never => {
  if (e instanceof TicketError) throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
  throw e;
};

export const supportAdminRouter = router({
  list: staff.input(z.object({ status: z.enum(["open", "answered", "closed", "all"]) })).query(({ ctx, input }) => adminTickets(ctx.db, input.status)),
  openCount: staff.query(({ ctx }) => openTicketCount(ctx.db)),
  get: staff.input(z.object({ id: z.number().int() })).query(async ({ ctx, input }) => {
    const t = await getTicket(ctx.db, input.id);
    if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found." });
    return t;
  }),
  reply: staff
    .input(z.object({ id: z.number().int(), message: z.string().trim().min(1, "Write a reply first.").max(TICKET_BODY_MAX), close: z.boolean().default(false) }))
    .mutation(async ({ ctx, input }) => {
      await adminReply(ctx.db, ctx.user.id, input.id, input.message, input.close).catch(asBadRequest);
      return { ok: true };
    }),
  setStatus: staff.input(z.object({ id: z.number().int(), status: z.enum(["open", "answered", "closed"]) })).mutation(async ({ ctx, input }) => {
    await setTicketStatus(ctx.db, input.id, input.status).catch(asBadRequest);
    return { ok: true };
  }),
});
