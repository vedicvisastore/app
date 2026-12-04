import { parseRichText, type Faq } from "@/lib/rich-text";

/** Product page text: headings, paragraphs and bullet lists (format in src/lib/rich-text.ts). */
export function RichText({ text, className = "" }: { text: string; className?: string }) {
  const blocks = parseRichText(text);
  return (
    <div className={`space-y-3 leading-relaxed text-ink-soft ${className}`}>
      {blocks.map((b, i) =>
        b.kind === "heading" ? (
          <h3 key={i} className="pt-2 font-sans text-base font-bold text-ink first:pt-0">
            {b.text}
          </h3>
        ) : b.kind === "list" ? (
          <ul key={i} className="list-disc space-y-1 pl-5 marker:text-gold">
            {b.items.map((it, j) => (
              <li key={j}>{it}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{b.text}</p>
        ),
      )}
    </div>
  );
}

/** Questions as an accordion (works without JavaScript). */
export function FaqList({ faqs }: { faqs: Faq[] }) {
  return (
    <div className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-paper">
      {faqs.map((f, i) => (
        <details key={i} className="group px-5 py-4" open={i === 0}>
          <summary className="flex cursor-pointer list-none items-start justify-between gap-4 font-bold [&::-webkit-details-marker]:hidden">
            <span>{f.q}</span>
            <span aria-hidden className="mt-0.5 text-xl leading-none text-royal transition-transform group-open:rotate-45">
              +
            </span>
          </summary>
          <p className="mt-2 leading-relaxed text-ink-soft">{f.a}</p>
        </details>
      ))}
    </div>
  );
}
