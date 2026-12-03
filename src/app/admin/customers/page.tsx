"use client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense } from "react";
import { PageLoader } from "@/components/ui";
import { useTRPC } from "@/lib/trpc/client";
import { customerHref, formatDate, INDIAN_STATES, inr } from "@/lib/utils";
import { anyOf, FilterBar, type FilterDef, paise, useUrlSearch, useUrlState } from "../_filters";
import { Card, PageHeader, Pagination, td, th, usePaged } from "../_ui";

const WHO = anyOf("Everyone", [
  { value: "ordered", label: "Have ordered" },
  { value: "repeat", label: "Ordered 2 or more times" },
  { value: "open", label: "Have an open order" },
  { value: "never", label: "Never ordered" },
  { value: "account", label: "Have an account" },
  { value: "guest", label: "Guests (no account)" },
]);
const LAST = anyOf("Any time", [
  { value: "30d", label: "In the last 30 days" },
  { value: "90d", label: "In the last 90 days" },
  { value: "365d", label: "In the last year" },
  { value: "over90", label: "Not in the last 90 days" },
  { value: "over365", label: "Not in the last year" },
]);
const DEFS: FilterDef[] = [
  { key: "who", label: "Who", kind: "select", options: WHO },
  { key: "last", label: "Last order", kind: "select", options: LAST },
  { key: "state", label: "State", kind: "select", options: anyOf("All states", INDIAN_STATES.map((s) => ({ value: s, label: s }))) },
  { key: "min", label: "Spent from", kind: "money" },
  { key: "max", label: "Spent up to", kind: "money" },
];
const SORTS = [
  { value: "recent", label: "Latest activity" },
  { value: "spent", label: "Spent the most" },
  { value: "orders", label: "Most orders" },
  { value: "name", label: "Name A to Z" },
];

function Customers() {
  const trpc = useTRPC();
  const router = useRouter();
  const url = useUrlState();
  const [q, setQ] = useUrlSearch(url);
  const pick = <T extends string>(k: string, from: { value: string }[]) => (from.some((o) => o.value && o.value === url.get(k)) ? (url.get(k) as T) : undefined);
  const input = {
    q: url.get("q") || undefined,
    who: pick<"ordered" | "never" | "open" | "repeat" | "guest" | "account">("who", WHO),
    last: pick<"30d" | "90d" | "365d" | "over90" | "over365">("last", LAST),
    state: url.get("state") || undefined,
    minSpent: paise(url, "min") ?? undefined,
    maxSpent: paise(url, "max") ?? undefined,
    sort: pick<"recent" | "spent" | "orders" | "name">("sort", SORTS) ?? "recent",
  };
  const { data, isLoading, isFetching } = useQuery({ ...trpc.admin.customers.queryOptions(input), placeholderData: keepPreviousData });
  const list = data?.customers ?? [];
  const paged = usePaged(list, url.key);

  return (
    <>
      <PageHeader title="Customers" description="Everyone who has an account or has placed an order. Tap one to see their details and every order they have placed." />
      <Card>
        <FilterBar
          url={url}
          q={q}
          onQ={setQ}
          placeholder="Search name, email, phone or city"
          defs={DEFS}
          sorts={SORTS}
          busy={isFetching && !isLoading}
          summary={
            data ? (
              <>
                <b className="font-semibold text-ink">{data.count}</b> {data.count === 1 ? "person" : "people"} · {data.buyers} have ordered · <b className="font-semibold text-ink">{inr(data.spent)}</b> spent
              </>
            ) : (
              "Loading…"
            )
          }
        />
        {isLoading ? (
          <PageLoader />
        ) : (
          <>
            {/* Phones: cards */}
            <ul className="divide-y divide-line border-t border-line md:hidden">
              {paged.rows.map((c) => (
                <li key={c.email}>
                  <Link href={customerHref(c.email)} className="block px-4 py-3 active:bg-sky">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate font-bold">{c.name ?? c.email}</span>
                      <span className="shrink-0 font-bold tabular-nums">{inr(c.spent)}</span>
                    </span>
                    <span className="block truncate text-sm text-ink-soft">{c.email}</span>
                    <span className="mt-1 flex flex-wrap gap-x-3 text-xs text-ink-mute">
                      <span>{c.orders} {c.orders === 1 ? "order" : "orders"}</span>
                      {c.open > 0 && <span className="font-bold text-royal">{c.open} open</span>}
                      {c.lastOrder && <span>Last {formatDate(c.lastOrder)}</span>}
                      {!c.account && <span>Guest</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {/* Wider screens: table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-t border-line text-sm">
                <thead>
                  <tr className="border-b border-line bg-sky/40">
                    <th className={th}>Customer</th>
                    <th className={th}>Phone</th>
                    <th className={th}>Place</th>
                    <th className={`${th} text-right`}>Orders</th>
                    <th className={`${th} text-right`}>Spent</th>
                    <th className={th}>Last order</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.rows.map((c) => (
                    <tr key={c.email} className="cursor-pointer border-b border-line last:border-0 hover:bg-sky/40" onClick={() => router.push(customerHref(c.email))}>
                      <td className={td}>
                        <Link href={customerHref(c.email)} className="font-bold text-royal" onClick={(e) => e.stopPropagation()}>
                          {c.name ?? c.email}
                        </Link>
                        <p className="text-xs text-ink-mute">
                          {c.email}
                          {!c.account && " · guest"}
                          {c.admin && " · admin"}
                        </p>
                      </td>
                      <td className={td}>{c.phone ?? <span className="text-ink-mute">—</span>}</td>
                      <td className={td}>{c.city ? `${c.city}, ${c.state}` : <span className="text-ink-mute">—</span>}</td>
                      <td className={`${td} text-right tabular-nums`}>
                        {c.orders}
                        {c.open > 0 && <span className="ml-1.5 rounded-full bg-sky px-1.5 text-xs font-bold text-royal">{c.open} open</span>}
                      </td>
                      <td className={`${td} text-right font-bold tabular-nums`}>{inr(c.spent)}</td>
                      <td className={td}>{c.lastOrder ? formatDate(c.lastOrder) : <span className="text-ink-mute">Never</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {list.length === 0 && <p className="px-4 py-10 text-center text-sm text-ink-mute">No customers match.</p>}
            <Pagination {...paged.bar} noun="people" />
          </>
        )}
      </Card>
    </>
  );
}

export default function CustomersPage() {
  return (
    <Suspense>
      <Customers />
    </Suspense>
  );
}
