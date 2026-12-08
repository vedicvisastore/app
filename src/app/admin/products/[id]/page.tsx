"use client";
/**
 * Product / box editor: numbered steps in one column (Basics, Photos, Contents for boxes, Price, Description,
 * Story, Questions, Where It Shows, Stock), a summary with a step checklist on wide screens, and one sticky save bar.
 * Packing costs can be changed from a box's contents; they save (to the packing item itself) with the box.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Copy, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, use, useEffect, useMemo, useState } from "react";
import { Button, Media, PageLoader, ProductArt, Spinner } from "@/components/ui";
import { Select } from "@/components/select";
import type { ProductKind, Visibility } from "@/db/schema";
import { boxWorth } from "@/lib/box-worth";
import type { Faq } from "@/lib/rich-text";
import { fromShelf, SHELF_LABEL, type Shelf, shelfOf, shelfOptions } from "@/lib/shelf";
import { skuBase } from "@/lib/sku";
import { useTRPC } from "@/lib/trpc/client";
import { cn, inr, slugify, storeHref } from "@/lib/utils";
import { parseVideo } from "@/lib/video-embed";
import { useDuplicateProduct } from "../../_duplicate";
import { ConfirmButton, Field, MoneyInput, Toggle, useToast } from "../../_ui";
import { ContentsEditor, DescriptionEditor, FaqEditor, type Item, MediaUploader, More, type PackEdits, Section, Segmented, VideoLinks } from "./_parts";

type FormState = {
  name: string;
  adminName: string;
  sku: string;
  slug: string;
  kind: ProductKind;
  bundleGroup: string;
  categoryId: number | null;
  tagline: string;
  description: string;
  /** The longer narrative shown in its own section on the product page. */
  story: string;
  faqs: Faq[];
  price: number;
  mrp: number | null;
  /** PoP: original price per unit (items; a box's comes from its contents). */
  originalCost: number;
  /** POC: other costs per unit. Your cost = PoP + POC. */
  otherCost: number;
  stock: number | null;
  trackStock: boolean;
  visibility: Visibility;
  images: string[];
  videos: string[];
  pinRank: number | null;
  boost: number;
  featured: boolean;
  comingSoon: boolean;
  boxOnly: boolean;
  launchAt: string;
  components: { productId: number; qty: number }[];
};

const blank = (kind: ProductKind): FormState => ({
  name: "", adminName: "", sku: "", slug: "", kind, bundleGroup: kind === "bundle" ? "Bhakti Boxes" : "", categoryId: null, tagline: "", description: "", story: "", faqs: [],
  price: 0, mrp: null, originalCost: 0, otherCost: 0, stock: kind === "single" ? 0 : null, trackStock: kind === "single", visibility: "hidden", images: [], videos: [], pinRank: null, boost: 0, featured: false, comingSoon: false, boxOnly: false, launchAt: "", components: [],
});

const localInput = (d: Date | string) => {
  const t = new Date(d);
  return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function Editor({ id }: { id: string }) {
  const isNew = id === "new";
  const trpc = useTRPC();
  const qc = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const params = useSearchParams();
  const [f, setF] = useState<FormState>(() => blank(params.get("kind") === "bundle" ? "bundle" : "single"));
  const [snap, setSnap] = useState(() => JSON.stringify(f));
  const [packEdits, setPackEdits] = useState<PackEdits>({});
  const [loaded, setLoaded] = useState(isNew);
  const [slugTouched, setSlugTouched] = useState(!isNew);

  const product = useQuery({ ...trpc.admin.product.queryOptions({ id: Number(id) }), enabled: !isNew });
  const cats = useQuery(trpc.admin.categories.queryOptions());
  const singles = useQuery(trpc.admin.products.queryOptions({ kind: "single" }));
  const bundles = useQuery(trpc.admin.products.queryOptions({ kind: "bundle" }));

  useEffect(() => {
    const p = product.data;
    if (!p || loaded) return;
    const next: FormState = {
      name: p.name, adminName: p.adminName ?? "", sku: p.sku, slug: p.slug, kind: p.kind, bundleGroup: p.bundleGroup ?? "", categoryId: p.categoryId, tagline: p.tagline ?? "", description: p.description ?? "", story: p.story ?? "", faqs: p.faqs ?? [],
      price: p.price, mrp: p.mrp, originalCost: p.originalCost, otherCost: p.otherCost, stock: p.stock, trackStock: p.stock != null, visibility: p.visibility, images: p.images, videos: p.videos ?? [], pinRank: p.pinRank, boost: p.boost, featured: p.featured, comingSoon: p.comingSoon, boxOnly: p.boxOnly, launchAt: p.launchAt ? localInput(p.launchAt) : "", components: p.components,
    };
    setF(next);
    setSnap(JSON.stringify(next));
    setLoaded(true);
  }, [product.data, loaded]);

  const items: Item[] = useMemo(() => (singles.data ?? []).map((p) => ({ id: p.id, name: p.name, adminName: p.adminName, sku: p.sku, cost: p.cost, originalCost: p.originalCost, otherCost: p.otherCost, price: p.price, visibility: p.visibility, images: p.images })), [singles.data]);
  const byId = useMemo(() => new Map(items.map((p) => [p.id, p])), [items]);

  // Packing edits that actually differ from what is saved.
  const changedPacking = Object.entries(packEdits)
    .map(([k, v]) => ({ id: Number(k), ...v, was: byId.get(Number(k)) }))
    .filter((e) => e.was && (e.was.originalCost !== e.originalCost || e.was.otherCost !== e.otherCost || e.was.price !== e.price));
  const dirty = JSON.stringify(f) !== snap || changedPacking.length > 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const isBox = f.kind === "bundle";
  const contents = f.components.flatMap((c) => {
    const p = byId.get(c.productId);
    if (!p) return [];
    const e = packEdits[p.id];
    return [{ ...p, cost: e ? e.originalCost + e.otherCost : p.cost, price: e?.price ?? p.price, qty: c.qty }];
  });
  // Your cost = original price (PoP) + other costs (POC). A box's PoP is its contents (the server works it out the same way).
  const pop = isBox ? contents.reduce((s, c) => s + c.cost * c.qty, 0) : f.originalCost;
  const cost = pop + f.otherCost;
  const worth = isBox ? boxWorth(contents) : 0;
  const profit = f.price - cost;
  const margin = f.price ? Math.round((profit / f.price) * 100) : 0;
  const groups = [...new Set((bundles.data ?? []).map((b) => b.bundleGroup).filter(Boolean) as string[])];
  const shelf = shelfOf({ visibility: f.visibility, boxOnly: !isBox && f.boxOnly });

  const invalidate = () => qc.invalidateQueries({ queryKey: trpc.admin.products.queryKey() });
  const quick = useMutation(trpc.admin.quickUpdate.mutationOptions());
  const save = useMutation(trpc.admin.saveProduct.mutationOptions());
  const dup = useDuplicateProduct();
  const del = useMutation(
    trpc.admin.deleteProduct.mutationOptions({
      onSuccess: () => {
        invalidate();
        toast("Deleted");
        router.replace(isBox ? "/admin/bundles" : "/admin/products");
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );
  const busy = save.isPending || quick.isPending;

  if (!loaded) return <PageLoader />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sent = JSON.stringify(f);
    try {
      for (const c of changedPacking) await quick.mutateAsync({ id: c.id, originalCost: c.originalCost, otherCost: c.otherCost, price: c.price });
      const r = await save.mutateAsync({
        id: isNew ? undefined : Number(id),
        name: f.name, adminName: f.adminName.trim() || null, sku: f.sku.trim() || undefined, slug: f.slug || undefined, kind: f.kind,
        bundleGroup: f.bundleGroup || null, categoryId: f.categoryId, tagline: f.tagline || null, description: f.description || null, story: f.story.trim() || null,
        faqs: f.faqs.map((x) => ({ q: x.q.trim(), a: x.a.trim() })).filter((x) => x.q && x.a),
        price: f.price, mrp: f.mrp, originalCost: isBox ? undefined : f.originalCost, otherCost: f.otherCost, stock: f.trackStock ? (f.stock ?? 0) : null, visibility: f.visibility, images: f.images, videos: f.videos.map((v) => v.trim()).filter(Boolean),
        pinRank: f.pinRank, boost: f.boost, featured: f.featured, comingSoon: f.comingSoon, boxOnly: !isBox && f.boxOnly, launchAt: f.launchAt ? new Date(f.launchAt) : null, components: isBox ? f.components : [],
      });
      invalidate();
      qc.invalidateQueries({ queryKey: trpc.admin.product.queryKey({ id: r.id }) });
      setSnap(sent);
      setPackEdits({});
      toast(isNew ? (isBox ? "Box created" : "Product created") : changedPacking.length ? `Saved, with ${changedPacking.length} packing cost${changedPacking.length > 1 ? "s" : ""} updated` : "Changes saved");
      if (isNew) router.replace(`/admin/products/${r.id}`);
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const discard = () => {
    setF(JSON.parse(snap));
    setPackEdits({});
  };

  const badVideos = f.videos.filter((v) => v.trim() && !parseVideo(v)).length;
  const steps = [
    { id: "basics", label: "Name and Tagline", done: !!f.name.trim() && !!f.tagline.trim() },
    { id: "photos", label: "Photos", done: f.images.length > 0 },
    ...(isBox ? [{ id: "contents", label: "What's Inside", done: f.components.length > 0 }] : []),
    { id: "price", label: "Price", done: f.price > 0 },
    { id: "description", label: "Description", done: !!f.description.trim() },
    { id: "story", label: "Story", done: !!f.story.trim() },
    { id: "questions", label: "Questions", done: f.faqs.some((x) => x.q.trim() && x.a.trim()) },
    { id: "where", label: "Showing in the Store", done: f.visibility === "public" },
  ];
  let n = 0;
  const num = () => ++n;

  return (
    <form onSubmit={submit} className="mx-auto max-w-[1180px]">
      <Link href={isBox ? "/admin/bundles" : "/admin/products"} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-royal">
        <ArrowLeft className="size-4" /> {isBox ? "Boxes & bundles" : "Products"}
      </Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="truncate text-2xl leading-tight sm:text-[1.75rem]">{isNew ? (isBox ? "New Box" : "New Product") : f.adminName || f.name || "Untitled"}</h1>
          {!isNew && (
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
              <span className="rounded-md bg-paper px-2 py-0.5 text-xs font-medium ring-1 ring-line">{isBox ? "Box" : "Single product"}</span>
              <VisibilityPill shelf={shelf} />
            </p>
          )}
        </div>
        {!isNew && (
          <div className="flex flex-wrap gap-2">
            {f.visibility === "public" && (
              <a href={storeHref(`/p/${f.slug}`)} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-[10px] px-3 text-sm font-semibold text-ink-soft hover:bg-paper hover:text-ink">
                <ExternalLink className="size-4" /> View in Store
              </a>
            )}
            <Button type="button" size="sm" variant="outline" disabled={dup.isPending} onClick={() => dup.mutate({ id: Number(id) })} title="Make a hidden copy with the same photos, text, prices and contents (last saved version)">
              {dup.isPending ? <Spinner /> : <Copy className="size-4" />} Duplicate
            </Button>
          </div>
        )}
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          <Section n={num()} id="basics" title="Basics" desc="What shoppers see first.">
            {isNew && (
              <div className="mb-5">
                <Segmented
                  value={f.kind}
                  onChange={(k) => setF((s) => ({ ...s, kind: k, bundleGroup: k === "bundle" ? s.bundleGroup || "Bhakti Boxes" : "", trackStock: k === "single", stock: k === "single" ? (s.stock ?? 0) : null }))}
                  options={[
                    { value: "single", label: "Single Product" },
                    { value: "bundle", label: "Box or Set" },
                  ]}
                />
              </div>
            )}
            <div className="space-y-4">
              <Field label="Name">
                <input
                  required
                  value={f.name}
                  onChange={(e) => {
                    set("name", e.target.value);
                    if (!slugTouched) set("slug", slugify(e.target.value));
                  }}
                  className="field"
                  placeholder={isBox ? "e.g. Vrindavan Bhakti Box" : "e.g. Tulsi Jap Mala"}
                />
              </Field>
              <Field label="Tagline">
                <input value={f.tagline} onChange={(e) => set("tagline", e.target.value)} className="field" maxLength={140} placeholder="One line: what it is and who it's for" />
                <span className={cn("mt-1 block text-xs", f.tagline.length && f.tagline.length < 70 ? "text-gold-ink" : "text-ink-mute")}>
                  {f.tagline.length}/140 · 70 to 140 reads best in Google
                </span>
              </Field>
            </div>
            <More title="More Details: admin name, web address, SKU">
              <Field label="Admin name (optional)" hint="Only you see this, in admin lists and pickers.">
                <input value={f.adminName} onChange={(e) => set("adminName", e.target.value)} placeholder={f.name || "e.g. Hari box, blue pack 2026"} maxLength={120} className="field" />
              </Field>
              <Field label="Web address" hint={`vedicvisa.com/p/${f.slug || "…"}`}>
                <input
                  value={f.slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    set("slug", slugify(e.target.value));
                  }}
                  className="field"
                />
              </Field>
              <Field label="SKU (optional)" hint="Leave empty and one is made from the name.">
                <input value={f.sku} onChange={(e) => set("sku", e.target.value.toUpperCase())} placeholder={f.name.trim() ? skuBase(f.name) : "Made from the name"} className="field font-mono" />
              </Field>
            </More>
          </Section>

          <Section n={num()} id="photos" title="Photos and Videos" desc={f.images.length ? `${f.images.length} photo${f.images.length > 1 ? "s" : ""}` : "Add at least one photo."}>
            <MediaUploader images={f.images} onChange={(imgs) => set("images", imgs)} />
            <VideoLinks value={f.videos} onChange={(v) => set("videos", v)} />
          </Section>

          {isBox && (
            <Section n={num()} id="contents" title="What's Inside" desc="Add packing and delivery too, so cost and stock stay right. Shoppers only see store items.">
              <ContentsEditor value={f.components} onChange={(c) => set("components", c)} items={items} selfId={isNew ? undefined : Number(id)} packEdits={packEdits} onPackEdits={setPackEdits} />
            </Section>
          )}

          <Section n={num()} id="price" title="Price">
            <div className="grid grid-cols-2 gap-4">
              <Field label="Selling price">
                <MoneyInput value={f.price} onChange={(v) => set("price", v ?? 0)} required />
              </Field>
              <Field label="MRP (optional)" hint="Shown struck through">
                <MoneyInput value={f.mrp} allowEmpty onChange={(v) => set("mrp", v)} />
              </Field>
            </div>
            <div className="mt-5 rounded-xl border border-line p-4">
              <p className="text-sm font-semibold">Your Cost</p>
              <p className="text-xs text-ink-mute">For one {isBox ? "box" : "unit"}: original price plus other costs. Only you see this.</p>
              <div className="mt-3 grid grid-cols-2 gap-4">
                {isBox ? (
                  <div>
                    <span className="label">Original Price (PoP)</span>
                    <p className="flex min-h-12 items-center rounded-[10px] bg-paper-2 px-3 font-semibold tabular-nums ring-1 ring-line">{inr(pop)}</p>
                    <span className="mt-1 block text-xs text-ink-mute">From the contents, packing included</span>
                  </div>
                ) : (
                  <Field label="Original Price (PoP)" hint="What one unit costs from the supplier">
                    <MoneyInput value={f.originalCost} onChange={(v) => set("originalCost", v ?? 0)} />
                  </Field>
                )}
                <Field label="Other Costs (POC)" hint={isBox ? "Per box, on top of the contents: assembly, labour" : "Per unit: freight in, labelling, wastage"}>
                  <MoneyInput value={f.otherCost} onChange={(v) => set("otherCost", v ?? 0)} />
                </Field>
              </div>
              <p className="mt-3 rounded-lg bg-paper-2 px-3 py-2 text-sm tabular-nums">
                Your Cost = {inr(pop)} + {inr(f.otherCost)} = <b>{inr(cost)}</b>
              </p>
            </div>
            <dl className="mt-5 grid grid-cols-3 divide-x divide-line overflow-hidden rounded-xl border border-line text-center">
              <Figure label="Profit" value={inr(profit)} tone={profit < 0 ? "bad" : undefined} />
              <Figure label="Margin" value={`${margin}%`} tone={margin < 40 ? "bad" : "good"} />
              {isBox ? <Figure label="Worth shown" value={inr(worth)} /> : <Figure label="Your Cost" value={inr(cost)} />}
            </dl>
            {isBox && (
              <p className="mt-2 text-xs text-ink-mute">
                {worth > f.price ? `Shoppers see "Worth ${inr(worth)} if bought separately, box included. You save ${inr(worth - f.price)}."` : "Worth isn't above the price, so the worth line won't show."} Worth = items and packing at their prices, not delivery.
              </p>
            )}
          </Section>

          <Section n={num()} id="description" title="Description" desc="The plain facts for a quick buy: what it is, what's in it, size, how to use. Shown at the top, next to the price.">
            <DescriptionEditor value={f.description} onChange={(v) => set("description", v)} />
          </Section>

          <Section n={num()} id="story" title="Story" desc="Optional. The longer telling: where it comes from, what it means, how it's made. Shown further down the page as its own section, read like someone narrating it.">
            <DescriptionEditor
              label="Story"
              value={f.story}
              onChange={(v) => set("story", v)}
              rows={10}
              maxLength={6000}
              placeholder={"Start where it begins: a place, a tradition, a person.\n\nThen what it means to the one who uses it, and how it's made.\n\n## A Heading if You Need One\nShort paragraphs read best, like someone telling it."}
            />
          </Section>

          <Section n={num()} id="questions" title="Questions and Answers" desc="What shoppers ask before buying. Shown on the page and to Google.">
            <FaqEditor value={f.faqs} onChange={(v) => set("faqs", v)} />
          </Section>

          <Section n={num()} id="where" title="Where It Shows">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Visibility">
                <Select value={shelf} onChange={(v: Shelf) => setF((x) => ({ ...x, ...fromShelf(v) }))} options={shelfOptions(f.kind)} menuMinWidth={320} />
              </Field>
              <Field label="Category">
                <Select
                  value={f.categoryId != null ? String(f.categoryId) : ""}
                  onChange={(v) => set("categoryId", v ? Number(v) : null)}
                  options={[{ value: "", label: "No category" }, ...(cats.data ?? []).map((c) => ({ value: String(c.id), label: c.name }))]}
                />
              </Field>
              {isBox && (
                <Field label="Box group" hint="Boxes in one group show together, e.g. Japa Sets">
                  <input value={f.bundleGroup} onChange={(e) => set("bundleGroup", e.target.value)} list="groups" className="field" />
                  <datalist id="groups">
                    {groups.map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                </Field>
              )}
            </div>
            {shelf === "boxonly" && <p className="mt-2 text-xs text-ink-soft">Shoppers can open its page and see the boxes that have it, but can't buy it alone.</p>}
            <div className="mt-5 rounded-xl border border-line p-4">
              <Toggle checked={f.comingSoon} onChange={(v) => set("comingSoon", v)} label="Launching soon" />
              <p className="mt-1 text-xs text-ink-mute">Shown with a Launching Soon tag; it can't be bought yet.</p>
              {f.comingSoon && (
                <Field label="Goes on sale by itself at (optional)" className="mt-3">
                  <input type="datetime-local" value={f.launchAt} onChange={(e) => set("launchAt", e.target.value)} className="field" />
                </Field>
              )}
            </div>
            <More title="Shop Order: pin, boost, featured">
              <p className="text-xs text-ink-mute">The shop sorts by what's selling in the last 14 days. Pin to lift something to the top yourself.</p>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Pin position" hint="1 = first. Empty = automatic.">
                  <input type="number" min={1} value={f.pinRank ?? ""} onChange={(e) => set("pinRank", e.target.value ? Math.max(1, Number(e.target.value)) : null)} className="field tabular-nums" />
                </Field>
                <Field label="Trending boost" hint="One sale ≈ 10 points">
                  <input type="number" value={f.boost} onChange={(e) => set("boost", Number(e.target.value) || 0)} className="field tabular-nums" />
                </Field>
              </div>
              <Toggle checked={f.featured} onChange={(v) => set("featured", v)} label="Featured" />
            </More>
          </Section>

          <Section n={num()} id="stock" title="Stock" desc={isBox ? "Boxes follow their items' stock. Track a count only for pre-packed boxes." : undefined}>
            <Toggle checked={f.trackStock} onChange={(v) => setF((s) => ({ ...s, trackStock: v, stock: v ? (s.stock ?? 0) : null }))} label="Track stock" />
            {f.trackStock && (
              <Field label="Units in stock" hint="A change here is recorded in the ledger as a correction. For deliveries use Add Stock in the ledger." className="mt-4 max-w-xs">
                <input type="number" min={0} value={f.stock ?? 0} onChange={(e) => set("stock", Math.max(0, Number(e.target.value) || 0))} className="field tabular-nums" />
              </Field>
            )}
            {!isNew && (
              <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
                <Link href={`/admin/stock/${id}`} className="text-royal hover:underline">
                  Open Stock Ledger
                </Link>
                <Link href={`/admin/analytics/products/${id}`} className="text-royal hover:underline">
                  See Sales
                </Link>
              </div>
            )}
          </Section>

          {!isNew && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-1 py-2 text-sm text-ink-mute">
              <span>Delete permanently. Past orders keep their details.</span>
              <ConfirmButton onConfirm={() => del.mutate({ id: Number(id) })} confirmLabel="Delete Forever" className="font-semibold text-gulal hover:underline">
                Delete {isBox ? "Box" : "Product"}
              </ConfirmButton>
            </div>
          )}
        </div>

        <aside className="hidden xl:block">
          <div className="sticky top-6 space-y-4">
            <div className="overflow-hidden rounded-xl border border-line bg-paper">
              <div className="aspect-[4/3] bg-paper-2">
                {f.images[0] ? <Media src={f.images[0]} alt="" sizes="300px" className="h-full w-full object-cover" /> : <ProductArt name={f.name || "New"} seed={Number(id) || 1} />}
              </div>
              <div className="space-y-1.5 p-4">
                <p className="truncate font-semibold">{f.name || "Untitled"}</p>
                <p className="flex items-baseline gap-2 text-sm tabular-nums">
                  <span className="font-semibold">{inr(f.price)}</span>
                  {f.mrp && f.mrp > f.price ? <s className="text-ink-mute">{inr(f.mrp)}</s> : null}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                  <VisibilityPill shelf={shelf} />
                  <span className={cn("font-medium", margin < 40 ? "text-gulal" : "text-mor")}>{margin}% margin</span>
                </div>
              </div>
            </div>
            <nav className="rounded-xl border border-line bg-paper p-2" aria-label="Steps">
              <p className="px-2 pt-1 pb-2 text-xs font-semibold tracking-wide text-ink-mute uppercase">Checklist</p>
              <ul>
                {steps.map((s) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-paper-2">
                      <span className={cn("grid size-5 place-items-center rounded-full", s.done ? "bg-mor text-white" : "ring-1 ring-line-strong")}>{s.done && <Check className="size-3" strokeWidth={3} />}</span>
                      <span className={s.done ? "text-ink" : "text-ink-soft"}>{s.label}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </aside>
      </div>

      <div className="sticky bottom-3 z-30 mt-6 flex items-center justify-between gap-3 rounded-xl border border-line bg-paper/95 px-4 py-3 shadow-float backdrop-blur xl:mr-[324px]">
        <p className="flex min-w-0 items-center gap-2 text-sm text-ink-soft">
          {dirty ? (
            <>
              <span className="size-2 shrink-0 rounded-full bg-gold" aria-hidden /> <span className="truncate">Unsaved changes{badVideos ? ` · ${badVideos} video link not valid` : ""}</span>
            </>
          ) : (
            <span className="truncate">{isNew ? "Fill in the steps, then create." : "All changes saved"}</span>
          )}
        </p>
        <div className="flex shrink-0 gap-2">
          {dirty && !isNew && (
            <Button type="button" size="sm" variant="ghost" onClick={discard} disabled={busy}>
              Discard
            </Button>
          )}
          <Button size="sm" disabled={busy || (!dirty && !isNew)}>
            {busy && <Spinner />} {isNew ? (isBox ? "Create Box" : "Create Product") : "Save Changes"}
          </Button>
        </div>
      </div>
    </form>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div className="px-2 py-3">
      <dt className="text-xs text-ink-mute">{label}</dt>
      <dd className={cn("mt-0.5 font-semibold tabular-nums", tone === "bad" && "text-gulal", tone === "good" && "text-mor")}>{value}</dd>
    </div>
  );
}

function VisibilityPill({ shelf }: { shelf: Shelf }) {
  const tone = shelf === "public" ? "bg-mor-soft text-mor" : shelf === "boxonly" ? "bg-yamuna-soft text-yamuna" : shelf === "internal" ? "bg-paper-2 text-ink-soft ring-1 ring-line" : "bg-gold-soft text-gold-ink";
  return <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", tone)}>{SHELF_LABEL[shelf]}</span>;
}

export default function EditProduct({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense>
      <Editor key={id} id={id} />
    </Suspense>
  );
}
