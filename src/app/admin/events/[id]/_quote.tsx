"use client";
/**
 * Quote builder: the admin enters the trip facts, the server engine (previewQuote) works out the lines from the
 * pricing rules in force, the admin fills anything it can't price, overrides a line with a reason, and saves a
 * version. Amounts are never worked out here: this only shows what the server returns.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Select } from "@/components/select";
import type { EventEnquiry } from "@/db/schema";
import { useTRPC } from "@/lib/trpc/client";
import { cn, formatDate, inr } from "@/lib/utils";
import type { LineStatus, QuoteInputs, QuoteLine, QuoteResult } from "@/server/events/pricing";
import { Card, ConfirmButton, Field, MoneyInput, useToast } from "../../_ui";

type Enquiry = Pick<EventEnquiry, "id" | "eventDate" | "dateFrom" | "dateTo" | "durationMinutes" | "days" | "accommodationByClient" | "soundAvailable">;

const STATUS: Record<LineStatus, [string, string]> = {
  ok: ["Priced", "bg-mor-soft text-mor"],
  client: ["Client pays", "bg-paper-2 text-ink-soft"],
  needs_admin: ["Needs your amount", "bg-gulal-soft text-gulal"],
  needs_approval: ["Needs approval", "bg-gold-soft text-gold-ink"],
  pending: ["Not decided", "bg-gold-soft text-gold-ink"],
};
const TRAVEL_KINDS = [
  { value: "road", label: "Road" },
  { value: "rail", label: "Train" },
  { value: "air", label: "Flight" },
  { value: "local", label: "Local transport" },
  { value: "other", label: "Other" },
] as const;
const TIERS = [
  { value: "local", label: "Local" },
  { value: "nearby", label: "Nearby" },
  { value: "further", label: "Further away" },
] as const;

function startInputs(e: Enquiry): QuoteInputs {
  const from = e.eventDate || e.dateFrom || "";
  const to = e.eventDate || e.dateTo || from;
  return {
    departureDate: from,
    returnDate: to,
    teamSize: 1,
    performanceDays: e.days ?? 1,
    performanceMinutes: e.durationMinutes ?? 180,
    travelMode: "A",
    travelCosts: [],
    accommodation: { mode: e.accommodationByClient === "yes" ? "client" : "pending" },
    sound: { mode: e.soundAvailable === "yes" ? "client" : "pending" },
    instruments: [],
    localMusicians: [],
    otherCosts: [],
    overrides: {},
  };
}

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export function QuoteSection({ enquiry }: { enquiry: Enquiry }) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const quotes = useQuery(trpc.eventsAdmin.quotes.queryOptions({ enquiryId: enquiry.id })).data ?? [];
  const [editing, setEditing] = useState<number | null>(null);
  const [inputs, setInputs] = useState<QuoteInputs>(() => startInputs(enquiry));
  const [proposed, setProposed] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<QuoteResult | null>(null);
  /** What the saved draft holds, so Approve only runs on what was saved. */
  const [savedKey, setSavedKey] = useState("");
  const set = (patch: Partial<QuoteInputs>) => setInputs((i) => ({ ...i, ...patch }));

  const refresh = () => {
    qc.invalidateQueries({ queryKey: trpc.eventsAdmin.quotes.queryKey({ enquiryId: enquiry.id }) });
    qc.invalidateQueries({ queryKey: trpc.eventsAdmin.get.queryKey({ id: enquiry.id }) });
  };
  const preview = useMutation(trpc.eventsAdmin.previewQuote.mutationOptions({ onSuccess: setResult }));
  const ready = isDay(inputs.departureDate) && isDay(inputs.returnDate);
  // Ask the server again a moment after the last change.
  const key = JSON.stringify(inputs);
  const last = useRef("");
  useEffect(() => {
    if (!open || !ready || key === last.current) return;
    const t = setTimeout(() => {
      last.current = key;
      preview.mutate({ inputs });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, open, ready]);

  const save = useMutation(
    trpc.eventsAdmin.saveQuote.mutationOptions({
      onSuccess: (r) => {
        toast(r.created ? `Saved as version ${r.version}` : `Version ${r.version} updated`);
        setEditing(r.id);
        setSavedKey(JSON.stringify([inputs, proposed, note]));
        setResult(r.result);
        refresh();
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );
  const approve = useMutation(trpc.eventsAdmin.approveQuote.mutationOptions({ onSuccess: () => (toast("Quote approved"), setOpen(false), setEditing(null), refresh()), onError: (e) => toast(e.message, "error") }));
  const share = useMutation(trpc.eventsAdmin.shareQuote.mutationOptions({ onSuccess: () => (toast("Marked as shared"), refresh()), onError: (e) => toast(e.message, "error") }));
  const remove = useMutation(trpc.eventsAdmin.deleteQuote.mutationOptions({ onSuccess: () => (toast("Draft deleted"), setOpen(false), setEditing(null), refresh()), onError: (e) => toast(e.message, "error") }));

  const load = (q: (typeof quotes)[number]) => {
    setInputs({ ...startInputs(enquiry), ...(q.inputs as QuoteInputs) });
    setProposed(q.proposedTotal);
    setNote(q.note ?? "");
    setEditing(q.status === "draft" ? q.id : null);
    setSavedKey(q.status === "draft" ? JSON.stringify([{ ...startInputs(enquiry), ...(q.inputs as QuoteInputs) }, q.proposedTotal, q.note ?? ""]) : "");
    setResult(q.result as QuoteResult);
    last.current = "";
    setOpen(true);
  };
  const startNew = () => {
    const latest = quotes[0];
    if (latest) load(latest);
    else {
      setInputs(startInputs(enquiry));
      setProposed(null);
      setNote("");
      setResult(null);
    }
    setEditing(null);
    setOpen(true);
  };

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-sans text-lg font-bold">2. Quote</h2>
          <p className="text-sm text-ink-soft">Worked out from your Pricing Rules. Anything the rules don’t cover waits for your amount; nothing is guessed.</p>
        </div>
        {!open && (
          <button type="button" onClick={startNew} className="vv-btn vv-btn-primary h-10 rounded-[var(--radius-button)] px-4 text-sm font-semibold">
            {quotes.length ? "New Version" : "Start a Quote"}
          </button>
        )}
      </div>

      {quotes.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
          {quotes.map((q) => (
            <li key={q.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm">
              <span className="font-semibold">Version {q.version}</span>
              <span className={cn("rounded-full px-2 py-0.5 text-xs font-bold", q.status === "draft" ? "bg-paper-2 text-ink-soft" : q.status === "approved" ? "bg-gold-soft text-gold-ink" : "bg-mor-soft text-mor")}>
                {q.status === "draft" ? (q.complete ? "Draft, ready" : "Draft, incomplete") : q.status === "approved" ? "Approved" : "Shared"}
              </span>
              <span className="text-ink-soft tabular-nums">
                Cost {inr(q.internalTotal)}
                {q.proposedTotal != null ? ` · proposed ${inr(q.proposedTotal)}` : ""}
                {q.finalTotal != null ? ` · final ${inr(q.finalTotal)}` : ""}
              </span>
              <span className="text-xs text-ink-mute">
                {formatDate(q.updatedAt, true)}
                {q.by ? ` · ${q.by}` : ""}
              </span>
              <span className="ml-auto flex items-center gap-3">
                <button type="button" onClick={() => load(q)} className="font-semibold text-royal hover:underline">
                  {q.status === "draft" ? "Edit" : "Copy to New Version"}
                </button>
                {q.status === "approved" && (
                  <button type="button" onClick={() => share.mutate({ enquiryId: enquiry.id, quoteId: q.id })} className="font-semibold text-royal hover:underline">
                    Mark as Sent to Customer
                  </button>
                )}
                {q.status === "draft" && (
                  <ConfirmButton onConfirm={() => remove.mutate({ enquiryId: enquiry.id, quoteId: q.id })} confirmLabel="Delete Draft" className="text-ink-mute hover:text-gulal">
                    <Trash2 className="size-4" aria-label="Delete draft" />
                  </ConfirmButton>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div className="mt-5 space-y-6">
          <Step title="Trip">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Leave on">
                <input type="date" value={inputs.departureDate} onChange={(e) => set({ departureDate: e.target.value })} className="field" />
              </Field>
              <Field label="Back on">
                <input type="date" value={inputs.returnDate} onChange={(e) => set({ returnDate: e.target.value })} className="field" />
              </Field>
              <Num label="People in the team (lead included)" value={inputs.teamSize} min={1} max={40} onChange={(v) => set({ teamSize: Math.max(1, v) })} />
              <Num label="People travelling" hint="Empty = the whole team" value={inputs.travellingMembers ?? null} min={0} max={40} onChange={(v) => set({ travellingMembers: v })} allowEmpty />
              <Num label="Days with a performance" value={inputs.performanceDays} min={0} max={60} onChange={(v) => set({ performanceDays: v })} />
              <Num label="Minutes per performance" value={inputs.performanceMinutes} min={0} max={1440} onChange={(v) => set({ performanceMinutes: v })} />
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!inputs.extraTimeApproved} onChange={(e) => set({ extraTimeApproved: e.target.checked })} className="size-4" />
              Extra performance time is agreed
            </label>
            <div className="mt-3 max-w-xs">
              <Field label="Your own base fee (optional)" hint="Needed for trips longer than your rules cover.">
                <MoneyInput value={inputs.customBaseFee ?? null} allowEmpty onChange={(v) => set({ customBaseFee: v })} />
              </Field>
            </div>
          </Step>

          <Step title="Travel and Food">
            <div className="flex gap-1" role="group" aria-label="Travel option">
              {(["A", "B"] as const).map((m) => (
                <button key={m} type="button" aria-pressed={inputs.travelMode === m} onClick={() => set({ travelMode: m })} className={cn("h-9 rounded-full px-3.5 text-sm font-semibold", inputs.travelMode === m ? "bg-ink text-white" : "border border-line text-ink-soft")}>
                  {m === "A" ? "Actual Costs + Food" : "Fixed Amount per Person"}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-ink-mute">{inputs.travelMode === "A" ? "Enter each ticket or vehicle cost; food is added per person per day from your rules." : "One fixed amount per travelling person for the whole trip, travel and food together."}</p>
            {inputs.travelMode === "A" && (
              <Rows
                rows={inputs.travelCosts ?? []}
                max={12}
                add={() => set({ travelCosts: [...(inputs.travelCosts ?? []), { kind: "rail", label: "", amount: null }] })}
                addLabel="Add a Travel Cost"
                onChange={(r) => set({ travelCosts: r })}
                render={(r, up) => (
                  <>
                    <Select value={r.kind} onChange={(v) => up({ kind: v })} options={[...TRAVEL_KINDS]} className="sm:w-40" aria-label="Kind" />
                    <input value={r.label} onChange={(e) => up({ label: e.target.value })} maxLength={80} className="field min-w-0 flex-1" placeholder="e.g. Ajmer to Jaipur, 6 seats" aria-label="What" />
                    <div className="sm:w-36">
                      <MoneyInput value={r.amount} allowEmpty onChange={(v) => up({ amount: v })} aria-label="Amount" />
                    </div>
                  </>
                )}
              />
            )}
          </Step>

          <Step title="Stay and Sound">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Stay">
                <Select
                  value={inputs.accommodation.mode}
                  onChange={(v) => set({ accommodation: { ...inputs.accommodation, mode: v } })}
                  options={[
                    { value: "client", label: "Client arranges" },
                    { value: "admin", label: "We arrange (add cost)" },
                    { value: "pending", label: "Not decided" },
                  ]}
                />
              </Field>
              {inputs.accommodation.mode === "admin" && (
                <Field label="Stay cost">
                  <MoneyInput value={inputs.accommodation.estimate ?? null} allowEmpty onChange={(v) => set({ accommodation: { ...inputs.accommodation, estimate: v } })} />
                </Field>
              )}
              <Field label="Sound system">
                <Select
                  value={inputs.sound.mode}
                  onChange={(v) => set({ sound: { ...inputs.sound, mode: v } })}
                  options={[
                    { value: "client", label: "Client provides" },
                    { value: "not_required", label: "Not needed" },
                    { value: "admin", label: "We arrange (add cost)" },
                    { value: "pending", label: "Not decided" },
                  ]}
                />
              </Field>
              {inputs.sound.mode === "admin" && (
                <Field label="Sound quote">
                  <MoneyInput value={inputs.sound.quote ?? null} allowEmpty onChange={(v) => set({ sound: { ...inputs.sound, quote: v } })} />
                </Field>
              )}
            </div>
          </Step>

          <Step title="Instruments, Musicians and Other Costs">
            <p className="text-sm font-semibold">Hired instruments (up to 5)</p>
            <Rows
              rows={inputs.instruments ?? []}
              max={5}
              add={() => set({ instruments: [...(inputs.instruments ?? []), { label: "", tier: "local", quote: null }] })}
              addLabel="Add an Instrument"
              onChange={(r) => set({ instruments: r })}
              render={(r, up) => (
                <>
                  <input value={r.label} onChange={(e) => up({ label: e.target.value })} maxLength={80} className="field min-w-0 flex-1" placeholder="e.g. Mridanga" aria-label="Instrument" />
                  <Select value={r.tier} onChange={(v) => up({ tier: v })} options={[...TIERS]} className="sm:w-36" aria-label="Where from" />
                  <div className="sm:w-32">
                    <MoneyInput value={r.quote ?? null} allowEmpty placeholder="Quote" onChange={(v) => up({ quote: v })} aria-label="Quote" />
                  </div>
                  <label className="flex items-center gap-1.5 text-sm whitespace-nowrap">
                    <input type="checkbox" checked={!!r.approved} onChange={(e) => up({ approved: e.target.checked })} className="size-4" /> Approved
                  </label>
                </>
              )}
            />
            <p className="mt-4 text-sm font-semibold">Musicians hired at the venue</p>
            <Rows
              rows={inputs.localMusicians ?? []}
              max={10}
              add={() => set({ localMusicians: [...(inputs.localMusicians ?? []), { label: "", amount: null }] })}
              addLabel="Add a Musician"
              onChange={(r) => set({ localMusicians: r })}
              render={(r, up) => (
                <>
                  <input value={r.label} onChange={(e) => up({ label: e.target.value })} maxLength={80} className="field min-w-0 flex-1" placeholder="e.g. Local tabla player" aria-label="Who" />
                  <div className="sm:w-36">
                    <MoneyInput value={r.amount} allowEmpty onChange={(v) => up({ amount: v })} aria-label="Amount" />
                  </div>
                </>
              )}
            />
            <p className="mt-4 text-sm font-semibold">Other costs</p>
            <Rows
              rows={inputs.otherCosts ?? []}
              max={10}
              add={() => set({ otherCosts: [...(inputs.otherCosts ?? []), { label: "", amount: null }] })}
              addLabel="Add a Cost"
              onChange={(r) => set({ otherCosts: r })}
              render={(r, up) => (
                <>
                  <input value={r.label} onChange={(e) => up({ label: e.target.value })} maxLength={80} className="field min-w-0 flex-1" placeholder="e.g. Parking" aria-label="What" />
                  <div className="sm:w-36">
                    <MoneyInput value={r.amount} allowEmpty onChange={(v) => up({ amount: v })} aria-label="Amount" />
                  </div>
                  <label className="flex items-center gap-1.5 text-sm whitespace-nowrap">
                    <input type="checkbox" checked={!!r.approved} onChange={(e) => up({ approved: e.target.checked })} className="size-4" /> Approved
                  </label>
                </>
              )}
            />
          </Step>

          <Step title="Result">
            {!ready ? (
              <p className="text-sm text-ink-soft">Enter the trip dates to see the quote.</p>
            ) : !result ? (
              <p className="text-sm text-ink-soft">Working it out…</p>
            ) : (
              <Result result={result} busy={preview.isPending} overrides={inputs.overrides ?? {}} onOverride={(o) => set({ overrides: o })} />
            )}
          </Step>

          <Step title="Save">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount you propose to the customer" hint="Your own number. The cost total above is what it costs you.">
                <MoneyInput value={proposed} allowEmpty onChange={setProposed} />
              </Field>
              <Field label="Note (optional)">
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className="field" />
              </Field>
            </div>
            <div className="sticky bottom-0 z-10 -mx-5 mt-4 flex flex-wrap items-center gap-2 border-t border-line bg-paper px-5 py-3">
              <button type="button" disabled={!ready || save.isPending} onClick={() => save.mutate({ enquiryId: enquiry.id, quoteId: editing ?? undefined, inputs, proposedTotal: proposed, note })} className="vv-btn vv-btn-primary h-10 rounded-[var(--radius-button)] px-4 text-sm font-semibold disabled:opacity-50">
                {save.isPending ? "Saving…" : editing ? "Save Changes" : "Save as New Version"}
              </button>
              {editing && <ApproveButton complete={!!result?.complete && savedKey === JSON.stringify([inputs, proposed, note])} proposed={proposed} busy={approve.isPending} onApprove={(finalTotal) => approve.mutate({ enquiryId: enquiry.id, quoteId: editing, finalTotal })} />}
              <button type="button" onClick={() => setOpen(false)} className="h-10 px-3 text-sm font-semibold text-ink-soft">
                Close
              </button>
              {editing && savedKey !== JSON.stringify([inputs, proposed, note]) && <span className="text-xs text-gulal">Unsaved changes: save before approving.</span>}
            </div>
          </Step>
        </div>
      )}
    </Card>
  );
}

function Step({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line pt-4">
      <h3 className="mb-3 text-base font-bold">{title}</h3>
      {children}
    </section>
  );
}

function Num({ label, hint, value, onChange, min, max, allowEmpty }: { label: string; hint?: string; value: number | null; onChange: (v: number) => void; min: number; max: number; allowEmpty?: boolean }) {
  return (
    <Field label={label} hint={hint}>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value ?? ""}
        onChange={(e) => {
          if (e.target.value === "" && allowEmpty) return onChange(undefined as unknown as number);
          const n = Math.round(Number(e.target.value));
          if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
        }}
        className="field tabular-nums"
      />
    </Field>
  );
}

function Rows<T>({ rows, max, add, addLabel, onChange, render }: { rows: T[]; max: number; add: () => void; addLabel: string; onChange: (r: T[]) => void; render: (r: T, up: (p: Partial<T>) => void) => React.ReactNode }) {
  return (
    <div className="mt-2 space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-xl border border-line p-2 sm:flex-row sm:items-center">
          {render(r, (p) => onChange(rows.map((x, j) => (j === i ? { ...x, ...p } : x))))}
          <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))} className="self-end p-2 text-ink-mute hover:text-gulal sm:self-auto" aria-label="Remove">
            <Trash2 className="size-4" aria-hidden />
          </button>
        </div>
      ))}
      {rows.length < max && (
        <button type="button" onClick={add} className="inline-flex items-center gap-1.5 text-sm font-semibold text-royal hover:underline">
          <Plus className="size-4" aria-hidden /> {addLabel}
        </button>
      )}
    </div>
  );
}

function Result({ result, busy, overrides, onOverride }: { result: QuoteResult; busy: boolean; overrides: NonNullable<QuoteInputs["overrides"]>; onOverride: (o: NonNullable<QuoteInputs["overrides"]>) => void }) {
  const [editKey, setEditKey] = useState<string | null>(null);
  return (
    <div className={cn("transition-opacity", busy && "opacity-60")}>
      <p className="mb-2 text-sm text-ink-soft">
        {result.tripDays} {result.tripDays === 1 ? "day" : "days"} away from base
      </p>
      <ul className="divide-y divide-line rounded-xl border border-line">
        {result.lines.map((l) => (
          <li key={l.key} className="px-3 py-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 font-medium">{l.label}</span>
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", STATUS[l.status][1])}>{STATUS[l.status][0]}</span>
              <span className="w-24 text-right font-semibold tabular-nums">{l.amount != null ? inr(l.amount) : "?"}</span>
              <button type="button" onClick={() => setEditKey(editKey === l.key ? null : l.key)} className="text-xs font-semibold text-royal hover:underline">
                {l.override ? "Change" : "Override"}
              </button>
            </div>
            {l.note && <p className="mt-0.5 text-xs text-ink-mute">{l.note}</p>}
            {l.override && (
              <p className="mt-0.5 text-xs text-ink-mute">
                Overridden from {l.override.from != null ? inr(l.override.from) : "no amount"}: {l.override.reason}
              </p>
            )}
            {editKey === l.key && <OverrideForm line={l} current={overrides[l.key]} onSave={(o) => (onOverride(o ? { ...overrides, [l.key]: o } : Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== l.key))), setEditKey(null))} />}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center justify-between rounded-xl bg-paper-2 px-4 py-3">
        <span className="font-semibold">Your cost (internal)</span>
        <span className="text-xl font-semibold tabular-nums">{inr(result.internalTotal)}</span>
      </div>
      <p className={cn("mt-2 text-sm font-medium", result.complete ? "text-mor" : "text-gulal")}>{result.complete ? "Every line is priced and approved. This quote can be approved." : "Some lines still need your amount, an approval or a decision."}</p>
      {result.issues.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">
          {result.issues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OverrideForm({ line, current, onSave }: { line: QuoteLine; current?: { amount: number; reason: string }; onSave: (o: { amount: number; reason: string } | null) => void }) {
  const [amount, setAmount] = useState<number | null>(current?.amount ?? line.amount);
  const [reason, setReason] = useState(current?.reason ?? "");
  const ok = amount != null && reason.trim().length >= 3;
  return (
    <div className="mt-2 grid gap-2 rounded-lg bg-paper-2 p-3 sm:grid-cols-[9rem_1fr_auto]">
      <MoneyInput value={amount} allowEmpty onChange={setAmount} aria-label="Amount" />
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} className="field" placeholder="Why (required)" aria-label="Reason" />
      <div className="flex gap-2">
        <button type="button" disabled={!ok} onClick={() => ok && onSave({ amount: amount!, reason: reason.trim() })} className="h-10 rounded-[10px] bg-ink px-3 text-sm font-semibold text-white disabled:opacity-50">
          Use
        </button>
        {current && (
          <button type="button" onClick={() => onSave(null)} className="h-10 px-2 text-sm font-semibold text-ink-soft">
            Remove
          </button>
        )}
      </div>
    </div>
  );
}

function ApproveButton({ complete, proposed, busy, onApprove }: { complete: boolean; proposed: number | null; busy: boolean; onApprove: (finalTotal: number) => void }) {
  const [armed, setArmed] = useState(false);
  const [final, setFinal] = useState<number | null>(proposed);
  const hint = useMemo(() => (complete ? "" : "Save, and finish every line first"), [complete]);
  if (!armed)
    return (
      <button type="button" disabled={!complete} title={hint} onClick={() => (setFinal(proposed), setArmed(true))} className="h-10 rounded-[var(--radius-button)] border-[1.5px] border-ink px-4 text-sm font-semibold disabled:opacity-40">
        Approve…
      </button>
    );
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="w-36">
        <MoneyInput value={final} allowEmpty onChange={setFinal} aria-label="Final approved amount" placeholder="Final amount" />
      </span>
      <button type="button" disabled={busy || !final} onClick={() => final && onApprove(final)} className="h-10 rounded-[10px] bg-mor px-3 text-sm font-semibold text-white disabled:opacity-50">
        {busy ? "Approving…" : "Approve Final Amount"}
      </button>
      <button type="button" onClick={() => setArmed(false)} className="h-10 px-2 text-sm font-semibold text-ink-soft">
        Cancel
      </button>
    </span>
  );
}
