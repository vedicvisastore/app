/**
 * What a delivery address must have. Used by checkout and the address book in the browser (to say what's missing
 * before sending) and by the server's zod schema (same messages), so an order can't be placed without a full address.
 * Only the landmark is optional.
 */
import { INDIAN_STATES } from "./utils";

export type AddressFields = { name: string; phone: string; line1: string; line2?: string | null; landmark?: string | null; city: string; state: string; pincode: string };

export const ADDRESS_LABELS = {
  name: "Full name",
  phone: "Mobile number",
  line1: "House / flat no., building",
  line2: "Street, area, colony",
  landmark: "Landmark (optional)",
  pincode: "Pincode",
  city: "City / district",
  state: "State",
} as const;

export const ADDRESS_MESSAGES = {
  name: "Enter the full name of the person receiving the parcel",
  phone: "Enter a 10-digit Indian mobile number",
  line1: "Enter the house or flat number and building",
  line2: "Enter the street and area or colony",
  pincode: "Enter a valid 6-digit pincode",
  city: "Enter the city or district",
  state: "Choose the state",
} as const;

export const normalisePhone = (s: string) => s.trim().replace(/[\s-]/g, "").replace(/^(\+91|91|0)(?=\d{10}$)/, "");
const hasLetters = (s: string, n: number) => (s.match(/\p{L}/gu) ?? []).length >= n;
const STATES = new Set(INDIAN_STATES.map((s) => s.toLowerCase()));

export const addressRules = {
  name: (v: string) => hasLetters(v.trim(), 2) && v.trim().length <= 80,
  phone: (v: string) => /^[6-9]\d{9}$/.test(normalisePhone(v)),
  line1: (v: string) => /[\p{L}\p{N}]/u.test(v) && v.trim().length <= 160,
  line2: (v: string) => v.trim().length >= 3 && hasLetters(v, 3) && v.trim().length <= 160,
  pincode: (v: string) => /^[1-9]\d{5}$/.test(v.trim()),
  city: (v: string) => hasLetters(v.trim(), 2) && v.trim().length <= 60,
  state: (v: string) => STATES.has(v.trim().toLowerCase()),
};

/** The first thing missing or wrong, as [field, message], or null when the address is complete. */
export function addressProblem(a: AddressFields): [keyof typeof ADDRESS_MESSAGES, string] | null {
  for (const k of Object.keys(addressRules) as (keyof typeof addressRules)[]) {
    if (!addressRules[k](String(a[k] ?? ""))) return [k, ADDRESS_MESSAGES[k]];
  }
  return null;
}
