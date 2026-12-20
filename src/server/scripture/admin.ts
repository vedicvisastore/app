/**
 * Admin → Scriptures: progress, verse editor data and every change to scripture rows. Status changes for
 * VedicVisa's texts happen only in `changeTexts` (rules in src/lib/scripture-review.ts); every change writes a
 * scripture_history row. Callers are admin-only procedures, which clear the store cache after each change.
 */
import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { scriptureChapters, scriptureHistory, scriptures, scriptureSections, scriptureTexts, scriptureVerses, users } from "@/db/schema";
import { toIast, unknownDevanagari } from "@/lib/iast";
import { GITA_SLUG, type Lang, type TextKind, type TextStatus, type WordMeaning } from "@/lib/scripture";
import { applyTextAction, type TextAction, type TextState } from "@/lib/scripture-review";

export class ScriptureError extends Error {}

/** Postgres unique_violation (23505), also when the driver wraps it. */
function isUniqueViolation(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x && i < 4; x = (x as { cause?: unknown }).cause, i++) {
    if ((x as { code?: string }).code === "23505") return true;
  }
  return false;
}

type StatusCounts = Record<TextStatus, number>;
const zero = (): StatusCounts => ({ draft: 0, needs_review: 0, approved: 0, published: 0 });

async function gitaSectionId(db: DB) {
  const [row] = await db
    .select({ id: scriptureSections.id })
    .from(scriptureSections)
    .innerJoin(scriptures, eq(scriptures.id, scriptureSections.scriptureId))
    .where(and(eq(scriptures.slug, GITA_SLUG), eq(scriptureSections.number, 1)));
  return row?.id ?? null;
}

async function chapterRow(db: DB, number: number) {
  const sectionId = await gitaSectionId(db);
  if (!sectionId) throw new ScriptureError("The Gita isn't imported yet. Run scripts/import-gita.ts.");
  const [c] = await db.select().from(scriptureChapters).where(and(eq(scriptureChapters.sectionId, sectionId), eq(scriptureChapters.number, number)));
  if (!c) throw new ScriptureError("No such chapter.");
  return c;
}

/** Admin → Scriptures overview: one row per chapter. */
export async function gitaProgress(db: DB) {
  const sectionId = await gitaSectionId(db);
  if (!sectionId) return { imported: false as const, chapters: [], needsReview: [] };
  const chapters = await db.select().from(scriptureChapters).where(eq(scriptureChapters.sectionId, sectionId)).orderBy(asc(scriptureChapters.number));
  const ids = chapters.map((c) => c.id);
  const verified = await db
    .select({ chapterId: scriptureVerses.chapterId, n: sql<number>`count(*) filter (where ${scriptureVerses.sanskritVerified})::int` })
    .from(scriptureVerses)
    .where(and(inArray(scriptureVerses.chapterId, ids), eq(scriptureVerses.numbered, true)))
    .groupBy(scriptureVerses.chapterId);
  const texts = await db
    .select({ chapterId: scriptureTexts.chapterId, lang: scriptureTexts.lang, status: scriptureTexts.status, n: sql<number>`count(*)::int` })
    .from(scriptureTexts)
    .where(and(inArray(scriptureTexts.chapterId, ids), eq(scriptureTexts.kind, "translation"), sql`${scriptureTexts.verseId} is not null`))
    .groupBy(scriptureTexts.chapterId, scriptureTexts.lang, scriptureTexts.status);
  const needsReview = await db
    .select({ chapter: scriptureChapters.number, verse: scriptureVerses.number, lang: scriptureTexts.lang, kind: scriptureTexts.kind, updatedAt: scriptureTexts.updatedAt })
    .from(scriptureTexts)
    .innerJoin(scriptureChapters, eq(scriptureChapters.id, scriptureTexts.chapterId))
    .leftJoin(scriptureVerses, eq(scriptureVerses.id, scriptureTexts.verseId))
    .where(and(inArray(scriptureTexts.chapterId, ids), eq(scriptureTexts.status, "needs_review")))
    .orderBy(asc(scriptureChapters.number), asc(scriptureVerses.number))
    .limit(300);
  return {
    imported: true as const,
    chapters: chapters.map((c) => {
      const t: Record<Lang, StatusCounts> = { en: zero(), hi: zero() };
      for (const r of texts) if (r.chapterId === c.id) t[r.lang][r.status] += r.n;
      return {
        number: c.number,
        titleSa: c.titleSa,
        titleEn: c.titleEn,
        verseCount: c.verseCount,
        verified: verified.find((v) => v.chapterId === c.id)?.n ?? 0,
        translations: t,
      };
    }),
    needsReview,
  };
}

type TextRow = typeof scriptureTexts.$inferSelect;
const pickText = (t: TextRow) => ({
  id: t.id,
  lang: t.lang,
  kind: t.kind,
  body: t.body,
  words: t.words,
  status: t.status,
  publishedBody: t.publishedBody,
  publishedWords: t.publishedWords,
  publishedAt: t.publishedAt,
  sourceNote: t.sourceNote,
  updatedAt: t.updatedAt,
});

/** Admin chapter page: every verse with its Sanskrit check and text states, plus the chapter summaries. */
export async function gitaChapterAdmin(db: DB, number: number) {
  const c = await chapterRow(db, number);
  const verses = await db.select().from(scriptureVerses).where(eq(scriptureVerses.chapterId, c.id)).orderBy(asc(scriptureVerses.number));
  const texts = await db.select().from(scriptureTexts).where(eq(scriptureTexts.chapterId, c.id));
  return {
    chapter: { number: c.number, titleSa: c.titleSa, titleIast: c.titleIast, titleEn: c.titleEn, titleHi: c.titleHi, verseCount: c.verseCount },
    summaries: texts.filter((t) => t.verseId === null && t.kind === "summary").map(pickText),
    verses: verses.map((v) => ({
      number: v.number,
      numbered: v.numbered,
      firstLine: v.sanskrit.split("\n")[0],
      verified: v.sanskritVerified,
      texts: texts.filter((t) => t.verseId === v.id).map((t) => ({ lang: t.lang, kind: t.kind, status: t.status, live: !!t.publishedAt })),
    })),
  };
}

/** Admin verse editor. */
export async function gitaVerseAdmin(db: DB, chapter: number, verse: number) {
  const c = await chapterRow(db, chapter);
  const [v] = await db.select().from(scriptureVerses).where(and(eq(scriptureVerses.chapterId, c.id), eq(scriptureVerses.number, verse)));
  if (!v) throw new ScriptureError("No such verse.");
  const [texts, history, [prev], [next], verifier] = await Promise.all([
    db.select().from(scriptureTexts).where(eq(scriptureTexts.verseId, v.id)),
    db
      .select({ id: scriptureHistory.id, action: scriptureHistory.action, reason: scriptureHistory.reason, before: scriptureHistory.before, after: scriptureHistory.after, at: scriptureHistory.createdAt, by: users.email, textId: scriptureHistory.textId })
      .from(scriptureHistory)
      .leftJoin(users, eq(users.id, scriptureHistory.userId))
      .where(eq(scriptureHistory.verseId, v.id))
      .orderBy(desc(scriptureHistory.createdAt), desc(scriptureHistory.id))
      .limit(40),
    db.select({ n: scriptureVerses.number }).from(scriptureVerses).where(and(eq(scriptureVerses.chapterId, c.id), lt(scriptureVerses.number, v.number))).orderBy(desc(scriptureVerses.number)).limit(1),
    db.select({ n: scriptureVerses.number }).from(scriptureVerses).where(and(eq(scriptureVerses.chapterId, c.id), gt(scriptureVerses.number, v.number))).orderBy(asc(scriptureVerses.number)).limit(1),
    v.verifiedBy ? db.select({ email: users.email }).from(users).where(eq(users.id, v.verifiedBy)) : Promise.resolve([]),
  ]);
  const kindOf = new Map(texts.map((t) => [t.id, `${t.lang}:${t.kind}`]));
  return {
    chapter: { number: c.number, titleSa: c.titleSa, titleEn: c.titleEn, verseCount: c.verseCount, sourceUrl: c.sourceUrl },
    verse: {
      id: v.id,
      number: v.number,
      numbered: v.numbered,
      speaker: v.speakerSa,
      sanskrit: v.sanskrit,
      iast: v.iast,
      verified: v.sanskritVerified,
      verifiedAt: v.verifiedAt,
      verifiedBy: verifier[0]?.email ?? null,
      checkNote: v.checkNote,
      source: v.source,
      sourceRevision: v.sourceRevision,
    },
    texts: texts.map(pickText),
    history: history.map((h) => ({ ...h, text: h.textId ? (kindOf.get(h.textId) ?? null) : null })),
    prev: prev?.n ?? null,
    next: next?.n ?? null,
  };
}

export type TextInput = { kind: TextKind; body: string; words: WordMeaning[] };

/**
 * Applies one review action to several texts of one verse (or one chapter's summary) in one language.
 * Texts with nothing written are skipped for Review/Approve/Publish. Returns how many changed.
 */
export async function changeTexts(
  db: DB,
  userId: number,
  input: { chapter: number; verse: number | null; lang: Lang; action: TextAction; items: TextInput[] },
) {
  const c = await chapterRow(db, input.chapter);
  let verseId: number | null = null;
  if (input.verse !== null) {
    const [v] = await db.select({ id: scriptureVerses.id }).from(scriptureVerses).where(and(eq(scriptureVerses.chapterId, c.id), eq(scriptureVerses.number, input.verse)));
    if (!v) throw new ScriptureError("No such verse.");
    verseId = v.id;
  }
  for (const it of input.items) {
    if (verseId === null && it.kind !== "summary") throw new ScriptureError("Chapters only have a summary.");
    if (verseId !== null && it.kind === "summary") throw new ScriptureError("Verses don't have a summary.");
  }
  const now = new Date();
  let changed = 0;
  const skipped: string[] = [];
  await db
    .transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(scriptureTexts)
      .where(and(eq(scriptureTexts.chapterId, c.id), verseId === null ? isNull(scriptureTexts.verseId) : eq(scriptureTexts.verseId, verseId), eq(scriptureTexts.lang, input.lang)))
      .for("update");
    for (const it of input.items) {
      const row = existing.find((t) => t.kind === it.kind) ?? null;
      const state: TextState | null = row
        ? { body: row.body, words: row.words, status: row.status, publishedBody: row.publishedBody, publishedWords: row.publishedWords, publishedAt: row.publishedAt }
        : null;
      const r = applyTextAction(state, { body: it.body, words: it.words }, input.action, now);
      if (r === null) continue;
      if ("error" in r) {
        // Nothing written in this one: leave it alone (the others still move).
        if (r.error === "Write something first.") {
          skipped.push(it.kind);
          continue;
        }
        throw new ScriptureError(r.error);
      }
      const n = r.next;
      const reviewed = input.action === "approve" || input.action === "publish";
      const values = {
        body: n.body,
        words: n.words,
        status: n.status,
        publishedBody: n.publishedBody,
        publishedWords: n.publishedWords,
        publishedAt: n.publishedAt,
        updatedAt: now,
        ...(reviewed ? { reviewerId: userId, approvedAt: now } : {}),
      };
      let id: number;
      if (row) {
        await tx.update(scriptureTexts).set(values).where(eq(scriptureTexts.id, row.id));
        id = row.id;
      } else {
        const [ins] = await tx
          .insert(scriptureTexts)
          .values({ chapterId: c.id, verseId, lang: input.lang, kind: it.kind, authorId: userId, ...values })
          .returning({ id: scriptureTexts.id });
        id = ins.id;
      }
      await tx.insert(scriptureHistory).values({
        chapterId: c.id,
        verseId,
        textId: id,
        action: input.action,
        before: state ? { body: state.body, words: state.words, status: state.status } : null,
        after: { body: n.body, words: n.words, status: n.status },
        userId,
      });
      changed++;
    }
  })
    .catch((e: unknown) => {
      // Two people saving the same new text at once: the second insert hits the unique index.
      if (isUniqueViolation(e)) throw new ScriptureError("Someone saved this text at the same moment. Reload the page and try again.");
      throw e;
    });
  return { changed, skipped };
}

/** Fixes the Sanskrit (a reason is required; the verse must be checked again afterwards). */
export async function editSanskrit(db: DB, userId: number, input: { chapter: number; verse: number; sanskrit: string; speaker: string | null; reason: string }) {
  const c = await chapterRow(db, input.chapter);
  const [v] = await db.select().from(scriptureVerses).where(and(eq(scriptureVerses.chapterId, c.id), eq(scriptureVerses.number, input.verse)));
  if (!v) throw new ScriptureError("No such verse.");
  const sanskrit = input.sanskrit
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  if (!sanskrit.endsWith("॥")) throw new ScriptureError("The verse should end with ॥ (double danda).");
  const bad = unknownDevanagari(sanskrit);
  if (bad.length) throw new ScriptureError(`These characters can't be transliterated: ${bad.join(" ")}`);
  if (/[0-9०-९]/.test(sanskrit)) throw new ScriptureError("Leave the verse number out of the text.");
  const speaker = input.speaker?.trim() || null;
  if (sanskrit === v.sanskrit && speaker === v.speakerSa) return { changed: false };
  await db.transaction(async (tx) => {
    await tx
      .update(scriptureVerses)
      .set({ sanskrit, iast: toIast(sanskrit), speakerSa: speaker, sanskritVerified: false, verifiedAt: null, verifiedBy: null, source: "vedicvisa-edit", updatedAt: new Date() })
      .where(eq(scriptureVerses.id, v.id));
    await tx.insert(scriptureHistory).values({
      chapterId: c.id,
      verseId: v.id,
      action: "sanskrit_edit",
      before: { sanskrit: v.sanskrit, speaker: v.speakerSa },
      after: { sanskrit, speaker },
      reason: input.reason,
      userId,
    });
  });
  return { changed: true };
}

/** Ticks or unticks "checked against a second source". */
export async function setVerified(db: DB, userId: number, input: { chapter: number; verse: number; verified: boolean; note: string | null }) {
  const c = await chapterRow(db, input.chapter);
  const [v] = await db.select().from(scriptureVerses).where(and(eq(scriptureVerses.chapterId, c.id), eq(scriptureVerses.number, input.verse)));
  if (!v) throw new ScriptureError("No such verse.");
  const note = input.note?.trim() || null;
  await db.transaction(async (tx) => {
    await tx
      .update(scriptureVerses)
      .set({ sanskritVerified: input.verified, verifiedAt: input.verified ? new Date() : null, verifiedBy: input.verified ? userId : null, checkNote: note, updatedAt: new Date() })
      .where(eq(scriptureVerses.id, v.id));
    await tx.insert(scriptureHistory).values({
      chapterId: c.id,
      verseId: v.id,
      action: input.verified ? "verify" : "unverify",
      before: { verified: v.sanskritVerified, note: v.checkNote },
      after: { verified: input.verified, note },
      userId,
    });
  });
}

/** Marks every not-yet-verified numbered verse of a chapter as checked (owner confirms they checked all). */
export async function verifyChapter(db: DB, userId: number, input: { chapter: number; note: string }) {
  const c = await chapterRow(db, input.chapter);
  const rows = await db
    .select({ id: scriptureVerses.id })
    .from(scriptureVerses)
    .where(and(eq(scriptureVerses.chapterId, c.id), eq(scriptureVerses.sanskritVerified, false), eq(scriptureVerses.numbered, true)));
  if (!rows.length) return { count: 0 };
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(scriptureVerses).set({ sanskritVerified: true, verifiedAt: now, verifiedBy: userId, updatedAt: now }).where(inArray(scriptureVerses.id, rows.map((r) => r.id)));
    await tx.insert(scriptureHistory).values(rows.map((r) => ({ chapterId: c.id, verseId: r.id, action: "verify", after: { verified: true }, reason: input.note, userId })));
  });
  return { count: rows.length };
}

/** Publishes every Approved text in a chapter (the batch step of the review workflow). */
export async function publishApproved(db: DB, userId: number, chapter: number) {
  const c = await chapterRow(db, chapter);
  const rows = await db.select().from(scriptureTexts).where(and(eq(scriptureTexts.chapterId, c.id), eq(scriptureTexts.status, "approved")));
  const now = new Date();
  let count = 0;
  await db.transaction(async (tx) => {
    for (const t of rows) {
      // Same rules as a single publish (applyTextAction is the only place a status is decided).
      const r = applyTextAction(
        { body: t.body, words: t.words, status: t.status, publishedBody: t.publishedBody, publishedWords: t.publishedWords, publishedAt: t.publishedAt },
        { body: t.body, words: t.words },
        "publish",
        now,
      );
      if (!r || "error" in r) continue;
      const n = r.next;
      await tx
        .update(scriptureTexts)
        .set({ status: n.status, publishedBody: n.publishedBody, publishedWords: n.publishedWords, publishedAt: n.publishedAt, reviewerId: userId, updatedAt: now })
        .where(eq(scriptureTexts.id, t.id));
      await tx.insert(scriptureHistory).values({ chapterId: c.id, verseId: t.verseId, textId: t.id, action: "publish", before: { status: "approved" }, after: { status: "published" }, reason: "Published with the chapter batch", userId });
      count++;
    }
  });
  return { count };
}
