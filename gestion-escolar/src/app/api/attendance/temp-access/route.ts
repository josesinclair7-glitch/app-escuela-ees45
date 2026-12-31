import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { and, asc, eq, gt } from "drizzle-orm";

/**
 * GET /api/attendance/temp-access
 * Devuelve los accesos temporales activos hoy para el preceptor actual + todas las secciones del ciclo activo.
 */
export async function GET() {
  try {
    const user = await requireUser(["preceptor", "conduccion"]);
    const db = await getDb();
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date();

    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);

    const allSections = activeCycle
      ? await db
          .select()
          .from(schema.sections)
          .where(eq(schema.sections.schoolYearId, activeCycle.id))
          .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber))
      : [];

    const activeTemp = await db
      .select()
      .from(schema.preceptorTempAccess)
      .where(
        and(
          eq(schema.preceptorTempAccess.userId, user.id),
          eq(schema.preceptorTempAccess.active, true),
          eq(schema.preceptorTempAccess.validDate, today),
          gt(schema.preceptorTempAccess.expiresAt, now),
        ),
      );

    return NextResponse.json({
      activeTemp,
      allSections,
      today,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * POST /api/attendance/temp-access
 * Habilita acceso temporal / invitado para tomar lista hoy en cursos no asignados que correspondan a otro preceptor.
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser(["preceptor", "conduccion"]);
    const body = await req.json().catch(() => ({}));
    const db = await getDb();

    const today = new Date().toISOString().slice(0, 10);
    const expiresAt = new Date();
    expiresAt.setHours(23, 59, 59, 999);

    const sectionId: string | null = body.sectionId || null;
    const reason = String(body.reason ?? "").trim() || "Cobertura temporal / invitado para toma de asistencia";

    const [created] = await db
      .insert(schema.preceptorTempAccess)
      .values({
        userId: user.id,
        sectionId,
        validDate: today,
        expiresAt,
        active: true,
        reason,
      })
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "attendance.temp_access.grant",
      entity: "preceptor_temp_access",
      entityId: created.id,
      after: { sectionId: sectionId ?? "TODOS_LOS_CURSOS", validDate: today, reason },
    });

    return NextResponse.json({ ok: true, tempAccess: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * DELETE /api/attendance/temp-access
 * Finaliza la cobertura temporal / acceso invitado activo del preceptor.
 */
export async function DELETE(req: Request) {
  try {
    const user = await requireUser(["preceptor", "conduccion"]);
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const db = await getDb();

    if (id) {
      await db
        .update(schema.preceptorTempAccess)
        .set({ active: false })
        .where(
          and(
            eq(schema.preceptorTempAccess.id, id),
            eq(schema.preceptorTempAccess.userId, user.id),
          ),
        );
    } else {
      await db
        .update(schema.preceptorTempAccess)
        .set({ active: false })
        .where(
          and(
            eq(schema.preceptorTempAccess.userId, user.id),
            eq(schema.preceptorTempAccess.active, true),
          ),
        );
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "attendance.temp_access.revoke",
      entity: "preceptor_temp_access",
      entityId: id ?? user.id,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
