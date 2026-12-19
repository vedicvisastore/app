/**
 * Builds data/scripture/bhagavad-gita.sa.json (Sanskrit Devanagari, one entry per verse) from a raw dump of the
 * 18 Sanskrit Wikisource chapter pages (wikitext from the MediaWiki API, saved outside the repo).
 *
 *   npx tsx scripts/import-gita-source.ts <wikitext.json> [--check-iast <path to @indic-transliteration/sanscript>]
 *
 * <wikitext.json> = { "1": { title, revid, timestamp, content }, … "18": … } (one API request per few pages).
 * Only the <poem> blocks are used (the verse text); the commentaries on those pages are ignored.
 * Normalisation: bold marks and the page header (ॐ / श्रीपरमात्मने नमः / अध्याय heading) removed, the speaker line
 * (… उवाच) kept apart from the verse, verse numbers (॥२-४७॥) stripped, lines as on the page (half-verses; one pada per line for the 4-line metres),
 * a space before every danda, "।" closing the first half and "॥" the verse.
 * Fails unless the chapters hold exactly 700 verses in the standard counts.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { GITA_CHAPTER_COUNTS } from "../src/lib/scripture";
import { toIast, unknownDevanagari } from "../src/lib/iast";

type Raw = Record<string, { title: string; revid: number; timestamp: string; content: string }>;

const DIGITS = "०१२३४५६७८९";
const num = (s: string) => Number([...s.trim()].map((c) => (DIGITS.includes(c) ? DIGITS.indexOf(c) : c)).join(""));
const MARK = /॥\s*([०-९0-9]+)\s*[-–]\s*([०-९0-9]+)\s*॥/;
const HEADER = /^(ॐ|श्रीपरमात्मने नमः|अथ श्रीमद्भगवद्गीता|.*ऽध्यायः)$/;

function cleanLine(l: string) {
  return l
    .replace(/'''/g, "")
    .replace(/[\u200c\u200d]/g, "")
    .replace(/\|/g, "।")
    // A Latin colon typed for the visarga (5.5 "स:" on the page).
    .replace(/([\u0900-\u097f]):/g, "$1ः")
    .replace(/\s*(॥|।)\s*/g, " $1 ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseChapter(content: string, chapter: number) {
  const poems = [...content.matchAll(/<poem>([\s\S]*?)<\/poem>/g)].map((m) => m[1]);
  const verses: { number: number; speaker: string | null; text: string }[] = [];
  let colophon: string | null = null;
  let speaker: string | null = null;
  for (const poem of poems) {
    const lines = poem.split("\n").map(cleanLine).filter(Boolean);
    if (lines.some((l) => l.includes("तत्सदिति")) && !lines.some((l) => MARK.test(l))) {
      colophon = lines.join("\n").replace(/\s*॥\s*[०-९]+\s*॥\s*$/, " ॥");
      continue;
    }
    const body: string[] = [];
    for (const line of lines) {
      if (HEADER.test(line)) continue;
      if (/(उवाच|ुवाच)\s*।?$/.test(line)) {
        speaker = line.replace(/\s*।$/, "");
        continue;
      }
      const m = line.match(MARK);
      if (!m) {
        body.push(line);
        continue;
      }
      if (num(m[1]) !== chapter) throw new Error(`Chapter ${chapter}: mark ${m[0]} belongs to another chapter`);
      const last = line.replace(MARK, "").trim();
      if (last) body.push(last);
      const n = num(m[2]);
      // Lines as on the page: half-verses for most metres, single padas for the long (4-line) ones.
      // "।" closes the first half, "॥" the verse; a pada line inside a half gets no danda.
      const half = body.length % 2 === 0 ? body.length / 2 - 1 : -1;
      const text = body
        .map((l, i) => {
          const bare = l.replace(/\s*[।॥]+\s*$/, "");
          if (i === body.length - 1) return `${bare} ॥`;
          if (body.length === 2 || i === half) return `${bare} ।`;
          return bare;
        })
        .join("\n");
      verses.push({ number: n, speaker, text });
      speaker = null;
      body.length = 0;
    }
    if (body.length) throw new Error(`Chapter ${chapter}: text without a verse number: ${body.join(" / ")}`);
  }
  return { verses, colophon };
}

function main() {
  const [path, flag, sanscriptPath] = process.argv.slice(2);
  if (!path) throw new Error("Usage: tsx scripts/import-gita-source.ts <wikitext.json> [--check-iast <sanscript dir>]");
  const raw = JSON.parse(readFileSync(path, "utf8")) as Raw;
  const chapters = [];
  let total = 0;
  for (let c = 1; c <= 18; c++) {
    const page = raw[String(c)];
    if (!page) throw new Error(`Chapter ${c} missing from the dump`);
    const { verses, colophon } = parseChapter(page.content, c);
    const expected = GITA_CHAPTER_COUNTS[c - 1];
    const numbers = verses.map((v) => v.number);
    const wrong = numbers.some((n, i) => n !== i + 1);
    if (verses.length !== expected || wrong) throw new Error(`Chapter ${c}: ${verses.length} verses (expected ${expected}), numbers ${numbers.join(",")}`);
    for (const v of verses) {
      const bad = unknownDevanagari(v.text);
      if (bad.length) throw new Error(`${c}.${v.number}: unknown characters ${bad.join(" ")}`);
    }
    total += verses.length;
    chapters.push({
      number: c,
      sourceTitle: page.title,
      sourceUrl: `https://sa.wikisource.org/w/index.php?title=${encodeURIComponent(page.title)}&oldid=${page.revid}`,
      revisionId: page.revid,
      revisionTimestamp: page.timestamp,
      colophon,
      verses,
    });
  }
  if (total !== 700) throw new Error(`Total ${total}, expected 700`);

  if (flag === "--check-iast" && sanscriptPath) {
    // Cross-check our converter against the MIT-licensed sanscript library (installed outside the repo).
    const req = createRequire(import.meta.url);
    const Sanscript = req(sanscriptPath);
    let diffs = 0;
    for (const ch of chapters)
      for (const v of ch.verses) {
        const ours = toIast(v.text);
        const theirs = (Sanscript.t(v.text, "devanagari", "iast") as string).replace(/।/g, "|").replace(/॥/g, "||");
        if (ours !== theirs) {
          diffs++;
          if (diffs <= 10) console.log(`IAST differs at ${ch.number}.${v.number}:\n  ours   ${ours}\n  theirs ${theirs}`);
        }
      }
    console.log(`IAST cross-check: ${diffs} of 700 verses differ`);
  }

  const out = {
    about: {
      work: "Bhagavad Gita (श्रीमद्भगवद्गीता), Sanskrit text",
      source: "Sanskrit Wikisource, https://sa.wikisource.org/wiki/भगवद्गीता (18 chapter pages; revision of each page below)",
      licence: "CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/ (the verse text itself is public domain)",
      changes:
        "Extracted the verse text only (no commentaries); removed page headings, verse numbers and bold marks; speaker lines kept apart; spacing and dandas normalised. By VedicVisa. This file is shared under the same licence (see LICENSE.md next to it).",
      numbering: "Common 700-verse numbering (chapter 13 = 34). 'प्रकृतिं पुरुषं चैव …' is not a numbered verse here; VedicVisa adds it as an unnumbered note at the top of chapter 13 (see notes).",
      retrieved: new Date().toISOString().slice(0, 10),
    },
    chapters,
    notes: [
      {
        chapter: 13,
        number: 0,
        numbered: false,
        speaker: "अर्जुन उवाच",
        text: "प्रकृतिं पुरुषं चैव क्षेत्रं क्षेत्रज्ञमेव च ।\nएतद्वेदितुमिच्छामि ज्ञानं ज्ञेयं च केशव ॥",
        note: "Not on the Wikisource page. Entered by VedicVisa from the common reading; some editions number it 13.1. Check before marking verified.",
      },
    ],
  };
  writeFileSync("data/scripture/bhagavad-gita.sa.json", JSON.stringify(out, null, 1) + "\n");
  console.log(`Wrote data/scripture/bhagavad-gita.sa.json: ${total} verses in 18 chapters`);
}

if (process.argv[1]?.endsWith("import-gita-source.ts")) main();
