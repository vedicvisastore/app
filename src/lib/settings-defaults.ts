import type { HeroSlideConfig } from "./hero-slides";
import type { MenuItemSetting } from "./nav-items";

/** One message in the scrolling ribbon above the header. href: optional link (a store path like /deals, or https://). */
export type RibbonItem = { text: string; href?: string };

export type StoreSettings = {
  /** paise */
  shippingFee: number;
  /** paise; order subtotal (after discounts) at or above this ships free. 0 = always free. */
  freeShippingThreshold: number;
  /** Old single-line ribbon text ("a · b"); kept for stores saved before `ribbon` existed. */
  announcement: string;
  /** Scrolling ribbon messages, in order. Empty list hides the ribbon. */
  ribbon: RibbonItem[];
  /** Ribbon speed: seconds for one full loop. */
  ribbonSeconds: number;
  /** Estimated India Post delivery window shown on product pages */
  deliveryDaysMin: number;
  deliveryDaysMax: number;
  supportEmail: string;
  supportPhone: string;
  /** The store's Instagram (handle or full profile URL) */
  instagram: string;
  /** The creator's personal Instagram, shown as "meet the creator". Empty hides it. */
  creatorInstagram: string;
  /** YouTube channel URL or @handle */
  youtube: string;
  /** Home banner slides set up in Admin → Home banner. Empty = automatic. */
  heroSlides: HeroSlideConfig[];
  /** Category slugs shown in the header's Shop menu, in order. Empty = every category with products. */
  menuCategories: string[];
  /** Name printed on invoices and as the sender on shipping labels. */
  businessName: string;
  /** Sender / return address (several lines) for invoices and shipping labels. */
  businessAddress: string;
  /** GST number; when set, invoices show it. Empty = not registered. */
  gstin: string;
  /** Sender phone on invoices and shipping labels (India Post wants the sender's mobile). Empty = support phone. */
  businessPhone: string;
  /** Inbox that gets an hourly copy of new support-ticket messages. Empty = no copies. */
  ticketCopyEmail: string;
  /** Inbox that gets an alert for every new event enquiry. Empty = the ticket-copy inbox, else the support email. */
  eventAlertEmail: string;
  /** Privacy and complaints contact (DPDP grievance contact), shown in privacy notices such as the event enquiry form. */
  privacyEmail: string;
  /** The store helper chat (gift finder + order help) in the bottom corner. Off = hidden everywhere. */
  assistant: boolean;
  /** Main menu order, hidden built-ins and extra links (Admin → Shop menu). Empty = the default menu. See nav-items.ts. */
  menuItems: MenuItemSetting[];
  /** New shopper reviews go live without approval. Off = they wait in Admin → Reviews. */
  reviewsAutoPublish: boolean;
  /** Offers and discounts shown to shoppers (sales, struck MRP, % off, coupons, cart offers, Deals, savings lines).
   * Off = plain prices only; the server ignores every sale, coupon and cart offer. Discounts stay saved. */
  promotions: boolean;
};

export const DEFAULT_SETTINGS: StoreSettings = {
  shippingFee: 7900,
  freeShippingThreshold: 99900,
  announcement: "Free shipping on orders above ₹999 · Shipped across India by India Post",
  ribbon: [{ text: "Free shipping on orders above ₹999" }, { text: "Shipped across India by India Post" }],
  ribbonSeconds: 40,
  deliveryDaysMin: 4,
  deliveryDaysMax: 8,
  supportEmail: "hello@vedicvisa.com",
  supportPhone: "",
  instagram: "https://www.instagram.com/vedicvisastore",
  creatorInstagram: "https://www.instagram.com/vedicvisa",
  youtube: "https://www.youtube.com/@vedicvisa",
  heroSlides: [],
  menuCategories: [],
  businessName: "Paawan Sharma (VedicVisa)",
  businessAddress: "E-127, Shastri Nagar\nAjmer, Rajasthan - 305001",
  gstin: "",
  businessPhone: "+91 00000 00000",
  ticketCopyEmail: "support@vedicvisa.com",
  eventAlertEmail: "",
  privacyEmail: "privacy@vedicvisa.com",
  assistant: true,
  menuItems: [],
  reviewsAutoPublish: false,
  promotions: true,
};

/**
 * The ONLY settings a public (shopper-facing) response may carry. Everything else stays server-side:
 * private inboxes (eventAlertEmail, ticketCopyEmail), invoice/label details (businessPhone, address, GSTIN),
 * moderation switches. Add a key here only if shoppers are meant to see it.
 */
export const PUBLIC_SETTING_KEYS = [
  "shippingFee",
  "freeShippingThreshold",
  "ribbon",
  "ribbonSeconds",
  "deliveryDaysMin",
  "deliveryDaysMax",
  "supportEmail",
  "supportPhone",
  "instagram",
  "creatorInstagram",
  "youtube",
  "heroSlides",
  "menuCategories",
  "menuItems",
  "privacyEmail",
  "assistant",
  "promotions",
] as const satisfies readonly (keyof StoreSettings)[];
export type PublicSettings = Pick<StoreSettings, (typeof PUBLIC_SETTING_KEYS)[number]>;

export function publicSettings(s: StoreSettings): PublicSettings {
  return Object.fromEntries(PUBLIC_SETTING_KEYS.map((k) => [k, s[k]])) as PublicSettings;
}

/** Accepts a handle (@vedicvisa) or a full URL and returns a safe https link, or null. */
export function socialUrl(kind: "instagram" | "youtube", value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  // Full links keep their path but lose share-tracking params (?si=, ?igsh=, ?psln=).
  if (/^https:\/\/(www\.)?(instagram\.com|youtube\.com|youtu\.be)\//i.test(v)) return v.split(/[?#]/)[0];
  const handle = v.replace(/^@/, "").replace(/[^\w.-]/g, "");
  if (!handle) return null;
  return kind === "instagram" ? `https://instagram.com/${handle}` : `https://www.youtube.com/@${handle}`;
}

/** Only store paths and https links are allowed in the ribbon. */
export function safeRibbonHref(href: string | undefined) {
  const h = href?.trim();
  if (!h) return undefined;
  if (/^\/(?!\/)/.test(h) || /^https:\/\//i.test(h)) return h;
  return undefined;
}

/** "@handle" for an Instagram or YouTube profile link, for display. */
export function socialHandle(url: string | null) {
  if (!url) return null;
  const seg = url.replace(/^https:\/\/[^/]+\//, "").split("/")[0].replace(/^@/, "");
  return seg ? `@${seg}` : null;
}
