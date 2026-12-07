/**
 * What a box is "worth if bought separately" (shown to shoppers next to the price): every item inside at its
 * price, including packing (the box itself is a product: DIY, reusable, a puzzle), but never delivery/shipping
 * items. Owner decision 2026-12-07. Only real item prices count: never inflate this number.
 */
const DELIVERY = /deliver|shipping|courier|postage/i;

/** Packing items whose name says delivery/shipping: their cost counts, their value never does. */
export const isDeliveryItem = (c: { visibility: string; name: string }) => c.visibility === "internal" && DELIVERY.test(c.name);

export function boxWorth(comps: { price: number; qty: number; visibility: string; name: string }[]) {
  return comps.filter((c) => !isDeliveryItem(c)).reduce((s, c) => s + c.price * c.qty, 0);
}
