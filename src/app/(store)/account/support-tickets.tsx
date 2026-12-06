"use client";
import { useMutation } from "@tanstack/react-query";
import { ChevronRight, MessageCircleQuestion } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useContent } from "@/components/site/content-context";
import { Select } from "@/components/select";
import { Button, Spinner } from "@/components/ui";
import { TICKET_TOPICS, type TicketStatus, type TicketTopic } from "@/db/schema";
import { TICKET_BODY_MAX, TICKET_STATUS_LABEL, TICKET_TONE, TICKET_TOPIC_LABEL, ticketNo } from "@/lib/support";
import { useTRPC } from "@/lib/trpc/client";
import { cn, formatDate } from "@/lib/utils";

type Ticket = { id: number; subject: string; status: TicketStatus; lastMessageAt: Date | string };

export function SupportTickets({ tickets, orders, start }: { tickets: Ticket[]; orders: { number: string; createdAt: Date | string }[]; start?: { order?: string; topic?: string } }) {
  const c = useContent().support;
  const [open, setOpen] = useState(!!start || tickets.length === 0);

  return (
    <div className="max-w-2xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-sans text-xl font-bold">{c.title}</h2>
          <p className="mt-1 text-ink-soft">{c.lede}</p>
        </div>
        {!open && (
          <Button onClick={() => setOpen(true)}>
            <MessageCircleQuestion className="size-4" /> {c.newButton}
          </Button>
        )}
      </div>

      {open && <NewTicket orders={orders} initialOrder={start?.order} initialTopic={start?.topic} onCancel={tickets.length ? () => setOpen(false) : undefined} />}

      {tickets.length > 0 ? (
        <ul className="mt-6 space-y-3">
          {tickets.map((t) => (
            <li key={t.id}>
              <Link href={`/account/support/${t.id}`} className="flex items-center gap-4 rounded-2xl border border-line p-4 transition-colors hover:border-royal/40 hover:bg-sky/40">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{t.subject}</p>
                  <p className="text-xs text-ink-mute">
                    {ticketNo(t.id)} · {formatDate(t.lastMessageAt, true)}
                  </p>
                </div>
                <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold", TICKET_TONE[t.status])}>{TICKET_STATUS_LABEL[t.status]}</span>
                <ChevronRight className="size-4 shrink-0 text-ink-mute" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        !open && <p className="mt-6 rounded-2xl bg-sky p-6 text-ink-soft">{c.empty}</p>
      )}
    </div>
  );
}

function NewTicket({ orders, initialOrder, initialTopic, onCancel }: { orders: { number: string; createdAt: Date | string }[]; initialOrder?: string; initialTopic?: string; onCancel?: () => void }) {
  const c = useContent().support;
  const trpc = useTRPC();
  const router = useRouter();
  const known = orders.some((o) => o.number === initialOrder);
  const asked = TICKET_TOPICS.find((t) => t === initialTopic);
  const [topic, setTopic] = useState<TicketTopic | "">(asked ?? (known ? "order" : ""));
  const [order, setOrder] = useState(known ? initialOrder! : "");
  const [message, setMessage] = useState("");
  const create = useMutation(trpc.support.create.mutationOptions({ onSuccess: ({ id }) => router.push(`/account/support/${id}`) }));
  const tooShort = message.trim().length < 5;

  return (
    <form
      className="mt-5 space-y-4 rounded-2xl border border-line bg-paper p-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!topic || tooShort) return;
        create.mutate({ topic, orderNumber: order || null, message: message.trim() });
      }}
    >
      <h3 className="font-sans text-lg font-bold">{c.formTitle}</h3>
      <div className="block">
        <span className="label" id="t-topic">{c.topicLabel}</span>
        <Select<TicketTopic>
          aria-labelledby="t-topic"
          required
          value={topic}
          onChange={setTopic}
          options={TICKET_TOPICS.map((t) => ({ value: t, label: TICKET_TOPIC_LABEL[t] }))}
        />
      </div>
      {orders.length > 0 && (
        <div className="block">
          <span className="label" id="t-order">{c.orderLabel}</span>
          <Select
            aria-labelledby="t-order"
            value={order}
            placeholder={c.noOrder}
            onChange={setOrder}
            options={[{ value: "", label: c.noOrder }, ...orders.map((o) => ({ value: o.number, label: `${o.number} · ${formatDate(o.createdAt)}` }))]}
          />
        </div>
      )}
      <label className="block">
        <span className="label">{c.messageLabel}</span>
        <textarea required rows={5} maxLength={TICKET_BODY_MAX} className="field min-h-32 py-3" value={message} onChange={(e) => setMessage(e.target.value)} />
        <span className="mt-1 block text-xs text-ink-mute">{c.messageHint}</span>
      </label>
      {create.error && <p className="text-sm text-error" role="alert">{create.error.message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={create.isPending || create.isSuccess || !topic || tooShort}>
          {(create.isPending || create.isSuccess) && <Spinner />} {c.send}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            {c.cancel}
          </Button>
        )}
      </div>
    </form>
  );
}
