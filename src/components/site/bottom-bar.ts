"use client";
/**
 * Phones get one fixed bar at the bottom: the tab bar (Home, Shop, Search, Cart, Account), or on a product page
 * the buy bar instead while it is showing (after the in-page buttons scroll away). This tiny store says whether a buy bar is up, and `useBottomSpace` reserves room
 * under the page (CSS var --vv-bottom-bar, read by body padding and the helper chat launcher).
 */
import { useEffect, useSyncExternalStore } from "react";

let buyBars = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));

export function useBuyBarOnPage() {
  return useSyncExternalStore(subscribe, () => buyBars > 0, () => false);
}

export function useRegisterBuyBar(active: boolean) {
  useEffect(() => {
    if (!active) return;
    buyBars++;
    emit();
    return () => {
      buyBars--;
      emit();
    };
  }, [active]);
}

const SPACE = "calc(64px + env(safe-area-inset-bottom, 0px))";
let holders = 0;
/** While mounted (and `on`), phones keep room at the bottom of the page for a fixed bar. */
// phone.css already reserves the room before JS runs (no late layout shift); with no bar on the page we set 0.
export function useBottomSpace(on: boolean) {
  useEffect(() => {
    const root = document.documentElement;
    if (!on) {
      if (!holders) root.style.setProperty("--vv-bottom-bar", "0px");
      return;
    }
    holders++;
    root.style.setProperty("--vv-bottom-bar", SPACE);
    return () => {
      holders--;
      if (!holders) root.style.setProperty("--vv-bottom-bar", "0px");
    };
  }, [on]);
}
