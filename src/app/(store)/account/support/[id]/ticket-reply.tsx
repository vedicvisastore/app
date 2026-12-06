"use client";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useContent } from "@/components/site/content-context";
import { Button, Spinner } from "@/components/ui";
import { TICKET_BODY_MAX } from "@/lib/support";
import { useTRPC } from "@/lib/trpc/client";

export function TicketReply({ id, closed }: { id: number; closed: boolean }) {
  const c = useContent().support;
  const trpc = useTRPC();
  const router = useRouter();
  const [message, setMessage] = useState("");
  const reply = useMutation(
    trpc.support.reply.mutationOptions({
      onSuccess: () => {
        setMessage("");
        router.refresh();
      },
    }),
  );
  const close = useMutation(trpc.support.close.mutationOptions({ onSuccess: () => router.refresh() }));
  const error = reply.error ?? close.error;

  return (
    <form
      className="mt-8 space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (message.trim().length >= 5) reply.mutate({ id, message: message.trim() });
      }}
    >
      <label className="block">
        <span className="label">{c.replyLabel}</span>
        <textarea required rows={4} maxLength={TICKET_BODY_MAX} className="field min-h-28 py-3" value={message} onChange={(e) => setMessage(e.target.value)} />
      </label>
      {error && <p className="text-sm text-error" role="alert">{error.message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={reply.isPending || message.trim().length < 5}>
          {reply.isPending && <Spinner />} {c.replySend}
        </Button>
        {!closed && (
          <Button type="button" variant="outline" disabled={close.isPending} onClick={() => close.mutate({ id })}>
            {close.isPending && <Spinner />} {c.markSolved}
          </Button>
        )}
      </div>
    </form>
  );
}
