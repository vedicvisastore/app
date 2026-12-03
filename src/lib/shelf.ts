/**
 * Where a product shows up, as one choice for the owner. "Only in boxes" is stored as visibility "public" +
 * `boxOnly`: its page can be opened (photos, description, the boxes that have it) but it can't be bought alone.
 * "Packing" (visibility "internal") is packing material and delivery cost: never shown to shoppers at all.
 */
import type { Visibility } from "@/db/schema";

export type Shelf = Visibility | "boxonly";

export const shelfOf = (p: { visibility: Visibility; boxOnly: boolean }): Shelf => (p.visibility === "public" && p.boxOnly ? "boxonly" : p.visibility);

export const fromShelf = (s: Shelf): { visibility: Visibility; boxOnly: boolean } => (s === "boxonly" ? { visibility: "public", boxOnly: true } : { visibility: s, boxOnly: false });

/** Short names (tables, tabs, Excel). */
export const SHELF_LABEL: Record<Shelf, string> = { public: "In store", boxonly: "Only in boxes", hidden: "Hidden", internal: "Packing" };

/** Longer names for the product editor. Boxes can't be "only in boxes". */
export function shelfOptions(kind: "single" | "bundle") {
  return [
    { value: "public" as Shelf, label: "In store (can be bought)" },
    ...(kind === "single" ? [{ value: "boxonly" as Shelf, label: "Only in boxes (page visible, no Add to Cart)" }] : []),
    { value: "hidden" as Shelf, label: "Hidden (draft, no page)" },
    { value: "internal" as Shelf, label: "Packing material (never shown to shoppers)" },
  ];
}
