import "server-only";
import { getDb, schema } from "@/db";
import { eq } from "drizzle-orm";
import type { SessionUser } from "./auth";

export const EDTE_AUTH_SETTING_KEY = "edteAuthorizedStaffIds";

export async function getEdteAuthorizedStaffIds(): Promise<string[]> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, EDTE_AUTH_SETTING_KEY))
    .limit(1);
  if (!row || !Array.isArray(row.value)) return [];
  return (row.value as unknown[]).map(String).filter(Boolean);
}

/**
 * Punto 10: Acceso a definición EDTE habilitado para Conducción, Preceptores
 * y aquellos Docentes cuyo staffId fue autorizado por Conducción.
 */
export async function canUserManageEdte(user: SessionUser): Promise<boolean> {
  if (user.role === "conduccion" || user.role === "preceptor") return true;
  if (user.role === "docente" && user.staffId) {
    const allowed = await getEdteAuthorizedStaffIds();
    return allowed.includes(user.staffId);
  }
  return false;
}
