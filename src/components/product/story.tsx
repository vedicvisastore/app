"use client";
import "./story.css";
import { useRef, useState } from "react";
import { BookOpen, ChevronDown } from "lucide-react";
import { Container } from "@/components/ui";
import { useContent } from "@/components/site/content-context";
import { fmt } from "@/content/defaults";
import { parseRichText, type TextBlock } from "@/lib/rich-text";

/**
 * The product's story (`products.story`): the longer telling, apart from the short facts at the top of the page.
 * Meant to feel narrated: a warm card with the heading, reading time and a reading-progress line on the left (sticky
 * on wide screens) and the text on the right. The text is split into sentences; each one goes from a soft tone to full
 * ink as it passes the reading line, a little below the middle of the screen, so it reads at the pace of someone
 * telling it. Sentences already passed stay fully inked. Pure CSS scroll-driven animation (story.css); without support,
 * or with reduced motion, everything is plain full ink.
 *
 * Phones and tablets show the first two paragraphs and a "Keep Reading" button; the rest is only hidden with CSS, so the
 * whole story is always in the HTML for search engines. Wide screens show it all and never show the button.
 */

/** Sentences, each keeping its own punctuation and trailing space. Falls back to the whole text if splitting would
 *  change it in any way (nothing may be dropped). */
function sentences(text: string): string[] {
  const parts = (text.match(/[^.!?।]*[.!?।]+["'”’)\]]*\s*|[^.!?।]+$/g) ?? []).filter(Boolean);
  return parts.length && parts.join("") === text ? parts : [text];
}

function Narrated({ text }: { text: string }) {
  return (
    <>
      {sentences(text).map((s, i) => (
        <span key={i} className="vv-s">
          {s}
        </span>
      ))}
    </>
  );
}

function Block({ b, lead }: { b: TextBlock; lead?: boolean }) {
  if (b.kind === "heading")
    return (
      <h3 className="vv-story-sub">
        <span className="vv-s">{b.text}</span>
      </h3>
    );
  if (b.kind === "list")
    return (
      <ul className="vv-story-list">
        {b.items.map((it, j) => (
          <li key={j}>
            <Narrated text={it} />
          </li>
        ))}
      </ul>
    );
  if (lead) {
    // The opening line reads as the narrator's first words: set apart in the display face when it is short enough.
    const [first, ...more] = sentences(b.text);
    if (first.length <= 120 && more.length)
      return (
        <p className="vv-story-lead">
          <span className="vv-story-open font-display vv-s">{first.trim()}</span> <Narrated text={more.join("")} />
        </p>
      );
    return (
      <p className="vv-story-lead">
        <Narrated text={b.text} />
      </p>
    );
  }
  return (
    <p>
      <Narrated text={b.text} />
    </p>
  );
}

export function ProductStory({ text, title, kicker }: { text: string; title: string; kicker?: string }) {
  const c = useContent().product;
  const [open, setOpen] = useState(false);
  const restRef = useRef<HTMLDivElement>(null);
  const blocks = parseRichText(text);
  if (!blocks.length) return null;

  const words = text.trim().split(/\s+/).length;
  const minutes = Math.max(1, Math.round(words / 200));

  // Fold after the second paragraph, but only when enough is left to be worth a button.
  let paras = 0;
  let cut = blocks.length;
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].kind === "para" && ++paras === 2) {
      cut = i + 1;
      break;
    }
  }
  const rest = blocks.slice(cut);
  const restWords = rest.reduce((n, b) => n + (b.kind === "list" ? b.items.join(" ") : b.text).split(/\s+/).length, 0);
  const fold = restWords >= 60;
  const firstPara = blocks.findIndex((b) => b.kind === "para");

  const end = (
    <div className="vv-story-end" aria-hidden key="end">
      <span />
      <i />
      <span />
    </div>
  );
  const render = (list: TextBlock[], offset: number) => list.map((b, i) => <Block key={offset + i} b={b} lead={offset + i === firstPara} />);

  return (
    <section className="vv-story mt-[var(--section-gap)]" aria-labelledby="product-story-title">
      <Container>
        <div className="vv-story-card" data-s="product.story">
          <header className="vv-story-head">
            {kicker && (
              <p className="vv-story-kicker deva text-gulal" lang="hi">
                {kicker}
              </p>
            )}
            <h2 id="product-story-title" className="vv-story-title">
              {title}
            </h2>
            <p className="vv-story-meta">
              <BookOpen aria-hidden className="size-4" />
              {fmt(c.storyTime, { n: minutes })}
            </p>
            <span className="vv-story-progress" aria-hidden>
              <span />
            </span>
          </header>

          <div className="vv-story-text">
            {render(blocks.slice(0, cut), 0)}
            {fold ? (
              <>
                <div ref={restRef} id="product-story-rest" className="vv-story-rest" data-open={open || undefined} tabIndex={-1}>
                  {render(rest, cut)}
                  {end}
                </div>
                {!open && (
                  <button
                    type="button"
                    className="vv-story-more"
                    aria-expanded={false}
                    aria-controls="product-story-rest"
                    onClick={() => {
                      setOpen(true);
                      requestAnimationFrame(() => restRef.current?.focus({ preventScroll: true }));
                    }}
                  >
                    {c.storyMore}
                    <ChevronDown aria-hidden className="size-4" />
                  </button>
                )}
              </>
            ) : (
              <>
                {render(rest, cut)}
                {end}
              </>
            )}
          </div>
        </div>
      </Container>
    </section>
  );
}
