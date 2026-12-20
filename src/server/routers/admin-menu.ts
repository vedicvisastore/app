/** Admin → Shop menu → 1. Main Menu: order, hidden built-ins, renamed built-ins and extra links (settings `menuItems`). */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { cleanMenuItems, HELP_BUILTINS, MAX_MENU_LINKS, MENU_LABEL_MAX, safeMenuHref, TOP_BUILTINS } from "@/lib/nav-items";
import { mergeContent } from "@/content/defaults";
import { shopLinks } from "@/lib/shop-links";
import { themeTokens } from "@/lib/themes";
import { listStoreProducts, liveGroups, storeCategories } from "../catalog";
import { liveFestivals } from "../festivals";
import { getSettings, saveSettings } from "../settings";
import { getSiteConfig } from "../site-config";
import { adminProcedure, router } from "../trpc";

const row = z.object({
  id: z.string().max(60),
  hidden: z.boolean().optional(),
  in: z.literal("help").optional(),
  label: z.string().trim().max(MENU_LABEL_MAX, `Keep menu names to ${MENU_LABEL_MAX} letters`).optional(),
  href: z.string().trim().max(300).optional(),
  newTab: z.boolean().optional(),
});

export const adminMenuRouter = router({
  /**
   * What the admin page needs to draw the menu exactly as shoppers see it (store wording, which sets and custom
   * pages are live, the theme's bar colours) and the page picker for Add Link.
   */
  preview: adminProcedure.query(async ({ ctx }) => {
    const [cfg, all, cats, fests, settings] = await Promise.all([getSiteConfig().catch(() => null), listStoreProducts(ctx.db), storeCategories(ctx.db), liveFestivals(ctx.db), getSettings(ctx.db)]);
    const nav = mergeContent(cfg?.content).nav;
    const sets = shopLinks(liveGroups(all), all.filter((p) => p.kind === "single").length, nav);
    const theme = themeTokens(cfg?.theme ?? "vrindavan", cfg?.customTheme);
    const pick = settings.menuCategories;
    const menuCats = (pick.length ? pick.map((slug) => cats.find((c) => c.slug === slug)).filter((c) => !!c) : cats).filter((c) => c.slug !== "bhakti-boxes-kits");
    return {
      labels: { shop: nav.shop, boxes: nav.boxes, items: nav.items, kits: nav.kits, newLaunches: nav.newLaunches, deals: nav.deals, customPages: "Custom Pages", events: nav.events, scriptures: nav.scriptures, about: nav.about, help: nav.help, track: nav.track, orders: nav.orders, contact: nav.contact, shipping: nav.shipping },
      sets,
      menuPages: fests.filter((f) => f.showInMenu).slice(0, 2).map((f) => ({ name: f.name, slug: f.slug })),
      categoryCount: menuCats.length,
      bar: { bg: theme["--color-shyam"] ?? "oklch(23% 0.085 268)", accent: theme["--color-gold"] ?? "oklch(80% 0.145 80)" },
      promotions: settings.promotions !== false,
      pages: [
        ...[
          ["Home", "/"],
          ["Shop (everything)", "/shop"],
          [nav.newLaunches, "/new"],
          [nav.deals, "/deals"],
          [nav.events, "/events"],
          [nav.scriptures, "/scriptures"],
          [nav.about, "/about"],
          [nav.contact, "/contact"],
          [nav.track, "/track"],
          [nav.shipping, "/shipping"],
        ].map(([label, href]) => ({ group: "Store Page", label, href })),
        ...sets.map((s) => ({ group: "Set", label: s.label, href: s.href })),
        ...cats.filter((c) => c.slug !== "bhakti-boxes-kits").map((c) => ({ group: "Category", label: c.name, href: `/shop?category=${c.slug}` })),
        ...fests.map((f) => ({ group: "Custom Page", label: f.name, href: `/c/${f.slug}` })),
        ...all.map((p) => ({ group: "Product", label: p.name, href: `/p/${p.slug}` })),
      ],
    };
  }),
  /** Empty list = back to the default menu. */
  saveMainMenu: adminProcedure.input(z.object({ items: z.array(row).max(40) })).mutation(async ({ ctx, input }) => {
    const links = input.items.filter((r) => r.id.startsWith("link:"));
    if (links.length > MAX_MENU_LINKS) throw new TRPCError({ code: "BAD_REQUEST", message: `At most ${MAX_MENU_LINKS} extra links.` });
    for (const l of links) {
      if (!l.label) throw new TRPCError({ code: "BAD_REQUEST", message: "Every added link needs a name." });
      if (!safeMenuHref(l.href)) throw new TRPCError({ code: "BAD_REQUEST", message: `“${l.label}”: the link must be a store page like /deals or a full https:// address.` });
    }
    const items = cleanMenuItems(input.items);
    // Nothing hidden, no links, default order = store the empty list (the default menu, which follows future changes).
    const isDefault = items.every((r) => !r.hidden && !r.label && !r.id.startsWith("link:")) && sameOrderAsDefault(items.map((r) => r.id));
    await saveSettings(ctx.db, { menuItems: isDefault ? [] : items });
    return { ok: true, isDefault };
  }),
});

function sameOrderAsDefault(ids: string[]) {
  const def: string[] = [...TOP_BUILTINS, ...HELP_BUILTINS];
  return ids.length === def.length && ids.every((id, i) => id === def[i]);
}
