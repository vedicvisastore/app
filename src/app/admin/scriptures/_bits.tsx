"use client";
import type { TextStatus } from "@/lib/scripture";
import { STATUS_LABEL } from "@/lib/scripture";
import { cn } from "@/lib/utils";

const TONE: Record<TextStatus, string> = {
  draft: "bg-sky text-ink-soft",
  needs_review: "bg-gold-soft text-gold-ink",
  approved: "bg-royal/10 text-royal",
  published: "bg-mor/12 text-mor",
};

export function StatusChip({ status, live, className }: { status: TextStatus | null; live?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap", status ? TONE[status] : "bg-sky text-ink-mute", className)}>
      {status ? STATUS_LABEL[status] : "Not Written"}
      {live && status !== "published" && <span className="font-normal">· older copy live</span>}
    </span>
  );
}

export const KIND_LABEL = { translation: "Translation", word_meanings: "Word Meanings", explanation: "Explanation", summary: "Chapter Summary" } as const;
export const LANG_LABEL = { en: "English", hi: "Hindi" } as const;
