"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Mail, Package, Phone, UserRound } from "lucide-react";
import Link from "next/link";
import { use, useState } from "react";
import { Button, PageLoader, Spinner } from "@/components/ui";
import { TICKET_BODY_MAX, TICKET_STATUS_ADMIN, TICKET_TONE, ticketNo } from "@/lib/support";
import { useTRPC } from "@/lib/trpc/client";
import { cn, customerHref, formatDate } from "@/lib/utils";
import { Card, useToast } from "../../_ui";

export default function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number(use(params).id);
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const [message, setMessage] = useState("");
  const { data: t, isLoading, error } = useQuery(trpc.supportAdmin.get.queryOptions({ id }));
  const refresh = () => qc.invalidateQueries({ queryKey: trpc.supportAdmin.pathKey() });
  const reply = useMutation(
    trpc.supportAdmin.reply.mutationOptions({
      onSuccess: (_d, v) => {
        setMessage("");
        toast(v.close ? "Reply sent and ticket closed" : "Reply sent");
        refresh();
      },
    }),
  );
  const status = useMutation(trpc.supportAdmin.setStatus.mutationOptions({ onSuccess: refresh }));

  if (error) return <p className="text-ink-soft">{error.message}</p>;
  if (isLoading || !t) return <PageLoader />;
  const busy = reply.isPending || status.isPending;
  const canSend = message.trim().length > 0 && !busy;

  return (
    <div className="max-w-5xl">
      <Link href="/admin/support" className="mb-3 inline-flex items-center gap-1 text-sm font-bold text-ink-soft hover:text-royal">
        <ArrowLeft className="size-4" /> Support
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="max-w-none text-2xl leading-tight sm:text-[1.75rem]">{t.subject}</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {ticketNo(t.id)} · opened {formatDate(t.createdAt, true)}
          </p>
        </div>
        <span className={cn("rounded-full px-2.5 py-0.5 text-sm font-bold", TICKET_TONE[t.status])}>{TICKET_STATUS_ADMIN[t.status]}</span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="order-2 lg:order-1">
          <h2 className="mb-3 font-sans text-lg font-bold">1. Conversation</h2>
          <ol className="space-y-3">
            {t.messages.map((m) => {
              const ours = m.author === "admin";
              return (
                <li key={m.id} className={cn("flex", ours ? "justify-end" : "justify-start")}>
                  <div className={cn("max-w-[90%] rounded-2xl px-4 py-3", ours ? "rounded-br-md bg-sky" : "rounded-bl-md border border-line bg-paper")}>
                    <p className="text-xs font-semibold text-ink-soft">
                      {ours ? "You (store)" : t.customerName || t.email} · <span className="font-normal">{formatDate(m.createdAt, true)}</span>
                    </p>
                    <p className="mt-1 break-words whitespace-pre-line">{m.body}</p>
                  </div>
                </li>
              );
            })}
          </ol>

          <h2 className="mt-8 mb-3 font-sans text-lg font-bold">2. Your Reply</h2>
          <Card className="space-y-3 p-4">
            <label className="block">
              <span className="sr-only">Reply</span>
              <textarea rows={5} maxLength={TICKET_BODY_MAX} className="field min-h-32 py-3" placeholder="Write your reply. The customer gets it by email." value={message} onChange={(e) => setMessage(e.target.value)} />
            </label>
            {(reply.error ?? status.error) && <p className="text-sm text-error" role="alert">{(reply.error ?? status.error)!.message}</p>}
            <div className="flex flex-wrap gap-2">
              <Button disabled={!canSend} onClick={() => reply.mutate({ id, message: message.trim(), close: false })}>
                {reply.isPending && !reply.variables?.close && <Spinner />} Send Reply
              </Button>
              <Button variant="outline" disabled={!canSend} onClick={() => reply.mutate({ id, message: message.trim(), close: true })}>
                {reply.isPending && reply.variables?.close && <Spinner />} Send and Close
              </Button>
              {t.status === "closed" ? (
                <Button variant="ghost" disabled={busy} onClick={() => status.mutate({ id, status: "open" })}>
                  Reopen
                </Button>
              ) : (
                <Button variant="ghost" disabled={busy} onClick={() => status.mutate({ id, status: "closed" })}>
                  Close Without Reply
                </Button>
              )}
            </div>
          </Card>
        </div>

        <Card className="order-1 h-fit p-5 lg:order-2">
          <h2 className="mb-3 font-sans text-lg font-bold">Customer</h2>
          <ul className="space-y-2.5 text-sm">
            <li className="flex items-center gap-2.5">
              <UserRound className="size-4 shrink-0 text-ink-mute" aria-hidden />
              <Link href={customerHref(t.email)} className="min-w-0 truncate font-semibold text-royal">
                {t.customerName || "Customer profile"}
              </Link>
            </li>
            <li className="flex items-center gap-2.5">
              <Mail className="size-4 shrink-0 text-ink-mute" aria-hidden />
              <a href={`mailto:${t.email}`} className="min-w-0 truncate text-royal">{t.email}</a>
            </li>
            {t.customerPhone && (
              <li className="flex items-center gap-2.5">
                <Phone className="size-4 shrink-0 text-ink-mute" aria-hidden />
                <a href={`tel:${t.customerPhone}`} className="flex-1 text-royal">{t.customerPhone}</a>
                <a href={`https://wa.me/91${t.customerPhone.replace(/\D/g, "").slice(-10)}`} target="_blank" rel="noreferrer" className="text-xs font-bold text-mor">WhatsApp</a>
              </li>
            )}
            {t.orderNumber && t.orderId && (
              <li className="flex items-center gap-2.5">
                <Package className="size-4 shrink-0 text-ink-mute" aria-hidden />
                <Link href={`/admin/orders/${t.orderId}`} className="font-semibold text-royal">Order {t.orderNumber}</Link>
              </li>
            )}
          </ul>
        </Card>
      </div>
    </div>
  );
}
