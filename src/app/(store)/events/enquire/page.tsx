import type { Metadata } from "next";
import { Container } from "@/components/ui";
import { api } from "@/server/caller";
import { getSite } from "@/server/site-config";
import { EnquiryForm } from "./enquiry-form";

export const metadata: Metadata = { title: "Event enquiry", description: "Tell us about your Bhajan Sandhya, Sankirtan, Jagran or other devotional event.", alternates: { canonical: "/events/enquire" }, robots: { index: true, follow: true } };

export default async function EnquirePage() {
  const trpc = await api();
  const [types, { content }, settings] = await Promise.all([trpc.events.types(), getSite(), trpc.catalog.settings()]);
  return (
    <Container className="max-w-2xl pt-8 sm:pt-12" data-s="events.form">
      <h1 className="text-[length:var(--text-display-s)]">{content.events.formTitle}</h1>
      <p className="mt-2 text-ink-soft">{content.events.formLede}</p>
      <EnquiryForm types={types} contactEmail={settings.privacyEmail || settings.supportEmail} />
    </Container>
  );
}
