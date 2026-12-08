/**
 * "Is this file still used anywhere?" before a photo file is deleted from storage. Duplicated products, past order
 * lines, custom pages, reviews, settings (banner slides etc.) and the site config (visual editor pictures, logo) can
 * all point at the same file. If anything can't be checked, the file counts as used (never delete by mistake).
 */
import { inArray, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { festivals, orderItems, productReviews, products, settings } from "@/db/schema";
import { getSiteConfig } from "./site-config";
import { deleteMedia } from "./storage";

/** The URLs from `urls` that nothing points at any more. */
export async function unusedFiles(db: DB, urls: string[]): Promise<string[]> {
  const list = [...new Set(urls.filter(Boolean))];
  if (!list.length) return [];
  try {
    const arr = sql`array[${sql.join(list.map((u) => sql`${u}`), sql`, `)}]`;
    const [reviews, prods, pages, ordered, sets, site] = await Promise.all([
      db.select({ images: productReviews.images }).from(productReviews).where(sql`${productReviews.images} ?| ${arr}`),
      db.select({ images: products.images }).from(products).where(sql`${products.images} ?| ${arr}`),
      db.select({ image: festivals.image }).from(festivals).where(inArray(festivals.image, list)),
      db.select({ image: orderItems.image }).from(orderItems).where(inArray(orderItems.image, list)),
      db.select({ value: settings.value }).from(settings),
      getSiteConfig(),
    ]);
    const used = new Set<string>([...reviews.flatMap((r) => r.images), ...prods.flatMap((p) => p.images), ...pages.map((x) => x.image ?? ""), ...ordered.map((x) => x.image ?? "")]);
    // Settings and site config are free-form JSON: a plain text search for the URL is enough.
    const text = JSON.stringify(sets.map((s) => s.value)) + JSON.stringify(site);
    return list.filter((u) => !used.has(u) && !text.includes(u));
  } catch (e) {
    console.warn("media usage check failed; keeping files", e);
    return [];
  }
}

/** Deletes the files of `urls` that nothing uses any more. Never throws. */
export async function deleteUnusedFiles(db: DB, urls: string[]) {
  const gone = await unusedFiles(db, urls);
  await Promise.allSettled(gone.map(deleteMedia));
}
