/** Saved verses for logged-in readers. Guests keep theirs in localStorage (components/scripture/bookmark.tsx). */
import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { scriptureBookmarks, scriptureChapters, scriptures, scriptureSections, scriptureVerses } from "@/db/schema";
import { GITA_SLUG } from "@/lib/scripture";

export const MAX_BOOKMARKS = 500;

/** The reader's saved Gita verses as "chapter.verse" references, in reading order. */
export async function listBookmarks(db: DB, userId: number) {
  const rows = await db
    .select({ chapter: scriptureChapters.number, verse: scriptureVerses.number })
    .from(scriptureBookmarks)
    .innerJoin(scriptureVerses, eq(scriptureVerses.id, scriptureBookmarks.verseId))
    .innerJoin(scriptureChapters, eq(scriptureChapters.id, scriptureVerses.chapterId))
    .innerJoin(scriptureSections, eq(scriptureSections.id, scriptureChapters.sectionId))
    .innerJoin(scriptures, eq(scriptures.id, scriptureSections.scriptureId))
    .where(and(eq(scriptureBookmarks.userId, userId), eq(scriptures.slug, GITA_SLUG)))
    .orderBy(asc(scriptureChapters.number), asc(scriptureVerses.number));
  return rows.map((r) => `${r.chapter}.${r.verse}`);
}

async function verseIds(db: DB, refs: { chapter: number; verse: number }[]) {
  if (!refs.length) return [];
  const chapters = [...new Set(refs.map((r) => r.chapter))];
  const rows = await db
    .select({ id: scriptureVerses.id, chapter: scriptureChapters.number, verse: scriptureVerses.number })
    .from(scriptureVerses)
    .innerJoin(scriptureChapters, eq(scriptureChapters.id, scriptureVerses.chapterId))
    .innerJoin(scriptureSections, eq(scriptureSections.id, scriptureChapters.sectionId))
    .innerJoin(scriptures, eq(scriptures.id, scriptureSections.scriptureId))
    .where(and(eq(scriptures.slug, GITA_SLUG), inArray(scriptureChapters.number, chapters)));
  const want = new Set(refs.map((r) => `${r.chapter}.${r.verse}`));
  return rows.filter((r) => want.has(`${r.chapter}.${r.verse}`)).map((r) => r.id);
}

export async function setBookmark(db: DB, userId: number, ref: { chapter: number; verse: number }, saved: boolean) {
  const [id] = await verseIds(db, [ref]);
  if (!id) return false;
  if (saved) await db.insert(scriptureBookmarks).values({ userId, verseId: id }).onConflictDoNothing();
  else await db.delete(scriptureBookmarks).where(and(eq(scriptureBookmarks.userId, userId), eq(scriptureBookmarks.verseId, id)));
  return true;
}

/** After logging in: adds the verses saved on this device (capped). */
export async function mergeBookmarks(db: DB, userId: number, refs: { chapter: number; verse: number }[]) {
  const ids = await verseIds(db, refs.slice(0, MAX_BOOKMARKS));
  if (ids.length) await db.insert(scriptureBookmarks).values(ids.map((verseId) => ({ userId, verseId }))).onConflictDoNothing();
  return listBookmarks(db, userId);
}
