import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env";

function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function createRazorpayOrder(amount: number, receipt: string, notes: Record<string, string>) {
  const { keyId, keySecret } = env.razorpay();
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ amount, currency: "INR", receipt, notes }),
  });
  if (!res.ok) {
    console.error("Razorpay order failed", res.status, await res.text());
    throw new Error("Payment couldn't be started. Try again in a moment.");
  }
  return (await res.json()) as { id: string; amount: number; currency: string };
}

/**
 * What Razorpay knows about the payments for one of our Razorpay orders. Used before an unpaid order is expired, so
 * an order whose payment went through (but whose webhook/checkout callback never reached us) is never cancelled.
 *   paid      a captured payment for exactly `amount` (paise): safe to mark the order paid
 *   pending   a payment is authorized/created but not captured yet: leave the order alone for now
 *   none      no payment, or only failed ones: safe to cancel
 * Throws when Razorpay can't be asked (network, keys): callers must then leave the order alone.
 */
export async function razorpayOrderPayment(rzpOrderId: string, amount: number): Promise<{ state: "paid"; paymentId: string } | { state: "pending" | "none" }> {
  const { keyId, keySecret } = env.razorpay();
  const res = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(rzpOrderId)}/payments`, {
    headers: { Authorization: "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64") },
  });
  if (!res.ok) throw new Error(`Razorpay payments lookup ${res.status}`);
  const { items = [] } = (await res.json()) as { items?: { id: string; status: string; amount: number }[] };
  const captured = items.find((p) => p.status === "captured" && p.amount === amount);
  if (captured) return { state: "paid", paymentId: captured.id };
  // Captured with a different amount, authorized, or just created: a person should look, not a cron.
  if (items.some((p) => p.status === "captured" || p.status === "authorized" || p.status === "created")) return { state: "pending" };
  return { state: "none" };
}

/** Checkout handler signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret) */
export function verifyPaymentSignature(orderId: string, paymentId: string, signature: string) {
  const expected = createHmac("sha256", env.razorpay().keySecret).update(`${orderId}|${paymentId}`).digest("hex");
  return safeEqualHex(expected, signature);
}

/** Webhook signature: HMAC_SHA256(raw body, webhook secret) */
export function verifyWebhookSignature(rawBody: string, signature: string) {
  const secret = env.razorpay().webhookSecret;
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqualHex(expected, signature);
}
