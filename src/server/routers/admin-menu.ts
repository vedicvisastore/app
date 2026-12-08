/** Admin → Shop menu → 1. Main Menu: order, hidden built-ins and extra links (settings `menuItems`). */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { cleanMenuItems, HELP_BUILTINS, MAX_MENU_LINKS, MENU_LABEL_MAX, safeMenuHref, TOP_BUILTINS } from "@/lib/nav-items";
import { saveSettings } from "../settings";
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
    const isDefault = items.every((r) => !r.hidden && !r.id.startsWith("link:")) && sameOrderAsDefault(items.map((r) => r.id));
    await saveSettings(ctx.db, { menuItems: isDefault ? [] : items });
    return { ok: true, isDefault };
  }),
});

function sameOrderAsDefault(ids: string[]) {
  const def: string[] = [...TOP_BUILTINS, ...HELP_BUILTINS];
  return ids.length === def.length && ids.every((id, i) => id === def[i]);
}
