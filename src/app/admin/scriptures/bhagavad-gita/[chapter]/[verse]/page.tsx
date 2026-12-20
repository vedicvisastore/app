"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { btnClass, Button, PageLoader } from "@/components/ui";
import { toIast } from "@/lib/iast";
import { type Lang, type TextKind, type WordMeaning, gitaPath, MAX_EXPLANATION, MAX_TRANSLATION, MAX_WORDS } from "@/lib/scripture";
import { ACTION_LABEL, type TextAction } from "@/lib/scripture-review";
import { useTRPC } from "@/lib/trpc/client";
import { cn, formatDate, storeHref } from "@/lib/utils";
import { Card, Field, PageHeader, Toggle, useToast } from "../../../../_ui";
import { KIND_LABEL, LANG_LABEL, StatusChip } from "../../../_bits";

export default function VerseEditorPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <VerseEditor />
    </Suspense>
  );
}

type Draft = { translation: string; explanation: string; words: WordMeaning[] };
const EDIT_KINDS: TextKind[] = ["translation", "word_meanings", "explanation"];

function VerseEditor() {
  const p = useParams<{ chapter: string; verse: string }>();
  const chapter = Number(p.chapter);
  const verse = Number(p.verse);
  const search = useSearchParams();
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const key = { chapter, verse };
  const q = useQuery(trpc.scriptureAdmin.verse.queryOptions(key));
  const [lang, setLang] = useState<Lang>(search.get("lang") === "hi" ? "hi" : "en");
  const [drafts, setDrafts] = useState<Partial<Record<Lang, Draft>>>({});

  const saved = useMemo(() => {
    const out = {} as Record<Lang, Draft>;
    for (const l of ["en", "hi"] as const) {
      const t = (k: TextKind) => q.data?.texts.find((x) => x.lang === l && x.kind === k);
      out[l] = { translation: t("translation")?.body ?? "", explanation: t("explanation")?.body ?? "", words: t("word_meanings")?.words ?? [] };
    }
    return out;
  }, [q.data]);
  const draft = drafts[lang] ?? saved[lang];
  const same = (a: Draft, b: Draft) => a.translation === b.translation && a.explanation === b.explanation && JSON.stringify(a.words) === JSON.stringify(b.words);
  const dirtyLangs = (["en", "hi"] as const).filter((l) => drafts[l] && !same(drafts[l]!, saved[l]));
  const dirty = dirtyLangs.includes(lang);
  const setDraft = (patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [lang]: { ...draft, ...patch } }));

  useEffect(() => {
    if (!dirtyLangs.length) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirtyLangs.length]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: trpc.scriptureAdmin.verse.queryKey(key) });
    qc.invalidateQueries({ queryKey: trpc.scriptureAdmin.chapter.queryKey({ chapter }) });
    qc.invalidateQueries({ queryKey: trpc.scriptureAdmin.progress.queryKey() });
  };
  const change = useMutation(
    trpc.scriptureAdmin.changeTexts.mutationOptions({
      onSuccess: (r, vars) => {
        setDrafts((d) => ({ ...d, [vars.lang]: undefined }));
        toast(r.changed ? `${ACTION_LABEL[vars.action]}: done` : "Nothing to change");
        refresh();
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );
  const run = (action: TextAction) =>
    change.mutate({
      chapter,
      verse,
      lang,
      action,
      items: [
        { kind: "translation", body: draft.translation, words: [] },
        { kind: "word_meanings", body: "", words: draft.words },
        { kind: "explanation", body: draft.explanation, words: [] },
      ],
    });

  if (q.isLoading) return <PageLoader />;
  if (q.error) return <p className="text-gulal">{q.error.message}</p>;
  const d = q.data!;
  const textOf = (k: TextKind) => d.texts.find((t) => t.lang === lang && t.kind === k);
  const anyLive = EDIT_KINDS.some((k) => textOf(k)?.publishedAt);
  const ref = d.verse.numbered ? `${chapter}.${verse}` : `${chapter} (note before verse 1)`;
  const notes = [...new Set(EDIT_KINDS.map((k) => textOf(k)?.sourceNote).filter(Boolean))];
  const nav = "inline-flex h-10 items-center gap-1 rounded-[10px] border border-line px-3 text-sm font-semibold hover:border-ink";

  return (
    <div className="pb-28">
      <Link href={`/admin/scriptures/bhagavad-gita/${chapter}`} className="mb-3 inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronLeft className="size-4" aria-hidden /> Chapter {chapter}: {d.chapter.titleEn}
      </Link>
      <PageHeader
        title={`Verse ${ref}`}
        description="Step 1: check the Sanskrit. Step 2: write our own translation, word meanings and explanation. Step 3: review and publish."
        actions={
          <>
            {d.prev !== null && (
              <Link href={`/admin/scriptures/bhagavad-gita/${chapter}/${d.prev}?lang=${lang}`} className={nav}>
                <ChevronLeft className="size-4" aria-hidden /> {d.prev === 0 ? "Note" : `${chapter}.${d.prev}`}
              </Link>
            )}
            {d.next !== null && (
              <Link href={`/admin/scriptures/bhagavad-gita/${chapter}/${d.next}?lang=${lang}`} className={nav}>
                {chapter}.{d.next} <ChevronRight className="size-4" aria-hidden />
              </Link>
            )}
            {d.verse.numbered && (
              <a href={storeHref(gitaPath(chapter, verse))} target="_blank" rel="noopener" className={nav}>
                View on Store
              </a>
            )}
          </>
        }
      />

      <div className="space-y-4">
        <SanskritCard chapter={chapter} verse={verse} v={d.verse} sourceUrl={d.chapter.sourceUrl} published={d.texts.some((t) => t.publishedAt)} onDone={refresh} />

        <Card className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold">2. Our Texts</h2>
            <div className="flex gap-1" role="group" aria-label="Language">
              {(["en", "hi"] as const).map((l) => (
                <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={cn("h-9 rounded-full px-3 text-sm font-semibold", lang === l ? "bg-ink text-white" : "border border-line text-ink-soft")}>
                  {LANG_LABEL[l]}
                  {dirtyLangs.includes(l) && <span className="ml-1 text-gold" aria-label="unsaved">●</span>}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-1 text-sm text-ink-soft">
            Write in our own words from the Sanskrit. Never copy or closely reword a published translation or commentary (BBT, Gita Press, Gita websites or any guru's book).
          </p>
          {notes.length > 0 && (
            <p className="mt-2 rounded-lg bg-gold-soft px-3 py-2 text-sm text-gold-ink">{notes.join(" ")}</p>
          )}

          <div className="mt-4 space-y-5" lang={lang}>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="label !mb-0">{KIND_LABEL.translation}</span>
                <StatusChip status={textOf("translation")?.status ?? null} live={!!textOf("translation")?.publishedAt} />
              </div>
              <textarea className="field min-h-28 py-2.5" rows={4} maxLength={MAX_TRANSLATION} value={draft.translation} onChange={(e) => setDraft({ translation: e.target.value })} aria-label={`${KIND_LABEL.translation} (${LANG_LABEL[lang]})`} />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="label !mb-0">{KIND_LABEL.word_meanings}</span>
                <StatusChip status={textOf("word_meanings")?.status ?? null} live={!!textOf("word_meanings")?.publishedAt} />
              </div>
              <WordTable words={draft.words} onChange={(words) => setDraft({ words })} lang={lang} />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="label !mb-0">{KIND_LABEL.explanation}</span>
                <StatusChip status={textOf("explanation")?.status ?? null} live={!!textOf("explanation")?.publishedAt} />
              </div>
              <textarea className="field min-h-48 py-2.5" rows={8} maxLength={MAX_EXPLANATION} value={draft.explanation} onChange={(e) => setDraft({ explanation: e.target.value })} aria-label={`${KIND_LABEL.explanation} (${LANG_LABEL[lang]})`} />
              <p className="mt-1 text-xs text-ink-mute">Blank line = new paragraph. "## " starts a heading, "- " a bullet. Shown on the store as "VedicVisa Explanation".</p>
            </div>
          </div>
        </Card>

        <History items={d.history} />
      </div>

      <div className="sticky bottom-3 z-30 mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper/95 px-4 py-3 shadow-float backdrop-blur">
        <p className="text-sm">
          {dirty ? (
            <>
              <span className="text-gold" aria-hidden>
                ●
              </span>{" "}
              Unsaved {LANG_LABEL[lang]} changes
            </>
          ) : (
            <span className="text-ink-soft">{LANG_LABEL[lang]} texts saved</span>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          {dirty && (
            <Button size="sm" variant="ghost" onClick={() => setDrafts((x) => ({ ...x, [lang]: undefined }))}>
              Discard
            </Button>
          )}
          {anyLive && (
            <Button size="sm" variant="ghost" disabled={change.isPending} onClick={() => run("unpublish")}>
              {ACTION_LABEL.unpublish}
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={change.isPending || !dirty} onClick={() => run("save")}>
            {ACTION_LABEL.save}
          </Button>
          <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => run("review")}>
            {ACTION_LABEL.review}
          </Button>
          <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => run("approve")}>
            {ACTION_LABEL.approve}
          </Button>
          <Button size="sm" disabled={change.isPending} onClick={() => run("publish")}>
            {ACTION_LABEL.publish}
          </Button>
        </div>
      </div>
    </div>
  );
}

function WordTable({ words, onChange, lang }: { words: WordMeaning[]; onChange: (w: WordMeaning[]) => void; lang: Lang }) {
  const set = (i: number, patch: Partial<WordMeaning>) => onChange(words.map((w, j) => (j === i ? { ...w, ...patch } : w)));
  return (
    <div>
      {words.length > 0 && (
        <ul className="space-y-2">
          {words.map((w, i) => (
            <li key={i} className="flex gap-2">
              <input className="field w-2/5" lang="sa" value={w.sa} maxLength={120} onChange={(e) => set(i, { sa: e.target.value })} placeholder="Sanskrit word" aria-label={`Word ${i + 1}: Sanskrit`} />
              <input className="field flex-1" lang={lang} value={w.meaning} maxLength={300} onChange={(e) => set(i, { meaning: e.target.value })} placeholder="Meaning" aria-label={`Word ${i + 1}: meaning`} />
              <button type="button" onClick={() => onChange(words.filter((_, j) => j !== i))} className="grid size-11 shrink-0 place-items-center rounded-[10px] text-ink-soft hover:bg-sky hover:text-gulal" aria-label={`Remove word ${i + 1}`}>
                <Trash2 className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" disabled={words.length >= MAX_WORDS} onClick={() => onChange([...words, { sa: "", meaning: "" }])} className={btnClass({ variant: "outline", size: "sm", className: "mt-2" })}>
        <Plus className="size-4" aria-hidden /> Add Word
      </button>
    </div>
  );
}

type VerseInfo = { number: number; numbered: boolean; speaker: string | null; sanskrit: string; iast: string; verified: boolean; verifiedAt: Date | null; verifiedBy: string | null; checkNote: string | null; source: string; sourceRevision: number | null };

function SanskritCard({ chapter, verse, v, sourceUrl, published, onDone }: { chapter: number; verse: number; v: VerseInfo; sourceUrl: string | null; published: boolean; onDone: () => void }) {
  const trpc = useTRPC();
  const toast = useToast();
  const [checked, setChecked] = useState(v.verified);
  const [note, setNote] = useState(v.checkNote ?? "");
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(v.sanskrit);
  const [speaker, setSpeaker] = useState(v.speaker ?? "");
  const [reason, setReason] = useState("");
  useEffect(() => {
    setChecked(v.verified);
    setNote(v.checkNote ?? "");
    setText(v.sanskrit);
    setSpeaker(v.speaker ?? "");
  }, [v.verified, v.checkNote, v.sanskrit, v.speaker]);
  const verify = useMutation(
    trpc.scriptureAdmin.setVerified.mutationOptions({
      onSuccess: () => {
        toast("Saved");
        onDone();
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );
  const edit = useMutation(
    trpc.scriptureAdmin.editSanskrit.mutationOptions({
      onSuccess: (r) => {
        toast(r.changed ? "Sanskrit changed. Check it again before it shows." : "No change");
        setEditing(false);
        setReason("");
        onDone();
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );
  const checkDirty = checked !== v.verified || (note || "") !== (v.checkNote ?? "");
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">1. Sanskrit</h2>
        {v.verified ? (
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-mor">
            <CheckCircle2 className="size-4" aria-hidden /> Checked{v.verifiedBy ? ` by ${v.verifiedBy}` : ""}
            {v.verifiedAt ? `, ${formatDate(v.verifiedAt)}` : ""}
          </span>
        ) : (
          <span className="text-sm text-ink-soft">Not checked: the store shows "being checked"</span>
        )}
      </div>
      <div className="mt-3 rounded-lg bg-sky/60 p-4 text-center">
        {v.speaker && <p className="text-sm text-gulal" lang="sa">{v.speaker}</p>}
        <p className="text-xl leading-relaxed whitespace-pre-line" lang="sa">
          {v.sanskrit}
        </p>
        <p className="mt-3 text-sm whitespace-pre-line text-ink-soft italic">{v.iast}</p>
      </div>
      <p className="mt-2 text-xs text-ink-mute">
        Source: {v.source === "wikisource" ? "Sanskrit Wikisource" : v.source === "vedicvisa-edit" ? "Edited by VedicVisa" : v.source}
        {v.sourceRevision ? ` (revision ${v.sourceRevision})` : ""}
        {sourceUrl && (
          <>
            {" · "}
            <a href={sourceUrl} target="_blank" rel="noopener" className="underline">
              Open source page
            </a>
          </>
        )}
      </p>

      <div className="mt-4 rounded-lg border border-line p-3">
        <Toggle checked={checked} onChange={setChecked} label="I compared this verse with a second source and it matches" />
        {!checked && published && (
          <p className="mt-2 rounded-lg bg-gulal-soft px-3 py-2 text-sm text-gulal" role="alert">
            {v.verified
              ? "This verse has a published translation. If you remove the check, shoppers will still see the translation but not the Sanskrit until it is checked again."
              : "This verse has a published translation, but its Sanskrit isn't checked, so shoppers see the translation without the Sanskrit."}
          </p>
        )}
        <Field label="Checked against (and any differences)" className="mt-3">
          <input className="field" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Gita Supersite (IIT Kanpur): same" />
        </Field>
        <Button size="sm" variant="outline" className="mt-3" disabled={!checkDirty || verify.isPending } onClick={() => verify.mutate({ chapter, verse, verified: checked, note: note || null })}>
          Save Check
        </Button>
      </div>

      {!editing ? (
        <button type="button" onClick={() => setEditing(true)} className="mt-3 text-sm font-semibold text-royal hover:underline">
          Fix a Mistake in the Sanskrit
        </button>
      ) : (
        <div className="mt-4 space-y-3 rounded-lg border border-gold/50 bg-gold-soft/40 p-3">
          <p className="text-sm text-ink-soft">Only fix real mistakes. After a change the verse must be checked again before shoppers see it. Every change is kept in the history.</p>
          <Field label="Speaker line (optional)">
            <input className="field" lang="sa" value={speaker} maxLength={60} onChange={(e) => setSpeaker(e.target.value)} placeholder="e.g. श्रीभगवानुवाच" />
          </Field>
          <Field label="Verse (one half-verse per line, ending with ॥)">
            <textarea className="field min-h-24 py-2.5 text-lg" lang="sa" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <p className="text-sm text-ink-soft italic">{toIast(text)}</p>
          <Field label="Why are you changing it?" hint="Required, e.g. 'Wikisource has a typo; Gita Supersite and Gita Press both read …'">
            <input className="field" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button size="sm" disabled={reason.trim().length < 5 || edit.isPending} onClick={() => edit.mutate({ chapter, verse, sanskrit: text, speaker: speaker || null, reason })}>
              Save Fix
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

type HistoryRow = { id: number; action: string; reason: string | null; at: Date; by: string | null; text: string | null };
const ACTION_WORD: Record<string, string> = {
  save: "Saved draft",
  review: "Marked Needs Review",
  approve: "Approved",
  publish: "Published",
  unpublish: "Taken off the store",
  verify: "Sanskrit checked",
  unverify: "Sanskrit check removed",
  sanskrit_edit: "Sanskrit changed",
  import: "Imported",
};

function History({ items }: { items: HistoryRow[] }) {
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="text-base font-semibold">History</h2>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-ink-soft">No changes yet.</p>
      ) : (
        <ol className="mt-3 divide-y divide-line text-sm">
          {items.map((h) => {
            const [l, k] = (h.text ?? "").split(":") as [Lang | "", TextKind | ""];
            return (
              <li key={h.id} className="py-2">
                <span className="font-semibold">{ACTION_WORD[h.action] ?? h.action}</span>
                {l && k && (
                  <span className="text-ink-soft">
                    {" "}
                    · {KIND_LABEL[k]} ({LANG_LABEL[l]})
                  </span>
                )}
                <span className="block text-xs text-ink-mute">
                  {formatDate(h.at, true)}
                  {h.by ? ` · ${h.by}` : ""}
                </span>
                {h.reason && <span className="mt-0.5 block text-ink-soft">“{h.reason}”</span>}
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
