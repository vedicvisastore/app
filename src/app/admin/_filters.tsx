"use client";
/**
 * Search + Filters button + sort, the filter panel and the "applied filters" chips, shared by the admin lists
 * (customers, products, boxes). Every filter lives in the address, so Back, refresh and shared links keep it.
 * Orders has its own copy of the same look (server paging, date presets).
 */
import { Search, SlidersHorizontal, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Select } from "@/components/select";
import { Spinner } from "@/components/ui";
import { cn, inr } from "@/lib/utils";
import { Field, MoneyInput } from "./_ui";

/** Every control in the bar is one height (40px) with the form-field edge. */
export const CTRL = "!min-h-10 h-10 !py-1 text-base sm:text-sm";

export type Url = { get: (k: string) => string; set: (patch: Record<string, string | null>) => void; key: string };

const MEMORY = "vv-admin-filters:";

/**
 * Filters are remembered per admin list (in this browser): open the page again with nothing in the address and the
 * last filters, search and sort come back. "Clear all" (an empty address) forgets them. The page number is not kept.
 */
export function useRememberFilters(pathname: string, key: string, replace: (query: string) => void) {
  const first = useRef(true);
  useEffect(() => {
    const store = MEMORY + pathname;
    try {
      if (first.current) {
        first.current = false;
        const saved = !key && localStorage.getItem(store);
        if (saved) return replace(saved);
      }
      const keep = new URLSearchParams(key);
      keep.delete("page");
      const s = keep.toString();
      if (s) localStorage.setItem(store, s);
      else localStorage.removeItem(store);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

export function useUrlState(): Url {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  useRememberFilters(pathname, params.toString(), (s) => router.replace(`${pathname}?${s}`, { scroll: false }));
  return {
    get: (k) => params.get(k) ?? "",
    set: (patch) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
      const s = next.toString();
      router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
    },
    key: params.toString(),
  };
}

/** Search text: instant locally, written to the address after a short pause. */
export function useUrlSearch(url: Url) {
  const [q, setQ] = useState(url.get("q"));
  const sent = useRef(url.get("q"));
  useEffect(() => {
    const t = setTimeout(() => {
      if (q.trim() === url.get("q")) return;
      sent.current = q.trim();
      url.set({ q: q.trim() || null });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  // The address changed without typing (remembered filters came back, Clear all): show it in the box.
  const urlQ = url.get("q");
  useEffect(() => {
    if (urlQ !== sent.current) setQ(urlQ);
    sent.current = urlQ;
  }, [urlQ]);
  return [q, setQ] as const;
}

export type Option = { value: string; label: string };
export type FilterDef =
  | { key: string; label: string; kind: "select"; options: Option[]; searchable?: boolean }
  /** Rupee amount stored in paise. */
  | { key: string; label: string; kind: "money" };

/** Amount filter from the address, in paise. */
export const paise = (url: Url, k: string) => (url.get(k) ? Number(url.get(k)) : null);

export function FilterBar({
  url,
  q,
  onQ,
  placeholder,
  defs,
  sorts,
  summary,
  busy,
}: {
  url: Url;
  q: string;
  onQ: (v: string) => void;
  placeholder: string;
  defs: FilterDef[];
  /** First one is the default. */
  sorts: Option[];
  summary: React.ReactNode;
  busy?: boolean;
}) {
  const applied = defs.filter((d) => url.get(d.key));
  const [open, setOpen] = useState(applied.length > 0);
  const sort = sorts.find((s) => s.value === url.get("sort"))?.value ?? sorts[0].value;
  const chips = applied.map((d) => {
    const v = url.get(d.key);
    const text = d.kind === "money" ? `${d.label} ${inr(Number(v))}` : `${d.label}: ${d.options.find((o) => o.value === v)?.label ?? v}`;
    return { key: d.key, text };
  });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <div className="relative min-w-0 flex-[1_1_16rem]">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-mute" aria-hidden />
          <input value={q} onChange={(e) => onQ(e.target.value)} placeholder={placeholder} className={cn("field pl-9", CTRL)} aria-label={placeholder} />
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className={cn("flex h-10 items-center gap-2 rounded-[10px] border-[1.5px] px-3.5 text-sm font-medium transition-colors", open || applied.length ? "border-ink bg-ink text-white" : "border-[var(--color-field-edge)] bg-paper text-ink hover:border-ink-soft")}
        >
          <SlidersHorizontal className="size-4" aria-hidden /> Filters
          {applied.length > 0 && <span className="grid size-5 place-items-center rounded-full bg-white text-xs font-semibold text-ink">{applied.length}</span>}
        </button>
        <Select className={cn("w-auto", CTRL)} aria-label="Sort by" value={sort} onChange={(v) => url.set({ sort: v === sorts[0].value ? null : v })} menuMinWidth={190} options={sorts} />
      </div>

      {open && (
        <div className={cn("grid gap-4 border-t border-line bg-paper-2/60 px-4 py-4 sm:grid-cols-2", defs.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
          {defs.map((d) => (
            <Field key={d.key} label={d.label}>
              {d.kind === "select" ? (
                <Select value={url.get(d.key)} onChange={(v) => url.set({ [d.key]: v || null })} options={d.options} searchable={d.searchable} menuMinWidth={240} className={CTRL} />
              ) : (
                <MoneyInput value={paise(url, d.key)} allowEmpty placeholder="Any" className={CTRL} onChange={(v) => url.set({ [d.key]: v != null ? String(v) : null })} />
              )}
            </Field>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2.5 text-sm">
        <span className="text-ink-soft">{summary}</span>
        {busy && <Spinner className="size-4" />}
        {chips.map((c) => (
          <button key={c.key} type="button" onClick={() => url.set({ [c.key]: null })} className="inline-flex items-center gap-1 rounded-full border border-line bg-paper py-0.5 pr-1.5 pl-2.5 text-xs text-ink hover:border-ink-soft" aria-label={`Remove filter ${c.text}`}>
            {c.text} <X className="size-3.5 text-ink-soft" aria-hidden />
          </button>
        ))}
        {chips.length > 1 && (
          <button type="button" onClick={() => url.set(Object.fromEntries(applied.map((d) => [d.key, null])))} className="text-xs font-medium text-royal hover:underline">
            Clear all
          </button>
        )}
      </div>
    </>
  );
}

/** "Any" first, then the choices. */
export const anyOf = (label: string, options: Option[]): Option[] => [{ value: "", label }, ...options];
