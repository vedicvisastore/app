import { randomInt } from "node:crypto";
import { and, asc, eq, lt } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { orderEvents, orderItems, orders, type AddressSnapshot } from "@/db/schema";
import { STATUS_MESSAGE } from "@/lib/order-machine";
import { env } from "./env";
import { transitionOrder } from "./order-transition";
import { razorpayOrderPayment } from "./razorpay";
import type { Quote } from "./pricing";

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const newOrderNumber = () => "VV-" + Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

export async function createPendingOrder(
  db: DB,
  args: { userId: number; email: string; quote: Quote; address: AddressSnapshot; couponCode: string | null },
) {
  const { quote } = args;
  for (let attempt = 0; attempt < 5; attempt++) {
    const number = newOrderNumber();
    try {
      return await db.transaction(async (tx) => {
        const [order] = await tx
          .insert(orders)
          .values({
            number,
            userId: args.userId,
            email: args.email,
            subtotal: quote.subtotal,
            discountTotal: quote.discountTotal,
            shippingFee: quote.shippingFee,
            total: quote.total,
            couponCode: quote.coupon?.applied ? args.couponCode : null,
            discountLines: quote.discountLines,
            shippingAddress: args.address,
          })
          .returning();
        await tx.insert(orderItems).values(
          quote.lines.map((l) => ({
            orderId: order.id,
            productId: l.productId,
            name: l.name,
            sku: l.sku,
            image: l.image,
            unitPrice: l.unitPrice,
            unitMrp: l.unitMrp,
            qty: l.qty,
            lineTotal: l.lineTotal,
          })),
        );
        await tx.insert(orderEvents).values({ orderId: order.id, status: "pending_payment", message: STATUS_MESSAGE.pending_payment, source: "system" });
        return order;
      });
    } catch (e) {
      if (String(e).includes("orders_number_unique") && attempt < 4) continue;
      throw e;
    }
  }
  throw new Error("Could not create order");
}

/** Payment confirmed (checkout handler, Razorpay webhook, or a zero-total order). Idempotent. */
export async function markOrderPaid(db: DB, orderId: number, paymentId: string | null, source: "checkout" | "webhook" | "system") {
  const r = await transitionOrder(db, { orderId, to: "paid", actor: source === "system" ? "system" : "payment", source, paymentId });
  if (!r.ok) console.warn(`markOrderPaid(${orderId}) refused: ${r.message}`);
  return r;
}

/** How long a shopper has to finish paying before the order is closed (they can simply order again). */
export const UNPAID_EXPIRY_HOURS = 2;

/**
 * Closes unpaid orders older than UNPAID_EXPIRY_HOURS. Runs from the hourly Worker cron and on new checkouts.
 * Safe by design:
 * - only `pending_payment` orders, through the state machine (compare-and-set, so a payment landing at the same
 *   moment wins; nothing is restocked or emailed because nothing was taken or confirmed yet);
 * - when the order reached the payment window, Razorpay is asked first: a captured payment for the full amount
 *   marks the order PAID instead (a missed webhook), a payment still in progress leaves it alone, and if Razorpay
 *   can't be reached the order is left for the next run. Only orders with no payment at all are cancelled.
 * At most 25 per run.
 */
export async function expireStaleOrders(db: DB, olderThanHours = UNPAID_EXPIRY_HOURS) {
  const cutoff = new Date(Date.now() - olderThanHours * 3600e3);
  const stale = await db
    .select({ id: orders.id, total: orders.total, rzp: orders.razorpayOrderId })
    .from(orders)
    .where(and(eq(orders.status, "pending_payment"), lt(orders.createdAt, cutoff)))
    .orderBy(asc(orders.createdAt))
    .limit(25);
  const done = { cancelled: 0, recovered: 0, skipped: 0 };
  for (const o of stale) {
    if (o.rzp && env.razorpayConfigured()) {
      try {
        const pay = await razorpayOrderPayment(o.rzp, o.total);
        if (pay.state === "paid") {
          const r = await markOrderPaid(db, o.id, pay.paymentId, "system");
          r.ok ? done.recovered++ : done.skipped++;
          continue;
        }
        if (pay.state === "pending") {
          done.skipped++;
          continue;
        }
      } catch (e) {
        console.warn(`expireStaleOrders: couldn't check payment for order ${o.id}`, e);
        done.skipped++;
        continue;
      }
    }
    const r = await transitionOrder(db, {
      orderId: o.id,
      to: "cancelled",
      actor: "system",
      source: "system",
      message: `Closed automatically: payment wasn’t completed within ${olderThanHours} hours`,
    });
    r.ok ? done.cancelled++ : done.skipped++;
  }
  return done;
}
