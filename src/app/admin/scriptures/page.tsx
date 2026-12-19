"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageLoader } from "@/components/ui";
import { GITA_TOTAL } from "@/lib/scripture";
import { useTRPC } from "@/lib/trpc/client";
import { formatDate, storeHref } from "@/lib/utils";
import { Card, PageHeader, Stat, Tabs, td, th } from "../_ui";
import { KIND_LABEL, LANG_LABEL } from "./_bits";

export default function ScripturesAdminPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Overview />
    </Suspense>
  );
}

type View = "chapters" | "review";

function Overview() {
  const trpc = useTRPC();
  const router = useRouter();
  const params = useSearchParams();
  const view: View = params.get("view") === "review" ? "review" : "chapters";
  const q = useQuery(trpc.scriptureAdmin.progress.queryOptions());
  if (q.isLoading) return <PageLoader />;
  if (q.error) return <p className="text-gulal">{q.error.message}</p>;
  const d = q.data!;
  const header = (
    <PageHeader
      title="Scriptures"
      description="The Bhagavad Gita reader. Check the Sanskrit, write our own translation and explanation, and publish when it has been reviewed. Shoppers only see published texts and checked Sanskrit."
      actions={
        <a href={storeHref("/scriptures/bhagavad-gita")} target="_blank" rel="noopener" className="inline-flex h-10 items-center rounded-[10px] border border-line px-4 text-sm font-semibold hover:border-ink">
          View on Store
        </a>
      }
    />
  );
  if (!d.imported)
    return (
      <>
        {header}
        <Card className="p-5 text-sm">
          The Gita text isn't in the database yet. Stop the dev server, then run <code className="rounded bg-sky px-1.5 py-0.5">npx tsx scripts/import-gita.ts --with-samples</code>.
        </Card>
      </>
    );
  const sum = (f: (c: (typeof d.chapters)[number]) => number) => d.chapters.reduce((s, c) => s + f(c), 0);
  const verified = sum((c) => c.verified);
  const pubEn = sum((c) => c.translations.en.published);
  const pubHi = sum((c) => c.translations.hi.published);
  return (
    <>
      {header}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Sanskrit Checked" value={`${verified} / ${GITA_TOTAL}`} hint="Shown on the store once checked" tone="royal" />
        <Stat label="Needs Review" value={d.needsReview.length} hint="Texts waiting for you" tone="haldi" />
        <Stat label="English Published" value={pubEn} hint="Verse translations" tone="mor" />
        <Stat label="Hindi Published" value={pubHi} hint="Verse translations" tone="mor" />
      </div>
      <div className="mb-4">
        <Tabs<View>
          value={view}
          onChange={(v) => router.replace(v === "review" ? "?view=review" : "?")}
          items={[
            { value: "chapters", label: "Chapters" },
            { value: "review", label: "Needs Review", count: d.needsReview.length },
          ]}
        />
      </div>
      {view === "chapters" ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line">
              <tr>
                <th className={th}>Chapter</th>
                <th className={th}>Sanskrit Checked</th>
                <th className={th}>English</th>
                <th className={th}>Hindi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {d.chapters.map((c) => {
                const pct = Math.round((c.verified / c.verseCount) * 100);
                const counts = (l: "en" | "hi") => {
                  const t = c.translations[l];
                  const parts = [t.published && `${t.published} published`, t.approved && `${t.approved} approved`, t.needs_review && `${t.needs_review} to review`, t.draft && `${t.draft} draft`].filter(Boolean);
                  return parts.length ? parts.join(", ") : <span className="text-ink-mute">Not started</span>;
                };
                return (
                  <tr key={c.number} className="hover:bg-sky/50">
                    <td className={td}>
                      <Link href={`/admin/scriptures/bhagavad-gita/${c.number}`} className="font-semibold hover:underline">
                        {c.number}. {c.titleEn}
                      </Link>
                      <span className="block text-xs text-ink-mute">{c.verseCount} verses</span>
                    </td>
                    <td className={td}>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-sky">
                          <div className="h-full bg-royal" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="tabular-nums">
                          {c.verified}/{c.verseCount}
                        </span>
                      </div>
                    </td>
                    <td className={td}>{counts("en")}</td>
                    <td className={td}>{counts("hi")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      ) : d.needsReview.length === 0 ? (
        <Card className="p-6 text-center text-sm text-ink-soft">Nothing waits for review.</Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line">
              <tr>
                <th className={th}>Verse</th>
                <th className={th}>Text</th>
                <th className={th}>Language</th>
                <th className={th}>Last Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {d.needsReview.map((r, i) => {
                const href = r.verse === null ? `/admin/scriptures/bhagavad-gita/${r.chapter}` : `/admin/scriptures/bhagavad-gita/${r.chapter}/${r.verse}?lang=${r.lang}`;
                return (
                  <tr key={i} className="hover:bg-sky/50">
                    <td className={td}>
                      <Link href={href} className="font-semibold hover:underline">
                        {r.verse === null ? `Chapter ${r.chapter}` : `${r.chapter}.${r.verse}`}
                      </Link>
                    </td>
                    <td className={td}>{KIND_LABEL[r.kind]}</td>
                    <td className={td}>{LANG_LABEL[r.lang]}</td>
                    <td className={td}>{formatDate(r.updatedAt, true)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
