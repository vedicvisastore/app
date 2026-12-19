"use client";
/**
 * Event enquiry, 7 short steps (phone first). Same rules as the server (enquiryInput in src/lib/events.ts), so a
 * step only moves on when its own answers pass. The draft is kept in sessionStorage (a reload keeps it), with one
 * idempotency key per enquiry, so a double tap or a retry after a timeout makes one enquiry.
 */
import { useMutation } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Select } from "@/components/select";
import { useContent } from "@/components/site/content-context";
import { Button } from "@/components/ui";
import { fmt } from "@/content/defaults";
import { AUDIENCE, enquiryInput, FIELD_STEP, SETTINGS, VENUE_TYPES, YES_NO, type EnquiryInput } from "@/lib/events";
import { useTRPC } from "@/lib/trpc/client";
import { cn, INDIAN_STATES } from "@/lib/utils";

type Type = { id: number; name: string; description: string };
type Form = {
  name: string;
  phone: string;
  sameWhatsapp: boolean;
  whatsapp: string;
  email: string;
  eventTypeIds: number[];
  dateMode: "fixed" | "range" | "undecided" | "";
  eventDate: string;
  startTime: string;
  durationMinutes: string;
  dateFrom: string;
  dateTo: string;
  venueName: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  audience: string;
  venueType: string;
  setting: string;
  days: string;
  soundAvailable: string;
  accommodationByClient: string;
  message: string;
  consent: boolean;
  adult: boolean;
  website: string;
};
const EMPTY: Form = {
  name: "", phone: "", sameWhatsapp: true, whatsapp: "", email: "", eventTypeIds: [], dateMode: "", eventDate: "", startTime: "", durationMinutes: "",
  dateFrom: "", dateTo: "", venueName: "", address: "", city: "", state: "", pincode: "", audience: "", venueType: "", setting: "", days: "",
  soundAvailable: "", accommodationByClient: "", message: "", consent: false, adult: false, website: "",
};
const TOTAL = 7;
const DRAFT = "vv-event-enquiry";
const DURATIONS = [60, 90, 120, 150, 180, 240, 300, 360];
const ALL_NIGHT = 480;

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`);
/** 2027-03-14 → "Sun, 14 Mar 2027" (no time-zone shift: the date is read as written). */
const niceDay = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : d);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

function payload(f: Form, key: string): EnquiryInput {
  const opt = (v: string) => v.trim() || undefined;
  return {
    idempotencyKey: key,
    website: f.website || undefined,
    name: f.name,
    phone: f.phone,
    whatsapp: f.sameWhatsapp ? undefined : opt(f.whatsapp),
    email: opt(f.email),
    eventTypeIds: f.eventTypeIds,
    dateMode: (f.dateMode || "undecided") as "fixed",
    eventDate: f.dateMode === "fixed" ? opt(f.eventDate) : undefined,
    startTime: f.dateMode === "fixed" ? opt(f.startTime) : undefined,
    durationMinutes: f.dateMode === "fixed" && f.durationMinutes ? Number(f.durationMinutes) : undefined,
    dateFrom: f.dateMode === "range" ? opt(f.dateFrom) : undefined,
    dateTo: f.dateMode === "range" ? opt(f.dateTo) : undefined,
    venueName: opt(f.venueName),
    address: opt(f.address),
    city: f.city,
    state: f.state,
    pincode: opt(f.pincode),
    audience: (opt(f.audience) as EnquiryInput["audience"]) ?? undefined,
    venueType: (opt(f.venueType) as EnquiryInput["venueType"]) ?? undefined,
    setting: (opt(f.setting) as EnquiryInput["setting"]) ?? undefined,
    days: f.days ? Number(f.days) : undefined,
    soundAvailable: (opt(f.soundAvailable) as EnquiryInput["soundAvailable"]) ?? undefined,
    accommodationByClient: (opt(f.accommodationByClient) as EnquiryInput["accommodationByClient"]) ?? undefined,
    message: opt(f.message),
    consent: f.consent as true,
    adult: f.adult as true,
  };
}

/** Problems for one step (or every step), keyed by field. */
function problems(f: Form, key: string, step?: number) {
  const out: Record<string, string> = {};
  if (step === 3 && !f.dateMode) out.dateMode = "Choose one";
  const r = enquiryInput.safeParse(payload(f, key));
  if (!r.success)
    for (const i of r.error.issues) {
      const field = String(i.path[0] ?? "");
      if ((step === undefined || FIELD_STEP[field] === step) && !out[field]) out[field] = i.message;
    }
  return out;
}

export function EnquiryForm({ types, contactEmail }: { types: Type[]; contactEmail: string }) {
  const c = useContent().events;
  const trpc = useTRPC();
  const router = useRouter();
  const [f, setF] = useState<Form>(EMPTY);
  const [key, setKey] = useState("");
  const [step, setStep] = useState(1);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // Restore the draft (same tab only); otherwise start a new key.
  useEffect(() => {
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT) ?? "null") as { f: Form; key: string; step: number } | null;
      if (d?.key) {
        setF({ ...EMPTY, ...d.f, consent: false, adult: false, website: "" });
        setKey(d.key);
        setStep(Math.min(Math.max(1, d.step || 1), TOTAL));
        return;
      }
    } catch {}
    setKey(newKey());
  }, []);
  useEffect(() => {
    if (!key) return;
    try {
      sessionStorage.setItem(DRAFT, JSON.stringify({ f: { ...f, website: "" }, key, step }));
    } catch {}
  }, [f, key, step]);
  useEffect(() => {
    if (!moved.current) return;
    heading.current?.focus();
    heading.current?.scrollIntoView({ block: "start", behavior: "instant" as ScrollBehavior });
  }, [step]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    if (errors[k as string]) setErrors(({ [k as string]: _, ...rest }) => rest);
  };
  const go = (n: number) => {
    moved.current = true;
    setErrors({});
    setStep(n);
  };
  const next = () => {
    const p = problems(f, key, step);
    setErrors(p);
    if (Object.keys(p).length) {
      document.getElementById(`f-${Object.keys(p)[0]}`)?.focus();
      return;
    }
    go(step + 1);
  };

  const submit = useMutation(
    trpc.events.submit.mutationOptions({
      onSuccess: (r) => {
        try {
          sessionStorage.removeItem(DRAFT);
        } catch {}
        router.push(`/events/enquire/received?ref=${encodeURIComponent(r.ref)}`);
      },
    }),
  );
  const send = () => {
    const all = problems(f, key);
    setErrors(all);
    const first = Object.keys(all)[0];
    if (first) {
      const s = FIELD_STEP[first] ?? TOTAL;
      if (s !== TOTAL) go(s);
      setTimeout(() => setErrors(all), 0);
      return;
    }
    submit.mutate(payload(f, key));
  };

  const yesNo = useMemo(() => YES_NO.map((v) => ({ value: v, label: v === "yes" ? c.yes : v === "no" ? c.no : c.unsure })), [c]);
  const titles = [c.step1, c.step2, c.step3, c.step4, c.step5, c.step6, c.step7];
  const err = (k: string) => errors[k];
  const typeNames = f.eventTypeIds.map((id) => types.find((t) => t.id === id)?.name).filter(Boolean).join(", ");

  return (
    <div className="mt-6 pb-16">
      {/* Progress */}
      <div className="flex items-center justify-between text-sm text-ink-soft">
        <span>{fmt(c.stepOf, { n: step, total: TOTAL })}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper-2" aria-hidden>
        <div className="h-full rounded-full bg-royal transition-[width] duration-300" style={{ width: `${(step / TOTAL) * 100}%` }} />
      </div>

      <form
        noValidate
        className="mt-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (step < TOTAL) next();
          else send();
        }}
      >
        <h2 ref={heading} tabIndex={-1} className="scroll-mt-40 font-sans text-2xl font-bold outline-none">
          {titles[step - 1]}
        </h2>

        {/* Honeypot: hidden from people and screen readers; bots fill it in. */}
        <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>
            Website
            <input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => set("website", e.target.value)} />
          </label>
        </div>

        <div className="mt-5 space-y-5">
          {step === 1 && (
            <>
              <Text id="name" label={c.name} required value={f.name} onChange={(v) => set("name", v)} error={err("name")} autoComplete="name" />
              <Text id="phone" label={c.phone} required value={f.phone} onChange={(v) => set("phone", v)} error={err("phone")} hint={c.phoneHint} type="tel" inputMode="tel" autoComplete="tel-national" prefix="+91" />
              <Check2 id="sameWhatsapp" checked={f.sameWhatsapp} onChange={(v) => set("sameWhatsapp", v)} label={c.whatsappSame} />
              {!f.sameWhatsapp && <Text id="whatsapp" label={c.whatsapp} value={f.whatsapp} onChange={(v) => set("whatsapp", v)} error={err("whatsapp")} type="tel" inputMode="tel" prefix="+91" optional={c.optional} />}
              <Text id="email" label={c.email} value={f.email} onChange={(v) => set("email", v)} error={err("email")} type="email" inputMode="email" autoComplete="email" optional={c.optional} />
            </>
          )}

          {step === 2 && (
            <fieldset id="f-eventTypeIds" tabIndex={-1} aria-describedby={err("eventTypeIds") ? "e-eventTypeIds" : undefined} className="outline-none">
              <legend className="text-ink-soft">{c.typesHint}</legend>
              <div className="mt-3 grid gap-3">
                {types.map((t) => {
                  const on = f.eventTypeIds.includes(t.id);
                  return (
                    <label key={t.id} className={cn("flex cursor-pointer gap-3 rounded-[var(--radius-card)] border-[1.5px] p-4 transition-colors", on ? "border-royal bg-sky/60" : "border-line hover:border-line-strong")}>
                      <input
                        type="checkbox"
                        className="mt-1 size-5 shrink-0 accent-[var(--color-royal)]"
                        checked={on}
                        onChange={() => set("eventTypeIds", on ? f.eventTypeIds.filter((x) => x !== t.id) : [...f.eventTypeIds, t.id].slice(0, 6))}
                      />
                      <span>
                        <span className="block font-bold">{t.name}</span>
                        {t.description && <span className="mt-0.5 block text-sm text-ink-soft">{t.description}</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
              <Err id="eventTypeIds" msg={err("eventTypeIds")} />
            </fieldset>
          )}

          {step === 3 && (
            <>
              <Choice
                id="dateMode"
                value={f.dateMode}
                onChange={(v) => set("dateMode", v as Form["dateMode"])}
                options={[
                  { value: "fixed", label: c.dateFixed },
                  { value: "range", label: c.dateRange },
                  { value: "undecided", label: c.dateUndecided },
                ]}
                error={err("dateMode")}
                stack
              />
              {f.dateMode === "fixed" && (
                <div className="grid gap-5 sm:grid-cols-2">
                  <Text id="eventDate" label={c.date} required type="date" min={today()} value={f.eventDate} onChange={(v) => set("eventDate", v)} error={err("eventDate")} className="sm:col-span-2" />
                  <Text id="startTime" label={c.startTime} required type="time" value={f.startTime} onChange={(v) => set("startTime", v)} error={err("startTime")} />
                  <div>
                    <label className="label" htmlFor="f-durationMinutes">
                      {c.duration} <span className="text-gulal">*</span>
                    </label>
                    <Select
                      id="f-durationMinutes"
                      value={f.durationMinutes}
                      onChange={(v) => set("durationMinutes", v)}
                      options={[...DURATIONS.map((m) => ({ value: String(m), label: fmt(c.durationHours, { h: m / 60 }) })), { value: String(ALL_NIGHT), label: c.durationAllNight }]}
                      aria-label={c.duration}
                    />
                    <Err id="durationMinutes" msg={err("durationMinutes")} />
                  </div>
                </div>
              )}
              {f.dateMode === "range" && (
                <div className="grid gap-5 sm:grid-cols-2">
                  <Text id="dateFrom" label={c.dateFrom} required type="date" min={today()} value={f.dateFrom} onChange={(v) => set("dateFrom", v)} error={err("dateFrom")} />
                  <Text id="dateTo" label={c.dateTo} required type="date" min={f.dateFrom || today()} value={f.dateTo} onChange={(v) => set("dateTo", v)} error={err("dateTo")} />
                </div>
              )}
            </>
          )}

          {step === 4 && (
            <>
              <Text id="venueName" label={c.venueName} value={f.venueName} onChange={(v) => set("venueName", v)} optional={c.optional} />
              <Area id="address" label={c.address} value={f.address} onChange={(v) => set("address", v)} rows={2} optional={c.optional} max={300} />
              <Text id="city" label={c.city} required value={f.city} onChange={(v) => set("city", v)} error={err("city")} autoComplete="address-level2" />
              <div>
                <label className="label" htmlFor="f-state">
                  {c.state} <span className="text-gulal">*</span>
                </label>
                <Select id="f-state" value={f.state} onChange={(v) => set("state", v)} options={INDIAN_STATES.map((s) => ({ value: s, label: s }))} autoComplete="address-level1" aria-label={c.state} />
                <Err id="state" msg={err("state")} />
              </div>
              <Text id="pincode" label={c.pincode} value={f.pincode} onChange={(v) => set("pincode", v.replace(/\D/g, "").slice(0, 6))} error={err("pincode")} hint={c.pincodeHint} inputMode="numeric" autoComplete="postal-code" optional={c.optional} />
            </>
          )}

          {step === 5 && (
            <>
              <Choice id="audience" label={c.audience} value={f.audience} onChange={(v) => set("audience", v)} options={AUDIENCE.map((v) => ({ value: v, label: { under50: c.audUnder50, to200: c.audTo200, to500: c.audTo500, to2000: c.audTo2000, over2000: c.audOver2000, unsure: c.unsure }[v] }))} />
              <Choice id="venueType" label={c.venueType} value={f.venueType} onChange={(v) => set("venueType", v)} options={VENUE_TYPES.map((v) => ({ value: v, label: { home: c.vHome, temple: c.vTemple, hall: c.vHall, hotel: c.vHotel, ground: c.vGround, college: c.vCollege, office: c.vOffice, other: c.vOther }[v] }))} />
              <Choice id="setting" label={c.setting} value={f.setting} onChange={(v) => set("setting", v)} options={SETTINGS.map((v) => ({ value: v, label: { indoor: c.sIndoor, outdoor: c.sOutdoor, both: c.sBoth, unsure: c.unsure }[v] }))} />
              <Text id="days" label={c.days} value={f.days} onChange={(v) => set("days", v.replace(/\D/g, "").slice(0, 2))} error={err("days")} inputMode="numeric" optional={c.optional} className="max-w-40" />
              <Choice id="soundAvailable" label={c.sound} value={f.soundAvailable} onChange={(v) => set("soundAvailable", v)} options={yesNo} />
              <Choice id="accommodationByClient" label={c.stay} value={f.accommodationByClient} onChange={(v) => set("accommodationByClient", v)} options={yesNo} />
            </>
          )}

          {step === 6 && <Area id="message" label={c.message} hint={c.messageHint} value={f.message} onChange={(v) => set("message", v)} rows={7} optional={c.optional} max={2000} />}

          {step === 7 && (
            <>
              <dl className="divide-y divide-line rounded-[var(--radius-card)] border border-line">
                {[
                  [1, c.step1, [f.name, f.phone && `+91 ${f.phone}`, !f.sameWhatsapp && f.whatsapp && `WhatsApp +91 ${f.whatsapp}`, f.email].filter(Boolean).join(" · ")],
                  [2, c.step2, typeNames],
                  [3, c.step3, f.dateMode === "fixed" ? `${niceDay(f.eventDate)}, ${f.startTime}` : f.dateMode === "range" ? `${niceDay(f.dateFrom)} to ${niceDay(f.dateTo)}` : c.dateUndecided],
                  [4, c.step4, [f.venueName, f.city, f.state, f.pincode].filter(Boolean).join(", ")],
                  [6, c.step6, f.message ? `${f.message.slice(0, 120)}${f.message.length > 120 ? "…" : ""}` : ""],
                ].map(([n, t, v]) => (
                  <div key={n as number} className="flex items-start justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <dt className="text-sm text-ink-soft">{t}</dt>
                      <dd className="mt-0.5 break-words">{v || "–"}</dd>
                    </div>
                    <button type="button" onClick={() => go(n as number)} className="min-h-11 shrink-0 px-2 font-semibold text-royal underline-offset-4 hover:underline">
                      {c.edit}
                    </button>
                  </div>
                ))}
              </dl>
              <p className="rounded-xl bg-gold-soft px-4 py-3 font-semibold text-gold-ink">{c.notBooked}</p>
              <Check2 id="consent" checked={f.consent} onChange={(v) => set("consent", v)} label={c.consent} error={err("consent")} />
              <Check2 id="adult" checked={f.adult} onChange={(v) => set("adult", v)} label={c.adult} error={err("adult")} />
              <p className="text-sm text-ink-soft">
                {c.privacy}{" "}
                {contactEmail && (
                  <a href={`mailto:${contactEmail}`} className="text-royal underline underline-offset-2">
                    {contactEmail}
                  </a>
                )}
              </p>
              {submit.error && (
                <p role="alert" className="rounded-xl bg-gulal-soft px-4 py-3 text-gulal">
                  {submit.error.message.replace(/^[a-zA-Z.]+: /, "")}
                </p>
              )}
            </>
          )}
        </div>

        {Object.keys(errors).length > 0 && step !== TOTAL && (
          <p role="alert" className="mt-5 text-sm text-gulal">
            {c.errorFix}
          </p>
        )}

        <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          {step > 1 ? (
            <Button type="button" variant="outline" onClick={() => go(step - 1)} className="w-full sm:w-auto">
              <ArrowLeft className="size-4" aria-hidden /> {c.back}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" disabled={!key || submit.isPending} className="w-full sm:w-auto">
            {step < TOTAL ? (
              <>
                {c.next} <ArrowRight className="size-4" aria-hidden />
              </>
            ) : submit.isPending ? (
              c.sending
            ) : (
              <>
                <Check className="size-4" aria-hidden /> {c.submit}
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

/* ───────────── Small field helpers ───────────── */

function Err({ id, msg }: { id: string; msg?: string }) {
  return msg ? (
    <p id={`e-${id}`} className="mt-1.5 text-sm text-gulal">
      {msg}
    </p>
  ) : null;
}

function Label({ id, label, required, optional }: { id: string; label: string; required?: boolean; optional?: string }) {
  return (
    <label className="label" htmlFor={`f-${id}`}>
      {label} {required && <span className="text-gulal">*</span>}
      {optional && <span className="font-normal text-ink-mute">({optional})</span>}
    </label>
  );
}

function Text({
  id, label, value, onChange, error, hint, required, optional, prefix, className, ...rest
}: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string; hint?: string; required?: boolean; optional?: string; prefix?: string; className?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "id" | "prefix">) {
  const describedBy = [error && `e-${id}`, hint && `h-${id}`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={className}>
      <Label id={id} label={label} required={required} optional={optional} />
      <div className={cn(prefix && "flex items-stretch")}>
        {prefix && <span className="grid place-items-center rounded-l-[var(--radius-button,12px)] border border-r-0 border-line-strong bg-paper-2 px-3 text-ink-soft">{prefix}</span>}
        <input id={`f-${id}`} className={cn("field text-base", prefix && "rounded-l-none", error && "border-gulal")} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} aria-describedby={describedBy} aria-required={required} {...rest} />
      </div>
      {hint && (
        <p id={`h-${id}`} className="mt-1.5 text-sm text-ink-mute">
          {hint}
        </p>
      )}
      <Err id={id} msg={error} />
    </div>
  );
}

function Area({ id, label, value, onChange, hint, rows, optional, max }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string; rows: number; optional?: string; max: number }) {
  return (
    <div>
      <Label id={id} label={label} optional={optional} />
      {hint && (
        <p id={`h-${id}`} className="-mt-0.5 mb-1.5 text-sm text-ink-mute">
          {hint}
        </p>
      )}
      <textarea id={`f-${id}`} rows={rows} maxLength={max} className="field text-base" value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `h-${id}` : undefined} />
      <p className="mt-1 text-right text-xs text-ink-mute">
        {value.length}/{max}
      </p>
    </div>
  );
}

function Check2({ id, checked, onChange, label, error }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string; error?: string }) {
  return (
    <div>
      <label className="flex min-h-11 cursor-pointer items-start gap-3">
        <input id={`f-${id}`} type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--color-royal)]" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-invalid={!!error} aria-describedby={error ? `e-${id}` : undefined} />
        <span>{label}</span>
      </label>
      <Err id={id} msg={error} />
    </div>
  );
}

/** One choice from a few, as tappable pills (native radios, so keyboards and screen readers work as usual). */
function Choice({ id, label, value, onChange, options, error, stack }: { id: string; label?: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; error?: string; stack?: boolean }) {
  return (
    <fieldset id={`f-${id}`} tabIndex={-1} className="outline-none" aria-describedby={error ? `e-${id}` : undefined}>
      {label && <legend className="label">{label}</legend>}
      <div className={cn("flex gap-2", stack ? "flex-col" : "flex-wrap")}>
        {options.map((o) => (
          <label key={o.value} className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-[1.5px] px-4 py-2 transition-colors", stack && "rounded-[var(--radius-card)] py-3", value === o.value ? "border-royal bg-sky/60 font-semibold text-royal" : "border-line hover:border-line-strong")}>
            <input type="radio" name={id} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="size-4 accent-[var(--color-royal)]" />
            {o.label}
          </label>
        ))}
      </div>
      <Err id={id} msg={error} />
    </fieldset>
  );
}
