"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ExternalLink, Link2, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Select } from "@/components/select";
import { Button, PageLoader, Spinner } from "@/components/ui";
import { BUILTIN_INFO, MAX_MENU_LINKS, MENU_LABEL_MAX, menuRowsForEditor, safeMenuHref, type BuiltinId, type MenuItemSetting } from "@/lib/nav-items";
import { useTRPC } from "@/lib/trpc/client";
import { cn, storeHref } from "@/lib/utils";
import { Card, Field, PageHeader, Toggle, useToast } from "../_ui";

type Cat = { slug: string; name: string; count: number };
type CatRow = Cat & { on: boolean };

export default function MenuPage() {
  const trpc = useTRPC();
  const settings = useQuery(trpc.admin.settings.queryOptions());
  const cats = useQuery(trpc.admin.categories.queryOptions());
  if (!settings.data || !cats.data) return <PageLoader />;
  const all: Cat[] = cats.data.map((c) => ({ slug: c.slug, name: c.name, count: c.count })).filter((c) => c.slug !== "bhakti-boxes-kits");
  return <Editor all={all} savedCats={settings.data.menuCategories} savedMenu={settings.data.menuItems ?? []} />;
}

function startCats(all: Cat[], saved: string[]): CatRow[] {
  if (!saved.length) return all.map((c) => ({ ...c, on: c.count > 0 }));
  return [
    ...saved.map((s) => all.find((c) => c.slug === s)).filter((c): c is Cat => !!c).map((c) => ({ ...c, on: true })),
    ...all.filter((c) => !saved.includes(c.slug)).map((c) => ({ ...c, on: false })),
  ];
}

function Editor({ all, savedCats, savedMenu }: { all: Cat[]; savedCats: string[]; savedMenu: MenuItemSetting[] }) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();

  const [menu, setMenu] = useState(() => menuRowsForEditor(savedMenu));
  const [menuBase, setMenuBase] = useState(() => JSON.stringify(menuRowsForEditor(savedMenu)));
  const [cats, setCats] = useState(() => startCats(all, savedCats));
  const [catsBase, setCatsBase] = useState(() => JSON.stringify(startCats(all, savedCats)));
  const menuDirty = JSON.stringify(menu) !== menuBase;
  const catsDirty = JSON.stringify(cats) !== catsBase;
  const catsAuto = savedCats.length === 0;

  const saveMenu = useMutation(trpc.adminMenu.saveMainMenu.mutationOptions());
  const saveCats = useMutation(trpc.admin.saveMenu.mutationOptions());
  const saving = saveMenu.isPending || saveCats.isPending;
  const onCats = cats.filter((r) => r.on);

  const save = async () => {
    try {
      if (menuDirty) {
        await saveMenu.mutateAsync({ items: menu });
        setMenuBase(JSON.stringify(menu));
      }
      if (catsDirty) {
        // Same as the automatic list = save "automatic", so new categories keep showing by themselves.
        const auto = JSON.stringify(cats) === JSON.stringify(startCats(all, []));
        await saveCats.mutateAsync({ categories: auto ? [] : onCats.map((r) => r.slug) });
        setCatsBase(JSON.stringify(cats));
      }
      qc.invalidateQueries({ queryKey: trpc.admin.settings.queryKey() });
      toast("Menu updated in the store");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <div className="w-full max-w-2xl pb-28">
      <PageHeader
        title="Shop Menu"
        description="What shoppers see in the menu: on laptops the bar under the logo, on phones the chip row and the side menu. All three follow these settings."
        actions={
          <a href={storeHref("/")} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-4 text-sm font-bold text-ink-soft hover:text-royal">
            See It on the Store <ExternalLink className="size-3.5" aria-hidden />
          </a>
        }
      />

      <MainMenu rows={menu} setRows={setMenu} />

      <Card className="mt-5 p-4 sm:p-5">
        <StepTitle n={2} title="Categories in the Shop Menu" />
        <p className="mb-4 text-sm text-ink-soft">
          Which categories show under “Shop by Category” when shoppers open Shop, and in what order. A category with no products in the store is skipped automatically. To rename one, go to{" "}
          <Link href="/admin/categories" className="font-bold text-royal">
            Categories
          </Link>
          .
        </p>
        <ol className="divide-y divide-line rounded-xl border border-line">
          {cats.map((r, i) => (
            <li key={r.slug} className={cn("flex items-center gap-3 px-3 py-2", !r.on && "bg-paper-2/60")}>
              <span className="w-6 text-center text-sm font-bold text-ink-mute">{r.on ? onCats.indexOf(r) + 1 : ""}</span>
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate font-bold", !r.on && "text-ink-soft")}>{r.name}</span>
                <span className="text-xs text-ink-mute">
                  {r.count} {r.count === 1 ? "product" : "products"}
                </span>
              </span>
              <Toggle checked={r.on} onChange={(v) => setCats((xs) => xs.map((x, j) => (j === i ? { ...x, on: v } : x)))} label={r.on ? "Shown" : "Off"} />
              <MoveButtons i={i} n={cats.length} name={r.name} onMove={(by) => setCats((xs) => move(xs, i, by))} />
            </li>
          ))}
        </ol>
        {!catsAuto && (
          <button type="button" className="mt-4 text-sm font-bold text-royal" onClick={() => setCats(all.map((c) => ({ ...c, on: c.count > 0 })))}>
            Go Back to Automatic (every category, in Categories order)
          </button>
        )}
      </Card>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] backdrop-blur lg:left-[248px]">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          <p className="text-sm text-ink-soft">{menuDirty || catsDirty ? "You have unsaved changes" : "All changes saved"}</p>
          <div className="flex gap-2">
            {(menuDirty || catsDirty) && (
              <Button
                size="sm"
                variant="ghost"
                disabled={saving}
                onClick={() => {
                  setMenu(JSON.parse(menuBase));
                  setCats(JSON.parse(catsBase));
                }}
              >
                Discard
              </Button>
            )}
            <Button size="sm" disabled={!(menuDirty || catsDirty) || saving || onCats.length === 0} onClick={save}>
              {saving ? <Spinner /> : "Save Menu"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function StepTitle({ n, title }: { n: number; title: string }) {
  return (
    <h2 className="mb-1 flex items-center gap-2 font-sans text-lg font-bold">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-semibold text-paper">{n}</span>
      {title}
    </h2>
  );
}

function move<T>(xs: T[], i: number, by: number) {
  const next = [...xs];
  const [x] = next.splice(i, 1);
  next.splice(i + by, 0, x);
  return next;
}

function MoveButtons({ i, n, name, onMove }: { i: number; n: number; name: string; onMove: (by: number) => void }) {
  return (
    <>
      <button type="button" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => onMove(-1)} className="grid size-9 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-sky disabled:opacity-30">
        <ArrowUp className="size-4" />
      </button>
      <button type="button" aria-label={`Move ${name} down`} disabled={i === n - 1} onClick={() => onMove(1)} className="grid size-9 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-sky disabled:opacity-30">
        <ArrowDown className="size-4" />
      </button>
    </>
  );
}

const isLink = (r: MenuItemSetting) => r.id.startsWith("link:");
const labelOf = (r: MenuItemSetting) => (isLink(r) ? r.label! : BUILTIN_INFO[r.id as BuiltinId]?.label ?? r.id);
const hintOf = (r: MenuItemSetting) => (isLink(r) ? `${r.href}${r.newTab ? " · opens in a new tab" : ""}` : BUILTIN_INFO[r.id as BuiltinId]?.hint ?? "");

/** Step 1: the menu bar itself. Two lists: the bar, and the links inside Help. */
function MainMenu({ rows, setRows }: { rows: MenuItemSetting[]; setRows: (f: (r: MenuItemSetting[]) => MenuItemSetting[]) => void }) {
  const top = rows.filter((r) => r.in !== "help");
  const help = rows.filter((r) => r.in === "help");
  const links = rows.filter(isLink).length;
  const isDefault = JSON.stringify(rows) === JSON.stringify(menuRowsForEditor([]));
  const [adding, setAdding] = useState(false);

  const update = (list: "top" | "help", next: MenuItemSetting[]) => setRows((rs) => (list === "top" ? [...next, ...rs.filter((r) => r.in === "help")] : [...rs.filter((r) => r.in !== "help"), ...next]));
  const helpHidden = top.find((r) => r.id === "help")?.hidden;

  const list = (which: "top" | "help", items: MenuItemSetting[]) => (
    <ol className="divide-y divide-line rounded-xl border border-line">
      {items.map((r, i) => (
        <li key={r.id} className={cn("flex items-center gap-2 px-3 py-2 sm:gap-3", r.hidden && "bg-paper-2/60")}>
          {isLink(r) && <Link2 className="size-4 shrink-0 text-royal" aria-label="Added link" />}
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate font-bold", r.hidden && "text-ink-soft line-through decoration-ink-mute/50")}>{labelOf(r)}</span>
            <span className="block truncate text-xs text-ink-mute">{hintOf(r)}</span>
          </span>
          <Toggle checked={!r.hidden} onChange={(v) => update(which, items.map((x, j) => (j === i ? { ...x, hidden: v ? undefined : true } : x)))} label={r.hidden ? "Hidden" : "Shown"} />
          <MoveButtons i={i} n={items.length} name={labelOf(r)} onMove={(by) => update(which, move(items, i, by))} />
          {isLink(r) && (
            <button type="button" aria-label={`Remove ${labelOf(r)}`} onClick={() => update(which, items.filter((_, j) => j !== i))} className="grid size-9 shrink-0 place-items-center rounded-full text-gulal hover:bg-gulal-soft">
              <Trash2 className="size-4" />
            </button>
          )}
        </li>
      ))}
    </ol>
  );

  return (
    <Card className="p-4 sm:p-5">
      <StepTitle n={1} title="Main Menu" />
      <p className="mb-4 text-sm text-ink-soft">
        Switch items off to hide them everywhere, use the arrows to change the order, or add your own links. The names come from Store text (Header and menu); Custom Pages shows the pages marked “show in menu” in{" "}
        <Link href="/admin/festivals" className="font-bold text-royal">
          Custom pages
        </Link>
        . The phone bar at the bottom (Home, Shop, Search, Cart, Account) always stays.
      </p>

      {list("top", top)}

      <h3 className={cn("mt-5 mb-2 text-sm font-bold", helpHidden ? "text-ink-mute" : "text-ink")}>Inside Help{helpHidden ? " (Help is hidden, so these are too)" : ""}</h3>
      {list("help", help)}

      {adding ? (
        <AddLink
          onCancel={() => setAdding(false)}
          onAdd={(l) => {
            setRows((rs) => (l.in === "help" ? [...rs, l] : [...rs.filter((r) => r.in !== "help"), l, ...rs.filter((r) => r.in === "help")]));
            setAdding(false);
          }}
        />
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <Button size="sm" variant="outline" disabled={links >= MAX_MENU_LINKS} onClick={() => setAdding(true)}>
            <Plus className="size-4" aria-hidden /> Add Link
          </Button>
          {!isDefault && (
            <button type="button" className="text-sm font-bold text-royal" onClick={() => setRows(() => menuRowsForEditor([]))}>
              Reset to Default
            </button>
          )}
        </div>
      )}
      {links >= MAX_MENU_LINKS && <p className="mt-2 text-xs text-ink-mute">{MAX_MENU_LINKS} added links at most, so the menu stays easy to read.</p>}
    </Card>
  );
}

function AddLink({ onAdd, onCancel }: { onAdd: (l: MenuItemSetting) => void; onCancel: () => void }) {
  const [label, setLabel] = useState("");
  const [href, setHref] = useState("");
  const [where, setWhere] = useState<"top" | "help">("top");
  const [tab, setTab] = useState(false);
  const [error, setError] = useState("");
  const add = () => {
    const l = label.trim();
    const h = href.trim();
    if (!l) return setError("Give the link a name.");
    if (!safeMenuHref(h)) return setError("Use a store page like /deals or /c/holi, or a full address starting with https://");
    onAdd({ id: `link:${Date.now().toString(36)}`, label: l, href: h, ...(tab && { newTab: true }), ...(where === "help" && { in: "help" as const }) });
  };
  return (
    <div className="mt-4 space-y-3 rounded-xl border border-line bg-paper-2/50 p-4">
      <p className="font-bold">Add a Link</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name in the menu">
          <input value={label} maxLength={MENU_LABEL_MAX} onChange={(e) => setLabel(e.target.value)} className="field" placeholder="Corporate Gifting" autoFocus />
        </Field>
        <Field label="Goes to" hint="A store page (/c/corporate) or https://…">
          <input value={href} onChange={(e) => setHref(e.target.value)} className="field" placeholder="/c/corporate" inputMode="url" />
        </Field>
        <Field label="Where">
          <Select<"top" | "help">
            aria-label="Where"
            value={where}
            onChange={setWhere}
            options={[
              { value: "top", label: "In the main menu" },
              { value: "help", label: "Inside Help" },
            ]}
          />
        </Field>
        <div className="flex items-end pb-2">
          <Toggle checked={tab} onChange={setTab} label="Open in a new tab" />
        </div>
      </div>
      {error && (
        <p className="text-sm font-semibold text-gulal" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button size="sm" onClick={add}>
          Add Link
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
