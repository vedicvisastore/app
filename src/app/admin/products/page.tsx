"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpToLine, Plus } from "lucide-react";
import { useDuplicateProduct } from "../_duplicate";
import Link from "next/link";
import { Suspense } from "react";
import { ButtonLink, Media, ProductArt, Spinner , PageLoader } from "@/components/ui";
import { Select } from "@/components/select";
import { fromShelf, SHELF_LABEL, type Shelf, shelfOf } from "@/lib/shelf";
import { useTRPC } from "@/lib/trpc/client";
import { adminLabel, cn, inr } from "@/lib/utils";
import { anyOf, FilterBar, type FilterDef, paise, useUrlSearch, useUrlState } from "../_filters";
import { Card, ConfirmButton, NumberCell, PageHeader, Pagination, Tabs, td, th, usePaged, useToast } from "../_ui";

type Tab = "all" | Shelf | "pinned";

const VIS_OPTIONS: { value: Shelf; label: string }[] = (["public", "boxonly", "hidden", "internal"] as const).map((v) => ({ value: v, label: v === "internal" ? "Packing & delivery" : SHELF_LABEL[v] }));

const STOCK = anyOf("Any", [
  { value: "out", label: "Out of stock" },
  { value: "low", label: "Low (1 to 5)" },
  { value: "ok", label: "More than 5" },
  { value: "none", label: "No limit (not counted)" },
]);
const MARGIN = anyOf("Any", [
  { value: "under40", label: "Under 40%" },
  { value: "40to60", label: "40% to 60%" },
  { value: "over60", label: "Over 60%" },
]);
const BOXES = anyOf("Any", [
  { value: "in", label: "Used in a box" },
  { value: "out", label: "Not in any box" },
]);
const ALSO = anyOf("Any", [
  { value: "pinned", label: "Pinned to top" },
  { value: "sale", label: "On sale (MRP shown)" },
  { value: "soon", label: "Launching soon" },
  { value: "nophoto", label: "No photo yet" },
]);
const SORTS = [
  { value: "pin", label: "Pinned first" },
  { value: "name", label: "Name A to Z" },
  { value: "price-high", label: "Price high to low" },
  { value: "price-low", label: "Price low to high" },
  { value: "stock-low", label: "Least stock first" },
  { value: "margin-low", label: "Lowest margin first" },
  { value: "new", label: "Newest first" },
];

function Products() {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const url = useUrlState();
  const [q, setQ] = useUrlSearch(url);
  const { data, isLoading } = useQuery(trpc.admin.products.queryOptions({ kind: "single" }));
  const invalidate = () => qc.invalidateQueries({ queryKey: trpc.admin.products.queryKey() });
  const quick = useMutation(trpc.admin.quickUpdate.mutationOptions({ onSuccess: () => { invalidate(); toast("Saved"); }, onError: (e) => toast(e.message, "error") }));
  const del = useMutation(trpc.admin.deleteProduct.mutationOptions({ onSuccess: () => { invalidate(); toast("Product deleted"); }, onError: (e) => toast(e.message, "error") }));
  const dup = useDuplicateProduct();

  const all = data ?? [];
  const f = (k: string) => url.get(k);
  // Tabs and the Visibility filter are the same setting ("vis" in the address), so they always agree.
  const vis = VIS_OPTIONS.some((o) => o.value === f("vis")) ? (f("vis") as Shelf) : null;
  const tab: Tab = vis ?? (f("also") === "pinned" ? "pinned" : "all");
  const setTab = (t: Tab) => url.set({ vis: t === "all" || t === "pinned" ? null : t, also: t === "pinned" ? "pinned" : f("also") === "pinned" ? null : f("also") || null });
  const marginOf = (p: { price: number; cost: number }) => (p.price ? ((p.price - p.cost) / p.price) * 100 : 0);
  const min = paise(url, "min");
  const max = paise(url, "max");
  const sorts: Record<string, (a: (typeof all)[number], b: (typeof all)[number]) => number> = {
    name: (a, b) => adminLabel(a).localeCompare(adminLabel(b), "en", { sensitivity: "base" }),
    "price-high": (a, b) => b.price - a.price,
    "price-low": (a, b) => a.price - b.price,
    "stock-low": (a, b) => (a.stock ?? Infinity) - (b.stock ?? Infinity),
    "margin-low": (a, b) => marginOf(a) - marginOf(b),
    new: (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  };
  const list = all
    .filter((p) => !vis || shelfOf(p) === vis)
    .filter((p) => !q || `${p.name} ${p.adminName ?? ""} ${p.sku} ${p.categoryName ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()))
    .filter((p) => !f("cat") || (f("cat") === "none" ? !p.categoryName : p.categoryName === f("cat")))
    .filter((p) => {
      switch (f("stock")) {
        case "out": return p.stock === 0;
        case "low": return p.stock != null && p.stock >= 1 && p.stock <= 5;
        case "ok": return p.stock != null && p.stock > 5;
        case "none": return p.stock == null;
        default: return true;
      }
    })
    .filter((p) => {
      const m = marginOf(p);
      return f("margin") === "under40" ? m < 40 : f("margin") === "40to60" ? m >= 40 && m <= 60 : f("margin") === "over60" ? m > 60 : true;
    })
    .filter((p) => (f("boxes") === "in" ? p.inBundles.length > 0 : f("boxes") === "out" ? p.inBundles.length === 0 : true))
    .filter((p) => (f("also") === "pinned" ? p.pinRank != null : f("also") === "sale" ? p.mrp != null && p.mrp > p.price : f("also") === "soon" ? p.comingSoon : f("also") === "nophoto" ? p.images.length === 0 : true))
    .filter((p) => (min == null || p.price >= min) && (max == null || p.price <= max));
  const sorter = sorts[f("sort")];
  if (sorter) list.sort(sorter);
  const paged = usePaged(list, `${q}|${url.key}`);
  const count = (t: Tab) => all.filter((p) => (t === "pinned" ? p.pinRank != null : shelfOf(p) === t)).length;
  const cats = [...new Set(all.map((p) => p.categoryName).filter((c): c is string => !!c))].sort();
  const defs: FilterDef[] = [
    { key: "vis", label: "Visibility", kind: "select", options: anyOf("Any", VIS_OPTIONS.map((o) => ({ value: o.value, label: o.value === "internal" ? "Packing & delivery" : o.label }))) },
    { key: "cat", label: "Category", kind: "select", options: anyOf("All categories", [...cats.map((c) => ({ value: c, label: c })), { value: "none", label: "No category" }]), searchable: cats.length > 8 },
    { key: "stock", label: "Stock", kind: "select", options: STOCK },
    { key: "margin", label: "Margin", kind: "select", options: MARGIN },
    { key: "boxes", label: "In boxes", kind: "select", options: BOXES },
    { key: "also", label: "Show only", kind: "select", options: ALSO },
    { key: "min", label: "Price from", kind: "money" },
    { key: "max", label: "Price up to", kind: "money" },
  ];

  return (
    <>
      <PageHeader
        title="Products"
        description="Single items. Edit stock, pin rank and boost right in the table; changes save when you leave the cell."
        actions={<ButtonLink href="/admin/products/new" size="sm"><Plus className="size-4" /> Add product</ButtonLink>}
      />
      <Card>
        <div className="px-4 pt-2">
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            items={[
              { value: "all", label: "All", count: all.length },
              { value: "public", label: "In store", count: count("public") },
              { value: "boxonly", label: "Only in boxes", count: count("boxonly") },
              { value: "pinned", label: "Pinned to top", count: count("pinned") },
              { value: "hidden", label: "Hidden", count: count("hidden") },
              { value: "internal", label: "Packing & delivery", count: count("internal") },
            ]}
          />
        </div>
        <FilterBar
          url={url}
          q={q}
          onQ={setQ}
          placeholder="Search name, SKU or category"
          defs={defs}
          sorts={SORTS}
          summary={
            <>
              <b className="font-semibold text-ink">{list.length}</b> {list.length === 1 ? "product" : "products"}
            </>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y border-line bg-sky/40">
                <th className={th}>Product</th><th className={th}>Category</th><th className={`${th} text-right`}>Price</th><th className={`${th} text-right`} title="Your cost = original price (PoP) + other costs (POC)">Your Cost</th><th className={`${th} text-right`}>Margin</th>
                <th className={th}>Stock</th>
                <th className={th} title="Lower number shows first in the shop. Leave empty for automatic (trending) order.">Pin</th>
                <th className={th} title="Added to the trending score. Use to nudge without pinning.">Boost</th>
                <th className={th}>Visibility</th><th className={th} />
              </tr>
            </thead>
            <tbody>
              {isLoading && <tr><td className={td} colSpan={10}><PageLoader /></td></tr>}
              {!isLoading && list.length === 0 && <tr><td className={`${td} py-10 text-center text-ink-mute`} colSpan={10}>No products match.</td></tr>}
              {paged.rows.map((p) => {
                const margin = p.price ? Math.round(((p.price - p.cost) / p.price) * 100) : 0;
                return (
                  <tr key={p.id} className="border-b border-line last:border-0 hover:bg-sky/30">
                    <td className={td}>
                      <div className="flex items-center gap-3">
                        <div className="size-10 shrink-0 overflow-hidden rounded-lg bg-sky">{p.images[0] ? <Media src={p.images[0]} alt="" className="h-full w-full object-cover" /> : <ProductArt name={p.name} seed={p.id} className="[&_span]:text-base" />}</div>
                        <div className="min-w-0">
                          <Link href={`/admin/products/${p.id}`} className="font-bold hover:text-royal">{adminLabel(p)}</Link>
                          {p.adminName && <p className="text-xs text-ink-soft">Customers see: {p.name}</p>}
                          <p className="text-xs text-ink-mute">{p.comingSoon && <span className="mr-1.5 rounded-full bg-gold-soft px-1.5 py-0.5 font-bold text-gold-ink">Launching soon</span>}{p.sku}{p.inBundles.length > 0 && `, in ${p.inBundles.length} ${p.inBundles.length === 1 ? "box" : "boxes"}`}</p>
                        </div>
                      </div>
                    </td>
                    <td className={`${td} text-ink-soft`}>{p.categoryName ?? "—"}</td>
                    <td className={`${td} text-right tabular-nums`}>{inr(p.price)}{p.mrp && <s className="ml-1 text-xs text-ink-mute">{inr(p.mrp)}</s>}</td>
                    <td className={`${td} text-right whitespace-nowrap tabular-nums`}>
                      {inr(p.cost)}
                      <span className="block text-xs text-ink-mute" title="Original price (PoP) + other costs (POC)">{inr(p.originalCost)} + {inr(p.otherCost)}</span>
                    </td>
                    <td className={cn(td, "text-right tabular-nums", margin < 40 ? "text-gulal" : "text-mor")}>{margin}%</td>
                    <td className={td}>
                      <div className="flex items-center gap-2">
                        <NumberCell value={p.stock} placeholder="∞" onSave={(v) => quick.mutate({ id: p.id, stock: v })} />
                        <Link href={`/admin/stock/${p.id}`} className="text-xs font-bold text-royal">Ledger</Link>
                      </div>
                    </td>
                    <td className={td}>
                      <div className="flex items-center gap-1">
                        <NumberCell value={p.pinRank} placeholder="—" width="w-12" onSave={(v) => quick.mutate({ id: p.id, pinRank: v && v > 0 ? v : null })} />
                        {p.pinRank == null && p.visibility === "public" && (
                          <button title="Pin to top" onClick={() => quick.mutate({ id: p.id, pinRank: 1 })} className="grid size-7 place-items-center rounded-lg text-ink-mute hover:bg-sky hover:text-royal"><ArrowUpToLine className="size-3.5" /></button>
                        )}
                      </div>
                    </td>
                    <td className={td}><NumberCell value={p.boost} width="w-14" onSave={(v) => quick.mutate({ id: p.id, boost: v ?? 0 })} /></td>
                    <td className={td}>
                      <Select look="compact" aria-label={`Visibility of ${p.name}`} value={shelfOf(p)} onChange={(v: Shelf) => quick.mutate({ id: p.id, ...fromShelf(v) })} menuMinWidth={180} options={VIS_OPTIONS} />
                    </td>
                    <td className={`${td} text-right whitespace-nowrap`}>
                      <Link href={`/admin/products/${p.id}`} className="mr-3 font-bold text-royal">Edit</Link>
                      <button type="button" disabled={dup.isPending} onClick={() => dup.mutate({ id: p.id })} className="mr-3 font-bold text-ink-soft hover:text-royal disabled:opacity-50">
                        {dup.isPending && dup.variables?.id === p.id ? "Copying…" : "Duplicate"}
                      </button>
                      <ConfirmButton onConfirm={() => del.mutate({ id: p.id })} confirmLabel="Delete" className="font-bold text-ink-mute hover:text-gulal">Delete</ConfirmButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pagination {...paged.bar} noun="products" />
      </Card>
    </>
  );
}

export default function ProductsPage() {
  return (
    <Suspense>
      <Products />
    </Suspense>
  );
}
