import "server-only";
/**
 * Rough distance from the team's base to an event venue, for the admin only (project-docs/LOCATION_AND_TRAVEL.md).
 * Coordinates come from our own pincode_geo table (India Post directory): the venue pincode, else the average of the
 * city's pincodes in that state, else the average of pincodes sharing its first 3 digits. Road distance = straight
 * line × a configurable factor (default 1.3, an assumption to calibrate). Always shown as an estimate.
 */
import { and, eq, isNotNull, like, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { pincodeGeo, type EnquiryDistance } from "@/db/schema";

export type TravelOrigin = { label: string; lat: number; lng: number };
/** Ajmer Jn (GeoNames, CC BY 4.0). Changeable in Admin → Events → Pricing Rules. */
export const DEFAULT_ORIGIN: TravelOrigin = { label: "Ajmer", lat: 26.45661, lng: 74.63746 };
export const DEFAULT_ROAD_FACTOR = 1.3;

const R = 6371.0088;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in km. */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const dφ = rad(b.lat - a.lat);
  const dλ = rad(b.lng - a.lng);
  const h = Math.sin(dφ / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dλ / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

async function locate(db: DB, place: { pincode?: string | null; city: string; state: string }) {
  if (place.pincode) {
    const [p] = await db.select({ lat: pincodeGeo.lat, lng: pincodeGeo.lng }).from(pincodeGeo).where(eq(pincodeGeo.pincode, place.pincode)).limit(1);
    if (p?.lat != null && p.lng != null) return { lat: p.lat, lng: p.lng, source: "pincode" as const };
  }
  const avg = { lat: sql<number | null>`avg(${pincodeGeo.lat})`.mapWith(Number), lng: sql<number | null>`avg(${pincodeGeo.lng})`.mapWith(Number), n: sql<number>`count(*)`.mapWith(Number) };
  const [c] = await db
    .select(avg)
    .from(pincodeGeo)
    .where(and(isNotNull(pincodeGeo.lat), sql`lower(${pincodeGeo.district}) = lower(${place.city.trim()})`, sql`lower(${pincodeGeo.state}) = lower(${place.state})`));
  if (c?.n) return { lat: c.lat!, lng: c.lng!, source: "city" as const };
  if (place.pincode) {
    const [z] = await db.select(avg).from(pincodeGeo).where(and(isNotNull(pincodeGeo.lat), like(pincodeGeo.pincode, `${place.pincode.slice(0, 3)}%`)));
    if (z?.n) return { lat: z.lat!, lng: z.lng!, source: "pincode" as const };
  }
  return null;
}

export async function estimateDistance(db: DB, place: { pincode?: string | null; city: string; state: string }, origin = DEFAULT_ORIGIN, factor = DEFAULT_ROAD_FACTOR): Promise<EnquiryDistance | null> {
  const at = await locate(db, place).catch(() => null);
  if (!at) return null;
  const straight = haversineKm(origin, at);
  return {
    straightKm: Math.round(straight * 10) / 10,
    roadKm: Math.round(straight * factor),
    factor,
    from: origin.label,
    source: at.source,
    lat: Math.round(at.lat * 1e4) / 1e4,
    lng: Math.round(at.lng * 1e4) / 1e4,
    at: new Date().toISOString(),
  };
}

/** "About 3 to 4.5 hours" style range at 40–60 km/h. */
export function driveHours(roadKm: number) {
  const r = (h: number) => Math.round(h * 2) / 2;
  return { min: r(roadKm / 60), max: r(roadKm / 40) };
}
