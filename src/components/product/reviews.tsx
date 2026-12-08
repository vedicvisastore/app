"use client";
/**
 * Product page reviews ("What Devotees Say"). Sits right after What's Inside / videos, before the story: once a shopper
 * knows what it is and what's inside, the next question is "is it good?".
 * Summary + first page come from the server (in the HTML); "Show More" pages in. Reviews are quote cards: phones swipe
 * them sideways (keeps the page short), wider screens show 2 or 3 across. No counts, no star breakdown, no source or
 * "Verified Buyer" tags (owner). Logged-in buyers write or edit their own review in a sheet (bottom sheet on phones).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, PenLine, Pin, Star, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { fmt } from "@/content/defaults";
import { REVIEW_BODY_MAX, REVIEW_BODY_MIN, REVIEW_TITLE_MAX, ratingText } from "@/lib/reviews";
import { useTRPC } from "@/lib/trpc/client";
import { TAG_RE } from "@/lib/stega";
import { cn } from "@/lib/utils";
import type { ProductReviewData, PublicReview } from "@/server/reviews";
import { useContent } from "../site/content-context";
import { Button, Container, Spinner } from "../ui";
import { PhotoField, ReviewPhotoRow } from "./review-photos";
import { Stars } from "./stars";

type Copy = ReturnType<typeof useContent>["reviews"];

const starsText = (n: number, copy: Copy) => (n === 1 ? copy.oneStar : fmt(copy.manyStars, { count: n }));

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** Quiet text action (write, edit, log in): never a big pill, the reviews are the point. */
const actionCls =
  "inline-flex min-h-11 items-center gap-2 text-[0.9375rem] font-bold text-royal underline decoration-royal/30 underline-offset-4 transition-colors hover:decoration-royal";

export function ProductReviews({ productId, slug, initial }: { productId: number; slug: string; initial: ProductReviewData }) {
  const copy = useContent().reviews;
  const trpc = useTRPC();
  const [extra, setExtra] = useState<PublicReview[]>([]);
  const [hasMore, setHasMore] = useState(initial.hasMore);
  const [loading, setLoading] = useState(false);
  // After "Show More", focus moves to the first newly loaded card (keyboard and screen reader users land on it).
  const [focusFrom, setFocusFrom] = useState<number | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const qc = useQueryClient();
  const items = [...initial.items, ...extra.filter((e) => !initial.items.some((i) => i.id === e.id))];

  const loadMore = async () => {
    setLoading(true);
    try {
      const r = await qc.fetchQuery(trpc.reviews.list.queryOptions({ productId, offset: items.length }));
      setFocusFrom(r.items.length ? items.length : null);
      setExtra((x) => [...x, ...r.items]);
      setHasMore(r.hasMore);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (focusFrom === null) return;
    list.current?.querySelectorAll<HTMLElement>("article")[focusFrom]?.focus({ preventScroll: false });
    setFocusFrom(null);
  }, [focusFrom, extra]);

  const write = <WriteArea productId={productId} slug={slug} copy={copy} />;
  // Visual edit mode tags copy with zero-width characters: strip them so an emptied kicker really hides.
  const kicker = copy.kicker?.replace(TAG_RE, "").trim() ? copy.kicker : "";

  // No reviews yet: one slim line with the write action, not a big empty section.
  if (initial.count === 0)
    return (
      <section id="reviews" aria-labelledby="reviews-title" className="scroll-mt-28 pt-[var(--section-gap-s)]" data-s="product.reviews">
        <Container>
          <div className="flex flex-col gap-2 border-y border-line py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <div className="min-w-0">
              <h2 id="reviews-title" className="font-sans text-base font-bold tracking-normal">
                {copy.firstTitle}
              </h2>
              <p className="text-sm text-ink-soft">{copy.none}</p>
            </div>
            <div className="shrink-0">{write}</div>
          </div>
        </Container>
      </section>
    );

  const rating = ratingText(initial.average);
  return (
    <section id="reviews" aria-labelledby="reviews-title" className="scroll-mt-28 pt-[var(--section-gap)]" data-s="product.reviews">
      {/* Phones: heading, cards, then the write action (proof first). sm and up: the action sits top right. */}
      <Container className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-8">
        <header className="min-w-0 sm:self-end">
          <div>
            {kicker && (
              <p className="deva text-lg text-gulal" lang="hi">
                {kicker}
              </p>
            )}
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h2 id="reviews-title" className="text-[length:clamp(1.6rem,1.3rem_+_1.2vw,2.25rem)]">
                {copy.title}
              </h2>
              <p className="inline-flex items-center gap-2">
                <Stars value={initial.average} size="size-[1.05rem]" />
                <span className="font-display text-xl leading-none text-ink" aria-hidden>
                  {rating}
                </span>
                <span className="sr-only">{fmt(copy.ratedSr, { rating })}</span>
              </p>
            </div>
          </div>
        </header>
        <div className="order-last mt-3 sm:order-none sm:mt-0 sm:self-end sm:text-right">{write}</div>

        <ul
          ref={list}
          role="list"
          tabIndex={0}
          aria-label={copy.listLabel}
          className={cn(
            // Phones: one row that swipes sideways, the next card peeking in. sm and up: a plain grid.
            "no-scrollbar -mx-[var(--gutter)] mt-5 flex sm:col-span-2 snap-x snap-mandatory scroll-px-[var(--gutter)] gap-3 overflow-x-auto px-[var(--gutter)] pt-1 pb-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-royal",
            "sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3 lg:gap-5",
          )}
        >
          {items.map((r) => (
            <ReviewCard key={r.id} r={r} copy={copy} only={items.length === 1 && !hasMore} />
          ))}
          {hasMore && (
            <li className="flex w-[44%] shrink-0 snap-start sm:hidden">
              <button
                type="button"
                onClick={loadMore}
                disabled={loading}
                aria-busy={loading}
                className="flex w-full flex-col items-center justify-center gap-3 rounded-[var(--radius-card)] border border-dashed border-line p-4 text-center text-sm font-bold text-royal"
              >
                {loading ? (
                  <Spinner />
                ) : (
                  <>
                    <span className="grid size-11 place-items-center rounded-full bg-paper-2">
                      <ArrowRight className="size-5" aria-hidden />
                    </span>
                    {copy.showMore}
                  </>
                )}
              </button>
            </li>
          )}
        </ul>
        {hasMore && (
          <div className="mt-6 hidden justify-center sm:col-span-2 sm:flex">
            <Button variant="outline" size="sm" className="min-h-11" onClick={loadMore} disabled={loading} aria-busy={loading}>
              {loading ? <Spinner /> : copy.showMore}
            </Button>
          </div>
        )}
      </Container>
    </section>
  );
}

function ReviewCard({ r, copy, only }: { r: PublicReview; copy: Copy; only: boolean }) {
  const readMore = useContent().product;
  // Folded to 4 lines; "Read More" only when the text really runs past them (measured).
  const text = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(r.body.length > 220);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const el = text.current;
    if (!el || open) return;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);
  const initial = r.name.trim().charAt(0).toUpperCase() || "?";
  return (
    <li className={cn("flex shrink-0 snap-start sm:w-auto", only ? "w-full" : "w-[84%]")}>
      <article tabIndex={-1} className="relative flex scroll-mt-32 outline-none focus-visible:ring-2 focus-visible:ring-royal w-full flex-col rounded-[var(--radius-card)] border border-line bg-paper-2/60 p-5 sm:p-6">
        <span aria-hidden className="pointer-events-none absolute top-3 right-5 font-display text-6xl leading-none text-gold/35 select-none">
          “
        </span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pr-10">
          <Stars value={r.rating} />
          <span className="sr-only">{fmt(copy.outOfFive, { rating: r.rating })}</span>
          {r.pinned && (
            <span className="inline-flex items-center gap-1 text-xs font-bold tracking-[0.06em] text-gold-ink uppercase">
              <Pin className="size-3" aria-hidden />
              {copy.pinned}
            </span>
          )}
        </div>
        {r.title && <h3 className="mt-3 max-w-none font-sans text-base leading-snug font-bold tracking-normal">{r.title}</h3>}
        <p ref={text} className={cn("leading-relaxed whitespace-pre-line text-ink", r.title ? "mt-1.5" : "mt-3", !open && "line-clamp-4")}>
          {r.body}
        </p>
        {(long || open) && (
          <button type="button" className="-mb-3 min-h-11 self-start text-sm font-bold text-royal" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? readMore.readLess : readMore.readMore}
          </button>
        )}
        <ReviewPhotoRow images={r.images} name={r.name} copy={copy} />
        <footer className="mt-auto flex items-center gap-3 pt-5">
          <span aria-hidden className="arch grid h-11 w-9 shrink-0 place-items-center bg-shyam pt-2 font-display text-base text-white">
            {initial}
          </span>
          <span className="min-w-0 text-sm leading-tight">
            <span className="block truncate font-bold text-ink">{r.name}</span>
            <time dateTime={r.date} className="text-ink-mute">
              {dateFmt.format(new Date(r.date))}
            </time>
          </span>
        </footer>
      </article>
    </li>
  );
}

/** The write / edit / log in / only-buyers action in the section header, plus the note on the shopper's own review. */
function WriteArea({ productId, slug, copy }: { productId: number; slug: string; copy: Copy }) {
  const trpc = useTRPC();
  const me = useQuery(trpc.auth.me.queryOptions());
  const mine = useQuery({ ...trpc.reviews.mine.queryOptions({ productId }), enabled: !!me.data });
  const [editing, setEditing] = useState(false);
  const [sent, setSent] = useState<"pending" | "approved" | null>(null);

  if (me.isPending) return <div className="h-11" aria-hidden />;
  if (!me.data)
    return (
      <Link href={`/login?next=${encodeURIComponent(`/p/${slug}#reviews`)}`} className={actionCls}>
        <PenLine className="size-4" aria-hidden />
        {copy.loginToWrite}
      </Link>
    );
  if (mine.isPending) return <div className="h-11" aria-hidden />;
  const m = mine.data;
  if (!m?.canReview) return <p className="max-w-xs text-sm text-ink-mute">{copy.onlyBuyers}</p>;

  const note = sent ? (sent === "approved" ? copy.thanksLive : copy.thanksPending) : m.review?.status === "pending" ? copy.yoursPending : m.review?.status === "hidden" ? copy.yoursHidden : null;
  return (
    <div>
      <button type="button" className={actionCls} onClick={() => setEditing(true)}>
        <PenLine className="size-4" aria-hidden />
        {m.review ? copy.edit : copy.write}
      </button>
      {note && (
        <p className="max-w-xs text-sm text-ink-soft sm:ml-auto" role="status">
          {note}
        </p>
      )}
      {editing && (
        <ReviewForm
          productId={productId}
          copy={copy}
          start={m.review}
          onClose={() => setEditing(false)}
          onSent={(status) => {
            setSent(status);
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}

function ReviewForm({
  productId,
  copy,
  start,
  onClose,
  onSent,
}: {
  productId: number;
  copy: Copy;
  start: { rating: number; title: string; body: string; images: string[] } | null;
  onClose: () => void;
  onSent: (status: "pending" | "approved") => void;
}) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [rating, setRating] = useState(start?.rating ?? 0);
  const [title, setTitle] = useState(start?.title ?? "");
  const [body, setBody] = useState(start?.body ?? "");
  const [images, setImages] = useState<string[]>(start?.images ?? []);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const submit = useMutation(
    trpc.reviews.submit.mutationOptions({
      onSuccess: (r) => {
        qc.invalidateQueries({ queryKey: trpc.reviews.mine.queryKey({ productId }) });
        onSent(r.status === "approved" ? "approved" : "pending");
        // Published at once (auto-publish): reload the server-rendered summary and list so it shows.
        if (r.status === "approved") router.refresh();
      },
      onError: (e) => setError(e.message),
    }),
  );
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const meanings = [copy.star1, copy.star2, copy.star3, copy.star4, copy.star5];

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!rating) return setError(copy.errStars);
    if (body.trim().length < REVIEW_BODY_MIN) return setError(fmt(copy.errShort, { min: REVIEW_BODY_MIN }));
    submit.mutate({ productId, rating, title: title.trim() || undefined, body: body.trim(), images });
  };
  const onStarKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "ArrowUp") setRating((r) => Math.min(5, r + 1));
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") setRating((r) => Math.max(1, r - 1));
    else return;
    e.preventDefault();
  };

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
      aria-labelledby="review-form-title"
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none items-end justify-center bg-transparent p-0 backdrop:bg-black/50 open:flex sm:items-center sm:p-4"
    >
      <form
        onSubmit={send}
        className="max-h-[92svh] w-full overflow-y-auto rounded-t-3xl bg-paper px-5 pt-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] shadow-float sm:max-w-lg sm:rounded-[var(--radius-card)] sm:p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="review-form-title" className="font-sans text-xl font-bold">
            {copy.formTitle}
          </h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label={copy.cancel} className="-mr-2 grid size-11 place-items-center rounded-full text-ink-soft hover:bg-paper-2">
            <X className="size-5" />
          </button>
        </div>

        <fieldset className="mt-4">
          <legend className="text-sm font-bold text-ink">{copy.starsLabel}</legend>
          <div role="radiogroup" aria-label={copy.starsLabel} className="mt-1 flex items-center" onKeyDown={onStarKey}>
            {[1, 2, 3, 4, 5].map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={rating === s}
                aria-label={`${starsText(s, copy)}: ${meanings[s - 1]}`}
                tabIndex={rating === s || (!rating && s === 1) ? 0 : -1}
                onClick={() => setRating(s)}
                className="grid size-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-royal"
              >
                <Star className={cn("size-8 transition-colors", s <= rating ? "fill-gold text-gold" : "fill-transparent text-gold/50")} strokeWidth={1.5} />
              </button>
            ))}
            <span className="ml-2 text-sm font-bold text-ink-soft" aria-live="polite">
              {rating ? meanings[rating - 1] : ""}
            </span>
          </div>
        </fieldset>

        <label className="mt-4 block">
          <span className="text-sm font-bold text-ink">{copy.titleLabel}</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={REVIEW_TITLE_MAX} placeholder={copy.titleHint} className="field mt-1 text-base" />
        </label>
        <label className="mt-4 block">
          <span className="text-sm font-bold text-ink">{copy.bodyLabel}</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={REVIEW_BODY_MAX} rows={5} placeholder={copy.bodyHint} className="field mt-1 min-h-32 resize-y py-3 text-base" required />
          <span className="mt-1 block text-right text-xs text-ink-mute">
            {body.trim().length} / {REVIEW_BODY_MAX}
          </span>
        </label>

        <PhotoField productId={productId} copy={copy} value={images} onChange={setImages} onBusy={setUploading} />

        {error && (
          <p className="mt-2 text-sm font-bold text-gulal" role="alert">
            {error}
          </p>
        )}
        <div className="mt-4 flex gap-3">
          <Button type="button" variant="outline" className="flex-1 sm:flex-none" onClick={() => dialog.current?.close()}>
            {copy.cancel}
          </Button>
          <Button type="submit" className="flex-1" disabled={submit.isPending || uploading}>
            {submit.isPending ? <Spinner /> : copy.submit}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
