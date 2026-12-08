import { and, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { bundleItems, products } from "@/db/schema";

/** Highest PoP or POC accepted: ₹1 crore, in paise. */
export const MAX_COST = 1_00_00_000_00;

/**
 * "Your cost" = original price (PoP) + other costs (POC). This is the only place `products.cost` is written.
 * Items: cost = PoP + POC. Boxes: PoP = sum of their contents' costs × qty, cost = that + the box's own POC.
 * Call it with the items whose cost parts changed and the boxes whose contents or POC changed; every box that
 * contains one of the items is worked out again too, so cost and margin stay right everywhere.
 */
export async function refreshBoxCosts(db: DB, { itemIds = [], boxIds = [] }: { itemIds?: number[]; boxIds?: number[] }) {
  if (itemIds.length)
    await db
      .update(products)
      .set({ cost: sql`${products.originalCost} + ${products.otherCost}` })
      .where(and(inArray(products.id, itemIds), eq(products.kind, "single")));
  const touched = itemIds.length ? await db.select({ bundleId: bundleItems.bundleId }).from(bundleItems).where(inArray(bundleItems.productId, itemIds)) : [];
  const boxes = new Set([...boxIds, ...touched.map((t) => t.bundleId)]);
  for (const id of boxes) {
    const [{ total }] = await db
      .select({ total: sql<number>`coalesce(sum(${products.cost} * ${bundleItems.qty}), 0)`.mapWith(Number) })
      .from(bundleItems)
      .innerJoin(products, eq(products.id, bundleItems.productId))
      .where(eq(bundleItems.bundleId, id));
    await db
      .update(products)
      .set({ originalCost: total, cost: sql`${total} + ${products.otherCost}`, updatedAt: new Date() })
      .where(and(eq(products.id, id), eq(products.kind, "bundle")));
  }
  return boxes.size;
}
