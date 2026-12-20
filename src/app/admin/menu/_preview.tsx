"use client";
/**
 * Live picture of the store menu while the owner edits it. Built with the same `arrangeMenu()` and `menuLabels()`
 * the store header uses, from the same pieces (store wording, live sets, custom pages in the menu), so what is
 * drawn here is what shoppers get after saving.
 */
import { ChevronDown, ExternalLink } from "lucide-react";
import { arrangeMenu, menuLabels, type BuiltinId, type MenuItemSetting } from "@/lib/nav-items";

export type PreviewData = {
  labels: Record<BuiltinId, string>;
  sets: { href: string; label: string; slug: string }[];
  menuPages: { name: string; slug: string }[];
  categoryCount: number;
  bar: { bg: string; accent: string };
  /** Admin → Settings → Show Offers and Discounts. false = the store has no Deals item. */
  promotions?: boolean;
};

type Entry = { id: string; label: string; href?: string; dot?: boolean; chip?: boolean; newTab?: boolean; items?: Entry[]; sets?: Entry[] };

/** The arranged menu, as the header would build it. */
export function previewMenu(rows: MenuItemSetting[], d: PreviewData): Entry[] {
  const own = menuLabels(rows);
  const L = (id: BuiltinId) => own[id] ?? d.labels[id];
  const boxes = d.sets.find((s) => s.slug === "bhakti-boxes");
  const items = d.sets.find((s) => s.slug === "items");
  const kits = d.sets.filter((s) => s !== boxes && s !== items);
  const leaf = (s: { href: string; label: string; slug: string }): Entry => ({ id: `set:${s.slug}`, label: s.slug === "bhakti-boxes" ? L("boxes") : s.slug === "items" ? L("items") : s.label, href: s.href, chip: true });
  const defaults: Entry[] = [
    { id: "shop", label: L("shop"), href: "/shop", sets: d.sets.map(leaf) },
    ...[boxes, items].filter((s) => !!s).map(leaf),
    ...(kits.length ? [{ id: "kits", label: L("kits"), items: kits.map(leaf) }] : []),
    { id: "new", label: L("newLaunches"), href: "/new", chip: true },
    ...(d.promotions === false ? [] : [{ id: "deals", label: L("deals"), href: "/deals", dot: true, chip: true }]),
    ...d.menuPages.map((p) => ({ id: `page:${p.slug}`, label: p.name, href: `/c/${p.slug}`, dot: true, chip: true })),
    { id: "events", label: L("events"), href: "/events", chip: true },
    { id: "scriptures", label: L("scriptures"), href: "/scriptures", chip: true },
    { id: "about", label: L("about"), href: "/about", chip: true },
    {
      id: "help",
      label: L("help"),
      items: [
        { id: "track", label: L("track"), href: "/track", chip: true },
        { id: "orders", label: L("orders"), href: "/account" },
        { id: "contact", label: L("contact"), href: "/contact" },
        { id: "shipping", label: L("shipping"), href: "/shipping" },
      ],
    },
  ];
  return arrangeMenu(defaults, rows, (l) => ({ id: l.id, label: l.label, href: l.href, newTab: l.newTab, chip: true }));
}

/** Phone chip row: same rule as the header (every `chip` entry in menu order, each link once). */
function chips(nav: Entry[]) {
  const seen = new Set<string>();
  const out: Entry[] = [];
  const walk = (list: Entry[]) => {
    for (const e of list) {
      if (e.chip && e.href && !seen.has(e.href)) {
        seen.add(e.href);
        out.push(e);
      }
      if (e.sets) walk(e.sets);
      if (e.items) walk(e.items);
    }
  };
  walk(nav);
  return out;
}

export function MenuPreview({ rows, data }: { rows: MenuItemSetting[]; data: PreviewData }) {
  const nav = previewMenu(rows, data);
  const help = nav.find((e) => e.id === "help");
  const shop = nav.find((e) => e.id === "shop");
  const chipList = chips(nav);
  return (
    <div className="space-y-3" aria-label="Preview of the store menu">
      <div>
        <p className="mb-1.5 text-xs font-semibold text-ink-mute">On a Laptop</p>
        <div className="overflow-hidden rounded-lg" style={{ background: data.bar.bg }}>
          <ul className="no-scrollbar flex h-12 items-center gap-6 overflow-x-auto px-5 lg:justify-center" aria-label="Laptop menu preview">
            {nav.map((e) => (
              <li key={e.id} className="flex shrink-0 items-center gap-1.5 text-[0.95rem] font-medium whitespace-nowrap text-white">
                {e.dot && <span className="size-1.5 rounded-full" style={{ background: "oklch(62% 0.2 355)" }} aria-hidden />}
                {e.label}
                {(e.sets || e.items) && <ChevronDown className="size-3.5 opacity-70" aria-hidden />}
                {e.newTab && <ExternalLink className="size-3 opacity-70" aria-label="opens in a new tab" />}
              </li>
            ))}
            {nav.length === 0 && <li className="text-sm text-white/70">Every item is hidden</li>}
          </ul>
          <div className="h-[3px]" style={{ background: `linear-gradient(90deg, ${data.bar.accent}, oklch(53% 0.21 355), oklch(52% 0.115 205))` }} aria-hidden />
        </div>
        <p className="mt-1.5 text-xs text-ink-mute">
          {shop ? `${shop.label} opens ${shop.sets?.length ?? 0} sets and ${data.categoryCount} categories. ` : ""}
          {help?.items?.length ? `${help.label} opens: ${help.items.map((i) => i.label).join(", ")}.` : ""}
        </p>
      </div>
      <div>
        <p className="mb-1.5 text-xs font-semibold text-ink-mute">On a Phone (row under the logo)</p>
        <div className="max-w-[390px] rounded-lg border border-line bg-paper-2/60 py-2">
          <ul className="no-scrollbar flex gap-2 overflow-x-auto px-3" aria-label="Phone menu preview">
            {chipList.map((e) => (
              <li key={e.href} className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line bg-paper px-3 text-[13px] font-semibold whitespace-nowrap text-ink">
                {e.dot && <span className="size-1.5 rounded-full" style={{ background: "oklch(62% 0.2 355)" }} aria-hidden />}
                {e.label}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
