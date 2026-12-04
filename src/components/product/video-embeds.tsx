import { parseVideo } from "@/lib/video-embed";

/** Product videos as the platforms' own players (Instagram reels, YouTube videos and Shorts). Lazy: nothing loads until scrolled near. */
export function VideoEmbeds({ links, name }: { links: string[]; name: string }) {
  const vids = links.map(parseVideo).filter((v) => v !== null);
  if (!vids.length) return null;
  return (
    <ul className="mt-8 flex snap-x snap-mandatory scroll-px-[var(--gutter)] gap-4 overflow-x-auto pb-2 lg:gap-6">
      {vids.map((v, i) => (
        <li
          key={v.src}
          className={
            v.vertical
              ? "w-[min(82vw,340px)] shrink-0 snap-start"
              : "w-[min(88vw,640px)] shrink-0 snap-start"
          }
        >
          <div className={`overflow-hidden rounded-[var(--radius-card)] border border-line bg-paper-2 ${v.kind === "instagram" ? "aspect-[9/16.6]" : v.vertical ? "aspect-[9/16]" : "aspect-video"}`}>
            <iframe
              src={v.src}
              title={`${name}: video ${i + 1}`}
              loading="lazy"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="h-full w-full border-0"
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
