import "./story.css";
import { Ornament } from "@/components/site/ornament";
import { parseRichText } from "@/lib/rich-text";

/**
 * The product's story (`products.story`): the longer telling, apart from the short facts at the top of the page.
 * Read like someone narrating it: a calm band, a narrow column of large, airy text, a drop cap, and each paragraph
 * rising softly into view as it scrolls in, with a thin thread on the left that fills as you read (CSS scroll-driven
 * animations, see story.css; where unsupported or with reduced motion, everything is simply shown).
 */
export function ProductStory({ text, title, kicker }: { text: string; title: string; kicker?: string }) {
  const blocks = parseRichText(text);
  if (!blocks.length) return null;
  let firstPara = true;
  return (
    <section className="vv-story mt-[var(--section-gap)]" aria-labelledby="product-story-title" data-s="product.story">
      <div className="vv-story-col">
        <span className="vv-story-thread" aria-hidden />
        <header className="vv-story-line text-center">
          {kicker && (
            <p className="deva text-2xl text-gulal" lang="sa">
              {kicker}
            </p>
          )}
          <h2 id="product-story-title" className="mt-1 text-[clamp(1.9rem,1.3rem+2vw,2.75rem)] leading-tight text-balance">
            {title}
          </h2>
          <Ornament kind="lotus" className="vv-story-mark" />
        </header>
        <div className="mt-8 space-y-6 sm:mt-10 sm:space-y-7">
          {blocks.map((b, i) => {
            if (b.kind === "heading")
              return (
                <h3 key={i} className="vv-story-line font-display pt-3 text-[1.45rem] leading-snug sm:text-[1.65rem]">
                  {b.text}
                </h3>
              );
            if (b.kind === "list")
              return (
                <ul key={i} className="vv-story-line vv-story-list space-y-2">
                  {b.items.map((it, j) => (
                    <li key={j}>{it}</li>
                  ))}
                </ul>
              );
            const lead = firstPara;
            firstPara = false;
            return (
              <p key={i} className={lead ? "vv-story-line vv-story-lead" : "vv-story-line"}>
                {b.text}
              </p>
            );
          })}
        </div>
        <div className="vv-story-line mt-10 flex justify-center" aria-hidden>
          <span className="vv-story-end" />
        </div>
      </div>
    </section>
  );
}
