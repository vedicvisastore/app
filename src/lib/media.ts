/**
 * Responsive product photos. Photos uploaded since Dec 2026 (and old ones converted by scripts/compress-media.ts) are
 * stored as WebP in two sizes next to each other:
 *   …/<id>-1600.webp  (long edge ≤ 1600 px, product page)
 *   …/<id>-640.webp   (long edge ≤ 640 px, cards, cart, thumbnails)
 * The database keeps the -1600 URL; the small one is found by name. Any other URL is shown as it is.
 */
export const BIG = 1600;
export const SMALL = 640;
const RESPONSIVE = /-1600\.webp(?=$|\?)/;

export const isResponsive = (src: string) => RESPONSIVE.test(src);
export const smallOf = (src: string) => src.replace(RESPONSIVE, `-${SMALL}.webp`);
export const srcSetOf = (src: string) => (isResponsive(src) ? `${smallOf(src)} ${SMALL}w, ${src} ${BIG}w` : undefined);

/** Typical slots. Cards: 2 across on phones, about 300 px on laptops. */
export const SIZES = {
  card: "(min-width: 1024px) 320px, (min-width: 640px) 33vw, 50vw",
  thumb: "160px",
  half: "(min-width: 768px) 50vw, 100vw",
  full: "100vw",
} as const;
