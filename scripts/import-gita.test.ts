/** npx tsx --test scripts/import-gita.test.ts — data file checks + a full import into an in-memory PGlite. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { count, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { DB } from "../src/db/connect";
import * as schema from "../src/db/schema";
import { toIast } from "../src/lib/iast";
import { GITA_CHAPTER_COUNTS } from "../src/lib/scripture";
import { GITA_DATA_PATH, type GitaData, importGita, readSamples, validateGitaData } from "./import-gita";

const data = JSON.parse(readFileSync(GITA_DATA_PATH, "utf8")) as GitaData;

test("data file: 700 verses, standard chapter counts, no gaps or duplicates", () => {
  assert.deepEqual(validateGitaData(data), []);
  assert.deepEqual(
    data.chapters.map((c) => c.verses.length),
    [...GITA_CHAPTER_COUNTS],
  );
  assert.equal(data.chapters.reduce((n, c) => n + c.verses.length, 0), 700);
  const texts = data.chapters.flatMap((c) => c.verses.map((v) => v.text));
  assert.equal(new Set(texts).size, 700, "two verses with the same text");
  assert.equal(data.chapters[1].verses[46].text, "कर्मण्येवाधिकारस्ते मा फलेषु कदाचन ।\nमा कर्मफलहेतुर्भूर्मा ते सङ्गोऽस्त्वकर्मणि ॥");
  assert.equal(data.notes.length, 1);
  assert.equal(data.notes[0].chapter, 13);
});

test("validator catches a missing and a duplicate verse", () => {
  const broken = structuredClone(data);
  broken.chapters[1].verses.splice(10, 1);
  broken.chapters[2].verses[5] = { ...broken.chapters[2].verses[4] };
  const p = validateGitaData(broken);
  assert.ok(p.some((x) => x.startsWith("Chapter 2: 71 verses")));
  assert.ok(p.some((x) => x.startsWith("Duplicate verse 3.5")));
  assert.ok(p.some((x) => x.includes("699 verses")));
});

test("import into a fresh database, twice (second run changes nothing)", async () => {
  const pg = new PGlite();
  const db = drizzle(pg, { schema }) as unknown as DB;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(db as any, { migrationsFolder: "./drizzle" });

  const first = await importGita(db, data, { samples: readSamples() });
  assert.equal(first.added, 701); // 700 verses + the unnumbered 13.0 note
  assert.equal(first.samples, 12); // 2 verses × 2 languages × 3 kinds

  const [{ n }] = await db.select({ n: count() }).from(schema.scriptureVerses).where(eq(schema.scriptureVerses.numbered, true));
  assert.equal(n, 700);
  const perChapter = await db
    .select({ number: schema.scriptureChapters.number, n: count() })
    .from(schema.scriptureVerses)
    .innerJoin(schema.scriptureChapters, eq(schema.scriptureChapters.id, schema.scriptureVerses.chapterId))
    .where(eq(schema.scriptureVerses.numbered, true))
    .groupBy(schema.scriptureChapters.number)
    .orderBy(schema.scriptureChapters.number);
  assert.deepEqual(perChapter.map((r) => r.n), [...GITA_CHAPTER_COUNTS]);
  const dupes = await pg.query("select chapter_id, number from scripture_verses group by 1, 2 having count(*) > 1");
  assert.equal(dupes.rows.length, 0);

  const [v] = await db.select().from(schema.scriptureVerses).where(sql`sanskrit like 'कर्मण्येवाधिकारस्ते%'`);
  assert.equal(v.iast, toIast(v.sanskrit));
  assert.equal(v.sanskritVerified, false);
  const texts = await db.select().from(schema.scriptureTexts);
  assert.ok(texts.every((t) => t.status === "needs_review" && t.publishedAt === null && t.publishedBody === null));

  const second = await importGita(db, data, { samples: readSamples() });
  assert.deepEqual({ ...second, unchanged: 0 }, { added: 0, updated: 0, skippedVerified: [], unchanged: 0, samples: 0 });
  assert.equal(second.unchanged, 701);

  // A verified verse is never overwritten by a re-import.
  await db.update(schema.scriptureVerses).set({ sanskritVerified: true }).where(eq(schema.scriptureVerses.id, v.id));
  const changed = structuredClone(data);
  changed.chapters[1].verses[46].text = "कर्मण्येवाधिकारस्ते मा फलेषु कदाचन ।\nमा कर्मफलहेतुर्भूः ॥";
  const third = await importGita(db, changed);
  assert.deepEqual(third.skippedVerified, ["2.47"]);
  await pg.close();
});
