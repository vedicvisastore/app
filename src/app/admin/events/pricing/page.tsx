"use client";
/**
 * Pricing Rules: the private values the quote engine uses. They live only in the database (the code repo is public),
 * so this page is the one place to enter them. Every save needs a reason and is kept in the change history.
 * Empty = not set: the engine then asks for an amount on each quote instead of guessing.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { PageLoader } from "@/components/ui";
import { useTRPC } from "@/lib/trpc/client";
import { formatDate, inr } from "@/lib/utils";
import { Card, Field, MoneyInput, PageHeader, useToast } from "../../_ui";
import { EventsNav } from "../_shared";

type Money = number | null;
type Form = {
  baseFee: { d1: Money; d2: Money; d3: Money; d4: Money };
  extensionPerDay: Money;
  teamMemberPerDay: Money;
  standardMinutes: number;
  extraIncrementMinutes: number;
  extraIncrementRate: Money;
  modeBPerPerson: Money;
  foodPerDay: Money;
  instrumentReference: { local: Money; nearby: Money; further: Money };
  taxPercent: number | null;
  roadFactor: number;
};

const KEY_LABEL: Record<string, string> = {
  baseFee: "Base fee",
  extensionPerDay: "Each day after 4",
  teamMemberPerDay: "Extra team member per day",
  standardMinutes: "Standard performance time",
  extraIncrementMinutes: "Extra time block",
  extraIncrementRate: "Price per extra time block",
  modeBPerPerson: "Fixed travel + food per person",
  modeBBasis: "Fixed amount basis",
  foodPerDay: "Food per person per day",
  instrumentReference: "Instrument reference prices",
  taxPercent: "Tax",
  travelOrigin: "Travel starts from",
  roadFactor: "Road distance factor",
};

const PLAIN = new Set(["standardMinutes", "extraIncrementMinutes", "taxPercent", "roadFactor", "modeBBasis", "travelOrigin"]);
function show(key: string, v: unknown): string {
  if (v == null) return "not set";
  if (typeof v === "number") return PLAIN.has(key) ? String(v) : inr(v);
  if (typeof v === "object") return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${typeof x === "number" ? inr(x) : x == null ? "not set" : String(x)}`).join(", ");
  return String(v);
}

export default function PricingRulesPage() {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const { data, error } = useQuery(trpc.eventsAdmin.rules.queryOptions());
  const [form, setForm] = useState<Form | null>(null);
  const [initial, setInitial] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (!data) return;
    const r = data.rules;
    const f: Form = {
      baseFee: r.baseFee,
      extensionPerDay: r.extensionPerDay,
      teamMemberPerDay: r.teamMemberPerDay,
      standardMinutes: r.standardMinutes,
      extraIncrementMinutes: r.extraIncrementMinutes,
      extraIncrementRate: r.extraIncrementRate,
      modeBPerPerson: r.modeBPerPerson,
      foodPerDay: r.foodPerDay,
      instrumentReference: r.instrumentReference,
      taxPercent: r.taxPercent,
      roadFactor: data.roadFactor,
    };
    setForm(f);
    setInitial(JSON.stringify(f));
  }, [data]);
  const save = useMutation(
    trpc.eventsAdmin.saveRules.mutationOptions({
      onSuccess: (r) => {
        toast(r.changed.length ? `Saved (${r.changed.length} ${r.changed.length === 1 ? "change" : "changes"})` : "Nothing changed");
        setReason("");
        qc.invalidateQueries({ queryKey: trpc.eventsAdmin.rules.queryKey() });
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );
  const dirty = !!form && JSON.stringify(form) !== initial;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (error) return <p className="text-ink-soft">{error.message}</p>;
  if (!data || !form) return <PageLoader />;
  const set = (p: Partial<Form>) => setForm({ ...form, ...p });

  return (
    <>
      <PageHeader title="Pricing Rules" description="The amounts quotes are worked out from. Private: they are stored only here, never in the website code. Leave a box empty when you haven’t decided: quotes will then ask you for that amount." />
      <EventsNav />
      <div className="max-w-3xl space-y-5 pb-28">
        <Card className="space-y-4 p-5">
          <h2 className="font-sans text-lg font-bold">1. Base Fee by Trip Length</h2>
          <p className="text-sm text-ink-soft">For the whole team’s performance. A trip day is every day away from base, travel days included.</p>
          <div className="grid gap-3 sm:grid-cols-4">
            {(["d1", "d2", "d3", "d4"] as const).map((k, i) => (
              <Field key={k} label={`${i + 1} ${i ? "days" : "day"}`}>
                <MoneyInput value={form.baseFee[k]} allowEmpty placeholder="Not set" onChange={(v) => set({ baseFee: { ...form.baseFee, [k]: v } })} />
              </Field>
            ))}
          </div>
          <div className="max-w-xs">
            <Field label="Each day after 4" hint="Empty = longer trips need your own base fee on the quote.">
              <MoneyInput value={form.extensionPerDay} allowEmpty placeholder="Not set" onChange={(v) => set({ extensionPerDay: v })} />
            </Field>
          </div>
        </Card>

        <Card className="space-y-4 p-5">
          <h2 className="font-sans text-lg font-bold">2. Team and Performance Time</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Each extra team member, per trip day" hint="The lead artist is included in the base fee.">
              <MoneyInput value={form.teamMemberPerDay} allowEmpty placeholder="Not set" onChange={(v) => set({ teamMemberPerDay: v })} />
            </Field>
            <Field label="Standard performance time (minutes)" hint="Longer than this counts as extra time.">
              <input type="number" min={30} max={1440} value={form.standardMinutes} onChange={(e) => set({ standardMinutes: Math.max(30, Math.round(Number(e.target.value) || 0)) })} className="field tabular-nums" />
            </Field>
            <Field label="Extra time is counted in blocks of (minutes)">
              <input type="number" min={5} max={240} value={form.extraIncrementMinutes} onChange={(e) => set({ extraIncrementMinutes: Math.max(5, Math.round(Number(e.target.value) || 0)) })} className="field tabular-nums" />
            </Field>
            <Field label="Price per extra time block" hint="Not set yet: every quote over the standard time asks you to price it by hand.">
              <MoneyInput value={form.extraIncrementRate} allowEmpty placeholder="Not set" onChange={(v) => set({ extraIncrementRate: v })} />
            </Field>
          </div>
        </Card>

        <Card className="space-y-4 p-5">
          <h2 className="font-sans text-lg font-bold">3. Travel and Food</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Food per travelling person, per trip day" hint="Used with actual travel costs.">
              <MoneyInput value={form.foodPerDay} allowEmpty placeholder="Not set" onChange={(v) => set({ foodPerDay: v })} />
            </Field>
            <Field label="Fixed travel + food per person, for the whole trip" hint="The other option: one amount per travelling person, however many days.">
              <MoneyInput value={form.modeBPerPerson} allowEmpty placeholder="Not set" onChange={(v) => set({ modeBPerPerson: v })} />
            </Field>
            <Field label="Road distance factor" hint={`Straight-line distance × this = road estimate. Starts from ${data.origin.label}.`}>
              <input type="number" step="0.05" min={1} max={3} value={form.roadFactor} onChange={(e) => set({ roadFactor: Math.min(3, Math.max(1, Number(e.target.value) || 1)) })} className="field tabular-nums" />
            </Field>
          </div>
        </Card>

        <Card className="space-y-4 p-5">
          <h2 className="font-sans text-lg font-bold">4. Instruments and Tax</h2>
          <p className="text-sm text-ink-soft">Reference prices for a hired instrument, used when a quote has no supplier quote yet.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {(
              [
                ["local", "Local"],
                ["nearby", "Nearby"],
                ["further", "Further away"],
              ] as const
            ).map(([k, l]) => (
              <Field key={k} label={l}>
                <MoneyInput value={form.instrumentReference[k]} allowEmpty placeholder="Not set" onChange={(v) => set({ instrumentReference: { ...form.instrumentReference, [k]: v } })} />
              </Field>
            ))}
          </div>
          <div className="max-w-xs">
            <Field label="Tax (%)" hint="Empty = no tax line on quotes.">
              <input type="number" min={0} max={50} step="0.5" value={form.taxPercent ?? ""} onChange={(e) => set({ taxPercent: e.target.value === "" ? null : Math.min(50, Math.max(0, Number(e.target.value))) })} className="field tabular-nums" placeholder="Not set" />
            </Field>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="font-sans text-lg font-bold">Change History</h2>
          {data.upcoming.length > 0 && (
            <p className="mt-2 text-sm text-ink-soft">
              Scheduled: {data.upcoming.map((u) => `${KEY_LABEL[u.key] ?? u.key} from ${formatDate(u.effectiveFrom, true)}`).join("; ")}
            </p>
          )}
          {data.audit.length === 0 ? (
            <p className="mt-2 text-sm text-ink-soft">No changes yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line text-sm">
              {data.audit.map((a) => (
                <li key={a.id} className="py-2.5">
                  <p>
                    <span className="font-semibold">{KEY_LABEL[a.key] ?? a.key}</span>: {show(a.key, a.oldValue)} → {show(a.key, a.newValue)}
                  </p>
                  <p className="text-xs text-ink-mute">
                    {formatDate(a.at, true)}
                    {a.by || a.byEmail ? ` · ${a.by || a.byEmail}` : ""} · {a.reason}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {dirty && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur lg:left-[248px]">
          <div className="mx-auto flex max-w-3xl flex-wrap items-end gap-3 px-4 py-3">
            <Field label="Why are you changing this? (kept in the history)" className="min-w-0 flex-1">
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className="field" placeholder="e.g. New rates for 2027" />
            </Field>
            <button type="button" onClick={() => setForm(JSON.parse(initial))} className="h-10 px-3 text-sm font-semibold text-ink-soft">
              Discard
            </button>
            <button
              type="button"
              disabled={reason.trim().length < 3 || save.isPending}
              onClick={() => {
                const { roadFactor, ...rest } = form;
                save.mutate({ changes: { ...rest, roadFactor }, reason: reason.trim() });
              }}
              className="vv-btn vv-btn-primary h-10 rounded-[var(--radius-button)] px-5 text-sm font-semibold disabled:opacity-50"
            >
              {save.isPending ? "Saving…" : "Save Rules"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
