"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Mail, MapPin, MessageCircle, Phone, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Select } from "@/components/select";
import { PageLoader } from "@/components/ui";
import type { EnquiryStatus } from "@/db/schema";
import { AUDIENCE_ADMIN, ENQUIRY_STATUS_LABEL, enquiryNext, SETTING_ADMIN, VENUE_ADMIN, waLink, YES_NO_ADMIN } from "@/lib/events";
import { useTRPC } from "@/lib/trpc/client";
import { cn, formatDate } from "@/lib/utils";
import { Card, Field, useToast } from "../../_ui";
import { EventsNav, minutesLabel, StatusPill, whenLabel } from "../_shared";
import { QuoteSection } from "./_quote";

const label = <T extends string>(map: Record<T, string>, v: string | null | undefined) => (v ? (map[v as T] ?? v) : "");
const ALERT_STATUS: Record<string, string> = { pending: "Waiting to send", sent: "Sent", delivered: "Delivered", failed: "Failed", retry_scheduled: "Will retry" };

export default function EnquiryPage() {
  const id = Number(useParams<{ id: string }>().id);
  const trpc = useTRPC();
  const { data, isLoading, error } = useQuery({ ...trpc.eventsAdmin.get.queryOptions({ id }), enabled: Number.isInteger(id) });
  if (error) return <p className="text-ink-soft">{error.message}</p>;
  if (isLoading || !data) return <PageLoader />;
  const e = data.enquiry;
  return (
    <>
      <Link href="/admin/events" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> All Enquiries
      </Link>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-[28px] leading-tight font-semibold">{e.name}</h1>
        <StatusPill status={e.status} />
        <span className="text-sm text-ink-mute">
          {e.ref} · received {formatDate(e.createdAt, true)}
        </span>
      </div>
      <EventsNav />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          <Details e={e} />
          <QuoteSection enquiry={e} />
        </div>
        <div className="space-y-5">
          <StatusCard id={e.id} status={e.status} history={data.history} />
          <NotesCard id={e.id} notes={data.notes} followUpAt={e.followUpAt} />
          <DistanceCard id={e.id} distance={e.distance} />
          <AlertsCard id={e.id} jobs={data.jobs} />
        </div>
      </div>
    </>
  );
}

type Detail = NonNullable<ReturnType<typeof useDetail>>["enquiry"];
function useDetail(id: number) {
  const trpc = useTRPC();
  return useQuery(trpc.eventsAdmin.get.queryOptions({ id })).data;
}
function useRefresh(id: number) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: trpc.eventsAdmin.get.queryKey({ id }) });
    qc.invalidateQueries({ queryKey: trpc.eventsAdmin.counts.queryKey() });
    qc.invalidateQueries({ queryKey: trpc.eventsAdmin.list.queryKey() });
  };
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  if (v === "" || v == null) return null;
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-3 py-2 text-sm">
      <dt className="text-ink-soft">{k}</dt>
      <dd className="min-w-0 break-words">{v}</dd>
    </div>
  );
}

function Details({ e }: { e: Detail }) {
  const wa = e.whatsapp || e.phone;
  return (
    <Card className="p-5">
      <h2 className="font-sans text-lg font-bold">1. Who and What</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={`tel:+91${e.phone}`} className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-ink px-4 text-sm font-semibold text-white">
          <Phone className="size-4" aria-hidden /> Call {e.phone}
        </a>
        <a href={waLink(wa)} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-[10px] border-[1.5px] border-line px-4 text-sm font-semibold">
          <MessageCircle className="size-4" aria-hidden /> WhatsApp{e.whatsapp ? ` ${e.whatsapp}` : ""}
        </a>
        {e.email && (
          <a href={`mailto:${e.email}?subject=${encodeURIComponent(`Your event enquiry ${e.ref}`)}`} className="inline-flex h-10 items-center gap-2 rounded-[10px] border-[1.5px] border-line px-4 text-sm font-semibold">
            <Mail className="size-4" aria-hidden /> {e.email}
          </a>
        )}
      </div>
      <dl className="mt-4 divide-y divide-line">
        <Row k="Event" v={(e.eventTypeNames ?? []).join(", ")} />
        <Row k="When" v={whenLabel(e)} />
        <Row k="Length" v={minutesLabel(e.durationMinutes)} />
        <Row k="Days" v={e.days ?? ""} />
        <Row k="Venue" v={[e.venueName, label(VENUE_ADMIN, e.venueType)].filter(Boolean).join(" · ")} />
        <Row k="Address" v={[e.address, `${e.city}, ${e.state}`, e.pincode].filter(Boolean).join(", ")} />
        <Row k="Audience" v={label(AUDIENCE_ADMIN, e.audience)} />
        <Row k="Indoor or outdoor" v={label(SETTING_ADMIN, e.setting)} />
        <Row k="Sound at venue" v={label(YES_NO_ADMIN, e.soundAvailable)} />
        <Row k="Stay by client" v={label(YES_NO_ADMIN, e.accommodationByClient)} />
        <Row k="About the event" v={e.message ? <span className="whitespace-pre-line">{e.message}</span> : ""} />
        <Row k="Consent" v={e.consentAt ? `Given ${formatDate(e.consentAt, true)} (and confirmed 15 or older)` : ""} />
      </dl>
    </Card>
  );
}

function StatusCard({ id, status, history }: { id: number; status: EnquiryStatus; history: { id: number; from: EnquiryStatus | null; to: EnquiryStatus; note: string | null; at: Date; name: string | null; email: string | null }[] }) {
  const trpc = useTRPC();
  const toast = useToast();
  const refresh = useRefresh(id);
  const options = enquiryNext(status).filter((s) => s !== "quote_approved" && s !== "quote_shared");
  const [to, setTo] = useState<EnquiryStatus | "">("");
  const [note, setNote] = useState("");
  const quotes = useQuery(trpc.eventsAdmin.quotes.queryOptions({ enquiryId: id })).data ?? [];
  // Confirming without an approved quote is fine (price agreed on the phone), but then a note is required.
  const needsNote = to === "confirmed" && !quotes.some((q) => q.status === "approved" || q.status === "shared");
  const move = useMutation(
    trpc.eventsAdmin.setStatus.mutationOptions({
      onSuccess: () => {
        toast("Status changed");
        setTo("");
        setNote("");
        refresh();
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );
  return (
    <Card className="p-5">
      <h2 className="font-sans text-lg font-bold">Status</h2>
      {options.length > 0 ? (
        <div className="mt-3 space-y-3">
          <Field label="Move to">
            <Select<EnquiryStatus | ""> value={to} onChange={setTo} placeholder="Choose the next step" options={options.map((s) => ({ value: s, label: ENQUIRY_STATUS_LABEL[s] }))} />
          </Field>
          {to && (
            <>
              <Field label={needsNote ? "What was agreed (needed)" : "Note (optional)"}>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={500}
                  required={needsNote}
                  className="field"
                  placeholder={needsNote ? "e.g. Agreed ₹ amount on the phone, date 12 March" : "e.g. Called, they will confirm the date"}
                />
              </Field>
              {needsNote && <p className="text-xs text-ink-soft">There&rsquo;s no approved quote yet. Write down the price and date you agreed so the booking has a record.</p>}
              <button type="button" disabled={move.isPending || (needsNote && !note.trim())} onClick={() => to && move.mutate({ id, from: status, to, note: note.trim() || undefined })} className="vv-btn vv-btn-primary h-10 w-full rounded-[var(--radius-button)] text-sm font-semibold">
                {move.isPending ? "Saving…" : `Move to ${ENQUIRY_STATUS_LABEL[to]}`}
              </button>
            </>
          )}
          <p className="text-xs text-ink-mute">Quote Approved and Quote Shared are set from the quote below.</p>
        </div>
      ) : (
        <p className="mt-2 text-sm text-ink-soft">This enquiry is finished.</p>
      )}
      {history.length > 0 && (
        <ol className="mt-4 space-y-2 border-t border-line pt-3 text-sm">
          {history.map((h) => (
            <li key={h.id}>
              <span className="font-medium">{ENQUIRY_STATUS_LABEL[h.to]}</span>
              <span className="text-ink-mute">
                {" "}
                · {formatDate(h.at, true)}
                {h.name || h.email ? ` · ${h.name || h.email}` : ""}
              </span>
              {h.note && <p className="text-ink-soft">{h.note}</p>}
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

/** datetime-local value (India time) → Date. */
const fromLocalInput = (v: string) => (v ? new Date(`${v}:00+05:30`) : null);

function NotesCard({ id, notes, followUpAt }: { id: number; notes: { id: number; kind: "note" | "call"; body: string; followUpAt: Date | null; at: Date; name: string | null; email: string | null }[]; followUpAt: Date | null }) {
  const trpc = useTRPC();
  const toast = useToast();
  const refresh = useRefresh(id);
  const [kind, setKind] = useState<"note" | "call">("call");
  const [body, setBody] = useState("");
  const [follow, setFollow] = useState("");
  const add = useMutation(
    trpc.eventsAdmin.addNote.mutationOptions({
      onSuccess: () => {
        toast("Saved");
        setBody("");
        setFollow("");
        refresh();
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );
  const clear = useMutation(trpc.eventsAdmin.setFollowUp.mutationOptions({ onSuccess: refresh, onError: (e) => toast(e.message, "error") }));
  const due = followUpAt && new Date(followUpAt) <= new Date();
  return (
    <Card className="p-5">
      <h2 className="font-sans text-lg font-bold">Notes and Follow-up</h2>
      {followUpAt && (
        <p className={cn("mt-2 flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm", due ? "bg-gulal-soft text-ink" : "bg-paper-2")}>
          <span>
            {due ? "Follow-up due since" : "Follow up on"} {formatDate(followUpAt, true)}
          </span>
          <button type="button" onClick={() => clear.mutate({ id, at: null })} className="text-xs font-semibold text-royal hover:underline">
            Done
          </button>
        </p>
      )}
      <div className="mt-3 space-y-3">
        <div className="flex gap-1" role="group" aria-label="Kind of note">
          {(["call", "note"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={cn("h-9 rounded-full px-3.5 text-sm font-semibold", kind === k ? "bg-ink text-white" : "border border-line text-ink-soft")}>
              {k === "call" ? "Call Log" : "Note"}
            </button>
          ))}
        </div>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={2000} className="field" placeholder={kind === "call" ? "What did you talk about?" : "Anything to remember"} aria-label="Note" />
        <Field label="Follow up on (optional)">
          <input type="datetime-local" value={follow} onChange={(e) => setFollow(e.target.value)} className="field" />
        </Field>
        <button type="button" disabled={!body.trim() || add.isPending} onClick={() => add.mutate({ id, kind, body: body.trim(), followUpAt: fromLocalInput(follow) })} className="vv-btn vv-btn-primary h-10 w-full rounded-[var(--radius-button)] text-sm font-semibold disabled:opacity-50">
          {add.isPending ? "Saving…" : "Save"}
        </button>
      </div>
      {notes.length > 0 && (
        <ul className="mt-4 space-y-3 border-t border-line pt-3 text-sm">
          {notes.map((n) => (
            <li key={n.id}>
              <p className="text-xs text-ink-mute">
                {n.kind === "call" ? "Call" : "Note"} · {formatDate(n.at, true)}
                {n.name || n.email ? ` · ${n.name || n.email}` : ""}
                {n.followUpAt ? ` · follow up ${formatDate(n.followUpAt, true)}` : ""}
              </p>
              <p className="whitespace-pre-line">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DistanceCard({ id, distance }: { id: number; distance: Detail["distance"] }) {
  const trpc = useTRPC();
  const toast = useToast();
  const refresh = useRefresh(id);
  const again = useMutation(trpc.eventsAdmin.refreshDistance.mutationOptions({ onSuccess: () => (toast("Distance worked out again"), refresh()), onError: (e) => toast(e.message, "error") }));
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-sans text-lg font-bold">Distance</h2>
        <button type="button" onClick={() => again.mutate({ id })} disabled={again.isPending} className="inline-flex items-center gap-1 text-sm font-semibold text-royal hover:underline">
          <RefreshCw className={cn("size-3.5", again.isPending && "animate-spin")} aria-hidden /> Work Out Again
        </button>
      </div>
      {distance ? (
        <div className="mt-2 text-sm">
          <p className="flex items-center gap-2 text-2xl font-semibold tabular-nums">
            <MapPin className="size-5 text-ink-mute" aria-hidden />
            about {distance.roadKm} km
          </p>
          <p className="mt-1 text-ink-soft">
            By road from {distance.from}, roughly {Math.round((distance.roadKm / 60) * 2) / 2} to {Math.round((distance.roadKm / 40) * 2) / 2} hours of driving.
          </p>
          <p className="mt-2 text-xs text-ink-mute">
            Estimate only: {distance.straightKm} km in a straight line × {distance.factor} for roads, from the {distance.source === "pincode" ? "venue pincode" : "city"}. Check the real route before quoting travel.
          </p>
        </div>
      ) : (
        <p className="mt-2 text-sm text-ink-soft">Couldn’t place this venue (no known pincode or city). Check the address with the customer.</p>
      )}
    </Card>
  );
}

function AlertsCard({ id, jobs }: { id: number; jobs: { id: number; channel: string; status: string; attempts: number; lastError: string | null; sentAt: Date | null; nextAt: Date }[] }) {
  const trpc = useTRPC();
  const toast = useToast();
  const refresh = useRefresh(id);
  const resend = useMutation(trpc.eventsAdmin.resendAlert.mutationOptions({ onSuccess: (r) => (toast(r.message, r.ok ? "ok" : "error"), refresh()), onError: (e) => toast(e.message, "error") }));
  const email = jobs.find((j) => j.channel === "email");
  return (
    <Card className="p-5">
      <h2 className="font-sans text-lg font-bold">Alert Email</h2>
      {email ? (
        <p className="mt-2 text-sm">
          <span className={cn("font-semibold", email.status === "failed" && "text-gulal")}>{ALERT_STATUS[email.status] ?? email.status}</span>
          <span className="text-ink-mute">
            {email.sentAt ? ` · ${formatDate(email.sentAt, true)}` : ""}
            {email.attempts ? ` · ${email.attempts} ${email.attempts === 1 ? "try" : "tries"}` : ""}
            {email.status === "retry_scheduled" ? ` · next try ${formatDate(email.nextAt, true)}` : ""}
          </span>
          {email.lastError && email.status !== "sent" && <span className="block text-xs text-ink-mute">Last problem: {email.lastError}</span>}
        </p>
      ) : (
        <p className="mt-2 text-sm text-ink-soft">No alert email was queued (email sending isn’t set up on this server).</p>
      )}
      <button type="button" onClick={() => resend.mutate({ id, channel: "email" })} disabled={resend.isPending} className="mt-3 h-9 rounded-[10px] border-[1.5px] border-line px-3.5 text-sm font-semibold">
        {resend.isPending ? "Sending…" : "Resend Alert Email"}
      </button>
    </Card>
  );
}
