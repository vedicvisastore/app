import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Container, Media, ProductArt } from "@/components/ui";
import { cn, formatDate, inr, ORDER_STATUS_LABEL } from "@/lib/utils";
import { api } from "@/server/caller";
import { AddressBook } from "./address-book";
import { LogoutButton } from "./logout-button";
import { ProfileForm } from "./profile-form";
import { StatusPill } from "./status-pill";
import { SupportTickets } from "./support-tickets";
import { getSite } from "@/server/site-config";

export const metadata: Metadata = { title: "Your account" };

const TABS = ["orders", "addresses", "details", "support"] as const;
type Tab = (typeof TABS)[number];

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; new?: string; order?: string; topic?: string }>;
}) {
  const sp = await searchParams;
  const tab: Tab = TABS.find((t) => t === sp.tab) ?? "orders";
  const trpc = await api();
  const me = await trpc.auth.me();
  if (!me) {
    const back = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string"));
    redirect(`/login?next=${encodeURIComponent(`/account${back.size ? `?${back}` : ""}`)}`);
  }
  const [orders, addresses, tickets, { content }] = await Promise.all([
    trpc.account.orders(),
    trpc.account.addresses(),
    trpc.support.list(),
    getSite(),
  ]);
  const openTickets = tickets.filter((t) => t.status !== "closed").length;

  return (
    <Container className="pt-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[length:var(--text-display-s)]">
            Hare Krishna{me.name ? `, ${me.name.split(" ")[0]}` : ""}
          </h1>
          <p className="mt-2 text-ink-soft">{me.email}</p>
        </div>
        <LogoutButton />
      </div>

      <nav
        className="no-scrollbar -mx-[var(--gutter)] mt-8 flex gap-1 overflow-x-auto border-b border-line px-[var(--gutter)]"
        aria-label="Account sections"
      >
        {(
          [
            ["orders", "Orders", orders.length],
            ["support", content.support.tab, openTickets],
            ["addresses", "Addresses", addresses.length],
            ["details", "Personal details", 0],
          ] as const
        ).map(([key, label, n]) => (
          <Link
            key={key}
            href={key === "orders" ? "/account" : `/account?tab=${key}`}
            scroll={false}
            aria-current={tab === key ? "page" : undefined}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-4 py-3 text-[0.95rem] whitespace-nowrap transition-colors",
              tab === key
                ? "border-royal font-bold text-ink"
                : "border-transparent text-ink-soft hover:text-ink",
            )}
          >
            {label}
            {n > 0 && (
              <span className="ml-1.5 rounded-full bg-sky px-2 py-0.5 text-xs text-ink-soft">
                {n}
              </span>
            )}
          </Link>
        ))}
      </nav>

      {tab === "orders" && (
        <section className="mt-8" id="orders-section" aria-labelledby="orders">
          <h2 id="orders" className="sr-only">
            Your orders
          </h2>
          {orders.length === 0 ? (
            <div className="mt-4 rounded-3xl bg-sky p-8 text-center">
              <p className="font-display text-2xl">No Orders Yet</p>
              <p className="mt-1 text-ink-soft">
                When you place an order, you can track it here.
              </p>
              <Link
                href="/shop"
                className="mt-4 inline-block font-bold text-royal hover:underline"
              >
                Browse the shop
              </Link>
            </div>
          ) : (
            <ul className="mt-4 space-y-3">
              {orders.map((o) => (
                <li key={o.id}>
                  <Link
                    href={`/account/orders/${o.number}`}
                    className="flex flex-wrap items-center gap-4 rounded-2xl border border-line p-4 transition-colors hover:border-royal/40 hover:bg-sky/40"
                  >
                    <div className="flex -space-x-3">
                      {o.items.slice(0, 3).map((it) => (
                        <div
                          key={it.id}
                          className="h-14 w-12 overflow-hidden rounded-lg border-2 border-paper bg-sky"
                        >
                          {it.image ? (
                            <Media
                              src={it.image}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <ProductArt
                              name={it.name}
                              seed={it.productId ?? it.id}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">{o.number}</p>
                      <p className="truncate text-sm text-ink-soft">
                        {o.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}
                      </p>
                      <p className="text-xs text-ink-mute">
                        {formatDate(o.createdAt)}
                      </p>
                    </div>
                    <div className="text-right">
                      <StatusPill
                        status={o.status}
                        label={ORDER_STATUS_LABEL[o.status]}
                      />
                      <p className="mt-1 font-bold tabular-nums">
                        {inr(o.total)}
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === "addresses" && (
        <section className="mt-8" id="addresses" aria-labelledby="addresses-h">
          <h2 id="addresses-h" className="sr-only">
            Saved addresses
          </h2>
          <AddressBook addresses={addresses} />
        </section>
      )}

      {tab === "details" && (
        <section className="mt-8" id="details" aria-labelledby="details-h">
          <h2 id="details-h" className="sr-only">
            Personal details
          </h2>
          <ProfileForm name={me.name} phone={me.phone} email={me.email} />
        </section>
      )}
      {tab === "support" && (
        <section className="mt-8" id="support" aria-labelledby="support-h">
          <h2 id="support-h" className="sr-only">
            {content.support.tab}
          </h2>
          <SupportTickets
            tickets={tickets}
            orders={orders.filter((o) => o.status !== "pending_payment").map((o) => ({ number: o.number, createdAt: o.createdAt }))}
            start={sp.new ? { order: sp.order, topic: sp.topic } : undefined}
          />
        </section>
      )}
    </Container>
  );
}
