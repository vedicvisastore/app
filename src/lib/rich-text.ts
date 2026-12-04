/**
 * Product page text (description) and FAQs as plain text, so they can be typed in the editor or an Excel cell
 * (often written by an AI). Shared by the product page, the editor, the Excel file and the import.
 *
 * Page text:
 *   ## A heading          (also "# …", "### …" or a line that is only **bold**)
 *   A paragraph. Lines next to each other join; a blank line starts a new paragraph.
 *   - A bullet point      (also "* " or "• ")
 *
 * FAQs:
 *   Q: A question?
 *   A: Its answer.
 *   (blank line, then the next Q:)
 */

export type TextBlock = { kind: "heading"; text: string } | { kind: "para"; text: string } | { kind: "list"; items: string[] };
export type Faq = { q: string; a: string };

const HEADING = /^(?:#{1,4}\s+(.+?)\s*#*|\*\*(.+?)\*\*:?)$/;
const BULLET = /^[-*•]\s+(.+)$/;
/** Inline **bold** / __bold__ marks are dropped (the page shows plain text). */
const clean = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1").replace(/\s+/g, " ").trim();

export function parseRichText(src: string | null | undefined): TextBlock[] {
  const blocks: TextBlock[] = [];
  let para: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "para", text: clean(para.join(" ")) });
    if (list.length) blocks.push({ kind: "list", items: list });
    para = [];
    list = [];
  };
  for (const raw of (src ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      flush();
      blocks.push({ kind: "heading", text: clean(h[1] ?? h[2]) });
      continue;
    }
    const b = BULLET.exec(line);
    if (b) {
      if (para.length) {
        blocks.push({ kind: "para", text: clean(para.join(" ")) });
        para = [];
      }
      list.push(clean(b[1]));
      continue;
    }
    if (list.length) flush();
    para.push(line);
  }
  flush();
  return blocks.filter((b) => (b.kind === "list" ? b.items.length : b.text));
}

/** The text without headings or marks, for search snippets and meta descriptions. */
export function plainText(src: string | null | undefined): string {
  return parseRichText(src)
    .filter((b) => b.kind !== "heading")
    .map((b) => (b.kind === "list" ? b.items.join(", ") : b.text))
    .join(" ");
}

/** Cut to `max` characters at a word boundary, with an ellipsis when cut. */
export function snippet(s: string, max = 155): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).replace(/[\s,;:.]+$/, "")}…`;
}

export const FAQ_LIMIT = 12;
export const FAQ_Q_MAX = 200;
export const FAQ_A_MAX = 1000;

const Q_RE = /^(?:Q(?:uestion)?\s*\d*\s*[:.)\-]|\d+[.)]\s*Q\s*[:.)\-]?)\s*(.*)$/i;
const A_RE = /^A(?:nswer)?\s*\d*\s*[:.)\-]\s*(.*)$/i;

/** "Q: … / A: …" text → FAQs, or an error in words. */
export function parseFaqs(src: string): { faqs: Faq[] } | { error: string } {
  const faqs: Faq[] = [];
  let cur: { q: string[]; a: string[] } | null = null;
  let part: "q" | "a" = "q";
  const done = () => {
    if (!cur) return null;
    const q = clean(cur.q.join(" "));
    const a = clean(cur.a.join(" "));
    if (!q) return "a question is empty";
    if (!a) return `“${q.slice(0, 60)}” has no answer (start it with A:)`;
    if (q.length > FAQ_Q_MAX) return `“${q.slice(0, 60)}…” is longer than ${FAQ_Q_MAX} characters`;
    if (a.length > FAQ_A_MAX) return `the answer to “${q.slice(0, 60)}” is longer than ${FAQ_A_MAX} characters`;
    faqs.push({ q, a });
    return null;
  };
  for (const raw of src.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim().replace(/^\*\*(.+?)\*\*/, "$1");
    if (!line) continue;
    const q = Q_RE.exec(line);
    const a = A_RE.exec(line);
    if (q) {
      const err = done();
      if (err) return { error: err };
      cur = { q: [q[1]], a: [] };
      part = "q";
    } else if (a) {
      if (!cur) return { error: "an answer comes before any question (start questions with Q:)" };
      cur.a.push(a[1]);
      part = "a";
    } else if (cur) cur[part].push(line);
    else return { error: "start each question with Q: and each answer with A:" };
  }
  const err = done();
  if (err) return { error: err };
  if (faqs.length > FAQ_LIMIT) return { error: `at most ${FAQ_LIMIT} questions` };
  return { faqs };
}

export const faqsToText = (faqs: Faq[] | null | undefined) => (faqs ?? []).map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n\n");
