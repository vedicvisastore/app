"use client";
/**
 * Review photos: the "Add Photos" field in the write/edit form, the small square row on review cards, and a simple
 * full-screen viewer. Shopper photos are shrunk in the browser (same compressor as admin uploads) and always go
 * through /api/review-photo, which checks the account, the product, the type and the size (server/http.ts).
 */
import { ChevronLeft, ChevronRight, ImagePlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fmt } from "@/content/defaults";
import { compressImage } from "@/lib/image-compress";
import { SIZES, srcSetOf } from "@/lib/media";
import { REVIEW_PHOTO_MAX_BYTES, REVIEW_PHOTOS_MAX } from "@/lib/reviews";
import { cn } from "@/lib/utils";
import type { useContent } from "../site/content-context";
import { Media, Spinner } from "../ui";

type Copy = ReturnType<typeof useContent>["reviews"];

class PhotoError extends Error {}

/** Shrinks one photo and uploads both sizes in one request. Returns the URL to save on the review. */
async function uploadReviewPhoto(productId: number, file: File, copy: Copy) {
  const c = await compressImage(file, { maxBytes: REVIEW_PHOTO_MAX_BYTES * 0.95 }).catch(() => null);
  // GIFs, videos, SVGs and photos the browser can't read are refused here, never sent as they are.
  if (!c) throw new PhotoError(copy.errPhotoType);
  if (c.big.size > REVIEW_PHOTO_MAX_BYTES || c.small.size > REVIEW_PHOTO_MAX_BYTES) throw new PhotoError(copy.errPhotoBig);
  const form = new FormData();
  const ext = c.type === "image/webp" ? "webp" : "jpg";
  form.append("big", c.big, `photo.${ext}`);
  // Cards use the 640 px copy (WebP only; a JPEG fallback goes up as one file).
  if (c.type === "image/webp") form.append("small", c.small, "photo-640.webp");
  const res = await fetch(`/api/review-photo?product=${productId}`, { method: "POST", body: form });
  const j = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (res.status === 413) throw new PhotoError(copy.errPhotoBig);
  if (res.status === 415) throw new PhotoError(copy.errPhotoType);
  if (!res.ok || !j.url) throw new PhotoError(j.error || copy.errPhotoFail);
  return j.url;
}

const thumbSrc = (u: string) => ({ src: u, srcSet: srcSetOf(u) });

/** Form field: thumbnails with remove, an "Add Photos" tile (camera or gallery on phones), progress and errors. */
export function PhotoField({ productId, copy, value, onChange, onBusy }: { productId: number; copy: Copy; value: string[]; onChange: (v: string[]) => void; onBusy: (busy: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  // Busy while any upload runs (also when two batches overlap).
  useEffect(() => onBusy(uploading > 0), [uploading, onBusy]);
  // Several uploads can finish in any order: always add to the latest list.
  const latest = useRef(value);
  latest.current = value;
  const [error, setError] = useState("");
  const room = REVIEW_PHOTOS_MAX - value.length - uploading;

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setError("");
    const list = [...files];
    if (list.length > room) setError(fmt(copy.errPhotoMax, { max: REVIEW_PHOTOS_MAX }));
    const take = list.slice(0, Math.max(0, room));
    if (!take.length) return;
    setUploading((n) => n + take.length);
    for (const f of take) {
      try {
        const url = await uploadReviewPhoto(productId, f, copy);
        latest.current = [...latest.current, url].slice(0, REVIEW_PHOTOS_MAX);
        onChange(latest.current);
      } catch (e) {
        setError(e instanceof PhotoError ? e.message : copy.errPhotoFail);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  return (
    <div className="mt-4">
      <span id="review-photos-label" className="text-sm font-bold text-ink">
        {copy.photosLabel}
      </span>
      <p className="text-sm text-ink-mute">{fmt(copy.photosHint, { max: REVIEW_PHOTOS_MAX })}</p>
      <ul role="list" aria-labelledby="review-photos-label" className="mt-2 flex flex-wrap gap-2">
        {value.map((u, i) => (
          <li key={u} className="relative size-20 overflow-hidden rounded-xl border border-line bg-paper-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img {...thumbSrc(u)} sizes="80px" alt="" className="h-full w-full object-cover" decoding="async" />
            <button
              type="button"
              onClick={() => onChange(value.filter((x) => x !== u))}
              aria-label={fmt(copy.removePhoto, { n: i + 1 })}
              className="absolute top-0 right-0 grid size-11 place-items-start justify-end p-1"
            >
              <span className="grid size-6 place-items-center rounded-full bg-black/65 text-white">
                <X className="size-3.5" aria-hidden />
              </span>
            </button>
          </li>
        ))}
        {Array.from({ length: uploading }, (_, i) => (
          <li key={`u${i}`} className="grid size-20 place-items-center rounded-xl border border-dashed border-line bg-paper-2 text-royal">
            <Spinner className="size-6" label={copy.photoUploading} />
          </li>
        ))}
        {room > 0 && (
          <li>
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="flex size-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-royal/40 text-xs font-bold text-royal hover:bg-paper-2 focus-visible:outline-2 focus-visible:outline-royal"
            >
              <ImagePlus className="size-5" aria-hidden />
              {copy.addPhotos}
            </button>
          </li>
        )}
      </ul>
      {/* accept="image/*": phones offer the camera and the gallery. The compressor turns it into WebP/JPEG. */}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          void pick(e.target.files);
          e.target.value = "";
        }}
      />
      {error && (
        <p className="mt-2 text-sm font-bold text-gulal" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Small square photos on a review card; tap opens the viewer. */
export function ReviewPhotoRow({ images, name, copy }: { images: string[]; name: string; copy: Copy }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!images.length) return null;
  const shown = images.slice(0, REVIEW_PHOTOS_MAX);
  return (
    <>
      <ul role="list" className="mt-4 flex gap-2">
        {shown.map((u, i) => (
          <li key={u} className="size-16 shrink-0 sm:size-[4.5rem]">
            <button
              type="button"
              onClick={() => setOpen(i)}
              aria-label={fmt(copy.photoOpen, { n: i + 1, count: shown.length, name })}
              className="block size-full overflow-hidden rounded-xl border border-line bg-paper-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-royal"
            >
              <Media src={u} alt="" sizes="72px" className="h-full w-full object-cover transition-transform duration-300 hover:scale-105 motion-reduce:transition-none" />
            </button>
          </li>
        ))}
      </ul>
      {open !== null && <PhotoViewer images={shown} start={open} name={name} copy={copy} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Full-screen photo viewer: Esc or a tap outside closes; arrows (buttons or keys) move between photos. */
export function PhotoViewer({
  images,
  start,
  name,
  copy,
  onClose,
}: {
  images: string[];
  start: number;
  name: string;
  copy: Pick<Copy, "photoAlt" | "photoPrev" | "photoNext" | "photoClose" | "photoCount">;
  onClose: () => void;
}) {
  const [i, setI] = useState(start);
  const several = images.length > 1;
  const go = (d: number) => setI((n) => (n + d + images.length) % images.length);
  const ref = (d: HTMLDialogElement | null) => {
    if (d && !d.open) d.showModal();
  };
  const btn = "grid size-11 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-white";
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      onKeyDown={(e) => {
        if (!several) return;
        if (e.key === "ArrowRight") go(1);
        else if (e.key === "ArrowLeft") go(-1);
      }}
      aria-label={fmt(copy.photoAlt, { n: i + 1, name })}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none place-items-center bg-transparent p-4 backdrop:bg-[rgb(8_10_18/0.92)] open:grid"
    >
      <figure className="relative flex max-h-full flex-col items-center gap-3">
        <div className="flex w-full items-center justify-between gap-3 text-sm font-bold text-white">
          <span aria-live="polite">{several ? fmt(copy.photoCount, { n: i + 1, count: images.length }) : ""}</span>
          <button type="button" autoFocus onClick={(e) => e.currentTarget.closest("dialog")?.close()} aria-label={copy.photoClose} className={btn}>
            <X className="size-5" />
          </button>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={images[i]}
          src={images[i]}
          srcSet={srcSetOf(images[i])}
          sizes={SIZES.full}
          alt={fmt(copy.photoAlt, { n: i + 1, name })}
          decoding="async"
          className="max-h-[min(78svh,900px)] max-w-[calc(100vw-2rem)] rounded-[var(--radius-card)] object-contain"
        />
        {several && (
          <div className="flex gap-3">
            <button type="button" onClick={() => go(-1)} aria-label={copy.photoPrev} className={btn}>
              <ChevronLeft className="size-5" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label={copy.photoNext} className={cn(btn)}>
              <ChevronRight className="size-5" />
            </button>
          </div>
        )}
      </figure>
    </dialog>
  );
}
