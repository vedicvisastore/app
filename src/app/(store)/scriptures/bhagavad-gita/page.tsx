import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LangSwitch } from "@/components/scripture/lang-switch";
import { SavedVerses } from "@/components/scripture/saved-verses";
import { Container } from "@/components/ui";
import { fmt } from "@/content/defaults";
import { db } from "@/db";
import { gitaPath } from "@/lib/scripture";
import { gitaChapters } from "@/server/scripture/reader";
import { getSite } from "@/server/site-config";
import { Breadcrumbs, copyIn, Credit, readerLang, SITE } from "../_shared";

export async function generateMetadata(): Promise<Metadata> {
  const { content } = await getSite();
  return { title: content.scriptures.gitaTitle, description: content.scriptures.metaGita, alternates: { canonical: `${SITE}${gitaPath()}` } };
}

export default async function GitaPage() {
  const [{ content }, lang, chapters] = await Promise.all([getSite(), readerLang(), gitaChapters(db)]);
  if (!chapters.length) notFound();
  const t = copyIn(content.scriptures, lang);
  return (
    <Container className="pt-8 pb-12 sm:pt-12" lang={lang}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Breadcrumbs
          label={t("breadcrumb")}
          items={[
            { name: content.nav.tabHome, href: "/" },
            { name: t("libraryTitle"), href: "/scriptures" },
            { name: t("gitaTitle"), href: gitaPath() },
          ]}
        />
        <LangSwitch lang={lang} label={t("language")} />
      </div>

      <header className="grid gap-6 lg:grid-cols-12" data-s="scripture.gita">
        <div className="lg:col-span-7">
          <p className="vv-sa text-xl text-gulal">{content.scriptures.gitaKicker}</p>
          <h1 className="mt-1 text-[length:var(--text-display-s)]">{t("gitaTitle")}</h1>
          <p className="lead mt-4 max-w-[38rem] text-ink-soft">{t("gitaIntro")}</p>
          <SavedVerses title={t("savedTitle")} continueLabel={t("continueReading")} />
        </div>
      </header>

      <section className="mt-12" aria-labelledby="gita-chapters">
        <h2 id="gita-chapters" className="mb-6 text-[length:clamp(1.6rem,1.5vw+1rem,2.25rem)]">
          {t("chaptersTitle")}
        </h2>
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-s="scripture.chapters">
          {chapters.map((c, i) => {
            const done = c.translated[lang];
            return (
              <li key={c.number}>
                <Link href={gitaPath(c.number)} className="vv-leaf vv-leaf-in h-full" style={{ "--i": i } as React.CSSProperties}>
                  <p className="text-xs font-semibold tracking-wide text-gulal uppercase">{fmt(t("chapterLabel"), { n: c.number })}</p>
                  <p className="vv-sa mt-1 text-xl leading-snug text-shyam">{c.titleSa}</p>
                  <p className="mt-0.5 font-semibold">{lang === "hi" ? c.titleHi : c.titleEn}</p>
                  <p className="mt-2 text-sm text-ink-soft">
                    {fmt(t("versesCount"), { n: c.verseCount })}
                    {done > 0 && <> · {fmt(t("translatedCount"), { n: done })}</>}
                  </p>
                </Link>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="mt-14 max-w-[42rem]" aria-labelledby="gita-about">
        <h2 id="gita-about" className="text-xl">
          {t("aboutTitle")}
        </h2>
        <p className="mt-3 text-ink-soft">{t("aboutText")}</p>
      </section>
      <Credit t={t} />
    </Container>
  );
}
