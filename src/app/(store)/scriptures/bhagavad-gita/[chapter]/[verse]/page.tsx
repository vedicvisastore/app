import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { RichText } from "@/components/product/rich-text";
import { LangSwitch } from "@/components/scripture/lang-switch";
import { VerseTools } from "@/components/scripture/verse-tools";
import { Container } from "@/components/ui";
import { fmt } from "@/content/defaults";
import { db } from "@/db";
import { GITA_CHAPTER_COUNTS, gitaPath, segNumber, verseRef, type WordMeaning } from "@/lib/scripture";
import { gitaChapter, textIn } from "@/server/scripture/reader";
import { getSite } from "@/server/site-config";
import { Breadcrumbs, copyIn, Credit, readerLang, SITE } from "../../../_shared";

type Props = { params: Promise<{ chapter: string; verse: string }> };

async function load(params: Props["params"]) {
  const p = await params;
  const ch = segNumber(p.chapter, GITA_CHAPTER_COUNTS.length);
  if (!ch) return null;
  const n = segNumber(p.verse, GITA_CHAPTER_COUNTS[ch - 1]);
  if (!n) return null;
  const bundle = await gitaChapter(db, ch);
  const verse = bundle?.verses.find((v) => v.numbered && v.number === n);
  return bundle && verse ? { bundle, verse } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [found, { content }] = await Promise.all([load(params), getSite()]);
  if (!found) return {};
  const { bundle, verse } = found;
  const c = content.scriptures;
  const ch = bundle.chapter.number;
  const translation = verse.texts.en.translation ?? verse.texts.hi.translation;
  const description = translation
    ? translation.replace(/\s+/g, " ").slice(0, 155)
    : fmt(c.metaVerse, { c: ch, v: verse.number, more: "" });
  return {
    title: `${c.gitaTitle} ${verseRef(ch, verse.number)}`,
    description,
    alternates: { canonical: `${SITE}${gitaPath(ch, verse.number)}` },
    // Unchecked Sanskrit: the page only says "being checked", so keep it out of search until it has text.
    robots: verse.sanskrit ? undefined : { index: false, follow: true },
  };
}

function neighbours(ch: number, v: number) {
  const prev = v > 1 ? { ch, v: v - 1 } : ch > 1 ? { ch: ch - 1, v: GITA_CHAPTER_COUNTS[ch - 2] } : null;
  const next = v < GITA_CHAPTER_COUNTS[ch - 1] ? { ch, v: v + 1 } : ch < GITA_CHAPTER_COUNTS.length ? { ch: ch + 1, v: 1 } : null;
  return { prev, next };
}

export default async function VersePage({ params }: Props) {
  const [found, { content }, lang] = await Promise.all([load(params), getSite(), readerLang()]);
  if (!found) notFound();
  const { bundle, verse } = found;
  const t = copyIn(content.scriptures, lang);
  const ch = bundle.chapter.number;
  const total = bundle.chapter.verseCount;
  const translation = textIn<string>(verse.texts, lang, "translation");
  const words = textIn<WordMeaning[]>(verse.texts, lang, "words");
  const explanation = textIn<string>(verse.texts, lang, "explanation");
  const hasAny = translation.value || words.value || explanation.value;
  const { prev, next } = neighbours(ch, verse.number);
  const label = fmt(t("verseLabel"), { c: ch, v: verse.number });
  const otherLang = (fallback: boolean) => fallback && <p className="mt-1 text-xs text-ink-soft italic">{t("otherLang")}</p>;
  const navBtn = "inline-flex min-h-11 items-center gap-1 rounded-full border border-line px-4 text-sm font-semibold hover:border-ink";

  return (
    <Container className="pt-8 pb-12 sm:pt-12" lang={lang}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Breadcrumbs
          label={t("breadcrumb")}
          items={[
            { name: t("gitaTitle"), href: gitaPath() },
            { name: fmt(t("chapterLabel"), { n: ch }), href: gitaPath(ch) },
            { name: verseRef(ch, verse.number), href: gitaPath(ch, verse.number) },
          ]}
        />
        <LangSwitch lang={lang} label={t("language")} />
      </div>

      <article className="mx-auto max-w-3xl" data-s="scripture.verse">
        <header className="text-center">
          <p className="text-sm font-semibold tracking-wide text-gulal uppercase">{lang === "hi" ? bundle.chapter.titleHi : bundle.chapter.titleEn}</p>
          <h1 className="mt-1 text-[length:clamp(1.6rem,1.3rem+1.5vw,2.4rem)]">{label}</h1>
          <div className="mx-auto mt-4 max-w-xs print:hidden">
            <div className="vv-progress" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={verse.number} aria-label={fmt(t("progress"), { v: verse.number, n: total })}>
              <span style={{ width: `${(verse.number / total) * 100}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-ink-soft">{fmt(t("progress"), { v: verse.number, n: total })}</p>
          </div>
        </header>

        <section className="vv-verse-panel mt-6 px-5 py-8 sm:px-10" aria-label={label}>
          {verse.sanskrit ? (
            <>
              {verse.speaker && <p className="vv-sa mb-3 text-center text-base text-gulal">{verse.speaker}</p>}
              <p className="vv-sa vv-verse-sa whitespace-pre-line" lang="sa">
                {verse.sanskrit}
              </p>
              <h2 className="sr-only">{t("transliteration")}</h2>
              <p className="vv-verse-iast mt-6 whitespace-pre-line" lang="sa-Latn">
                {verse.iast}
              </p>
            </>
          ) : (
            <p className="text-center text-ink-soft">{t("checking")}</p>
          )}
        </section>

        <div className="mt-5 flex justify-center">
          <VerseTools
            refId={verseRef(ch, verse.number)}
            title={`${t("gitaTitle")} ${verseRef(ch, verse.number)}`}
            labels={{ save: t("save"), saved: t("saved"), copyLink: t("copyLink"), copied: t("copied"), share: t("share"), print: t("print") }}
          />
        </div>

        {hasAny ? (
          <div className="mt-10 space-y-10" data-s="scripture.translation">
            {translation.value && (
              <section aria-labelledby="v-translation">
                <h2 id="v-translation" className="text-xl">
                  {t("translationTitle")}
                </h2>
                {otherLang(translation.fallback)}
                <p className="mt-3 text-lg leading-relaxed whitespace-pre-line" lang={translation.fallback ? (lang === "en" ? "hi" : "en") : lang}>
                  {translation.value}
                </p>
              </section>
            )}
            {words.value && (
              <section aria-labelledby="v-words">
                <h2 id="v-words" className="text-xl">
                  {t("wordsTitle")}
                </h2>
                {otherLang(words.fallback)}
                <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                  {words.value.map((w, i) => (
                    <div key={i} className="flex flex-wrap gap-x-2 border-b border-line/70 pb-2">
                      <dt className="vv-sa font-semibold text-shyam" lang="sa">
                        {w.sa}
                      </dt>
                      <dd className="text-ink-soft">{w.meaning}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-xs text-ink-soft">{t("wordsBy")}</p>
              </section>
            )}
            {explanation.value && (
              <section aria-labelledby="v-explanation">
                <h2 id="v-explanation" className="text-xl">
                  {t("explanationTitle")}
                </h2>
                {otherLang(explanation.fallback)}
                <RichText text={explanation.value} className="mt-3 text-[1.05rem]" />
              </section>
            )}
          </div>
        ) : (
          <section className="mt-10 rounded-[var(--radius-card)] border border-dashed border-line p-5 text-center" aria-labelledby="v-coming">
            <h2 id="v-coming" className="text-lg">
              {t("comingTitle")}
            </h2>
            <p className="mt-1 text-ink-soft">{t("comingLine")}</p>
          </section>
        )}

        <nav className="mt-12 flex flex-wrap items-center justify-between gap-3 print:hidden" aria-label={label} data-s="scripture.nav">
          {prev ? (
            <Link href={gitaPath(prev.ch, prev.v)} className={navBtn} rel="prev">
              <ChevronLeft className="size-4" aria-hidden /> {t("prevVerse")} <span className="text-ink-soft">{verseRef(prev.ch, prev.v)}</span>
            </Link>
          ) : (
            <span />
          )}
          <Link href={gitaPath(ch)} className={navBtn}>
            {fmt(t("backToChapter"), { n: ch })}
          </Link>
          {next ? (
            <Link href={gitaPath(next.ch, next.v)} className={navBtn} rel="next">
              {t("nextVerse")} <span className="text-ink-soft">{verseRef(next.ch, next.v)}</span> <ChevronRight className="size-4" aria-hidden />
            </Link>
          ) : (
            <span />
          )}
        </nav>
        <Credit t={t} />
      </article>
    </Container>
  );
}
