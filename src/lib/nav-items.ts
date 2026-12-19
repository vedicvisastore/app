/**
 * Owner-editable main menu (Admin → Shop menu → 1. Main Menu).
 *
 * The header builds its default menu as a list of entries with ids (shop, set:bhakti-boxes, new, page:<slug>, help…).
 * Settings `menuItems` only stores the owner's ORDER, which built-in items are hidden, renamed built-ins (`label`)
 * and any extra links.
 * Empty settings = the default menu exactly. `arrangeMenu()` applies the settings to the default list, so the
 * desktop menu, the phone chip row and the phone drawer (all rendered from the same list) always agree.
 */

/** Built-in menu items the owner can hide or move. Help's children live in a second list. */
export const TOP_BUILTINS = ["shop", "boxes", "items", "kits", "newLaunches", "deals", "customPages", "events", "scriptures", "about", "help"] as const;
export const HELP_BUILTINS = ["track", "orders", "contact", "shipping"] as const;
export type TopBuiltin = (typeof TOP_BUILTINS)[number];
export type HelpBuiltin = (typeof HELP_BUILTINS)[number];
export type BuiltinId = TopBuiltin | HelpBuiltin;

/** Labels and hints for the admin editor (the store shows its own wording from Store text → nav). */
export const BUILTIN_INFO: Record<BuiltinId, { label: string; hint: string }> = {
  shop: { label: "Shop", hint: "Opens the list of every set and category" },
  boxes: { label: "Bhakti Boxes", hint: "Shown while the store has boxes" },
  items: { label: "Malas & Essentials", hint: "All single items" },
  kits: { label: "Kits & Sets", hint: "Japa sets, Shringar kits and other sets" },
  newLaunches: { label: "New Launches", hint: "/new" },
  deals: { label: "Deals", hint: "/deals" },
  customPages: { label: "Custom Pages", hint: "Pages from Custom pages marked “show in menu” (max 2)" },
  events: { label: "Sankirtan Events", hint: "/events (event enquiries)" },
  scriptures: { label: "Scriptures", hint: "/scriptures (Bhagavad Gita reader)" },
  about: { label: "About Us", hint: "/about" },
  help: { label: "Help", hint: "Opens the help links below" },
  track: { label: "Track Order", hint: "/track" },
  orders: { label: "Your Orders", hint: "Account page (asks to log in first)" },
  contact: { label: "Contact & Support", hint: "/contact" },
  shipping: { label: "Shipping & Returns", hint: "/shipping" },
};

/**
 * One saved row. Built-in: `{id, hidden?, label?}` (label = the owner's own name for it, empty = the Store text
 * wording). Extra link: `{id: "link:<x>", label, href, newTab?, hidden?, in?}`.
 */
export type MenuItemSetting = {
  id: string;
  hidden?: boolean;
  /** "help" = sits inside the Help menu. Built-in Help links always do. */
  in?: "help";
  label?: string;
  href?: string;
  newTab?: boolean;
};

export const MAX_MENU_LINKS = 6;
export const MENU_LABEL_MAX = 30;

const isBuiltin = (id: string): id is BuiltinId => (TOP_BUILTINS as readonly string[]).includes(id) || (HELP_BUILTINS as readonly string[]).includes(id);
export const isHelpBuiltin = (id: string): id is HelpBuiltin => (HELP_BUILTINS as readonly string[]).includes(id);
export const isMenuLink = (s: MenuItemSetting) => s.id.startsWith("link:");
/** Built-ins the owner can rename. Custom Pages is several pages, each named in Admin → Custom pages. */
export const canRename = (id: string) => isBuiltin(id) && id !== "customPages";

/** The owner's own names for built-ins (header uses them instead of the Store text wording). */
export function menuLabels(saved: MenuItemSetting[] | undefined): Partial<Record<BuiltinId, string>> {
  const out: Partial<Record<BuiltinId, string>> = {};
  for (const r of cleanMenuItems(saved)) if (!isMenuLink(r) && r.label) out[r.id as BuiltinId] = r.label;
  return out;
}

/** A friendly reason why a typed link can't be used (null = fine). Same rules as safeMenuHref. */
export function menuHrefProblem(href: string | undefined): string | null {
  const h = href?.trim() ?? "";
  if (!h) return "Choose a page, or type where the link goes.";
  if (/\s/.test(h)) return "A link can't have spaces in it.";
  if (h.length > 300) return "That link is too long (300 letters at most).";
  if (/^http:\/\//i.test(h)) return "Use the secure address: start it with https:// instead of http://";
  if (h.startsWith("//") || h.includes("\\")) return "That link isn't allowed. Use a store page like /deals or a full https:// address.";
  if (!h.startsWith("/") && !/^https:\/\//i.test(h)) return /^[\w-]+(\.[\w-]+)+/.test(h) ? `Add https:// in front: https://${h}` : "Start a store page with / (like /deals) or a website with https://";
  return safeMenuHref(h) ? null : "That doesn't look like a full web address (for example https://example.com/page).";
}

/** Only store paths (/deals, /c/holi) and https links. */
export function safeMenuHref(href: string | undefined) {
  const h = href?.trim();
  if (!h || h.length > 300) return undefined;
  // No backslashes anywhere: browsers read "/\evil.com" as "//evil.com" (another site).
  if (/^\/(?![\/\\])[^\s\\]*$/.test(h) || /^https:\/\/[^\s/\\]+\.[^\s\\]+$/i.test(h)) return h;
  return undefined;
}

/** Drops anything malformed (also used by the server before saving). */
export function cleanMenuItems(raw: unknown): MenuItemSetting[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: MenuItemSetting[] = [];
  let links = 0;
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const s = r as Record<string, unknown>;
    const id = typeof s.id === "string" ? s.id : "";
    if (!id || seen.has(id)) continue;
    const hidden = s.hidden === true ? true : undefined;
    if (isBuiltin(id)) {
      seen.add(id);
      const label = canRename(id) && typeof s.label === "string" ? s.label.trim().slice(0, MENU_LABEL_MAX) : "";
      out.push({ id, ...(hidden && { hidden }), ...(label && { label }), ...(isHelpBuiltin(id) && { in: "help" as const }) });
    } else if (/^link:[a-z0-9-]{1,40}$/.test(id) && links < MAX_MENU_LINKS) {
      const label = typeof s.label === "string" ? s.label.trim().slice(0, MENU_LABEL_MAX) : "";
      const href = safeMenuHref(typeof s.href === "string" ? s.href : undefined);
      if (!label || !href) continue;
      seen.add(id);
      links++;
      out.push({ id, label, href, ...(s.newTab === true && { newTab: true }), ...(hidden && { hidden }), ...(s.in === "help" && { in: "help" as const }) });
    }
  }
  return out;
}

/** Which built-in a header entry id belongs to (null = not editable, e.g. a category inside Shop). */
export function builtinOf(entryId: string): BuiltinId | null {
  if (entryId === "set:bhakti-boxes") return "boxes";
  if (entryId === "set:items") return "items";
  if (entryId === "new") return "newLaunches";
  if (entryId.startsWith("page:")) return "customPages";
  return isBuiltin(entryId) ? entryId : null;
}

type Entry = { id: string; items?: Entry[] };

/**
 * Applies the saved order / hidden flags / extra links to the header's default list.
 * `makeLink` turns an extra link into the header's own entry type.
 * Built-ins the settings don't mention (added to the store later) keep showing, after the saved ones.
 */
export function arrangeMenu<T extends Entry>(defaults: T[], saved: MenuItemSetting[] | undefined, makeLink: (l: { id: string; label: string; href: string; newTab: boolean }) => T): T[] {
  const list = cleanMenuItems(saved);
  if (!list.length) return defaults;
  const arrange = (base: T[], rows: MenuItemSetting[]): T[] => {
    const out: T[] = [];
    const used = new Set<T>();
    for (const r of rows) {
      if (isMenuLink(r)) {
        if (!r.hidden) out.push(makeLink({ id: r.id, label: r.label!, href: r.href!, newTab: !!r.newTab }));
        continue;
      }
      for (const e of base.filter((e) => builtinOf(e.id) === r.id)) {
        used.add(e);
        if (!r.hidden) out.push(e);
      }
    }
    for (const e of base) if (!used.has(e) && !out.includes(e)) out.push(e);
    return out;
  };
  const top = arrange(defaults, list.filter((r) => r.in !== "help"));
  const helpRows = list.filter((r) => r.in === "help");
  return top
    .map((e) => (builtinOf(e.id) === "help" && e.items ? ({ ...e, items: arrange(e.items as T[], helpRows) } as T) : e))
    .filter((e) => !(builtinOf(e.id) === "help" && e.items && e.items.length === 0));
}

/** The full editable list for the admin page: saved rows first, then built-ins not yet saved. */
export function menuRowsForEditor(saved: MenuItemSetting[] | undefined): MenuItemSetting[] {
  const list = cleanMenuItems(saved);
  const has = new Set(list.map((r) => r.id));
  const top = list.filter((r) => r.in !== "help");
  const help = list.filter((r) => r.in === "help");
  for (const id of TOP_BUILTINS) if (!has.has(id)) top.push({ id });
  for (const id of HELP_BUILTINS) if (!has.has(id)) help.push({ id, in: "help" });
  return [...top, ...help];
}
