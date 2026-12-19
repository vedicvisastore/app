"use client";
/** Shared bits for the Events admin pages: section links, date wording, status pill. */
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { EnquiryStatus } from "@/db/schema";
import { ENQUIRY_STATUS_LABEL, ENQUIRY_TONE } from "@/lib/events";
import { cn, formatDate } from "@/lib/utils";

const SECTIONS = [
  { href: "/admin/events", label: "Enquiries" },
  { href: "/admin/events/pricing", label: "Pricing Rules" },
  { href: "/admin/events/types", label: "Event Types" },
];

export function EventsNav() {
  const path = usePathname().replace(/^\/admin(?=\/admin)/, "");
  const active = (h: string) => (h === "/admin/events" ? path === h || /^\/admin\/events\/\d+/.test(path) : path.startsWith(h));
  return (
    <nav aria-label="Events sections" className="mb-5 flex gap-1 border-b border-line">
      {SECTIONS.map((s) => (
        <Link key={s.href} href={s.href} aria-current={active(s.href) ? "page" : undefined} className={cn("-mb-px border-b-2 px-3 py-2.5 text-sm font-bold", active(s.href) ? "border-royal text-royal" : "border-transparent text-ink-soft hover:text-ink")}>
          {s.label}
        </Link>
      ))}
    </nav>
  );
}

export function StatusPill({ status }: { status: EnquiryStatus }) {
  return <span className={cn("inline-block shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap", ENQUIRY_TONE[status])}>{ENQUIRY_STATUS_LABEL[status]}</span>;
}

const day = (d: string | null | undefined) => (d ? formatDate(`${d}T00:00:00`) : "");

/** "12 Jan 2027, 18:30" / "12 Jan to 15 Jan 2027" / "Date not decided". */
export function whenLabel(e: { dateMode: string; eventDate?: string | null; startTime?: string | null; dateFrom?: string | null; dateTo?: string | null }) {
  if (e.dateMode === "fixed" && e.eventDate) return `${day(e.eventDate)}${e.startTime ? `, ${e.startTime.slice(0, 5)}` : ""}`;
  if (e.dateMode === "range" && e.dateFrom) return `${day(e.dateFrom)} to ${day(e.dateTo)}`;
  return "Date not decided";
}

export const minutesLabel = (m: number | null | undefined) => (m == null ? "" : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);

/** yyyy-mm-dd in India time, n days from today. */
export function indiaDay(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 864e5);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
}
