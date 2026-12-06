/**
 * The helper's mark. Mitra is the Rigvedic god of friendship and the morning sun, so the mark is a small sun:
 * a gold disc with eight short rays on the deep theme colour. Quiet on purpose; the rays turn slowly while it is
 * "thinking" (off for reduced motion, see assistant.css).
 */
import { cn } from "@/lib/utils";

export function HelperMark({ thinking, className }: { thinking?: boolean; className?: string }) {
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-full bg-shyam", className)} aria-hidden>
      <svg viewBox="0 0 24 24" className={cn("size-[62%]", thinking && "vv-helper-turn")}>
        <circle cx="12" cy="12" r="4.2" fill="var(--color-gold)" />
        <g stroke="var(--color-gold)" strokeWidth="1.6" strokeLinecap="round">
          {[0, 45, 90, 135, 180, 225, 270, 315].map((d) => (
            <path key={d} d="M12 2.8v2.6" transform={`rotate(${d} 12 12)`} opacity={d % 90 ? 0.6 : 1} />
          ))}
        </g>
      </svg>
    </span>
  );
}
