"use client";
import { Star } from "lucide-react";
import { fmt } from "@/content/defaults";
import { ratingText } from "@/lib/reviews";
import { cn } from "@/lib/utils";
import { useContent } from "../site/content-context";

/** Five stars filled to `value` (0–5, partial stars allowed). Decorative: pair it with text or an aria-label. */
export function Stars({ value, className, size = "size-4" }: { value: number; className?: string; size?: string }) {
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  const row = (cls: string) => (
    <span className="flex gap-0.5">
      {[0, 1, 2, 3, 4].map((i) => (
        <Star key={i} className={cn(size, "shrink-0", cls)} strokeWidth={1.6} />
      ))}
    </span>
  );
  return (
    <span className={cn("relative inline-flex", className)} aria-hidden>
      {row("fill-transparent text-gold/45")}
      <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${pct}%` }}>
        {row("fill-gold text-gold")}
      </span>
    </span>
  );
}

/** "★★★★☆ 4.3 (12)": the small line on cards and next to the product name. */
export function RatingLine({ average, count, className, label }: { average: number; count: number; className?: string; label?: string }) {
  const copy = useContent().reviews;
  const rating = ratingText(average);
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm text-ink-soft", className)}>
      <Stars value={average} size="size-3.5" />
      <span className="font-bold text-ink" aria-hidden>
        {rating}
      </span>
      <span aria-hidden>({label ?? count})</span>
      <span className="sr-only">{count === 1 ? fmt(copy.ratedSrOne, { rating }) : fmt(copy.ratedSr, { rating, count })}</span>
    </span>
  );
}
