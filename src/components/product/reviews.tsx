"use client";
/**
 * Product page "Ratings and Reviews". Summary + first page come from the server (in the HTML); "Show More" pages in.
 * Logged-in buyers write or edit their own review in a sheet (bottom sheet on phones). Plain text only.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, MessageCircle, Pin, Star, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { fmt } from "@/content/defaults";
import { REVIEW_BODY_MAX, REVIEW_BODY_MIN, REVIEW_TITLE_MAX, ratingText, type ReviewSource } from "@/lib/reviews";
import { useTRPC } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";
import type { ProductReviewData, PublicReview } from "@/server/reviews";
import { useContent } from "../site/content-context";
import { Button, ButtonLink, Container, Spinner } from "../ui";
import { Stars } from "./stars";

type Copy = ReturnType<typeof useContent>["reviews"];

const starsText = (n: number, copy: Copy) => (n === 1 ? copy.oneStar : fmt(copy.manyStars, { count: n }));

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export function ProductReviews({ productId, slug, initial }: { productId: number; slug: string; initial: ProductReviewData }) {
  const copy = useContent().reviews;
  const trpc = useTRPC();
  const [extra, setExtra] = useState<PublicReview[]>([]);
  const [hasMore, setHasMore] = useState(initial.hasMore);
  const [loading, setLoading] = useState(false);
  const qc = useQueryClient();
  const items = [...initial.items, ...extra.filter((e) => !initial.items.some((i) => i.id === e.id))];

  const loadMore = async () => {
    setLoading(true);
    try {
      const r = await qc.fetchQuery(trpc.reviews.list.queryOptions({ productId, offset: items.length }));
      setExtra((x) => [...x, ...r.items]);
      setHasMore(r.hasMore);
    } finally {
      setLoading(false);
    }
  };

  const write = <WriteArea productId={productId} slug={slug} copy={copy} />;

  return (
    <section id="reviews" aria-labelledby="reviews-title" className="scroll-mt-28 pt-[var(--section-gap)]" data-s="product.reviews">
      <Container>
        {initial.count === 0 ? (
          <div className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-line p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <h2 id="reviews-title" className="text-[length:var(--text-display-xs,1.75rem)]">
                {copy.title}
              </h2>
              <p className="mt-1 text-ink-soft">{copy.none}</p>
            </div>
            <div className="shrink-0 sm:max-w-xs">{write}</div>
          </div>
        ) : (
          <div className="grid gap-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-14">
            <div className="lg:sticky lg:top-28 lg:self-start">
              <h2 id="reviews-title">{copy.title}</h2>
              <div className="mt-4 flex items-center gap-4">
                <p className="font-display text-5xl leading-none text-ink">{ratingText(initial.average)}</p>
                <div>
                  <Stars value={initial.average} size="size-5" />
                  <p className="mt-1 text-sm text-ink-soft">{initial.count === 1 ? copy.basedOnOne : fmt(copy.basedOn, { count: initial.count })}</p>
                </div>
              </div>
              <Histogram histogram={initial.histogram} count={initial.count} copy={copy} />
              <div className="mt-5">{write}</div>
            </div>
            <div>
              <ul className="divide-y divide-line border-y border-line lg:border-t-0">
                {items.map((r) => (
                  <ReviewItem key={r.id} r={r} copy={copy} />
                ))}
              </ul>
              {hasMore && (
                <Button variant="outline" size="sm" className="mt-5 min-h-11" onClick={loadMore} disabled={loading}>
                  {loading ? <Spinner /> : copy.showMore}
                </Button>
              )}
            </div>
          </div>
        )}
      </Container>
    </section>
  );
}

function Histogram({ histogram, count, copy }: { histogram: number[]; count: number; copy: Copy }) {
  return (
    <ul className="mt-5 space-y-1.5" aria-label={copy.breakdown}>
      {[5, 4, 3, 2, 1].map((s) => {
        const n = histogram[s - 1];
        return (
          <li key={s} className="flex items-center gap-3 text-sm">
            <span className="inline-flex w-8 items-center gap-1 text-ink-soft">
              {s} <Star className="size-3.5 fill-gold text-gold" aria-hidden />
            </span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-paper-2" aria-hidden>
              <span className="block h-full rounded-full bg-gold" style={{ width: `${count ? (n / count) * 100 : 0}%` }} />
            </span>
            <span className="w-8 text-right text-ink-mute">
              <span aria-hidden>{n}</span>
              <span className="sr-only">{fmt(copy.withStars, { count: n, stars: starsText(s, copy) })}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function sourceTag(source: ReviewSource, verified: boolean, copy: Copy) {
  if (source === "shopper") return verified ? { text: copy.verified, verified: true } : null;
  const via: Partial<Record<ReviewSource, string>> = {
    whatsapp: copy.viaWhatsapp,
    instagram: copy.viaInstagram,
    in_person: copy.viaInPerson,
    phone: copy.viaPhone,
    other: copy.viaOther,
  };
  return via[source] ? { text: via[source]!, verified: false } : null;
}

function ReviewItem({ r, copy }: { r: PublicReview; copy: Copy }) {
  const readMore = useContent().product;
  // Folded to 5 lines; "Read More" only when the text really runs past them (measured, so wide screens don't get it needlessly).
  const text = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(r.body.length > 360);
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
  const tag = sourceTag(r.source, r.verified, copy);
  return (
    <li className="py-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars value={r.rating} />
        <span className="sr-only">{fmt(copy.outOfFive, { rating: r.rating })}</span>
        {r.pinned && (
          <span className="inline-flex items-center gap-1 text-xs font-bold tracking-[0.06em] text-gold-ink uppercase">
            <Pin className="size-3" aria-hidden />
            {copy.pinned}
          </span>
        )}
      </div>
      {r.title && <h3 className="mt-2 font-sans text-base leading-snug font-bold">{r.title}</h3>}
      <p ref={text} className={cn("mt-1.5 leading-relaxed whitespace-pre-line text-ink", !open && "line-clamp-5")}>
        {r.body}
      </p>
      {(long || open) && (
        <button type="button" className="mt-1 min-h-11 text-sm font-bold text-royal" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? readMore.readLess : readMore.readMore}
        </button>
      )}
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-mute">
        <span className="font-bold text-ink-soft">{r.name}</span>
        <span aria-hidden>·</span>
        <time dateTime={r.date}>{dateFmt.format(new Date(r.date))}</time>
        {tag && (
          <>
            <span aria-hidden>·</span>
            <span className={cn("inline-flex items-center gap-1", tag.verified ? "font-bold text-mor" : "text-ink-soft")}>
              {tag.verified ? <BadgeCheck className="size-4" aria-hidden /> : <MessageCircle className="size-3.5" aria-hidden />}
              {tag.text}
            </span>
          </>
        )}
      </p>
    </li>
  );
}

/** The write / edit / log in / only-buyers part under the summary. */
function WriteArea({ productId, slug, copy }: { productId: number; slug: string; copy: Copy }) {
  const trpc = useTRPC();
  const me = useQuery(trpc.auth.me.queryOptions());
  const mine = useQuery({ ...trpc.reviews.mine.queryOptions({ productId }), enabled: !!me.data });
  const [editing, setEditing] = useState(false);
  const [sent, setSent] = useState<"pending" | "approved" | null>(null);

  if (me.isPending) return <div className="h-11" aria-hidden />;
  if (!me.data)
    return (
      <div className="space-y-2">
        <ButtonLink href={`/login?next=${encodeURIComponent(`/p/${slug}#reviews`)}`} variant="outline" size="sm" className="min-h-11 w-full sm:w-auto">
          {copy.loginToWrite}
        </ButtonLink>
        <p className="text-sm text-ink-mute">{copy.onlyBuyers}</p>
      </div>
    );
  if (mine.isPending) return <div className="h-11" aria-hidden />;
  const m = mine.data;
  if (!m?.canReview) return <p className="text-sm text-ink-mute">{copy.onlyBuyers}</p>;

  const note = sent ? (sent === "approved" ? copy.thanksLive : copy.thanksPending) : m.review?.status === "pending" ? copy.yoursPending : m.review?.status === "hidden" ? copy.yoursHidden : null;
  return (
    <div className="space-y-2">
      <Button variant={m.review ? "outline" : "primary"} size="sm" className="min-h-11 w-full sm:w-auto" onClick={() => setEditing(true)}>
        {m.review ? copy.edit : copy.write}
      </Button>
      {note && (
        <p className="text-sm text-ink-soft" role="status">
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
  start: { rating: number; title: string; body: string } | null;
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
    submit.mutate({ productId, rating, title: title.trim() || undefined, body: body.trim() });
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

        {error && (
          <p className="mt-2 text-sm font-bold text-gulal" role="alert">
            {error}
          </p>
        )}
        <div className="mt-4 flex gap-3">
          <Button type="button" variant="outline" className="flex-1 sm:flex-none" onClick={() => dialog.current?.close()}>
            {copy.cancel}
          </Button>
          <Button type="submit" className="flex-1" disabled={submit.isPending}>
            {submit.isPending ? <Spinner /> : copy.submit}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
