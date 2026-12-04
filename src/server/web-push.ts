/**
 * Web Push without a payload: we only "ring the bell" (a signed VAPID request to the browser's push service) and the
 * service worker (public/sw.js) then fetches what to show from alerts.latest. No payload means no message
 * encryption, so this runs on Workers with plain WebCrypto and no library.
 *
 * Keys: VAPID_PUBLIC_KEY = uncompressed P-256 point (65 bytes, base64url), VAPID_PRIVATE_KEY = the private scalar d
 * (32 bytes, base64url). Make a pair with `node scripts/vapid-keys.mjs`.
 */

const b64u = {
  enc: (buf: ArrayBuffer | Uint8Array) => {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  dec: (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)),
};

export const vapidPublicKey = () => process.env.VAPID_PUBLIC_KEY ?? "";
export const pushConfigured = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

let keyPromise: Promise<CryptoKey> | null = null;
function signingKey() {
  if (!keyPromise) {
    const pub = b64u.dec(vapidPublicKey());
    keyPromise = crypto.subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", x: b64u.enc(pub.slice(1, 33)), y: b64u.enc(pub.slice(33, 65)), d: process.env.VAPID_PRIVATE_KEY!, ext: true },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
  }
  return keyPromise;
}

async function vapidJwt(audience: string) {
  const enc = (o: object) => b64u.enc(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "mailto:hello@vedicvisa.com" })}`;
  // WebCrypto ECDSA signatures are already r||s (64 bytes), which is what JWT ES256 wants.
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await signingKey(), new TextEncoder().encode(unsigned));
  return `${unsigned}.${b64u.enc(sig)}`;
}

/** Only real browser push services (so a saved "subscription" can't make us call any other address). */
export function isPushEndpoint(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
}

/** "sent", "gone" (subscription expired: delete it) or "failed". */
export async function ringPush(endpoint: string): Promise<"sent" | "gone" | "failed"> {
  if (!pushConfigured()) return "failed";
  try {
    const url = new URL(endpoint);
    if (!isPushEndpoint(endpoint)) return "gone";
    const jwt = await vapidJwt(url.origin);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { TTL: String(3 * 86400), Urgency: "normal", Authorization: `vapid t=${jwt}, k=${vapidPublicKey()}`, "Content-Length": "0" },
    });
    if (res.status === 404 || res.status === 410) return "gone";
    if (!res.ok) console.warn(`push refused (${res.status}) by ${url.host}`);
    return res.ok ? "sent" : "failed";
  } catch (e) {
    console.warn("push error", e);
    return "failed";
  }
}
