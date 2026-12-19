/**
 * The admin dashboard in one read: what needs the owner now, sales with honest comparisons, a 30-day daily chart,
 * top products, recent orders, customers, offers changing soon and the most viewed products.
 * Revenue = paid orders that aren't cancelled or refunded, counted on the day they were paid (India time).
 */
import { and, count, desc, eq, gte, ilike, inArray, isNotNull, notInArray, or, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { discounts, eventEnquiries, orderItems, orders, products, users } from "@/db/schema";
import { discountState } from "@/lib/discount-status";
import { restockReport } from "./restock";
import { pendingReviewCount } from "./reviews";
import { openTicketCount } from "./support";

const DAY = 864e5;
const CHART_DAYS = 30;

/** Midnight in India for the day `t` falls on, as a Date. */
function indiaMidnight(t: Date) {
  return new Date(t.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30");
}
const indiaDay = (t: Date) => t.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

export async function dashboardData(db: DB, now = new Date()) {
  const todayStart = indiaMidnight(now);
  const yesterdayStart = new Date(todayStart.getTime() - DAY);
  const chartStart = new Date(todayStart.getTime() - (CHART_DAYS - 1) * DAY);
  const paid = and(isNotNull(orders.paidAt), notInArray(orders.status, ["cancelled", "refunded"]));

  /** Sum + count of paid orders with paid_at in [from, to). */
  const win = (from: Date, to: Date) => ({
    total: sql<number>`coalesce(sum(${orders.total}) filter (where ${orders.paidAt} >= ${ts(from)} and ${orders.paidAt} < ${ts(to)}), 0)`.mapWith(Number),
    n: sql<number>`count(*) filter (where ${orders.paidAt} >= ${ts(from)} and ${orders.paidAt} < ${ts(to)})`.mapWith(Number),
  });
  const t1 = win(todayStart, now), t0 = win(yesterdayStart, new Date(now.getTime() - DAY));
  // Cards are calendar days in India time, today included (the 30-day card = the chart). The previous period is the
  // same span shifted back and cut at the same time of day, so a half-finished today isn't compared with a full day.
  const weekStart = new Date(todayStart.getTime() - 6 * DAY);
  const back = (d: Date, days: number) => new Date(d.getTime() - days * DAY);
  const w1 = win(weekStart, now), w0 = win(back(weekStart, 7), back(now, 7));
  const m1 = win(chartStart, now), m0 = win(back(chartStart, CHART_DAYS), back(now, CHART_DAYS));

  const [
    [sums],
    daily,
    byStatus,
    stockShort,
    recent,
    top,
    buyers,
    newAccounts,
    offers,
    viewed,
    tickets,
    reviews,
    restock,
    enquiries,
  ] = await Promise.all([
    db
      .select({ t1n: t1.n, t1t: t1.total, t0n: t0.n, t0t: t0.total, w1n: w1.n, w1t: w1.total, w0n: w0.n, w0t: w0.total, m1n: m1.n, m1t: m1.total, m0n: m0.n, m0t: m0.total })
      .from(orders)
      .where(and(paid, gte(orders.paidAt, back(chartStart, CHART_DAYS)))),
    db
      .select({
        day: sql<string>`to_char(${orders.paidAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`,
        total: sql<number>`sum(${orders.total})`.mapWith(Number),
        n: count(),
      })
      .from(orders)
      .where(and(paid, gte(orders.paidAt, chartStart)))
      .groupBy(sql`1`),
    db.select({ status: orders.status, n: count() }).from(orders).groupBy(orders.status),
    db
      .select({ id: orders.id, number: orders.number, note: orders.adminNote })
      .from(orders)
      .where(and(inArray(orders.status, ["paid", "packed"]), ilike(orders.adminNote, "Stock short%")))
      .orderBy(desc(orders.createdAt))
      .limit(10),
    db
      .select({ id: orders.id, number: orders.number, email: orders.email, status: orders.status, total: orders.total, createdAt: orders.createdAt, name: sql<string>`${orders.shippingAddress}->>'name'`, city: sql<string>`${orders.shippingAddress}->>'city'` })
      .from(orders)
      .where(isNotNull(orders.paidAt))
      .orderBy(desc(orders.createdAt))
      .limit(8),
    db
      .select({
        productId: orderItems.productId,
        name: sql<string>`max(${orderItems.name})`,
        qty: sql<number>`sum(${orderItems.qty})`.mapWith(Number),
        revenue: sql<number>`sum(${orderItems.lineTotal})`.mapWith(Number),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(and(paid, gte(orders.paidAt, chartStart)))
      .groupBy(orderItems.productId, sql`case when ${orderItems.productId} is null then ${orderItems.name} end`)
      .orderBy(desc(sql`sum(${orderItems.lineTotal})`))
      .limit(5),
    // Buyers (one per email) counted in SQL: active in the 30 days, of them new vs came back, repeat buyers ever.
    (() => {
      const b = db
        .select({ first: sql<Date>`min(${orders.paidAt})`.as("first_paid"), last: sql<Date>`max(${orders.paidAt})`.as("last_paid"), n: sql<number>`count(*)`.as("n") })
        .from(orders)
        .where(paid)
        .groupBy(sql`lower(${orders.email})`)
        .as("b");
      return db
        .select({
          active: sql<number>`count(*) filter (where ${b.last} >= ${ts(chartStart)})`.mapWith(Number),
          fresh: sql<number>`count(*) filter (where ${b.last} >= ${ts(chartStart)} and ${b.first} >= ${ts(chartStart)})`.mapWith(Number),
          repeat: sql<number>`count(*) filter (where ${b.n} >= 2)`.mapWith(Number),
          all: sql<number>`count(*)`.mapWith(Number),
        })
        .from(b);
    })(),
    db.select({ n: count() }).from(users).where(gte(users.createdAt, chartStart)),
    db
      .select()
      .from(discounts)
      .where(
        and(
          eq(discounts.active, true),
          or(
            sql`${discounts.endsAt} > ${ts(now)} and ${discounts.endsAt} <= ${ts(new Date(now.getTime() + 7 * DAY))}`,
            sql`${discounts.startsAt} > ${ts(now)} and ${discounts.startsAt} <= ${ts(new Date(now.getTime() + 7 * DAY))}`,
          ),
        ),
      )
      .limit(20),
    db
      .select({ id: products.id, name: sql<string>`coalesce(${products.adminName}, ${products.name})`, views: products.viewCount })
      .from(products)
      .where(and(eq(products.visibility, "public"), sql`${products.viewCount} > 0`))
      .orderBy(desc(products.viewCount))
      .limit(5),
    openTicketCount(db),
    pendingReviewCount(db),
    restockReport(db),
    // Event enquiries waiting for first contact, and follow-ups that are due.
    db
      .select({
        waiting: sql<number>`count(*) filter (where ${eventEnquiries.status} in ('new','contact_pending'))`.mapWith(Number),
        followUps: sql<number>`count(*) filter (where ${eventEnquiries.followUpAt} <= now() and ${eventEnquiries.status} not in ('cancelled','not_proceeding','completed'))`.mapWith(Number),
      })
      .from(eventEnquiries),
  ]);

  const period = (n: number, total: number, pn: number, ptotal: number) => ({ orders: n, total, prevOrders: pn, prevTotal: ptotal });

  const byDay = new Map(daily.map((d) => [d.day, d]));
  const days = Array.from({ length: CHART_DAYS }, (_, i) => {
    const day = indiaDay(new Date(chartStart.getTime() + i * DAY + 12 * 36e5));
    const d = byDay.get(day);
    return { day, total: d?.total ?? 0, orders: d?.n ?? 0 };
  });

  const c = buyers[0] ?? { active: 0, fresh: 0, repeat: 0, all: 0 };
  const status = Object.fromEntries(byStatus.map((s) => [s.status, s.n])) as Record<string, number>;

  return {
    now,
    sales: {
      today: period(sums?.t1n ?? 0, sums?.t1t ?? 0, sums?.t0n ?? 0, sums?.t0t ?? 0),
      week: period(sums?.w1n ?? 0, sums?.w1t ?? 0, sums?.w0n ?? 0, sums?.w0t ?? 0),
      month: period(sums?.m1n ?? 0, sums?.m1t ?? 0, sums?.m0n ?? 0, sums?.m0t ?? 0),
    },
    days,
    needs: {
      toPack: status.paid ?? 0,
      toShip: status.packed ?? 0,
      unpaid: status.pending_payment ?? 0,
      tickets,
      reviews,
      enquiries: enquiries[0]?.waiting ?? 0,
      enquiryFollowUps: enquiries[0]?.followUps ?? 0,
      soldOut: restock.soldOut.length,
      boxesOut: restock.boxesOut,
      low: restock.low.length,
      stockShort,
    },
    restockTop: restock.soldOut.slice(0, 4).map((i) => ({ id: i.id, name: i.name, stock: i.stock, stops: i.boxes.filter((b) => b.canPack === 0).length, waiting: i.waiting })),
    byStatus: status,
    recent,
    top,
    customers: {
      buyers30: c.active,
      new30: c.fresh,
      returning30: c.active - c.fresh,
      repeatAllTime: c.repeat,
      allTime: c.all,
      newAccounts30: newAccounts[0]?.n ?? 0,
    },
    offers: offers
      .map((d) => {
        const state = discountState(d, now);
        const starting = state === "scheduled";
        return { id: d.id, name: d.name, kind: d.kind, code: d.code, state, starting, at: (starting ? d.startsAt : d.endsAt)! };
      })
      .filter((o) => o.state === "live" || o.state === "scheduled")
      .sort((a, b) => +new Date(a.at) - +new Date(b.at))
      .slice(0, 5),
    viewed,
  };
}
