/**
 * Loads the Bhagavad Gita's Sanskrit text into the database from data/scripture/bhagavad-gita.sa.json.
 *
 *   npx tsx scripts/import-gita.ts [--with-samples] [--dry-run]
 *
 * Uses DATABASE_URL, or the local PGlite files (PGLITE_DIR, default ~/.vedicvisa/pglite; stop `npm run dev`
 * first). Safe to run again: missing rows are added; a verse whose Sanskrit changed in the file is updated only
 * while it is not yet verified (verified verses are reported and left alone). IAST is generated here.
 * --with-samples also loads data/scripture/samples/*.draft.json (VedicVisa's draft texts, status Needs Review,
 * never published by this script).
 * Never imported by src/ (the data file must not end up in the Worker bundle).
 */
import { readdirSync, readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import type { DB } from "../src/db/connect";
import { scriptureChapters, scriptureHistory, scriptures, scriptureSections, scriptureTexts, scriptureVerses } from "../src/db/schema";
import { toIast, unknownDevanagari } from "../src/lib/iast";
import { GITA_CHAPTER_COUNTS, GITA_CHAPTERS, GITA_SLUG, GITA_TOTAL, type Lang, type WordMeaning } from "../src/lib/scripture";

export type GitaData = {
  about: Record<string, string>;
  chapters: {
    number: number;
    sourceUrl: string;
    revisionId: number;
    colophon: string | null;
    verses: { number: number; speaker: string | null; text: string }[];
  }[];
  notes: { chapter: number; number: number; numbered: boolean; speaker: string | null; text: string; note: string }[];
};

export type SampleFile = {
  sourceNote: string;
  verses: { chapter: number; verse: number; en?: SampleLang; hi?: SampleLang }[];
};
type SampleLang = { translation?: string; words?: WordMeaning[]; explanation?: string };

export const GITA_DATA_PATH = "data/scripture/bhagavad-gita.sa.json";
export const SOURCE_NOTE =
  "Sanskrit text: Sanskrit Wikisource (sa.wikisource.org/wiki/भगवद्गीता), CC BY-SA 4.0. Transliteration, word meanings, translation and explanation: VedicVisa.";

/** Problems with the data file (empty = fine): counts, numbering, duplicates, unknown characters. */
export function validateGitaData(d: GitaData): string[] {
  const problems: string[] = [];
  if (d.chapters.length !== 18) problems.push(`${d.chapters.length} chapters, expected 18`);
  let total = 0;
  const seen = new Set<string>();
  d.chapters.forEach((ch, i) => {
    if (ch.number !== i + 1) problems.push(`Chapter at position ${i + 1} is numbered ${ch.number}`);
    const expected = GITA_CHAPTER_COUNTS[i];
    if (ch.verses.length !== expected) problems.push(`Chapter ${ch.number}: ${ch.verses.length} verses, expected ${expected}`);
    ch.verses.forEach((v, j) => {
      const key = `${ch.number}.${v.number}`;
      if (seen.has(key)) problems.push(`Duplicate verse ${key}`);
      seen.add(key);
      if (v.number !== j + 1) problems.push(`Chapter ${ch.number}: verse ${j + 1} is numbered ${v.number}`);
      if (!v.text.trim() || !v.text.trim().endsWith("॥")) problems.push(`${key}: empty or doesn't end with ॥`);
      if (/[0-9०-९]/.test(v.text)) problems.push(`${key}: still has a number in it`);
      const bad = unknownDevanagari(v.text);
      if (bad.length) problems.push(`${key}: unknown characters ${bad.join(" ")}`);
    });
    total += ch.verses.length;
  });
  if (total !== GITA_TOTAL) problems.push(`${total} verses, expected ${GITA_TOTAL}`);
  for (const n of d.notes) if (n.numbered || n.number !== 0) problems.push(`Note ${n.chapter}.${n.number} must be unnumbered (number 0)`);
  return problems;
}

type Report = { added: number; updated: number; skippedVerified: string[]; unchanged: number; samples: number };

export async function importGita(db: DB, data: GitaData, opts: { samples?: SampleFile[]; dryRun?: boolean } = {}): Promise<Report> {
  const problems = validateGitaData(data);
  if (problems.length) throw new Error(`Data file problems:\n- ${problems.join("\n- ")}`);
  const report: Report = { added: 0, updated: 0, skippedVerified: [], unchanged: 0, samples: 0 };

  await db.transaction(async (tx) => {
    await tx
      .insert(scriptures)
      .values([
        { slug: GITA_SLUG, titleEn: "Bhagavad Gita", titleHi: "श्रीमद्भगवद्गीता", titleSa: "श्रीमद्भगवद्गीता", state: "live", sortOrder: 1, sourceNote: SOURCE_NOTE },
        { slug: "srimad-bhagavatam", titleEn: "Srimad Bhagavatam", titleHi: "श्रीमद्भागवत महापुराण", titleSa: "श्रीमद्भागवतम्", state: "coming_soon", sortOrder: 2 },
      ])
      .onConflictDoNothing();
    const [gita] = await tx.select().from(scriptures).where(eq(scriptures.slug, GITA_SLUG));
    await tx.insert(scriptureSections).values({ scriptureId: gita.id, number: 1, titleEn: "Bhagavad Gita" }).onConflictDoNothing();
    const [section] = await tx
      .select()
      .from(scriptureSections)
      .where(and(eq(scriptureSections.scriptureId, gita.id), eq(scriptureSections.number, 1)));

    for (const ch of data.chapters) {
      const meta = GITA_CHAPTERS[ch.number - 1];
      const values = {
        sectionId: section.id,
        number: ch.number,
        titleSa: meta.sa,
        titleIast: meta.iast,
        titleEn: meta.en,
        titleHi: meta.hi,
        verseCount: ch.verses.length,
        colophonSa: ch.colophon,
        sourceUrl: ch.sourceUrl,
        sourceRevision: ch.revisionId,
      };
      const [chapter] = await tx
        .insert(scriptureChapters)
        .values(values)
        .onConflictDoUpdate({ target: [scriptureChapters.sectionId, scriptureChapters.number], set: values })
        .returning();

      const rows = [
        ...data.notes
          .filter((n) => n.chapter === ch.number)
          .map((n) => ({ number: n.number, numbered: false, speaker: n.speaker, text: n.text, revision: null as number | null, checkNote: n.note })),
        ...ch.verses.map((v) => ({ number: v.number, numbered: true, speaker: v.speaker, text: v.text, revision: ch.revisionId, checkNote: null as string | null })),
      ];
      const existing = new Map(
        (await tx.select().from(scriptureVerses).where(eq(scriptureVerses.chapterId, chapter.id))).map((v) => [v.number, v]),
      );
      for (const r of rows) {
        const old = existing.get(r.number);
        if (!old) {
          const [row] = await tx
            .insert(scriptureVerses)
            .values({
              chapterId: chapter.id,
              number: r.number,
              numbered: r.numbered,
              speakerSa: r.speaker,
              sanskrit: r.text,
              iast: toIast(r.text),
              sourceRevision: r.revision,
              source: r.revision ? "wikisource-sa" : "vedicvisa",
              checkNote: r.checkNote,
            })
            .returning({ id: scriptureVerses.id });
          await tx.insert(scriptureHistory).values({ chapterId: chapter.id, verseId: row.id, action: "import", after: { sanskrit: r.text }, reason: "Imported from the data file" });
          report.added++;
        } else if (old.sanskrit !== r.text || old.speakerSa !== r.speaker) {
          if (old.sanskritVerified) {
            report.skippedVerified.push(`${ch.number}.${r.number}`);
            continue;
          }
          await tx
            .update(scriptureVerses)
            .set({ sanskrit: r.text, iast: toIast(r.text), speakerSa: r.speaker, sourceRevision: r.revision, updatedAt: new Date() })
            .where(eq(scriptureVerses.id, old.id));
          await tx.insert(scriptureHistory).values({
            chapterId: chapter.id,
            verseId: old.id,
            action: "import",
            before: { sanskrit: old.sanskrit },
            after: { sanskrit: r.text },
            reason: "Re-imported: text changed in the data file",
          });
          report.updated++;
        } else report.unchanged++;
      }
    }

    for (const file of opts.samples ?? []) {
      for (const s of file.verses) {
        const [v] = await tx
          .select({ id: scriptureVerses.id, chapterId: scriptureVerses.chapterId })
          .from(scriptureVerses)
          .innerJoin(scriptureChapters, eq(scriptureChapters.id, scriptureVerses.chapterId))
          .where(and(eq(scriptureChapters.sectionId, section.id), eq(scriptureChapters.number, s.chapter), eq(scriptureVerses.number, s.verse)));
        if (!v) throw new Error(`Sample for ${s.chapter}.${s.verse}: verse not found`);
        for (const lang of ["en", "hi"] as Lang[]) {
          const t = s[lang];
          if (!t) continue;
          const items = [
            { kind: "translation" as const, body: t.translation ?? "", words: [] as WordMeaning[] },
            { kind: "word_meanings" as const, body: "", words: t.words ?? [] },
            { kind: "explanation" as const, body: t.explanation ?? "", words: [] as WordMeaning[] },
          ].filter((x) => x.body || x.words.length);
          for (const it of items) {
            // Never overwrite something the owner has already worked on.
            const [had] = await tx
              .select({ id: scriptureTexts.id })
              .from(scriptureTexts)
              .where(and(eq(scriptureTexts.verseId, v.id), eq(scriptureTexts.lang, lang), eq(scriptureTexts.kind, it.kind)));
            if (had) continue;
            const [row] = await tx
              .insert(scriptureTexts)
              .values({ chapterId: v.chapterId, verseId: v.id, lang, kind: it.kind, body: it.body, words: it.words, status: "needs_review", sourceNote: file.sourceNote })
              .returning({ id: scriptureTexts.id });
            await tx.insert(scriptureHistory).values({
              chapterId: v.chapterId,
              verseId: v.id,
              textId: row.id,
              action: "save",
              after: { body: it.body, words: it.words, status: "needs_review" },
              reason: file.sourceNote,
            });
            report.samples++;
          }
        }
      }
    }
    if (opts.dryRun) throw new DryRun(report);
  }).catch((e) => {
    if (!(e instanceof DryRun)) throw e;
  });
  return report;
}

class DryRun extends Error {
  constructor(public report: Report) {
    super("dry run");
  }
}

export function readSamples(): SampleFile[] {
  const dir = "data/scripture/samples";
  return readdirSync(dir)
    .filter((f) => f.endsWith(".draft.json"))
    .map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as SampleFile);
}

async function main() {
  const args = process.argv.slice(2);
  const data = JSON.parse(readFileSync(GITA_DATA_PATH, "utf8")) as GitaData;
  const { scriptDb } = await import("./db");
  const { db, kind } = await scriptDb();
  const report = await importGita(db, data, { samples: args.includes("--with-samples") ? readSamples() : [], dryRun: args.includes("--dry-run") });
  console.log(`${args.includes("--dry-run") ? "Dry run (nothing saved)" : "✓ Imported"} into ${kind}:`, report);
  process.exit(0);
}

if (process.argv[1]?.endsWith("import-gita.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
