import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { PageIntro, SectionTitle } from "@/components/site/page-intro";
import { ButtonLink, Container } from "@/components/ui";
import { api } from "@/server/caller";
import { TAG_RE } from "@/lib/stega";
import { getSite } from "@/server/site-config";

export const metadata: Metadata = {
  title: "Vedic Sankirtan Events: bhajans and kirtan for your event",
  description: "Invite VedicVisa to lead Bhajan Sandhya, Sankirtan, Jagran, Janmashtami and other devotional events. Send an enquiry and we will get back to you.",
  alternates: { canonical: "/events" },
};

/** Visual-editor tags are invisible characters: an "empty" answer may still carry one. */
const filled = (s: string) => s.replace(TAG_RE, "").trim().length > 0;

export default async function EventsPage() {
  const trpc = await api();
  const [types, { content }] = await Promise.all([trpc.events.types(), getSite()]);
  const c = content.events;
  const faqs = ([1, 2, 3, 4, 5, 6] as const).map((n) => ({ q: c[`q${n}`], a: c[`a${n}`] })).filter((f) => filled(f.q) && filled(f.a));
  const steps = ([1, 2, 3] as const).map((n) => ({ title: c[`how${n}Title`], body: c[`how${n}`] }));
  const ld = faqs.length
    ? { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q.replace(TAG_RE, ""), acceptedAnswer: { "@type": "Answer", text: f.a.replace(TAG_RE, "") } })) }
    : null;

  return (
    <>
      <div data-s="events.hero">
        <PageIntro title={c.title} lede={c.lede} eyebrow={filled(c.kicker) ? <span lang="hi" className="font-display text-2xl text-gold">{c.kicker}</span> : undefined}>
          <ButtonLink href="/events/enquire" className="mt-6 w-full sm:w-auto">
            {c.cta} <ArrowRight className="size-4" aria-hidden />
          </ButtonLink>
        </PageIntro>
      </div>

      <section data-s="events.types" className="mt-[var(--section-gap-s)]">
        <Container>
          <SectionTitle>{c.typesTitle}</SectionTitle>
          <p className="-mt-4 mb-8 max-w-2xl text-ink-soft">{c.typesLede}</p>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {types.map((t) => (
              <li key={t.id} className="rounded-[var(--radius-card)] border border-line bg-paper p-5">
                <h3 className="font-sans text-lg font-bold">{t.name}</h3>
                {t.description && <p className="mt-1.5 text-ink-soft">{t.description}</p>}
              </li>
            ))}
          </ul>
        </Container>
      </section>

      <section className="mt-[var(--section-gap-s)]">
        <Container>
          <SectionTitle>{c.howTitle}</SectionTitle>
          <ol className="grid gap-4 sm:grid-cols-3">
            {steps.map((s, i) => (
              <li key={i} className="flex gap-4 rounded-[var(--radius-card)] bg-sky/60 p-5">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-royal font-bold text-white" aria-hidden>
                  {i + 1}
                </span>
                <span>
                  <span className="block font-bold">{s.title}</span>
                  <span className="mt-1 block text-ink-soft">{s.body}</span>
                </span>
              </li>
            ))}
          </ol>
          <ButtonLink href="/events/enquire" className="mt-8 w-full sm:w-auto">
            {c.cta} <ArrowRight className="size-4" aria-hidden />
          </ButtonLink>
        </Container>
      </section>

      {faqs.length > 0 && (
        <section data-s="events.faq" className="mt-[var(--section-gap-s)] bg-paper-2 py-[var(--section-gap-s)]">
          <Container className="max-w-3xl">
            <SectionTitle>{c.faqTitle}</SectionTitle>
            <div className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-paper">
              {faqs.map((f, i) => (
                <details key={i} className="group px-5 py-4" open={i === 0}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-bold">
                    {f.q}
                    <span className="text-xl text-ink-mute transition-transform group-open:rotate-45" aria-hidden>+</span>
                  </summary>
                  <p className="mt-2 text-ink-soft">{f.a}</p>
                </details>
              ))}
            </div>
          </Container>
          {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />}
        </section>
      )}
    </>
  );
}
