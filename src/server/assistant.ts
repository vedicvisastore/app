/**
 * Gift picks and typed searches for the store helper. Rules over the cached catalogue, no AI:
 * only things a shopper can buy right now, prices are the live store prices.
 */
import { BUDGET_RANGE, budgetIn, type GiftAnswers, type Reason } from "@/lib/assistant";
import { searchProducts, searchScore } from "@/lib/search";
import type { CardProduct } from "./catalog";

/** Words that describe each taste or moment (matched with the forgiving store search). */
const TERMS = {
  // "mala" alone would also catch kanthi malas (worn as shringar), so japa words are specific.
  japa: ["japa", "jap mala", "japa mala", "japa counter", "sakshi mala", "japa bag"],
  shringar: ["shringar", "tilak", "chandan", "kanthi", "itra", "mirror", "brooch"],
  decor: ["poster", "frame", "decor", "doll", "peacock feather", "murti", "morpankh"],
  reading: ["gita", "book"],
  kids: ["kids", "game", "painting", "diy", "doll", "sticker", "keychain", "card"],
  daily: ["tilak", "chandan", "itra", "jap mala", "japa counter", "prashad"],
  home: ["poster", "frame", "doll", "murti", "peacock", "mirror", "decor"],
};

const match = (p: CardProduct, terms: string[]) => Math.min(1, Math.max(0, ...terms.map((t) => searchScore(t, p))));
const buyable = (all: CardProduct[]) => all.filter((p) => p.available !== 0 && !p.upcoming && !p.boxOnly);

export type Pick = {
  id: number;
  name: string;
  slug: string;
  image: string | null;
  price: number;
  mrp: number | null;
  itemCount: number;
  reason: Reason;
};

const toPick = (p: CardProduct, reason: Reason): Pick => ({ id: p.id, name: p.name, slug: p.slug, image: p.image, price: p.price, mrp: p.mrp, itemCount: p.itemCount, reason });

/** At most two picks from the same box group or category, so three picks aren't three near-identical malas. */
function varied<T extends { p: CardProduct }>(ranked: T[], n: number) {
  const seen = new Map<string, number>();
  const out: T[] = [];
  const rest: T[] = [];
  for (const r of ranked) {
    const k = r.p.bundleGroup ?? r.p.categoryName ?? "";
    if ((seen.get(k) ?? 0) >= 2) rest.push(r);
    else {
      seen.set(k, (seen.get(k) ?? 0) + 1);
      out.push(r);
    }
    if (out.length === n) return out;
  }
  return [...out, ...rest].slice(0, n);
}

export function recommendGifts(all: CardProduct[], a: GiftAnswers) {
  const gifting = a.who !== "me" || a.moment === "festival" || a.moment === "celebration" || a.moment === "home";
  const [min, max] = BUDGET_RANGE[a.budget];
  const scored = buyable(all).map((p) => {
    let s = 0;
    let liked = 0;
    if (a.love !== "surprise") s += 3 * (liked = match(p, TERMS[a.love]));
    if (a.who === "kids") s += 2.5 * match(p, TERMS.kids);
    // A box is a ready gift, but what they enjoy comes first: a box only gets the full lift when it matches too.
    if (gifting && p.kind === "bundle") s += a.love === "surprise" ? 1.5 : 0.6 + 0.9 * liked;
    if (!gifting && a.moment === "daily" && p.kind === "single") s += 0.5;
    if (a.moment === "daily") s += match(p, TERMS.daily);
    if (a.moment === "home") s += 1.5 * match(p, TERMS.home);
    if (a.moment === "festival" && p.kind === "bundle") s += 0.8;
    if (gifting && a.who !== "kids") {
      s += Math.min(0.8, p.price / 100000); // within the budget, a fuller gift reads better than a ₹20 sticker
      if (p.price < 10000) s -= 0.6;
      s -= 0.6 * match(p, ["kids", "game", "painting book"]); // children's games aren't for elders or a partner
    }
    s += Math.min(0.6, Math.log1p(p.score) / 8) + (p.pinned || p.featured ? 0.3 : 0) + (p.mrp && p.mrp > p.price ? 0.2 : 0);
    const inBand = p.price >= min && p.price < max;
    return { p, s, liked, inBand, off: inBand ? 0 : p.price < min ? min - p.price : p.price - max };
  });
  let ranked = scored.filter((x) => x.inBand).sort((x, y) => y.s - x.s);
  // Too little in that budget: fill with good matches close to it (every ₹500 away costs a point).
  if (ranked.length < 3) {
    const near = scored
      .filter((x) => !x.inBand && x.s > 0)
      .sort((x, y) => y.s - y.off / 50000 - (x.s - x.off / 50000))
      .slice(0, 6 - ranked.length);
    ranked = [...ranked, ...near];
  }
  const picks = varied(ranked, 6).map(({ p, liked, inBand }) => {
    const reason: Reason = !inBand
      ? p.price >= max
        ? "over"
        : "under"
      : gifting && p.kind === "bundle" && p.itemCount > 1
        ? "box"
        : liked >= 0.6
          ? "match"
          : p.trending
            ? "popular"
            : p.mrp && p.mrp > p.price
              ? "offer"
              : "budget";
    return toPick(p, reason);
  });
  return { picks };
}

/** A typed request ("tulsi mala under 500", "gift box"): forgiving search plus an optional price limit. */
export function searchForChat(all: CardProduct[], q: string) {
  const budget = budgetIn(q);
  const words = (budget ? budget.rest : q).replace(/\b(i want|i need|looking for|show me|chahiye|dikhao|please|for|some|a|an)\b/gi, " ").trim();
  let list = buyable(all);
  if (budget) list = list.filter((p) => p.price >= budget.min && p.price <= budget.max);
  const found = words.length >= 2 ? searchProducts(words, list) : [...list].sort((a, b) => b.score - a.score);
  return {
    budget: budget ? { min: budget.min, max: budget.max } : null,
    words,
    picks: found.slice(0, 6).map((p) => toPick(p, p.trending ? "popular" : p.mrp && p.mrp > p.price ? "offer" : budget ? "budget" : "none")),
  };
}
