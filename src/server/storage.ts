/**
 * Media storage on Cloudflare R2 (free tier: 10 GB, zero egress fees).
 * The admin browser uploads straight to R2 with a short-lived presigned PUT URL,
 * so large videos never pass through our server.
 * Dev fallback (no R2 env vars): files are written to ./public/uploads via /api/upload.
 */
import { randomBytes } from "node:crypto";
import { AwsClient } from "aws4fetch";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { env } from "./env";

type MediaBucket = {
  put(key: string, value: ReadableStream | ArrayBuffer, options: { httpMetadata: { contentType: string; cacheControl?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
};

/**
 * On Cloudflare Workers the media bucket is bound directly (SITE_CONFIG_BUCKET → vedicvisa-media), so uploads can
 * go through our own /api/upload without any S3 access keys. Returns undefined outside a Worker.
 */
export function mediaBucket(): MediaBucket | undefined {
  try {
    const { env: cf } = getCloudflareContext();
    return (cf as typeof cf & { SITE_CONFIG_BUCKET?: MediaBucket }).SITE_CONFIG_BUCKET;
  } catch {
    return undefined;
  }
}

export const ALLOWED_MEDIA: Record<string, number> = {
  "image/jpeg": 10, "image/png": 10, "image/webp": 10, "image/avif": 10, "image/gif": 10,
  "video/mp4": 100, "video/webm": 100, "video/quicktime": 100,
};

/** responsive: a photo already shrunk to WebP in the browser; stored as <id>-1600.webp with an <id>-640.webp beside it (lib/media.ts). */
export function mediaKey(filename: string, responsive = false) {
  const ext = (filename.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
  const d = new Date();
  const base = `products/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${randomBytes(8).toString("hex")}`;
  return responsive ? `${base}-1600.webp` : `${base}.${ext}`;
}

const RESPONSIVE_KEY = /^(products\/\d{4}\/\d{2}|reviews\/\d+)\/[0-9a-f]{16}-1600\.webp$/;
/** Key of the 640 px copy for a key made by mediaKey(…, true); null for anything else. */
export const smallKey = (key: string) => (RESPONSIVE_KEY.test(key) ? key.replace(/-1600\.webp$/, "-640.webp") : null);

async function sign(key: string, contentType: string) {
  const r2 = env.r2();
  const client = new AwsClient({ accessKeyId: r2.accessKeyId, secretAccessKey: r2.secretAccessKey, service: "s3", region: "auto" });
  const url = new URL(`https://${r2.accountId}.r2.cloudflarestorage.com/${r2.bucket}/${key}`);
  url.searchParams.set("X-Amz-Expires", "600");
  // Every upload gets a new random name and is never overwritten, so the CDN and browsers may keep it for a year.
  const headers = { "Content-Type": contentType, "Cache-Control": "public, max-age=31536000, immutable" };
  const signed = await client.sign(new Request(url, { method: "PUT", headers }), { aws: { signQuery: true } });
  return { uploadUrl: signed.url, headers };
}

export async function presignUpload(filename: string, contentType: string, responsive = false) {
  const key = mediaKey(filename, responsive);
  const small = smallKey(key);
  return {
    ...(await sign(key, contentType)),
    publicUrl: `${env.r2().publicUrl}/${key}`,
    small: small ? await sign(small, contentType) : null,
  };
}

export async function deleteMedia(publicUrl: string) {
  const r2 = env.r2();
  // Local dev (no media host): files live in public/uploads.
  if (!r2.publicUrl && !env.isProd && /^\/uploads\/[a-z0-9/_-]+\.[a-z0-9]{1,5}$/i.test(publicUrl) && !publicUrl.includes("..")) {
    const { rm } = await import("node:fs/promises");
    const key = publicUrl.slice("/uploads/".length);
    const keys = [key, ...(smallKey(key) ? [smallKey(key)!] : [])];
    await Promise.all(keys.map((k) => rm(`${process.cwd()}/public/uploads/${k}`, { force: true })));
    return;
  }
  if (!r2.publicUrl || !publicUrl.startsWith(r2.publicUrl + "/")) return;
  const key = publicUrl.slice(r2.publicUrl.length + 1);
  const bucket = mediaBucket();
  const keys = [key, ...(smallKey(key) ? [smallKey(key)!] : [])];
  if (bucket) return void (await Promise.all(keys.map((k) => bucket.delete(k))));
  if (!env.r2Configured()) return;
  const client = new AwsClient({ accessKeyId: r2.accessKeyId, secretAccessKey: r2.secretAccessKey, service: "s3", region: "auto" });
  for (const k of keys) await client.fetch(`https://${r2.accountId}.r2.cloudflarestorage.com/${r2.bucket}/${k}`, { method: "DELETE" });
}

export const isVideo = (url: string) => /\.(mp4|webm|mov)(\?|$)/i.test(url);

// ── Shopper review photos ──
// Shoppers never get presigned URLs: their photos always pass through our server (/api/review-photo), so the size,
// type and owner are checked before anything is stored. Keys: reviews/<userId>/<random>-1600.webp (+ -640.webp beside
// it), or reviews/<userId>/<random>.jpg from browsers that can't write WebP.

/** Where stored media is served from: the R2 public URL, or /uploads in local dev. Empty = not set up. */
export function mediaBase() {
  const pub = env.r2().publicUrl;
  if (pub) return pub;
  return env.isProd ? "" : "/uploads";
}

export function reviewPhotoKey(userId: number, type: "image/webp" | "image/jpeg") {
  const id = randomBytes(8).toString("hex");
  return type === "image/webp" ? `reviews/${userId}/${id}-1600.webp` : `reviews/${userId}/${id}.jpg`;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True only for a photo stored by our review upload under this user's own prefix (never a foreign URL). */
export function isOwnReviewPhoto(url: string, userId: number) {
  const base = mediaBase();
  if (!base) return false;
  return new RegExp(`^${escapeRe(base)}/reviews/${userId}/[0-9a-f]{16}(-1600\\.webp|\\.jpg)$`).test(url);
}

/** Admin-added review photos: only a photo file made by our own upload (products/YYYY/MM/<random>…), nothing else on the host. */
export function isAdminUploadedPhoto(url: string) {
  const base = mediaBase();
  if (!base) return false;
  return new RegExp(`^${escapeRe(base)}/products/\\d{4}/\\d{2}/[0-9a-f]{16}(-1600\\.webp|\\.(jpg|jpeg|png|webp|avif))$`).test(url);
}

/** Stores bytes under `key` (bound bucket on Workers, S3 API with keys, or public/uploads in dev) and returns the public URL. */
export async function putMedia(key: string, bytes: Uint8Array, contentType: string) {
  const headers = { "Content-Type": contentType, "Cache-Control": "public, max-age=31536000, immutable" };
  const r2 = env.r2();
  const bucket = mediaBucket();
  if (bucket && r2.publicUrl) {
    await bucket.put(key, bytes.slice().buffer as ArrayBuffer, { httpMetadata: { contentType, cacheControl: headers["Cache-Control"] } });
    return `${r2.publicUrl}/${key}`;
  }
  if (env.r2Configured()) {
    const client = new AwsClient({ accessKeyId: r2.accessKeyId, secretAccessKey: r2.secretAccessKey, service: "s3", region: "auto" });
    const res = await client.fetch(`https://${r2.accountId}.r2.cloudflarestorage.com/${r2.bucket}/${key}`, { method: "PUT", body: bytes.slice().buffer as ArrayBuffer, headers });
    if (!res.ok) throw new Error(`Storage refused the upload (${res.status}).`);
    return `${r2.publicUrl}/${key}`;
  }
  if (env.isProd) throw new Error("Media storage isn't set up.");
  const { mkdir, writeFile } = await import("node:fs/promises");
  await mkdir(`${process.cwd()}/public/uploads/${key.split("/").slice(0, -1).join("/")}`, { recursive: true });
  await writeFile(`${process.cwd()}/public/uploads/${key}`, bytes);
  return `/uploads/${key}`;
}
