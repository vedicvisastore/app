"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BellOff, ChevronRight, Download, PhoneCall } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageLoader } from "@/components/ui";
import type { EnquiryStatus } from "@/db/schema";
import { ENQUIRY_STATUS_LABEL, ENQUIRY_STATUSES } from "@/lib/events";
import { useTRPC } from "@/lib/trpc/client";
import { cn, formatDate, INDIAN_STATES } from "@/lib/utils";
import { anyOf, FilterBar, useUrlSearch, useUrlState, type FilterDef } from "../_filters";
import { Card, PageHeader, Pagination, Tabs, useToast } from "../_ui";
import { EventsNav, indiaDay, StatusPill, whenLabel } from "./_shared";

type View = "waiting" | "open" | "closed" | "all";
const VIEWS: View[] = ["waiting", "open", "closed", "all"];

const WHEN = [
  { value: "next30", label: "In the next 30 days" },
  { value: "next90", label: "In the next 90 days" },
  { value: "future", label: "Any future date" },
  { value: "past", label: "Already past" },
];
function whenRange(v: string): { from?: string; to?: string } {
  if (v === "next30") return { from: indiaDay(), to: indiaDay(30) };
  if (v === "next90") return { from: indiaDay(), to: indiaDay(90) };
  if (v === "future") return { from: indiaDay() };
  if (v === "past") return { to: indiaDay(-1) };
  return {};
}

export default function EventsPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Enquiries />
    </Suspense>
  );
}

function Enquiries() {
  const trpc = useTRPC();
  const toast = useToast();
  const url = useUrlState();
  const [q, setQ] = useUrlSearch(url);
  const view = (VIEWS.find((v) => v === url.get("view")) ?? "waiting") as View;
  const page = Math.max(1, Number(url.get("page")) || 1);
  const pageSize = [25, 50, 100].includes(Number(url.get("size"))) ? Number(url.get("size")) : 50;
  const types = useQuery(trpc.eventsAdmin.types.queryOptions()).data ?? [];
  const counts = useQuery({ ...trpc.eventsAdmin.counts.queryOptions(), refetchInterval: 60_000 }).data;

  const status = ENQUIRY_STATUSES.find((s) => s === url.get("status"));
  const filter = {
    view: status ? undefined : view,
    status,
    typeId: Number(url.get("type")) || undefined,
    ...whenRange(url.get("when")),
    state: url.get("state") || undefined,
    q: url.get("q") || undefined,
    followUp: url.get("follow") === "due" ? ("due" as const) : undefined,
  };
  const { data, isLoading, isFetching, error } = useQuery({ ...trpc.eventsAdmin.list.queryOptions({ ...filter, page, pageSize }), placeholderData: (p) => p, refetchInterval: 60_000 });
  const csv = useMutation(
    trpc.eventsAdmin.csv.mutationOptions({
      onSuccess: (text) => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" }));
        a.download = `event-enquiries-${indiaDay()}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );

  const defs: FilterDef[] = [
    { key: "status", label: "Status", kind: "select", options: anyOf("Any status", ENQUIRY_STATUSES.map((s) => ({ value: s, label: ENQUIRY_STATUS_LABEL[s] }))) },
    { key: "type", label: "Event type", kind: "select", options: anyOf("Any type", types.map((t) => ({ value: String(t.id), label: t.name }))) },
    { key: "when", label: "Event date", kind: "select", options: anyOf("Any date", WHEN) },
    { key: "state", label: "State", kind: "select", searchable: true, options: anyOf("Any state", INDIAN_STATES.map((s) => ({ value: s, label: s }))) },
    { key: "follow", label: "Follow-up", kind: "select", options: anyOf("Any", [{ value: "due", label: "Follow-up due" }]) },
  ];
  const c = data?.counts ?? {};
  const sum = (list: EnquiryStatus[]) => list.reduce((n, s) => n + (c[s] ?? 0), 0);
  const closed: EnquiryStatus[] = ["completed", "cancelled", "not_proceeding"];

  return (
    <>
      <PageHeader
        title="Event Enquiries"
        description="Requests to invite the team for a kirtan or bhajan event. Nothing is booked until you confirm it with the customer."
        actions={
          <button type="button" onClick={() => csv.mutate(filter)} disabled={csv.isPending} className="vv-btn vv-btn-outline inline-flex h-10 items-center gap-2 rounded-[var(--radius-button)] px-4 text-sm font-semibold">
            <Download className="size-4" aria-hidden /> {csv.isPending ? "Preparing…" : "Download CSV"}
          </button>
        }
      />
      <EventsNav />
      {(counts?.failedAlerts ?? 0) > 0 && (
        <p className="mb-4 flex items-center gap-2 rounded-xl border border-gulal/30 bg-gulal-soft px-4 py-3 text-sm text-ink">
          <BellOff className="size-4 shrink-0 text-gulal" aria-hidden />
          {counts!.failedAlerts === 1 ? "1 alert email" : `${counts!.failedAlerts} alert emails`} couldn’t be sent. The enquiries are saved; open one to resend.
        </p>
      )}
      <Tabs<View>
        value={status ? ("all" as View) : view}
        onChange={(v) => url.set({ view: v === "waiting" ? null : v, status: null, page: null })}
        items={[
          { value: "waiting", label: "To Contact", count: sum(["new", "contact_pending"]) },
          { value: "open", label: "Open", count: ENQUIRY_STATUSES.filter((s) => !closed.includes(s)).reduce((n, s) => n + (c[s] ?? 0), 0) },
          { value: "closed", label: "Closed", count: sum(closed) },
          { value: "all", label: "All", count: sum(ENQUIRY_STATUSES) },
        ]}
      />
      <Card className="mt-4 overflow-hidden">
        <FilterBar
          url={{ ...url, set: (p) => url.set({ ...p, page: null }) }}
          q={q}
          onQ={setQ}
          placeholder="Search reference, name, phone, email or city"
          defs={defs}
          sorts={[{ value: "new", label: "Newest first" }]}
          summary={data ? `${data.count} ${data.count === 1 ? "enquiry" : "enquiries"}` : ""}
          busy={isFetching}
        />
        {error ? (
          <p className="border-t border-line p-6 text-ink-soft">{error.message}</p>
        ) : isLoading || !data ? (
          <div className="border-t border-line">
            <PageLoader />
          </div>
        ) : data.rows.length === 0 ? (
          <p className="border-t border-line p-8 text-center text-ink-soft">{view === "waiting" && !status ? "Nobody is waiting for a call." : "No enquiries match."}</p>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {data.rows.map((e) => (
              <li key={e.id}>
                <Link href={`/admin/events/${e.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-sky/40 sm:px-5">
                  {!e.seenAt && <span role="img" className="size-2 shrink-0 rounded-full bg-gulal" aria-label="Not opened yet" />}
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={cn("truncate", e.seenAt ? "font-semibold" : "font-bold")}>{e.name}</span>
                      <span className="text-sm text-ink-mute">{e.ref}</span>
                    </p>
                    <p className="truncate text-sm text-ink-soft">
                      {(e.eventTypeNames ?? []).join(", ")} · {whenLabel(e)}
                    </p>
                    <p className="text-xs text-ink-mute">
                      {e.city}, {e.state}
                      {e.roadKm != null ? ` · about ${e.roadKm} km by road` : ""} · received {formatDate(e.createdAt, true)}
                    </p>
                  </div>
                  {e.followUpAt && new Date(e.followUpAt) <= new Date() && (
                    <span className="hidden items-center gap-1 text-xs font-semibold text-gulal sm:inline-flex">
                      <PhoneCall className="size-3.5" aria-hidden /> Follow up
                    </span>
                  )}
                  {e.notificationStatus === "failed" && <BellOff className="size-4 shrink-0 text-gulal" aria-label="Alert email not sent" />}
                  <StatusPill status={e.status} />
                  <ChevronRight className="size-4 shrink-0 text-ink-mute" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {data && (
          <div className="border-t border-line px-4 py-3">
            <Pagination page={page} pageSize={pageSize} total={data.count} onPage={(p) => url.set({ page: p > 1 ? String(p) : null })} onPageSize={(n) => url.set({ size: n === 50 ? null : String(n), page: null })} noun="enquiries" />
          </div>
        )}
      </Card>
    </>
  );
}
