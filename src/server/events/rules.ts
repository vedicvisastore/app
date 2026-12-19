import "server-only";
/**
 * Pricing rules storage. Each change is a NEW row (key, value, effective_from) plus an audit row with the old and new
 * value, who and why; nothing is overwritten, so the history stays complete. The value in force for a key is the
 * latest row with effective_from ≤ now.
 */
import { and, desc, eq, lte, sql } from "drizzle-orm";
import type { DB } from "@/db/connect";
import { eventPricingAudit, eventPricingRules, users } from "@/db/schema";
import { DEFAULT_ORIGIN, DEFAULT_ROAD_FACTOR, type TravelOrigin } from "./distance";
import { rulesFrom, RULE_KEYS, type PricingRules } from "./pricing";

/** Travel-estimate settings kept in the same table (not prices). */
export const TRAVEL_KEYS = ["travelOrigin", "roadFactor"] as const;
export const ALL_RULE_KEYS = [...RULE_KEYS, ...TRAVEL_KEYS] as const;
export type AnyRuleKey = (typeof ALL_RULE_KEYS)[number];

/** Raw stored values in force at `at` (default now). */
export async function ruleValues(db: DB, at = new Date()): Promise<Partial<Record<AnyRuleKey, unknown>>> {
  const rows = await db
    .selectDistinctOn([eventPricingRules.key], { key: eventPricingRules.key, value: eventPricingRules.value, effectiveFrom: eventPricingRules.effectiveFrom })
    .from(eventPricingRules)
    .where(lte(eventPricingRules.effectiveFrom, sql`${at.toISOString()}::timestamptz`))
    .orderBy(eventPricingRules.key, desc(eventPricingRules.effectiveFrom), desc(eventPricingRules.id));
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function currentRules(db: DB): Promise<{ rules: PricingRules; origin: TravelOrigin; roadFactor: number; values: Partial<Record<AnyRuleKey, unknown>> }> {
  const values = await ruleValues(db);
  const o = values.travelOrigin as Partial<TravelOrigin> | undefined;
  const origin = o && typeof o.lat === "number" && typeof o.lng === "number" && typeof o.label === "string" ? { label: o.label, lat: o.lat, lng: o.lng } : DEFAULT_ORIGIN;
  const f = values.roadFactor;
  const roadFactor = typeof f === "number" && f >= 1 && f <= 3 ? f : DEFAULT_ROAD_FACTOR;
  return { rules: rulesFrom(values), origin, roadFactor, values };
}

/** Saves the changed keys (each its own row + audit row) in one transaction. Unchanged keys are skipped. */
export async function saveRules(db: DB, changes: Partial<Record<AnyRuleKey, unknown>>, reason: string, byUserId: number, effectiveFrom?: Date) {
  const before = await ruleValues(db);
  const when = effectiveFrom ?? new Date();
  const changed = (Object.keys(changes) as AnyRuleKey[]).filter((k) => JSON.stringify(changes[k] ?? null) !== JSON.stringify(before[k] ?? null));
  if (!changed.length) return { changed: [] as string[] };
  await db.transaction(async (tx) => {
    for (const key of changed) {
      await tx.insert(eventPricingRules).values({ key, value: changes[key] ?? null, effectiveFrom: when, updatedBy: byUserId });
      await tx.insert(eventPricingAudit).values({ key, oldValue: before[key] ?? null, newValue: changes[key] ?? null, reason, byUserId });
    }
  });
  return { changed };
}

export async function ruleAudit(db: DB, limit = 100) {
  return db
    .select({ id: eventPricingAudit.id, key: eventPricingAudit.key, oldValue: eventPricingAudit.oldValue, newValue: eventPricingAudit.newValue, reason: eventPricingAudit.reason, at: eventPricingAudit.createdAt, by: users.name, byEmail: users.email })
    .from(eventPricingAudit)
    .leftJoin(users, eq(users.id, eventPricingAudit.byUserId))
    .orderBy(desc(eventPricingAudit.createdAt), desc(eventPricingAudit.id))
    .limit(limit);
}

/** Scheduled changes not yet in force (effective_from in the future). */
export async function upcomingRules(db: DB) {
  return db
    .select({ key: eventPricingRules.key, value: eventPricingRules.value, effectiveFrom: eventPricingRules.effectiveFrom })
    .from(eventPricingRules)
    .where(and(sql`${eventPricingRules.effectiveFrom} > now()`))
    .orderBy(eventPricingRules.effectiveFrom);
}
