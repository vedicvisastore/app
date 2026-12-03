/**
 * SKUs are made from the product name: "VV-" + the first word (4 letters) + up to three more words (3 letters
 * each); numbers and one- or two-letter words (sizes, variants like "B" or "2P") are kept whole, small words
 * (of, and, for…) are left out. A clash gets -2, -3… The URL (slug) is the product's real key; the SKU is a
 * short code for people (labels, search, Excel).
 *   "Tulsi Kanthi Mala" → VV-TULS-KAN-MAL · "Poster Set Of 5" → VV-POST-SET-5 · "Japa Bag A" → VV-JAPA-BAG-A
 */
const SMALL = new Set(["of", "the", "and", "for", "with", "in", "on", "to", "by", "an", "ka", "ki", "ke", "se"]);

export function skuBase(name: string): string {
  const words = name
    .normalize("NFKD")
    .replace(/[^\x00-\x7F]/g, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((w) => w && !SMALL.has(w.toLowerCase()));
  const parts = words.slice(0, 4).map((w, i) => (/\d/.test(w) || w.length <= 2 ? w.slice(0, 4) : w.slice(0, i === 0 ? 4 : 3)));
  return `VV-${parts.join("-") || "ITEM"}`;
}

/** A SKU for this name that `taken` doesn't have yet (and is then added to it). */
export function uniqueSku(name: string, taken: Set<string>): string {
  const base = skuBase(name);
  let s = base;
  for (let i = 2; taken.has(s); i++) s = `${base}-${i}`;
  taken.add(s);
  return s;
}

/** How a typed SKU is stored. */
export const normSku = (s: string) => s.trim().toUpperCase().replace(/\s+/g, "-");
export const SKU_RE = /^[A-Z0-9][A-Z0-9\-_.]{1,39}$/;
