/**
 * Event enquiries (Vedic Sankirtan): rules shared by the store form (to say what's wrong before sending) and the
 * server's zod schema (same rules), plus the admin's status lifecycle. No prices here: pricing lives only in the
 * database and in src/server/events/pricing.ts.
 */
import { z } from "zod";
import type { EnquiryStatus } from "@/db/schema";
import { normalisePhone } from "./address-rules";
import { INDIAN_STATES } from "./utils";

export const ENQUIRY_REF = /^VE-[2-9A-HJKMNP-Z]{6}$/;

/* ───────────── Form options (values are stored; shopper-facing labels come from content group "events") ───────────── */

export const AUDIENCE = ["under50", "to200", "to500", "to2000", "over2000", "unsure"] as const;
export const VENUE_TYPES = ["home", "temple", "hall", "hotel", "ground", "college", "office", "other"] as const;
export const SETTINGS = ["indoor", "outdoor", "both", "unsure"] as const;
export const YES_NO = ["yes", "no", "unsure"] as const;
export const DATE_MODES = ["fixed", "range", "undecided"] as const;

/** Admin-side labels (admin has no Store text). */
export const AUDIENCE_ADMIN: Record<(typeof AUDIENCE)[number], string> = { under50: "Under 50", to200: "50 to 200", to500: "200 to 500", to2000: "500 to 2,000", over2000: "Over 2,000", unsure: "Not sure" };
export const VENUE_ADMIN: Record<(typeof VENUE_TYPES)[number], string> = { home: "Home", temple: "Temple", hall: "Hall / banquet", hotel: "Hotel / resort", ground: "Open ground", college: "College / school", office: "Office", other: "Other" };
export const SETTING_ADMIN: Record<(typeof SETTINGS)[number], string> = { indoor: "Indoor", outdoor: "Outdoor", both: "Both", unsure: "Not sure" };
export const YES_NO_ADMIN: Record<(typeof YES_NO)[number], string> = { yes: "Yes", no: "No", unsure: "Not sure" };

export const ENQUIRY_LIMITS = { name: 80, email: 160, venueName: 120, address: 300, city: 60, message: 2000, maxDays: 30, maxTypes: 6 } as const;

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const STATE_SET = new Set(INDIAN_STATES);

export const ENQUIRY_MESSAGES = {
  name: "Enter your name",
  phone: "Enter a 10-digit Indian mobile number",
  whatsapp: "Enter a 10-digit WhatsApp number, or leave it empty",
  email: "Enter a valid email, or leave it empty",
  types: "Choose at least one kind of event",
  date: "Choose the event date",
  datePast: "The date can’t be in the past",
  time: "Choose a start time",
  duration: "Choose how long the programme is",
  range: "Choose the first and last possible dates",
  rangeOrder: "The last date must be on or after the first",
  city: "Enter the city or town",
  state: "Choose the state",
  pincode: "Enter a 6-digit pincode, or leave it empty",
  days: "Enter the number of days (1 to 30)",
  consent: "Please tick the box so we can contact you about this enquiry",
  adult: "Please confirm you are 15 or older",
} as const;

const trimmed = (max: number) => z.string().trim().max(max);
const optional = (max: number) => trimmed(max).optional().transform((v) => (v ? v : undefined));

/** The enquiry as the form sends it. Phone numbers come in any common form and are stored as 10 digits. */
export const enquiryInput = z
  .object({
    idempotencyKey: z.string().regex(/^[a-zA-Z0-9-]{16,64}$/),
    /** Honeypot: hidden from people, bots fill it in. */
    website: z.string().max(200).optional(),
    name: trimmed(ENQUIRY_LIMITS.name).refine((v) => (v.match(/\p{L}/gu) ?? []).length >= 2, ENQUIRY_MESSAGES.name),
    phone: z.string().max(20).transform(normalisePhone).refine((v) => /^[6-9]\d{9}$/.test(v), ENQUIRY_MESSAGES.phone),
    whatsapp: z
      .string()
      .max(20)
      .optional()
      .transform((v) => (v?.trim() ? normalisePhone(v) : undefined))
      .refine((v) => v === undefined || /^[6-9]\d{9}$/.test(v), ENQUIRY_MESSAGES.whatsapp),
    email: optional(ENQUIRY_LIMITS.email).refine((v) => v === undefined || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), ENQUIRY_MESSAGES.email),
    eventTypeIds: z.array(z.number().int().positive()).min(1, ENQUIRY_MESSAGES.types).max(ENQUIRY_LIMITS.maxTypes),
    dateMode: z.enum(DATE_MODES),
    eventDate: optional(10),
    startTime: optional(5).refine((v) => v === undefined || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), ENQUIRY_MESSAGES.time),
    durationMinutes: z.number().int().min(30).max(24 * 60).optional(),
    dateFrom: optional(10),
    dateTo: optional(10),
    venueName: optional(ENQUIRY_LIMITS.venueName),
    address: optional(ENQUIRY_LIMITS.address),
    city: trimmed(ENQUIRY_LIMITS.city).refine((v) => (v.match(/\p{L}/gu) ?? []).length >= 2, ENQUIRY_MESSAGES.city),
    state: z.string().refine((v) => STATE_SET.has(v), ENQUIRY_MESSAGES.state),
    pincode: optional(6).refine((v) => v === undefined || /^[1-9]\d{5}$/.test(v), ENQUIRY_MESSAGES.pincode),
    audience: z.enum(AUDIENCE).optional(),
    venueType: z.enum(VENUE_TYPES).optional(),
    setting: z.enum(SETTINGS).optional(),
    days: z.number().int().min(1, ENQUIRY_MESSAGES.days).max(ENQUIRY_LIMITS.maxDays, ENQUIRY_MESSAGES.days).optional(),
    soundAvailable: z.enum(YES_NO).optional(),
    accommodationByClient: z.enum(YES_NO).optional(),
    message: optional(ENQUIRY_LIMITS.message),
    consent: z.literal(true, { error: ENQUIRY_MESSAGES.consent }),
    adult: z.literal(true, { error: ENQUIRY_MESSAGES.adult }),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.dateMode === "fixed") {
      if (!v.eventDate || !isDate(v.eventDate)) issue("eventDate", ENQUIRY_MESSAGES.date);
      else if (v.eventDate < today()) issue("eventDate", ENQUIRY_MESSAGES.datePast);
      if (!v.startTime) issue("startTime", ENQUIRY_MESSAGES.time);
      if (!v.durationMinutes) issue("durationMinutes", ENQUIRY_MESSAGES.duration);
    }
    if (v.dateMode === "range") {
      if (!v.dateFrom || !isDate(v.dateFrom) || !v.dateTo || !isDate(v.dateTo)) issue("dateFrom", ENQUIRY_MESSAGES.range);
      else if (v.dateFrom < today()) issue("dateFrom", ENQUIRY_MESSAGES.datePast);
      else if (v.dateTo < v.dateFrom) issue("dateTo", ENQUIRY_MESSAGES.rangeOrder);
    }
  });
export type EnquiryInput = z.input<typeof enquiryInput>;
export type EnquiryData = z.output<typeof enquiryInput>;

/** Which form step a field is on (1-based), so the form can jump back to the first problem. */
export const FIELD_STEP: Record<string, number> = {
  name: 1, phone: 1, whatsapp: 1, email: 1,
  eventTypeIds: 2,
  dateMode: 3, eventDate: 3, startTime: 3, durationMinutes: 3, dateFrom: 3, dateTo: 3,
  venueName: 4, address: 4, city: 4, state: 4, pincode: 4,
  audience: 5, venueType: 5, setting: 5, days: 5, soundAvailable: 5, accommodationByClient: 5,
  message: 6,
  consent: 7, adult: 7,
};

/* ───────────────────────────── Admin lifecycle ───────────────────────────── */

export const ENQUIRY_STATUSES: EnquiryStatus[] = [
  "new",
  "contact_pending",
  "contacted",
  "discussion",
  "requirements_received",
  "quote_prepared",
  "quote_approved",
  "quote_shared",
  "confirmed",
  "completed",
  "cancelled",
  "not_proceeding",
];

export const ENQUIRY_STATUS_LABEL: Record<EnquiryStatus, string> = {
  new: "New",
  contact_pending: "To Contact",
  contacted: "Contacted",
  discussion: "In Discussion",
  requirements_received: "Requirements Received",
  quote_prepared: "Quote Prepared",
  quote_approved: "Quote Approved",
  quote_shared: "Quote Shared",
  confirmed: "Confirmed",
  completed: "Completed",
  cancelled: "Cancelled",
  not_proceeding: "Not Proceeding",
};

export const ENQUIRY_TONE: Record<EnquiryStatus, string> = {
  new: "bg-gulal-soft text-gulal",
  contact_pending: "bg-gulal-soft text-gulal",
  contacted: "bg-sky text-royal",
  discussion: "bg-sky text-royal",
  requirements_received: "bg-sky text-royal",
  quote_prepared: "bg-gold-soft text-gold-ink",
  quote_approved: "bg-gold-soft text-gold-ink",
  quote_shared: "bg-gold-soft text-gold-ink",
  confirmed: "bg-mor-soft text-mor",
  completed: "bg-mor-soft text-mor",
  cancelled: "bg-paper-2 text-ink-soft",
  not_proceeding: "bg-paper-2 text-ink-soft",
};

/** Closed statuses (out of the "open" queue). */
export const ENQUIRY_CLOSED: EnquiryStatus[] = ["completed", "cancelled", "not_proceeding"];
/** Waiting for the owner to make first contact (the dashboard "Needs You Now" row). */
export const ENQUIRY_WAITING: EnquiryStatus[] = ["new", "contact_pending"];

/**
 * Allowed moves. Forward along the pipeline (steps may be skipped, real conversations do), one step back to fix a
 * mistake, and out to cancelled / not proceeding at any time before completion. Closed enquiries can be reopened
 * to "contacted". quote_approved / quote_shared are set by the quote flow, which checks a quote exists.
 */
export function enquiryNext(from: EnquiryStatus): EnquiryStatus[] {
  if (ENQUIRY_CLOSED.includes(from)) return from === "completed" ? [] : ["contacted"];
  const pipeline = ENQUIRY_STATUSES.slice(0, ENQUIRY_STATUSES.indexOf("completed") + 1);
  const i = pipeline.indexOf(from);
  const forward = pipeline.slice(i + 1);
  const back = i > 0 ? [pipeline[i - 1]] : [];
  return ([...back, ...forward, "cancelled", "not_proceeding"] as EnquiryStatus[]).filter((s) => s !== from);
}
export const canMoveEnquiry = (from: EnquiryStatus, to: EnquiryStatus) => enquiryNext(from).includes(to);

/** wa.me link for the admin (opens a chat; nothing is sent automatically). */
export const waLink = (digits10: string) => `https://wa.me/91${digits10}`;
