import "server-only";
import type { DB } from "@/db/connect";
import { auditLogs } from "@/db/schema";

/**
 * Generic log of sensitive admin actions (who looked at an enquiry, who changed a pricing rule, approved a quote…).
 * Never put a phone number, email or secret into `detail`: ids and short words only. A failed write never blocks
 * the action itself.
 */
export async function logAudit(db: DB, actorId: number | null, action: string, entity: string, entityId: string | number | null, detail?: Record<string, unknown>) {
  try {
    await db.insert(auditLogs).values({ actorId, action, entity, entityId: entityId === null ? null : String(entityId), detail: detail ?? null });
  } catch (e) {
    console.warn("audit log", action, entity, e instanceof Error ? e.message : e);
  }
}
