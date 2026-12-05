"use client";
import { useMutation } from "@tanstack/react-query";
import { compressImage } from "@/lib/image-compress";
import { useTRPC } from "@/lib/trpc/client";

type LocalReply = { url?: string; key?: string; error?: string };

async function postLocal(query: string, body: Blob, type: string): Promise<{ url: string; key: string }> {
  const res = await fetch(`/api/upload?${query}`, { method: "POST", body, headers: { "Content-Type": type } });
  const j = (await res.json()) as LocalReply;
  if (!res.ok || !j.url || !j.key) throw new Error(j.error ?? "Upload failed");
  return { url: j.url, key: j.key };
}

/**
 * Uploads one file and returns its public URL. Photos are shrunk in the browser first (WebP, 1600 px + a 640 px
 * copy, see lib/image-compress.ts); videos and GIFs go up as they are. Straight to R2 with presigned URLs when S3
 * keys exist, otherwise through /api/upload (bound bucket on Workers, public/uploads in dev).
 */
export function useUploadFile() {
  const trpc = useTRPC();
  const presign = useMutation(trpc.admin.presignUpload.mutationOptions());
  return async (file: File): Promise<string> => {
    const c = await compressImage(file).catch(() => null);
    const responsive = c?.type === "image/webp";
    const body: Blob = c ? c.big : file;
    const type = c ? c.type : file.type;
    const name = c ? file.name.replace(/\.[^.]+$/, "") + (responsive ? ".webp" : ".jpg") : file.name;

    const p = await presign.mutateAsync({ filename: name, contentType: type, size: body.size, responsive });
    if (p.mode === "r2") {
      const puts = [fetch(p.uploadUrl, { method: "PUT", body, headers: p.headers })];
      if (responsive && p.small) puts.push(fetch(p.small.uploadUrl, { method: "PUT", body: c!.small, headers: p.small.headers }));
      for (const res of await Promise.all(puts)) if (!res.ok) throw new Error(`Upload failed (${res.status}).`);
      return p.publicUrl;
    }
    const big = await postLocal(`name=${encodeURIComponent(name)}${responsive ? "&responsive=1" : ""}`, body, type);
    if (responsive) await postLocal(`smallOf=${encodeURIComponent(big.key)}`, c!.small, type);
    return big.url;
  };
}
