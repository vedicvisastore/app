"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Download, Plus } from "lucide-react";
import Link from "next/link";
import { Fragment, Suspense, useState } from "react";
import { Button, ButtonLink, Media, ProductArt, Spinner , PageLoader } from "@/components/ui";
import { useTRPC } from "@/lib/trpc/client";
import { adminLabel, cn, inr } from "@/lib/utils";
import { anyOf, FilterBar, type FilterDef, paise, useUrlSearch, useUrlState } from "../_filters";
import { useDuplicateProduct } from "../_duplicate";
import { Card, NumberCell, PageHeader, Tabs, Toggle, useToast } from "../_ui";
import { loadBoxContentsPdf, loadExcelCatalogue } from "@/lib/browser-libs";

const SHOWN = anyOf("Any", [
  { value: "public", label: "In store" },
  { value: "hidden", label: "Hidden" },
]);
const PACK = anyOf("Any", [
  { value: "out", label: "Can't pack any" },
  { value: "low", label: "Low (1 to 5)" },
  { value: "ok", label: "More than 5" },
  { value: "none", label: "No limit" },
]);
const MARGIN = anyOf("Any", [
  { value: "under50", label: "Under 50%" },
  { value: "over50", label: "50% and over" },
]);
const ALSO = anyOf("Any", [
  { value: "pinned", label: "Pinned to top" },
  { value: "sale", label: "On sale (MRP shown)" },
  { value: "nophoto", label: "No photo yet" },
]);
const SORTS = [
  { value: "pin", label: "Pinned first" },
  { value: "name", label: "Name A to Z" },
  { value: "price-high", label: "Price high to low" },
  { value: "price-low", label: "Price low to high" },
  { value: "earn", label: "You earn the most" },
  { value: "margin-low", label: "Lowest margin first" },
  { value: "pack-low", label: "Fewest can pack" },
];

function Bundles() {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const [view, setView] = useState<"cards" | "matrix">("cards");
  const [group, setGroup] = useState("all");
  const [open, setOpen] = useState<number | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const bundles = useQuery(trpc.admin.products.queryOptions({ kind: "bundle" }));
  const singles = useQuery({ ...trpc.admin.products.queryOptions({ kind: "single" }), enabled: view === "matrix" });
  const dup = useDuplicateProduct();
  const quick = useMutation(
    trpc.admin.quickUpdate.mutationOptions({
      onSuccess: (_d, v) => {
        qc.invalidateQueries({ queryKey: trpc.admin.products.queryKey() });
        toast(v.visibility === "hidden" ? "Hidden from the store" : v.visibility === "public" ? "Showing in the store" : "Saved");
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );

  const list = bundles.data ?? [];
  const groups = [...new Set(list.map((b) => b.bundleGroup ?? "Other sets"))];
  const url = useUrlState();
  const [q, setQ] = useUrlSearch(url);
  const f = (k: string) => url.get(k);
  const min = paise(url, "min");
  const max = paise(url, "max");
  /** Your cost of a box = original price (its contents, packing included) + other costs (POC). */
  const costOf = (b: { componentCost: number; otherCost: number }) => b.componentCost + b.otherCost;
  const marginOf = (b: { price: number; componentCost: number; otherCost: number }) => (b.price ? ((b.price - costOf(b)) / b.price) * 100 : 0);
  type B = (typeof list)[number];
  const sorts: Record<string, (a: B, b: B) => number> = {
    name: (a, b) => adminLabel(a).localeCompare(adminLabel(b), "en", { sensitivity: "base" }),
    "price-high": (a, b) => b.price - a.price,
    "price-low": (a, b) => a.price - b.price,
    earn: (a, b) => b.price - costOf(b) - (a.price - costOf(a)),
    "margin-low": (a, b) => marginOf(a) - marginOf(b),
    "pack-low": (a, b) => (a.available ?? Infinity) - (b.available ?? Infinity),
  };
  const shown = list
    .filter((b) => group === "all" || (b.bundleGroup ?? "Other sets") === group)
    .filter((b) => !q.trim() || `${b.name} ${b.adminName ?? ""} ${b.sku} ${b.components.map((c) => c.name).join(" ")}`.toLowerCase().includes(q.trim().toLowerCase()))
    .filter((b) => (f("shown") === "public" ? b.visibility === "public" : f("shown") === "hidden" ? b.visibility !== "public" : true))
    .filter((b) => {
      switch (f("pack")) {
        case "out": return b.available === 0;
        case "low": return b.available != null && b.available >= 1 && b.available <= 5;
        case "ok": return b.available != null && b.available > 5;
        case "none": return b.available == null;
        default: return true;
      }
    })
    .filter((b) => (f("margin") === "under50" ? marginOf(b) < 50 : f("margin") === "over50" ? marginOf(b) >= 50 : true))
    .filter((b) => !f("has") || b.components.some((c) => String(c.productId) === f("has")))
    .filter((b) => (f("also") === "pinned" ? b.pinRank != null : f("also") === "sale" ? b.mrp != null && b.mrp > b.price : f("also") === "nophoto" ? b.images.length === 0 : true))
    .filter((b) => (min == null || b.price >= min) && (max == null || b.price <= max));
  if (sorts[f("sort")]) shown.sort(sorts[f("sort")]);
  const items = [...new Map(list.flatMap((b) => b.components).map((c) => [c.productId, c.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const defs: FilterDef[] = [
    { key: "shown", label: "Visibility", kind: "select", options: SHOWN },
    { key: "pack", label: "Can pack now", kind: "select", options: PACK },
    { key: "margin", label: "Margin", kind: "select", options: MARGIN },
    { key: "has", label: "Has this item", kind: "select", options: anyOf("Any item", items.map(([id, name]) => ({ value: String(id), label: name }))), searchable: true },
    { key: "also", label: "Show only", kind: "select", options: ALSO },
    { key: "min", label: "Price from", kind: "money" },
    { key: "max", label: "Price up to", kind: "money" },
  ];

  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      const [{ buildBoxContentsPdf }, { downloadBlob }] = await Promise.all([loadBoxContentsPdf(), loadExcelCatalogue()]);
      const items = (singles.data ?? []).map((p) => ({ id: p.id, label: adminLabel(p), cost: p.cost, visibility: p.visibility }));
      const boxes = list.map((b) => ({ id: b.id, label: adminLabel(b), price: b.price, componentCost: costOf(b), visibility: b.visibility, components: b.components }));
      downloadBlob(buildBoxContentsPdf(items, boxes), `vedicvisa-box-contents-${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Boxes & sets"
        description="Every box and set, with what it costs you and what you earn. Tap one to see what’s inside. Use the switch to show it in the store or hide it (hidden boxes keep their contents, sales and stock)."
        actions={<ButtonLink href="/admin/products/new?kind=bundle" size="sm"><Plus className="size-4" /> New box</ButtonLink>}
      />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={view}
          onChange={setView}
          items={[
            { value: "cards", label: "List" },
            { value: "matrix", label: "Compare contents" },
          ]}
        />
        {view === "matrix" && (
          <Button size="sm" variant="outline" onClick={downloadPdf} disabled={pdfBusy || singles.isLoading || !list.length}>
            {pdfBusy ? <Spinner /> : <Download className="size-4" aria-hidden />} Download PDF
          </Button>
        )}
      </div>
      {bundles.isLoading && <PageLoader />}

      {view === "cards" && (
        <>
          <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto">
            {[["all", `All (${list.length})`] as const, ...groups.map((g) => [g, `${g} (${list.filter((b) => (b.bundleGroup ?? "Other sets") === g).length})`] as const)].map(([key, label]) => (
              <button key={key} onClick={() => setGroup(key)} className={cn("shrink-0 rounded-full border px-4 py-2 text-sm whitespace-nowrap", group === key ? "border-ink bg-ink text-white" : "border-line text-ink-soft hover:border-ink")}>
                {label}
              </button>
            ))}
          </div>

          <Card className="divide-y divide-line overflow-hidden">
            <div>
              <FilterBar
                url={url}
                q={q}
                onQ={setQ}
                placeholder="Search box name, SKU or an item inside"
                defs={defs}
                sorts={SORTS}
                summary={
                  <>
                    <b className="font-semibold text-ink">{shown.length}</b> {shown.length === 1 ? "box" : "boxes"}
                  </>
                }
              />
            </div>
            <div className="hidden grid-cols-[minmax(0,2.2fr)_repeat(3,minmax(0,1fr))_2rem_auto] gap-3 bg-sky/40 px-4 py-2.5 text-xs font-bold text-ink-soft md:grid">
              <span>Box</span>
              <span className="text-right">Price</span>
              <span className="text-right">You earn</span>
              <span className="text-right">Can pack</span>
              <span />
              <span className="w-[6.5rem]">In store</span>
            </div>
            {shown.map((b) => {
              const profit = b.price - costOf(b);
              const margin = b.price ? Math.round((profit / b.price) * 100) : 0;
              const visible = b.components.filter((c) => c.visibility === "public");
              const internal = b.components.filter((c) => c.visibility !== "public");
              const isOpen = open === b.id;
              return (
                <div key={b.id}>
                  <div className={cn("flex items-center gap-3 pr-4 hover:bg-sky/30", b.visibility !== "public" && "bg-paper-2/60")}>
                  <button
                    onClick={() => setOpen(isOpen ? null : b.id)}
                    aria-expanded={isOpen}
                    className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 pl-4 text-left md:grid-cols-[minmax(0,2.2fr)_repeat(3,minmax(0,1fr))_2rem]"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="h-12 w-10 shrink-0 overflow-hidden rounded-lg bg-sky">
                        {b.images[0] ? <Media src={b.images[0]} alt="" className="h-full w-full object-cover" /> : <ProductArt name={b.name} seed={b.id} />}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-bold">{adminLabel(b)}</span>
                        {b.adminName && <span className="block truncate text-xs text-ink-soft">Customers see: {b.name}</span>}
                        <span className="flex flex-wrap items-center gap-x-2 text-xs text-ink-mute">
                          <span>{visible.length} items</span>
                          {b.visibility !== "public" && <span className="rounded-full bg-line px-1.5 text-ink-soft">Hidden</span>}
                          {b.pinRank != null && <span className="rounded-full bg-haldi-soft px-1.5 text-gold-ink">Pinned #{b.pinRank}</span>}
                        </span>
                        {b.shortItems.length > 0 && (
                          <span className="block truncate text-xs font-semibold text-gulal">
                            Can&apos;t pack: {b.shortItems.map((c) => `${c.name} (${c.stock} left)`).join(", ")}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="text-right text-sm tabular-nums md:hidden">
                      <b>{inr(b.price)}</b>
                      <span className={cn("block text-xs", margin < 50 ? "text-gulal" : "text-mor")}>earn {inr(profit)}</span>
                    </span>
                    <span className="hidden text-right tabular-nums md:block">{inr(b.price)}</span>
                    <span className={cn("hidden text-right tabular-nums md:block", margin < 50 ? "text-gulal" : "text-mor")}>
                      {inr(profit)} <span className="text-xs">({margin}%)</span>
                    </span>
                    <span className={cn("hidden text-right tabular-nums md:block", b.available === 0 && "font-bold text-gulal")}>{b.available ?? "No limit"}</span>
                    <ChevronDown className={cn("hidden size-4 justify-self-end text-ink-mute transition-transform md:block", isOpen && "rotate-180")} aria-hidden />
                  </button>
                  <span className="w-[6.5rem] shrink-0">
                    <Toggle
                      checked={b.visibility === "public"}
                      onChange={(on) => quick.mutate({ id: b.id, visibility: on ? "public" : "hidden" })}
                      label={b.visibility === "public" ? "Showing" : "Hidden"}
                    />
                  </span>
                  </div>

                  {isOpen && (
                    <div className="space-y-5 bg-sky/20 px-4 pt-2 pb-5">
                      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {[
                          ["Your cost", inr(costOf(b)), `${inr(b.componentCost)} contents (PoP) + ${inr(b.otherCost)} other (POC)`],
                          ["Worth if bought separately", inr(b.componentValue), "Items + packing, not delivery"],
                          ["Price", inr(b.price), b.mrp ? `MRP ${inr(b.mrp)}` : "No MRP"],
                          ["Can pack now", String(b.available ?? "No limit"), "From current stock"],
                        ].map(([k, v, h]) => (
                          <div key={k} className="rounded-xl bg-paper p-3">
                            <dt className="text-xs text-ink-soft">{k}</dt>
                            <dd className="font-bold tabular-nums">{v}</dd>
                            <dd className="text-xs text-ink-mute">{h}</dd>
                          </div>
                        ))}
                      </dl>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <div>
                          <p className="label">What the customer gets ({visible.length})</p>
                          <ul className="divide-y divide-line rounded-xl bg-paper text-sm">
                            {visible.map((c) => (
                              <li key={c.productId} className="flex justify-between px-3 py-2"><span>{c.name}</span><span className="text-ink-mute">× {c.qty}</span></li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="label">Packing and delivery ({internal.length})</p>
                          <ul className="divide-y divide-line rounded-xl bg-paper text-sm text-ink-soft">
                            {internal.map((c) => (
                              <li key={c.productId} className="flex justify-between px-3 py-2"><span>{c.name}</span><span className="text-ink-mute">× {c.qty}</span></li>
                            ))}
                            {internal.length === 0 && <li className="px-3 py-2 text-ink-mute">None</li>}
                          </ul>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="flex items-center gap-2 text-sm text-ink-soft">
                          Pin to top of shop (1 = first)
                          <NumberCell value={b.pinRank} width="w-14" placeholder="—" onSave={(v) => quick.mutate({ id: b.id, pinRank: v && v > 0 ? v : null })} />
                        </span>
                        <div className="flex flex-wrap gap-2">
                          <ButtonLink href={`/admin/analytics/products/${b.id}`} size="sm" variant="outline">See sales</ButtonLink>
                          <Button type="button" size="sm" variant="outline" disabled={dup.isPending} onClick={() => dup.mutate({ id: b.id })}>
                            {dup.isPending && dup.variables?.id === b.id && <Spinner />} Duplicate
                          </Button>
                          <ButtonLink href={`/admin/products/${b.id}`} size="sm">Edit box</ButtonLink>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {!bundles.isLoading && shown.length === 0 && <p className="px-4 py-10 text-center text-sm text-ink-mute">{list.length ? "No boxes match." : "No boxes here yet."}</p>}
          </Card>
        </>
      )}

      {view === "matrix" && (
        <Card className="overflow-x-auto">
          {singles.isLoading ? (
            <div className="p-5"><PageLoader /></div>
          ) : (
            <table className="text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className="sticky left-0 z-10 min-w-[220px] bg-paper px-3 py-2 text-left text-xs font-bold text-ink-soft">Product</th>
                  <th className="px-2 py-2 text-right text-xs font-bold text-ink-soft">Your Cost</th>
                  {list.map((b) => (
                    <th key={b.id} className="h-36 w-10 px-1 align-bottom">
                      <Link href={`/admin/products/${b.id}`} className="block origin-bottom-left translate-x-5 -rotate-45 text-left text-xs font-bold whitespace-nowrap hover:text-royal">{adminLabel(b)}</Link>
                    </th>
                  ))}
                  <th className="px-3 py-2 text-left text-xs font-bold text-ink-soft">Used in</th>
                </tr>
              </thead>
              <tbody>
                {(["public", "hidden", "internal"] as const).map((vis) => {
                  const rows = (singles.data ?? []).filter((p) => p.visibility === vis);
                  if (!rows.length) return null;
                  return (
                    <Fragment key={vis}>
                      <tr><td colSpan={list.length + 3} className="sticky left-0 bg-sky/50 px-3 py-1.5 text-xs font-bold text-ink-soft">{vis === "public" ? "Store items" : vis === "hidden" ? "Hidden items" : "Packing & delivery"}</td></tr>
                      {rows.map((p) => {
                        const n = list.filter((b) => b.components.some((c) => c.productId === p.id)).length;
                        return (
                          <tr key={p.id} className="border-b border-line/70 hover:bg-sky/30">
                            <td className="sticky left-0 z-10 bg-paper px-3 py-1.5"><Link href={`/admin/products/${p.id}`} className="hover:text-royal">{adminLabel(p)}</Link></td>
                            <td className="px-2 py-1.5 text-right text-ink-soft tabular-nums" title={`${inr(p.originalCost)} original price + ${inr(p.otherCost)} other costs`}>{inr(p.cost)}</td>
                            {list.map((b) => {
                              const c = b.components.find((x) => x.productId === p.id);
                              return (
                                <td key={b.id} className="px-1 py-1.5 text-center">
                                  {c ? <span className="inline-grid size-6 place-items-center rounded-md bg-mor-soft text-mor">{c.qty > 1 ? <b className="text-xs">{c.qty}</b> : <Check className="size-3.5" />}</span> : <span className="text-line-strong">·</span>}
                                </td>
                              );
                            })}
                            <td className="px-3 py-1.5 text-ink-soft tabular-nums">{n || <span className="text-ink-mute">none</span>}</td>
                          </tr>
                        );
                      })}
                    </Fragment>
                  );
                })}
                <tr className="border-t-2 border-line bg-sky/40 font-bold">
                  <td className="sticky left-0 bg-sky px-3 py-2">Box Cost (Contents + Other)</td><td />
                  {list.map((b) => <td key={b.id} className="px-1 py-2 text-center text-xs tabular-nums">{Math.round(costOf(b) / 100)}</td>)}<td />
                </tr>
                <tr className="bg-sky/40 font-bold">
                  <td className="sticky left-0 bg-sky px-3 py-2">Box price</td><td />
                  {list.map((b) => <td key={b.id} className="px-1 py-2 text-center text-xs tabular-nums">{Math.round(b.price / 100)}</td>)}<td />
                </tr>
              </tbody>
            </table>
          )}
        </Card>
      )}
    </>
  );
}

export default function BundlesPage() {
  return (
    <Suspense>
      <Bundles />
    </Suspense>
  );
}
