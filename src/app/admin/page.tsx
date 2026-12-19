"use client";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Megaphone,
  MessageCircle,
  Music,
  PhoneCall,
  Package,
  PackageX,
  PanelTop,
  Plus,
  ShoppingBag,
  Star,
  Truck,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { StatusPill } from "@/app/(store)/account/status-pill";
import { PageLoader } from "@/components/ui";
import { useTRPC } from "@/lib/trpc/client";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@/server/root";
import { cn, customerHref, formatDate, inr, ORDER_STATUS_LABEL } from "@/lib/utils";
import { Card, PageHeader, td, th } from "./_ui";

type Data = inferRouterOutputs<AppRouter>["admin"]["dashboard"];
type Period = Data["sales"]["today"];

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-royal";
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function Dashboard() {
  const trpc = useTRPC();
  const { data, isLoading, error } = useQuery({ ...trpc.admin.dashboard.queryOptions(), refetchInterval: 120_000 });
  if (error) return <Card className="p-6 text-sm">The dashboard couldn&rsquo;t load: {error.message}</Card>;
  if (isLoading || !data) return <PageLoader />;
  const today = new Date(data.now).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <>
      <PageHeader title="Dashboard" description={`${today}. Sales count paid orders that aren't cancelled or refunded, on the day they were paid (India time).`} />
      <QuickLinks />
      <NeedsYou data={data} />
      <Sales data={data} />
      <div className="mt-8 grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <RecentOrders data={data} />
        <div className="space-y-6">
          <TopProducts data={data} />
          <Customers data={data} />
        </div>
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Offers data={data} />
        <MostViewed data={data} />
      </div>
    </>
  );
}

// ── Quick links ─────────────────────────────────────────
const QUICK: { href: string; label: string; icon: LucideIcon; newTab?: boolean }[] = [
  { href: "/admin/products/new", label: "Add Product", icon: Plus },
  { href: "/admin/orders", label: "Orders", icon: ShoppingBag },
  { href: "/admin/import", label: "Excel", icon: FileSpreadsheet },
  { href: "/admin/content/visual", label: "Visual Editor", icon: Wand2, newTab: true },
  { href: "/admin/menu", label: "Shop Menu", icon: PanelTop },
  { href: "/admin/ribbon", label: "Top Ribbon", icon: Megaphone },
];

function QuickLinks() {
  return (
    <nav aria-label="Quick links" className="mb-8">
      <ul className="flex flex-wrap gap-2">
        {QUICK.map((q) => (
          <li key={q.href}>
            <Link
              href={q.href}
              target={q.newTab ? "_blank" : undefined}
              className={cn("inline-flex h-10 items-center gap-2 rounded-[10px] border border-line bg-paper px-3.5 text-sm font-semibold text-ink hover:border-line-strong hover:bg-sky/50", focusRing)}
            >
              <q.icon className="size-4 text-ink-soft" aria-hidden />
              {q.label}
              {q.newTab && <span className="sr-only">(opens in a new tab)</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// ── Needs you now ───────────────────────────────────────
type Need = { key: string; count: number; label: string; hint?: string; href: string | null; icon: LucideIcon; urgent?: boolean };

function NeedsYou({ data }: { data: Data }) {
  const n = data.needs;
  const soldNames = data.restockTop.map((i) => i.name).join(", ");
  const items = ([
    { key: "pack", count: n.toPack, label: n.toPack === 1 ? "Paid Order to Pack" : "Paid Orders to Pack", hint: "Oldest first in the packing queue", href: "/admin/orders?status=paid&sort=old", icon: Package, urgent: true },
    { key: "short", count: n.stockShort.length, label: n.stockShort.length === 1 ? "Paid Order Short of Stock" : "Paid Orders Short of Stock", hint: "Restock or contact the customer before packing", href: n.stockShort.length === 1 ? `/admin/orders/${n.stockShort[0].id}` : null, icon: AlertTriangle, urgent: true },
    { key: "tickets", count: n.tickets, label: n.tickets === 1 ? "Support Ticket Needs a Reply" : "Support Tickets Need a Reply", href: "/admin/support", icon: MessageCircle, urgent: true },
    { key: "enquiries", count: n.enquiries, label: n.enquiries === 1 ? "Event Enquiry to Contact" : "Event Enquiries to Contact", hint: "Call or WhatsApp them; nothing is booked yet", href: "/admin/events", icon: Music, urgent: true },
    { key: "enqFollow", count: n.enquiryFollowUps, label: n.enquiryFollowUps === 1 ? "Event Follow-up Due" : "Event Follow-ups Due", href: "/admin/events?view=open&follow=due", icon: PhoneCall },
    { key: "soldout", count: n.soldOut, label: n.soldOut === 1 ? "Item Sold Out" : "Items Sold Out", hint: [n.boxesOut ? `${plural(n.boxesOut, "box or set", "boxes and sets")} can't sell` : "", soldNames].filter(Boolean).join(" · "), href: "/admin/restock", icon: PackageX, urgent: true },
    { key: "ship", count: n.toShip, label: n.toShip === 1 ? "Packed Order to Ship" : "Packed Orders to Ship", hint: "Add the India Post tracking number when you ship", href: "/admin/orders?status=packed&sort=old", icon: Truck },
    { key: "reviews", count: n.reviews, label: n.reviews === 1 ? "Review Waiting for Approval" : "Reviews Waiting for Approval", href: "/admin/reviews", icon: Star },
    { key: "low", count: n.low, label: n.low === 1 ? "Item Running Low" : "Items Running Low", hint: "Refill before it stops a box", href: "/admin/restock", icon: PackageX },
    { key: "unpaid", count: n.unpaid, label: n.unpaid === 1 ? "Unpaid Order in Progress" : "Unpaid Orders in Progress", hint: "Closed automatically after 2 hours if not paid", href: "/admin/orders?status=pending_payment", icon: Clock },
  ] satisfies Need[]).filter((i) => i.count > 0) as Need[];
  const actionable = items.filter((i) => i.key !== "unpaid");

  return (
    <section aria-labelledby="needs-title">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="needs-title" className="font-sans text-lg font-semibold">Needs You Now</h2>
        {actionable.length > 0 && <p className="text-sm text-ink-soft">{plural(actionable.length, "thing", "things")} to do</p>}
      </div>
      {actionable.length === 0 && (
        <Card className="mt-3 flex items-center gap-3 p-5">
          <span className="grid size-9 place-items-center rounded-full bg-mor-soft text-mor" aria-hidden>✓</span>
          <p className="text-sm"><span className="font-semibold">All caught up.</span> <span className="text-ink-soft">No orders to pack, tickets to answer, reviews to approve or items sold out.</span></p>
        </Card>
      )}
      {items.length > 0 && (
        <ul className="mt-3 grid gap-3 xl:grid-cols-2">
          {items.map((i) => (
            <li key={i.key}>
              {i.href ? (
                <Link href={i.href} className={cn("group flex h-full items-center gap-4 rounded-xl border bg-paper p-4 shadow-[0_1px_2px_rgb(16_24_40/0.04)] hover:border-line-strong hover:bg-sky/40", i.urgent ? "border-l-4 border-line border-l-gulal" : "border-line", focusRing)}>
                  <NeedBody i={i} />
                  <ChevronRight className="size-5 shrink-0 text-ink-mute group-hover:text-royal" aria-hidden />
                </Link>
              ) : (
                <div className={cn("flex h-full items-center gap-4 rounded-xl border bg-paper p-4 shadow-[0_1px_2px_rgb(16_24_40/0.04)]", i.urgent ? "border-l-4 border-line border-l-gulal" : "border-line")}>
                  <NeedBody i={i}>
                    {i.key === "short" && (
                      <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                        {n.stockShort.map((o) => (
                          <Link key={o.id} href={`/admin/orders/${o.id}`} className={cn("font-semibold text-royal hover:underline", focusRing)}>{o.number}</Link>
                        ))}
                      </span>
                    )}
                  </NeedBody>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NeedBody({ i, children }: { i: Need; children?: React.ReactNode }) {
  return (
    <>
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-lg", i.urgent ? "bg-gulal-soft text-gulal" : "bg-sky text-ink-soft")} aria-hidden>
        <i.icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="text-2xl font-semibold tabular-nums">{i.count}</span>
          <span className="font-semibold">{i.label}</span>
        </span>
        {i.hint && <span className="mt-0.5 block truncate text-sm text-ink-soft">{i.hint}</span>}
        {children}
      </span>
    </>
  );
}

// ── Sales ───────────────────────────────────────────────
function Change({ cur, prev, against }: { cur: number; prev: number; against: string }) {
  if (prev === 0) return <p className="text-sm text-ink-soft">{cur === 0 ? `No sales, same as ${against}` : `No sales ${against}`}</p>;
  const pct = Math.round(((cur - prev) / prev) * 100);
  const word = pct > 0 ? "Up" : pct < 0 ? "Down" : "Same as";
  return (
    <p className="text-sm text-ink-soft">
      <span className={cn("font-semibold", pct > 0 && "text-mor", pct < 0 && "text-gulal")}>
        <span aria-hidden>{pct > 0 ? "↑ " : pct < 0 ? "↓ " : "→ "}</span>
        {word}
        {pct !== 0 && ` ${Math.abs(pct)}%`}
      </span>{" "}
      {pct === 0 ? against : `on ${against}`} ({inr(prev)})
    </p>
  );
}

function PeriodCard({ title, p, against }: { title: string; p: Period; against: string }) {
  const avg = p.orders ? Math.round(p.total / p.orders / 100) * 100 : 0;
  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold text-ink-soft">{title}</h3>
      <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{inr(p.total)}</p>
      <p className="mt-1 text-sm tabular-nums">
        {plural(p.orders, "order", "orders")}
        {p.orders > 0 && <span className="text-ink-soft"> · average {inr(avg)}</span>}
      </p>
      <div className="mt-3 border-t border-line pt-3">
        <Change cur={p.total} prev={p.prevTotal} against={against} />
      </div>
    </Card>
  );
}

function Sales({ data }: { data: Data }) {
  return (
    <section aria-labelledby="sales-title" className="mt-8">
      <h2 id="sales-title" className="font-sans text-lg font-semibold">Sales</h2>
      <div className="mt-3 grid gap-4 md:grid-cols-3">
        <PeriodCard title="Today So Far" p={data.sales.today} against="yesterday by this time" />
        <PeriodCard title="Last 7 Days, With Today" p={data.sales.week} against="the 7 days before, up to this time" />
        <PeriodCard title="Last 30 Days, With Today" p={data.sales.month} against="the 30 days before, up to this time" />
      </div>
      <DailyChart days={data.days} />
    </section>
  );
}

const shortDay = (day: string) => new Date(day + "T12:00:00+05:30").toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
const longDay = (day: string) => new Date(day + "T12:00:00+05:30").toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });

/** A round axis top above the biggest day (in rupees, as paise). */
function niceMax(maxPaise: number) {
  const r = Math.max(10, maxPaise / 100);
  const pow = 10 ** Math.floor(Math.log10(r));
  const step = [1, 2, 5, 10].find((s) => s * pow >= r) ?? 10;
  return step * pow * 100;
}

function DailyChart({ days }: { days: Data["days"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const tableId = useId();
  const total = days.reduce((s, d) => s + d.total, 0);
  const salesDays = days.filter((d) => d.total > 0).length;
  const best = days.reduce((b, d) => (d.total > b.total ? d : b), days[0]);
  const top = niceMax(best?.total ?? 0);

  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Drawn at the real width so axis text stays 11px at any screen size.
  const W = Math.max(320, width), H = 220, L = 64, R = 8, T = 12, B = 28;
  const pw = W - L - R, ph = H - T - B;
  const slot = pw / days.length;
  const bw = Math.max(4, slot - 4);
  const y = (v: number) => T + ph - (v / top) * ph;
  // top is a whole number of rupees ≥ ₹10 with steps 1/2/5, so half of it is whole rupees too
  const ticks = [0, Math.round(top / 200) * 100, top];
  const last = days.length - 1;

  const summary =
    total === 0
      ? "No sales in the last 30 days."
      : `${inr(total)} over 30 days, ${plural(salesDays, "day", "days")} with sales. Best day ${longDay(best.day)} with ${inr(best.total)}.`;

  return (
    <Card className="mt-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-sans text-base font-semibold">Daily Revenue, Last 30 Days</h3>
        <p className="text-sm text-ink-soft">{summary}</p>
      </div>
      <div ref={box} className="relative mt-4" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`Bar chart of daily revenue. ${summary} The table below has every day.`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="currentColor" className="text-line" strokeWidth={1} />
              <text x={L - 8} y={y(t) + 4} textAnchor="end" className="fill-ink-soft text-[11px] tabular-nums">{inr(t)}</text>
            </g>
          ))}
          {days.map((d, i) => {
            const x = L + i * slot + (slot - bw) / 2;
            const h = Math.max(0, y(0) - y(d.total));
            const r = Math.min(4, bw / 2, h);
            const yt = y(0) - h;
            return (
              <g key={d.day} onMouseEnter={() => setHover(i)}>
                <rect x={L + i * slot} y={T} width={slot} height={ph} fill="transparent" />
                {h > 0 && (
                  <path
                    d={`M${x},${y(0)} V${yt + r} Q${x},${yt} ${x + r},${yt} H${x + bw - r} Q${x + bw},${yt} ${x + bw},${yt + r} V${y(0)} Z`}
                    className={cn(hover === i ? "fill-shyam" : "fill-royal")}
                  />
                )}
                {(i % 7 === last % 7) && (
                  <text x={x + bw / 2} y={H - 8} textAnchor="middle" className="fill-ink-soft text-[11px]">{i === last ? "Today" : shortDay(d.day)}</text>
                )}
              </g>
            );
          })}
        </svg>
        {hover != null && (
          <div
            className={cn("pointer-events-none absolute top-0 z-10 rounded-lg border border-line bg-paper px-3 py-2 w-max text-sm whitespace-nowrap shadow-md", hover < 4 ? "translate-x-0" : hover > days.length - 5 ? "-translate-x-full" : "-translate-x-1/2")}
            style={{ left: `${((L + hover * slot + (hover < 4 ? 0 : hover > days.length - 5 ? slot : slot / 2)) / W) * 100}%` }}
            aria-hidden
          >
            <p className="font-semibold">{longDay(days[hover].day)}{hover === last && " (so far)"}</p>
            <p className="tabular-nums">{inr(days[hover].total)} · {plural(days[hover].orders, "order", "orders")}</p>
          </div>
        )}
      </div>
      <details className="mt-3 text-sm">
        <summary className={cn("cursor-pointer font-semibold text-royal", focusRing)} aria-controls={tableId}>Show as Table</summary>
        <div className="mt-2 max-h-72 overflow-y-auto">
          <table id={tableId} className="w-full">
            <caption className="sr-only">Daily revenue, last 30 days</caption>
            <thead className="sticky top-0 bg-paper"><tr className="border-b border-line"><th className={th}>Day</th><th className={`${th} text-right`}>Orders</th><th className={`${th} text-right`}>Revenue</th></tr></thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.day} className="border-b border-line last:border-0">
                  <td className="px-3 py-1.5">{longDay(d.day)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{d.orders}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{inr(d.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}

// ── Lists ───────────────────────────────────────────────
function CardTitle({ id, title, href, linkLabel }: { id: string; title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 id={id} className="font-sans text-base font-semibold">{title}</h2>
      {href && <Link href={href} className={cn("text-sm font-semibold text-royal hover:underline", focusRing)}>{linkLabel}</Link>}
    </div>
  );
}

function RecentOrders({ data }: { data: Data }) {
  return (
    <Card>
      <section aria-labelledby="recent-title">
        <div className="px-5 pt-4"><CardTitle id="recent-title" title="Recent Orders" href="/admin/orders" linkLabel="All Orders" /></div>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full text-sm">
            <thead><tr className="border-b border-line"><th className={th}>Order</th><th className={th}>Customer</th><th className={th}>Status</th><th className={`${th} text-right`}>Total</th></tr></thead>
            <tbody>
              {data.recent.length === 0 && <tr><td className={`${td} text-ink-mute`} colSpan={4}>No orders yet. They&rsquo;ll show up here as soon as someone pays.</td></tr>}
              {data.recent.map((o) => (
                <tr key={o.id} className="border-b border-line last:border-0 hover:bg-sky/40">
                  <td className={td}>
                    <Link href={`/admin/orders/${o.id}`} className={cn("font-semibold text-royal hover:underline", focusRing)}>{o.number}</Link>
                    <p className="text-xs text-ink-mute">{formatDate(o.createdAt, true)}</p>
                  </td>
                  <td className={td}>
                    <Link href={customerHref(o.email)} className={cn("hover:text-royal hover:underline", focusRing)}>{o.name}</Link>
                    <p className="text-xs text-ink-mute">{o.city}</p>
                  </td>
                  <td className={td}><StatusPill status={o.status} label={ORDER_STATUS_LABEL[o.status]} /></td>
                  <td className={`${td} text-right font-semibold tabular-nums`}>{inr(o.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </Card>
  );
}

function TopProducts({ data }: { data: Data }) {
  return (
    <Card className="p-5">
      <section aria-labelledby="top-title">
        <CardTitle id="top-title" title="Top Products, 30 Days" href="/admin/analytics/products" linkLabel="All Products" />
        {data.top.length === 0 ? (
          <p className="mt-2 text-sm text-ink-mute">No sales in the last 30 days.</p>
        ) : (
          <ol className="mt-3 space-y-2.5 text-sm">
            {data.top.map((t, i) => (
              <li key={`${t.productId}-${t.name}`} className="flex items-baseline gap-3">
                <span className="w-4 text-ink-mute tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">
                  {t.productId ? <Link href={`/admin/analytics/products/${t.productId}`} className={cn("hover:text-royal hover:underline", focusRing)}>{t.name}</Link> : t.name}
                </span>
                <span className="shrink-0 text-ink-soft tabular-nums">{t.qty} sold</span>
                <span className="w-20 shrink-0 text-right font-semibold tabular-nums">{inr(t.revenue)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </Card>
  );
}

function Customers({ data }: { data: Data }) {
  const c = data.customers;
  const rows: [string, number][] = [
    ["Bought in the last 30 days", c.buyers30],
    ["First order in the last 30 days", c.new30],
    ["Came back after an earlier order", c.returning30],
    ["New accounts in the last 30 days", c.newAccounts30],
    [`Repeat buyers ever (of ${c.allTime})`, c.repeatAllTime],
  ];
  return (
    <Card className="p-5">
      <section aria-labelledby="cust-title">
        <CardTitle id="cust-title" title="Customers" href="/admin/customers" linkLabel="All Customers" />
        <dl className="mt-3 space-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-soft">{k}</dt>
              <dd className="font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Card>
  );
}

const KIND_LABEL: Record<string, string> = { sale: "Sale", coupon: "Coupon", auto_cart: "Cart offer" };

function Offers({ data }: { data: Data }) {
  return (
    <Card className="p-5">
      <section aria-labelledby="offers-title">
        <CardTitle id="offers-title" title="Offers Starting or Ending This Week" href="/admin/discounts" linkLabel="All Offers" />
        {data.offers.length === 0 ? (
          <p className="mt-2 text-sm text-ink-mute">No offer starts or ends in the next 7 days.</p>
        ) : (
          <ul className="mt-3 space-y-2.5 text-sm">
            {data.offers.map((o) => (
              <li key={o.id} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">
                  {o.name}
                  <span className="text-ink-mute"> · {KIND_LABEL[o.kind] ?? o.kind}{o.code ? ` ${o.code}` : ""}</span>
                </span>
                <span className={cn("shrink-0 font-semibold", o.starting ? "text-ink-soft" : "text-gulal")}>
                  {o.starting ? "Starts" : "Ends"} {formatDate(o.at, true)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Card>
  );
}

function MostViewed({ data }: { data: Data }) {
  return (
    <Card className="p-5">
      <section aria-labelledby="viewed-title">
        <CardTitle id="viewed-title" title="Most Viewed Products" href="/admin/analytics/products" linkLabel="Product Analytics" />
        <p className="mt-1 text-xs text-ink-mute">Page views since launch, counted in steps of 10.</p>
        {data.viewed.length === 0 ? (
          <p className="mt-2 text-sm text-ink-mute">No views counted yet.</p>
        ) : (
          <ol className="mt-3 space-y-2.5 text-sm">
            {data.viewed.map((v, i) => (
              <li key={v.id} className="flex items-baseline gap-3">
                <span className="w-4 text-ink-mute tabular-nums">{i + 1}</span>
                <Link href={`/admin/analytics/products/${v.id}`} className={cn("min-w-0 flex-1 truncate hover:text-royal hover:underline", focusRing)}>{v.name}</Link>
                <span className="shrink-0 tabular-nums text-ink-soft">{v.views.toLocaleString("en-IN")} views</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </Card>
  );
}
