/** Loads what an invoice or a shipping label needs for an order (see src/lib/documents.ts). */
import { inArray } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { orderItems, type orders } from "@/db/schema";
import type { Business, InvoiceData, LabelData } from "@/lib/documents";
import { getSettings } from "./settings";
import { DEFAULT_SETTINGS } from "@/lib/settings-defaults";

type Order = typeof orders.$inferSelect;

export async function businessInfo(db: DB): Promise<Business> {
  const s = await getSettings(db);
  return { brand: "VedicVisa", name: s.businessName?.trim() || DEFAULT_SETTINGS.businessName, address: s.businessAddress?.trim() || DEFAULT_SETTINGS.businessAddress, email: s.supportEmail ?? "", phone: s.businessPhone?.trim() || s.supportPhone || "", gstin: s.gstin ?? "" };
}

export async function invoiceData(db: DB, o: Order): Promise<InvoiceData> {
  const [business, items] = await Promise.all([businessInfo(db), db.select().from(orderItems).where(inArray(orderItems.orderId, [o.id]))]);
  return {
    business,
    number: o.number,
    status: o.status,
    placedAt: o.createdAt.toISOString(),
    paidAt: o.paidAt?.toISOString() ?? null,
    paymentId: o.razorpayPaymentId,
    email: o.email,
    address: o.shippingAddress,
    items: items.sort((a, b) => a.id - b.id).map((i) => ({ name: i.name, qty: i.qty, unitPrice: i.unitPrice, lineTotal: i.lineTotal })),
    subtotal: o.subtotal,
    discounts: o.discountLines ?? [],
    discountTotal: o.discountTotal,
    shippingFee: o.shippingFee,
    total: o.total,
  };
}

export async function labelData(db: DB, list: Order[]): Promise<LabelData[]> {
  const items = list.length ? await db.select({ orderId: orderItems.orderId, name: orderItems.name, qty: orderItems.qty }).from(orderItems).where(inArray(orderItems.orderId, list.map((o) => o.id))) : [];
  return list.map((o) => {
    const mine = items.filter((i) => i.orderId === o.id);
    return {
      number: o.number,
      address: o.shippingAddress,
      carrier: o.carrier,
      trackingNumber: o.trackingNumber,
      units: mine.reduce((n, i) => n + i.qty, 0),
      contents: mine.map((i) => `${i.name}${i.qty > 1 ? ` x${i.qty}` : ""}`).join(", "),
      placedAt: o.createdAt.toISOString(),
    };
  });
}
