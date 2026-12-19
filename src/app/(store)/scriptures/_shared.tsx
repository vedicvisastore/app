/** Helpers for the scripture pages (server side): reader language, bilingual copy, breadcrumbs, credit line. */
import { cookies } from "next/headers";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { SiteContent } from "@/content/defaults";
import { LANG_COOKIE, type Lang, langOf } from "@/lib/scripture";

export type ScriptureCopy = SiteContent["scriptures"];
type BaseKey = { [K in keyof ScriptureCopy]: K extends `${string}Hi` ? never : `${K}Hi` extends keyof ScriptureCopy ? K : never }[keyof ScriptureCopy];

export async function readerLang(): Promise<Lang> {
  return langOf((await cookies()).get(LANG_COOKIE)?.value);
}

/** The copy in the reader's language (Hindi key `<key>Hi`), falling back to English when the Hindi is empty. */
export function copyIn(c: ScriptureCopy, lang: Lang) {
  return (key: BaseKey): string => {
    const hi = c[`${key}Hi` as keyof ScriptureCopy];
    return lang === "hi" && hi ? hi : c[key];
  };
}

export const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");

export function Breadcrumbs({ items, label }: { items: { name: string; href: string }[]; label: string }) {
  const ld = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: `${SITE}${it.href}` })),
  };
  return (
    <>
      <nav aria-label={label} className="vv-scripture-crumbs mb-4 text-sm text-ink-soft print:hidden">
        <ol className="flex flex-wrap items-center gap-1">
          {items.map((it, i) => (
            <li key={it.href} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="size-3.5 opacity-60" aria-hidden />}
              {i === items.length - 1 ? (
                <span aria-current="page" className="font-medium text-ink">
                  {it.name}
                </span>
              ) : (
                <Link href={it.href} className="underline-offset-4 hover:underline">
                  {it.name}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
    </>
  );
}

/** Wikisource CC BY-SA 4.0 attribution: required on every page that shows the Sanskrit. */
export function Credit({ t }: { t: (k: BaseKey) => string }) {
  return (
    <p className="vv-scripture-credit mt-10 border-t border-line pt-4 text-xs text-ink-soft">
      {t("credit")}{" "}
      <a href="https://creativecommons.org/licenses/by-sa/4.0/" className="underline underline-offset-2" rel="license noopener" target="_blank">
        {t("licence")}
      </a>
      {" · "}
      <a href="https://sa.wikisource.org/wiki/%E0%A4%AD%E0%A4%97%E0%A4%B5%E0%A4%A6%E0%A5%8D%E0%A4%97%E0%A5%80%E0%A4%A4%E0%A4%BE" className="underline underline-offset-2" rel="noopener" target="_blank">
        sa.wikisource.org
      </a>
    </p>
  );
}
