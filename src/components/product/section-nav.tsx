"use client";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type SectionLink = { id: string; label: string };

/**
 * Phones only: a row of jump chips (Details, What's Inside, Reviews, Story, Questions…) that sticks under the
 * header once the buy area has scrolled away, so a long product page is easy to move around in.
 * The chip of the section you are reading is filled. Sections missing from the page are left out.
 */
export function ProductSectionNav({ items, label }: { items: SectionLink[]; label: string }) {
  const [links, setLinks] = useState(items);
  const [here, setHere] = useState<string | null>(null);
  const row = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const present = items.filter((i) => document.getElementById(i.id));
    setLinks(present);
    const els = present.map((i) => document.getElementById(i.id)!);
    // The section whose top most recently passed the reading line (just under the sticky bars) is "here".
    const pick = () => {
      const line = 140;
      let cur: string | null = null;
      for (const el of els) if (el.getBoundingClientRect().top <= line) cur = el.id;
      setHere(cur);
    };
    pick();
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(pick);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [items]);

  useEffect(() => {
    // Scroll only the chip row sideways (scrollIntoView would also move the page and stop a smooth jump).
    const r = row.current;
    const chip = r?.querySelector<HTMLElement>("[aria-current=true]");
    if (r && chip) r.scrollLeft = chip.offsetLeft - (r.clientWidth - chip.offsetWidth) / 2;
  }, [here]);

  if (links.length < 2) return null;

  const go = (id: string) => (e: React.MouseEvent) => {
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    const bars = (document.querySelector(".vv-header")?.getBoundingClientRect().height ?? 76) + 60;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - bars, behavior: reduce ? "instant" : "smooth" });
    history.replaceState(null, "", `#${id}`);
  };

  return (
    <nav className="sticky top-[76px] sm:top-[92px] z-[200] mt-6 border-y border-line bg-paper/95 backdrop-blur-md lg:hidden" aria-label={label} data-s="product.sections">
      <ul ref={row} className="no-scrollbar relative flex gap-2 overflow-x-auto scroll-px-[var(--gutter)] px-[var(--gutter)] py-2">
        {links.map((l) => (
          <li key={l.id} className="shrink-0">
            <a
              href={`#${l.id}`}
              onClick={go(l.id)}
              aria-current={here === l.id ? "true" : undefined}
              className={cn(
                "inline-flex h-10 items-center rounded-full border px-4 text-sm font-bold whitespace-nowrap transition-colors",
                here === l.id ? "border-shyam bg-shyam text-white" : "border-line bg-paper-2 text-ink active:bg-sky",
              )}
            >
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
