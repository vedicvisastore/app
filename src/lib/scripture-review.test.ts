import assert from "node:assert/strict";
import { test } from "node:test";
import { applyTextAction, hasUnpublishedChanges, type TextState } from "./scripture-review";

const now = new Date("2026-12-19T10:00:00Z");
const text = (body: string) => ({ body, words: [] });
const ok = (r: ReturnType<typeof applyTextAction>) => {
  assert.ok(r && "next" in r, JSON.stringify(r));
  return r.next;
};

test("draft → needs review → approved → published copies the text", () => {
  const a = ok(applyTextAction(null, text("Your claim is on the work."), "save", now));
  assert.equal(a.status, "draft");
  assert.equal(a.publishedAt, null);
  const b = ok(applyTextAction(a, text(a.body), "review", now));
  assert.equal(b.status, "needs_review");
  const c = ok(applyTextAction(b, text(b.body), "approve", now));
  assert.equal(c.status, "approved");
  assert.equal(c.publishedBody, null);
  const d = ok(applyTextAction(c, text(c.body), "publish", now));
  assert.equal(d.status, "published");
  assert.equal(d.publishedBody, "Your claim is on the work.");
  assert.equal(d.publishedAt, now);
});

test("editing a published text keeps the published copy live", () => {
  const pub: TextState = { body: "Old", words: [], status: "published", publishedBody: "Old", publishedWords: [], publishedAt: now };
  const e = ok(applyTextAction(pub, text("New wording"), "save", now));
  assert.equal(e.status, "draft");
  assert.equal(e.body, "New wording");
  assert.equal(e.publishedBody, "Old");
  assert.ok(hasUnpublishedChanges(e));
  const f = ok(applyTextAction(e, text("New wording"), "publish", now));
  assert.equal(f.publishedBody, "New wording");
  assert.ok(!hasUnpublishedChanges(f));
});

test("empty text can't go for review; half-filled word rows are refused; saving nothing new does nothing", () => {
  assert.deepEqual(applyTextAction(null, text("  "), "review", now), { error: "Write something first." });
  assert.ok("error" in (applyTextAction(null, { body: "", words: [{ sa: "कर्मणि", meaning: "" }] }, "save", now) ?? {}));
  const a = ok(applyTextAction(null, text("x"), "save", now));
  assert.equal(applyTextAction(a, text("x"), "save", now), null);
  const w = ok(applyTextAction(null, { body: "", words: [{ sa: " एव ", meaning: " only " }, { sa: "", meaning: "" }] }, "save", now));
  assert.deepEqual(w.words, [{ sa: "एव", meaning: "only" }]);
});

test("take off the store clears the published copy", () => {
  const pub: TextState = { body: "Old", words: [], status: "published", publishedBody: "Old", publishedWords: [], publishedAt: now };
  const u = ok(applyTextAction(pub, text("Old"), "unpublish", now));
  assert.equal(u.publishedAt, null);
  assert.equal(u.publishedBody, null);
  assert.equal(u.status, "approved");
  assert.equal(applyTextAction(u, text("Old"), "unpublish", now), null);
});
