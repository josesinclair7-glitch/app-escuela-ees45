import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import {
  ensureSevenMandatoryPeriods,
  ensureThreeMesaPeriods,
  getActiveSchoolYear,
  notifyTeachersPeriodOpened,
  notifyTeachersMesaPeriodOpened,
} from "@/lib/annual-grades";
import { eq } from "drizzle-orm";

export async function GET(req: Request) {
  try {
    await requireUser();
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const scope = searchParams.get("scope") ?? "cursada";
    const activeCycle = await getActiveSchoolYear();

    if (scope === "mesa") {
      const mesaPeriods = activeCycle ? await ensureThreeMesaPeriods(activeCycle.id) : [];
      return NextResponse.json({
        scope: "mesa",
        activeCycle,
        periods: mesaPeriods,
      });
    }

    const periods = activeCycle ? await ensureSevenMandatoryPeriods(activeCycle.id) : [];
    const exceptions = await db.select().from(schema.gradeExceptions);
    return NextResponse.json({
      scope: "cursada",
      activeCycle,
      periods: periods.filter((p) => p.ruleCode?.startsWith("cursada_")).slice(0, 7),
      exceptions,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const db = await getDb();

    let schoolYearId = body.schoolYearId;
    if (!schoolYearId) {
      const active = await getActiveSchoolYear();
      schoolYearId = active?.id;
    }

    const [created] = await db
      .insert(schema.evaluationPeriods)
      .values({
        schoolYearId,
        name: body.name,
        kind: body.kind ?? "cuatrimestre",
        gradeType: body.gradeType ?? "numerica",
        startDate: body.startDate,
        endDate: body.endDate,
        status: body.status ?? "programado",
        allSubjects: body.allSubjects !== false,
        sortOrder: Number(body.sortOrder ?? 10),
        ruleCode: body.ruleCode ?? null,
      })
      .returning();

    let notifiedCount = 0;
    if (created.status === "abierto") {
      notifiedCount = await notifyTeachersPeriodOpened([created.name]);
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "period.create",
      entity: "evaluation_periods",
      entityId: created.id,
      after: { ...created, notifiedCount },
    });

    return NextResponse.json({ period: created, notifiedCount }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const { id, status, startDate, endDate, name } = body;
    if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });

    const db = await getDb();
    const [before] = await db.select().from(schema.evaluationPeriods).where(eq(schema.evaluationPeriods.id, id)).limit(1);
    if (!before) return NextResponse.json({ error: "Período no encontrado" }, { status: 404 });

    const [after] = await db
      .update(schema.evaluationPeriods)
      .set({
        status: status ?? before.status,
        startDate: startDate ?? before.startDate,
        endDate: endDate ?? before.endDate,
        name: name ?? before.name,
      })
      .where(eq(schema.evaluationPeriods.id, id))
      .returning();

    // Notificar automáticamente a los docentes según el ámbito (cursada_* vs mesa_*) si se acaba de ABRIR el período
    let notifiedCount = 0;
    if (before.status !== "abierto" && after.status === "abierto") {
      if (after.ruleCode?.startsWith("mesa_")) {
        notifiedCount = await notifyTeachersMesaPeriodOpened([after.name]);
      } else {
        notifiedCount = await notifyTeachersPeriodOpened([after.name]);
      }
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "period.update",
      entity: "evaluation_periods",
      entityId: id,
      before,
      after: { ...after, notifiedCount },
    });

    return NextResponse.json({ period: after, notifiedCount });
  } catch (err) {
    return handleApiError(err);
  }
}

/** Autorización excepcional y auditada para modificar calificaciones en un período cerrado. */
export async function PUT(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const { periodId, courseSubjectId, targetUserId, reason, hoursValid } = body;
    if (!periodId || !courseSubjectId || !targetUserId || !reason) {
      return NextResponse.json({ error: "Todos los campos son requeridos" }, { status: 400 });
    }
    const db = await getDb();
    const validUntil = new Date(Date.now() + Number(hoursValid ?? 24) * 3600 * 1000);
    const [exc] = await db
      .insert(schema.gradeExceptions)
      .values({
        periodId,
        courseSubjectId,
        userId: targetUserId,
        reason,
        validUntil,
        authorizedBy: user.id,
      })
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "grade.exception_grant",
      entity: "grade_exceptions",
      entityId: exc.id,
      after: exc,
    });

    return NextResponse.json({ exception: exc }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
