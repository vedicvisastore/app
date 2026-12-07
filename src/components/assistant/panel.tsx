"use client";
/**
 * The store helper chat. No AI: a few guided paths (gift finder, order tracking, shipping, problems, talk to us)
 * plus a typing box that understands order problems in English or Hinglish and otherwise searches the store.
 * Product picks come from assistant.gifts / assistant.search (live prices, only things that can be bought now).
 * Anything that needs a person ends in a support ticket (logged in) or an email.
 */
import { ArrowRight, ArrowUp, ChevronRight, ExternalLink, Gift, LifeBuoy, MessageCircle, Package, RotateCcw, Truck, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { StatusPill } from "@/app/(store)/account/status-pill";
import { QuickAdd } from "@/components/product/quick-add";
import { useContent } from "@/components/site/content-context";
import { Media, Price, ProductArt, Spinner } from "@/components/ui";
import { fmt, type SiteContent } from "@/content/defaults";
import { intentOf, orderNumberIn, PROBLEM_TOPIC, type Budget, type GiftAnswers, type Love, type Moment, type Reason, type Who } from "@/lib/assistant";
import { useTRPCClient } from "@/lib/trpc/client";
import { cn, formatDate, INDIA_POST_TRACK_URL, inr, ORDER_STATUS_LABEL } from "@/lib/utils";
import type { Pick } from "@/server/assistant";
import { HelperMark } from "./mark";

export type Help = { supportEmail: string; deliveryDaysMin: number; deliveryDaysMax: number; freeShippingThreshold: number; shippingFee: number };

type Copy = SiteContent["assistant"];
type Problem = keyof typeof PROBLEM_TOPIC;
type OrderCard = {
  number: string;
  status: string;
  placedAt: Date | string;
  items: { name: string; qty: number }[];
  carrier: string | null;
  trackingNumber: string | null;
};
type Action = { label: string; href: string; external?: boolean; primary?: boolean };
type Msg =
  | { id: number; from: "me"; text: string }
  | { id: number; from: "bot"; text?: string; picks?: Pick[]; orders?: OrderCard[]; ordersLink?: boolean; trackForm?: { number?: string }; actions?: Action[] };
type Chip = { label: string; run: () => void };
type Step = "menu" | "who" | "moment" | "love" | "budget" | "gifted" | "problem" | "none";

const SHOWN = 3;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const wide = () => typeof window !== "undefined" && window.matchMedia("(min-width: 640px)").matches;

export default function Panel({ open, onClose, signedIn, help }: { open: boolean; onClose: () => void; signedIn: boolean; help: Help }) {
  const c = useContent().assistant;
  const client = useTRPCClient();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [step, setStep] = useState<Step>("menu");
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const nextId = useRef(1);
  const gift = useRef<Partial<GiftAnswers>>({});
  const giftPicks = useRef<{ all: Pick[]; shown: number }>({ all: [], shown: 0 });
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  const push = useCallback((m: Omit<Msg, "id">) => setMsgs((all) => [...all, { ...m, id: nextId.current++ } as Msg]), []);
  /** The bot "types" for a moment before answering, so replies don't flash in. */
  const say = useCallback(
    async (m: Omit<Extract<Msg, { from: "bot" }>, "id" | "from">, next: Step = "menu", delay = 450) => {
      setBusy(true);
      await wait(delay);
      push({ from: "bot", ...m });
      setBusy(false);
      setStep(next);
    },
    [push],
  );

  /** Back to the welcome screen. */
  const restart = () => {
    setMsgs([]);
    setStep("menu");
    setBusy(false);
    gift.current = {};
  };

  // Focus: the typing box on computers; the close button on phones (so the keyboard doesn't jump up).
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => (window.matchMedia("(pointer: fine)").matches ? input.current : closeBtn.current)?.focus(), 60);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  // Keep the newest message in view; a tall one (product picks) is shown from its top.
  useEffect(() => {
    const box = list.current;
    const all = box?.querySelectorAll<HTMLElement>("[data-msg]");
    const last = all?.[all.length - 1];
    if (!box || !last) return;
    box.scrollTop = last.offsetHeight > box.clientHeight * 0.7 ? last.offsetTop - 12 : box.scrollHeight;
  }, [msgs, busy]);

  // ---- Paths ----
  const supportHref = (topic: string, order?: string | null) => {
    const to = `/account?tab=support&new=1&topic=${topic}${order ? `&order=${order}` : ""}`;
    return signedIn ? to : `/login?next=${encodeURIComponent(to)}`;
  };
  const helpActions = (topic: string, order?: string | null): Action[] => [
    { label: signedIn ? c.ticketButton : c.ticketLogin, href: supportHref(topic, order), primary: true },
    { label: c.emailButton, href: `mailto:${help.supportEmail}`, external: true },
  ];

  const startGift = () => {
    gift.current = {};
    say({ text: c.askWho }, "who", 300);
  };

  const showGiftPicks = async (more = false) => {
    const g = giftPicks.current;
    if (!more) {
      setBusy(true);
      try {
        const res = await client.assistant.gifts.query(gift.current as GiftAnswers);
        g.all = res.picks;
        g.shown = 0;
      } catch (e) {
        setBusy(false);
        return say({ text: e instanceof Error ? e.message : c.noResults }, "menu", 0);
      }
    }
    const picks = g.all.slice(g.shown, g.shown + SHOWN);
    g.shown += picks.length;
    if (!picks.length) return say({ text: c.noResults, actions: [{ label: c.browse, href: "/shop" }] }, "gifted");
    await say({ text: more ? undefined : c.results, picks, actions: more || g.shown < g.all.length ? undefined : [{ label: c.browse, href: "/shop" }] }, "gifted", more ? 250 : 650);
  };

  const track = async (number?: string | null) => {
    if (!signedIn) return say({ text: c.trackAsk, trackForm: { number: number ?? undefined } }, "none");
    setBusy(true);
    try {
      const all = await client.account.orders.query();
      const mine = number ? all.filter((o) => o.number === number) : [];
      const show = (mine.length ? mine : all).slice(0, 3).map((o) => ({ number: o.number, status: o.status, placedAt: o.createdAt, items: o.items, carrier: o.carrier, trackingNumber: o.trackingNumber }));
      await say(show.length ? { text: c.ordersIntro, orders: show, ordersLink: all.length > show.length } : { text: c.ordersNone, actions: [{ label: c.browse, href: "/shop" }] }, "menu", 200);
    } catch {
      await say({ text: c.trackAsk, trackForm: { number: number ?? undefined } }, "none", 0);
    }
  };

  const shipping = () =>
    say(
      {
        text: fmt(c.shippingAnswer, { min: help.deliveryDaysMin, max: help.deliveryDaysMax, threshold: inr(help.freeShippingThreshold), fee: inr(help.shippingFee) }),
        actions: [{ label: c.shippingLink, href: "/shipping" }],
      },
      "menu",
    );

  const problem = (p: Problem, order?: string | null) => {
    const text = { damaged: c.answerDamaged, payment: c.answerPayment, late: fmt(c.answerLate, { min: help.deliveryDaysMin, max: help.deliveryDaysMax }), change: c.answerChange, other: c.answerOther }[p];
    return say({ text, actions: helpActions(PROBLEM_TOPIC[p], order) }, "menu");
  };

  const talk = () => say({ text: c.talkAnswer, actions: helpActions("other") }, "menu");

  const search = async (q: string) => {
    setBusy(true);
    try {
      const res = await client.assistant.search.query({ q });
      const picks = res.picks.slice(0, 4);
      if (!picks.length) return say({ text: c.searchNone }, "menu", 250);
      const giftLike = /\b(gift|gifts|tohfa|present|uphaar|surprise)\b/i.test(q);
      await say({ text: giftLike ? c.searchGift : c.searchResults, picks, actions: [{ label: c.browse, href: `/shop?q=${encodeURIComponent((res.words || q).slice(0, 80))}` }] }, "menu", 400);
      } catch (e) {
      await say({ text: e instanceof Error ? e.message : c.searchNone }, "menu", 0);
    }
  };

  /** A tapped choice shows as the shopper's own message, then runs. */
  const choose = (label: string, run: () => void) => () => {
    if (busy) return;
    push({ from: "me", text: label });
    setStep("none");
    run();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    ask(text);
  };
  const examples = c.examples.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 4);

  /** A typed (or example) question: order problems by intent, anything else is a product search. */
  const ask = (raw: string) => {
    const q = raw.trim().slice(0, 120);
    if (!q || busy) return;
    setText("");
    push({ from: "me", text: q });
    setStep("none");
    const order = orderNumberIn(q);
    const intent = intentOf(q);
    if (intent === "track") return track(order);
    if (intent === "shipping") return shipping();
    if (intent === "human") return talk();
    if (intent) return problem(intent, order);
    return search(q);
  };

  // ---- Choices for the current step ----
  const chips: Chip[] = (() => {
    const menu: Chip[] = [
      { label: c.menuGift, run: startGift },
      { label: c.menuTrack, run: () => track() },
      { label: c.menuShipping, run: shipping },
      { label: c.menuProblem, run: () => say({ text: c.problemAsk }, "problem", 300) },
      { label: c.menuTalk, run: talk },
    ];
    const pick = <K extends keyof GiftAnswers>(key: K, value: GiftAnswers[K], next: () => void) => () => {
      gift.current = { ...gift.current, [key]: value };
      next();
    };
    const askMoment = () => say({ text: c.askMoment }, "moment", 300);
    const askLove = () => say({ text: gift.current.who === "me" ? c.askLoveMe : c.askLove }, "love", 300);
    const askBudget = () => say({ text: c.askBudget }, "budget", 300);
    switch (step) {
      case "menu":
        // After an answer, a short list; the rest is on the welcome screen (Start Over) or can be typed.
        return [menu[0], menu[1], menu[4]];
      case "who":
        return (
          [
            ["me", c.whoMe],
            ["elder", c.whoElder],
            ["friend", c.whoFriend],
            ["kids", c.whoKids],
            ["special", c.whoSpecial],
          ] as [Who, string][]
        ).map(([v, label]) => ({ label, run: pick("who", v, askMoment) }));
      case "moment":
        return (
          [
            ["daily", c.momentDaily],
            ["festival", c.momentFestival],
            ["celebration", c.momentCelebration],
            ["home", c.momentHome],
            ["anytime", c.momentAnytime],
          ] as [Moment, string][]
        ).map(([v, label]) => ({ label, run: pick("moment", v, askLove) }));
      case "love":
        return (
          [
            ["japa", c.loveJapa],
            ["shringar", c.loveShringar],
            ["decor", c.loveDecor],
            ["reading", c.loveReading],
            ["surprise", c.loveSurprise],
          ] as [Love, string][]
        ).map(([v, label]) => ({ label, run: pick("love", v, askBudget) }));
      case "budget":
        return (
          [
            ["u300", c.budgetU300],
            ["u700", c.budgetU700],
            ["u1500", c.budgetU1500],
            ["above", c.budgetAbove],
            ["any", c.budgetAny],
          ] as [Budget, string][]
        ).map(([v, label]) => ({ label, run: pick("budget", v, () => showGiftPicks()) }));
      case "gifted":
        return [
          ...(giftPicks.current.shown < giftPicks.current.all.length ? [{ label: c.showMore, run: () => showGiftPicks(true) }] : []),
          { label: c.otherBudget, run: askBudget },
          { label: c.giftAgain, run: startGift },
          { label: c.menuTalk, run: talk },
        ];
      case "problem":
        return (
          [
            ["damaged", c.problemDamaged],
            ["payment", c.problemPayment],
            ["late", c.problemLate],
            ["change", c.problemChange],
            ["other", c.problemOther],
          ] as [Problem, string][]
        ).map(([v, label]) => ({ label, run: () => problem(v) }));
      default:
        return [];
    }
  })();

  const closeOnPhone = () => !wide() && onClose();
  const home = msgs.length === 0;
  const rows = [
    { label: c.menuGift, sub: c.giftSub, Icon: Gift, run: startGift },
    { label: c.menuTrack, sub: c.trackSub, Icon: Package, run: () => track() },
    { label: c.menuShipping, sub: c.shippingSub, Icon: Truck, run: shipping },
    { label: c.menuProblem, sub: c.problemSub, Icon: LifeBuoy, run: () => say({ text: c.problemAsk }, "problem", 300) },
    { label: c.menuTalk, sub: c.talkSub, Icon: MessageCircle, run: talk },
  ];

  return (
    <div hidden={!open}>
      {/* Phones: a bottom sheet over a dimmed page. Computers: a card above the button. */}
      <div className="fixed inset-0 z-[355] bg-ink/30 sm:hidden" onClick={onClose} aria-hidden />
      <section
        role="dialog"
        aria-label={c.name}
        className={cn(
          "vv-helper-panel fixed inset-x-0 bottom-0 z-[360] flex h-[min(86svh,680px)] flex-col overflow-hidden rounded-t-2xl bg-paper text-ink shadow-float ring-1 ring-line",
          "sm:inset-x-auto sm:right-6 sm:bottom-[calc(5.5rem+max(var(--vv-bottom-bar,0px),env(safe-area-inset-bottom,0px)))] sm:h-[min(620px,calc(100svh-7.5rem-var(--vv-bottom-bar,0px)))] sm:w-[380px] sm:rounded-2xl",
        )}
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-line py-3 pr-2 pl-4">
          <HelperMark thinking={busy} className="size-9" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] leading-tight font-semibold">{c.name}</p>
            <p className="truncate text-xs text-ink-mute">{c.role}</p>
          </div>
          {!home && (
            <button type="button" onClick={restart} className="grid size-9 place-items-center rounded-full text-ink-mute hover:bg-paper-2 hover:text-ink" aria-label={c.restart} title={c.restart}>
              <RotateCcw className="size-4" />
            </button>
          )}
          <button ref={closeBtn} type="button" onClick={onClose} className="grid size-9 place-items-center rounded-full text-ink-mute hover:bg-paper-2 hover:text-ink" aria-label={c.close}>
            <X className="size-[1.125rem]" />
          </button>
        </header>

        <div ref={list} role="log" aria-live="polite" className="relative flex-1 overflow-y-auto overscroll-contain">
          {home ? (
            <div className="vv-helper-msg px-5 pt-6 pb-5">
              <p className="text-[1.375rem] leading-tight font-semibold tracking-tight">{fmt(c.homeTitle, { name: c.name })}</p>
              <p className="mt-1.5 text-sm text-ink-soft">{c.homeLine}</p>
              <ul className="mt-5 divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
                {rows.map(({ label, sub, Icon, run }) => (
                  <li key={label}>
                    <button type="button" onClick={choose(label, run)} className="group flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-paper-2">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-paper-2 text-shyam transition-colors group-hover:bg-paper">
                        <Icon className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{label}</span>
                        <span className="block truncate text-xs text-ink-mute">{sub}</span>
                      </span>
                      <ChevronRight className="size-4 text-ink-mute transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
              {examples.length > 0 && (
                <div className="mt-6">
                  <p className="text-xs text-ink-mute">{c.examplesTitle}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {examples.map((q) => (
                      <button key={q} type="button" onClick={() => ask(q)} className="rounded-full px-3 py-1.5 text-[13px] text-ink-soft ring-1 ring-line transition-colors hover:bg-paper-2 hover:text-ink">
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 px-4 py-4">
              {msgs.map((m) =>
                m.from === "me" ? (
                  <p key={m.id} data-msg className="vv-helper-msg ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-md bg-shyam px-3.5 py-2 text-sm text-white">
                    {m.text}
                  </p>
                ) : (
                  <div key={m.id} data-msg className="vv-helper-msg space-y-2">
                    {m.text && <p className="w-fit max-w-[88%] rounded-2xl rounded-bl-md bg-paper-2 px-3.5 py-2.5 text-sm leading-relaxed">{m.text}</p>}
                    {m.picks && (
                      <ul className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
                        {m.picks.map((p) => (
                          <PickCard key={p.id} p={p} c={c} forMe={gift.current.who === "me"} onNavigate={closeOnPhone} />
                        ))}
                      </ul>
                    )}
                    {m.orders && <Orders orders={m.orders} more={!!m.ordersLink} c={c} supportHref={supportHref} onNavigate={closeOnPhone} />}
                    {m.trackForm && <TrackForm c={c} initial={m.trackForm.number} supportHref={supportHref} onNavigate={closeOnPhone} />}
                    {m.actions && <Actions actions={m.actions} onNavigate={closeOnPhone} />}
                  </div>
                ),
              )}
              {busy && (
                <p className="vv-helper-dots flex w-fit gap-1 rounded-2xl rounded-bl-md bg-paper-2 px-4 py-3.5" role="status" aria-label={c.thinking}>
                  <span className="size-1.5 rounded-full bg-ink-mute" />
                  <span className="size-1.5 rounded-full bg-ink-mute" />
                  <span className="size-1.5 rounded-full bg-ink-mute" />
                </p>
              )}
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-line pb-[env(safe-area-inset-bottom)]">
          {!home && chips.length > 0 && !busy && (
            <div className="flex flex-wrap gap-1.5 px-4 pt-3">
              {chips.map((ch) => (
                <button
                  key={ch.label}
                  type="button"
                  onClick={choose(ch.label, ch.run)}
                  className="rounded-full px-3 py-1.5 text-[13px] font-medium text-ink ring-1 ring-line transition-colors hover:bg-paper-2"
                >
                  {ch.label}
                </button>
              ))}
            </div>
          )}
          <form onSubmit={submit} className="flex items-center gap-2 px-3 py-3">
            <input
              ref={input}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={120}
              placeholder={c.placeholder}
              aria-label={c.placeholder}
              className="h-11 min-w-0 flex-1 rounded-full bg-paper-2 px-4 text-base outline-none placeholder:text-ink-mute focus:ring-1 focus:ring-shyam/40 sm:h-10 sm:text-sm"
            />
            <button type="submit" disabled={!text.trim() || busy} aria-label={c.send} className="grid size-11 shrink-0 place-items-center rounded-full bg-shyam text-white transition-opacity disabled:opacity-30 sm:size-10">
              <ArrowUp className="size-4" />
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}

function reasonText(c: Copy, r: Reason, p: Pick, forMe: boolean) {
  switch (r) {
    case "box":
      return fmt(c.reasonBox, { count: p.itemCount });
    case "match":
      return forMe ? c.reasonMatchMe : c.reasonMatch;
    case "popular":
      return c.reasonPopular;
    case "offer":
      return c.reasonOffer;
    case "budget":
      return c.reasonBudget;
    case "over":
      return c.reasonOver;
    case "under":
      return c.reasonUnder;
    default:
      return null;
  }
}

function PickCard({ p, c, forMe, onNavigate }: { p: Pick; c: Copy; forMe: boolean; onNavigate: () => void }) {
  const why = reasonText(c, p.reason, p, forMe);
  return (
    <li className="flex items-center gap-3 bg-paper p-2.5 pr-3">
      <Link href={`/p/${p.slug}`} onClick={onNavigate} className="size-14 shrink-0 overflow-hidden rounded-lg bg-paper-2" tabIndex={-1} aria-hidden>
        {p.image ? <Media src={p.image} alt="" sizes="64px" className="size-full object-cover" /> : <ProductArt name={p.name} seed={p.id} />}
      </Link>
      <div className="min-w-0 flex-1">
        <Link href={`/p/${p.slug}`} onClick={onNavigate} className="line-clamp-2 text-sm leading-snug font-semibold hover:underline">
          {p.name}
        </Link>
        {why && <p className="mt-0.5 text-xs text-ink-mute">{why}</p>}
        <Price price={p.price} mrp={p.mrp} size="sm" className="mt-1" />
      </div>
      <QuickAdd productId={p.id} name={p.name} />
    </li>
  );
}

function Actions({ actions, onNavigate }: { actions: Action[]; onNavigate: () => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {actions.map((a) => {
        const cls = cn(
          "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors",
          a.primary ? "bg-shyam text-white hover:opacity-90" : "text-ink ring-1 ring-line hover:bg-paper-2",
        );
        return a.external ? (
          <a key={a.label} href={a.href} className={cls}>
            {a.label} <ExternalLink className="size-3.5" />
          </a>
        ) : (
          <Link key={a.label} href={a.href} onClick={onNavigate} className={cls}>
            {a.label} <ArrowRight className="size-3.5" />
          </Link>
        );
      })}
    </div>
  );
}

function OrderBox({ o, c, supportHref, onNavigate, own }: { o: OrderCard; c: Copy; supportHref: (topic: string, order?: string | null) => string; onNavigate: () => void; own: boolean }) {
  const first = o.items[0];
  const summary = first ? `${first.name}${first.qty > 1 ? ` × ${first.qty}` : ""}${o.items.length > 1 ? ` + ${o.items.length - 1}` : ""}` : "";
  return (
    <li className="rounded-xl bg-paper p-3.5 ring-1 ring-line">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold tabular-nums">{o.number}</p>
        <StatusPill status={o.status} label={ORDER_STATUS_LABEL[o.status] ?? o.status} />
      </div>
      <p className="mt-0.5 text-xs text-ink-mute">{formatDate(o.placedAt)}</p>
      {summary && <p className="mt-1.5 line-clamp-2 text-sm text-ink-soft">{summary}</p>}
      {o.trackingNumber && (
        <p className="mt-2 text-sm">
          {fmt(c.trackingLine, { carrier: o.carrier ?? "India Post", tracking: o.trackingNumber })}{" "}
          <a href={INDIA_POST_TRACK_URL} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
            {c.trackOnIndiaPost}
          </a>
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {own && (
          <Link href={`/account/orders/${o.number}`} onClick={onNavigate} className="inline-flex h-9 items-center rounded-full bg-shyam px-3.5 text-[13px] font-semibold text-white hover:opacity-90">
            {c.viewOrder}
          </Link>
        )}
        <Link href={supportHref("order", o.number)} onClick={onNavigate} className="inline-flex h-9 items-center rounded-full px-3.5 text-[13px] font-semibold ring-1 ring-line hover:bg-paper-2">
          {c.orderHelp}
        </Link>
      </div>
    </li>
  );
}

function Orders({ orders, more, c, supportHref, onNavigate }: { orders: OrderCard[]; more: boolean; c: Copy; supportHref: (topic: string, order?: string | null) => string; onNavigate: () => void }) {
  return (
    <>
      <ul className="space-y-2">
        {orders.map((o) => (
          <OrderBox key={o.number} o={o} c={c} supportHref={supportHref} onNavigate={onNavigate} own />
        ))}
      </ul>
      {more && <Actions actions={[{ label: c.allOrders, href: "/account" }]} onNavigate={onNavigate} />}
    </>
  );
}

function TrackForm({ c, initial, supportHref, onNavigate }: { c: Copy; initial?: string; supportHref: (topic: string, order?: string | null) => string; onNavigate: () => void }) {
  const client = useTRPCClient();
  const [number, setNumber] = useState(initial ?? "");
  const [email, setEmail] = useState("");
  const [state, setState] = useState<{ busy?: boolean; error?: string; order?: OrderCard }>({});
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state.busy) return;
    setState({ busy: true });
    try {
      const o = await client.track.order.mutate({ number: number.trim(), email: email.trim() });
      setState({ order: { number: o.number, status: o.status, placedAt: o.placedAt, items: o.items, carrier: o.carrier, trackingNumber: o.trackingNumber } });
    } catch (err) {
      setState({ error: err instanceof Error ? err.message : String(err) });
    }
  };
  if (state.order)
    return (
      <ul>
        <OrderBox o={state.order} c={c} supportHref={supportHref} onNavigate={onNavigate} own={false} />
      </ul>
    );
  const field = "h-11 w-full rounded-lg bg-paper-2 px-3 text-base outline-none focus:ring-1 focus:ring-shyam/40 sm:h-10 sm:text-sm";
  return (
    <form onSubmit={go} className="space-y-2.5 rounded-xl p-3.5 ring-1 ring-line">
      <label className="block text-xs text-ink-mute">
        {c.trackNumber}
        <input value={number} onChange={(e) => setNumber(e.target.value)} required maxLength={20} placeholder="VV-XXXXXX" autoCapitalize="characters" className={cn(field, "mt-1")} />
      </label>
      <label className="block text-xs text-ink-mute">
        {c.trackEmail}
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={160} autoComplete="email" className={cn(field, "mt-1")} />
      </label>
      {state.error && <p className="text-sm text-gulal">{state.error}</p>}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="submit" disabled={state.busy} className="inline-flex h-9 items-center gap-2 rounded-full bg-shyam px-4 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-60">
          {state.busy && <Spinner className="text-white" />} {c.trackButton}
        </button>
        <Link href={`/login?next=${encodeURIComponent("/account")}`} onClick={onNavigate} className="text-[13px] font-semibold text-ink-soft underline">
          {c.trackLogin}
        </Link>
      </div>
    </form>
  );
}
