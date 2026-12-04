"use client";
import { Clock } from "lucide-react";
import { useEffect, useState } from "react";
import { useContent } from "@/components/site/content-context";
import { fmt } from "@/content/defaults";
import { Badge } from "../ui";

/**
 * Real sale deadlines only: `at` is the end time of the live sale that sets the price (discounts.endsAt), so the
 * clock never resets and the price really goes back up when it reaches zero. Nothing shows for sales with no end.
 * Rendered after mount (time-based text would not match the server HTML).
 */
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Cards show "Ends in …" only in the last 3 days. */
const CARD_WINDOW = 3 * DAY;
/** The product page shows a ticking clock in the last 7 days, the end date before that. */
const CLOCK_WINDOW = 7 * DAY;

function useNow(everyMs: number) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/** 2d 5h · 5h 12m · 12m */
export function shortLeft(ms: number) {
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / HOUR);
  const m = Math.max(1, Math.ceil((ms % HOUR) / MIN));
  if (d > 0) return h ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return `${h}h ${Math.min(m, 59)}m`;
  return `${m}m`;
}

export function SaleEndsBadge({ at }: { at: number | null }) {
  const c = useContent().product;
  const now = useNow(MIN);
  if (!at || now == null) return null;
  const left = at - now;
  if (left <= 0 || left > CARD_WINDOW) return null;
  return (
    <Badge tone="ink">
      <Clock className="size-3.5" aria-hidden /> {fmt(c.saleEndsBadge, { time: shortLeft(left) })}
    </Badge>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

export function SaleCountdown({ at }: { at: number | null }) {
  const c = useContent().product;
  const now = useNow(1000);
  if (!at || now == null) return null;
  const left = at - now;
  if (left <= 0) return null;
  if (left > CLOCK_WINDOW) {
    const date = new Date(at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
    return (
      <p className="mt-2 flex items-center gap-1.5 text-sm font-bold text-gulal">
        <Clock className="size-4" aria-hidden /> {fmt(c.saleEndsOn, { date })}
      </p>
    );
  }
  const d = Math.floor(left / DAY);
  const units: [number, string][] = [
    ...(d > 0 ? [[d, "Days"] as [number, string]] : []),
    [Math.floor((left % DAY) / HOUR), "Hrs"],
    [Math.floor((left % HOUR) / MIN), "Min"],
    [Math.floor((left % MIN) / 1000), "Sec"],
  ];
  return (
    <div className="mt-3 flex w-fit flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--radius-card)] bg-gulal/10 px-3.5 py-2.5" data-s="product.countdown">
      <span className="flex items-center gap-1.5 text-sm font-bold text-gulal">
        <Clock className="size-4" aria-hidden /> {c.saleEndsIn}
      </span>
      <span className="flex items-center gap-1.5" role="timer" aria-label={`${c.saleEndsIn} ${shortLeft(left)}`}>
        {units.map(([n, u]) => (
          <span key={u} className="flex min-w-11 flex-col items-center rounded-lg bg-paper px-1.5 py-1 leading-none tabular-nums" aria-hidden>
            <span className="text-lg font-bold text-ink">{pad(n)}</span>
            <span className="mt-0.5 text-[0.625rem] font-bold text-ink-soft uppercase">{u}</span>
          </span>
        ))}
      </span>
    </div>
  );
}
