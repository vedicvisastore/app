"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, Media, PageLoader, ProductArt, Spinner } from "@/components/ui";
import { useTRPC } from "@/lib/trpc/client";
import { cn, formatDate } from "@/lib/utils";
import type { RestockItem } from "@/server/restock";
import { Card, PageHeader, Stat, useToast } from "../_ui";

const SHELF: Record<RestockItem["shelf"], string | null> = { public: null, boxOnly: "Only in boxes", internal: "Packing", hidden: "Hidden" };

function ago(d: Date | string) {
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 864e5);
  return days < 1 ? "today" : days === 1 ? "1 day" : `${days} days`;
}

export default function RestockPage() {
  const trpc = useTRPC();
  const { data, isLoading, error } = useQuery({ ...trpc.admin.restock.queryOptions(), refetchInterval: 120_000 });
  if (error) return <p className="text-ink-soft">{error.message}</p>;
  if (isLoading || !data) return <PageLoader />;
  const waiting = new Set(data.soldOut.flatMap((i) => (i.waiting ? [i.id] : []))).size;

  return (
    <div className="max-w-4xl">
      <PageHeader title="Restock" description="Items to refill, most urgent first. A box or set stops selling as soon as one item inside it runs out." />
      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Sold out" value={data.soldOut.length} tone={data.soldOut.length ? "gulal" : "mor"} hint="Items to refill now" />
        <Stat label="Boxes and sets stopped" value={data.boxesOut} tone={data.boxesOut ? "gulal" : "mor"} hint="Because of these items" />
        <Stat label="Running low" value={data.low.length} tone={data.low.length ? "haldi" : "mor"} hint="Refill soon" />
        <Stat label="Waiting for a restock mail" value={data.soldOut.reduce((s, i) => s + i.waiting, 0)} hint={waiting ? `On ${waiting} sold-out ${waiting === 1 ? "item" : "items"}` : "Nobody yet"} />
      </div>

      <h2 className="mb-1 font-sans text-lg font-bold">1. Sold Out</h2>
      <p className="mb-3 text-sm text-ink-soft">These stop something from selling right now.</p>
      {data.soldOut.length === 0 ? (
        <Card className="p-6 text-sm text-ink-soft">Nothing is sold out. Every showing box, set and item can be bought.</Card>
      ) : (
        <div className="space-y-3">
          {data.soldOut.map((i) => (
            <ItemCard key={i.id} item={i} urgent />
          ))}
        </div>
      )}

      <h2 className="mt-10 mb-1 font-sans text-lg font-bold">2. Running Low</h2>
      <p className="mb-3 text-sm text-ink-soft">Still selling, but enough for 3 boxes or fewer (or 5 units or fewer when sold on its own).</p>
      {data.low.length === 0 ? (
        <Card className="p-6 text-sm text-ink-soft">Nothing is running low.</Card>
      ) : (
        <div className="space-y-3">
          {data.low.map((i) => (
            <ItemCard key={i.id} item={i} />
          ))}
        </div>
      )}
    </div>
  );
}

function ItemCard({ item: i, urgent }: { item: RestockItem; urgent?: boolean }) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const [qty, setQty] = useState("");
  const add = useMutation(
    trpc.admin.moveStock.mutationOptions({
      onSuccess: (_d, v) => {
        toast(`Added ${v.qty} to ${i.name}`);
        setQty("");
        qc.invalidateQueries({ queryKey: trpc.admin.pathKey() });
      },
    }),
  );
  const n = Number(qty);
  const valid = Number.isInteger(n) && n > 0 && n <= 100000;
  const stopped = i.boxes.filter((b) => b.canPack === 0);
  const tag = SHELF[i.shelf];

  return (
    <Card className={cn("p-4 sm:p-5", urgent && "border-gulal/30")}>
      <div className="flex gap-4">
        <div className="h-16 w-14 shrink-0 overflow-hidden rounded-lg bg-sky">
          {i.image ? <Media src={i.image} alt="" className="h-full w-full object-cover" /> : <ProductArt name={i.name} seed={i.id} />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {i.name}
            {tag && <span className="ml-2 rounded-full bg-line px-2 py-0.5 align-middle text-xs font-medium text-ink-soft">{tag}</span>}
          </p>
          <p className={cn("text-sm font-semibold", i.stock === 0 ? "text-gulal" : "text-gold-ink")}>
            {i.stock} left
            {urgent && (
              <span className="font-normal text-ink-soft">
                {" · "}
                {i.outSince ? `out since ${formatDate(i.outSince, true)} (${ago(i.outSince)})` : "never stocked"}
              </span>
            )}
          </p>
          <p className="text-xs text-ink-mute">
            Used {i.usedLast30} in the last 30 days
            {i.waiting > 0 && <span className="font-semibold text-royal"> · {i.waiting} {i.waiting === 1 ? "person" : "people"} waiting</span>}
          </p>
        </div>
      </div>

      {(i.boxes.length > 0 || i.soldAlone) && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {i.soldAlone && (
            <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", i.stock === 0 ? "bg-gulal-soft text-gulal" : "bg-sky text-ink-soft")}>
              Sold on its own{i.stock === 0 ? ": stopped" : ""}
            </span>
          )}
          {i.boxes.map((b) => (
            <Link
              key={b.id}
              href={`/admin/products/${b.id}`}
              className={cn("rounded-full px-2.5 py-1 text-xs font-medium hover:underline", b.canPack === 0 ? "bg-gulal-soft text-gulal" : "bg-sky text-ink-soft")}
              title={`Needs ${b.need} per box`}
            >
              {b.name}: {b.canPack === 0 ? "stopped" : `enough for ${b.canPack}`}
              {b.need > 1 && <span className="opacity-70"> (needs {b.need})</span>}
            </Link>
          ))}
        </div>
      )}

      <form
        className="mt-4 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) add.mutate({ productId: i.id, qty: n, direction: "in", reason: "restock", note: "Restocked from the Restock page" });
        }}
      >
        <label className="sr-only" htmlFor={`qty-${i.id}`}>Units to add</label>
        <input id={`qty-${i.id}`} inputMode="numeric" className="field h-10 w-28" placeholder="Units" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} />
        <Button type="submit" size="sm" disabled={!valid || add.isPending}>
          {add.isPending && <Spinner />} Add Stock
        </Button>
        <Link href={`/admin/stock/${i.id}`} className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-royal">
          <History className="size-4" aria-hidden /> History
        </Link>
        {stopped.length > 0 && valid && i.stock + n < Math.max(...stopped.map((b) => b.need)) && (
          <p className="w-full text-xs text-gold-ink">Some boxes need {Math.max(...stopped.map((b) => b.need))} of this per box, so add at least {Math.max(...stopped.map((b) => b.need)) - i.stock}.</p>
        )}
        {add.error && <p className="w-full text-sm text-error">{add.error.message}</p>}
      </form>
    </Card>
  );
}
