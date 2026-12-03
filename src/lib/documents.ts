/**
 * Data for printable order documents (invoice, shipping label). Built on the server, turned into a PDF in the browser
 * (`pdf-invoice.ts`, `pdf-labels.ts`). Money in paise.
 */
import type { AddressSnapshot, DiscountLine } from "@/db/schema";

export type Business = {
  /** Store brand, shown big on labels and in the invoice thank-you line. */
  brand: string;
  /** Seller as on the invoice and the label's return address, e.g. "Paawan Sharma (VedicVisa)". */
  name: string;
  /** Several lines. */
  address: string;
  email: string;
  phone: string;
  gstin: string;
};

export type InvoiceData = {
  business: Business;
  number: string;
  status: string;
  placedAt: string;
  paidAt: string | null;
  paymentId: string | null;
  email: string;
  address: AddressSnapshot;
  items: { name: string; qty: number; unitPrice: number; lineTotal: number }[];
  subtotal: number;
  discounts: DiscountLine[];
  discountTotal: number;
  shippingFee: number;
  total: number;
};

export type LabelData = {
  number: string;
  address: AddressSnapshot;
  carrier: string;
  trackingNumber: string | null;
  /** Units in the parcel, and a short list of what's inside. */
  units: number;
  contents: string;
  placedAt: string;
};

/** Address as printed lines (no name/phone). */
export function addressLines(a: AddressSnapshot): string[] {
  const landmark = a.landmark?.trim() ? (/^(near|opp|opposite|behind|beside|next to|in front of|above|below|facing)\b/i.test(a.landmark.trim()) ? a.landmark.trim() : `Near ${a.landmark.trim()}`) : null;
  return [a.line1, a.line2, landmark, `${a.city}, ${a.state}`].filter((l): l is string => !!l && !!l.trim());
}
