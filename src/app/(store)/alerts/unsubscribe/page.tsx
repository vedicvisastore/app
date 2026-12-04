import type { Metadata } from "next";
import { Container } from "@/components/ui";
import { getSite } from "@/server/site-config";
import { UnsubscribeButton } from "./unsubscribe-button";

export const metadata: Metadata = { title: "Stop back-in-stock emails", robots: { index: false } };

/** Link in back-in-stock emails. A button (not the link itself) unsubscribes, so mail scanners that open links can't. */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const [{ content }, sp] = await Promise.all([getSite(), searchParams]);
  const c = content.product;
  return (
    <Container className="max-w-xl py-16 sm:py-20">
      <h1 className="text-[length:var(--text-display-s)]">{c.unsubTitle}</h1>
      <p className="lead mt-3 text-ink-soft">{c.unsubBody}</p>
      <UnsubscribeButton token={sp.t?.slice(0, 64) ?? ""} />
    </Container>
  );
}
