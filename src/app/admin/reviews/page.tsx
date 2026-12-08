"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, ExternalLink, ImagePlus, Pin, PinOff, Plus, Star, X } from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { PhotoViewer } from "@/components/product/review-photos";
import { Stars } from "@/components/product/stars";
import { Select } from "@/components/select";
import { Button, PageLoader, Spinner } from "@/components/ui";
import {
  ADMIN_SOURCES,
  HIDE_REASON_LABEL,
  HIDE_REASONS,
  MAX_PINNED,
  REVIEW_BODY_MAX,
  REVIEW_BODY_MIN,
  REVIEW_NAME_MAX,
  REVIEW_PHOTOS_MAX,
  REVIEW_SOURCES,
  REVIEW_TITLE_MAX,
  SOURCE_LABEL,
  STATUS_LABEL,
  type AdminSource,
  type HideReason,
  type ReviewSource,
} from "@/lib/reviews";
import { useTRPC } from "@/lib/trpc/client";
import { cn, formatDate, storeHref } from "@/lib/utils";
import type { AdminReview } from "@/server/reviews";
import { useUrlState } from "../_filters";
import { useUploadFile } from "../_upload";
import { Card, ConfirmButton, Field, PageHeader, Pagination, Tabs, Toggle, useToast } from "../_ui";

type View = "pending" | "approved" | "hidden" | "all";
const VIEWS: View[] = ["pending", "approved", "hidden", "all"];
const PAGE_SIZE = 25;

export default function ReviewsPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Reviews />
    </Suspense>
  );
}

function Reviews() {
  const trpc = useTRPC();
  const url = useUrlState();
  const view = (VIEWS.find((v) => v === url.get("view")) ?? "pending") as View;
  const productId = Number(url.get("product")) || undefined;
  const rating = Number(url.get("stars")) || undefined;
  const source = (REVIEW_SOURCES as readonly string[]).includes(url.get("source")) ? (url.get("source") as ReviewSource) : undefined;
  const page = Math.max(1, Number(url.get("page")) || 1);
  const list = useQuery(trpc.reviewsAdmin.list.queryOptions({ view, productId, rating, source, page, pageSize: PAGE_SIZE }));
  const products = useQuery(trpc.admin.productPicker.queryOptions());
  const [form, setForm] = useState<AdminReview | "new" | null>(null);
  const counts = list.data?.counts;

  return (
    <div className="pb-16">
      <PageHeader
        title="Reviews"
        description="Star ratings and reviews on product pages. Shopper reviews come from logged-in buyers and wait here for your check."
        actions={
          <Button size="sm" onClick={() => setForm("new")}>
            <Plus className="size-4" aria-hidden /> Add a Review You Received
          </Button>
        }
      />

      <Rules />

      <Tabs<View>
        value={view}
        onChange={(v) => url.set({ view: v === "pending" ? "" : v, page: "" })}
        items={[
          { value: "pending", label: STATUS_LABEL.pending, count: counts?.pending ?? 0 },
          { value: "approved", label: STATUS_LABEL.approved, count: counts?.approved ?? 0 },
          { value: "hidden", label: STATUS_LABEL.hidden, count: counts?.hidden ?? 0 },
          { value: "all", label: "All", count: counts?.all ?? 0 },
        ]}
      />

      <div className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Select
          look="pill"
          aria-label="Product"
          value={productId ? String(productId) : ""}
          placeholder="All products"
          searchable
          onChange={(v) => url.set({ product: v === "0" ? "" : v, page: "" })}
          options={[{ value: "0", label: "All products" }, ...(products.data ?? []).map((p) => ({ value: String(p.id), label: p.name }))]}
        />
        <Select
          look="pill"
          aria-label="Stars"
          value={rating ? String(rating) : ""}
          placeholder="Any stars"
          onChange={(v) => url.set({ stars: v === "0" ? "" : v, page: "" })}
          options={[{ value: "0", label: "Any stars" }, ...[5, 4, 3, 2, 1].map((s) => ({ value: String(s), label: `${s} ${s === 1 ? "star" : "stars"}` }))]}
        />
        <Select
          look="pill"
          aria-label="Came from"
          value={source ?? ""}
          placeholder="Any source"
          onChange={(v) => url.set({ source: v === "any" ? "" : v, page: "" })}
          options={[{ value: "any", label: "Any source" }, ...REVIEW_SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))]}
        />
      </div>

      <div className="mt-4">
        {list.error ? (
          <p className="text-ink-soft">{list.error.message}</p>
        ) : !list.data ? (
          <PageLoader />
        ) : list.data.reviews.length === 0 ? (
          <Card className="p-8 text-center text-ink-soft">{view === "pending" ? "Nothing waiting for approval." : "No reviews here."}</Card>
        ) : (
          <>
            <Card className="divide-y divide-line overflow-hidden">
              {list.data.reviews.map((r) => (
                <Row key={r.id} r={r} onEdit={() => setForm(r)} />
              ))}
            </Card>
            <div className="mt-4">
              <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.count} onPage={(p) => url.set({ page: p > 1 ? String(p) : "" })} noun="reviews" />
            </div>
          </>
        )}
      </div>

      {form && <ReviewDialog review={form === "new" ? null : form} products={products.data ?? []} onClose={() => setForm(null)} />}
    </div>
  );
}

/** House rules + the auto-publish switch + clearing Demo rows. */
function Rules() {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const auto = useQuery(trpc.reviewsAdmin.autoPublish.queryOptions());
  const setAuto = useMutation(
    trpc.reviewsAdmin.setAutoPublish.mutationOptions({
      onSuccess: () => qc.invalidateQueries({ queryKey: trpc.reviewsAdmin.autoPublish.queryKey() }),
      onError: (e) => toast(e.message, "error"),
    }),
  );
  const demo = useQuery(trpc.reviewsAdmin.list.queryOptions({ view: "all", source: "demo", page: 1, pageSize: 10 }));
  const removeDemo = useMutation(
    trpc.reviewsAdmin.removeDemo.mutationOptions({
      onSuccess: (r) => {
        qc.invalidateQueries({ queryKey: trpc.reviewsAdmin.list.queryKey() });
        toast(`${r.removed} demo ${r.removed === 1 ? "review" : "reviews"} removed`);
      },
    }),
  );
  return (
    <Card className="mb-5 space-y-4 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <span>
          <span className="block font-semibold">Publish Shopper Reviews Straight Away</span>
          <span className="block text-sm text-ink-soft">Off: each new or edited shopper review waits in Needs Approval until you publish it.</span>
        </span>
        {auto.data !== undefined && <Toggle checked={auto.data} onChange={(on) => setAuto.mutate({ on })} label={auto.data ? "On" : "Off"} />}
      </div>
      <details className="group rounded-xl border border-line px-4 py-3 text-sm">
        <summary className="cursor-pointer font-semibold">Rules for Reviews (Read Once)</summary>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-ink-soft">
          <li>Only real reviews may be shown. Never write reviews yourself or ask anyone to write one they didn’t mean (Consumer Protection Act, CCPA guidance on fake reviews, BIS IS 19000:2022).</li>
          <li>
            <b>Hide</b> only spam, abuse, reviews about something else, reviews sharing personal details, or ones that aren’t genuine. Hiding honest negative reviews isn’t allowed: reply to the customer and fix the problem instead.
          </li>
          <li>
            <b>Add a Review You Received</b> is for real feedback a customer sent on WhatsApp, Instagram, a call or in person. It shows as “Shared via …”, never as Verified Buyer. Keep their screenshot or message.
          </li>
          <li>
            <b>Demo</b> reviews are for checking the layout and are never shown in the store. For a test product, make the product Hidden.
          </li>
          <li>Pin up to {MAX_PINNED} published reviews per product to show them first.</li>
        </ul>
        {(demo.data?.count ?? 0) > 0 && (
          <div className="mt-3">
            <ConfirmButton onConfirm={() => removeDemo.mutate()} confirmLabel={`Remove ${demo.data!.count}`} className="text-sm font-bold text-gulal">
              Remove All Demo Reviews ({demo.data!.count})
            </ConfirmButton>
          </div>
        )}
      </details>
    </Card>
  );
}

const STATUS_TONE: Record<string, string> = { pending: "bg-haldi-soft text-gold-ink", approved: "bg-mor-soft text-mor", hidden: "bg-paper-2 text-ink-soft" };

function Row({ r, onEdit }: { r: AdminReview; onEdit: () => void }) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const [hiding, setHiding] = useState(false);
  const [reason, setReason] = useState<HideReason | "">("");
  const [open, setOpen] = useState(false);
  const done = (msg: string) => () => {
    qc.invalidateQueries({ queryKey: trpc.reviewsAdmin.list.queryKey() });
    qc.invalidateQueries({ queryKey: trpc.reviewsAdmin.pendingCount.queryKey() });
    toast(msg);
  };
  const err = (e: { message: string }) => toast(e.message, "error");
  const approve = useMutation(trpc.reviewsAdmin.approve.mutationOptions({ onSuccess: done("Published on the product page"), onError: err }));
  const hide = useMutation(trpc.reviewsAdmin.hide.mutationOptions({ onSuccess: done("Review hidden"), onError: err }));
  const pin = useMutation(trpc.reviewsAdmin.pin.mutationOptions({ onSuccess: done(r.pinned ? "Unpinned" : "Pinned: shows first"), onError: err }));
  const remove = useMutation(trpc.reviewsAdmin.remove.mutationOptions({ onSuccess: done("Review deleted"), onError: err }));
  const removePhoto = useMutation(trpc.reviewsAdmin.removePhoto.mutationOptions({ onSuccess: done("Photo removed and deleted"), onError: err }));
  const busy = approve.isPending || hide.isPending || pin.isPending || remove.isPending || removePhoto.isPending;
  const typedIn = r.source !== "shopper";
  const link = "inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-sm font-semibold hover:bg-sky/60 disabled:opacity-40";

  return (
    <div className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <a href={storeHref(`/p/${r.slug}#reviews`)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold hover:text-royal">
          {r.productName} <ExternalLink className="size-3.5 text-ink-mute" aria-hidden />
        </a>
        {r.source === "demo" ? (
          <span className="rounded-full bg-ink px-2 py-0.5 text-xs font-semibold text-paper">Demo: never shown in the store</span>
        ) : (
          <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", STATUS_TONE[r.status])}>{STATUS_LABEL[r.status]}</span>
        )}
        {r.pinned && (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-gold-ink">
            <Pin className="size-3" aria-hidden /> Pinned
          </span>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Stars value={r.rating} />
        <span className="text-sm text-ink-soft">{r.rating} of 5</span>
      </div>
      {r.title && <p className="mt-1 font-semibold">{r.title}</p>}
      <p className={cn("mt-1 whitespace-pre-line text-[0.95rem]", !open && "line-clamp-3")}>{r.body}</p>
      {r.body.length > 240 && (
        <button type="button" className="text-sm font-semibold text-royal" onClick={() => setOpen((o) => !o)}>
          {open ? "Show less" : "Show all"}
        </button>
      )}
      {r.images.length > 0 && <AdminPhotos images={r.images} name={r.name} busy={busy} onRemove={(url) => removePhoto.mutate({ id: r.id, url })} />}
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-mute">
        <span className="font-semibold text-ink-soft">{r.name}</span>
        <span aria-hidden>·</span>
        <span>{typedIn ? `${SOURCE_LABEL[r.source]}, received ${formatDate(r.receivedAt)}` : `Written ${formatDate(r.createdAt)}${r.edited ? " (edited)" : ""}`}</span>
        {r.source === "shopper" &&
          (r.verified ? (
            <span className="inline-flex items-center gap-1 font-semibold text-mor">
              <BadgeCheck className="size-4" aria-hidden /> Verified Buyer
            </span>
          ) : (
            <span>Bought before, order since cancelled</span>
          ))}
        {r.status === "hidden" && r.hideReason && <span className="text-gulal">Hidden: {HIDE_REASON_LABEL[r.hideReason]}</span>}
        {r.status === "pending" && r.hideReason && <span className="text-gulal">Rewritten after you hid it ({HIDE_REASON_LABEL[r.hideReason]})</span>}
      </p>

      {hiding ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-paper-2/50 p-3">
          <span className="text-sm font-semibold">Why hide it?</span>
          <div className="w-full sm:w-64">
            <Select look="pill" aria-label="Reason" value={reason} placeholder="Pick a reason" onChange={(v) => setReason(v)} options={HIDE_REASONS.map((h) => ({ value: h, label: HIDE_REASON_LABEL[h] }))} />
          </div>
          <Button size="sm" variant="danger" disabled={!reason || busy} onClick={() => reason && hide.mutate({ id: r.id, reason }, { onSuccess: () => setHiding(false) })}>
            Hide Review
          </Button>
          <button type="button" className={link} onClick={() => setHiding(false)}>
            Cancel
          </button>
          <p className="w-full text-xs text-ink-mute">A low rating alone is not a reason: honest negative reviews stay up.</p>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {r.status !== "approved" && (
            <Button size="sm" disabled={busy} onClick={() => approve.mutate({ id: r.id })}>
              Publish
            </Button>
          )}
          {r.status !== "hidden" && (
            <button type="button" className={link} disabled={busy} onClick={() => setHiding(true)}>
              Hide
            </button>
          )}
          {r.status === "approved" && r.source !== "demo" && (
            <button type="button" className={link} disabled={busy} onClick={() => pin.mutate({ id: r.id, pinned: !r.pinned })}>
              {r.pinned ? <PinOff className="size-4" aria-hidden /> : <Pin className="size-4" aria-hidden />}
              {r.pinned ? "Unpin" : "Pin to Top"}
            </button>
          )}
          {typedIn && (
            <>
              <button type="button" className={link} disabled={busy} onClick={onEdit}>
                Edit
              </button>
              <ConfirmButton onConfirm={() => remove.mutate({ id: r.id })} confirmLabel="Delete" className={cn(link, "text-gulal")} disabled={busy}>
                Delete
              </ConfirmButton>
            </>
          )}
          {busy && <Spinner />}
        </div>
      )}
    </div>
  );
}

type Pick = { id: number; name: string };

function ReviewDialog({ review, products, onClose }: { review: AdminReview | null; products: Pick[]; onClose: () => void }) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const dialog = useRef<HTMLDialogElement>(null);
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({
    productId: review ? String(review.productId) : "",
    name: review?.name ?? "",
    source: (review?.source ?? "") as AdminSource | "",
    receivedAt: review ? new Date(review.receivedAt).toISOString().slice(0, 10) : today,
    rating: review?.rating ?? 0,
    title: review?.title ?? "",
    body: review?.body ?? "",
    images: review?.images ?? [],
  });
  const upload = useUploadFile();
  const [uploading, setUploading] = useState(0);
  const addPhotos = async (files: FileList | null) => {
    const list = [...(files ?? [])].slice(0, Math.max(0, REVIEW_PHOTOS_MAX - f.images.length));
    for (const file of list) {
      if (!/^image\/(jpeg|png|webp|avif|heic|heif)$/.test(file.type)) {
        setError("Photos only (JPG, PNG, WebP).");
        continue;
      }
      setUploading((n) => n + 1);
      try {
        const url = await upload(file);
        setF((x) => ({ ...x, images: [...x.images, url].slice(0, REVIEW_PHOTOS_MAX) }));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed");
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };
  const [error, setError] = useState("");
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  const opts = {
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: trpc.reviewsAdmin.list.queryKey() });
      toast(review ? "Review saved" : f.source === "demo" ? "Demo review added (not shown in the store)" : "Review added to the product page");
      dialog.current?.close();
    },
    onError: (e: { message: string }) => setError(e.message),
  };
  const add = useMutation(trpc.reviewsAdmin.add.mutationOptions(opts));
  const edit = useMutation(trpc.reviewsAdmin.edit.mutationOptions(opts));
  const pending = add.isPending || edit.isPending || uploading > 0;

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!f.productId) return setError("Pick the product.");
    if (!f.source) return setError("Pick where the review came from.");
    if (!f.rating) return setError("Pick 1 to 5 stars.");
    if (f.body.trim().length < REVIEW_BODY_MIN) return setError(`Write at least ${REVIEW_BODY_MIN} letters of the review.`);
    const input = { productId: Number(f.productId), name: f.name, source: f.source, receivedAt: new Date(`${f.receivedAt}T12:00:00+05:30`), rating: f.rating, title: f.title || undefined, body: f.body, images: f.images };
    if (review) edit.mutate({ id: review.id, ...input });
    else add.mutate(input);
  };
  const step = "flex size-6 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-semibold text-paper";

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="add-review-title"
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none items-end justify-center bg-transparent p-0 backdrop:bg-black/40 open:flex sm:items-center sm:p-4"
    >
      <form onSubmit={save} className="flex max-h-[94svh] w-full flex-col overflow-hidden rounded-t-2xl bg-paper shadow-float sm:max-w-xl sm:rounded-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 id="add-review-title" className="text-lg font-semibold">
            {review ? "Edit Review" : "Add a Review You Received"}
          </h2>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()} className="grid size-9 place-items-center rounded-full text-ink-soft hover:bg-sky">
            <X className="size-5" />
          </button>
        </div>
        <div className="space-y-6 overflow-y-auto px-5 py-5">
          <p className="rounded-xl bg-paper-2 px-3.5 py-2.5 text-sm text-ink-soft">
            Only type in real feedback a customer gave you, in their words. To test the layout, pick <b>Demo</b>: demo reviews are never shown in the store.
          </p>
          <section className="space-y-3">
            <h3 className="flex items-center gap-2 font-semibold">
              <span className={step}>1</span> Product
            </h3>
            <Select aria-label="Product" value={f.productId} placeholder="Pick the product" searchable onChange={(v) => setF({ ...f, productId: v })} options={products.map((p) => ({ value: String(p.id), label: p.name }))} />
          </section>
          <section className="space-y-3">
            <h3 className="flex items-center gap-2 font-semibold">
              <span className={step}>2</span> Who and Where
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Customer’s name" hint="Shown as first name and initial, like “Priya S.”">
                <input value={f.name} maxLength={REVIEW_NAME_MAX} onChange={(e) => setF({ ...f, name: e.target.value })} className="field" placeholder="Priya Sharma" required />
              </Field>
              {/* A Demo row stays Demo and real feedback never becomes Demo (the server refuses it too). */}
              <Field label="Came from" hint={review?.source === "demo" ? "Demo reviews stay Demo. For real feedback, add a new review." : undefined}>
                <Select
                  aria-label="Came from"
                  value={f.source}
                  placeholder="Pick one"
                  onChange={(v) => setF({ ...f, source: v })}
                  options={ADMIN_SOURCES.filter((s) => !review || (review.source === "demo") === (s === "demo")).map((s) => ({ value: s, label: SOURCE_LABEL[s] }))}
                />
              </Field>
              <Field label="Date received">
                <input type="date" value={f.receivedAt} max={today} onChange={(e) => setF({ ...f, receivedAt: e.target.value })} className="field" required />
              </Field>
            </div>
          </section>
          <section className="space-y-3">
            <h3 className="flex items-center gap-2 font-semibold">
              <span className={step}>3</span> Their Review
            </h3>
            <div role="radiogroup" aria-label="Stars" className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((s) => (
                <button key={s} type="button" role="radio" aria-checked={f.rating === s} aria-label={`${s} ${s === 1 ? "star" : "stars"}`} onClick={() => setF({ ...f, rating: s })} className="grid size-11 place-items-center rounded-full hover:bg-sky/60">
                  <Star className={cn("size-7", s <= f.rating ? "fill-gold text-gold" : "text-line-strong")} strokeWidth={1.5} />
                </button>
              ))}
            </div>
            <Field label="Title (optional)">
              <input value={f.title} maxLength={REVIEW_TITLE_MAX} onChange={(e) => setF({ ...f, title: e.target.value })} className="field" />
            </Field>
            <Field label="Review" hint={`${f.body.trim().length} / ${REVIEW_BODY_MAX}`}>
              <textarea value={f.body} maxLength={REVIEW_BODY_MAX} rows={5} onChange={(e) => setF({ ...f, body: e.target.value })} className="field min-h-28 py-2.5" required />
            </Field>
            <Field label={`Photos they sent (optional, up to ${REVIEW_PHOTOS_MAX})`} hint="Only photos the customer sent you. Crop out faces, addresses and phone numbers.">
              <div className="flex flex-wrap gap-2">
                {f.images.map((u) => (
                  <span key={u} className="relative size-20 overflow-hidden rounded-lg border border-line bg-paper-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={u} alt="" className="h-full w-full object-cover" />
                    <button type="button" aria-label="Remove photo" onClick={() => setF((x) => ({ ...x, images: x.images.filter((i) => i !== u) }))} className="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-black/65 text-white">
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
                {Array.from({ length: uploading }, (_, i) => (
                  <span key={i} className="grid size-20 place-items-center rounded-lg border border-dashed border-line">
                    <Spinner />
                  </span>
                ))}
                {f.images.length + uploading < REVIEW_PHOTOS_MAX && (
                  <label className="flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line-strong text-xs font-semibold text-ink-soft hover:bg-sky/60">
                    <ImagePlus className="size-5" aria-hidden />
                    Add Photos
                    <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { void addPhotos(e.target.files); e.target.value = ""; }} />
                  </label>
                )}
              </div>
            </Field>
          </section>
          {error && (
            <p className="text-sm font-semibold text-gulal" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-line bg-paper px-5 py-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)]">
          <Button type="button" variant="ghost" size="sm" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? <Spinner /> : review ? "Save Review" : "Add Review"}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

/** Review photos in the admin list: click to enlarge; Remove takes one photo off (abuse, personal details) and deletes the file. */
function AdminPhotos({ images, name, busy, onRemove }: { images: string[]; name: string; busy: boolean; onRemove: (url: string) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="mt-3 flex flex-wrap gap-3">
      {images.map((u, i) => (
        <div key={u} className="flex w-20 flex-col items-center gap-1">
          <button type="button" onClick={() => setOpen(i)} aria-label={`Enlarge photo ${i + 1}`} className="size-20 overflow-hidden rounded-lg border border-line bg-paper-2 hover:opacity-90">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={u} alt="" loading="lazy" className="h-full w-full object-cover" />
          </button>
          <ConfirmButton onConfirm={() => onRemove(u)} confirmLabel="Remove" disabled={busy} className="text-xs font-semibold text-gulal disabled:opacity-40">
            Remove
          </ConfirmButton>
        </div>
      ))}
      {open !== null && (
        <PhotoViewer
          images={images}
          start={open}
          name={name}
          copy={{ photoAlt: "Photo {n} from {name}", photoPrev: "Previous", photoNext: "Next", photoClose: "Close", photoCount: "{n} of {count}" }}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
