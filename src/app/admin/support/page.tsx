"use client";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { PageLoader } from "@/components/ui";
import type { TicketStatus } from "@/db/schema";
import { TICKET_STATUS_ADMIN, TICKET_TONE, ticketNo } from "@/lib/support";
import { useTRPC } from "@/lib/trpc/client";
import { cn, formatDate } from "@/lib/utils";
import { useUrlState } from "../_filters";
import { Card, PageHeader, Tabs } from "../_ui";

type View = TicketStatus | "all";
const VIEWS: View[] = ["open", "answered", "closed", "all"];

export default function SupportPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Support />
    </Suspense>
  );
}

function Support() {
  const trpc = useTRPC();
  const url = useUrlState();
  const view = (VIEWS.find((v) => v === url.get("view")) ?? "open") as View;
  const { data, isLoading, error } = useQuery({ ...trpc.supportAdmin.list.queryOptions({ status: view }), refetchInterval: 60_000 });
  const counts = data?.counts ?? {};
  const all = (counts.open ?? 0) + (counts.answered ?? 0) + (counts.closed ?? 0);

  return (
    <>
      <PageHeader title="Support" description="Questions from logged-in shoppers. Your reply is emailed to them and shows on their account." />
      <Tabs<View>
        value={view}
        onChange={(v) => url.set({ view: v === "open" ? "" : v })}
        items={[
          { value: "open", label: TICKET_STATUS_ADMIN.open, count: counts.open ?? 0 },
          { value: "answered", label: TICKET_STATUS_ADMIN.answered, count: counts.answered ?? 0 },
          { value: "closed", label: TICKET_STATUS_ADMIN.closed, count: counts.closed ?? 0 },
          { value: "all", label: "All", count: all },
        ]}
      />
      <div className="mt-4">
        {error ? (
          <p className="text-ink-soft">{error.message}</p>
        ) : isLoading || !data ? (
          <PageLoader />
        ) : data.tickets.length === 0 ? (
          <Card className="p-8 text-center text-ink-soft">{view === "open" ? "Nothing waiting for a reply." : "No tickets here."}</Card>
        ) : (
          <Card className="divide-y divide-line overflow-hidden">
            {data.tickets.map((t) => (
              <Link key={t.id} href={`/admin/support/${t.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-sky/40 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    <span className="text-ink-mute">{ticketNo(t.id)}</span> {t.subject}
                  </p>
                  <p className="truncate text-sm text-ink-soft">
                    {t.customerName ? `${t.customerName} · ` : ""}
                    {t.email}
                  </p>
                  <p className="text-xs text-ink-mute">
                    {formatDate(t.lastMessageAt, true)} · {t.messages} {t.messages === 1 ? "message" : "messages"}
                  </p>
                </div>
                {view === "all" && <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold", TICKET_TONE[t.status])}>{TICKET_STATUS_ADMIN[t.status]}</span>}
                <ChevronRight className="size-4 shrink-0 text-ink-mute" aria-hidden />
              </Link>
            ))}
          </Card>
        )}
      </div>
    </>
  );
}
