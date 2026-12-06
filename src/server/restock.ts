/**
 * What to refill, most urgent first. A box or set can't be sold as soon as one tracked item inside it has fewer
 * units than the box needs, so the owner sees the ITEM to refill, which boxes it stops, and since when.
 *   soldOut: items that stop a showing box/set from selling, or are sold on their own and have 0 left.
 *   low:     items close to that point (≤ LOW_PACKS boxes left, or ≤ LOW_UNITS when sold on their own).
 */
import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { bundleItems, products, stockAlerts, stockMovements } from "@/db/schema";

const LOW_UNITS = 5;
const LOW_PACKS = 3;

export type RestockBox = { id: number; name: string; need: number; canPack: number };
export type RestockItem = {
  id: number;
  name: string;
  image: string | null;
  stock: number;
  /** "public" sold on its own, "boxOnly" only inside boxes, "internal" packing material, "hidden" */
  shelf: "public" | "boxOnly" | "internal" | "hidden";
  soldAlone: boolean;
  /** Showing boxes/sets this item goes into, fewest packs first. */
  boxes: RestockBox[];
  /** When it dropped below what is needed (null = no record, e.g. never stocked). */
  outSince: Date | null;
  usedLast30: number;
  waiting: number;
};

export async function restockReport(db: DB) {
  const all = await db
    .select({ id: products.id, name: sql<string>`coalesce(${products.adminName}, ${products.name})`, kind: products.kind, stock: products.stock, visibility: products.visibility, boxOnly: products.boxOnly, images: products.images })
    .from(products);
  const liveBoxes = new Map(all.filter((p) => p.kind === "bundle" && p.visibility === "public").map((p) => [p.id, p]));
  const comps = liveBoxes.size
    ? await db.select().from(bundleItems).where(inArray(bundleItems.bundleId, [...liveBoxes.keys()]))
    : [];

  const soldOut: RestockItem[] = [];
  const low: RestockItem[] = [];
  /** Units below which the item stops something (for "out since"). */
  const threshold = new Map<number, number>();

  for (const p of all) {
    if (p.kind !== "single" || p.stock == null) continue;
    const stock = Math.max(0, p.stock);
    const soldAlone = p.visibility === "public" && !p.boxOnly;
    const boxes = comps
      .filter((c) => c.productId === p.id)
      .map((c) => ({ id: c.bundleId, name: liveBoxes.get(c.bundleId)!.name, need: c.qty, canPack: Math.floor(stock / c.qty) }))
      .sort((a, b) => a.canPack - b.canPack || a.name.localeCompare(b.name));
    if (!soldAlone && boxes.length === 0) continue; // nobody can buy it anyway
    const blocked = boxes.filter((b) => b.canPack === 0);
    const item = {
      id: p.id,
      name: p.name,
      image: p.images[0] ?? null,
      stock,
      shelf: (p.visibility === "public" ? (p.boxOnly ? "boxOnly" : "public") : p.visibility) as RestockItem["shelf"],
      soldAlone,
      boxes,
      outSince: null,
      usedLast30: 0,
      waiting: 0,
    };
    if (blocked.length || (soldAlone && stock === 0)) {
      soldOut.push(item);
      threshold.set(p.id, Math.max(1, ...blocked.map((b) => b.need)));
    } else if ((soldAlone && stock <= LOW_UNITS) || boxes.some((b) => b.canPack <= LOW_PACKS)) {
      low.push(item);
    }
  }

  const ids = [...soldOut, ...low].map((i) => i.id);
  if (ids.length) {
    const since = new Date(Date.now() - 30 * 864e5);
    const [moves, used, waits] = await Promise.all([
      soldOut.length
        ? db
            .select({ productId: stockMovements.productId, balance: stockMovements.balanceAfter, at: stockMovements.createdAt })
            .from(stockMovements)
            .where(inArray(stockMovements.productId, soldOut.map((i) => i.id)))
            .orderBy(asc(stockMovements.createdAt), asc(stockMovements.id))
        : [],
      db
        .select({ productId: stockMovements.productId, n: sql<number>`sum(-${stockMovements.delta})`.mapWith(Number) })
        .from(stockMovements)
        .where(and(inArray(stockMovements.productId, ids), eq(stockMovements.reason, "order"), gte(stockMovements.createdAt, since)))
        .groupBy(stockMovements.productId),
      // People waiting for a restock mail on the item itself or on a box it is in.
      db
        .select({ productId: stockAlerts.productId, email: stockAlerts.email })
        .from(stockAlerts)
        .where(eq(stockAlerts.status, "waiting")),
    ]);
    // Out since = the first ledger row after the last one that still had enough.
    for (const i of soldOut) {
      const t = threshold.get(i.id)!;
      const mine = moves.filter((m) => m.productId === i.id);
      let lastOk = -1;
      mine.forEach((m, k) => {
        if (m.balance >= t) lastOk = k;
      });
      i.outSince = mine[lastOk + 1]?.at ?? null;
    }
    const usedBy = new Map(used.map((u) => [u.productId, u.n]));
    for (const i of [...soldOut, ...low]) {
      i.usedLast30 = usedBy.get(i.id) ?? 0;
      const watch = new Set([i.id, ...i.boxes.map((b) => b.id)]);
      i.waiting = new Set(waits.filter((w) => watch.has(w.productId)).map((w) => w.email.toLowerCase())).size;
    }
  }

  // Most urgent first: stops the most boxes, then most people waiting, then out the longest.
  const stops = (i: RestockItem) => i.boxes.filter((b) => b.canPack === 0).length + (i.soldAlone && i.stock === 0 ? 1 : 0);
  soldOut.sort((a, b) => stops(b) - stops(a) || b.waiting - a.waiting || (a.outSince?.getTime() ?? 0) - (b.outSince?.getTime() ?? 0));
  low.sort((a, b) => Math.min(...a.boxes.map((x) => x.canPack), a.stock) - Math.min(...b.boxes.map((x) => x.canPack), b.stock) || b.usedLast30 - a.usedLast30);

  const boxesOut = new Set(soldOut.flatMap((i) => i.boxes.filter((b) => b.canPack === 0).map((b) => b.id))).size;
  return { soldOut, low, boxesOut };
}
