"use client";
/**
 * Store helper launcher (bottom right): a small round button with the helper's sun mark. The chat itself loads only
 * when it is first opened, so pages don't pay for it. Turned off entirely with Admin → Settings → Store Helper
 * Chat. Not shown where it would get in the way of paying or logging in.
 */
import "./assistant.css";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useContent } from "@/components/site/content-context";
import { HelperMark } from "./mark";
import type { Help } from "./panel";

const Panel = dynamic(() => import("./panel"), { ssr: false });


const HIDE_ON = [/^\/cart/, /^\/checkout/, /^\/login/];
const NUDGE_KEY = "vv-helper-nudge";
const NUDGE_AFTER_MS = 8000;
const NUDGE_FOR_MS = 14000;

export function Assistant({ signedIn, help }: { signedIn: boolean; help: Help }) {
  const c = useContent().assistant;
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [nudge, setNudge] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const hidden = HIDE_ON.some((re) => re.test(path));

  // A small speech bubble once a day, after the shopper has been on the page a little while.
  useEffect(() => {
    if (hidden || open) return;
    const today = new Date().toDateString();
    try {
      if (localStorage.getItem(NUDGE_KEY) === today) return;
    } catch {
      return;
    }
    const show = setTimeout(() => {
      setNudge(true);
      try {
        localStorage.setItem(NUDGE_KEY, today);
      } catch {}
    }, NUDGE_AFTER_MS);
    return () => clearTimeout(show);
  }, [hidden, open]);
  useEffect(() => {
    if (!nudge) return;
    const t = setTimeout(() => setNudge(false), NUDGE_FOR_MS);
    return () => clearTimeout(t);
  }, [nudge]);

  if (hidden) return null;

  const toggle = () => {
    setNudge(false);
    setLoaded(true);
    setOpen((o) => !o);
  };

  return (
    <>
      <div className="pointer-events-none fixed right-4 z-[350] flex items-end gap-3 sm:right-6" style={{ bottom: "calc(1rem + max(var(--vv-bottom-bar, 0px), env(safe-area-inset-bottom, 0px)))" }}>
        {nudge && !open && (
          <div className="vv-helper-in pointer-events-auto relative mb-1.5 flex max-w-[15rem] items-start gap-1 rounded-xl bg-paper py-2 pr-1 pl-3 text-[13px] leading-snug text-ink shadow-float ring-1 ring-line">
            <button type="button" onClick={toggle} className="py-0.5 text-left">
              {c.nudge}
            </button>
            <button type="button" onClick={() => setNudge(false)} aria-label={c.close} className="grid size-7 shrink-0 place-items-center rounded-full text-ink-mute hover:bg-paper-2 hover:text-ink">
              <X className="size-3.5" />
            </button>
          </div>
        )}
        <button
          ref={button}
          type="button"
          onClick={toggle}
          onPointerEnter={() => setLoaded(true)}
          aria-label={open ? c.close : c.openLabel}
          aria-expanded={open}
          className="vv-helper-launch vv-helper-in pointer-events-auto grid size-14 shrink-0 place-items-center rounded-full bg-shyam text-white shadow-float ring-1 ring-white/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-royal"
        >
          {open ? <X className="size-5" /> : <HelperMark className="size-14" />}
        </button>
      </div>
      {loaded && (
        <Panel
          open={open}
          signedIn={signedIn}
          help={help}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}
