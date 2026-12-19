import type { Metadata } from "next";
import { CheckCircle2 } from "lucide-react";
import { notFound } from "next/navigation";
import { ButtonLink, Container } from "@/components/ui";
import { fmt } from "@/content/defaults";
import { ENQUIRY_REF } from "@/lib/events";
import { getSite } from "@/server/site-config";

export const metadata: Metadata = { title: "Enquiry received", robots: { index: false } };

/** Shows only the reference from the address (nothing is looked up), so it reveals nothing about any enquiry. */
export default async function ReceivedPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams;
  if (!ref || !ENQUIRY_REF.test(ref)) notFound();
  const c = (await getSite()).content.events;
  return (
    <Container className="max-w-xl pt-12 text-center sm:pt-20" data-s="events.form">
      <CheckCircle2 className="mx-auto size-14 text-mor" aria-hidden />
      <h1 className="mt-4 text-[length:var(--text-display-s)]">{c.receivedTitle}</h1>
      <p className="mt-4 text-lg font-bold">{fmt(c.receivedRef, { ref })}</p>
      <p className="mt-3 text-ink-soft">{c.receivedBody}</p>
      <p className="mt-3 text-sm text-ink-mute">{c.receivedKeep}</p>
      <ButtonLink href="/" variant="outline" className="mt-8">
        {c.receivedHome}
      </ButtonLink>
    </Container>
  );
}
