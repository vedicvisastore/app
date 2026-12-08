"use client";
/**
 * Pieces of the product/box editor: numbered sections, photos, video links, box contents (with packing costs),
 * description with a preview, and questions as a quiet accordion. Kept here so page.tsx reads as the steps.
 */
import { ChevronDown, ChevronLeft, ChevronRight, GripVertical, Heading, ImagePlus, List, Minus, Plus, Search, Star, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import { Media, Spinner } from "@/components/ui";
import { RichText } from "@/components/product/rich-text";
import { isDeliveryItem } from "@/lib/box-worth";
import { FAQ_A_MAX, FAQ_LIMIT, FAQ_Q_MAX, type Faq } from "@/lib/rich-text";
import { adminLabel, cn, inr } from "@/lib/utils";
import { parseVideo, VIDEO_LIMIT } from "@/lib/video-embed";
import { Card, MoneyInput, Toggle, useToast } from "../../_ui";
import { useUploadFile } from "../../_upload";

// ── Layout ───────────────────────────────────────────────

export function Section({ n, id, title, desc, right, children }: { n: number; id: string; title: string; desc?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-6 p-5 sm:p-6">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div className="flex min-w-0 gap-3">
          <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-paper-2 text-[13px] font-semibold text-ink-soft ring-1 ring-line">{n}</span>
          <div className="min-w-0">
            <h2 className="font-sans text-lg leading-7 font-semibold">{title}</h2>
            {desc && <p className="mt-0.5 text-sm text-ink-soft">{desc}</p>}
          </div>
        </div>
        {right}
      </div>
      {children}
    </Card>
  );
}

/** A closed-by-default group of less used fields. */
export function More({ title, children, open }: { title: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details className="group mt-5 rounded-xl border border-line" open={open}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-ink-soft hover:text-ink [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-4 border-t border-line px-4 pt-4 pb-4">{children}</div>
    </details>
  );
}

export function Segmented<V extends string>({ value, onChange, options }: { value: V; onChange: (v: V) => void; options: { value: V; label: string }[] }) {
  return (
    <div className="inline-flex rounded-[10px] border border-line bg-paper-2 p-0.5" role="radiogroup">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn("h-8 rounded-lg px-3.5 text-sm font-semibold transition-colors", value === o.value ? "bg-paper text-ink shadow-sm ring-1 ring-line" : "text-ink-soft hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Thumb({ src, name, className }: { src?: string; name: string; className?: string }) {
  return src ? (
    <Media src={src} alt="" sizes="40px" className={cn("size-9 shrink-0 rounded-lg object-cover ring-1 ring-line", className)} />
  ) : (
    <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg bg-paper-2 text-xs font-semibold text-ink-mute ring-1 ring-line", className)} aria-hidden>
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

// ── Photos ───────────────────────────────────────────────

export function MediaUploader({ images, onChange }: { images: string[]; onChange: (imgs: string[]) => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const uploadFile = useUploadFile();

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const added: string[] = [];
    setBusy(files.length);
    for (const file of Array.from(files)) {
      try {
        added.push(await uploadFile(file));
      } catch (e) {
        toast(`${file.name}: ${(e as Error).message}`, "error");
      }
      setBusy((b) => b - 1);
    }
    if (added.length) onChange([...images, ...added]);
  }

  return (
    <div>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {images.map((src, i) => (
          <div
            key={src}
            draggable
            onDragStart={(e) => {
              setDrag(i);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragEnter={() => drag != null && setOver(i)}
            onDragOver={(e) => e.preventDefault()}
            onDragEnd={() => {
              setDrag(null);
              setOver(null);
            }}
            onDrop={() => {
              if (drag != null && drag !== i) onChange(moveTo(images, drag, i));
              setDrag(null);
              setOver(null);
            }}
            className={cn(
              "group relative aspect-square cursor-grab overflow-hidden rounded-xl bg-paper-2 ring-1 ring-line active:cursor-grabbing",
              i === 0 && "ring-2 ring-ink",
              drag === i && "opacity-40",
              over === i && drag !== i && "ring-2 ring-royal",
            )}
          >
            <Media src={src} alt="" sizes="160px" className="pointer-events-none h-full w-full object-cover" />
            {i === 0 && <span className="absolute top-1.5 left-1.5 rounded-md bg-ink px-1.5 py-0.5 text-[11px] font-semibold text-white">Cover</span>}
            <GripVertical className="absolute top-1.5 right-1.5 hidden size-5 rounded bg-black/40 p-0.5 text-white sm:group-hover:block" aria-hidden />
            {/* Buttons as well as dragging: dragging doesn't work on phones */}
            <div className="absolute inset-x-1.5 bottom-1.5 flex items-center justify-between rounded-lg bg-paper/95 p-0.5 shadow-sm ring-1 ring-line">
              <PhotoBtn label="Move left" disabled={i === 0} onClick={() => onChange(moveTo(images, i, i - 1))}>
                <ChevronLeft className="size-4" />
              </PhotoBtn>
              <PhotoBtn label="Make cover" disabled={i === 0} onClick={() => onChange(moveTo(images, i, 0))}>
                <Star className="size-4" />
              </PhotoBtn>
              <PhotoBtn label="Move right" disabled={i === images.length - 1} onClick={() => onChange(moveTo(images, i, i + 1))}>
                <ChevronRight className="size-4" />
              </PhotoBtn>
              <PhotoBtn label="Remove" danger onClick={() => onChange(images.filter((x) => x !== src))}>
                <X className="size-4" />
              </PhotoBtn>
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            upload(e.dataTransfer.files);
          }}
          className="grid aspect-square place-items-center rounded-xl border-2 border-dashed border-line-strong text-ink-soft transition-colors hover:border-royal hover:text-royal"
        >
          {busy > 0 ? (
            <Spinner />
          ) : (
            <span className="flex flex-col items-center gap-1.5 px-2 text-center text-xs font-semibold">
              <ImagePlus className="size-5" /> Add Photos
            </span>
          )}
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*,video/mp4,video/webm,video/quicktime"
        multiple
        hidden
        onChange={(e) => {
          upload(e.target.files);
          e.target.value = "";
        }}
      />
      <p className="mt-2 text-xs text-ink-mute">The first photo is the cover. Drag to reorder, or use the arrows and ★.</p>
    </div>
  );
}

function PhotoBtn({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn("grid size-7 place-items-center rounded-md text-ink-soft hover:bg-paper-2 hover:text-ink disabled:opacity-25", danger && "hover:bg-gulal-soft hover:text-gulal")}
    >
      {children}
    </button>
  );
}

function moveTo<T>(list: T[], from: number, to: number) {
  const next = [...list];
  const [m] = next.splice(from, 1);
  next.splice(to, 0, m);
  return next;
}

// ── Video links ──────────────────────────────────────────

export function VideoLinks({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="mt-6 border-t border-line pt-5">
      <p className="text-sm font-semibold">Videos from Instagram or YouTube</p>
      <p className="mt-0.5 text-xs text-ink-mute">Paste the link to a reel or video, e.g. the unboxing. Shown on the product page.</p>
      <ul className="mt-3 space-y-2">
        {value.map((link, i) => {
          const v = link.trim() ? parseVideo(link) : null;
          return (
            <li key={i}>
              <div className="flex items-center gap-2">
                <input
                  value={link}
                  onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))}
                  placeholder="https://www.instagram.com/reel/…"
                  className="field min-h-10 py-2 text-sm"
                  aria-label={`Video link ${i + 1}`}
                  aria-invalid={!!link.trim() && !v}
                />
                <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Remove video link ${i + 1}`} className="grid size-10 shrink-0 place-items-center rounded-[10px] text-ink-mute hover:bg-gulal-soft hover:text-gulal">
                  <Trash2 className="size-4" />
                </button>
              </div>
              {link.trim() && (
                <p className={cn("mt-1 text-xs font-medium", v ? "text-mor" : "text-gulal")}>{v ? (v.kind === "instagram" ? "Instagram reel" : v.vertical ? "YouTube Short" : "YouTube video") : "Not a YouTube or Instagram link"}</p>
              )}
            </li>
          );
        })}
      </ul>
      {value.length < VIDEO_LIMIT && (
        <button type="button" onClick={() => onChange([...value, ""])} className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-royal hover:underline">
          <Plus className="size-4" /> Add Video Link
        </button>
      )}
    </div>
  );
}

// ── Box contents ─────────────────────────────────────────

export type Item = { id: number; name: string; adminName: string | null; sku: string; cost: number; originalCost: number; otherCost: number; price: number; visibility: string; images: string[] };
/** Packing edits made from a box: original price (PoP), other costs (POC) and worth price; Your cost = PoP + POC. */
export type PackEdits = Record<number, { originalCost: number; otherCost: number; price: number }>;
type Parts = PackEdits[number];
type Line = { productId: number; qty: number };

export function ContentsEditor({
  value,
  onChange,
  items,
  selfId,
  packEdits,
  onPackEdits,
}: {
  value: Line[];
  onChange: (v: Line[]) => void;
  items: Item[];
  selfId?: number;
  packEdits: PackEdits;
  onPackEdits: (e: PackEdits) => void;
}) {
  const [editCosts, setEditCosts] = useState(false);
  // Packing rarely changes: folded by default, opened by Edit Costs or a tap on its header.
  const [openGroups, setOpenGroups] = useState({ shopper: true, packing: false });
  const byId = new Map(items.map((p) => [p.id, p]));
  const eff = (p: Item) => {
    const e = packEdits[p.id];
    return e ? { ...p, ...e, cost: e.originalCost + e.otherCost } : p;
  };
  const lines = value.map((c) => ({ ...c, p: byId.get(c.productId) }));
  const shopper = lines.filter((l) => l.p?.visibility !== "internal");
  const packing = lines.filter((l) => l.p?.visibility === "internal");

  const setQty = (id: number, qty: number) => onChange(value.map((v) => (v.productId === id ? { ...v, qty: Math.max(1, Math.min(50, qty)) } : v)));
  const remove = (id: number) => onChange(value.filter((v) => v.productId !== id));
  const edit = (p: Item, patch: Partial<Parts>) => {
    const e = eff(p);
    onPackEdits({ ...packEdits, [p.id]: { originalCost: e.originalCost, otherCost: e.otherCost, price: e.price, ...patch } });
  };

  const totals = (ls: typeof lines) => {
    let cost = 0;
    let worth = 0;
    for (const l of ls) {
      if (!l.p) continue;
      const e = eff(l.p);
      cost += e.cost * l.qty;
      if (!isDeliveryItem(e)) worth += e.price * l.qty;
    }
    return { cost, worth };
  };

  const row = (l: (typeof lines)[number], isPacking: boolean) => {
    const p = l.p;
    const e = p ? eff(p) : null;
    const delivery = e ? isDeliveryItem(e) : false;
    return (
      <li key={l.productId} className="px-3 py-2">
        <div className="flex items-center gap-3">
          <Thumb src={p?.images[0]} name={p ? adminLabel(p) : "?"} className="size-8" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{p ? adminLabel(p) : `Item #${l.productId}`}</p>
            {e && (
              <p className="text-xs text-ink-mute tabular-nums">
                {isPacking && editCosts ? `${inr(e.originalCost)} + ${inr(e.otherCost)} = ${inr(e.cost)} each` : `${inr(e.cost)} each`}
                {isPacking && !editCosts && (delivery ? " · not in worth" : ` · adds ${inr(e.price)} to worth`)}
              </p>
            )}
          </div>
          <Stepper value={l.qty} onChange={(q) => setQty(l.productId, q)} label={p ? adminLabel(p) : "item"} />
          <span className="hidden w-16 text-right text-sm text-ink-soft tabular-nums sm:block">{e ? inr(e.cost * l.qty) : ""}</span>
          <button type="button" onClick={() => remove(l.productId)} className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-mute hover:bg-gulal-soft hover:text-gulal" aria-label={`Remove ${p?.name ?? "item"}`}>
            <Trash2 className="size-4" />
          </button>
        </div>
        {isPacking && editCosts && p && e && (
          <div className="mt-2 grid grid-cols-3 gap-3 pl-11 sm:max-w-lg">
            <label className="text-xs text-ink-soft">
              Original Price (PoP)
              <MoneyInput value={e.originalCost} onChange={(v) => edit(p, { originalCost: v ?? 0 })} className="mt-1 h-9 min-h-0 py-1 text-sm" aria-label={`Original price of ${p.name}`} />
            </label>
            <label className="text-xs text-ink-soft">
              Other Costs (POC)
              <MoneyInput value={e.otherCost} onChange={(v) => edit(p, { otherCost: v ?? 0 })} className="mt-1 h-9 min-h-0 py-1 text-sm" aria-label={`Other costs of ${p.name}`} />
            </label>
            {delivery ? (
              <p className="self-end pb-2 text-xs text-ink-mute">Delivery: not in worth</p>
            ) : (
              <label className="text-xs text-ink-soft">
                Adds to Worth
                <MoneyInput value={e.price} onChange={(v) => edit(p, { price: v ?? 0 })} className="mt-1 h-9 min-h-0 py-1 text-sm" aria-label={`Worth of ${p.name}`} />
              </label>
            )}
          </div>
        )}
      </li>
    );
  };

  const group = (key: "shopper" | "packing", title: string, ls: typeof lines, isPacking: boolean, empty: string) => {
    const t = totals(ls);
    const open = openGroups[key] || ls.length === 0;
    return (
      <div className="overflow-hidden rounded-xl border border-line">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-paper-2 py-1.5 pr-3 pl-1.5">
          <button
            type="button"
            onClick={() => setOpenGroups((g) => ({ ...g, [key]: !g[key] }))}
            aria-expanded={open}
            className="flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-paper"
          >
            <ChevronDown className={cn("size-4 shrink-0 text-ink-mute transition-transform", !open && "-rotate-90")} aria-hidden />
            <span className="text-sm font-semibold">{title}</span>
            <span className="text-xs text-ink-mute tabular-nums">
              {ls.length} · cost {inr(t.cost)}
            </span>
          </button>
          {isPacking && ls.length > 0 && (
            <Toggle
              checked={editCosts}
              onChange={(v) => {
                setEditCosts(v);
                if (v) setOpenGroups((g) => ({ ...g, packing: true }));
              }}
              label="Edit Costs"
            />
          )}
        </div>
        {open && (
          <div className="border-t border-line">
            {isPacking && editCosts && <p className="border-b border-line bg-gold-soft px-3 py-2 text-xs text-gold-ink">Changes apply to every box that uses this item. They save with the box.</p>}
            {ls.length ? <ul className="divide-y divide-line">{ls.map((l) => row(l, isPacking))}</ul> : <p className="px-3 py-4 text-sm text-ink-mute">{empty}</p>}
            {ls.length > 0 && (
              <p className="flex justify-between border-t border-line px-3 py-2 text-xs text-ink-soft tabular-nums">
                <span>Cost {inr(t.cost)}</span>
                <span>Counts in worth {inr(t.worth)}</span>
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <AddItem items={items.filter((p) => p.id !== selfId && !value.some((v) => v.productId === p.id))} onAdd={(id) => onChange([...value, { productId: id, qty: 1 }])} />
      {group("shopper", "Items Shoppers Get", shopper, false, "Nothing yet. Search above to add items.")}
      {group("packing", "Packing and Delivery", packing, true, "No packing yet. Add boxes, stickers and delivery so the cost is right.")}
    </div>
  );
}

function Stepper({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const btn = "grid size-8 place-items-center text-ink-soft hover:bg-paper-2 hover:text-ink disabled:opacity-30";
  return (
    <div className="flex shrink-0 items-center rounded-lg border border-line">
      <button type="button" className={cn(btn, "rounded-l-lg")} onClick={() => onChange(value - 1)} disabled={value <= 1} aria-label={`One less ${label}`}>
        <Minus className="size-3.5" />
      </button>
      <span className="w-7 text-center text-sm font-semibold tabular-nums" aria-live="polite">
        {value}
      </span>
      <button type="button" className={cn(btn, "rounded-r-lg")} onClick={() => onChange(value + 1)} disabled={value >= 50} aria-label={`One more ${label}`}>
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

function AddItem({ items, onAdd }: { items: Item[]; onAdd: (id: number) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const needle = q.trim().toLowerCase();
  const matches = items.filter((p) => !needle || `${p.name} ${p.adminName ?? ""} ${p.sku}`.toLowerCase().includes(needle)).slice(0, 8);
  const pick = (id: number) => {
    onAdd(id);
    setQ("");
    setActive(0);
  };
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-mute" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          else if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, matches.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (open && matches[active]) pick(matches[active].id);
          }
        }}
        placeholder="Add an item or packing to this box"
        className="field pl-9"
        role="combobox"
        aria-expanded={open && matches.length > 0}
        aria-controls="add-item-list"
        aria-autocomplete="list"
      />
      {open && matches.length > 0 && (
        <ul id="add-item-list" role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-auto rounded-xl border border-line bg-paper p-1 shadow-float">
          {matches.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(p.id)}
                className={cn("flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left", i === active && "bg-paper-2")}
              >
                <Thumb src={p.images[0]} name={adminLabel(p)} className="size-8" />
                <span className="min-w-0 flex-1 truncate text-sm">{adminLabel(p)}</span>
                {p.visibility === "internal" && <span className="rounded-md bg-paper-2 px-1.5 py-0.5 text-[11px] font-medium text-ink-soft ring-1 ring-line">Packing</span>}
                <span className="w-14 text-right text-xs text-ink-mute tabular-nums">{inr(p.cost)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Description ──────────────────────────────────────────

export function DescriptionEditor({
  value,
  onChange,
  label = "Description",
  rows = 12,
  maxLength = 5000,
  placeholder = "## About the Mala\nHand-knotted Tulsi beads for daily japa.\n\n## How to Use\n- Chant one mantra per bead\n- Keep it in a japa bag",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<"write" | "preview">("write");

  const prefix = (mark: string) => {
    const el = ref.current;
    if (!el) return;
    const at = el.selectionStart;
    const start = value.lastIndexOf("\n", at - 1) + 1;
    if (value.startsWith(mark, start)) return el.focus();
    const next = value.slice(0, start) + mark + value.slice(start);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(at + mark.length, at + mark.length);
    });
  };

  const tool = "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-ink-soft hover:bg-paper hover:text-ink";
  return (
    <div className="overflow-hidden rounded-xl border border-line-strong focus-within:border-royal">
      <div className="flex items-center justify-between gap-2 border-b border-line bg-paper-2 px-1.5 py-1">
        <div className="flex gap-0.5">
          {mode === "write" && (
            <>
              <button type="button" className={tool} onClick={() => prefix("## ")} aria-label="Heading">
                <Heading className="size-4" /> <span className="hidden sm:inline">Heading</span>
              </button>
              <button type="button" className={tool} onClick={() => prefix("- ")} aria-label="Bullet">
                <List className="size-4" /> <span className="hidden sm:inline">Bullet</span>
              </button>
            </>
          )}
        </div>
        <Segmented value={mode} onChange={setMode} options={[{ value: "write", label: "Write" }, { value: "preview", label: "Preview" }]} />
      </div>
      {mode === "write" ? (
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={rows}
          maxLength={maxLength}
          aria-label={label}
          className="block w-full resize-y bg-paper px-4 py-3 text-base leading-relaxed outline-none"
          placeholder={placeholder}
        />
      ) : (
        <div className="min-h-[18rem] bg-paper px-4 py-3">{value.trim() ? <RichText text={value} /> : <p className="text-sm text-ink-mute">Nothing written yet.</p>}</div>
      )}
    </div>
  );
}

// ── Questions ────────────────────────────────────────────

export function FaqEditor({ value, onChange }: { value: Faq[]; onChange: (v: Faq[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const set = (i: number, patch: Partial<Faq>) => onChange(value.map((y, j) => (j === i ? { ...y, ...patch } : y)));
  return (
    <div>
      {value.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {value.map((x, i) => {
            const isOpen = open === i;
            return (
              <li key={i}>
                <button type="button" onClick={() => setOpen(isOpen ? null : i)} aria-expanded={isOpen} className={cn("flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper-2", isOpen && "bg-paper-2")}>
                  <span className="w-7 shrink-0 text-xs font-semibold text-ink-mute">Q{i + 1}</span>
                  <span className={cn("min-w-0 flex-1 truncate text-sm", x.q.trim() ? "font-medium" : "text-ink-mute")}>{x.q.trim() || "New question"}</span>
                  {!x.a.trim() && x.q.trim() && <span className="shrink-0 rounded-md bg-gold-soft px-1.5 py-0.5 text-[11px] font-medium text-gold-ink">No answer</span>}
                  <ChevronDown className={cn("size-4 shrink-0 text-ink-mute transition-transform", isOpen && "rotate-180")} aria-hidden />
                </button>
                {isOpen && (
                  <div className="space-y-3 border-t border-line px-4 pt-3 pb-4">
                    <input value={x.q} onChange={(e) => set(i, { q: e.target.value })} placeholder="e.g. How do I clean this mala?" maxLength={FAQ_Q_MAX} className="field" aria-label={`Question ${i + 1}`} autoFocus={!x.q} />
                    <textarea value={x.a} onChange={(e) => set(i, { a: e.target.value })} placeholder="The answer, in one or two sentences" maxLength={FAQ_A_MAX} rows={3} className="field" aria-label={`Answer ${i + 1}`} />
                    <button
                      type="button"
                      onClick={() => {
                        onChange(value.filter((_, j) => j !== i));
                        setOpen(null);
                      }}
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-gulal"
                    >
                      <Trash2 className="size-4" /> Remove Question
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {value.length < FAQ_LIMIT && (
        <button
          type="button"
          onClick={() => {
            onChange([...value, { q: "", a: "" }]);
            setOpen(value.length);
          }}
          className={cn("inline-flex items-center gap-1.5 text-sm font-semibold text-royal hover:underline", value.length > 0 && "mt-3")}
        >
          <Plus className="size-4" /> Add Question
        </button>
      )}
    </div>
  );
}
