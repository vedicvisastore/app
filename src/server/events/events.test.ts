/** Enquiry rules, lifecycle, distance and webhook-signature tests. Run: npm run test:events */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, test } from "node:test";
import { canMoveEnquiry, enquiryInput, enquiryNext } from "@/lib/events";
import { DEFAULT_ORIGIN, driveHours, haversineKm } from "./distance";
import { channelConfigured, verifyWhatsappSignature } from "./notify";

const future = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
const ok = {
  idempotencyKey: "abcdefghijklmnop1234",
  name: "Radha Sharma",
  phone: "+91 98765-43210",
  eventTypeIds: [1],
  dateMode: "fixed" as const,
  eventDate: future,
  startTime: "18:30",
  durationMinutes: 180,
  city: "Jaipur",
  state: "Rajasthan",
  consent: true as const,
  adult: true as const,
};

describe("enquiry form rules", () => {
  test("phone is normalised to 10 digits; same rules client and server", () => {
    const r = enquiryInput.parse(ok);
    assert.equal(r.phone, "9876543210");
    assert.equal(enquiryInput.parse({ ...ok, phone: "09876543210" }).phone, "9876543210");
    assert.equal(enquiryInput.safeParse({ ...ok, phone: "12345" }).success, false);
    assert.equal(enquiryInput.safeParse({ ...ok, phone: "5876543210" }).success, false);
  });
  test("whatsapp and email optional but checked when given", () => {
    assert.equal(enquiryInput.parse({ ...ok, whatsapp: "", email: "" }).whatsapp, undefined);
    assert.equal(enquiryInput.safeParse({ ...ok, whatsapp: "123" }).success, false);
    assert.equal(enquiryInput.safeParse({ ...ok, email: "not-an-email" }).success, false);
  });
  test("fixed date needs date, time and length; no past dates", () => {
    assert.equal(enquiryInput.safeParse({ ...ok, startTime: undefined }).success, false);
    assert.equal(enquiryInput.safeParse({ ...ok, eventDate: "2020-01-01" }).success, false);
  });
  test("range needs both ends in order; undecided needs neither", () => {
    assert.equal(enquiryInput.safeParse({ ...ok, dateMode: "range", dateFrom: future, dateTo: future }).success, true);
    assert.equal(enquiryInput.safeParse({ ...ok, dateMode: "range", dateFrom: future, dateTo: "2020-01-01" }).success, false);
    assert.equal(enquiryInput.safeParse({ ...ok, dateMode: "undecided", eventDate: undefined, startTime: undefined }).success, true);
  });
  test("consent and 18+ must be ticked; state must be from the list; pincode 6 digits", () => {
    assert.equal(enquiryInput.safeParse({ ...ok, consent: false }).success, false);
    assert.equal(enquiryInput.safeParse({ ...ok, adult: false }).success, false);
    assert.equal(enquiryInput.safeParse({ ...ok, state: "Narnia" }).success, false);
    assert.equal(enquiryInput.safeParse({ ...ok, pincode: "12345" }).success, false);
    assert.equal(enquiryInput.parse({ ...ok, pincode: "305001" }).pincode, "305001");
  });
  test("no budget field exists", () => {
    assert.equal("budget" in enquiryInput.parse({ ...ok, budget: 1 } as never), false);
  });
});

describe("enquiry lifecycle", () => {
  test("forward, one step back, out at any time; closed can reopen to contacted", () => {
    assert.ok(canMoveEnquiry("new", "contacted"));
    assert.ok(canMoveEnquiry("new", "confirmed"));
    assert.ok(canMoveEnquiry("contacted", "contact_pending"));
    assert.ok(!canMoveEnquiry("discussion", "new"));
    assert.ok(canMoveEnquiry("quote_shared", "not_proceeding"));
    assert.deepEqual(enquiryNext("cancelled"), ["contacted"]);
    assert.deepEqual(enquiryNext("completed"), []);
    assert.ok(!enquiryNext("new").includes("new"));
  });
});

describe("distance estimate", () => {
  test("haversine matches the worked examples", () => {
    assert.ok(Math.abs(haversineKm({ lat: 26.49022, lng: 74.55211 }, DEFAULT_ORIGIN) - 9.28) < 0.05);
    assert.ok(Math.abs(haversineKm({ lat: 26.49022, lng: 74.55211 }, { lat: 26.92047, lng: 75.78698 }) - 131.66) < 0.1);
  });
  test("drive time range at 40–60 km/h", () => {
    assert.deepEqual(driveHours(171), { min: 3, max: 4.5 });
  });
});

describe("notifications", () => {
  test("unconfigured channels are never used", () => {
    for (const k of ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "TELEGRAM_ADMIN_CHAT_ID", "WHATSAPP_TOKEN", "WHATSAPP_ACCESS_TOKEN"]) delete process.env[k];
    assert.equal(channelConfigured.telegram(), false);
    assert.equal(channelConfigured.whatsapp(), false);
  });
  test("WhatsApp webhook signature: valid passes, tampered or missing fails", () => {
    process.env.WHATSAPP_APP_SECRET = "test-secret";
    const body = JSON.stringify({ entry: [] });
    const sig = "sha256=" + createHmac("sha256", "test-secret").update(body).digest("hex");
    assert.equal(verifyWhatsappSignature(body, sig), true);
    assert.equal(verifyWhatsappSignature(body + " ", sig), false);
    assert.equal(verifyWhatsappSignature(body, null), false);
    assert.equal(verifyWhatsappSignature(body, "sha256=00"), false);
    delete process.env.WHATSAPP_APP_SECRET;
    assert.equal(verifyWhatsappSignature(body, sig), false, "no secret = always refused");
  });
});
