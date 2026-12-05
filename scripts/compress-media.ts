/**
 * Shrink photos uploaded before in-browser compression existed (many are 2–4 MB PNGs).
 * For every photo URL in products.images, festivals.image and order_items.image it makes
 *   <same name>-1600.webp  (long edge ≤ 1600 px)  and  <same name>-640.webp  (≤ 640 px)
 * next to the original, then points the database at the -1600 URL (the store finds the -640 copy by name,
 * see src/lib/media.ts). Originals are NOT deleted, so going back is just the old URLs.
 *
 *   DATABASE_URL=… [R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… R2_BUCKET=… R2_PUBLIC_URL=…] \
 *     npx tsx scripts/compress-media.ts [--apply]
 *
 * Dry run by default: downloads and compresses everything and prints old → new sizes, uploads nothing.
 * --apply uploads both copies (R2 for R2_PUBLIC_URL links, public/uploads for local /uploads links), then rewrites
 * the URLs in one transaction. Safe to run again: already converted URLs are skipped.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { AwsClient } from "aws4fetch";
import postgres from "postgres";
import sharp from "sharp";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const apply = process.argv.includes("--apply");
const sql = postgres(url, { max: 1, ssl: /neon\.tech/.test(url) ? "require" : undefined });

const r2 = {
  accountId: process.env.R2_ACCOUNT_ID ?? "",
  accessKeyId: process.env.R2_ACCESS_KEY_ID ?? "",
  secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "",
  bucket: process.env.R2_BUCKET ?? "",
  publicUrl: (process.env.R2_PUBLIC_URL ?? "").replace(/\/$/, ""),
};
const s3 = r2.accessKeyId ? new AwsClient({ accessKeyId: r2.accessKeyId, secretAccessKey: r2.secretAccessKey, service: "s3", region: "auto" }) : null;

const RASTER = /\.(png|jpe?g|webp|avif)$/i;
const done = (u: string) => /-1600\.webp$/.test(u);

type Where = { kind: "r2"; key: string } | { kind: "local"; path: string };
function where(u: string): Where | null {
  if (r2.publicUrl && u.startsWith(r2.publicUrl + "/")) return { kind: "r2", key: u.slice(r2.publicUrl.length + 1) };
  if (u.startsWith("/uploads/")) return { kind: "local", path: `${process.cwd()}/public${u}` };
  return null;
}

async function load(u: string, w: Where): Promise<Buffer> {
  if (w.kind === "local") return readFile(w.path);
  const res = await fetch(u);
  if (!res.ok) throw new Error(`download ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function save(w: Where, suffix: string, body: Buffer) {
  if (w.kind === "local") {
    const p = w.path.replace(RASTER, suffix);
    await mkdir(dirname(p), { recursive: true });
    return writeFile(p, body);
  }
  if (!s3) throw new Error("R2 keys missing");
  const key = w.key.replace(RASTER, suffix);
  const res = await s3.fetch(`https://${r2.accountId}.r2.cloudflarestorage.com/${r2.bucket}/${key}`, {
    method: "PUT",
    body: new Uint8Array(body),
    headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable" },
  });
  if (!res.ok) throw new Error(`upload ${key}: ${res.status}`);
}

const webp = (img: Buffer, edge: number, quality: number) =>
  sharp(img, { failOn: "none" }).rotate().resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true }).webp({ quality, effort: 5 }).toBuffer();

const kb = (n: number) => `${Math.round(n / 1024)} KB`;

async function main() {
  const products = await sql<{ id: number; images: string[] }[]>`select id, images from products`;
  const festivals = await sql<{ id: number; image: string }[]>`select id, image from festivals where image is not null`;
  const items = await sql<{ image: string }[]>`select distinct image from order_items where image is not null`;
  const all = new Set<string>([...products.flatMap((p) => p.images), ...festivals.map((f) => f.image), ...items.map((i) => i.image)]);
  const todo = [...all].filter((u) => RASTER.test(u) && !done(u) && where(u));
  const skipped = [...all].filter((u) => !todo.includes(u) && !done(u) && RASTER.test(u));
  console.log(`${all.size} media links, ${todo.length} photos to convert${skipped.length ? `, ${skipped.length} skipped (not ours)` : ""}`);

  const map = new Map<string, string>();
  let before = 0, afterBig = 0, afterSmall = 0;
  for (const [i, u] of todo.entries()) {
    const w = where(u)!;
    try {
      const orig = await load(u, w);
      let [big, small] = await Promise.all([webp(orig, 1600, 90), webp(orig, 640, 82)]);
      // Already well compressed: try the card quality for the big copy too; tiny files that still don't shrink stay as they are.
      if (big.length >= orig.length * 0.9) big = await webp(orig, 1600, 82);
      if (big.length >= orig.length * 0.9 && orig.length < 300 * 1024) {
        console.log(`${String(i + 1).padStart(3)}/${todo.length} ${kb(orig.length).padStart(8)}   already small, kept  ${u.split("/").pop()}`);
        continue;
      }
      before += orig.length;
      afterBig += big.length;
      afterSmall += small.length;
      console.log(`${String(i + 1).padStart(3)}/${todo.length} ${kb(orig.length).padStart(8)} → ${kb(big.length).padStart(7)} + ${kb(small.length).padStart(6)}  ${u.split("/").pop()}`);
      if (apply) {
        await save(w, "-640.webp", small); // small first, so a -1600 link never exists without its -640 copy
        await save(w, "-1600.webp", big);
      }
      map.set(u, u.replace(RASTER, "-1600.webp"));
    } catch (e) {
      console.warn(`skip ${u}: ${(e as Error).message}`);
    }
  }
  console.log(`total ${kb(before)} → ${kb(afterBig)} (big) / ${kb(afterSmall)} (small, used on cards)`);
  if (!apply) return console.log("dry run: nothing uploaded or changed (add --apply)");

  await sql.begin(async (tx) => {
    for (const p of products) {
      const next = p.images.map((u) => map.get(u) ?? u);
      if (next.some((u, i) => u !== p.images[i])) await tx`update products set images = ${tx.json(next)}, updated_at = now() where id = ${p.id}`;
    }
    for (const f of festivals) if (map.has(f.image)) await tx`update festivals set image = ${map.get(f.image)!} where id = ${f.id}`;
    for (const [from, to] of map) await tx`update order_items set image = ${to} where image = ${from}`;
  });
  console.log(`database updated (${map.size} links). Clear the store cache (any admin save) or wait up to 15 minutes.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => sql.end());
