"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronLeft, ChevronRight } from "lucide-react";
import { btnClass, Button, PageLoader } from "@/components/ui";
import { type Lang, GITA_CHAPTER_COUNTS } from "@/lib/scripture";
import { ACTION_LABEL, type TextAction } from "@/lib/scripture-review";
import { useTRPC } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";
import { Card, ConfirmButton, Field, PageHeader, Tabs, useToast } from "../../../_ui";
import { KIND_LABEL, LANG_LABEL, StatusChip } from "../../_bits";

type Filter = "all" | "unchecked" | "review" | "untranslated";

export default function ChapterAdminPage() {
  const n = Number(useParams<{ chapter: string }>().chapter);
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ ...trpc.scriptureAdmin.chapter.queryOptions({ chapter: n }), enabled: n >= 1 && n <= 18 });
  const [filter, setFilter] = useState<Filter>("all");
  const [lang, setLang] = useState<Lang>("en");
  const [note, setNote] = useState("");
  const refresh = () => {
    qc.invalidateQueries({ queryKey: trpc.scriptureAdmin.chapter.queryKey({ chapter: n }) });
    qc.invalidateQueries({ queryKey: trpc.scriptureAdmin.progress.queryKey() });
  };
  const verify = useMutation(
    trpc.scriptureAdmin.verifyChapter.mutationOptions({
      onSuccess: (r) => {
        toast(`${r.count} verses marked as checked`);
        setNote("");
        refresh();
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );
  const publish = useMutation(
    trpc.scriptureAdmin.publishApproved.mutationOptions({
      onSuccess: (r) => {
        toast(r.count ? `${r.count} approved texts published` : "Nothing approved to publish");
        refresh();
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );

  if (!(n >= 1 && n <= 18)) return <p>No such chapter.</p>;
  if (q.isLoading) return <PageLoader />;
  if (q.error) return <p className="text-gulal">{q.error.message}</p>;
  const d = q.data!;
  const textOf = (v: (typeof d.verses)[number], kind: string) => v.texts.find((t) => t.lang === lang && t.kind === kind);
  const shown = d.verses.filter((v) => {
    if (filter === "unchecked") return !v.verified;
    if (filter === "review") return v.texts.some((t) => t.status === "needs_review");
    if (filter === "untranslated") return v.numbered && !textOf(v, "translation");
    return true;
  });
  const unchecked = d.verses.filter((v) => v.numbered && !v.verified).length;
  const approved = d.verses.flatMap((v) => v.texts).filter((t) => t.status === "approved").length + d.summaries.filter((s) => s.status === "approved").length;

  return (
    <>
      <Link href="/admin/scriptures" className="mb-3 inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronLeft className="size-4" aria-hidden /> Scriptures
      </Link>
      <PageHeader
        title={`Chapter ${d.chapter.number}: ${d.chapter.titleEn}`}
        description={`${d.chapter.titleSa} · ${d.chapter.verseCount} verses`}
        actions={
          <>
            {n > 1 && (
              <Link href={`/admin/scriptures/bhagavad-gita/${n - 1}`} className="inline-flex h-10 items-center gap-1 rounded-[10px] border border-line px-3 text-sm font-semibold hover:border-ink">
                <ChevronLeft className="size-4" aria-hidden /> Chapter {n - 1}
              </Link>
            )}
            {n < GITA_CHAPTER_COUNTS.length && (
              <Link href={`/admin/scriptures/bhagavad-gita/${n + 1}`} className="inline-flex h-10 items-center gap-1 rounded-[10px] border border-line px-3 text-sm font-semibold hover:border-ink">
                Chapter {n + 1} <ChevronRight className="size-4" aria-hidden />
              </Link>
            )}
          </>
        }
      />

      <section className="space-y-4">
        <Card className="p-4 sm:p-5">
          <h2 className="text-base font-semibold">1. Verses</h2>
          <p className="mt-1 text-sm text-ink-soft">Open a verse to check its Sanskrit and write the texts. Ticks show checked Sanskrit; the chip shows the {LANG_LABEL[lang]} translation.</p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <Tabs<Filter>
              value={filter}
              onChange={setFilter}
              items={[
                { value: "all", label: "All", count: d.verses.length },
                { value: "unchecked", label: "Sanskrit Not Checked", count: unchecked },
                { value: "review", label: "Needs Review", count: d.verses.filter((v) => v.texts.some((t) => t.status === "needs_review")).length },
                { value: "untranslated", label: "No Translation" },
              ]}
            />
            <div className="flex gap-1" role="group" aria-label="Language">
              {(["en", "hi"] as const).map((l) => (
                <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={cn("h-9 rounded-full px-3 text-sm font-semibold", lang === l ? "bg-ink text-white" : "border border-line text-ink-soft")}>
                  {LANG_LABEL[l]}
                </button>
              ))}
            </div>
          </div>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((v) => {
              const tr = textOf(v, "translation");
              return (
                <li key={v.number}>
                  <Link href={`/admin/scriptures/bhagavad-gita/${n}/${v.number}?lang=${lang}`} className="flex h-full items-start gap-3 rounded-lg border border-line p-3 hover:border-ink">
                    <span className="w-10 shrink-0 font-semibold tabular-nums">{v.numbered ? `${n}.${v.number}` : "Note"}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm" lang="sa">
                        {v.firstLine}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5">
                        {v.verified ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-mor">
                            <CheckCircle2 className="size-3.5" aria-hidden /> Checked
                          </span>
                        ) : (
                          <span className="text-xs text-ink-mute">Not checked</span>
                        )}
                        <StatusChip status={tr?.status ?? null} live={tr?.live} />
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {shown.length === 0 && <p className="mt-4 text-sm text-ink-soft">No verses match.</p>}
        </Card>

        <SummaryCard chapter={n} summaries={d.summaries} onDone={refresh} />

        <Card className="p-4 sm:p-5">
          <h2 className="text-base font-semibold">3. Whole Chapter</h2>
          <div className="mt-3 grid gap-5 lg:grid-cols-2">
            <div>
              <p className="text-sm font-semibold">Mark All Sanskrit as Checked</p>
              <p className="mt-1 text-sm text-ink-soft">
                Only after you have compared every verse of this chapter with a second source. {unchecked} {unchecked === 1 ? "verse is" : "verses are"} not checked.
              </p>
              <Field label="What did you check it against?" className="mt-3">
                <input className="field" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Gita Supersite (IIT Kanpur), read verse by verse" />
              </Field>
              <ConfirmButton className={btnClass({ variant: "outline", size: "sm", className: "mt-3" })} disabled={note.trim().length < 5 || verify.isPending || unchecked === 0} confirmLabel="Yes, Mark Checked" onConfirm={() => verify.mutate({ chapter: n, note })}>
                Mark Chapter Checked
              </ConfirmButton>
            </div>
            <div>
              <p className="text-sm font-semibold">Publish Everything Approved</p>
              <p className="mt-1 text-sm text-ink-soft">Puts every approved text of this chapter on the store at once. {approved} approved.</p>
              <ConfirmButton className={btnClass({ size: "sm", className: "mt-3" })} disabled={approved === 0 || publish.isPending} confirmLabel={`Publish ${approved}`} onConfirm={() => publish.mutate({ chapter: n })}>
                Publish Approved
              </ConfirmButton>
            </div>
          </div>
        </Card>
      </section>
    </>
  );
}

type Summary = { lang: Lang; body: string; status: "draft" | "needs_review" | "approved" | "published"; publishedAt: Date | null };

function SummaryCard({ chapter, summaries, onDone }: { chapter: number; summaries: Summary[]; onDone: () => void }) {
  const trpc = useTRPC();
  const toast = useToast();
  const [lang, setLang] = useState<Lang>("en");
  const current = summaries.find((s) => s.lang === lang);
  const [body, setBody] = useState(current?.body ?? "");
  useEffect(() => setBody(current?.body ?? ""), [current?.body, lang]);
  const change = useMutation(
    trpc.scriptureAdmin.changeTexts.mutationOptions({
      onSuccess: (r) => {
        toast(r.changed ? "Saved" : "Nothing changed");
        onDone();
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );
  const run = (action: TextAction) => change.mutate({ chapter, verse: null, lang, action, items: [{ kind: "summary", body, words: [] }] });
  const dirty = body !== (current?.body ?? "");
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">2. {KIND_LABEL.summary}</h2>
        <div className="flex gap-1" role="group" aria-label="Language">
          {(["en", "hi"] as const).map((l) => (
            <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={cn("h-9 rounded-full px-3 text-sm font-semibold", lang === l ? "bg-ink text-white" : "border border-line text-ink-soft")}>
              {LANG_LABEL[l]}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-sm text-ink-soft">A short summary in our own words, shown at the top of the chapter page. Don't copy or reword any published commentary.</p>
      <div className="mt-2">
        <StatusChip status={current?.status ?? null} live={!!current?.publishedAt} />
      </div>
      <textarea className="field mt-3 min-h-32 py-2.5" rows={5} maxLength={12000} value={body} onChange={(e) => setBody(e.target.value)} lang={lang} aria-label={`${KIND_LABEL.summary} (${LANG_LABEL[lang]})`} />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={change.isPending || !dirty} onClick={() => run("save")}>
          {ACTION_LABEL.save}
        </Button>
        <Button size="sm" variant="outline" disabled={change.isPending || !body.trim()} onClick={() => run("review")}>
          {ACTION_LABEL.review}
        </Button>
        <Button size="sm" disabled={change.isPending || !body.trim()} onClick={() => run("publish")}>
          {ACTION_LABEL.publish}
        </Button>
        {current?.publishedAt && (
          <Button size="sm" variant="ghost" disabled={change.isPending} onClick={() => run("unpublish")}>
            {ACTION_LABEL.unpublish}
          </Button>
        )}
      </div>
    </Card>
  );
}
