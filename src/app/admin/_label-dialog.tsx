"use client";
/**
 * "Print Shipping Labels" dialog: 1. which printer (label printer roll or A4 sheet), 2. label size or labels per
 * sheet (+ first empty spot on a half-used sticker sheet, cut lines), with a live picture of the page. The choice is
 * remembered on this computer (it belongs to the printer next to it), except the start spot.
 */
import { FileText, Printer, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Spinner } from "@/components/ui";
import { cleanLayout, fit, LABEL_DESIGN, type LabelLayout, mmText, pagesFor, PER_SHEET, ROLL_LIMITS, ROLL_SIZES, SHEET_GRIDS, sheet } from "@/lib/label-layout";
import { cn } from "@/lib/utils";
import { Toggle } from "./_ui";

const KEY = "vv-label-layout";

function loadLayout(): LabelLayout {
  try {
    return cleanLayout({ ...JSON.parse(localStorage.getItem(KEY) ?? "null"), start: 1 });
  } catch {
    return cleanLayout(null);
  }
}

export function LabelDialog({
  open,
  onClose,
  count,
  scope,
  onPrint,
}: {
  open: boolean;
  onClose: () => void;
  /** Labels to print, when known (ticked orders / one order). */
  count: number | null;
  /** One line saying which orders, e.g. "3 ticked orders". */
  scope: string;
  onPrint: (layout: LabelLayout) => Promise<boolean>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [layout, setLayout] = useState<LabelLayout>(() => cleanLayout(null));
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      const l = loadLayout();
      setLayout(l);
      setCustom(!ROLL_SIZES.some((r) => r.w === l.roll.w && r.h === l.roll.h));
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  const set = (patch: Partial<LabelLayout>) => setLayout((l) => cleanLayout({ ...l, ...patch }));
  const close = () => !busy && onClose();

  async function print() {
    const l = cleanLayout(layout);
    localStorage.setItem(KEY, JSON.stringify({ ...l, start: 1 }));
    setBusy(true);
    const ok = await onPrint(l); // opens the PDF tab inside this click
    setBusy(false);
    if (ok) onClose();
  }

  const { spots, pad } = sheet(layout);
  const each = fit(spots[0], pad);
  const pages = count == null ? null : pagesFor(layout, count);

  return (
    <dialog
      ref={ref}
      aria-label="Print shipping labels"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => e.target === e.currentTarget && close()}
      className="m-auto max-h-[92svh] w-[min(46rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl bg-paper p-0 text-ink shadow-xl backdrop:bg-black/40"
    >
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold">Print Shipping Labels</h2>
          <p className="text-sm text-ink-soft">{scope}</p>
        </div>
        <button type="button" onClick={close} className="grid size-8 shrink-0 place-items-center rounded-lg hover:bg-paper-2" aria-label="Close">
          <X className="size-4" aria-hidden />
        </button>
      </div>

      <div className="grid gap-6 px-5 py-5 sm:grid-cols-[1fr_13rem]">
        <div className="space-y-6">
          <section>
            <h3 className="mb-2 text-sm font-semibold"><Step n={1} />Which printer?</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <Choice active={layout.paper === "roll"} onClick={() => set({ paper: "roll" })} icon={<Printer className="size-5" aria-hidden />} title="Label Printer" text="Thermal printer with a roll of sticker labels. One label per sticker." />
              <Choice active={layout.paper === "a4"} onClick={() => set({ paper: "a4" })} icon={<FileText className="size-5" aria-hidden />} title="A4 Sheet" text="Normal printer. Plain A4 paper or A4 sticker sheets." />
            </div>
          </section>

          {layout.paper === "roll" ? (
            <section>
              <h3 className="mb-2 text-sm font-semibold"><Step n={2} />Label size</h3>
              <div className="flex flex-wrap gap-2">
                {ROLL_SIZES.map((r) => (
                  <Pill key={r.key} active={!custom && layout.roll.w === r.w && layout.roll.h === r.h} onClick={() => { setCustom(false); set({ roll: { w: r.w, h: r.h } }); }}>
                    <span className="font-semibold">{r.label}</span> <span className="text-ink-soft">{r.note}</span>
                  </Pill>
                ))}
                <Pill active={custom} onClick={() => setCustom(true)}><span className="font-semibold">Other Size</span></Pill>
              </div>
              {custom && (
                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <MmInput label="Width" value={layout.roll.w} onChange={(w) => set({ roll: { ...layout.roll, w } })} />
                  <span className="pb-2.5 text-ink-mute">×</span>
                  <MmInput label="Height" value={layout.roll.h} onChange={(h) => set({ roll: { ...layout.roll, h } })} />
                  <p className="w-full text-xs text-ink-mute">In millimetres, as written on the label roll ({ROLL_LIMITS.min}–{ROLL_LIMITS.max} mm).</p>
                </div>
              )}
            </section>
          ) : (
            <section className="space-y-4">
              <div>
                <h3 className="mb-2 text-sm font-semibold"><Step n={2} />Labels on each sheet</h3>
                <div className="flex flex-wrap gap-2">
                  {PER_SHEET.map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={layout.perSheet === n}
                      onClick={() => set({ perSheet: n, start: 1 })}
                      className={cn("flex w-16 flex-col items-center gap-1.5 rounded-lg border px-2 py-2 text-sm transition-colors", layout.perSheet === n ? "border-ink bg-paper-2 font-semibold" : "border-line hover:border-line-strong")}
                    >
                      <GridIcon n={n} />
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold"><Step n={3} />Start at spot {layout.start}</p>
                <p className="text-sm text-ink-soft">{layout.perSheet === 1 ? "One label fills the sheet." : "Using a sticker sheet that's partly used? Tap the first empty spot in the picture."}</p>
              </div>
              <div className="[&_button]:text-left"><Toggle checked={layout.cutLines} onChange={(cutLines) => set({ cutLines })} label="Dashed lines to cut along (for plain paper)" /></div>
            </section>
          )}
        </div>

        <figure className="space-y-2">
          <Preview layout={layout} count={count} onSpot={(i) => set({ start: i + 1 })} />
          <figcaption className="text-center text-xs text-ink-soft">
            Each label {mmText(each.w)} × {mmText(each.h)} mm{each.rotated ? ", turned sideways" : ""}
            {pages != null && (
              <>
                <br />
                {count} {count === 1 ? "label" : "labels"} on {pages} {layout.paper === "roll" ? (pages === 1 ? "sticker" : "stickers") : pages === 1 ? "sheet" : "sheets"}
              </>
            )}
          </figcaption>
        </figure>
      </div>

      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper px-5 py-3">
        <p className="text-xs text-ink-soft">Opens a PDF. In the print window choose <b>Actual size</b> (100%), not “Fit to page”.</p>
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={close} disabled={busy}>Cancel</Button>
          <Button type="button" size="sm" onClick={print} disabled={busy}>
            {busy ? <Spinner className="size-4" /> : <Printer className="size-4" aria-hidden />} Open Labels
          </Button>
        </div>
      </div>
    </dialog>
  );
}

const Step = ({ n }: { n: number }) => <span className="mr-2 inline-grid size-5 place-items-center rounded-full bg-ink text-[11px] font-semibold text-paper">{n}</span>;

function Choice({ active, onClick, icon, title, text }: { active: boolean; onClick: () => void; icon: React.ReactNode; title: string; text: string }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={cn("flex gap-3 rounded-lg border p-3 text-left transition-colors", active ? "border-ink bg-paper-2 ring-1 ring-ink" : "border-line hover:border-line-strong")}>
      <span className={cn("mt-0.5 shrink-0", active ? "text-ink" : "text-ink-mute")}>{icon}</span>
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-ink-soft">{text}</span>
      </span>
    </button>
  );
}

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={cn("rounded-lg border px-3 py-2 text-left text-sm transition-colors", active ? "border-ink bg-paper-2 ring-1 ring-ink" : "border-line hover:border-line-strong")}>
      {children}
    </button>
  );
}

function MmInput({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <label className="text-sm">
      <span className="mb-1 block text-ink-soft">{label}</span>
      <span className="flex items-center gap-1.5">
        <input
          inputMode="numeric"
          value={text}
          onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 3))}
          onBlur={() => (Number(text) ? onChange(Number(text)) : setText(String(value)))}
          className="field w-20 text-base sm:text-sm"
        />
        mm
      </span>
    </label>
  );
}

function GridIcon({ n }: { n: keyof typeof SHEET_GRIDS }) {
  const [c, r] = SHEET_GRIDS[n];
  return (
    <svg viewBox="0 0 21 29.7" className="h-7 w-5" aria-hidden>
      <rect x="0.5" y="0.5" width="20" height="28.7" rx="1" fill="none" stroke="currentColor" strokeOpacity=".35" />
      {Array.from({ length: c * r }, (_, i) => (
        <rect key={i} x={2 + (i % c) * (17 / c)} y={2 + Math.floor(i / c) * (25.7 / r)} width={17 / c - 1} height={25.7 / r - 1} rx=".5" fill="currentColor" fillOpacity=".55" />
      ))}
    </svg>
  );
}

/** The first page as it will print: labels drawn as small sketches, used spots greyed, empty spots dashed. */
function Preview({ layout, count, onSpot }: { layout: LabelLayout; count: number | null; onSpot: (i: number) => void }) {
  const { page, spots, pad } = sheet(layout);
  const first = layout.paper === "a4" ? layout.start - 1 : 0;
  const filled = count == null ? spots.length : Math.min(spots.length, first + count);
  const pickable = layout.paper === "a4" && spots.length > 1;
  return (
    <svg viewBox={`-2 -2 ${page.w + 4} ${page.h + 4}`} className="mx-auto block max-h-72 w-full drop-shadow-sm" role="img" aria-label="Preview of the first page">
      <rect x="0" y="0" width={page.w} height={page.h} fill="white" stroke="#c9c9c9" strokeWidth="0.8" />
      {layout.paper === "a4" && layout.cutLines && spots.length > 1 && spots.map((s, i) => <rect key={`c${i}`} x={s.x} y={s.y} width={s.w} height={s.h} fill="none" stroke="#aaa" strokeWidth="0.5" strokeDasharray="2 2" />)}
      {spots.map((s, i) => {
        const f = fit(s, pad);
        const used = i < first;
        const has = !used && i < filled;
        return (
          <g key={i} onClick={pickable ? () => onSpot(i) : undefined} className={pickable ? "cursor-pointer" : undefined}>
            <rect x={s.x} y={s.y} width={s.w} height={s.h} fill="transparent" />
            {used ? (
              <>
                <rect x={f.x} y={f.y} width={f.w} height={f.h} fill="#eee" stroke="#ccc" strokeWidth="0.6" />
                <text x={s.x + s.w / 2} y={s.y + s.h / 2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.min(s.w, s.h) / 7} fill="#999">Used</text>
              </>
            ) : has ? (
              <g transform={`translate(${f.x} ${f.y})${f.rotated ? ` translate(${LABEL_DESIGN.h * f.s} 0) rotate(90)` : ""} scale(${f.s})`}>
                <LabelSketch />
              </g>
            ) : (
              <rect x={f.x} y={f.y} width={f.w} height={f.h} fill="none" stroke="#bbb" strokeWidth="0.6" strokeDasharray="3 2" />
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** A 100 × 150 sketch of the label (same blocks as the PDF). */
function LabelSketch() {
  const bars = [3, 1, 2, 1, 1, 3, 2, 1, 1, 2, 3, 1, 1, 1, 2, 2, 1, 3, 1, 2, 1, 1, 3, 1, 2];
  let x = 14;
  return (
    <g>
      <rect x="2.5" y="2.5" width="95" height="145" fill="white" stroke="#111" strokeWidth="0.8" />
      <rect x="5" y="5" width="22" height="12" rx="1" fill="#111" fillOpacity=".75" />
      <rect x="70" y="11.5" width="26" height="8" fill="#111" />
      <line x1="4" x2="96" y1="21" y2="21" stroke="#111" strokeWidth="0.6" />
      <rect x="5" y="27" width="45" height="5" fill="#111" />
      {[36, 42, 48, 54].map((y) => <rect key={y} x="5" y={y} width={y === 54 ? 40 : 75} height="3" fill="#888" />)}
      <rect x="5" y="62" width="52" height="12" fill="none" stroke="#111" strokeWidth="0.7" />
      <rect x="62" y="65" width="28" height="5" fill="#666" />
      <line x1="4" x2="96" y1="79" y2="79" stroke="#111" strokeWidth="0.6" />
      {bars.map((w, i) => {
        const r = i % 2 === 0 ? <rect key={i} x={x} y="83" width={w * 0.95} height="13" fill="#111" /> : null;
        x += w * 0.95 + 0.9;
        return r;
      })}
      <line x1="4" x2="96" y1="103" y2="103" stroke="#111" strokeWidth="0.4" />
      <rect x="28" y="107" width="44" height="10" fill="#111" fillOpacity=".8" />
      <rect x="32" y="120" width="36" height="3" fill="#888" />
      <line x1="4" x2="96" y1="130" y2="130" stroke="#111" strokeWidth="0.4" />
      <rect x="5" y="134" width="60" height="3" fill="#888" />
      <rect x="5" y="140" width="45" height="3" fill="#888" />
    </g>
  );
}
