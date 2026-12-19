"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { fmt } from "@/content/defaults";
import { gitaPath } from "@/lib/scripture";
import { LAST_KEY, useSavedVerses } from "./saved";

/** Gita landing: "Continue Reading 2.47" and the reader's saved verses (nothing shown when there are none). */
export function SavedVerses({ title, continueLabel }: { title: string; continueLabel: string }) {
  const { refs, ready } = useSavedVerses();
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    try {
      const v = localStorage.getItem(LAST_KEY);
      setLast(v && /^\d{1,2}\.\d{1,2}$/.test(v) ? v : null);
    } catch {
      /* ignore */
    }
  }, []);
  const href = (r: string) => {
    const [c, v] = r.split(".").map(Number);
    return gitaPath(c, v);
  };
  if (!last && !(ready && refs.length)) return null;
  return (
    <div className="mt-8 flex flex-col gap-4">
      {last && (
        <Link href={href(last)} className="vv-btn vv-btn-primary inline-flex min-h-11 w-fit items-center rounded-[var(--radius-button)] px-5 font-semibold">
          {fmt(continueLabel, { ref: last })}
        </Link>
      )}
      {ready && refs.length > 0 && (
        <div>
          <h2 className="mb-2 text-base font-semibold">{title}</h2>
          <ul className="flex flex-wrap gap-2">
            {refs.map((r) => (
              <li key={r}>
                <Link href={href(r)} className="inline-flex min-h-11 min-w-14 items-center justify-center rounded-full border border-line px-3 text-sm font-semibold hover:border-ink">
                  {r}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
