import { TRPCError } from "@trpc/server";
import { Package, RotateCcw } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductCard } from "@/components/product/cards";
import { Badge, Container, Media, Price, ProductArt } from "@/components/ui";
import { inr, launchLabel } from "@/lib/utils";
import { plainText, snippet } from "@/lib/rich-text";
import { FaqList, RichText } from "@/components/product/rich-text";
import { ReadMore } from "@/components/product/read-more";
import { ProductStory } from "@/components/product/story";
import { ProductReviews } from "@/components/product/reviews";
import { RatingLine } from "@/components/product/stars";
import type { ProductReviewData } from "@/server/reviews";
import { VideoSection } from "@/components/product/video-embeds";
import { socialUrl } from "@/lib/settings-defaults";
import { api } from "@/server/caller";
import { BuyBox } from "./buy-box";
import { ProductSectionNav } from "@/components/product/section-nav";
import { SaleCountdown } from "@/components/product/sale-ends";
import { fmt } from "@/content/defaults";
import { getSite } from "@/server/site-config";
import { Gallery } from "./gallery";
import { PincodeCheck } from "./pincode-check";

type Params = Promise<{ slug: string }>;

async function load(slug: string) {
  const trpc = await api();
  try {
    return await trpc.catalog.product({ slug });
  } catch (e) {
    if (e instanceof TRPCError && e.code === "NOT_FOUND") return null;
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const trpc = await api();
  const p = await trpc.catalog.spotlight({ slug }).catch(() => null);
  if (!p) return { title: "Not found" };
  const description = p.tagline || snippet(plainText(p.description)) || undefined;
  return { title: p.name, description, alternates: { canonical: `/p/${p.slug}` }, openGraph: { images: p.images[0] ? [p.images[0]] : undefined } };
}

export default async function ProductPage({ params }: { params: Params }) {
  const { slug } = await params;
  const p = await load(slug);
  if (!p) notFound();
  const trpc = await api();
  const [all, settings, { content }, reviews] = await Promise.all([trpc.catalog.list({}), trpc.catalog.settings(), getSite(), trpc.reviews.summary({ productId: p.id })]);
  const c = content.product;
  const related = all
    .filter((x) => x.id !== p.id && (p.kind === "bundle" ? x.bundleGroup === p.bundleGroup : x.categorySlug === p.categorySlug))
    .concat(all.filter((x) => x.id !== p.id && x.kind === "bundle" && p.kind === "single" && p.partOf.some((b) => b.slug === x.slug)))
    // Top up with other things in the store so the band never looks empty next to the questions.
    .concat(all.filter((x) => x.id !== p.id && !x.boxOnly && !x.upcoming))
    .filter((x, i, arr) => arr.findIndex((y) => y.id === x.id) === i)
    .slice(0, 4);
  const saving = p.worth - p.price;

  return (
    <>
      <Container className="grid gap-10 pt-8 md:grid-cols-2 lg:gap-16" data-pid={p.id} data-s="product.main">
        <div className="md:col-span-2"><nav aria-label="Breadcrumb" className="text-sm text-ink-mute">
          <ol className="flex flex-wrap items-center gap-1.5">
            <li><Link href="/shop" className="hover:text-royal">Shop</Link></li>
            <li aria-hidden>/</li>
            {p.kind === "bundle" && p.bundleGroup ? (
              <li><Link href={`/shop?group=${p.bundleGroup.toLowerCase().replace(/\s+/g, "-")}`} className="hover:text-royal">{p.bundleGroup}</Link></li>
            ) : p.categorySlug ? (
              <li><Link href={`/shop?category=${p.categorySlug}`} className="hover:text-royal">{p.categoryName}</Link></li>
            ) : null}
          </ol>
        </nav></div>
        <Gallery images={p.images} name={p.name} seed={p.id} />

        <div className="md:sticky md:top-28 md:self-start">
          <div className="flex flex-wrap gap-2">
            {p.boxOnly && <Badge tone="mor">{c.boxOnlyTag}</Badge>}
            {p.upcoming && <Badge tone="haldi">{launchLabel(p.launchAt)}</Badge>}
            {p.saleLabel && !p.upcoming && !p.boxOnly && <Badge tone="gulal">{p.saleLabel}</Badge>}
          </div>
          <h1 className="mt-3 text-[length:var(--text-display-s)]">{p.name}</h1>
          {reviews.count > 0 && (
            <a href="#reviews" className="mt-2 inline-flex min-h-8 items-center hover:underline">
              <RatingLine average={reviews.average} count={reviews.count} label={reviews.count === 1 ? content.reviews.countLinkOne : fmt(content.reviews.countLink, { count: reviews.count })} />
            </a>
          )}
          {p.tagline && <p className="mt-2 text-lg text-ink-soft">{p.tagline}</p>}
          {p.boxOnly ? (
            <BoxOnly boxes={p.partOf} title={c.boxOnlyTitle} body={p.partOf.length ? c.boxOnlyBody : c.boxOnlyNone} cta={c.viewBox} />
          ) : (
            <>
              <div className="mt-5">
                <Price price={p.price} mrp={p.mrp} size="lg" />
                {!p.upcoming && <SaleCountdown at={p.saleEndsAt} />}
                {saving > 0 && <p className="mt-1 text-sm font-normal text-mor">Worth {inr(p.worth)} if bought separately, box included. You save {inr(saving)}.</p>}
              </div>
              <BuyBox productId={p.id} available={p.available} name={p.name} price={p.price} mrp={p.mrp} upcoming={p.upcoming ? launchLabel(p.launchAt) : null} instagram={socialUrl("instagram", settings.instagram)} />
            </>
          )}

          <div className="mt-6 space-y-3 rounded-2xl border border-line p-4">
            <PincodeCheck daysMin={settings.deliveryDaysMin} daysMax={settings.deliveryDaysMax} />
            <p className="flex items-start gap-3 text-sm text-ink-soft">
              <Package className="mt-0.5 size-4 shrink-0 text-yamuna" aria-hidden />
              {settings.freeShippingThreshold > 0
                ? fmt(c.freeShipping, { threshold: inr(settings.freeShippingThreshold), fee: inr(settings.shippingFee) })
                : c.alwaysFree}
            </p>
            <p className="flex items-start gap-3 text-sm text-ink-soft">
              <RotateCcw className="mt-0.5 size-4 shrink-0 text-yamuna" aria-hidden />
              {c.damaged}
            </p>
          </div>

          {p.description && (
            <div id="details" className="mt-8">
              <h2 className="font-sans text-lg font-bold">{p.kind === "bundle" ? c.aboutBox : c.aboutProduct}</h2>
              <div className="mt-3">
                <ReadMore more={c.readMore} less={c.readLess}>
                  <RichText text={p.description} />
                </ReadMore>
              </div>
            </div>
          )}

          {p.partOf.length > 0 && !p.boxOnly && (
            <p className="mt-6 text-sm text-ink-soft">
              Also included in{" "}
              {p.partOf.map((b, i) => (
                <span key={b.slug}>
                  {i > 0 && (i === p.partOf.length - 1 ? " and " : ", ")}
                  <Link href={`/p/${b.slug}`} className="font-bold text-royal hover:underline">
                    {b.name}
                  </Link>
                </span>
              ))}
              .
            </p>
          )}
        </div>
      </Container>

      {/* Phones: jump chips to each part of a long page (only parts that are on it) */}
      <ProductSectionNav
        label={content.nav.jumpLabel}
        items={[
          ...(p.description ? [{ id: "details", label: content.nav.jumpDetails }] : []),
          ...(p.components.length ? [{ id: "contents", label: content.nav.jumpInside }] : []),
          ...(p.videos.length ? [{ id: "videos", label: content.nav.jumpVideos }] : []),
          ...(reviews.count > 0 ? [{ id: "reviews", label: content.nav.jumpReviews }] : []),
          ...(p.story?.trim() ? [{ id: "product-story-title", label: content.nav.jumpStory }] : []),
          ...(p.faqs.length ? [{ id: "faqs", label: content.nav.jumpQuestions }] : []),
          ...(related.length ? [{ id: "related", label: content.nav.jumpRelated }] : []),
        ]}
      />

      {p.components.length > 0 && (
        <section className="pt-[var(--section-gap)]" aria-labelledby="contents" data-tint="gold">
          <Container>
            <h2 id="contents">
              {c.insideTitle}
            </h2>
            <p className="mt-2 text-ink-soft">{c.insideLede}</p>
            <ul className="mt-8 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-5 lg:gap-x-6">
              {p.components.map((c) => (
                <li key={c.id}>
                  <div className="group">
                    <Link href={`/p/${c.slug}`} aria-label={c.name} className="relative block aspect-square overflow-hidden rounded-2xl bg-sky">
                      {c.image ? <Media src={c.image} alt={c.name} className="h-full w-full object-cover" /> : <ProductArt name={c.name} seed={c.id} />}
                    </Link>
                    <p className="mt-3 text-sm leading-snug font-bold group-hover:text-royal">
                      <Link href={`/p/${c.slug}`}>{c.qty > 1 && `${c.qty} × `}{c.name}</Link>
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </Container>
        </section>
      )}

      {p.videos.length > 0 && (
        <section className="pt-[var(--section-gap)]" aria-labelledby="videos">
          <Container>
            <VideoSection links={p.videos} name={p.name} poster={p.images.find((x) => !/\.(mp4|webm|mov)(\?|$)/i.test(x)) ?? null} title={c.videosTitle} lede={c.videosLede} watch={c.videosWatch} close={c.videosClose} />
          </Container>
        </section>
      )}

      {/* "Is it good?" comes right after "what's inside", before the longer story. */}
      <ProductReviews productId={p.id} slug={p.slug} initial={reviews} />

      {p.story?.trim() && <ProductStory text={p.story} title={fmt(c.storyTitle, { name: p.name })} kicker={c.storyKicker} />}

      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(p, reviews) }} />

      {(p.faqs.length > 0 || related.length > 0) && (
        <section
          className="mt-[var(--section-gap)] -mb-[var(--section-gap-s)] bg-paper-2 pt-[var(--section-gap-s)] pb-[calc(var(--section-gap-s)*0.75)]"
          aria-label={[p.faqs.length ? c.faqTitle : "", related.length ? c.relatedTitle : ""].filter(Boolean).join(", ")}
          data-s="product.related"
        >
          <Container
            className={
              p.faqs.length && related.length ? "grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14" : p.faqs.length ? "max-w-3xl" : ""
            }
          >
            {p.faqs.length > 0 && (
              <div className={related.length ? "lg:sticky lg:top-28 lg:self-start" : ""}>
                <h2 id="faqs">{c.faqTitle}</h2>
                <div className="mt-6">
                  <FaqList faqs={p.faqs} />
                </div>
                <p className="mt-4 text-sm text-ink-soft">
                  {c.faqAsk}{" "}
                  <Link href="/contact" className="font-bold text-royal hover:underline">
                    {c.faqAskLink}
                  </Link>
                </p>
              </div>
            )}
            {related.length > 0 && (
              <div>
                <h2 id="related">{c.relatedTitle}</h2>
                <div className={`mt-6 grid grid-cols-2 gap-x-4 gap-y-10 lg:gap-x-6 ${p.faqs.length ? "md:grid-cols-4 lg:grid-cols-2" : "md:grid-cols-4"}`}>
                  {related.map((r) => (
                    <ProductCard key={r.id} p={r} />
                  ))}
                </div>
              </div>
            )}
          </Container>
        </section>
      )}
    </>
  );
}

/** Items that only come inside boxes: no price or cart buttons, just the boxes that have them. */
function BoxOnly({ boxes, title, body, cta }: { boxes: { slug: string; name: string; image: string | null; price: number }[]; title: string; body: string; cta: string }) {
  return (
    <div className="mt-6 rounded-[var(--radius-card)] bg-sky/60 p-5">
      <p className="font-display text-2xl">{title}</p>
      <p className="mt-1 text-ink-soft">{body}</p>
      {boxes.length > 0 && (
        <ul className="mt-4 space-y-2">
          {boxes.map((b, i) => (
            <li key={b.slug}>
              <Link href={`/p/${b.slug}`} className="flex items-center gap-3 rounded-2xl bg-paper p-2.5 pr-4 transition-colors hover:bg-paper-2">
                <span className="size-14 shrink-0 overflow-hidden rounded-xl bg-paper-2">
                  {b.image ? <Media src={b.image} alt="" className="h-full w-full object-cover" /> : <ProductArt name={b.name} seed={i + 1} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{b.name}</span>
                  <span className="text-sm text-ink-soft">{inr(b.price)}</span>
                </span>
                <span className="shrink-0 text-sm font-bold text-royal">{cta} →</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Structured data for search engines and AI answers: the product (with its offer when it is sold alone, and its real reviews) and its FAQs. */
function jsonLd(p: NonNullable<Awaited<ReturnType<typeof load>>>, reviews: ProductReviewData) {
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://vedicvisa.com").replace(/\/$/, "");
  const url = `${site}/p/${p.slug}`;
  const graph: Record<string, unknown>[] = [];
  if (!p.boxOnly) {
    graph.push({
      "@type": "Product",
      "@id": `${url}#product`,
      name: p.name,
      url,
      description: snippet(p.tagline || plainText(p.description), 500) || undefined,
      image: p.images.length ? p.images.filter((i) => !/\.(mp4|webm|mov)$/i.test(i)).slice(0, 6) : undefined,
      brand: { "@type": "Brand", name: "VedicVisa" },
      category: p.kind === "bundle" ? (p.bundleGroup ?? undefined) : (p.categoryName ?? undefined),
      offers: {
        "@type": "Offer",
        url,
        priceCurrency: "INR",
        price: (p.price / 100).toFixed(2),
        ...(p.saleEndsAt && { priceValidUntil: new Date(p.saleEndsAt).toISOString().slice(0, 10) }),
        availability: p.upcoming ? "https://schema.org/PreOrder" : p.available === 0 ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
        itemCondition: "https://schema.org/NewCondition",
      },
      // Only published reviews written on this store by shoppers (`ld`): Google wants ratings collected directly
      // from the site's users, so feedback typed in by the admin (WhatsApp etc.) stays on the page but not here.
      ...(reviews.ld.count > 0 && {
        aggregateRating: { "@type": "AggregateRating", ratingValue: (Math.round(reviews.ld.average * 10) / 10).toFixed(1), reviewCount: reviews.ld.count, bestRating: 5, worstRating: 1 },
        review: reviews.ld.items.map((r) => ({
          "@type": "Review",
          reviewRating: { "@type": "Rating", ratingValue: r.rating, bestRating: 5, worstRating: 1 },
          author: { "@type": "Person", name: r.name },
          datePublished: r.date.slice(0, 10),
          ...(r.title && { name: r.title }),
          reviewBody: r.body,
          ...(r.images.some((u) => u.startsWith("https://")) && { image: r.images.filter((u) => u.startsWith("https://")) }),
        })),
      }),
    });
  }
  if (p.faqs.length)
    graph.push({
      "@type": "FAQPage",
      "@id": `${url}#faq`,
      mainEntity: p.faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });
  // "<" escaped so text can never close the script tag.
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
}
