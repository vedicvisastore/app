"use client";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * A footer link group. Laptops: title + list, always open. Phones: a tappable row that folds the list,
 * so the footer stays short. The links are always in the HTML (search engines and no-JS still see them).
 */
export function FooterGroup({ title, children, className, listClassName }: { title: string; children: React.ReactNode; className?: string; listClassName?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={cn("border-b border-shyam-3 lg:border-b-0", className)}>
      <p className="hidden text-sm leading-6 text-on-shyam-2 lg:block">{title}</p>
      <button type="button" className="flex min-h-14 w-full items-center justify-between text-left text-[1rem] font-bold lg:hidden" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        {title}
        <ChevronDown className={cn("size-5 text-on-shyam-2 transition-transform duration-[var(--dur-short)]", open && "rotate-180")} aria-hidden />
      </button>
      <div id={id} className={cn("pb-5 lg:block lg:pb-0", open ? "block" : "hidden")}>
        <ul className={listClassName ?? "space-y-3 lg:mt-4"}>{children}</ul>
      </div>
    </div>
  );
}
