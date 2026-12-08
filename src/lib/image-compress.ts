/**
 * Shrinks a photo in the admin's browser before upload: WebP (JPEG where the browser can't write WebP), long edge
 * at most 1600 px plus a 640 px copy for cards. A 4 MB PNG usually becomes about 400 KB + 90 KB.
 * Videos, GIFs and anything the browser can't decode are left alone (null).
 */
import { BIG, SMALL } from "./media";

/** Product-page copy is kept near-lossless (people zoom in); cards are small on screen, so a little lower. */
const QUALITY = { big: 0.9, small: 0.82 };

async function encode(bmp: ImageBitmap, maxEdge: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, w, h);
  const blob = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality));
  const webp = await blob("image/webp");
  if (webp?.type === "image/webp") return webp;
  // Safari before 17 can't write WebP: JPEG on a white ground (no transparency).
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  const jpg = await blob("image/jpeg");
  if (!jpg) throw new Error("Couldn't process this photo.");
  return jpg;
}

export type Compressed = { big: Blob; small: Blob; type: string };

/** maxBytes: lower the big copy's quality step by step until it fits (shopper review photos have a size cap). */
export async function compressImage(file: File, opts: { maxBytes?: number } = {}): Promise<Compressed | null> {
  if (!/^image\/(jpeg|png|webp|avif|heic|heif)$/.test(file.type)) return null;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    let q = QUALITY.big;
    let big = await encode(bmp, BIG, q);
    while (opts.maxBytes && big.size > opts.maxBytes && q > 0.55) {
      q = Math.round((q - 0.1) * 100) / 100;
      big = await encode(bmp, BIG, q);
    }
    const small = await encode(bmp, SMALL, QUALITY.small);
    // Only WebP gets the two-size name; a JPEG fallback is uploaded as one file.
    return { big, small, type: big.type };
  } finally {
    bmp.close();
  }
}
