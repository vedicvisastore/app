"use client";
import { useMutation } from "@tanstack/react-query";
import { Button, Spinner } from "@/components/ui";
import { useContent } from "@/components/site/content-context";
import { fmt } from "@/content/defaults";
import { useTRPC } from "@/lib/trpc/client";

export function UnsubscribeButton({ token }: { token: string }) {
  const c = useContent().product;
  const trpc = useTRPC();
  const unsub = useMutation(trpc.alerts.unsubscribe.mutationOptions());
  if (unsub.isSuccess || unsub.isError || token.length < 10)
    return <p className="mt-6 font-bold text-mor" aria-live="polite">{unsub.data ? fmt(c.unsubDone, { name: unsub.data.name }) : c.unsubBad}</p>;
  return (
    <Button size="lg" className="mt-6" disabled={unsub.isPending} onClick={() => unsub.mutate({ token })}>
      {unsub.isPending && <Spinner />} {c.unsubButton}
    </Button>
  );
}
