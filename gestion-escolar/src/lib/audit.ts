import "server-only";
import { getDb, schema } from "@/db";

export interface AuditEntry {
  userId?: string | null;
  userEmail?: string | null;
  role?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  sensitive?: boolean;
  ip?: string | null;
}

export async function recordAudit(entry: AuditEntry): Promise<void> {
  try {
    const db = await getDb();
    await db.insert(schema.auditLog).values({
      userId: entry.userId ?? null,
      userEmail: entry.userEmail ?? null,
      role: entry.role ?? null,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      before: entry.before ?? null,
      after: entry.after ?? null,
      sensitive: entry.sensitive ?? false,
      ip: entry.ip ?? null,
    });
  } catch (err) {
    console.error("[audit] error registrando evento:", err);
  }
}
