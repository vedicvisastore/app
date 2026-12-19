/**
 * Review workflow for VedicVisa's scripture texts (project-docs/SCRIPTURE_SOURCE_POLICY.md §9), shared by the
 * server (the only place a status changes) and the admin editor (which buttons to show).
 *
 *   draft → needs_review → approved → published
 *
 * The published copy is separate from the working copy: editing a published text moves the working copy back to
 * Draft (or Needs Review) while shoppers keep seeing the last published copy until it is published again.
 */
import type { TextStatus, WordMeaning } from "./scripture";

export const TEXT_ACTIONS = ["save", "review", "approve", "publish", "unpublish"] as const;
export type TextAction = (typeof TEXT_ACTIONS)[number];

export const ACTION_LABEL: Record<TextAction, string> = {
  save: "Save Draft",
  review: "Mark Needs Review",
  approve: "Approve",
  publish: "Approve and Publish",
  unpublish: "Take Off the Store",
};

export type TextState = {
  body: string;
  words: WordMeaning[];
  status: TextStatus;
  publishedBody: string | null;
  publishedWords: WordMeaning[] | null;
  publishedAt: Date | null;
};

export type TextChange = { body: string; words: WordMeaning[] };

export const isEmpty = (c: TextChange) => !c.body.trim() && !c.words.some((w) => w.sa.trim() || w.meaning.trim());

export const sameContent = (a: TextChange, b: TextChange) =>
  a.body === b.body && JSON.stringify(a.words) === JSON.stringify(b.words);

/** Trims, drops empty rows. */
export function cleanWords(words: WordMeaning[]): WordMeaning[] {
  return words.map((w) => ({ sa: w.sa.trim(), meaning: w.meaning.trim() })).filter((w) => w.sa || w.meaning);
}

/**
 * The state after an action, or an error message. `null` = nothing to do (a Save with no change).
 * `now` is passed in so tests are stable.
 */
export function applyTextAction(current: TextState | null, change: TextChange, action: TextAction, now: Date): { next: TextState } | { error: string } | null {
  const base: TextState = current ?? { body: "", words: [], status: "draft", publishedBody: null, publishedWords: null, publishedAt: null };
  const content = { body: change.body.trim(), words: cleanWords(change.words) };
  const changed = !sameContent(content, { body: base.body, words: base.words });
  if (action !== "save" && action !== "unpublish" && isEmpty(content)) return { error: "Write something first." };
  if (content.words.some((w) => !w.sa || !w.meaning)) return { error: "Every word row needs both the Sanskrit word and its meaning." };

  switch (action) {
    case "save":
      if (!changed) return null;
      return { next: { ...base, ...content, status: "draft" } };
    case "review":
      if (!changed && base.status === "needs_review") return null;
      return { next: { ...base, ...content, status: "needs_review" } };
    case "approve":
      if (!changed && base.status === "approved") return null;
      return { next: { ...base, ...content, status: "approved" } };
    case "publish":
      if (!changed && base.status === "published") return null;
      return {
        next: { ...base, ...content, status: "published", publishedBody: content.body, publishedWords: content.words, publishedAt: now },
      };
    case "unpublish":
      if (!base.publishedAt) return null;
      return { next: { ...base, status: base.status === "published" ? "approved" : base.status, publishedBody: null, publishedWords: null, publishedAt: null } };
  }
}

/** Shown beside a text in admin when the store shows an older copy than the one being edited. */
export const hasUnpublishedChanges = (t: Pick<TextState, "status" | "publishedAt">) => !!t.publishedAt && t.status !== "published";
