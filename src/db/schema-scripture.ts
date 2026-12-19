/* ───────────────────────── Scriptures (Bhagavad Gita reader; Bhagavatam later) ─────────────────────────
 * scripture → sections (Gita: one; Bhagavatam: cantos) → chapters → verses. VedicVisa's own writing (translation,
 * word meanings, explanation per verse and language; summary per chapter) lives in scripture_texts with a review
 * state; shoppers only ever see the published copy. Re-exported from schema.ts.
 */
import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type { Lang, TextKind, TextStatus, WordMeaning } from "@/lib/scripture";
import { users } from "./schema";

export const scriptures = pgTable("scriptures", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  titleEn: text("title_en").notNull(),
  titleHi: text("title_hi").notNull(),
  titleSa: text("title_sa").notNull(),
  /** "live" = readable; "coming_soon" = card only. */
  state: text("state").$type<"live" | "coming_soon">().notNull().default("coming_soon"),
  sortOrder: integer("sort_order").notNull().default(0),
  /** Where the Sanskrit comes from + its licence (shown as the credit line). */
  sourceNote: text("source_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type Scripture = typeof scriptures.$inferSelect;

export const scriptureSections = pgTable(
  "scripture_sections",
  {
    id: serial("id").primaryKey(),
    scriptureId: integer("scripture_id")
      .notNull()
      .references(() => scriptures.id, { onDelete: "cascade" }),
    /** Gita: 1 (the whole book). Bhagavatam: canto number. */
    number: integer("number").notNull(),
    titleSa: text("title_sa"),
    titleEn: text("title_en"),
    titleHi: text("title_hi"),
  },
  (t) => [uniqueIndex("scripture_sections_num_idx").on(t.scriptureId, t.number)],
);

export const scriptureChapters = pgTable(
  "scripture_chapters",
  {
    id: serial("id").primaryKey(),
    sectionId: integer("section_id")
      .notNull()
      .references(() => scriptureSections.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    titleSa: text("title_sa").notNull(),
    titleIast: text("title_iast").notNull(),
    titleEn: text("title_en").notNull(),
    titleHi: text("title_hi").notNull(),
    /** Numbered verses only (Gita chapter 13 = 34; its unnumbered note isn't counted). */
    verseCount: integer("verse_count").notNull(),
    /** Closing line (ॐ तत्सदिति … अध्यायः ॥). */
    colophonSa: text("colophon_sa"),
    sourceUrl: text("source_url"),
    sourceRevision: integer("source_revision"),
  },
  (t) => [uniqueIndex("scripture_chapters_num_idx").on(t.sectionId, t.number)],
);
export type ScriptureChapter = typeof scriptureChapters.$inferSelect;

export const scriptureVerses = pgTable(
  "scripture_verses",
  {
    id: serial("id").primaryKey(),
    chapterId: integer("chapter_id")
      .notNull()
      .references(() => scriptureChapters.id, { onDelete: "cascade" }),
    /** 1…n; 0 = an unnumbered note shown at the top of the chapter (Gita 13.0). */
    number: integer("number").notNull(),
    numbered: boolean("numbered").notNull().default(true),
    /** Speaker line where the text has one (श्रीभगवानुवाच). */
    speakerSa: text("speaker_sa"),
    /** Devanagari, one line per half-verse (or pada), "।" and "॥" kept. */
    sanskrit: text("sanskrit").notNull(),
    /** Generated from `sanskrit` (src/lib/iast.ts) whenever it changes. */
    iast: text("iast").notNull(),
    /** Checked against a second source by a person. Sanskrit shows publicly only when true. */
    sanskritVerified: boolean("sanskrit_verified").notNull().default(false),
    verifiedBy: integer("verified_by").references(() => users.id, { onDelete: "set null" }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    /** Notes from checking (differences between editions, typo fixes). */
    checkNote: text("check_note"),
    source: text("source").notNull().default("wikisource-sa"),
    sourceRevision: integer("source_revision"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("scripture_verses_num_idx").on(t.chapterId, t.number)],
);
export type ScriptureVerse = typeof scriptureVerses.$inferSelect;

/**
 * VedicVisa's own writing. Working copy (`body` / `words`, `status`) + the copy shoppers see (`published*`):
 * editing a published text sends it back for review while the published copy stays live until approved again.
 */
export const scriptureTexts = pgTable(
  "scripture_texts",
  {
    id: serial("id").primaryKey(),
    chapterId: integer("chapter_id")
      .notNull()
      .references(() => scriptureChapters.id, { onDelete: "cascade" }),
    /** null = chapter-level text (summary). */
    verseId: integer("verse_id").references(() => scriptureVerses.id, { onDelete: "cascade" }),
    lang: text("lang").$type<Lang>().notNull(),
    kind: text("kind").$type<TextKind>().notNull(),
    /** Translation / explanation / summary (rich-text format of src/lib/rich-text.ts). */
    body: text("body").notNull().default(""),
    /** Word meanings (kind word_meanings). */
    words: jsonb("words").$type<WordMeaning[]>().notNull().default([]),
    status: text("status").$type<TextStatus>().notNull().default("draft"),
    publishedBody: text("published_body"),
    publishedWords: jsonb("published_words").$type<WordMeaning[]>(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /** How it was written ("Written from the Sanskrit by …", "AI draft from Sanskrit, edited by owner"). */
    sourceNote: text("source_note"),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    reviewerId: integer("reviewer_id").references(() => users.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("scripture_texts_verse_idx").on(t.verseId, t.lang, t.kind).where(sql`${t.verseId} is not null`),
    uniqueIndex("scripture_texts_chapter_idx").on(t.chapterId, t.lang, t.kind).where(sql`${t.verseId} is null`),
    index("scripture_texts_chapter_status_idx").on(t.chapterId, t.status),
  ],
);
export type ScriptureText = typeof scriptureTexts.$inferSelect;

/** Every change (Sanskrit edits with a reason, verification, text saves and status moves). Never edited. */
export const scriptureHistory = pgTable(
  "scripture_history",
  {
    id: serial("id").primaryKey(),
    chapterId: integer("chapter_id")
      .notNull()
      .references(() => scriptureChapters.id, { onDelete: "cascade" }),
    verseId: integer("verse_id").references(() => scriptureVerses.id, { onDelete: "cascade" }),
    textId: integer("text_id").references(() => scriptureTexts.id, { onDelete: "cascade" }),
    /** sanskrit_edit, verify, unverify, save, needs_review, approve, publish, unpublish, import */
    action: text("action").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    reason: text("reason"),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("scripture_history_verse_idx").on(t.verseId, t.createdAt), index("scripture_history_chapter_idx").on(t.chapterId, t.createdAt)],
);

/** Saved verses for logged-in readers (guests keep theirs in localStorage). */
export const scriptureBookmarks = pgTable(
  "scripture_bookmarks",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    verseId: integer("verse_id")
      .notNull()
      .references(() => scriptureVerses.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.verseId] })],
);
