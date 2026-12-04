"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing, Check } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Spinner } from "@/components/ui";
import { useContent } from "@/components/site/content-context";
import { fmt } from "@/content/defaults";
import { useTRPC } from "@/lib/trpc/client";

/** Sold-out products: "Notify Me" (account email, or a typed email for guests), then optional device notifications. */
export function NotifyMe({ productId }: { productId: number }) {
  const c = useContent().product;
  const trpc = useTRPC();
  const qc = useQueryClient();
  const status = useQuery(trpc.alerts.status.queryOptions({ productId }));
  const [email, setEmail] = useState("");
  const [doneEmail, setDoneEmail] = useState<string | null>(null);
  const sub = useMutation(
    trpc.alerts.subscribe.mutationOptions({
      onSuccess: (r) => {
        setDoneEmail(r.email);
        qc.invalidateQueries({ queryKey: trpc.alerts.status.queryKey({ productId }) });
      },
    }),
  );
  const account = status.data?.email ?? null;
  const done = doneEmail ?? (status.data?.waiting ? account : null);

  return (
    <div className="mt-7 rounded-[var(--radius-card)] bg-sky p-5">
      <p className="font-bold">{c.soldOutTitle}</p>
      <p className="mt-1 text-sm text-ink-soft">{c.soldOutBody}</p>
      {done ? (
        <>
          <p className="mt-4 flex items-start gap-2 font-bold text-mor" aria-live="polite">
            <Check className="mt-0.5 size-5 shrink-0" aria-hidden />
            {fmt(c.notifyDone, { email: done })}
          </p>
          {account && <DevicePush />}
        </>
      ) : status.isPending ? (
        <div className="mt-4 h-12" />
      ) : (
        <form
          className="mt-4 flex flex-col gap-2.5 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            sub.mutate({ productId, email: account ? undefined : email.trim() });
          }}
        >
          {!account && (
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={c.notifyEmail}
              aria-label={c.notifyEmail}
              className="field h-12 min-w-0 flex-1 bg-paper text-base"
            />
          )}
          <Button size="lg" disabled={sub.isPending} className={account ? "w-full sm:w-auto" : ""}>
            {sub.isPending ? <Spinner /> : <Bell className="size-5" aria-hidden />} {c.notifyMe}
          </Button>
        </form>
      )}
      {sub.error && <p className="mt-2 text-sm font-bold text-gulal">{sub.error.message}</p>}
    </div>
  );
}

const b64ToBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (ch) => ch.charCodeAt(0));

/** Offers browser notifications for logged-in shoppers (only where the browser supports Web Push). */
function DevicePush() {
  const c = useContent().product;
  const trpc = useTRPC();
  const key = useQuery(trpc.alerts.pushKey.queryOptions());
  const save = useMutation(trpc.alerts.savePush.mutationOptions());
  const [state, setState] = useState<"unsupported" | "ask" | "busy" | "on" | "blocked">("unsupported");

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
    if (Notification.permission === "denied") return setState("blocked");
    navigator.serviceWorker
      .getRegistration("/sw.js")
      .then((reg) => reg?.pushManager.getSubscription())
      .then((s) => setState(s && Notification.permission === "granted" ? "on" : "ask"))
      .catch(() => setState("ask"));
  }, []);

  if (!key.data?.key || state === "unsupported") return null;
  if (state === "on") return <p className="mt-2 flex items-center gap-2 text-sm text-ink-soft"><BellRing className="size-4" aria-hidden /> {c.notifyPushDone}</p>;
  if (state === "blocked") return <p className="mt-2 text-sm text-ink-soft">{c.notifyPushBlocked}</p>;

  const turnOn = async () => {
    setState("busy");
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      if ((await Notification.requestPermission()) !== "granted") return setState(Notification.permission === "denied" ? "blocked" : "ask");
      const s = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key.data!.key!) }));
      await save.mutateAsync({ endpoint: s.endpoint });
      setState("on");
    } catch {
      setState("ask");
    }
  };
  return (
    <Button size="md" variant="outline" className="mt-3" onClick={turnOn} disabled={state === "busy"}>
      {state === "busy" ? <Spinner /> : <BellRing className="size-4" aria-hidden />} {c.notifyPush}
    </Button>
  );
}
