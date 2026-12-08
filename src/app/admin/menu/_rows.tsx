"use client";
/** Admin → Shop menu: the sortable rows (drag or up/down buttons), inline rename, and the Add/Edit Link form. */
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { Select } from "@/components/select";
import { Button } from "@/components/ui";
import { MENU_LABEL_MAX, menuHrefProblem, type MenuItemSetting } from "@/lib/nav-items";
import { cn } from "@/lib/utils";
import { Toggle } from "../_ui";

export function move<T>(xs: T[], from: number, to: number) {
  const next = [...xs];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}

const DRAG_TYPE = "application/x-vv-menu-row";

/**
 * Dragging rows inside one list. Only the grip starts a drag (pressing it arms its row), so text and buttons in
 * the row behave normally; rows being edited can't be dragged.
 */
export function useDragSort(onMove: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [armed, setArmed] = useState<number | null>(null);
  const end = () => {
    setDrag(null);
    setOver(null);
    setArmed(null);
  };
  const gripProps = (i: number) => ({
    onPointerDown: () => {
      setArmed(i);
      // A plain click on the grip (no drag) disarms again; a real drag ends in onDragEnd instead.
      window.addEventListener("pointerup", () => setArmed((a) => (a === i ? null : a)), { once: true });
    },
  });
  const rowProps = (i: number, enabled = true) => ({
    draggable: enabled && armed === i,
    onDragStart: (e: React.DragEvent) => {
      if (armed !== i) return e.preventDefault();
      setDrag(i);
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData(DRAG_TYPE, String(i));
    },
    onDragEnter: () => drag != null && setOver(i),
    onDragOver: (e: React.DragEvent) => {
      if (drag == null) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    },
    onDragEnd: end,
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      if (drag != null && drag !== i) onMove(drag, i);
      end();
    },
  });
  return { drag, over, rowProps, gripProps };
}

const btnBase = "grid size-11 shrink-0 place-items-center rounded-lg transition-colors hover:bg-sky focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-royal disabled:pointer-events-none disabled:opacity-25";
const iconBtn = `${btnBase} text-ink-soft hover:text-ink`;

export function MoveButtons({ i, n, name, onMove }: { i: number; n: number; name: string; onMove: (to: number) => void }) {
  return (
    <span className="flex shrink-0">
      <button type="button" data-move="up" aria-label={`Move ${name} up`} title="Move up" disabled={i === 0} onClick={() => onMove(i - 1)} className={iconBtn}>
        <ArrowUp className="size-4" />
      </button>
      <button type="button" data-move="down" aria-label={`Move ${name} down`} title="Move down" disabled={i === n - 1} onClick={() => onMove(i + 1)} className={iconBtn}>
        <ArrowDown className="size-4" />
      </button>
    </span>
  );
}

export function EyeButton({ shown, name, onChange }: { shown: boolean; name: string; onChange: (shown: boolean) => void }) {
  return (
    <button
      type="button"
      aria-label={shown ? `Hide ${name}` : `Show ${name}`}
      title={shown ? "Shown: click to hide" : "Hidden: click to show"}
      onClick={() => onChange(!shown)}
      className={shown ? iconBtn : `${btnBase} text-gulal`}
    >
      {shown ? <Eye className="size-[18px]" /> : <EyeOff className="size-[18px]" />}
    </button>
  );
}

export function Grip({ onPointerDown }: { onPointerDown?: () => void }) {
  return (
    <span onPointerDown={onPointerDown} className="hidden w-6 shrink-0 cursor-grab justify-center self-stretch items-center text-ink-mute active:cursor-grabbing sm:flex" title="Drag to move" aria-hidden>
      <GripVertical className="size-4" />
    </span>
  );
}

export function Tag({ children, tone = "grey" }: { children: React.ReactNode; tone?: "grey" | "red" | "blue" | "amber" }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-md px-1.5 text-[11px] font-semibold",
        tone === "grey" && "bg-paper-2 text-ink-soft",
        tone === "red" && "bg-gulal-soft text-gulal",
        tone === "blue" && "bg-sky text-royal",
        tone === "amber" && "bg-gold-soft text-gold-ink",
      )}
    >
      {children}
    </span>
  );
}

/** Inline rename of a built-in item. Empty = back to the store wording. */
export function RenameField({ current, original, onDone, onCancel }: { current: string; original: string; onDone: (label: string | undefined) => void; onCancel: () => void }) {
  const [v, setV] = useState(current);
  const id = useId();
  const done = () => {
    const t = v.trim();
    onDone(t && t !== original ? t : undefined);
  };
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <label htmlFor={id} className="sr-only">
        New name in the menu (store wording: {original})
      </label>
      <input
        id={id}
        autoFocus
        value={v}
        maxLength={MENU_LABEL_MAX}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            done();
          }
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        placeholder={original}
        className="field h-10 max-w-[16rem] min-w-0 flex-1"
      />
      <Button type="button" size="sm" onClick={done}>
        Done
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      {current !== original && (
        <button type="button" className="h-10 text-sm font-semibold text-royal hover:underline" onClick={() => onDone(undefined)}>
          Use “{original}”
        </button>
      )}
    </div>
  );
}

export type PageOption = { group: string; label: string; href: string };
const OTHER = "__other";

/** Add Link / Edit Link: name, where it goes (store page picker or own link), new tab, place. */
export function LinkForm({ initial, pages, onSave, onCancel, onRemove }: { initial?: MenuItemSetting; pages: PageOption[]; onSave: (l: MenuItemSetting) => void; onCancel: () => void; onRemove?: () => void }) {
  const knownHref = (h?: string) => !!h && pages.some((p) => p.href === h);
  const [label, setLabel] = useState(initial?.label ?? "");
  const [pick, setPick] = useState(initial ? (knownHref(initial.href) ? initial.href! : OTHER) : "");
  const [typed, setTyped] = useState(initial && !knownHref(initial.href) ? (initial.href ?? "") : "");
  const [tab, setTab] = useState(!!initial?.newTab);
  const [place, setPlace] = useState<"top" | "help">(initial?.in === "help" ? "help" : "top");
  const [errors, setErrors] = useState<{ label?: string; href?: string }>({});
  const uid = useId();

  const options = [...pages.map((p) => ({ value: p.href, label: `${p.group} · ${p.label}` })), { value: OTHER, label: "Other Link (type a /page or https:// address)" }];
  const href = pick === OTHER ? typed.trim() : pick;

  const save = () => {
    const l = label.trim();
    const e: typeof errors = {};
    if (!l) e.label = "Give the link a name, for example “Corporate Gifting”.";
    if (!pick) e.href = "Choose where the link goes.";
    else {
      const problem = menuHrefProblem(href);
      if (problem) e.href = problem;
    }
    setErrors(e);
    if (e.label || e.href) return;
    onSave({ id: initial?.id ?? `link:${Date.now().toString(36)}`, label: l, href, ...(initial?.hidden && { hidden: true }), ...(tab && { newTab: true }), ...(place === "help" && { in: "help" as const }) });
  };

  return (
    <div
      className="space-y-4 rounded-xl border border-royal/30 bg-sky/30 p-4"
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
    >
      <p className="font-semibold">{initial ? `Edit “${initial.label}”` : "Add a Link"}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${uid}-name`} className="label">
            Name in the Menu
          </label>
          <input
            id={`${uid}-name`}
            autoFocus
            value={label}
            maxLength={MENU_LABEL_MAX}
            onChange={(e) => setLabel(e.target.value)}
            className="field"
            placeholder="Corporate Gifting"
            aria-invalid={!!errors.label}
            aria-describedby={`${uid}-name-help`}
          />
          <p id={`${uid}-name-help`} className={cn("mt-1 text-xs", errors.label ? "font-semibold text-gulal" : "text-ink-mute")}>
            {errors.label ?? `${label.trim().length} of ${MENU_LABEL_MAX} letters. Short names fit the bar best.`}
          </p>
        </div>
        <div>
          <span id={`${uid}-to`} className="label">
            Where It Goes
          </span>
          <Select
            aria-labelledby={`${uid}-to`}
            value={pick}
            searchable
            placeholder="Choose a page…"
            onChange={(v) => {
              setPick(v);
              setErrors((x) => ({ ...x, href: undefined }));
              const page = pages.find((p) => p.href === v);
              if (page && !label.trim()) setLabel(page.label.slice(0, MENU_LABEL_MAX));
            }}
            options={options}
          />
          {pick === OTHER && (
            <>
              <label htmlFor={`${uid}-url`} className="sr-only">
                Link address
              </label>
              <input
                id={`${uid}-url`}
                value={typed}
                onChange={(e) => {
                  setTyped(e.target.value);
                  setErrors((x) => ({ ...x, href: undefined }));
                }}
                className="field mt-2"
                placeholder="/c/corporate or https://instagram.com/…"
                inputMode="url"
                autoComplete="off"
                aria-invalid={!!errors.href}
                aria-describedby={`${uid}-to-help`}
              />
            </>
          )}
          <p id={`${uid}-to-help`} className={cn("mt-1 text-xs", errors.href ? "font-semibold text-gulal" : "text-ink-mute")} role={errors.href ? "alert" : undefined}>
            {errors.href ?? (pick === OTHER ? "A store page starts with / (like /deals). Another website needs the full https:// address." : pick ? `Goes to ${href}` : "Pick a store page, category, set, custom page or product. Type to search.")}
          </p>
        </div>
        <fieldset>
          <legend className="label">Place</legend>
          <div className="inline-flex rounded-lg border border-line bg-paper p-1">
            {(
              [
                ["top", "In the Bar"],
                ["help", "Inside Help"],
              ] as const
            ).map(([v, t]) => (
              <button key={v} type="button" aria-pressed={place === v} onClick={() => setPlace(v)} className={cn("h-9 rounded-md px-3 text-sm font-semibold transition-colors", place === v ? "bg-ink text-paper" : "text-ink-soft hover:text-ink")}>
                {t}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="flex items-end pb-1.5">
          <Toggle checked={tab} onChange={setTab} label="Open in a New Tab" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" onClick={save}>
          {initial ? "Save Link" : "Add Link"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {onRemove && (
          <button type="button" onClick={onRemove} className="ml-auto inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-gulal hover:bg-gulal-soft">
            <Trash2 className="size-4" aria-hidden /> Remove Link
          </button>
        )}
      </div>
    </div>
  );
}
