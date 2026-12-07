"use client";
/**
 * "See It Unboxed": words on the left, videos on the right as same-size picture tiles with a play button (YouTube's
 * own thumbnail; Instagram has none we may use, so the product photo). Nothing from YouTube/Instagram loads until a
 * tile is tapped; then the platform's player opens in a dialog (Instagram's frame comes with its own header, which
 * is fine there and looked messy inline). Several videos = a swipeable row. Phones: words on top.
 */
import { useRef, useState } from "react";
import { ArrowUpRight, Play, X } from "lucide-react";
import { parseVideo, type VideoEmbed } from "@/lib/video-embed";
import { Media } from "@/components/ui";

export function VideoSection({
  links,
  name,
  poster,
  title,
  lede,
  watch,
  close,
}: {
  links: string[];
  name: string;
  poster: string | null;
  title: string;
  lede: string;
  watch: string;
  close: string;
}) {
  const vids = links.map(parseVideo).filter((v): v is VideoEmbed => v !== null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState<VideoEmbed | null>(null);
  if (!vids.length) return null;
  const one = vids.length === 1;
  const few = vids.length <= 3; // fit side by side on laptops; more become a swipeable row
  const first = vids[0];
  const platform = (v: VideoEmbed) => (v.kind === "instagram" ? "Instagram" : "YouTube");

  const open = (v: VideoEmbed) => {
    setPlaying(v);
    dialog.current?.showModal();
  };
  const shut = () => {
    dialog.current?.close();
  };

  return (
    <div className={`grid items-center gap-8 lg:gap-14 ${few ? (one ? "md:grid-cols-[minmax(0,1fr)_auto]" : "lg:grid-cols-[minmax(0,1fr)_auto]") : "lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]"}`}>
      <div className="max-w-md">
        <h2 id="videos">{title}</h2>
        <p className="mt-3 text-lg leading-relaxed text-ink-soft">{lede}</p>
        <a href={first.url} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex min-h-11 items-center gap-1.5 font-bold text-royal hover:underline">
          <PlatformIcon kind={first.kind} />
          {watch.replace("{platform}", platform(first))}
          <ArrowUpRight className="size-4" aria-hidden />
        </a>
      </div>

      <ul className={`flex snap-x snap-mandatory scroll-px-[var(--gutter)] gap-4 overflow-x-auto pb-2 lg:gap-5 ${few ? "lg:overflow-visible" : ""}`}>
        {vids.map((v, i) => (
          <li key={v.src} className={`shrink-0 snap-start ${one ? "w-[min(72vw,320px)]" : "w-[min(64vw,250px)]"}`}>
            <button
              type="button"
              onClick={() => open(v)}
              aria-label={`Play video ${i + 1}: ${name} on ${platform(v)}`}
              className="group relative block aspect-[4/5] w-full overflow-hidden rounded-[var(--radius-card)] bg-shyam text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-royal"
            >
              {v.thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={v.thumb}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className={`h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none ${v.vertical ? "scale-[1.45] group-hover:scale-[1.5]" : ""}`}
                />
              ) : poster ? (
                <Media src={poster} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none" />
              ) : null}
              <span className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/0 to-black/10" aria-hidden />
              <span className="absolute inset-0 grid place-items-center" aria-hidden>
                <span className="grid size-16 place-items-center rounded-full bg-white/95 shadow-float transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none">
                  <Play className="ml-1 size-6 fill-shyam text-shyam" />
                </span>
              </span>
              <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/45 py-1 pr-2.5 pl-1.5 text-xs font-bold text-white backdrop-blur-sm">
                <PlatformIcon kind={v.kind} />
                {platform(v)}
              </span>
            </button>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialog}
        onClose={() => setPlaying(null)}
        onClick={(e) => e.target === e.currentTarget && shut()}
        aria-label={name}
        className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none place-items-center bg-transparent p-4 backdrop:bg-black/80 open:grid"
      >
        {playing && (
          <div className="relative">
            <button
              type="button"
              onClick={shut}
              aria-label={close}
              className="absolute -top-12 right-0 grid size-10 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"
            >
              <X className="size-5" />
            </button>
            <div
              className={`overflow-hidden rounded-[var(--radius-card)] bg-black ${
                playing.kind === "instagram"
                  ? "aspect-[9/16.6] h-[min(82svh,760px)] max-w-[calc(100vw-2rem)] bg-white"
                  : playing.vertical
                    ? "aspect-[9/16] h-[min(82svh,760px)] max-w-[calc(100vw-2rem)]"
                    : "aspect-video w-[min(92vw,1040px)]"
              }`}
            >
              <iframe
                src={playing.kind === "youtube" ? `${playing.src}&autoplay=1` : playing.src}
                title={`${name}: video`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                className="h-full w-full border-0"
              />
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}

/** Small brand marks for the tags and the link (drawn here; brand icons aren't in our icon set). */
function PlatformIcon({ kind }: { kind: VideoEmbed["kind"] }) {
  if (kind === "youtube")
    return (
      <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden>
        <rect x="1.5" y="4.5" width="21" height="15" rx="4.5" fill="#FF0000" />
        <path d="M10 8.8v6.4l5.6-3.2z" fill="#fff" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden>
      <defs>
        <radialGradient id="vv-ig" cx="30%" cy="107%" r="150%">
          <stop offset="0" stopColor="#fdf497" />
          <stop offset=".05" stopColor="#fdf497" />
          <stop offset=".45" stopColor="#fd5949" />
          <stop offset=".6" stopColor="#d6249f" />
          <stop offset=".9" stopColor="#285AEB" />
        </radialGradient>
      </defs>
      <rect x="2" y="2" width="20" height="20" rx="6" fill="url(#vv-ig)" />
      <rect x="6.5" y="6.5" width="11" height="11" rx="3.5" fill="none" stroke="#fff" strokeWidth="1.7" />
      <circle cx="12" cy="12" r="2.7" fill="none" stroke="#fff" strokeWidth="1.7" />
      <circle cx="16.4" cy="7.6" r="1" fill="#fff" />
    </svg>
  );
}
