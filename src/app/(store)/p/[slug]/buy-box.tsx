"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ShoppingBag } from "lucide-react";
import { useBottomSpace, useRegisterBuyBar } from "@/components/site/bottom-bar";
import { inr } from "@/lib/utils";
import { useCart } from "@/components/cart/cart-context";
import { QtyStepper } from "@/components/cart/cart-drawer";
import { Button } from "@/components/ui";
import { useContent } from "@/components/site/content-context";
import { fmt } from "@/content/defaults";
import { NotifyMe } from "./notify-me";

export function BuyBox({ productId, available, name, upcoming, instagram, price, mrp }: { productId: number; available: number | null; name: string; upcoming?: string | null; instagram?: string | null; price?: number; mrp?: number | null }) {
  const c = useContent().product;
  const cart = useCart();
  const router = useRouter();
  const [qty, setQty] = useState(1);
  const soldOut = available === 0;
  const buyable = !upcoming && !soldOut;

  // Phones: when the buttons below scroll out of view, a buy bar takes the place of the bottom tab bar.
  const buttons = useRef<HTMLDivElement>(null);
  const [offscreen, setOffscreen] = useState(false);
  // The buy bar swaps in for the tab bar only while it is actually showing (no flash, no empty gap before that).
  const barUp = buyable && offscreen;
  useRegisterBuyBar(barUp);
  useBottomSpace(barUp);
  useEffect(() => {
    const el = buttons.current;
    if (!el || !buyable) return;
    // Only "scrolled past" counts (buttons gone up under the header); buttons still below the fold keep the tab bar.
    // A scroll listener, not an IntersectionObserver: a fast jump from below the fold to above it crosses no threshold.
    let raf = 0;
    const check = () => setOffscreen(el.getBoundingClientRect().bottom < (document.querySelector(".vv-header")?.getBoundingClientRect().height ?? 76));
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [buyable]);

  if (upcoming)
    return (
      <div className="mt-7 rounded-[var(--radius-card)] bg-gold-soft p-5">
        <p className="font-display text-2xl">{upcoming}</p>
        <p className="mt-1 text-ink-soft">{c.launchBody}</p>
        {instagram && (
          <a href={instagram} target="_blank" rel="noreferrer" className="mt-4 inline-flex h-12 items-center rounded-full bg-gold px-6 font-bold text-shyam">
            {c.launchCta}
          </a>
        )}
      </div>
    );

  if (soldOut) return <NotifyMe productId={productId} />;

  // One number, one source: once the product is in the cart, the stepper edits the cart itself (so it always matches
  // the drawer and the header count). Before that, it only picks how many "Add to cart" will add.
  const line = cart.lines.find((l) => l.productId === productId);
  const inCart = cart.ready ? (line?.qty ?? 0) : 0;
  const limit = Math.min(20, available ?? 20);

  return (
    <div className="mt-7">
      <div className="flex flex-wrap items-center gap-3">
        {inCart > 0 ? (
          <>
            <QtyStepper qty={inCart} max={available} onChange={(q) => cart.setQty(productId, Math.min(limit, q))} label={name} />
            <span className="text-sm font-bold text-mor" aria-live="polite">
              {fmt(c.inCart, { qty: inCart })}
            </span>
          </>
        ) : (
          <QtyStepper qty={qty} max={available} onChange={(q) => setQty(Math.min(limit, Math.max(1, q)))} label={name} />
        )}
        {available != null && available <= 5 && <span className="text-sm font-bold text-gold-ink">Only {available} left</span>}
      </div>
      <div ref={buttons} className="mt-4 grid gap-3 sm:grid-cols-2">
        {inCart > 0 ? (
          <Button size="lg" onClick={() => cart.setOpen(true)}>
            {c.viewCart}
          </Button>
        ) : (
          <Button
            size="lg"
            onClick={() => {
              cart.add(productId, qty);
              setQty(1);
            }}
          >
            {c.addToCart}
          </Button>
        )}
        <Button
          size="lg"
          variant="outline"
          onClick={() => {
            // Already in the cart: go as is (adding again doubled the quantity).
            if (inCart === 0) cart.add(productId, qty);
            cart.setOpen(false);
            router.push("/checkout");
          }}
        >
          {c.buyNow}
        </Button>
      </div>

      <div
        className="vv-buybar fixed inset-x-0 bottom-0 z-[340] border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_20px_-12px_rgb(0_0_0/0.25)] backdrop-blur-md lg:hidden"
        data-shown={barUp}
        aria-hidden={!barUp}
        inert={!barUp}
      >
        <div className="wrap flex h-16 items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] text-ink-soft">{name}</p>
            {price != null && (
              <p className="flex items-baseline gap-1.5 leading-tight">
                <span className="text-lg font-bold tabular-nums">{inr(price)}</span>
                {mrp != null && mrp > price && <span className="text-[13px] text-ink-mute tabular-nums line-through">{inr(mrp)}</span>}
              </p>
            )}
          </div>
          {inCart > 0 ? (
            <Button className="h-12 shrink-0 px-5" onClick={() => cart.setOpen(true)}>
              <ShoppingBag className="size-4" aria-hidden /> {c.viewCart} ({inCart})
            </Button>
          ) : (
            <Button
              className="h-12 shrink-0 px-5"
              onClick={() => {
                cart.add(productId, qty);
                setQty(1);
              }}
            >
              {c.addToCart}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
