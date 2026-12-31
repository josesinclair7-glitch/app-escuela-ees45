import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { SCHOOL_DAY_EVENT_TYPES } from "@/lib/attendance-closure";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";

const VALID_TYPES = new Set<string>(SCHOOL_DAY_EVENT_TYPES.map((t) => t.key));
const LABEL_BY_TYPE = new Map<string, string>(SCHOOL_DAY_EVENT_TYPES.map((t) => [t.key, t.label]));

/**
 * GET /api/attendance/day-events?date=YYYY-MM-DD
 * Lista los eventos de suspensión / días no laborables registrados (institucionales o por curso).
 */
export async function GET(req: Request) {
  try {
    await requireUser(["conduccion", "preceptor", "eoe", "docente"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const date = searchParams.get("date");

    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);
    if (!activeCycle) return NextResponse.json({ events: [], eventTypes: SCHOOL_DAY_EVENT_TYPES });

    const conds = [eq(schema.schoolDayEvents.schoolYearId, activeCycle.id)];
    if (date) conds.push(eq(schema.schoolDayEvents.date, date));

    const events = await db
      .select({
        id: schema.schoolDayEvents.id,
        date: schema.schoolDayEvents.date,
        shift: schema.schoolDayEvents.shift,
        sectionId: schema.schoolDayEvents.sectionId,
        sectionYear: schema.sections.yearLevel,
        sectionDiv: schema.sections.divisionLetter,
        eventType: schema.schoolDayEvents.eventType,
        reason: schema.schoolDayEvents.reason,
        createdAt: schema.schoolDayEvents.createdAt,
        recordedByName: schema.users.name,
      })
      .from(schema.schoolDayEvents)
      .leftJoin(schema.users, eq(schema.users.id, schema.schoolDayEvents.recordedBy))
      .leftJoin(schema.sections, eq(schema.sections.id, schema.schoolDayEvents.sectionId))
      .where(and(...conds))
      .orderBy(desc(schema.schoolDayEvents.date));

    return NextResponse.json({
      events: events.map((e) => ({
        ...e,
        scopeLabel: e.sectionId
          ? `Curso ${e.sectionYear ?? ""}° ${e.sectionDiv ?? ""}`.trim()
          : e.shift === "TODOS"
            ? "Toda la institución"
            : `Turno ${e.shift}`,
      })),
      eventTypes: SCHOOL_DAY_EVENT_TYPES,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * POST /api/attendance/day-events
 * Permite a Preceptores y Conducción marcar un día como Suspensión / Feriado / Asueto / Lluvia / Edilicio / Ausencia docente
 * para TODA LA INSTITUCIÓN o discriminado por CURSO/SECCIÓN específico.
 * Autocompleta automáticamente el registro diario de los cursos alcanzados con código interno `SUSP`
 * (visible como "JUST - Suspensión" / "S/C", no computable en el cierre mensual).
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor"]);
    const body = await req.json();
    const date = String(body.date ?? "").trim();
    const eventType = String(body.eventType ?? "").trim();
    const scope = body.scope === "curso" ? "curso" : "institucion";
    const sectionId = scope === "curso" && body.sectionId ? String(body.sectionId) : null;
    const shift = ["MAÑANA", "TARDE", "TODOS"].includes(String(body.shift ?? ""))
      ? String(body.shift)
      : "TODOS";
    const reason = body.reason ? String(body.reason).trim().slice(0, 200) : null;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !VALID_TYPES.has(eventType)) {
      return NextResponse.json({ error: "Fecha y tipo de evento de jornada válidos son obligatorios" }, { status: 400 });
    }
    if (scope === "curso" && !sectionId) {
      return NextResponse.json({ error: "Debe seleccionar el curso/sección al que aplica el evento" }, { status: 400 });
    }

    const db = await getDb();
    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);
    if (!activeCycle) return NextResponse.json({ error: "No hay ciclo lectivo activo" }, { status: 400 });

    const [created] = await db
      .insert(schema.schoolDayEvents)
      .values({
        schoolYearId: activeCycle.id,
        date,
        shift: sectionId ? "TODOS" : shift,
        sectionId,
        eventType,
        reason,
        recordedBy: user.id,
      })
      .returning();

    // Determinar las secciones alcanzadas y autocompletar su registro diario con código interno `SUSP` (S/C)
    const secConds = [eq(schema.sections.schoolYearId, activeCycle.id)];
    if (sectionId) {
      secConds.push(eq(schema.sections.id, sectionId));
    } else if (shift !== "TODOS") {
      secConds.push(eq(schema.sections.shift, shift));
    }

    const affectedSections = await db
      .select()
      .from(schema.sections)
      .where(and(...secConds));

    const secIds = affectedSections.map((s) => s.id);
    const secShiftMap = new Map(affectedSections.map((s) => [s.id, s.shift]));
    let autoFilledStudents = 0;

    if (secIds.length > 0) {
      const enrolledStudents = await db
        .select({
          studentId: schema.enrollments.studentId,
          sectionId: schema.enrollments.sectionId,
        })
        .from(schema.enrollments)
        .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
        .where(
          and(
            eq(schema.enrollments.schoolYearId, activeCycle.id),
            eq(schema.enrollments.status, "activa"),
            inArray(schema.enrollments.sectionId, secIds),
            isNull(schema.students.deletedAt),
          ),
        );

      const obsLabel = `JUST - Suspensión (S/C): ${LABEL_BY_TYPE.get(eventType) ?? eventType}${reason ? ` — ${reason}` : ""}`;

      for (const st of enrolledStudents) {
        await db
          .insert(schema.attendanceInstitutional)
          .values({
            studentId: st.studentId,
            schoolYearId: activeCycle.id,
            sectionId: st.sectionId,
            date,
            shift: secShiftMap.get(st.sectionId) ?? "MAÑANA",
            status: "SUSP",
            justified: false,
            observations: obsLabel,
            recordedBy: user.id,
          })
          .onConflictDoUpdate({
            target: [schema.attendanceInstitutional.studentId, schema.attendanceInstitutional.date],
            set: {
              status: "SUSP",
              justified: false,
              observations: obsLabel,
              updatedBy: user.id,
              updatedAt: new Date(),
            },
          });
        autoFilledStudents++;
      }
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "attendance.day_event.create",
      entity: "school_day_events",
      entityId: created.id,
      after: { date, scope, shift, sectionId, eventType, reason, autoFilledStudents },
    });

    return NextResponse.json({ ok: true, event: created, autoFilledStudents }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor"]);
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });

    const db = await getDb();
    const [existing] = await db
      .select()
      .from(schema.schoolDayEvents)
      .where(eq(schema.schoolDayEvents.id, id))
      .limit(1);

    await db.delete(schema.schoolDayEvents).where(eq(schema.schoolDayEvents.id, id));

    // Limpiar registros automáticos `SUSP` correspondientes a ese evento eliminado
    if (existing) {
      const delConds = [
        eq(schema.attendanceInstitutional.schoolYearId, existing.schoolYearId),
        eq(schema.attendanceInstitutional.date, existing.date),
        eq(schema.attendanceInstitutional.status, "SUSP"),
      ];
      if (existing.sectionId) {
        delConds.push(eq(schema.attendanceInstitutional.sectionId, existing.sectionId));
      } else if (existing.shift !== "TODOS") {
        delConds.push(eq(schema.attendanceInstitutional.shift, existing.shift));
      }
      await db.delete(schema.attendanceInstitutional).where(and(...delConds));
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "attendance.day_event.delete",
      entity: "school_day_events",
      entityId: id,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
