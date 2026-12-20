import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LangSwitch } from "@/components/scripture/lang-switch";
import { Container } from "@/components/ui";
import { fmt } from "@/content/defaults";
import { db } from "@/db";
import { GITA_SLUG, gitaPath } from "@/lib/scripture";
import { scriptureLibrary } from "@/server/scripture/reader";
import { getSite } from "@/server/site-config";
import { Breadcrumbs, copyIn, Credit, readerLang, SITE } from "./_shared";

export async function generateMetadata(): Promise<Metadata> {
  const { content } = await getSite();
  return { title: content.scriptures.libraryTitle, description: content.scriptures.metaLibrary, alternates: { canonical: `${SITE}/scriptures` } };
}

export default async function ScripturesPage() {
  const [{ content }, lang, library] = await Promise.all([getSite(), readerLang(), scriptureLibrary(db)]);
  const t = copyIn(content.scriptures, lang);
  const gita = library.find((s) => s.slug === GITA_SLUG && s.state === "live");
  const soon = library.filter((s) => s.state === "coming_soon");
  return (
    <Container className="pt-8 pb-12 sm:pt-12" lang={lang}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <Breadcrumbs label={t("breadcrumb")} items={[{ name: content.nav.tabHome, href: "/" }, { name: t("libraryTitle"), href: "/scriptures" }]} />
        <LangSwitch lang={lang} label={t("language")} />
      </div>
      <header className="max-w-2xl" data-s="scripture.library">
        <p className="vv-sa text-lg text-gulal">{content.scriptures.libraryKicker}</p>
        <h1 className="mt-1 text-[length:var(--text-display-s)]">{t("libraryTitle")}</h1>
        <p className="lead mt-3 text-ink-soft">{t("libraryLede")}</p>
      </header>

      <ul className="mt-10 grid gap-5 md:grid-cols-2">
        {gita && (
          <li>
            <Link href={gitaPath()} className="vv-leaf vv-leaf-in group h-full !p-6 !pl-12" data-s="scripture.card">
              <p className="vv-sa text-2xl text-shyam">{gita.titleSa}</p>
              <h2 className="mt-1 text-2xl">{lang === "hi" ? gita.titleHi : gita.titleEn}</h2>
              <p className="mt-2 text-ink-soft">{fmt(t("gitaCardLine"), { verses: gita.verses, chapters: gita.chapters })}</p>
              <span className="mt-5 inline-flex min-h-11 items-center gap-2 font-semibold text-royal">
                {t("readButton")}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden />
              </span>
            </Link>
          </li>
        )}
        {soon.map((s, i) => (
          <li key={s.slug}>
            <div className="vv-leaf vv-leaf-in h-full !p-6 !pl-12 opacity-95" style={{ "--i": i + 1 } as React.CSSProperties} data-s="scripture.card">
              <span className="inline-block rounded-full bg-gulal-soft px-3 py-1 text-xs font-semibold text-gulal">{t("comingSoon")}</span>
              <p className="vv-sa mt-3 text-2xl text-shyam">{s.titleSa}</p>
              <h2 className="mt-1 text-2xl">{lang === "hi" ? s.titleHi : s.titleEn}</h2>
              <p className="mt-2 text-ink-soft">{t("bhagavatamLine")}</p>
              {gita && (
                <Link href={gitaPath()} className="mt-5 inline-flex min-h-11 items-center gap-2 font-semibold text-royal underline-offset-4 hover:underline">
                  {t("meanwhile")}
                  <ArrowRight className="size-4" aria-hidden />
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
      {gita && <Credit t={t} />}
    </Container>
  );
}
