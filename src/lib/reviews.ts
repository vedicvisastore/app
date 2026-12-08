/**
 * Product reviews: shared rules (store, admin, server).
 *
 * Only REAL reviews are ever shown to shoppers (Consumer Protection Act / CCPA guidance, BIS IS 19000:2022):
 * - "shopper": written on the store by a logged-in account; `verified` when that account bought the product.
 * - whatsapp / instagram / in_person / phone / other: real feedback the owner received elsewhere, typed in by admin.
 * Shoppers see no source or "Verified Buyer" tags (owner, 2026-12-08): both stay in admin only.
 * - "demo": layout testing only. NEVER shown in the store (every store query excludes it).
 */

export const REVIEW_SOURCES = ["shopper", "whatsapp", "instagram", "in_person", "phone", "other", "demo"] as const;
export type ReviewSource = (typeof REVIEW_SOURCES)[number];
/** Sources the admin can pick when adding a review by hand. */
export const ADMIN_SOURCES = ["whatsapp", "instagram", "in_person", "phone", "other", "demo"] as const satisfies readonly ReviewSource[];
export type AdminSource = (typeof ADMIN_SOURCES)[number];

export const REVIEW_STATUSES = ["pending", "approved", "hidden"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/** Why a review was hidden. Honest negative reviews are NOT a reason (IS 19000). */
export const HIDE_REASONS = ["spam", "abuse", "off_topic", "personal_data", "not_genuine"] as const;
export type HideReason = (typeof HIDE_REASONS)[number];

export const HIDE_REASON_LABEL: Record<HideReason, string> = {
  spam: "Spam or advertising",
  abuse: "Abusive or hateful",
  off_topic: "Not about this product",
  personal_data: "Shares personal details",
  not_genuine: "Not a genuine review",
};

export const SOURCE_LABEL: Record<ReviewSource, string> = {
  shopper: "Shopper on the Store",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  in_person: "In Person",
  phone: "Phone Call",
  other: "Other",
  demo: "Demo (Never Shown)",
};

export const STATUS_LABEL: Record<ReviewStatus, string> = { pending: "Needs Approval", approved: "Published", hidden: "Hidden" };

export const REVIEW_BODY_MIN = 10;
export const REVIEW_BODY_MAX = 1500;
export const REVIEW_TITLE_MAX = 80;
export const REVIEW_NAME_MAX = 40;
export const MAX_PINNED = 3;
export const REVIEWS_PAGE = 3;
/** Photos per review, and the largest file a shopper may send (after the browser shrinks it). */
export const REVIEW_PHOTOS_MAX = 4;
export const REVIEW_PHOTO_MAX_BYTES = 1.5 * 1024 * 1024;

/** "Manthan Sharma" → "Manthan S." (first name + initial; nothing else about the reviewer is shown). */
export function reviewerName(raw: string | null | undefined, fallback = "Shopper") {
  const parts = (raw ?? "").replace(/[^\p{L}\p{M}\s.'-]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return fallback;
  const first = parts[0].slice(0, 20);
  const last = parts.length > 1 ? parts[parts.length - 1] : "";
  return last ? `${first} ${last[0].toUpperCase()}.` : first;
}

/** Statuses of an order that count as "bought" (paid and not cancelled or refunded). */
export const BOUGHT_STATUSES = ["paid", "packed", "shipped", "delivered"] as const;

export type RatingSummary = { average: number; count: number };
export type ReviewHistogram = [number, number, number, number, number];

/** 4.25 → "4.3"; always one decimal. */
export const ratingText = (avg: number) => (Math.round(avg * 10) / 10).toFixed(1);
