/**
 * Product videos (unboxing reels etc.): the owner pastes a normal YouTube or Instagram link; we turn it into the
 * platform's own embed player. Anything else is refused, so only these two players are ever framed (see CSP frame-src).
 */
export type VideoEmbed = { kind: "youtube" | "instagram"; src: string; vertical: boolean; url: string; thumb: string | null };

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

export function parseVideo(input: string): VideoEmbed | null {
  let u: URL;
  try {
    u = new URL(input.trim().replace(/^(?!https?:\/\/)/i, "https://"));
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  const parts = u.pathname.split("/").filter(Boolean);

  if (host === "youtube.com" || host === "youtube-nocookie.com" || host === "youtu.be") {
    let id = "";
    let vertical = false;
    if (host === "youtu.be") id = parts[0] ?? "";
    else if (parts[0] === "watch") id = u.searchParams.get("v") ?? "";
    else if (["shorts", "embed", "live", "v"].includes(parts[0] ?? "")) {
      id = parts[1] ?? "";
      vertical = parts[0] === "shorts";
    }
    if (!YT_ID.test(id)) return null;
    return { kind: "youtube", src: `https://www.youtube-nocookie.com/embed/${id}?rel=0`, vertical, url: `https://www.youtube.com/${vertical ? `shorts/${id}` : `watch?v=${id}`}`, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
  }
  if (host === "instagram.com") {
    // /reel/CODE, /reels/CODE, /p/CODE, /tv/CODE, also /username/reel/CODE
    const i = parts.findIndex((p) => ["reel", "reels", "p", "tv"].includes(p));
    const code = i >= 0 ? parts[i + 1] : "";
    if (!code || !/^[A-Za-z0-9_-]{5,40}$/.test(code)) return null;
    const kind = parts[i] === "p" ? "p" : "reel";
    return { kind: "instagram", src: `https://www.instagram.com/${kind}/${code}/embed/`, vertical: true, url: `https://www.instagram.com/${kind}/${code}/`, thumb: null };
  }
  return null;
}

export const VIDEO_LIMIT = 6;
