/**
 * Store reads for the scripture reader. One cached bundle per chapter (all its verses + published texts in both
 * languages), so a verse page costs one cache read, never a query per verse. Only published copies of VedicVisa's
 * texts and only verified Sanskrit leave this file. Admin changes go through adminProcedure (clears the cache).
 */
import "server-only";
import { and, asc, count, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { scriptureChapters, scriptures, scriptureSections, scriptureTexts, scriptureVerses } from "@/db/schema";
import { GITA_SLUG, type Lang, type WordMeaning } from "@/lib/scripture";
import { sharedCached } from "../cache";

const MEMORY = 5 * 60_000;

export type LibraryItem = { slug: string; titleEn: string; titleHi: string; titleSa: string; state: "live" | "coming_soon"; chapters: number; verses: number };

export function scriptureLibrary(db: DB): Promise<LibraryItem[]> {
  return sharedCached("scripture:v1:library", { memoryMs: MEMORY }, async () => {
    const rows = await db.select().from(scriptures).orderBy(asc(scriptures.sortOrder));
    const counts = await db
      .select({ scriptureId: scriptureSections.scriptureId, chapters: sql<number>`count(distinct ${scriptureChapters.id})::int`, verses: sql<number>`coalesce(sum(${scriptureChapters.verseCount}), 0)::int` })
      .from(scriptureSections)
      .innerJoin(scriptureChapters, eq(scriptureChapters.sectionId, scriptureSections.id))
      .groupBy(scriptureSections.scriptureId);
    const by = new Map(counts.map((c) => [c.scriptureId, c]));
    return rows.map((s) => ({
      slug: s.slug,
      titleEn: s.titleEn,
      titleHi: s.titleHi,
      titleSa: s.titleSa,
      state: s.state,
      chapters: by.get(s.id)?.chapters ?? 0,
      verses: by.get(s.id)?.verses ?? 0,
    }));
  });
}

export type ChapterCard = {
  number: number;
  titleSa: string;
  titleIast: string;
  titleEn: string;
  titleHi: string;
  verseCount: number;
  /** Verses with a published translation, per language. */
  translated: Record<Lang, number>;
  summary: Partial<Record<Lang, string>>;
};

async function gitaSection(db: DB) {
  const [row] = await db
    .select({ id: scriptureSections.id })
    .from(scriptureSections)
    .innerJoin(scriptures, eq(scriptures.id, scriptureSections.scriptureId))
    .where(and(eq(scriptures.slug, GITA_SLUG), eq(scriptures.state, "live"), eq(scriptureSections.number, 1)));
  return row?.id ?? null;
}

/** The 18 chapter cards (empty list if the Gita isn't imported or isn't live). */
export function gitaChapters(db: DB): Promise<ChapterCard[]> {
  return sharedCached("gita:v1:index", { memoryMs: MEMORY }, async () => {
    const sectionId = await gitaSection(db);
    if (!sectionId) return [];
    const chapters = await db.select().from(scriptureChapters).where(eq(scriptureChapters.sectionId, sectionId)).orderBy(asc(scriptureChapters.number));
    if (!chapters.length) return [];
    const ids = chapters.map((c) => c.id);
    const translated = await db
      .select({ chapterId: scriptureTexts.chapterId, lang: scriptureTexts.lang, n: count() })
      .from(scriptureTexts)
      .where(and(inArray(scriptureTexts.chapterId, ids), eq(scriptureTexts.kind, "translation"), isNotNull(scriptureTexts.verseId), isNotNull(scriptureTexts.publishedAt)))
      .groupBy(scriptureTexts.chapterId, scriptureTexts.lang);
    const summaries = await db
      .select({ chapterId: scriptureTexts.chapterId, lang: scriptureTexts.lang, body: scriptureTexts.publishedBody })
      .from(scriptureTexts)
      .where(and(inArray(scriptureTexts.chapterId, ids), eq(scriptureTexts.kind, "summary"), isNull(scriptureTexts.verseId), isNotNull(scriptureTexts.publishedAt)));
    return chapters.map((c) => ({
      number: c.number,
      titleSa: c.titleSa,
      titleIast: c.titleIast,
      titleEn: c.titleEn,
      titleHi: c.titleHi,
      verseCount: c.verseCount,
      translated: {
        en: translated.find((t) => t.chapterId === c.id && t.lang === "en")?.n ?? 0,
        hi: translated.find((t) => t.chapterId === c.id && t.lang === "hi")?.n ?? 0,
      },
      summary: Object.fromEntries(summaries.filter((s) => s.chapterId === c.id && s.body).map((s) => [s.lang, s.body as string])),
    }));
  });
}

export type PublishedTexts = { translation?: string; words?: WordMeaning[]; explanation?: string };
export type ReaderVerse = {
  id: number;
  number: number;
  numbered: boolean;
  speaker: string | null;
  /** null until a person has checked the Sanskrit against a second source. */
  sanskrit: string | null;
  iast: string | null;
  texts: Record<Lang, PublishedTexts>;
};
export type ChapterBundle = {
  chapter: Omit<ChapterCard, "translated" | "summary"> & { colophon: string | null; sourceUrl: string | null };
  summary: Partial<Record<Lang, string>>;
  /** Unnumbered note first (13.0), then 1…n. */
  verses: ReaderVerse[];
  chapterCount: number;
};

/** Everything a chapter or verse page needs, in one cached bundle. null = no such chapter. */
export function gitaChapter(db: DB, number: number): Promise<ChapterBundle | null> {
  return sharedCached(`gita:v1:ch:${number}`, { memoryMs: MEMORY }, async () => {
    const sectionId = await gitaSection(db);
    if (!sectionId) return null;
    const [c] = await db
      .select()
      .from(scriptureChapters)
      .where(and(eq(scriptureChapters.sectionId, sectionId), eq(scriptureChapters.number, number)));
    if (!c) return null;
    const [{ n: chapterCount }] = await db.select({ n: count() }).from(scriptureChapters).where(eq(scriptureChapters.sectionId, sectionId));
    const verses = await db.select().from(scriptureVerses).where(eq(scriptureVerses.chapterId, c.id)).orderBy(asc(scriptureVerses.number));
    const texts = await db
      .select({ verseId: scriptureTexts.verseId, lang: scriptureTexts.lang, kind: scriptureTexts.kind, body: scriptureTexts.publishedBody, words: scriptureTexts.publishedWords })
      .from(scriptureTexts)
      .where(and(eq(scriptureTexts.chapterId, c.id), isNotNull(scriptureTexts.publishedAt)));
    const byVerse = new Map<number, Record<Lang, PublishedTexts>>();
    const summary: Partial<Record<Lang, string>> = {};
    for (const t of texts) {
      if (t.verseId === null) {
        if (t.kind === "summary" && t.body) summary[t.lang] = t.body;
        continue;
      }
      const entry = byVerse.get(t.verseId) ?? { en: {}, hi: {} };
      if (t.kind === "translation" && t.body) entry[t.lang].translation = t.body;
      if (t.kind === "explanation" && t.body) entry[t.lang].explanation = t.body;
      if (t.kind === "word_meanings" && t.words?.length) entry[t.lang].words = t.words;
      byVerse.set(t.verseId, entry);
    }
    return {
      chapter: {
        number: c.number,
        titleSa: c.titleSa,
        titleIast: c.titleIast,
        titleEn: c.titleEn,
        titleHi: c.titleHi,
        verseCount: c.verseCount,
        colophon: c.colophonSa,
        sourceUrl: c.sourceUrl,
      },
      summary,
      chapterCount,
      verses: verses.map((v) => ({
        id: v.id,
        number: v.number,
        numbered: v.numbered,
        speaker: v.sanskritVerified ? v.speakerSa : null,
        sanskrit: v.sanskritVerified ? v.sanskrit : null,
        iast: v.sanskritVerified ? v.iast : null,
        texts: byVerse.get(v.id) ?? { en: {}, hi: {} },
      })),
    };
  });
}

/** Verse references for the sitemap: only pages with verified Sanskrit (the rest say "being checked"). */
export function gitaSitemapRefs(db: DB): Promise<{ chapter: number; verse: number }[]> {
  return sharedCached("gita:v1:sitemap", { memoryMs: MEMORY }, async () => {
    const sectionId = await gitaSection(db);
    if (!sectionId) return [];
    return db
      .select({ chapter: scriptureChapters.number, verse: scriptureVerses.number })
      .from(scriptureVerses)
      .innerJoin(scriptureChapters, eq(scriptureChapters.id, scriptureVerses.chapterId))
      .where(and(eq(scriptureChapters.sectionId, sectionId), eq(scriptureVerses.numbered, true), eq(scriptureVerses.sanskritVerified, true)))
      .orderBy(asc(scriptureChapters.number), asc(scriptureVerses.number));
  });
}

/** Picks the text in the reader's language, else the other one (with a flag so the page can say so). */
export function textIn<T>(texts: Record<Lang, PublishedTexts>, lang: Lang, key: keyof PublishedTexts): { value: T | undefined; fallback: boolean } {
  const own = texts[lang][key] as T | undefined;
  if (own !== undefined) return { value: own, fallback: false };
  const other = texts[lang === "en" ? "hi" : "en"][key] as T | undefined;
  return { value: other, fallback: other !== undefined };
}
