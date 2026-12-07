"use client";
/**
 * Long product text folds to a short preview with a fade and a Read More button. The full text is always in the page
 * (search engines and screen readers get all of it); short text is shown as it is, with no button.
 */
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

const FOLD_PX = 240;

export function ReadMore({ children, more, less }: { children: React.ReactNode; more: string; less: string }) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const [long, setLong] = useState(true);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const check = () => setLong(el.scrollHeight > FOLD_PX + 80);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const folded = long && !open;
  return (
    <div>
      <div
        ref={box}
        id={id}
        className="vv-readmore overflow-hidden"
        style={folded ? { maxHeight: FOLD_PX, maskImage: "linear-gradient(to bottom, #000 55%, transparent)", WebkitMaskImage: "linear-gradient(to bottom, #000 55%, transparent)" } : undefined}
      >
        {children}
      </div>
      {long && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            if (open) box.current?.scrollIntoView({ block: "nearest" });
            setOpen((o) => !o);
          }}
          className="mt-3 inline-flex min-h-11 items-center gap-1.5 font-bold text-royal hover:underline"
        >
          {open ? less : more}
          <ChevronDown aria-hidden className={`size-4 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
        </button>
      )}
    </div>
  );
}
