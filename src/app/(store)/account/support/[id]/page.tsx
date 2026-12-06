import { TRPCError } from "@trpc/server";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Container } from "@/components/ui";
import { TICKET_STATUS_LABEL, TICKET_TONE, TICKET_TOPIC_LABEL, ticketNo } from "@/lib/support";
import { cn, formatDate } from "@/lib/utils";
import { api } from "@/server/caller";
import { getSite } from "@/server/site-config";
import { TicketReply } from "./ticket-reply";

export const metadata: Metadata = { title: "Your question", robots: { index: false } };

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) notFound();
  const trpc = await api();
  const me = await trpc.auth.me();
  if (!me) redirect(`/login?next=/account/support/${n}`);
  const [t, { content }] = await Promise.all([
    trpc.support.get({ id: n }).catch((e) => {
      if (e instanceof TRPCError && e.code === "NOT_FOUND") return null;
      throw e;
    }),
    getSite(),
  ]);
  if (!t) notFound();
  const c = content.support;

  return (
    <Container className="max-w-2xl pt-10">
      <Link href="/account?tab=support" className="text-sm font-bold text-ink-soft hover:text-royal">
        {c.back}
      </Link>
      <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="max-w-none font-sans text-2xl font-bold">{TICKET_TOPIC_LABEL[t.topic]}</h1>
          <p className="text-sm text-ink-soft">
            {ticketNo(t.id)} · {formatDate(t.createdAt, true)}
            {t.orderNumber && (
              <>
                {" · "}
                <Link href={`/account/orders/${t.orderNumber}`} className="font-bold text-royal hover:underline">
                  {t.orderNumber}
                </Link>
              </>
            )}
          </p>
        </div>
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", TICKET_TONE[t.status])}>{TICKET_STATUS_LABEL[t.status]}</span>
      </div>

      <ol className="mt-8 space-y-4">
        {t.messages.map((m) => {
          const mine = m.author === "customer";
          return (
            <li key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[88%] rounded-2xl px-4 py-3", mine ? "rounded-br-md bg-sky" : "rounded-bl-md border border-line bg-paper")}>
                <p className="text-xs font-bold text-ink-soft">
                  {mine ? c.you : c.us} · <span className="font-normal">{formatDate(m.createdAt, true)}</span>
                </p>
                <p className="mt-1 break-words whitespace-pre-line">{m.body}</p>
              </div>
            </li>
          );
        })}
      </ol>

      {t.status === "closed" && <p className="mt-8 rounded-2xl bg-sky p-4 text-sm text-ink-soft">{c.closedNote}</p>}
      <TicketReply id={t.id} closed={t.status === "closed"} />
    </Container>
  );
}
