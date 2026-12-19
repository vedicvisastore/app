"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LANG_COOKIE, type Lang } from "@/lib/scripture";
import { cn } from "@/lib/utils";

/** English / हिंदी switch for the scripture pages only (cookie limited to /scriptures). */
export function LangSwitch({ lang, label }: { lang: Lang; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const pick = (l: Lang) => {
    if (l === lang) return;
    document.cookie = `${LANG_COOKIE}=${l}; path=/scriptures; max-age=31536000; samesite=lax`;
    start(() => router.refresh());
  };
  return (
    <div role="group" aria-label={label} aria-busy={pending} className="inline-flex rounded-full border border-line bg-paper p-1 print:hidden">
      {(
        [
          ["en", "English"],
          ["hi", "हिंदी"],
        ] as const
      ).map(([l, name]) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={lang === l}
          onClick={() => pick(l)}
          className={cn("min-h-11 min-w-20 rounded-full px-4 text-sm font-semibold transition-colors", lang === l ? "bg-shyam text-on-shyam" : "text-ink-soft hover:text-ink")}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
