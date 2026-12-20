import type { MetadataRoute } from "next";
import { db } from "@/db";
import { gitaPath } from "@/lib/scripture";
import { listStoreProducts } from "@/server/catalog";
import { gitaChapters, gitaSitemapRefs } from "@/server/scripture/reader";
import { getSettings } from "@/server/settings";

// Reads the catalogue at request time (no database at build time).
export const dynamic = "force-dynamic";

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "https://vedicvisa.com").replace(/\/$/, "");

/** Store pages, public products and the Gita reader (chapters + verses whose Sanskrit is checked). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const url = (path: string) => `${SITE}${path}`;
  const [settings, products, chapters, verses] = await Promise.all([
    getSettings(db).catch(() => null),
    listStoreProducts(db).catch(() => []),
    gitaChapters(db).catch(() => []),
    gitaSitemapRefs(db).catch(() => []),
  ]);
  // /deals is a 404 while Admin → Settings "Show Offers and Discounts" is off; unreadable settings count as off.
  const deals = settings && settings.promotions !== false ? ["/deals"] : [];
  const pages = ["/", "/shop", "/new", ...deals, "/about", "/contact", "/shipping", "/track", "/scriptures", gitaPath()].map((p) => ({ url: url(p) }));
  return [
    ...pages,
    ...products.map((p) => ({ url: url(`/p/${p.slug}`) })),
    ...chapters.map((c) => ({ url: url(gitaPath(c.number)) })),
    ...verses.map((v) => ({ url: url(gitaPath(v.chapter, v.verse)) })),
  ];
}
