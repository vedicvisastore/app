/**
 * Scripture reader: shared facts and rules (store, admin, import script, tests). No data files here: the
 * Sanskrit text lives in the DB (imported by scripts/import-gita.ts from data/scripture/).
 */

export const GITA_SLUG = "bhagavad-gita";

/** Verses per chapter in the common 700-verse numbering (chapter 13 = 34). */
export const GITA_CHAPTER_COUNTS = [47, 72, 43, 42, 29, 47, 30, 28, 34, 42, 55, 20, 34, 27, 20, 24, 28, 78] as const;
export const GITA_TOTAL = 700;

/**
 * Chapter names. Sanskrit names are the traditional colophon titles (public domain facts); English and Hindi
 * titles are written by VedicVisa.
 */
export const GITA_CHAPTERS: { sa: string; iast: string; en: string; hi: string }[] = [
  { sa: "अर्जुनविषादयोगः", iast: "Arjuna-viṣāda-yoga", en: "Arjuna's Grief", hi: "अर्जुन का विषाद" },
  { sa: "साङ्ख्ययोगः", iast: "Sāṅkhya-yoga", en: "The Path of Knowledge", hi: "ज्ञान का मार्ग" },
  { sa: "कर्मयोगः", iast: "Karma-yoga", en: "The Path of Action", hi: "कर्म का मार्ग" },
  { sa: "ज्ञानकर्मसंन्यासयोगः", iast: "Jñāna-karma-saṃnyāsa-yoga", en: "Knowledge and Letting Go of Action", hi: "ज्ञान और कर्म का त्याग" },
  { sa: "कर्मसंन्यासयोगः", iast: "Karma-saṃnyāsa-yoga", en: "Renunciation of Action", hi: "कर्म-संन्यास" },
  { sa: "आत्मसंयमयोगः", iast: "Ātma-saṃyama-yoga", en: "Mastery of the Self", hi: "आत्म-संयम" },
  { sa: "ज्ञानविज्ञानयोगः", iast: "Jñāna-vijñāna-yoga", en: "Knowledge and Realisation", hi: "ज्ञान और विज्ञान" },
  { sa: "अक्षरब्रह्मयोगः", iast: "Akṣara-brahma-yoga", en: "The Imperishable", hi: "अविनाशी ब्रह्म" },
  { sa: "राजविद्याराजगुह्ययोगः", iast: "Rāja-vidyā-rāja-guhya-yoga", en: "The Royal Secret", hi: "राजविद्या, राजगुह्य" },
  { sa: "विभूतियोगः", iast: "Vibhūti-yoga", en: "Divine Glories", hi: "भगवान की विभूतियाँ" },
  { sa: "विश्वरूपदर्शनयोगः", iast: "Viśva-rūpa-darśana-yoga", en: "The Vision of the Universal Form", hi: "विश्वरूप का दर्शन" },
  { sa: "भक्तियोगः", iast: "Bhakti-yoga", en: "The Path of Devotion", hi: "भक्ति का मार्ग" },
  { sa: "क्षेत्रक्षेत्रज्ञविभागयोगः", iast: "Kṣetra-kṣetrajña-vibhāga-yoga", en: "The Field and Its Knower", hi: "क्षेत्र और क्षेत्रज्ञ" },
  { sa: "गुणत्रयविभागयोगः", iast: "Guṇa-traya-vibhāga-yoga", en: "The Three Qualities", hi: "तीन गुण" },
  { sa: "पुरुषोत्तमयोगः", iast: "Puruṣottama-yoga", en: "The Supreme Person", hi: "पुरुषोत्तम" },
  { sa: "दैवासुरसम्पद्विभागयोगः", iast: "Daivāsura-sampad-vibhāga-yoga", en: "Divine and Demonic Natures", hi: "दैवी और आसुरी स्वभाव" },
  { sa: "श्रद्धात्रयविभागयोगः", iast: "Śraddhā-traya-vibhāga-yoga", en: "The Three Kinds of Faith", hi: "तीन प्रकार की श्रद्धा" },
  { sa: "मोक्षसंन्यासयोगः", iast: "Mokṣa-saṃnyāsa-yoga", en: "Freedom Through Letting Go", hi: "मोक्ष और संन्यास" },
];

export const LANGS = ["en", "hi"] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_COOKIE = "vv_lang";
export const langOf = (v: string | undefined | null): Lang => (v === "hi" ? "hi" : "en");

/** What VedicVisa writes per verse (and `summary` per chapter). */
export const TEXT_KINDS = ["translation", "word_meanings", "explanation", "summary"] as const;
export type TextKind = (typeof TEXT_KINDS)[number];
export const VERSE_KINDS = ["translation", "word_meanings", "explanation"] as const;

/** Review states (project-docs/SCRIPTURE_SOURCE_POLICY.md §9). Only the published copy is ever shown. */
export const TEXT_STATUSES = ["draft", "needs_review", "approved", "published"] as const;
export type TextStatus = (typeof TEXT_STATUSES)[number];
export const STATUS_LABEL: Record<TextStatus, string> = {
  draft: "Draft",
  needs_review: "Needs Review",
  approved: "Approved",
  published: "Published",
};

/** One row of the word-by-word table. */
export type WordMeaning = { sa: string; meaning: string };

export const MAX_TRANSLATION = 3000;
export const MAX_EXPLANATION = 12000;
export const MAX_WORDS = 80;

/** Verse reference "2.47"; unnumbered notes (13.0) have no reference of their own. */
export const verseRef = (chapter: number, verse: number) => `${chapter}.${verse}`;

export const gitaPath = (chapter?: number, verse?: number) =>
  `/scriptures/${GITA_SLUG}${chapter ? `/${chapter}` : ""}${chapter && verse ? `/${verse}` : ""}`;

/** Parses a URL segment as a whole positive number within range (rejects "01", "2.5", "-1"). */
export function segNumber(seg: string, max: number): number | null {
  if (!/^[1-9]\d{0,2}$/.test(seg)) return null;
  const n = Number(seg);
  return n <= max ? n : null;
}
