"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Link2, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, PageLoader, Spinner } from "@/components/ui";
import { BUILTIN_INFO, canRename, isMenuLink, MAX_MENU_LINKS, menuRowsForEditor, type BuiltinId, type MenuItemSetting } from "@/lib/nav-items";
import { useTRPC } from "@/lib/trpc/client";
import { cn, storeHref } from "@/lib/utils";
import { Card, ConfirmButton, PageHeader, useToast } from "../_ui";
import { MenuPreview, type PreviewData } from "./_preview";
import { EyeButton, Grip, LinkForm, move, MoveButtons, RenameField, Tag, useDragSort, type PageOption } from "./_rows";

type Cat = { slug: string; name: string; count: number };
type CatRow = Cat & { on: boolean };

export default function MenuPage() {
  const trpc = useTRPC();
  const settings = useQuery(trpc.admin.settings.queryOptions());
  const cats = useQuery(trpc.admin.categories.queryOptions());
  const preview = useQuery(trpc.adminMenu.preview.queryOptions());
  if (!settings.data || !cats.data || !preview.data) return <PageLoader />;
  const all: Cat[] = cats.data.map((c) => ({ slug: c.slug, name: c.name, count: c.count })).filter((c) => c.slug !== "bhakti-boxes-kits");
  return <Editor all={all} savedCats={settings.data.menuCategories} savedMenu={settings.data.menuItems ?? []} data={preview.data} pages={preview.data.pages} />;
}

function startCats(all: Cat[], saved: string[]): CatRow[] {
  if (!saved.length) return all.map((c) => ({ ...c, on: c.count > 0 }));
  return [
    ...saved.map((s) => all.find((c) => c.slug === s)).filter((c): c is Cat => !!c).map((c) => ({ ...c, on: true })),
    ...all.filter((c) => !saved.includes(c.slug)).map((c) => ({ ...c, on: false })),
  ];
}

/** Screen-reader announcement for moves, hides and saves. */
function useAnnounce() {
  const [msg, setMsg] = useState("");
  const say = (m: string) => setMsg((old) => (old === m ? `${m} ` : m));
  const node = (
    <p className="sr-only" aria-live="polite" aria-atomic="true">
      {msg}
    </p>
  );
  return { say, node };
}

/** After a move with the buttons, keep focus on the same button of the moved row (or its twin when that one is now disabled). */
function refocus(rowKey: string, dir: "up" | "down") {
  requestAnimationFrame(() => {
    const row = document.querySelector(`[data-row="${CSS.escape(rowKey)}"]`);
    const btn = row?.querySelector<HTMLButtonElement>(`[data-move="${dir}"]`);
    if (btn && !btn.disabled) btn.focus();
    else row?.querySelector<HTMLButtonElement>(`[data-move="${dir === "up" ? "down" : "up"}"]`)?.focus();
  });
}

function Editor({ all, savedCats, savedMenu, data, pages }: { all: Cat[]; savedCats: string[]; savedMenu: MenuItemSetting[]; data: PreviewData; pages: PageOption[] }) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const { say, node: live } = useAnnounce();

  const [menu, setMenu] = useState(() => menuRowsForEditor(savedMenu));
  const [menuBase, setMenuBase] = useState(() => JSON.stringify(menuRowsForEditor(savedMenu)));
  const [cats, setCats] = useState(() => startCats(all, savedCats));
  const [catsBase, setCatsBase] = useState(() => JSON.stringify(startCats(all, savedCats)));
  const menuDirty = JSON.stringify(menu) !== menuBase;
  const catsDirty = JSON.stringify(cats) !== catsBase;
  const dirty = menuDirty || catsDirty;
  const onCats = cats.filter((r) => r.on);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    // In-app links (sidebar etc.) don't fire beforeunload: ask before leaving through them too.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (new URL(a.href, location.href).origin !== location.origin) return;
      if (!window.confirm("Leave this page? Your menu changes are not saved yet.")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);
  // Discard remounts step 1 so an open rename or link form closes too.
  const [round, setRound] = useState(0);

  const saveMenu = useMutation(trpc.adminMenu.saveMainMenu.mutationOptions());
  const saveCats = useMutation(trpc.admin.saveMenu.mutationOptions());
  const saving = saveMenu.isPending || saveCats.isPending;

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
      qc.invalidateQueries({ queryKey: trpc.adminMenu.preview.queryKey() });
      toast("Menu saved. Shoppers see it now.");
      say("Menu saved");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <div className="w-full max-w-4xl">
      {live}
      <PageHeader
        title="Shop Menu"
        description="Choose what shoppers see in the store menu, in what order. The picture below changes as you edit; nothing changes in the store until you press Save Menu."
        actions={
          <a href={storeHref("/")} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-line px-4 text-sm font-semibold text-ink-soft hover:text-ink">
            Open the Store <ExternalLink className="size-3.5" aria-hidden />
          </a>
        }
      />

      <Card className="mb-5 p-4 sm:p-5 lg:sticky lg:top-2 lg:z-20 lg:shadow-float">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-sans text-base font-semibold">What Shoppers Will See</h2>
          {menuDirty && <Tag tone="amber">Not Saved Yet</Tag>}
        </div>
        <MenuPreview rows={menu} data={data} />
      </Card>

      <MainMenu key={round} rows={menu} setRows={setMenu} data={data} pages={pages} say={say} />

      <Categories all={all} cats={cats} setCats={setCats} auto={JSON.stringify(cats) === JSON.stringify(startCats(all, []))} say={say} />

      <div className="sticky bottom-3 z-30 mt-6 flex items-center justify-between gap-3 rounded-xl border border-line bg-paper/95 px-4 py-3 shadow-float backdrop-blur">
        <p className="flex min-w-0 items-center gap-2 text-sm text-ink-soft">
          {dirty ? (
            <>
              <span className="size-2 shrink-0 rounded-full bg-gold" aria-hidden /> <span className="truncate">Unsaved changes</span>
            </>
          ) : (
            <span className="truncate">All changes saved</span>
          )}
        </p>
        <div className="flex shrink-0 gap-2">
          {dirty && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={() => {
                setMenu(JSON.parse(menuBase));
                setCats(JSON.parse(catsBase));
                setRound((n) => n + 1);
                say("Changes discarded");
              }}
            >
              Discard
            </Button>
          )}
          <Button type="button" size="sm" disabled={!dirty || saving || onCats.length === 0} onClick={save}>
            {saving && <Spinner />} Save Menu
          </Button>
        </div>
      </div>
    </div>
  );
}

function StepTitle({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-4">
      <h2 className="flex items-center gap-2 font-sans text-lg font-semibold">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-semibold text-paper">{n}</span>
        {title}
      </h2>
      {children && <div className="mt-1 text-sm text-ink-soft">{children}</div>}
    </div>
  );
}

const labelOf = (r: MenuItemSetting, d: PreviewData) => (isMenuLink(r) ? r.label! : (r.label ?? d.labels[r.id as BuiltinId] ?? r.id));

/** Why a built-in may not show right now even when switched on. */
function noteOf(r: MenuItemSetting, rows: MenuItemSetting[], d: PreviewData): string | null {
  const has = (slug: string) => d.sets.some((s) => s.slug === slug);
  if (r.id === "boxes" && !has("bhakti-boxes")) return "Not in the store now: no boxes are on sale";
  if (r.id === "items" && !has("items")) return "Not in the store now: no single items are on sale";
  if (r.id === "kits" && !d.sets.some((s) => s.slug !== "bhakti-boxes" && s.slug !== "items")) return "Not in the store now: no other sets are on sale";
  if (r.id === "deals" && d.promotions === false) return "Not in the store now: offers and discounts are switched off in Settings";
  if (r.id === "customPages") return d.menuPages.length ? `Shows: ${d.menuPages.map((p) => p.name).join(", ")}` : "No custom page is set to show in the menu";
  if (r.id === "help" && rows.filter((x) => x.in === "help").every((x) => x.hidden)) return "Not in the store: every link inside Help is hidden";
  return null;
}

function MainMenu({ rows, setRows, data, pages, say }: { rows: MenuItemSetting[]; setRows: (f: (r: MenuItemSetting[]) => MenuItemSetting[]) => void; data: PreviewData; pages: PageOption[]; say: (m: string) => void }) {
  const top = rows.filter((r) => r.in !== "help");
  const help = rows.filter((r) => r.in === "help");
  const links = rows.filter(isMenuLink).length;
  const isDefault = JSON.stringify(rows) === JSON.stringify(menuRowsForEditor([]));
  const helpHidden = !!top.find((r) => r.id === "help")?.hidden;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const setList = (which: "top" | "help", next: MenuItemSetting[]) => setRows((rs) => (which === "top" ? [...next, ...rs.filter((r) => r.in === "help")] : [...rs.filter((r) => r.in !== "help"), ...next]));
  const patch = (id: string, p: Partial<MenuItemSetting> | ((r: MenuItemSetting) => MenuItemSetting)) => setRows((rs) => rs.map((r) => (r.id === id ? (typeof p === "function" ? p(r) : { ...r, ...p }) : r)));
  /** A saved link may move between the bar and Help: put it at the end of its new list. */
  const putLink = (l: MenuItemSetting) =>
    setRows((rs) => {
      const old = rs.find((r) => r.id === l.id);
      if (old && (old.in === "help") === (l.in === "help")) return rs.map((r) => (r.id === l.id ? l : r));
      const rest = rs.filter((r) => r.id !== l.id);
      if (l.in === "help") return [...rest, l];
      // New bar links go just before Help when Help is last (so Help stays at the end, as shoppers expect).
      const bar = rest.filter((r) => r.in !== "help");
      const at = bar.at(-1)?.id === "help" ? bar.length - 1 : bar.length;
      return [...bar.slice(0, at), l, ...bar.slice(at), ...rest.filter((r) => r.in === "help")];
    });

  const list = (which: "top" | "help", items: MenuItemSetting[]) => (
    <SortableList
      which={which}
      items={items}
      onMove={(from, to, how) => {
        setList(which, move(items, from, to));
        const name = labelOf(items[from], data);
        say(`${name} moved to place ${to + 1} of ${items.length}`);
        if (how) refocus(items[from].id, how);
      }}
      render={(r, i, handle) => {
        const name = labelOf(r, data);
        const link = isMenuLink(r);
        const note = noteOf(r, rows, data);
        const renamed = !link && !!r.label;
        if (link && editing === r.id)
          return (
            <div className="p-2">
              <LinkForm
                initial={r}
                pages={pages}
                onCancel={() => setEditing(null)}
                onSave={(l) => {
                  putLink(l);
                  setEditing(null);
                  say(`${l.label} saved`);
                }}
                onRemove={() => {
                  setRows((rs) => rs.filter((x) => x.id !== r.id));
                  setEditing(null);
                  say(`${name} removed`);
                }}
              />
            </div>
          );
        return (
          <div className={cn("flex min-h-[60px] items-center gap-1 py-1.5 pr-1.5 pl-2 sm:gap-2", r.hidden && "bg-paper-2/70")}>
            {handle}
            {!link && editing === r.id ? (
              <RenameField
                current={name}
                original={data.labels[r.id as BuiltinId]}
                onCancel={() => setEditing(null)}
                onDone={(label) => {
                  patch(r.id, (x) => {
                    const { label: _drop, ...rest } = x;
                    return label ? { ...rest, label } : rest;
                  });
                  setEditing(null);
                  say(label ? `Renamed to ${label}` : `${data.labels[r.id as BuiltinId]} uses the store wording again`);
                }}
              />
            ) : (
              <>
                {link && <Link2 className="size-4 shrink-0 text-royal" aria-hidden />}
                <div className={cn("min-w-0 flex-1", r.hidden && "opacity-60")}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={cn("font-semibold", r.hidden && "text-ink-soft")}>{name}</span>
                    {r.hidden && <Tag tone="red">Hidden</Tag>}
                    {link && <Tag tone="blue">Your Link</Tag>}
                    {renamed && <Tag>Renamed</Tag>}
                    {link && r.newTab && <Tag>Opens in New Tab</Tag>}
                  </div>
                  <p className="truncate text-xs text-ink-mute">
                    {link ? `Goes to ${r.href}` : renamed ? `Store wording: ${data.labels[r.id as BuiltinId]} · ${BUILTIN_INFO[r.id as BuiltinId].hint}` : BUILTIN_INFO[r.id as BuiltinId]?.hint}
                    {note && <span className="text-gold-ink"> · {note}</span>}
                    {which === "help" && helpHidden && !r.hidden && <span className="text-gold-ink"> · Hidden because Help is hidden</span>}
                  </p>
                </div>
                {(link || canRename(r.id)) && (
                  <button type="button" onClick={() => setEditing(r.id)} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-ink-soft transition-colors hover:bg-sky hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-royal" aria-label={link ? `Edit ${name}` : `Rename ${name}`}>
                    <Pencil className="size-4" aria-hidden /> <span className="hidden md:inline">{link ? "Edit" : "Rename"}</span>
                  </button>
                )}
                <EyeButton
                  shown={!r.hidden}
                  name={name}
                  onChange={(shown) => {
                    patch(r.id, (x) => {
                      const { hidden: _h, ...rest } = x;
                      return shown ? rest : { ...rest, hidden: true };
                    });
                    say(`${name} ${shown ? "shown" : "hidden"}`);
                  }}
                />
                <MoveButtons i={i} n={items.length} name={name} onMove={(to) => {
                  setList(which, move(items, i, to));
                  say(`${name} moved to place ${to + 1} of ${items.length}`);
                  refocus(r.id, to < i ? "up" : "down");
                }} />
              </>
            )}
          </div>
        );
      }}
      editing={editing}
    />
  );

  return (
    <Card className="p-4 sm:p-5">
      <StepTitle n={1} title="Main Menu">
        Drag a row by its handle (or use the arrows) to change the order. The eye shows or hides an item. Rename changes the name only in the menu. Laptop bar, phone row and phone side menu all follow this list; the phone bar at the bottom (Home, Shop, Search, Cart, Account) always stays.
      </StepTitle>

      <h3 className="mb-2 text-sm font-semibold">In the Bar</h3>
      {list("top", top)}

      <h3 className={cn("mt-6 mb-2 text-sm font-semibold", helpHidden && "text-ink-mute")}>Inside Help{helpHidden ? " (Help is hidden, so these are too)" : ""}</h3>
      {list("help", help)}

      <div className="mt-5">
        {adding ? (
          <LinkForm
            pages={pages}
            onCancel={() => setAdding(false)}
            onSave={(l) => {
              putLink(l);
              setAdding(false);
              say(`${l.label} added ${l.in === "help" ? "inside Help" : "to the bar"}`);
            }}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" size="sm" variant="outline" disabled={links >= MAX_MENU_LINKS} onClick={() => setAdding(true)}>
                <Plus className="size-4" aria-hidden /> Add Link
              </Button>
              <span className="text-xs text-ink-mute">
                {links >= MAX_MENU_LINKS ? `All ${MAX_MENU_LINKS} of your links are used. Remove one to add another (so the menu stays easy to read).` : `${links} of ${MAX_MENU_LINKS} own links used. Link to a page, category, set, custom page, product or another website.`}
              </span>
            </div>
            {!isDefault && (
              <ConfirmButton
                confirmLabel="Yes, Reset the Menu"
                className="inline-flex h-10 items-center rounded-lg px-3 text-sm font-semibold text-ink-soft hover:bg-paper-2 hover:text-ink"
                onConfirm={() => {
                  setRows(() => menuRowsForEditor([]));
                  setEditing(null);
                  say("Menu reset to default. Press Save Menu to keep it.");
                }}
              >
                Reset to Default
              </ConfirmButton>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

/** A list whose rows can be dragged (handle) or moved with buttons. */
function SortableList<T extends { id: string }>({
  which,
  items,
  onMove,
  render,
  editing,
}: {
  which: string;
  items: T[];
  onMove: (from: number, to: number, how?: "up" | "down") => void;
  render: (r: T, i: number, handle: React.ReactNode) => React.ReactNode;
  editing?: string | null;
}) {
  const { drag, over, rowProps, gripProps } = useDragSort((from, to) => onMove(from, to));
  return (
    <ol className="divide-y divide-line rounded-xl border border-line" aria-label={which === "help" ? "Links inside Help" : "Menu items in the bar"}>
      {items.map((r, i) => (
        <li
          key={r.id}
          data-row={r.id}
          {...rowProps(i, editing !== r.id)}
          className={cn("relative bg-paper first:rounded-t-xl last:rounded-b-xl", drag === i && "opacity-40", over === i && drag !== i && "outline-2 -outline-offset-2 outline-royal")}
        >
          {render(r, i, <Grip {...gripProps(i)} />)}
        </li>
      ))}
    </ol>
  );
}

function Categories({ all, cats, setCats, auto, say }: { all: Cat[]; cats: CatRow[]; setCats: (f: (c: CatRow[]) => CatRow[]) => void; auto: boolean; say: (m: string) => void }) {
  const onCats = cats.filter((r) => r.on);
  return (
    <Card className="mt-5 p-4 sm:p-5">
      <StepTitle n={2} title="Categories Inside Shop">
        When shoppers open <b className="font-semibold text-ink">Shop</b>, they see these categories under “Shop by Category”, in this order. Hidden ones still have their own pages. A category with no products for sale is skipped by itself. To rename one, go to{" "}
        <Link href="/admin/categories" className="font-semibold text-royal hover:underline">
          Categories
        </Link>
        .
      </StepTitle>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <Tag tone={auto ? "blue" : "grey"}>{auto ? "Automatic: every category, in Categories order" : "Your own choice and order"}</Tag>
        <span className="text-ink-mute">
          {onCats.length} of {cats.length} shown
        </span>
      </div>
      <SortableList
        which="categories"
        items={cats.map((c) => ({ ...c, id: c.slug }))}
        onMove={(from, to, how) => {
          setCats((xs) => move(xs, from, to));
          say(`${cats[from].name} moved to place ${to + 1} of ${cats.length}`);
          if (how) refocus(cats[from].slug, how);
        }}
        render={(r, i, handle) => (
          <div className={cn("flex min-h-[56px] items-center gap-1 py-1.5 pr-1.5 pl-2 sm:gap-2", !r.on && "bg-paper-2/70")}>
            {handle}
            <span className="w-6 shrink-0 text-center text-sm font-semibold text-ink-mute tabular-nums">{r.on ? onCats.findIndex((c) => c.slug === r.slug) + 1 : ""}</span>
            <div className={cn("min-w-0 flex-1", !r.on && "opacity-60")}>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold">{r.name}</span>
                {!r.on && <Tag tone="red">Hidden</Tag>}
              </div>
              <p className="text-xs text-ink-mute">
                {r.count} {r.count === 1 ? "product" : "products"}
                {r.count === 0 && r.on && <span className="text-gold-ink"> · skipped while it has no products</span>}
              </p>
            </div>
            <EyeButton
              shown={r.on}
              name={r.name}
              onChange={(v) => {
                setCats((xs) => xs.map((x) => (x.slug === r.slug ? { ...x, on: v } : x)));
                say(`${r.name} ${v ? "shown" : "hidden"}`);
              }}
            />
            <MoveButtons
              i={i}
              n={cats.length}
              name={r.name}
              onMove={(to) => {
                setCats((xs) => move(xs, i, to));
                say(`${r.name} moved to place ${to + 1} of ${cats.length}`);
                refocus(r.slug, to < i ? "up" : "down");
              }}
            />
          </div>
        )}
      />
      {onCats.length === 0 && (
        <p className="mt-3 text-sm font-semibold text-gulal" role="alert">
          Show at least one category to save.
        </p>
      )}
      {!auto && (
        <button
          type="button"
          className="mt-4 inline-flex h-10 items-center text-sm font-semibold text-royal hover:underline"
          onClick={() => {
            setCats(() => all.map((c) => ({ ...c, on: c.count > 0 })));
            say("Categories back to automatic");
          }}
        >
          Go Back to Automatic
        </button>
      )}
    </Card>
  );
}
