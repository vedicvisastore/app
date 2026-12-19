import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { LangSwitch } from "@/components/scripture/lang-switch";
import { Container } from "@/components/ui";
import { fmt } from "@/content/defaults";
import { db } from "@/db";
import { GITA_CHAPTER_COUNTS, gitaPath, segNumber } from "@/lib/scripture";
import { gitaChapter } from "@/server/scripture/reader";
import { getSite } from "@/server/site-config";
import { Breadcrumbs, copyIn, Credit, readerLang, SITE } from "../../_shared";

type Props = { params: Promise<{ chapter: string }> };

async function load(params: Props["params"]) {
  const n = segNumber((await params).chapter, GITA_CHAPTER_COUNTS.length);
  return n ? gitaChapter(db, n) : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [bundle, { content }] = await Promise.all([load(params), getSite()]);
  if (!bundle) return {};
  const c = bundle.chapter;
  const summary = bundle.summary.en;
  return {
    title: `${content.scriptures.gitaTitle} ${fmt(content.scriptures.chapterLabel, { n: c.number })}: ${c.titleEn}`,
    description: summary ? summary.slice(0, 155) : `${c.titleSa} (${c.titleIast}). ${fmt(content.scriptures.versesCount, { n: c.verseCount })}. ${content.scriptures.metaGita}`.slice(0, 160),
    alternates: { canonical: `${SITE}${gitaPath(c.number)}` },
  };
}

export default async function ChapterPage({ params }: Props) {
  const [bundle, { content }, lang] = await Promise.all([load(params), getSite(), readerLang()]);
  if (!bundle) notFound();
  const t = copyIn(content.scriptures, lang);
  const c = bundle.chapter;
  const note = bundle.verses.find((v) => !v.numbered);
  const verses = bundle.verses.filter((v) => v.numbered);
  const summary = bundle.summary[lang] ?? bundle.summary[lang === "en" ? "hi" : "en"];
  const navBtn = "inline-flex min-h-11 items-center gap-1 rounded-full border border-line px-4 text-sm font-semibold hover:border-ink";
  return (
    <Container className="pt-8 pb-12 sm:pt-12" lang={lang}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Breadcrumbs
          label={t("breadcrumb")}
          items={[
            { name: t("libraryTitle"), href: "/scriptures" },
            { name: t("gitaTitle"), href: gitaPath() },
            { name: fmt(t("chapterLabel"), { n: c.number }), href: gitaPath(c.number) },
          ]}
        />
        <LangSwitch lang={lang} label={t("language")} />
      </div>

      <header className="max-w-3xl" data-s="scripture.chapter">
        <p className="text-sm font-semibold tracking-wide text-gulal uppercase">{fmt(t("chapterLabel"), { n: c.number })}</p>
        <h1 className="vv-sa mt-1 text-[length:clamp(1.9rem,1.5rem+2vw,3rem)] leading-tight text-shyam">{c.titleSa}</h1>
        <p className="mt-1 text-lg font-semibold">{lang === "hi" ? c.titleHi : c.titleEn}</p>
        <p className="text-sm text-ink-soft italic">{c.titleIast}</p>
      </header>

      <section className="vv-verse-panel mt-8 max-w-3xl p-5 sm:p-6" aria-labelledby="ch-summary">
        <h2 id="ch-summary" className="text-lg">
          {t("summaryTitle")}
        </h2>
        <p className="mt-2 whitespace-pre-line text-ink-soft">{summary ?? t("summaryComing")}</p>
      </section>

      {note && (
        <section className="mt-8 max-w-3xl" aria-labelledby="ch-note">
          <h2 id="ch-note" className="text-lg">
            {t("noteTitle")}
          </h2>
          <p className="mt-1 text-sm text-ink-soft">{t("noteLine")}</p>
          {note.sanskrit && (
            <p className="vv-sa mt-3 text-xl leading-relaxed whitespace-pre-line text-shyam">
              {note.speaker && <span className="block text-base text-gulal">{note.speaker}</span>}
              {note.sanskrit}
            </p>
          )}
        </section>
      )}

      <section className="mt-10" aria-labelledby="ch-verses">
        <h2 id="ch-verses" className="mb-4 text-xl">
          {t("versesTitle")} <span className="text-base font-normal text-ink-soft">· {fmt(t("versesCount"), { n: c.verseCount })}</span>
        </h2>
        <ol className="flex flex-wrap gap-2.5" data-s="scripture.verses">
          {verses.map((v) => (
            <li key={v.number}>
              <Link
                href={gitaPath(c.number, v.number)}
                className="vv-verse-btn"
                aria-label={fmt(t("verseButton"), { n: v.number })}
                data-done={v.texts[lang].translation ? "" : undefined}
                data-pending={v.sanskrit ? undefined : ""}
              >
                <span>{v.number}</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <nav className="mt-12 flex flex-wrap justify-between gap-3 print:hidden" aria-label={t("allChapters")}>
        {c.number > 1 ? (
          <Link href={gitaPath(c.number - 1)} className={navBtn}>
            <ChevronLeft className="size-4" aria-hidden /> {t("prevChapter")}
          </Link>
        ) : (
          <span />
        )}
        <Link href={gitaPath()} className={navBtn}>
          {t("allChapters")}
        </Link>
        {c.number < bundle.chapterCount ? (
          <Link href={gitaPath(c.number + 1)} className={navBtn}>
            {t("nextChapter")} <ChevronRight className="size-4" aria-hidden />
          </Link>
        ) : (
          <span />
        )}
      </nav>
      <Credit t={t} />
    </Container>
  );
}
