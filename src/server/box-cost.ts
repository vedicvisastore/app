import { and, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { bundleItems, products } from "@/db/schema";

/**
 * A box's cost is the sum of its contents' costs. Work it out again for the given boxes and for every box that
 * contains one of the given items (after an item's cost or a box's contents changed), so cost and margin stay right.
 */
export async function refreshBoxCosts(db: DB, { itemIds = [], boxIds = [] }: { itemIds?: number[]; boxIds?: number[] }) {
  const touched = itemIds.length ? await db.select({ bundleId: bundleItems.bundleId }).from(bundleItems).where(inArray(bundleItems.productId, itemIds)) : [];
  const boxes = new Set([...boxIds, ...touched.map((t) => t.bundleId)]);
  for (const id of boxes) {
    const [{ total }] = await db
      .select({ total: sql<number>`coalesce(sum(${products.cost} * ${bundleItems.qty}), 0)`.mapWith(Number) })
      .from(bundleItems)
      .innerJoin(products, eq(products.id, bundleItems.productId))
      .where(and(eq(bundleItems.bundleId, id)));
    await db.update(products).set({ cost: total, updatedAt: new Date() }).where(and(eq(products.id, id), eq(products.kind, "bundle")));
  }
  return boxes.size;
}
