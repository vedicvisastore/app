/**
 * Catalogue upload (Admin → Excel): rows matched by URL (slug). Known URL → update only the filled cells; new URL →
 * create. No URL: an old file's SKU, then the URL the name would get, are tried; otherwise it is a new product with
 * a URL from the name. SKU is optional and made from the name for new products (src/lib/sku.ts).
 * Never deletes. First a check (plan) shows every change and every problem; nothing is written until the owner
 * applies, and a file with problems can't be applied. Applying runs in one transaction.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { bundleItems, categories, products, type Product, type Visibility } from "@/db/schema";
import { shelfOf } from "@/lib/shelf";
import { COLUMNS, LEGACY_COLUMNS, VISIBILITY_LABEL, VISIBILITY_VALUE, type ColKey, type RawRow, type SheetName } from "@/lib/catalogue-sheet";
import { faqsToText, parseFaqs, type Faq } from "@/lib/rich-text";
import { parseVideo, VIDEO_LIMIT } from "@/lib/video-embed";
import { MAX_COST, refreshBoxCosts } from "./box-cost";
import { normSku, SKU_RE, uniqueSku } from "@/lib/sku";
import { inr, slugify } from "@/lib/utils";
import { setStock } from "./stock";

export type FieldChange = { field: string; from: string; to: string };
export type PlanRow = { sheet: SheetName; row: number; url: string; sku: string; name: string; action: "create" | "update" | "same" | "error"; changes: FieldChange[]; errors: string[] };
export type ImportPlan = { rows: PlanRow[]; counts: { create: number; update: number; same: number; error: number }; newCategories: string[]; applied: boolean };

type Patch = Partial<{
  name: string;
  adminName: string | null;
  bundleGroup: string | null;
  category: string | null;
  tagline: string | null;
  description: string | null;
  story: string | null;
  faqs: Faq[];
  price: number;
  mrp: number | null;
  /** PoP and POC; Your cost (products.cost) is worked out from them by refreshBoxCosts. */
  originalCost: number;
  otherCost: number;
  legacyCost: number;
  stock: number | null;
  visibility: "public" | "boxonly" | "hidden" | "internal";
  pinRank: number | null;
  boost: number;
  featured: boolean;
  comingSoon: boolean;
  boxOnly: boolean;
  launchAt: Date | null;
  images: string[];
  videos: string[];
  sku: string;
  contents: { url: string; qty: number }[];
}>;

const ALL_COLUMNS = [...COLUMNS, ...LEGACY_COLUMNS];
const LABEL = Object.fromEntries(ALL_COLUMNS.map((c) => [c.key, c.header])) as Record<ColKey, string>;
const IST = 5.5 * 3600_000;

type Bad = { error: string };
const bad = (error: string): Bad => ({ error });
const isBad = (v: unknown): v is Bad => !!v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date) && "error" in v;
/** A URL cell: "tulsi-mala", "/p/tulsi-mala" or a full link. */
const normUrl = (s: string) => slugify(decodeURIComponent(s.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").split("/p/").pop()!.split("/").pop() ?? ""));
const isDash = (s: string) => /^[-–—]$/.test(s.trim());

function money(s: string): number | Bad {
  const t = s.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return bad(`“${s}” is not an amount in rupees`);
  return Math.round(parseFloat(t) * 100);
}
/** A cost cell (PoP, POC, old Cost): an amount up to ₹1 crore. */
function costMoney(s: string): number | Bad {
  const v = money(s);
  return !isBad(v) && v > MAX_COST ? bad("is more than ₹1 crore") : v;
}
function int(s: string, min: number, max: number): number | Bad {
  const t = s.replace(/,/g, "").trim();
  if (!/^-?\d+$/.test(t)) return bad(`“${s}” is not a whole number`);
  const n = parseInt(t, 10);
  return n < min || n > max ? bad(`${n} is outside ${min} to ${max}`) : n;
}
function yesno(s: string): boolean | Bad {
  const t = s.trim().toLowerCase();
  if (["yes", "y", "true", "1", "haan"].includes(t)) return true;
  if (["no", "n", "false", "0", "nahi"].includes(t)) return false;
  return bad(`“${s}” should be Yes or No`);
}
function istDate(s: string): Date | Bad {
  const t = s.trim();
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(t);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0)) - IST);
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? bad(`“${s}” is not a date like 2026-12-25 10:00`) : d;
}
const showDate = (d: Date | null) => (d ? new Date(d.getTime() + IST).toISOString().slice(0, 16).replace("T", " ") : "");
const safeUrl = (u: string) => /^https:\/\/[^\s"'<>]+$/.test(u) || /^\/(?!\/)[\w\-./]+$/.test(u);

export async function importCatalogue(db: DB, rows: RawRow[], opts: { apply: boolean; userId: number }): Promise<ImportPlan> {
  const [all, cats, comps] = await Promise.all([
    db.select().from(products),
    db.select().from(categories),
    db.select({ bundleId: bundleItems.bundleId, productId: bundleItems.productId, qty: bundleItems.qty }).from(bundleItems),
  ]);
  const bySku = new Map(all.map((p) => [p.sku.toUpperCase(), p]));
  const bySlug = new Map(all.map((p) => [p.slug, p]));
  const slugById = new Map(all.map((p) => [p.id, p.slug]));
  const catById = new Map(cats.map((c) => [c.id, c.name]));
  const catByName = new Map(cats.map((c) => [c.name.toLowerCase(), c]));
  const newCategories = new Set<string>();

  // 1st pass: which product each row is (its URL) and its SKU, so boxes can list items this file creates.
  const usedSkus = new Set(all.map((p) => p.sku.toUpperCase()));
  const seen = new Set<string>();
  const keyed = rows.map((r) => {
    const c = r.cells;
    const errors: string[] = [];
    const url = normUrl(c.url ?? "");
    const typedSku = normSku(c.sku ?? "");
    const name = c.name?.trim() ?? "";
    if (c.url?.trim() && !url) errors.push(`URL “${c.url}” has no letters or numbers`);
    const existing = url ? bySlug.get(url) : (typedSku && bySku.get(typedSku)) || (name ? bySlug.get(slugify(name)) : undefined);
    const key = existing?.slug ?? (url || slugify(name));
    if (!existing && !key && !errors.length) errors.push("Give a URL or a name");
    if (key && seen.has(key)) errors.push(`/p/${key} appears more than once in the file`);
    if (key) seen.add(key);
    let sku = existing?.sku ?? "";
    if (typedSku && typedSku !== existing?.sku.toUpperCase()) {
      if (!SKU_RE.test(typedSku)) errors.push(`SKU “${c.sku}” should be 2 to 40 letters, numbers or dashes`);
      else if (usedSkus.has(typedSku)) errors.push(`SKU ${typedSku} is already used by another product`);
      else {
        usedSkus.add(typedSku);
        sku = typedSku;
      }
    } else if (!existing && name) sku = uniqueSku(name, usedSkus);
    return { r, errors, existing, key, sku };
  });
  const fileKeys = new Set(keyed.filter((k) => !k.existing && k.key).map((k) => k.key));
  /** URLs of boxes (in the store or new on this file's Boxes sheet): a box can only hold single items. */
  const boxKeys = new Set([...all.filter((p) => p.kind === "bundle").map((p) => p.slug), ...keyed.filter((k) => !k.existing && k.key && k.r.sheet === "Boxes").map((k) => k.key)]);
  const keyBySku = new Map(keyed.filter((k) => !k.existing && k.sku).map((k) => [k.sku, k.key]));
  /** A contents line's item (URL or SKU) → its URL, or undefined. */
  const itemKey = (s: string) => {
    const u = normUrl(s);
    if (bySlug.has(u) || fileKeys.has(u)) return u;
    const k = normSku(s);
    return bySku.get(k)?.slug ?? keyBySku.get(k);
  };

  const plans: (PlanRow & { patch: Patch; existing?: Product })[] = [];

  for (const { r, errors, existing, key, sku } of keyed) {
    const c = r.cells;
    const name = c.name?.trim() || existing?.name || "";
    if (existing && (existing.kind === "bundle") !== (r.sheet === "Boxes")) errors.push(existing.kind === "bundle" ? `/p/${key} is a box: put it on the Boxes sheet` : `/p/${key} is a single product: put it on the Products sheet`);

    const patch: Patch = {};
    const take = (key: ColKey, fn: (v: string) => unknown) => {
      const raw = c[key];
      if (raw === undefined || raw.trim() === "") return;
      const col = ALL_COLUMNS.find((x) => x.key === key)!;
      if (col.readOnly?.includes(r.sheet)) return;
      if (isDash(raw)) {
        if (col.clearable) (patch as Record<string, unknown>)[key] = key === "faqs" || key === "videos" ? [] : null;
        else errors.push(`${LABEL[key]} can't be cleared with a dash`);
        return;
      }
      const v = fn(raw.trim());
      if (isBad(v)) errors.push(`${LABEL[key]}: ${v.error}`);
      else (patch as Record<string, unknown>)[key] = v;
    };
    take("name", (v) => v.slice(0, 120));
    take("adminName", (v) => v.slice(0, 120));
    if (r.sheet === "Boxes") take("group", (v) => v.slice(0, 60));
    take("category", (v) => v.slice(0, 60));
    take("tagline", (v) => v.slice(0, 140));
    take("description", (v) => (v.length > 5000 ? bad("is longer than 5,000 characters") : v));
    take("story", (v) => (v.length > 6000 ? bad("is longer than 6,000 characters") : v));
    take("faqs", (v) => {
      const r = parseFaqs(v);
      return "error" in r ? bad(r.error) : r.faqs;
    });
    take("price", money);
    take("mrp", money);
    take("originalCost", costMoney);
    take("otherCost", costMoney);
    take("legacyCost", costMoney);
    // Old files have one "Cost" column = the whole cost: keep Your Cost as the file says (PoP = Cost − POC).
    if (patch.legacyCost !== undefined) {
      if (patch.originalCost === undefined) {
        const poc = patch.otherCost ?? existing?.otherCost ?? 0;
        if (patch.legacyCost < poc) errors.push(`Cost: ${inr(patch.legacyCost)} is less than Other Costs (${inr(poc)}). Use the Original Price and Other Costs columns`);
        else patch.originalCost = patch.legacyCost - poc;
      }
      delete patch.legacyCost;
    }
    take("stock", (v) => int(v, 0, 1_000_000));
    take("visibility", (v) => VISIBILITY_VALUE[v.toLowerCase()] ?? bad(`“${v}” should be In store, Only in boxes, Hidden or Packing`));
    take("pinRank", (v) => int(v, 1, 999));
    take("boost", (v) => int(v, -1000, 1000));
    take("featured", yesno);
    take("comingSoon", yesno);
    take("launchAt", istDate);
    take("photos", (v) => {
      const list = v.split(/[\n|,]+/).map((s) => s.trim()).filter(Boolean);
      const wrong = list.find((u) => !safeUrl(u));
      return wrong ? bad(`“${wrong}” is not a photo link (https://…)`) : list.slice(0, 24);
    });
    take("videos", (v) => {
      const list = v.split(/[\n|,\s]+/).map((s) => s.trim()).filter(Boolean);
      const wrong = list.find((u) => !parseVideo(u));
      if (wrong) return bad(`“${wrong}” is not an Instagram or YouTube video link`);
      return list.length > VIDEO_LIMIT ? bad(`at most ${VIDEO_LIMIT} videos`) : list.map((u) => parseVideo(u)!.url);
    });
    if (r.sheet === "Boxes")
      take("contents", (v) => {
        const items: { url: string; qty: number }[] = [];
        for (const line of v.split(/[\n;]+/).map((s) => s.trim()).filter(Boolean)) {
          const m = /^(.+?)(?:\s*[x×*]\s*(\d+))?$/i.exec(line);
          const raw = m?.[1]?.trim() ?? "";
          const qty = m?.[2] ? parseInt(m[2], 10) : 1;
          if (!raw) continue;
          const u = itemKey(raw);
          if (!u) return bad(`item ${raw} is not in the store or this file`);
          if (u === key) return bad("a box can't contain itself");
          if (boxKeys.has(u)) return bad(`a box can't contain another box (${raw})`);
          if (qty < 1 || qty > 50) return bad(`quantity for ${raw} should be 1 to 50`);
          const same = items.find((i) => i.url === u);
          if (same) same.qty += qty;
          else items.push({ url: u, qty });
        }
        return items.length ? items : bad("no items listed");
      });
    // "Only in boxes" is stored as In store + boxOnly; any other choice on a single clears boxOnly.
    if (patch.visibility === "boxonly") {
      if (r.sheet === "Boxes") errors.push("Visibility: a box can't be Only in boxes");
      else {
        patch.visibility = "public";
        patch.boxOnly = true;
      }
    } else if (patch.visibility !== undefined && r.sheet === "Products") patch.boxOnly = false;
    // Rename the group key used by the patch
    if ("group" in patch) {
      patch.bundleGroup = (patch as { group?: string | null }).group ?? null;
      delete (patch as { group?: unknown }).group;
    }

    if (!existing) {
      if (!c.name?.trim()) errors.push("Name is needed for a new product");
      if (patch.price === undefined) errors.push("Price is needed for a new product");
    }
    if (patch.category && !catByName.has(patch.category.toLowerCase())) newCategories.add(patch.category);

    // What actually changes, in words.
    const changes: FieldChange[] = [];
    const cmp = (field: string, from: string, to: string) => from !== to && changes.push({ field, from, to });
    const p = existing;
    if (patch.name !== undefined) cmp("Name", p?.name ?? "", patch.name);
    if (sku && sku !== (p?.sku ?? "")) {
      patch.sku = sku;
      cmp("SKU", p?.sku ?? "", sku);
    }
    if (patch.adminName !== undefined) cmp("Admin name", p?.adminName ?? "", patch.adminName ?? "");
    if (patch.bundleGroup !== undefined) cmp("Box group", p?.bundleGroup ?? "", patch.bundleGroup ?? "");
    if (patch.category !== undefined) cmp("Category", p?.categoryId ? (catById.get(p.categoryId) ?? "") : "", patch.category ?? "");
    if (patch.tagline !== undefined) cmp("Tagline", p?.tagline ?? "", patch.tagline ?? "");
    if (patch.description !== undefined) cmp("Description", p?.description ?? "", patch.description ?? "");
    if (patch.story !== undefined) cmp("Story", p?.story ?? "", patch.story ?? "");
    if (patch.faqs !== undefined) cmp("FAQs", faqsToText(p?.faqs), faqsToText(patch.faqs));
    if (patch.price !== undefined) cmp("Price", p ? inr(p.price) : "", inr(patch.price));
    if (patch.mrp !== undefined) cmp("MRP", p?.mrp != null ? inr(p.mrp) : "", patch.mrp != null ? inr(patch.mrp) : "");
    if (patch.originalCost !== undefined) cmp("Original Price (PoP)", p ? inr(p.originalCost) : "", inr(patch.originalCost));
    if (patch.otherCost !== undefined) cmp("Other Costs (POC)", p ? inr(p.otherCost) : "", inr(patch.otherCost));
    if (patch.stock !== undefined) cmp("Stock", p?.stock != null ? String(p.stock) : p ? "not tracked" : "", patch.stock != null ? String(patch.stock) : "not tracked");
    if (patch.visibility !== undefined) cmp("Visibility", p ? VISIBILITY_LABEL[shelfOf(p)] : "", VISIBILITY_LABEL[shelfOf({ visibility: patch.visibility as Visibility, boxOnly: !!patch.boxOnly })]);
    if (patch.pinRank !== undefined) cmp("Pin position", p?.pinRank != null ? String(p.pinRank) : "", patch.pinRank != null ? String(patch.pinRank) : "");
    if (patch.boost !== undefined) cmp("Trending boost", p ? String(p.boost) : "", String(patch.boost));
    if (patch.featured !== undefined) cmp("Featured", p ? (p.featured ? "Yes" : "No") : "", patch.featured ? "Yes" : "No");
    if (patch.comingSoon !== undefined) cmp("Launching soon", p ? (p.comingSoon ? "Yes" : "No") : "", patch.comingSoon ? "Yes" : "No");
    if (patch.launchAt !== undefined) cmp("Launch date", showDate(p?.launchAt ?? null), showDate(patch.launchAt));
    if (patch.images !== undefined || (patch as { photos?: string[] }).photos !== undefined) {
      patch.images = (patch as { photos?: string[] }).photos ?? patch.images;
      delete (patch as { photos?: unknown }).photos;
      const before = p?.images ?? [];
      if (JSON.stringify(before) !== JSON.stringify(patch.images)) cmp("Photos", `${before.length} photos`, `${patch.images!.length} photos`);
    }
    if (patch.videos !== undefined) cmp("Videos", (p?.videos ?? []).join(", "), patch.videos.join(", "));
    if (patch.contents !== undefined) {
      const before = p ? comps.filter((x) => x.bundleId === p.id).map((x) => `${slugById.get(x.productId)} x ${x.qty}`).sort().join(", ") : "";
      const after = patch.contents.map((x) => `${x.url} x ${x.qty}`).sort().join(", ");
      cmp("Contents", before, after);
    }

    const action: PlanRow["action"] = errors.length ? "error" : !existing ? "create" : changes.length ? "update" : "same";
    plans.push({ sheet: r.sheet, row: r.row, url: key, sku, name, action, changes, errors, patch, existing });
  }

  const counts = { create: 0, update: 0, same: 0, error: 0 };
  for (const p of plans) counts[p.action]++;
  const result: ImportPlan = { rows: plans.map(({ patch: _p, existing: _e, ...rest }) => rest), counts, newCategories: [...newCategories], applied: false };
  if (!opts.apply || counts.error > 0 || counts.create + counts.update === 0) return result;

  // ── Apply, all or nothing ──
  await db.transaction(async (tx) => {
    const catId = new Map(cats.map((c) => [c.name.toLowerCase(), c.id]));
    const ensureCat = async (name: string | null | undefined) => {
      if (!name) return null;
      const key = name.toLowerCase();
      if (catId.has(key)) return catId.get(key)!;
      let slug = slugify(name) || "category";
      for (let i = 2; (await tx.select({ id: categories.id }).from(categories).where(eq(categories.slug, slug)).limit(1)).length; i++) slug = `${slugify(name)}-${i}`;
      const [row] = await tx.insert(categories).values({ name, slug }).returning();
      catId.set(key, row.id);
      return row.id;
    };
    const idByUrl = new Map(all.map((p) => [p.slug, p.id]));
    const costChanged = new Set<number>();
    /** Boxes whose own POC changed (their PoP follows the contents). */
    const boxCostChanged = new Set<number>();
    const contentsChanged = new Set<number>();

    const fields = async (patch: Patch) => {
      const f: Partial<typeof products.$inferInsert> = {};
      if (patch.name !== undefined) f.name = patch.name;
      if (patch.sku !== undefined) f.sku = patch.sku;
      if (patch.adminName !== undefined) f.adminName = patch.adminName && patch.adminName !== patch.name ? patch.adminName : null;
      if (patch.bundleGroup !== undefined) f.bundleGroup = patch.bundleGroup;
      if (patch.category !== undefined) f.categoryId = await ensureCat(patch.category);
      if (patch.tagline !== undefined) f.tagline = patch.tagline;
      if (patch.description !== undefined) f.description = patch.description;
      if (patch.story !== undefined) f.story = patch.story;
      if (patch.faqs !== undefined) f.faqs = patch.faqs;
      if (patch.price !== undefined) f.price = patch.price;
      if (patch.mrp !== undefined) f.mrp = patch.mrp;
      if (patch.originalCost !== undefined) f.originalCost = patch.originalCost;
      if (patch.otherCost !== undefined) f.otherCost = patch.otherCost;
      if (patch.visibility !== undefined) f.visibility = patch.visibility as Visibility;
      if (patch.pinRank !== undefined) f.pinRank = patch.pinRank;
      if (patch.boost !== undefined) f.boost = patch.boost;
      if (patch.featured !== undefined) f.featured = patch.featured;
      if (patch.comingSoon !== undefined) f.comingSoon = patch.comingSoon;
      if (patch.boxOnly !== undefined) f.boxOnly = patch.boxOnly;
      if (patch.launchAt !== undefined) f.launchAt = patch.launchAt;
      if (patch.images !== undefined) f.images = patch.images;
      if (patch.videos !== undefined) f.videos = patch.videos;
      return f;
    };

    // 1. New products first (boxes may list them), then updates.
    for (const p of plans.filter((x) => x.action === "create")) {
      const f = await fields(p.patch);
      const [row] = await tx
        .insert(products)
        .values({ ...f, sku: p.sku, name: p.patch.name!, price: p.patch.price!, slug: p.url, kind: p.sheet === "Boxes" ? "bundle" : "single", visibility: (p.patch.visibility as Visibility | undefined) ?? "hidden", stock: null })
        .returning({ id: products.id });
      idByUrl.set(p.url, row.id);
      if (p.patch.originalCost !== undefined || p.patch.otherCost !== undefined) (p.sheet === "Boxes" ? boxCostChanged : costChanged).add(row.id);
    }
    for (const p of plans.filter((x) => x.action === "update")) {
      const f = await fields(p.patch);
      if (Object.keys(f).length) await tx.update(products).set({ ...f, updatedAt: new Date() }).where(eq(products.id, p.existing!.id));
      if ((p.patch.originalCost ?? p.existing!.originalCost) !== p.existing!.originalCost || (p.patch.otherCost ?? p.existing!.otherCost) !== p.existing!.otherCost) (p.existing!.kind === "bundle" ? boxCostChanged : costChanged).add(p.existing!.id);
    }
    // 2. Box contents (replace the list when given).
    for (const p of plans.filter((x) => (x.action === "create" || x.action === "update") && x.patch.contents)) {
      const id = idByUrl.get(p.url)!;
      await tx.delete(bundleItems).where(eq(bundleItems.bundleId, id));
      await tx.insert(bundleItems).values(p.patch.contents!.map((it) => ({ bundleId: id, productId: idByUrl.get(it.url)!, qty: it.qty })));
      contentsChanged.add(id);
    }
    // 3. Stock counts, through the ledger.
    for (const p of plans.filter((x) => (x.action === "create" || x.action === "update") && x.patch.stock !== undefined)) {
      await setStock(tx, idByUrl.get(p.url)!, p.patch.stock ?? null, opts.userId, "Stock count set from Excel");
    }
    // 4. Your cost = PoP + POC for changed items; boxes whose contents, own POC or item costs changed are worked out again.
    await refreshBoxCosts(tx, { itemIds: [...costChanged], boxIds: [...contentsChanged, ...boxCostChanged] });
  });
  return { ...result, applied: true };
}
