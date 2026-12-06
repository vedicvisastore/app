/**
 * The store helper (default name "Mitra", the Rigvedic god of friendship and the morning sun): no AI. A scripted chat that recommends gifts from the real catalogue by rules,
 * searches with the forgiving store search, and routes order problems to tracking or a support ticket.
 * This file is pure (shared by the chat in the browser and the server).
 */

export const WHO = ["me", "elder", "friend", "kids", "special"] as const;
export const MOMENT = ["daily", "festival", "celebration", "home", "anytime"] as const;
export const LOVE = ["japa", "shringar", "decor", "reading", "surprise"] as const;
export const BUDGET = ["u300", "u700", "u1500", "above", "any"] as const;
export type Who = (typeof WHO)[number];
export type Moment = (typeof MOMENT)[number];
export type Love = (typeof LOVE)[number];
export type Budget = (typeof BUDGET)[number];
export type GiftAnswers = { who: Who; moment: Moment; love: Love; budget: Budget };

/** Budget bands in paise, [min, max). */
export const BUDGET_RANGE: Record<Budget, [number, number]> = {
  u300: [0, 30000],
  u700: [30000, 70000],
  u1500: [70000, 150000],
  above: [150000, Infinity],
  any: [0, Infinity],
};

/** Why a product was picked (the chat turns these into editable sentences). */
export type Reason = "box" | "match" | "popular" | "offer" | "budget" | "over" | "under" | "none";

export type Intent = "track" | "damaged" | "payment" | "late" | "change" | "shipping" | "human";

/**
 * What a typed message is about, in English or Hinglish. Order problems win over product words
 * ("mala toot gayi" is a damaged item, not a mala search). null = treat it as a product search.
 */
export function intentOf(text: string): Intent | null {
  const t = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ")} `;
  const has = (re: RegExp) => re.test(t);
  if (has(/ (damag\w*|broken|break|toot\w*|tut\w*|crack\w*|missing|wrong item|galat|defect\w*|kharab) /)) return "damaged";
  if (has(/ (refund\w*|payment|paid|pay|money|paisa|paise|deduct\w*|kat gay\w*|kata|upi|transaction|failed) /)) return "payment";
  if (has(/ (cancel\w*|change (my |the )?(order|address)|(order|address) (change|badal\w*)|return\w*|exchange|wapas|badal\w*) /)) return "change";
  if (has(/ (late|delay\w*|not (yet )?(arrived|received|delivered)|nahi (aaya|aya|mila)|abhi tak) /)) return "late";
  if (has(/ (track\w*|where (is )?my|order status|status of|kab (aayega|aaega|ayega|milega|tak)|kahan|kaha hai|shipped) /) || /\bvv-?[a-z0-9]{6}\b/i.test(text))
    return "track";
  if (has(/ (shipping|delivery|deliver|ship|courier|india post|how long|kitne din|cod|cash on delivery|pincode) /)) return "shipping";
  if (has(/ (human|person|agent|someone|call|phone|contact|complain\w*|support|baat|talk) /)) return "human";
  return null;
}

/** An order number typed in a message ("VV-ZCS8N7" / "vvzcs8n7"), normalised. */
export function orderNumberIn(text: string) {
  const m = text.match(/\bvv-?([a-z0-9]{6})\b/i);
  return m ? `VV-${m[1].toUpperCase()}` : null;
}

const RS = String.raw`(?:rs\.?|₹|inr|rupees?)?\s*`;
const NUM = String.raw`(\d[\d,]*)`;
const rupees = (s: string) => Number(s.replace(/,/g, "")) * 100;

/**
 * A price limit typed in a message, in paise: "under 500", "500 ke andar", "₹300 tak", "between 300 and 700",
 * "300-700", "around 1000". Returns the band and the message without it (so the rest can be searched).
 */
export function budgetIn(text: string): { min: number; max: number; rest: string } | null {
  const t = text.toLowerCase();
  const tries: [RegExp, (m: RegExpMatchArray) => [number, number]][] = [
    [new RegExp(String.raw`(?:between\s*)?${RS}${NUM}\s*(?:-|–|to|se|and)\s*${RS}${NUM}`), (m) => [rupees(m[1]), rupees(m[2])]],
    [new RegExp(String.raw`(?:under|below|less than|within|upto|up to|max(?:imum)?|budget(?: of| is)?)\s*${RS}${NUM}`), (m) => [0, rupees(m[1])]],
    [new RegExp(String.raw`${RS}${NUM}\s*(?:ke andar|ke under|tak|se kam|or less|max)`), (m) => [0, rupees(m[1])]],
    [new RegExp(String.raw`(?:around|about|approx\w*|lagbhag)\s*${RS}${NUM}`), (m) => [Math.round(rupees(m[1]) * 0.7), Math.round(rupees(m[1]) * 1.2)]],
  ];
  for (const [re, band] of tries) {
    const m = t.match(re);
    if (!m) continue;
    const [a, b] = band(m);
    if (!b || b < 1000) continue; // under ₹10 is not a budget
    return { min: Math.min(a, b), max: Math.max(a, b), rest: (t.slice(0, m.index) + " " + t.slice(m.index! + m[0].length)).replace(/\s+/g, " ").trim() };
  }
  return null;
}

/** Ticket topics the chat can open (same keys as support tickets). */
export const PROBLEM_TOPIC: Record<"damaged" | "payment" | "late" | "change" | "other", "damaged" | "payment" | "order" | "other"> = {
  damaged: "damaged",
  payment: "payment",
  late: "order",
  change: "order",
  other: "other",
};
