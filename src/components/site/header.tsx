"use client";
import { BadgePercent, BookOpen, CalendarHeart, Link2, ChevronDown, ChevronRight, Home, LayoutGrid, type LucideIcon, Menu, MessageCircle, Music, Package, RotateCcw, ScrollText, Search, ShoppingBag, Sparkles, Truck, User, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { arrangeMenu, menuLabels, type BuiltinId, type MenuItemSetting } from "@/lib/nav-items";
import type { RibbonItem } from "@/lib/settings-defaults";
import type { ShopLink } from "@/lib/shop-links";
import { cn } from "@/lib/utils";
import { useCart } from "../cart/cart-context";
import { useContent, useImages } from "./content-context";
import { useBottomSpace, useBuyBarOnPage } from "./bottom-bar";

export type MenuFestival = { name: string; slug: string; accent: string };
export type MenuCategory = { name: string; slug: string };

const DOT: Record<string, string> = { gulal: "bg-gulal", gold: "bg-gold", royal: "bg-royal", peacock: "bg-peacock", mor: "bg-mor" };

type Props = {
  ribbon: RibbonItem[];
  ribbonSeconds: number;
  signedIn: boolean;
  isAdmin: boolean;
  categories: MenuCategory[];
  /** Live box/set groups and single items (see shopLinks): only what the store actually sells. */
  sets: ShopLink[];
  festivals: MenuFestival[];
  /** Owner's menu edits (Admin → Shop menu → Main Menu): order, hidden items, extra links. Empty = default menu. */
  menuItems?: MenuItemSetting[];
  /** Admin → Settings → Show Offers and Discounts. false = no Deals item anywhere in the menu. */
  promotions?: boolean;
};

export function Header({ ribbon, ribbonSeconds, signedIn, isAdmin, categories, sets, festivals, menuItems, promotions = true }: Props) {
  const copy = useContent().nav;
  const logo = useImages()["brand.logo"];
  const cart = useCart();
  const router = useRouter();
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const [search, setSearch] = useState(false);
  const [q, setQ] = useState("");
  const [bump, setBump] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const drawerRef = useRef<HTMLElement>(null);
  const buyBar = useBuyBarOnPage();
  const hideTabs = /^\/(checkout|login)(\/|$)/.test(pathname) || (pathname.startsWith("/p/") && buyBar);
  useBottomSpace(!hideTabs);

  useEffect(() => {
    setMenu(false);
    setSearch(false);
  }, [pathname]);
  useEffect(() => {
    if (!cart.count) return;
    setBump(true);
    const t = setTimeout(() => setBump(false), 700);
    return () => clearTimeout(t);
  }, [cart.count]);
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setMenu(false);
      if (e.key !== "Tab") return;
      // Keep Tab inside the open phone menu (it is a modal dialog).
      const box = drawerRef.current;
      if (!box) return;
      const items = [...box.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || !box.contains(at))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !box.contains(at))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);
  // Phone menu focus: into the menu when it opens, back to the menu button when it closes.
  useEffect(() => {
    if (menu) requestAnimationFrame(() => closeBtn.current?.focus({ preventScroll: true }));
    else if (wasOpen.current) menuBtn.current?.focus({ preventScroll: true });
    wasOpen.current = menu;
  }, [menu]);
  useEffect(() => {
    document.body.style.overflow = menu ? "hidden" : "";
    return () => void (document.body.style.overflow = "");
  }, [menu]);

  const cats = categories.filter((c) => c.slug !== "bhakti-boxes-kits");
  // Top-level menu: boxes and single items get their own links; any other sets go under "Kits & sets".
  const boxes = sets.find((s) => s.slug === "bhakti-boxes");
  const items = sets.find((s) => s.slug === "items");
  const kits = sets.filter((s) => s !== boxes && s !== items);
  // The owner's own names for built-in items (Admin → Shop menu), else the Store text wording. Renamed sets
  // (Bhakti Boxes, single items) carry the new name everywhere: bar, Shop panel, phone chips and drawer.
  const own = menuLabels(menuItems);
  const L = (id: BuiltinId, fallback: string) => own[id] ?? fallback;
  const setLeaf = (s: ShopLink): NavEntry => ({ id: `set:${s.slug}`, label: s.slug === "bhakti-boxes" ? L("boxes", s.label) : s.slug === "items" ? L("items", s.label) : s.label, href: s.href, slug: s.slug, chip: true });
  /**
   * THE menu: desktop row, phone drawer and phone chip row all render from this one list.
   * `defaults` is the built-in menu; the owner's order / hidden items / extra links are applied by arrangeMenu (nav-items.ts).
   */
  const defaults: NavEntry[] = [
    {
      id: "shop",
      label: L("shop", copy.shop),
      href: "/shop",
      columns: [
        { label: copy.byType, items: sets.map(setLeaf) },
        { label: copy.byCategory, items: cats.map((c) => ({ id: `cat:${c.slug}`, label: c.name, href: `/shop?category=${c.slug}` })) },
      ],
    },
    ...[boxes, items].filter((s) => !!s).map(setLeaf),
    ...(kits.length ? [{ id: "kits", label: L("kits", copy.kits), items: kits.map(setLeaf) }] : []),
    { id: "new", label: L("newLaunches", copy.newLaunches), href: "/new", icon: Sparkles, hint: copy.newHint, chip: true },
    ...(promotions ? [{ id: "deals", label: L("deals", copy.deals), href: "/deals", dot: "bg-gulal", icon: BadgePercent, hint: copy.dealsHint, chip: true, tone: "gulal" } as NavEntry] : []),
    ...festivals.map((f) => ({ id: `page:${f.slug}`, label: f.name, href: `/c/${f.slug}`, dot: DOT[f.accent] ?? "bg-gulal", icon: CalendarHeart, hint: copy.specialHint, chip: true })),
    { id: "events", label: L("events", copy.events), href: "/events", icon: Music, hint: copy.eventsHint, chip: true },
    { id: "scriptures", label: L("scriptures", copy.scriptures), href: "/scriptures", icon: ScrollText, hint: copy.scripturesHint, chip: true },
    { id: "about", label: L("about", copy.about), href: "/about", icon: BookOpen, hint: copy.aboutHint, chip: true },
    {
      id: "help",
      label: L("help", copy.help),
      align: "right",
      items: [
        { id: "track", label: L("track", copy.track), href: "/track", icon: Truck, chip: true },
        { id: "orders", label: L("orders", copy.orders), href: signedIn ? "/account" : "/login?next=/account", icon: Package },
        { id: "contact", label: L("contact", copy.contact), href: "/contact", icon: MessageCircle },
        { id: "shipping", label: L("shipping", copy.shipping), href: "/shipping", icon: RotateCcw },
      ],
    },
  ];
  const nav = arrangeMenu(defaults, menuItems, (l): NavEntry => ({ id: l.id, label: l.label, href: l.href, newTab: l.newTab, icon: Link2, chip: true }));
  const quick = chipsOf(nav);
  const drawer = drawerOf(nav, copy.explore);
  const navLink = (active: boolean) => cn("vv-menu-item flex items-center gap-2 py-3 text-[1.0625rem] font-medium whitespace-nowrap transition-colors hover:text-gold", active ? "font-bold text-gold" : "text-white");
  const isActive = (href: string) => pathname === href.split("?")[0];

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    setSearch(false);
    setMenu(false);
    router.push(term ? `/shop?q=${encodeURIComponent(term)}` : "/shop");
  };

  const iconBtn = "grid size-10 place-items-center rounded-full transition-colors hover:bg-sky";

  return (
    <>
      {ribbon.length > 0 && (
        <div className="marquee-wrap overflow-hidden bg-royal text-white" aria-label="Store announcements" data-vv-section="/admin/ribbon" data-vv-label="Edit ribbon" data-s="ribbon">
          <div className="marquee py-2 text-[0.8125rem]" style={{ animationDuration: `${ribbonSeconds}s` }}>
            {[0, 1].map((k) => (
              <div key={k} className="flex shrink-0" aria-hidden={k === 1}>
                {Array.from({ length: Math.max(2, Math.ceil(8 / ribbon.length)) }).flatMap((_, i) =>
                  ribbon.map((r, j) => (
                    <span key={`${i}-${j}`} className="flex items-center gap-6 pr-6 whitespace-nowrap">
                      {r.href ? (
                        <Link href={r.href} tabIndex={k === 1 ? -1 : undefined} className="underline decoration-white/40 underline-offset-4 hover:decoration-white">
                          {r.text}
                        </Link>
                      ) : (
                        r.text
                      )}
                      <svg viewBox="0 0 10 10" className="vv-twinkle size-2 fill-gold" aria-hidden style={{ animationDelay: `${(j % 4) * 0.6}s` }}>
                        <path d="M5 0l1.2 3.8L10 5 6.2 6.2 5 10 3.8 6.2 0 5l3.8-1.2z" />
                      </svg>
                    </span>
                  )),
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <header className="vv-header sticky top-0 z-[300] border-b border-line bg-paper lg:border-b-0" data-s="header">
        {/* Top row: search · logo (centre) · account and cart */}
        <div className="wrap grid h-[76px] grid-cols-[1fr_auto_1fr] items-center gap-3 sm:h-[92px] lg:h-[120px]">
          <div className="flex items-center gap-1">
            <button ref={menuBtn} className={cn(iconBtn, "-ml-2 lg:hidden")} onClick={() => setMenu(true)} aria-label="Open menu" aria-expanded={menu}>
              <Menu className="size-5" />
            </button>
            <button className={cn(iconBtn, "lg:hidden")} onClick={() => setSearch((s) => !s)} aria-label="Search" aria-expanded={search}>
              <Search className="size-5" />
            </button>
            <form onSubmit={submitSearch} className="hidden w-full max-w-[19rem] lg:block" role="search">
              <label className="flex h-11 items-center gap-2 rounded-full border border-line bg-paper-2 px-4 transition-colors focus-within:border-royal hover:border-line-strong">
                <Search className="size-4 shrink-0 text-ink-mute" aria-hidden />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={copy.searchPlaceholder} className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-mute" aria-label="Search products" />
              </label>
            </form>
          </div>

          <Link href="/" className="justify-self-center" aria-label="VedicVisa home">
            <Image src={logo} data-vv-img="brand.logo" alt="VedicVisa" width={900} height={591} priority className="h-[64px] w-auto sm:h-[74px] lg:h-[100px]" />
          </Link>

          <div className="flex items-center justify-end gap-1">
            {isAdmin && (
              <Link href="/admin" className="mr-1 hidden rounded-full border border-line px-3 py-1.5 text-sm text-ink-soft hover:text-ink md:block">
                Admin
              </Link>
            )}
            <Link href={signedIn ? "/account" : "/login"} className={iconBtn} aria-label={signedIn ? "Your account" : "Log in"}>
              <User className="size-5" />
            </Link>
            <button onClick={() => cart.setOpen(true)} className={cn(iconBtn, "relative -mr-2")} aria-label={`Cart, ${cart.count} items`}>
              <ShoppingBag className="size-5" />
              {bump && (
                <span className="vv-burst pointer-events-none absolute inset-0" aria-hidden>
                  {[0, 60, 120, 180, 240, 300].map((r, i) => (
                    <span key={r} style={{ ["--r" as string]: `${r}deg`, background: i % 2 ? "var(--color-gulal)" : "var(--color-gold)" }} />
                  ))}
                </span>
              )}
              {cart.count > 0 && (
                <span className={cn("absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-gold px-1 text-[11px] font-bold text-shyam transition-transform duration-[var(--dur-short)]", bump && "scale-125")}>
                  {cart.count}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Second row (desktop): the menu */}
        <nav className="vv-menu hidden bg-shyam lg:block" aria-label="Main" data-s="menu">
          <ul className="wrap flex h-14 items-center justify-center gap-6 xl:gap-9">
            {nav.map((e) => (
              <li key={e.id}>
                {e.columns ? (
                  <Dropdown label={e.label} active={pathname === e.href} pathname={pathname} wide>
                    <div className="grid grid-cols-[1fr_1.6fr] gap-6">
                      <div>
                        <p className="mb-3 text-xs font-bold tracking-[0.08em] text-ink-mute uppercase">{e.columns[0].label}</p>
                        <ul className="space-y-1">
                          {e.columns[0].items.map((s) => (
                            <li key={s.id}>
                              <Link href={s.href!} className="font-display block py-1 text-xl text-ink hover:text-ink">
                                {s.label}
                              </Link>
                            </li>
                          ))}
                        </ul>
                        <Link href={e.href!} className="mt-4 inline-flex items-center gap-1 py-1 text-[1.0625rem] font-bold text-royal underline-offset-4 hover:underline">
                          {copy.shopAll} <ChevronRight className="size-5" aria-hidden />
                        </Link>
                      </div>
                      <div>
                        <p className="mb-3 text-xs font-bold tracking-[0.08em] text-ink-mute uppercase">{e.columns[1].label}</p>
                        <ul className={cn("gap-x-6", e.columns[1].items.length > 9 ? "columns-2" : "")} data-vv-section="/admin/menu" data-vv-label="Edit menu">
                          {e.columns[1].items.map((c) => (
                            <li key={c.id}>
                              <Link href={c.href!} className="block py-1 text-[0.95rem] text-ink-soft hover:text-ink">
                                {c.label}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </Dropdown>
                ) : e.items ? (
                  <Dropdown label={e.label} active={e.align === "right" && e.items.some((c) => c.id !== "orders" && isActive(c.href!))} pathname={pathname} alignRight={e.align === "right"}>
                    <ul className={e.align === "right" ? "space-y-0.5" : "space-y-1"}>
                      {e.items.map((c) => (
                        <li key={c.id}>
                          <Link
                            href={c.href!}
                            {...newTab(c)}
                            className={e.align === "right" ? "block rounded-lg px-2 py-1.5 text-[0.95rem] whitespace-nowrap text-ink-soft hover:bg-sky/60 hover:text-ink" : "font-display block py-1 text-xl whitespace-nowrap text-ink hover:text-ink"}
                          >
                            {c.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </Dropdown>
                ) : (
                  <Link href={e.href!} {...newTab(e)} aria-current={!e.slug && isActive(e.href!) ? "page" : undefined} className={navLink(!e.slug && isActive(e.href!))}>
                    {e.dot && <span className={cn("size-1.5 rounded-full", e.dot)} aria-hidden />}
                    {e.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </nav>

        {search && (
          <form className="border-t border-line bg-paper lg:hidden" onSubmit={submitSearch} role="search">
            <div className="wrap flex items-center gap-3 py-3">
              <Search className="size-5 text-ink-mute" aria-hidden />
              <input ref={searchInput} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={copy.searchPlaceholder} className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-mute" aria-label="Search products" />
              <button type="button" onClick={() => setSearch(false)} className={iconBtn} aria-label="Close search">
                <X className="size-5" />
              </button>
            </div>
          </form>
        )}
      </header>

      {/* Phones: everything the desktop menu has, as one swipeable chip row (scrolls away with the page) */}
      <Suspense fallback={<QuickNav items={quick} here={pathname} />}>
        <QuickNavLive items={quick} pathname={pathname} />
      </Suspense>

      {/* Phones: bottom tab bar (the product page swaps it for its buy bar) */}
      {!hideTabs && (
        <nav className="vv-tabbar fixed inset-x-0 bottom-0 z-[340] border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden" aria-label="Phone" data-s="tabbar">
          <ul className="grid h-16 grid-cols-5">
            <TabLink href="/" label={copy.tabHome} active={pathname === "/"} icon={Home} />
            <TabLink href="/shop" label={copy.tabShop} active={pathname === "/shop"} icon={LayoutGrid} />
            <li>
              <button
                type="button"
                onClick={() => {
                  setMenu(false);
                  setSearch(true);
                  window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
                  requestAnimationFrame(() => searchInput.current?.focus());
                }}
                className={tabCls(search)}
                aria-expanded={search}
              >
                <Search className="size-[22px]" aria-hidden />
                {copy.tabSearch}
              </button>
            </li>
            <li>
              <button type="button" onClick={() => cart.setOpen(true)} className={tabCls(false)} aria-label={`${copy.tabCart}, ${cart.count} items`}>
                <span className="relative">
                  <ShoppingBag className="size-[22px]" aria-hidden />
                  {cart.count > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-gold px-1 text-[10px] font-bold text-shyam">{cart.count}</span>
                  )}
                </span>
                {copy.tabCart}
              </button>
            </li>
            <TabLink href={signedIn ? "/account" : "/login"} label={signedIn ? copy.tabAccount : copy.tabLogin} active={pathname.startsWith("/account")} icon={User} />
          </ul>
        </nav>
      )}

      {/* Phone menu (built from `nav`): set tiles + categories, Explore rows (new, deals, pages, about), Help rows, account */}
      <div className={cn("fixed inset-0 z-[400] overflow-hidden lg:hidden", !menu && "pointer-events-none invisible")} role="dialog" aria-modal="true" aria-label={copy.menuTitle} aria-hidden={!menu} inert={!menu}>
        <div className={cn("absolute inset-0 bg-shyam/45 backdrop-blur-[2px] transition-opacity", menu ? "opacity-100" : "opacity-0")} onClick={() => setMenu(false)} />
        <nav
          ref={drawerRef}
          className={cn(
            "vv-drawer absolute inset-y-0 left-0 flex w-[88%] max-w-sm flex-col overflow-y-auto bg-paper pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] shadow-float transition-transform duration-[var(--dur-long)] ease-[var(--ease-out)]",
            menu ? "translate-x-0" : "-translate-x-full",
          )}
          data-open={menu || undefined}
          aria-label="Mobile"
        >
          {/* Top: logo, close, search, on a soft gradient with the brand edge */}
          <div className="vv-drawer-top relative px-4 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-4">
            <div className="mb-3 flex items-center justify-between">
              <Image src={logo} data-vv-img="brand.logo" alt="VedicVisa" width={900} height={591} className="h-12 w-auto" />
              <button ref={closeBtn} onClick={() => setMenu(false)} className="grid size-10 place-items-center rounded-full bg-paper/80 shadow-lift" aria-label="Close menu">
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={submitSearch} role="search">
              <label className="flex h-12 items-center gap-2 rounded-full border border-line bg-paper px-4 shadow-lift focus-within:border-royal">
                <Search className="size-4 text-royal" aria-hidden />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={copy.searchPlaceholder} className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-mute" aria-label="Search products" />
              </label>
            </form>
          </div>

          <div className="space-y-6 px-4 pt-5">
            {drawer.map((block, bi) =>
              block.kind === "shop" ? (
                <section key={block.entry.id} className="space-y-5">
                  {/* Sets and single items as bold colour tiles */}
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <p className="vv-drawer-kicker">{block.entry.columns![0].label}</p>
                      <Link href={block.entry.href!} className="-mr-1 inline-flex min-h-11 items-center gap-1 px-1 text-base font-bold text-royal">
                        {copy.shopAll} <ChevronRight className="size-5" aria-hidden />
                      </Link>
                    </div>
                    <ul className="grid grid-cols-2 gap-2.5">
                      {block.entry.columns![0].items.map((s, i) => (
                        <li key={s.id} className="vv-drawer-item" style={{ ["--i" as string]: i }}>
                          <Link href={s.href!} className={cn("relative flex h-[5.5rem] flex-col justify-end overflow-hidden rounded-2xl p-3 transition-transform active:scale-[0.97]", TILE[i % TILE.length])}>
                            <span className="deva pointer-events-none absolute -top-2 -right-1 text-[3.4rem] leading-none opacity-20" lang="sa" aria-hidden>
                              {SET_WORD[s.slug ?? ""] ?? "॥"}
                            </span>
                            <span className="relative font-display text-[1.15rem] leading-tight">{s.label}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                  {block.entry.columns![1].items.length > 0 && (
                    <div className="vv-drawer-item" style={{ ["--i" as string]: 4 }}>
                      <p className="vv-drawer-kicker mb-2">{block.entry.columns![1].label}</p>
                      <div className="flex flex-wrap gap-2">
                        {block.entry.columns![1].items.map((c, i) => (
                          <Link key={c.id} href={c.href!} className={cn("inline-flex h-10 shrink-0 items-center rounded-full border-2 bg-paper px-3.5 text-sm font-bold whitespace-nowrap text-ink", CHIP[i % CHIP.length])}>
                            {c.label}
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              ) : (
                <section key={block.title} className="vv-drawer-item" style={{ ["--i" as string]: 5 + bi }}>
                  <p className="vv-drawer-kicker mb-1.5">{block.title}</p>
                  <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-paper-2/60">
                    {block.rows.map((r) => {
                      const Icon = r.icon ?? ChevronRight;
                      return (
                        <li key={r.id}>
                          <Link href={r.href!} {...newTab(r)} aria-current={isActive(r.href!) ? "page" : undefined} className="flex min-h-14 items-center gap-3 px-3.5 py-2.5 text-ink active:bg-sky aria-[current=page]:bg-sky/70">
                            <span className={cn("relative grid size-9 shrink-0 place-items-center rounded-full shadow-lift", r.tone === "gulal" ? "bg-gulal-soft text-gulal" : "bg-paper text-royal")}>
                              <Icon className="size-[18px]" aria-hidden />
                              {r.dot && r.tone !== "gulal" && <span className={cn("absolute top-0 right-0 size-2 rounded-full ring-2 ring-paper", r.dot)} aria-hidden />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[1rem] leading-snug font-bold">{r.label}</span>
                              {r.hint && <span className="block truncate text-[0.8125rem] text-ink-mute">{r.hint}</span>}
                            </span>
                            <ChevronRight className="size-4 shrink-0 text-ink-mute" aria-hidden />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ),
            )}

            <div className="vv-drawer-item flex flex-col gap-2" style={{ ["--i" as string]: 5 + drawer.length }}>
              <Link href={signedIn ? "/account" : "/login"} className="flex h-12 items-center justify-center gap-2 rounded-full bg-gold font-bold text-shyam shadow-lift">
                <User className="size-4" aria-hidden /> {signedIn ? copy.accountButton : copy.loginButton}
              </Link>
              {isAdmin && (
                <Link href="/admin" className="flex h-11 items-center justify-center rounded-full border border-line font-bold text-gold-ink">
                  Admin Panel
                </Link>
              )}
            </div>
          </div>

          <p className="deva mt-auto px-4 pt-8 text-center text-2xl text-gulal" lang="sa">
            धार्यते इति धर्मः
          </p>
        </nav>
      </div>
    </>
  );
}

type QuickItem = { href: string; label: string; dot?: string; newTab?: boolean };

/** Owner-added links can open in a new tab. */
const newTab = (e: { newTab?: boolean }) => (e.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {});

type NavEntry = {
  id: string;
  label: string;
  href?: string;
  /** Set/group slug (boxes, items, japa-sets…) for its Sanskrit tile word. */
  slug?: string;
  dot?: string;
  icon?: LucideIcon;
  /** Short line under the label in the phone menu. */
  hint?: string;
  tone?: "gulal";
  /** Shown in the phone chip row under the header. */
  chip?: boolean;
  align?: "right";
  /** Owner-added link set to open in a new tab. */
  newTab?: boolean;
  /** A small menu (Kits & sets, Help). */
  items?: NavEntry[];
  /** The big Shop panel: [sets, categories]. */
  columns?: { label: string; items: NavEntry[] }[];
};

/** Phone chip row: every entry marked `chip`, in menu order, each link once. */
function chipsOf(nav: NavEntry[]): QuickItem[] {
  const seen = new Set<string>();
  const out: QuickItem[] = [];
  const walk = (list: NavEntry[]) => {
    for (const e of list) {
      if (e.chip && e.href && !seen.has(e.href)) {
        seen.add(e.href);
        out.push({ href: e.href, label: e.label, dot: e.dot, newTab: e.newTab });
      }
      e.columns?.forEach((c) => walk(c.items));
      if (e.items) walk(e.items);
    }
  };
  walk(nav);
  return out;
}

type DrawerBlock = { kind: "shop"; entry: NavEntry } | { kind: "rows"; title: string; rows: NavEntry[] };

/**
 * Phone drawer: the Shop panel as tiles + category chips, every other top-level link as a row
 * under "Explore", and each small menu (Help…) as its own list. Links already on screen are not repeated.
 */
function drawerOf(nav: NavEntry[], exploreTitle: string): DrawerBlock[] {
  const seen = new Set<string>();
  const blocks: DrawerBlock[] = [];
  const explore: NavEntry[] = [];
  const groups: DrawerBlock[] = [];
  for (const e of nav) {
    if (e.columns) {
      blocks.push({ kind: "shop", entry: e });
      e.columns.forEach((c) => c.items.forEach((i) => i.href && seen.add(i.href)));
    }
  }
  for (const e of nav) {
    if (e.columns) continue;
    if (e.items) {
      const rows = e.items.filter((i) => i.href && !seen.has(i.href));
      rows.forEach((i) => seen.add(i.href!));
      if (rows.length) groups.push({ kind: "rows", title: e.label, rows });
    } else if (e.href && !seen.has(e.href)) {
      seen.add(e.href);
      explore.push(e);
    }
  }
  if (explore.length) blocks.push({ kind: "rows", title: exploreTitle, rows: explore });
  return [...blocks, ...groups];
}


function QuickNavLive({ items, pathname }: { items: QuickItem[]; pathname: string }) {
  const params = useSearchParams().toString();
  return <QuickNav items={items} here={params ? `${pathname}?${params}` : pathname} />;
}

/** Phone chip row: sets, new, deals, custom pages, track. The chip for the page you're on is filled. */
function QuickNav({ items, here }: { items: QuickItem[]; here: string }) {
  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => {
    // Sideways only: scrollIntoView could also move the page.
    const r = ref.current;
    const chip = r?.querySelector<HTMLElement>("[aria-current=page]");
    if (r && chip) r.scrollLeft = chip.offsetLeft - (r.clientWidth - chip.offsetWidth) / 2;
  }, [here]);
  return (
    <nav className="border-b border-line bg-paper lg:hidden" aria-label="Quick links" data-s="menu.phone">
      <ul ref={ref} className="no-scrollbar relative flex snap-x scroll-px-[var(--gutter)] gap-2 overflow-x-auto px-[var(--gutter)] py-2">
        {items.map((l) => {
          const on = here === l.href;
          return (
            <li key={l.href} className="shrink-0 snap-start">
              <Link
                href={l.href}
                {...newTab(l)}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-[0.9375rem] font-bold whitespace-nowrap transition-colors",
                  on ? "border-shyam bg-shyam text-white" : "border-line bg-paper-2 text-ink active:bg-sky",
                )}
              >
                {l.dot && <span className={cn("size-1.5 rounded-full", l.dot)} aria-hidden />}
                {l.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const tabCls = (active: boolean) =>
  cn("flex h-full w-full flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors", active ? "text-royal" : "text-ink-soft active:text-ink");

function TabLink({ href, label, active, icon: Icon }: { href: string; label: string; active: boolean; icon: typeof Home }) {
  return (
    <li>
      <Link href={href} aria-current={active ? "page" : undefined} className={tabCls(active)}>
        <Icon className="size-[22px]" aria-hidden strokeWidth={active ? 2.4 : 2} />
        {label}
      </Link>
    </li>
  );
}

/** Phone menu tiles cycle through the brand colours; each set gets its Sanskrit word as a watermark. */
const TILE = ["bg-royal text-white", "bg-peacock text-white", "bg-gulal text-white", "bg-mor text-white", "bg-gold text-shyam"];
const CHIP = ["border-royal/25", "border-peacock/30", "border-gulal/30", "border-gold/50", "border-mor/30"];
const SET_WORD: Record<string, string> = { "bhakti-boxes": "भक्ति", items: "माला", "japa-sets": "जप", "shringar-kits": "श्रृंगार" };

/** Desktop menu item with a panel: opens on hover or click, closes on leave, Escape, outside click or navigation. */
function Dropdown({ label, active, pathname, wide, alignRight, children }: { label: string; active: boolean; pathname: string; wide?: boolean; alignRight?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClick);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        className={cn("vv-menu-item flex items-center gap-1 py-3 text-[1.0625rem] font-medium whitespace-nowrap transition-colors hover:text-gold", active ? "font-bold text-gold" : "text-white")}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
      >
        {label}
        <ChevronDown className={cn("size-4 transition-transform duration-[var(--dur-short)]", open && "rotate-180")} aria-hidden />
      </button>
      <div
        className={cn(
          "absolute top-full z-10 pt-1 transition duration-[var(--dur-short)]",
          wide ? "left-0 w-[38rem]" : alignRight ? "right-0 min-w-56" : "left-1/2 min-w-52 -translate-x-1/2",
          open ? "visible opacity-100" : "invisible translate-y-1 opacity-0",
        )}
      >
        <div className={cn("rounded-2xl border border-line bg-paper shadow-float", wide ? "p-6" : "p-3")}>{children}</div>
      </div>
    </div>
  );
}
