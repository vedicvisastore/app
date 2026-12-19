import "server-only";
/**
 * Event quote engine: a pure function from (rules, inputs) to line items and totals. All money in paise.
 *
 * The VALUES (fees, allowances, rates) are private: they live only in the event_pricing_rules table, entered by the
 * owner. This file holds only the formula. A value that isn't set yields a "needs admin" line with no amount; the
 * engine never invents or extrapolates a number (no automatic multipliers, no margin).
 *
 * Line items, in order (project-docs/EVENT_PRICING_RULES.md):
 *   base fee (by trip days 1–4; more = custom amount or an approved extension rule) · extra team members ·
 *   extra performance time (over the standard hours, in increments, needs approval) · travel (mode A itemised, or
 *   mode B fixed travel + food per person; never both) · food (mode A only) · accommodation · local instruments ·
 *   local musicians · sound · other approved costs · tax (only when configured).
 * Totals: internal = sum of known amounts. proposed / final approved are separate figures the admin sets
 * (src/server/events/quotes.ts); they are never worked out here.
 */

export type Paise = number;

export type PricingRules = {
  /** Base professional fee for 1, 2, 3 and 4 trip days (lead artist, counted in the team size). */
  baseFee: { d1: Paise | null; d2: Paise | null; d3: Paise | null; d4: Paise | null };
  /** Approved extension: added per trip day beyond 4. null = a trip over 4 days needs a custom base fee. */
  extensionPerDay: Paise | null;
  /** Each team member beyond the lead, per trip day. */
  teamMemberPerDay: Paise | null;
  /** Performance time the standard fee covers, per performance day. */
  standardMinutes: number;
  /** Extra time is billed in blocks of this many minutes. */
  extraIncrementMinutes: number;
  /** Price of one extra-time block. No default: null = needs admin. */
  extraIncrementRate: Paise | null;
  /** Mode B: combined travel + food per travelling person. */
  modeBPerPerson: Paise | null;
  /** Whether the mode B amount is per trip or per trip day (owner to confirm; spec says per trip). */
  modeBBasis: "trip" | "day";
  /** Mode A food allowance per travelling person per trip day. */
  foodPerDay: Paise | null;
  /** Reference prices for hiring an instrument locally (shown as hints; the admin enters the actual quote). */
  instrumentReference: { local: Paise | null; nearby: Paise | null; further: Paise | null };
  /** Tax in percent (e.g. 18). null = no tax line until configured after a compliance review. */
  taxPercent: number | null;
};

/** No values at all: every amount is "needs admin". Real values come from the database. */
export const EMPTY_RULES: PricingRules = {
  baseFee: { d1: null, d2: null, d3: null, d4: null },
  extensionPerDay: null,
  teamMemberPerDay: null,
  standardMinutes: 180,
  extraIncrementMinutes: 30,
  extraIncrementRate: null,
  modeBPerPerson: null,
  modeBBasis: "trip",
  foodPerDay: null,
  instrumentReference: { local: null, nearby: null, further: null },
  taxPercent: null,
};

export type TravelKind = "road" | "rail" | "air" | "local" | "other";
export type CostRow = { label: string; amount: Paise | null };

export type QuoteInputs = {
  /** yyyy-mm-dd, inclusive. Trip days = every calendar day away from base, travel-only days included. */
  departureDate: string;
  returnDate: string;
  /** People on the team, the lead artist included (≥ 1). */
  teamSize: number;
  /** Travelling members for food / mode B. Default: the whole team. */
  travellingMembers?: number;
  /** Days with a performance (≤ trip days). */
  performanceDays: number;
  /** Performance length on each performance day. */
  performanceMinutes: number;
  /** Extra time must be approved by the admin before it counts as final. */
  extraTimeApproved?: boolean;
  /** Base fee entered by the admin (needed for trips over 4 days when there is no extension rule). */
  customBaseFee?: Paise | null;
  travelMode: "A" | "B";
  /** Mode A only: actual or quoted costs. */
  travelCosts?: (CostRow & { kind: TravelKind })[];
  accommodation: { mode: "client" | "admin" | "pending"; estimate?: Paise | null };
  sound: { mode: "client" | "not_required" | "admin" | "pending"; quote?: Paise | null };
  /** At most 5. */
  instruments?: { label: string; tier: "local" | "nearby" | "further"; quote?: Paise | null; supplier?: string; approved?: boolean }[];
  /** Musicians hired at the venue: separate from the team (not counted in team size). */
  localMusicians?: CostRow[];
  otherCosts?: (CostRow & { approved?: boolean })[];
  /** Admin overrides by line key, each with a reason. */
  overrides?: Record<string, { amount: Paise; reason: string }>;
};

export type LineStatus = "ok" | "client" | "needs_admin" | "needs_approval" | "pending";
export type QuoteLine = {
  key: string;
  label: string;
  amount: Paise | null;
  status: LineStatus;
  note?: string;
  override?: { from: Paise | null; reason: string };
};
export type QuoteResult = {
  tripDays: number;
  lines: QuoteLine[];
  /** Sum of every known amount (internal cost). */
  internalTotal: Paise;
  /** True when no line still needs an amount, an approval or a pending decision. */
  complete: boolean;
  /** Plain-language problems for the admin. */
  issues: string[];
};

export const MAX_INSTRUMENTS = 5;
const DAY = 864e5;

/** Calendar days from departure to return, both included. null if the dates are missing or reversed. */
export function tripDaysBetween(departure: string, ret: string): number | null {
  const a = Date.parse(`${departure}T00:00:00Z`);
  const b = Date.parse(`${ret}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  return Math.round((b - a) / DAY) + 1;
}

const known = (v: Paise | null | undefined): v is Paise => typeof v === "number" && Number.isFinite(v) && v >= 0;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function computeQuote(rules: PricingRules, input: QuoteInputs): QuoteResult {
  const lines: QuoteLine[] = [];
  const issues: string[] = [];
  const add = (l: QuoteLine) => lines.push(l);
  const money = (key: string, label: string, amount: Paise | null | undefined, missing: string, note?: string): QuoteLine =>
    known(amount) ? { key, label, amount, status: "ok", note } : { key, label, amount: null, status: "needs_admin", note: missing };

  const days = tripDaysBetween(input.departureDate, input.returnDate);
  if (days === null) issues.push("Enter the departure and return dates (return on or after departure).");
  const tripDays = days ?? 0;
  const team = Math.max(1, Math.floor(input.teamSize || 1));
  const travellers = Math.max(0, Math.floor(input.travellingMembers ?? team));
  const perfDays = Math.max(0, Math.floor(input.performanceDays || 0));
  if (days !== null && perfDays > tripDays) issues.push("Performance days can’t be more than the trip days.");

  // 1. Base professional fee by trip days.
  if (tripDays >= 1) {
    const label = `Base fee (${plural(tripDays, "day")})`;
    if (tripDays <= 4) {
      const v = rules.baseFee[`d${tripDays}` as keyof PricingRules["baseFee"]];
      add(known(input.customBaseFee) ? { key: "base", label, amount: input.customBaseFee, status: "ok", note: "Custom amount" } : money("base", label, v, `Set the ${tripDays}-day base fee in Pricing Rules`));
    } else if (known(input.customBaseFee)) {
      add({ key: "base", label, amount: input.customBaseFee, status: "ok", note: "Custom amount for a trip over 4 days" });
    } else if (known(rules.extensionPerDay) && known(rules.baseFee.d4)) {
      add({ key: "base", label, amount: rules.baseFee.d4 + (tripDays - 4) * rules.extensionPerDay, status: "ok", note: `4-day fee + ${plural(tripDays - 4, "day")} at the approved extension rate` });
    } else {
      add({ key: "base", label, amount: null, status: "needs_admin", note: "Over 4 days: enter a custom base fee (or set an approved extension rule)" });
      issues.push("Trips over 4 days need a custom base fee.");
    }
  }

  // 2. Additional team members (team size − 1) per trip day.
  if (team > 1 && tripDays >= 1) {
    const extra = team - 1;
    const label = `Team members (${extra} × ${plural(tripDays, "day")})`;
    add(money("team", label, known(rules.teamMemberPerDay) ? extra * rules.teamMemberPerDay * tripDays : null, "Set the per-member daily fee in Pricing Rules"));
  }

  // 3. Extra performance time beyond the standard minutes, per performance day.
  const over = Math.max(0, Math.floor(input.performanceMinutes || 0) - rules.standardMinutes);
  if (over > 0 && perfDays > 0) {
    const inc = Math.max(1, rules.extraIncrementMinutes);
    const blocks = Math.ceil(over / inc) * perfDays;
    const label = `Extra time (${blocks} × ${inc} min over ${rules.standardMinutes / 60} h)`;
    if (!known(rules.extraIncrementRate)) {
      add({ key: "extraTime", label, amount: null, status: "needs_admin", note: "No extra-time rate set: enter one in Pricing Rules or an amount here" });
    } else {
      add({ key: "extraTime", label, amount: blocks * rules.extraIncrementRate, status: input.extraTimeApproved ? "ok" : "needs_approval", note: input.extraTimeApproved ? undefined : "Approve the extra time" });
    }
  }

  // 4–5. Travel: mode A (itemised + food) or mode B (fixed per person). Never both.
  if (input.travelMode === "B") {
    if (input.travelCosts?.some((c) => c.label || known(c.amount))) issues.push("Itemised travel costs are ignored with the fixed travel + food option.");
    if (travellers > 0) {
      const perDay = rules.modeBBasis === "day";
      const units = perDay ? travellers * tripDays : travellers;
      const label = perDay ? `Travel + food, fixed (${travellers} × ${plural(tripDays, "day")})` : `Travel + food, fixed (${plural(travellers, "person", "people")})`;
      add(money("travelFixed", label, known(rules.modeBPerPerson) ? units * rules.modeBPerPerson : null, "Set the fixed travel + food amount in Pricing Rules"));
    }
  } else {
    (input.travelCosts ?? []).forEach((c, i) => {
      if (!c.label && !known(c.amount)) return;
      const label = `Travel: ${c.label || c.kind}`;
      add(money(`travel:${i}`, label, c.amount, "Enter the actual or quoted cost"));
    });
    if (travellers > 0 && tripDays >= 1) {
      const label = `Food (${travellers} × ${plural(tripDays, "day")})`;
      add(money("food", label, known(rules.foodPerDay) ? travellers * tripDays * rules.foodPerDay : null, "Set the daily food allowance in Pricing Rules"));
    }
  }

  // 6. Accommodation: never assumed free, never invented.
  if (input.accommodation.mode === "client") add({ key: "stay", label: "Accommodation", amount: 0, status: "client", note: "Arranged by the client" });
  else if (input.accommodation.mode === "admin") add(money("stay", "Accommodation (we arrange)", input.accommodation.estimate, "Enter the stay estimate"));
  else add({ key: "stay", label: "Accommodation", amount: null, status: "pending", note: "Who arranges the stay is still to be decided" });

  // 7. Local instrument hire (at most 5): the admin's latest quote; the reference price is only a hint.
  const instruments = input.instruments ?? [];
  if (instruments.length > MAX_INSTRUMENTS) issues.push(`At most ${MAX_INSTRUMENTS} hired instruments; only the first ${MAX_INSTRUMENTS} are counted.`);
  instruments.slice(0, MAX_INSTRUMENTS).forEach((it, i) => {
    const ref = rules.instrumentReference[it.tier];
    const hint = known(ref) ? `reference ₹${(ref / 100).toLocaleString("en-IN")}` : "no reference price set";
    const label = `Instrument hire: ${it.label || "instrument"}${it.supplier ? ` (${it.supplier})` : ""}`;
    if (!known(it.quote)) add({ key: `instrument:${i}`, label, amount: null, status: "needs_admin", note: `Enter the supplier’s latest quote (${hint})` });
    else add({ key: `instrument:${i}`, label, amount: it.quote, status: it.approved ? "ok" : "needs_approval", note: it.approved ? undefined : "Approve this hire" });
  });

  // Local musicians hired at the venue (separate from the team, so never charged twice).
  (input.localMusicians ?? []).forEach((m, i) => {
    if (!m.label && !known(m.amount)) return;
    add(money(`musician:${i}`, `Local musician: ${m.label || "musician"}`, m.amount, "Enter the agreed amount"));
  });

  // 8. Sound system.
  if (input.sound.mode === "client") add({ key: "sound", label: "Sound system", amount: 0, status: "client", note: "Arranged by the client" });
  else if (input.sound.mode === "admin") add(money("sound", "Sound system (we arrange)", input.sound.quote, "Enter the vendor’s quote"));
  else if (input.sound.mode === "pending") add({ key: "sound", label: "Sound system", amount: null, status: "pending", note: "Still to be decided" });

  // 9. Other approved costs.
  (input.otherCosts ?? []).forEach((c, i) => {
    if (!c.label && !known(c.amount)) return;
    const l = money(`other:${i}`, c.label || "Other cost", c.amount, "Enter the amount");
    if (l.status === "ok" && !c.approved) Object.assign(l, { status: "needs_approval", note: "Approve this cost" });
    add(l);
  });

  // Overrides (each needs a reason). Applied before tax so tax follows the final lines.
  for (const [key, o] of Object.entries(input.overrides ?? {})) {
    const l = lines.find((x) => x.key === key);
    if (!l) continue;
    if (!o.reason?.trim() || !known(o.amount)) {
      issues.push(`Override on “${l.label}” needs an amount and a reason, so it wasn’t used.`);
      continue;
    }
    l.override = { from: l.amount, reason: o.reason.trim() };
    l.amount = o.amount;
    l.status = "ok";
    l.note = undefined;
  }

  // 10. Tax: only when the owner has configured it.
  if (rules.taxPercent !== null && rules.taxPercent > 0) {
    const base = lines.reduce((s, l) => s + (l.amount ?? 0), 0);
    add({ key: "tax", label: `Tax (${rules.taxPercent}%)`, amount: Math.round((base * rules.taxPercent) / 100), status: "ok" });
  }

  // No undefined fields, so a result saved as JSON compares equal to a fresh one.
  for (const l of lines) for (const k of Object.keys(l) as (keyof QuoteLine)[]) if (l[k] === undefined) delete l[k];
  const internalTotal = lines.reduce((s, l) => s + (l.amount ?? 0), 0);
  const complete = days !== null && lines.every((l) => l.status === "ok" || l.status === "client") && !issues.some((i) => i.startsWith("Performance days"));
  return { tripDays, lines, internalTotal, complete, issues };
}

/* ───────────── Rules stored as key/value rows (event_pricing_rules) ───────────── */

/** Keys the admin edits, with how each value is shaped. Money is paise (null = not set). */
export const RULE_KEYS = [
  "baseFee",
  "extensionPerDay",
  "teamMemberPerDay",
  "standardMinutes",
  "extraIncrementMinutes",
  "extraIncrementRate",
  "modeBPerPerson",
  "modeBBasis",
  "foodPerDay",
  "instrumentReference",
  "taxPercent",
] as const;
export type RuleKey = (typeof RULE_KEYS)[number];

const paise = (v: unknown): Paise | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1e9 ? v : null);

/** Builds PricingRules from stored key → value pairs; anything missing or malformed stays at the empty default. */
export function rulesFrom(values: Partial<Record<string, unknown>>): PricingRules {
  const r: PricingRules = structuredClone(EMPTY_RULES);
  const bf = values.baseFee as Record<string, unknown> | undefined;
  if (bf && typeof bf === "object") r.baseFee = { d1: paise(bf.d1), d2: paise(bf.d2), d3: paise(bf.d3), d4: paise(bf.d4) };
  r.extensionPerDay = paise(values.extensionPerDay);
  r.teamMemberPerDay = paise(values.teamMemberPerDay);
  const mins = (v: unknown, d: number) => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 24 * 60 ? v : d);
  r.standardMinutes = mins(values.standardMinutes, EMPTY_RULES.standardMinutes);
  r.extraIncrementMinutes = mins(values.extraIncrementMinutes, EMPTY_RULES.extraIncrementMinutes);
  r.extraIncrementRate = paise(values.extraIncrementRate);
  r.modeBPerPerson = paise(values.modeBPerPerson);
  r.modeBBasis = values.modeBBasis === "day" ? "day" : "trip";
  r.foodPerDay = paise(values.foodPerDay);
  const ir = values.instrumentReference as Record<string, unknown> | undefined;
  if (ir && typeof ir === "object") r.instrumentReference = { local: paise(ir.local), nearby: paise(ir.nearby), further: paise(ir.further) };
  r.taxPercent = typeof values.taxPercent === "number" && values.taxPercent >= 0 && values.taxPercent <= 50 ? values.taxPercent : null;
  return r;
}
