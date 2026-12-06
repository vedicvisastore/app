/**
 * Support tickets: a logged-in shopper raises one (topic, optional order, message), admins reply, either side can
 * close it, and the shopper can reply again (that reopens it). The shopper is emailed when we reply; the store inbox
 * gets ONE email an hour at most with every new message as a copy (sendTicketCopies, Worker cron), to save the
 * Resend quota.
 */
import { and, asc, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { orders, supportMessages, supportTickets, users, type TicketStatus, type TicketTopic } from "@/db/schema";
import { TICKET_STATUS_ADMIN, TICKET_TOPIC_LABEL, ticketNo } from "@/lib/support";
import { ticketCopyEmail, ticketReplyEmail } from "./email";
import { getSettings } from "./settings";

const MAX_OPEN_PER_USER = 5;

export class TicketError extends Error {}

type Who = { id: number; email: string };

export async function createTicket(db: DB, who: Who, input: { topic: TicketTopic; orderNumber?: string | null; message: string }) {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(supportTickets)
    .where(and(eq(supportTickets.userId, who.id), ne(supportTickets.status, "closed")));
  if (n >= MAX_OPEN_PER_USER) throw new TicketError("You already have several open tickets. Please add to one of those instead.");
  let order: { id: number; number: string } | undefined;
  if (input.orderNumber) {
    [order] = await db
      .select({ id: orders.id, number: orders.number })
      .from(orders)
      .where(and(eq(orders.number, input.orderNumber), eq(orders.userId, who.id)))
      .limit(1);
    if (!order) throw new TicketError("We couldn't find that order on your account.");
  }
  const subject = `${TICKET_TOPIC_LABEL[input.topic]}${order ? ` · ${order.number}` : ""}`;
  return db.transaction(async (tx) => {
    const [t] = await tx.insert(supportTickets).values({ userId: who.id, email: who.email, topic: input.topic, subject, orderId: order?.id ?? null }).returning({ id: supportTickets.id });
    await tx.insert(supportMessages).values({ ticketId: t.id, author: "customer", userId: who.id, body: input.message });
    return { id: t.id };
  });
}

const ticketCols = {
  id: supportTickets.id,
  subject: supportTickets.subject,
  topic: supportTickets.topic,
  status: supportTickets.status,
  createdAt: supportTickets.createdAt,
  lastMessageAt: supportTickets.lastMessageAt,
  orderNumber: orders.number,
  orderId: supportTickets.orderId,
};

export function myTickets(db: DB, userId: number) {
  return db
    .select(ticketCols)
    .from(supportTickets)
    .leftJoin(orders, eq(orders.id, supportTickets.orderId))
    .where(eq(supportTickets.userId, userId))
    .orderBy(desc(supportTickets.lastMessageAt))
    .limit(100);
}

async function thread(db: DB, ticketId: number) {
  return db
    .select({ id: supportMessages.id, author: supportMessages.author, body: supportMessages.body, createdAt: supportMessages.createdAt })
    .from(supportMessages)
    .where(eq(supportMessages.ticketId, ticketId))
    .orderBy(asc(supportMessages.createdAt), asc(supportMessages.id));
}

/** userId given = the shopper's own ticket only. */
export async function getTicket(db: DB, id: number, userId?: number) {
  const [t] = await db
    .select({ ...ticketCols, userId: supportTickets.userId, email: supportTickets.email, customerName: users.name, customerPhone: users.phone })
    .from(supportTickets)
    .leftJoin(orders, eq(orders.id, supportTickets.orderId))
    .leftJoin(users, eq(users.id, supportTickets.userId))
    .where(userId == null ? eq(supportTickets.id, id) : and(eq(supportTickets.id, id), eq(supportTickets.userId, userId)))
    .limit(1);
  if (!t) return null;
  return { ...t, messages: await thread(db, id) };
}

export async function customerReply(db: DB, who: Who, id: number, body: string) {
  const t = await getTicket(db, id, who.id);
  if (!t) throw new TicketError("Ticket not found.");
  await db.transaction(async (tx) => {
    await tx.insert(supportMessages).values({ ticketId: id, author: "customer", userId: who.id, body });
    await tx.update(supportTickets).set({ status: "open", lastMessageAt: new Date() }).where(eq(supportTickets.id, id));
  });
}

export async function adminReply(db: DB, adminId: number, id: number, body: string, close: boolean) {
  const t = await getTicket(db, id);
  if (!t) throw new TicketError("Ticket not found.");
  await db.transaction(async (tx) => {
    await tx.insert(supportMessages).values({ ticketId: id, author: "admin", userId: adminId, body });
    await tx.update(supportTickets).set({ status: close ? "closed" : "answered", lastMessageAt: new Date() }).where(eq(supportTickets.id, id));
  });
  await ticketReplyEmail(t.email, { id, subject: t.subject, body, name: t.customerName, closed: close });
}

export async function setTicketStatus(db: DB, id: number, status: TicketStatus, userId?: number) {
  const where = userId == null ? eq(supportTickets.id, id) : and(eq(supportTickets.id, id), eq(supportTickets.userId, userId));
  const r = await db.update(supportTickets).set({ status }).where(where).returning({ id: supportTickets.id });
  if (!r.length) throw new TicketError("Ticket not found.");
}

export async function adminTickets(db: DB, status: TicketStatus | "all") {
  const rows = await db
    .select({ ...ticketCols, email: supportTickets.email, customerName: users.name, messages: sql<number>`(select count(*) from support_messages m where m.ticket_id = ${supportTickets.id})`.mapWith(Number) })
    .from(supportTickets)
    .leftJoin(orders, eq(orders.id, supportTickets.orderId))
    .leftJoin(users, eq(users.id, supportTickets.userId))
    .where(status === "all" ? undefined : eq(supportTickets.status, status))
    // Waiting longest first when something needs a reply; newest first otherwise.
    .orderBy(status === "open" ? asc(supportTickets.lastMessageAt) : desc(supportTickets.lastMessageAt))
    .limit(300);
  const counts = await db.select({ status: supportTickets.status, n: sql<number>`count(*)`.mapWith(Number) }).from(supportTickets).groupBy(supportTickets.status);
  return { tickets: rows, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) as Partial<Record<TicketStatus, number>> };
}

export async function openTicketCount(db: DB) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(supportTickets).where(eq(supportTickets.status, "open"));
  return n;
}

/**
 * Hourly: one email to the support inbox with every message not copied yet (customer and admin), grouped by ticket.
 * Nothing new = no email. Only the last 7 days, so switching it on later doesn't send the whole history.
 */
export async function sendTicketCopies(db: DB, now = new Date()) {
  const to = (await getSettings(db)).ticketCopyEmail?.trim();
  if (!to) return { copied: 0 };
  const msgs = await db
    .select({ id: supportMessages.id, ticketId: supportMessages.ticketId, author: supportMessages.author, body: supportMessages.body, createdAt: supportMessages.createdAt })
    .from(supportMessages)
    .where(and(isNull(supportMessages.copiedAt), gt(supportMessages.createdAt, new Date(now.getTime() - 7 * 86400_000))))
    .orderBy(asc(supportMessages.createdAt))
    .limit(200);
  if (!msgs.length) return { copied: 0 };
  const ids = [...new Set(msgs.map((m) => m.ticketId))];
  const tickets = await db
    .select({ id: supportTickets.id, subject: supportTickets.subject, status: supportTickets.status, email: supportTickets.email, name: users.name })
    .from(supportTickets)
    .leftJoin(users, eq(users.id, supportTickets.userId))
    .where(inArray(supportTickets.id, ids));
  const groups = tickets.map((t) => ({
    no: ticketNo(t.id),
    id: t.id,
    subject: t.subject,
    status: TICKET_STATUS_ADMIN[t.status],
    customer: t.name ? `${t.name} <${t.email}>` : t.email,
    messages: msgs.filter((m) => m.ticketId === t.id).map((m) => ({ author: m.author, body: m.body, at: m.createdAt })),
  }));
  const ok = await ticketCopyEmail(to, groups);
  if (!ok) return { copied: 0 };
  await db.update(supportMessages).set({ copiedAt: now }).where(inArray(supportMessages.id, msgs.map((m) => m.id)));
  return { copied: msgs.length };
}
