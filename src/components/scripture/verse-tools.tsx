"use client";
import { Bookmark, BookmarkCheck, Link2, Printer, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { LAST_KEY, useSavedVerses } from "./saved";

type Labels = { save: string; saved: string; copyLink: string; copied: string; share: string; print: string };

const btn = "inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-paper px-4 text-sm font-semibold text-ink transition-colors hover:border-ink";

/** Save, copy link, share and print for one verse. Also remembers it as the last verse read. */
export function VerseTools({ refId, title, labels }: { refId: string; title: string; labels: Labels }) {
  const { refs, ready, toggle } = useSavedVerses();
  const saved = refs.includes(refId);
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [say, setSay] = useState("");

  useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
    try {
      localStorage.setItem(LAST_KEY, refId);
    } catch {
      /* ignore */
    }
  }, [refId]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopied(true);
      setSay(labels.copied);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* clipboard blocked: nothing to do */
    }
  };

  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <button
        type="button"
        className={cn(btn, saved && "border-gold bg-gold-soft")}
        aria-pressed={saved}
        disabled={!ready}
        onClick={() => setSay(toggle(refId) ? labels.saved : labels.save)}
      >
        {saved ? <BookmarkCheck className="size-4" aria-hidden /> : <Bookmark className="size-4" aria-hidden />}
        {saved ? labels.saved : labels.save}
      </button>
      <button type="button" className={btn} onClick={copy}>
        <Link2 className="size-4" aria-hidden />
        {copied ? labels.copied : labels.copyLink}
      </button>
      {canShare && (
        <button type="button" className={btn} onClick={() => navigator.share({ title, url: location.href }).catch(() => {})}>
          <Share2 className="size-4" aria-hidden />
          {labels.share}
        </button>
      )}
      <button type="button" className={btn} onClick={() => window.print()}>
        <Printer className="size-4" aria-hidden />
        {labels.print}
      </button>
      <span className="sr-only" aria-live="polite">
        {say}
      </span>
    </div>
  );
}
