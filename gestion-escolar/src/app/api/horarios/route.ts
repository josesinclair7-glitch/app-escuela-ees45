import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, getAccessibleSectionIds } from "@/lib/rbac";
import { sortByOfficialSubjectOrder } from "@/lib/subject-order";
import { and, asc, desc, eq, gte, lte } from "drizzle-orm";

const WEEKDAY_NAMES_ES = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

function getCurrentWeekBoundsAr(): { todayIso: string; mondayIso: string; fridayIso: string } {
  const todayIso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date());
  const [y, m, d] = todayIso.split("-").map(Number);
  const baseUtc = new Date(Date.UTC(y, m - 1, d));
  const dow = baseUtc.getUTCDay(); // 0=Dom, 1=Lun..6=Sáb
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  const mon = new Date(baseUtc);
  mon.setUTCDate(baseUtc.getUTCDate() + diffToMon);
  const fri = new Date(mon);
  fri.setUTCDate(mon.getUTCDate() + 4);
  return {
    todayIso,
    mondayIso: mon.toISOString().slice(0, 10),
    fridayIso: fri.toISOString().slice(0, 10),
  };
}

/**
 * GET /api/horarios
 * Fase 5 Módulo 7:
 *  - Visible para todos los roles institucionales: Conducción, Docentes, Preceptores y EOE (403 para Familias).
 *  - Al seleccionar un curso devuelve los horarios vinculados a los datos generales (course_subjects + teaching_assignments + staff).
 *  - Edición restringida exclusivamente a Conducción (vía PATCH /api/course-subjects).
 */
export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "docente", "preceptor", "eoe", "familia", "estudiante"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const sectionId = searchParams.get("sectionId");

    const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const activeCycle = cycles.find((c) => c.status === "activo") ?? cycles[0];
    if (!activeCycle) {
      return NextResponse.json({
        activeCycle: null,
        sections: [],
        items: [],
        staff: [],
        canEdit: user.role === "conduccion",
      });
    }

    const allSections = await db
      .select()
      .from(schema.sections)
      .where(eq(schema.sections.schoolYearId, activeCycle.id))
      .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber));

    const allowedSecIds =
      user.role === "familia" || user.role === "estudiante" ? await getAccessibleSectionIds(user) : null;
    const sections =
      allowedSecIds === null ? allSections : allSections.filter((s) => allowedSecIds.includes(s.id));

    const targetSecId =
      sectionId && sections.some((s) => s.id === sectionId) ? sectionId : (sections[0]?.id ?? null);

    const rawRows = targetSecId
      ? await db
          .select({
            courseSubjectId: schema.courseSubjects.id,
            sectionId: schema.courseSubjects.sectionId,
            subjectId: schema.subjects.id,
            subjectName: schema.subjects.name,
            subjectCode: schema.subjects.code,
            weeklyModules: schema.courseSubjects.weeklyModules,
            yearLevel: schema.sections.yearLevel,
            divisionLetter: schema.sections.divisionLetter,
            shift: schema.sections.shift,
            assignmentId: schema.teachingAssignments.id,
            staffId: schema.teachingAssignments.staffId,
            hasSubstitute: schema.teachingAssignments.hasSubstitute,
            substituteStaffId: schema.teachingAssignments.substituteStaffId,
            revista: schema.teachingAssignments.revista,
            schedule: schema.teachingAssignments.schedule,
            teacherLastName: schema.staff.lastName,
            teacherFirstName: schema.staff.firstName,
          })
          .from(schema.courseSubjects)
          .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
          .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
          .leftJoin(
            schema.teachingAssignments,
            and(
              eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id),
              eq(schema.teachingAssignments.active, true),
            ),
          )
          .leftJoin(schema.staff, eq(schema.staff.id, schema.teachingAssignments.staffId))
          .where(
            and(
              eq(schema.courseSubjects.schoolYearId, activeCycle.id),
              eq(schema.courseSubjects.sectionId, targetSecId),
            ),
          )
          .orderBy(asc(schema.subjects.name))
      : [];

    const allStaff = await db
      .select()
      .from(schema.staff)
      .orderBy(asc(schema.staff.lastName), asc(schema.staff.firstName));
    const staffMap = new Map(allStaff.map((s) => [s.id, s]));

    const items = sortByOfficialSubjectOrder(
      rawRows.map((r) => {
        const sub = r.hasSubstitute && r.substituteStaffId ? staffMap.get(r.substituteStaffId) : null;
        return {
          ...r,
          substituteLastName: sub?.lastName ?? null,
          substituteFirstName: sub?.firstName ?? null,
          activeTeacherDisplay: sub
            ? `${sub.lastName}, ${sub.firstName} (Suplente)`
            : r.teacherLastName
              ? `${r.teacherLastName}, ${r.teacherFirstName ?? ""}`
              : "Sin designar",
        };
      }),
      (it) => it.subjectName,
      (it) => it.yearLevel,
      (it) => it.subjectCode,
    );

    // Fase 16 Módulo 6: Semáforo semanal de asistencia docente (solo semana en curso: Lunes a Viernes).
    // Cada lunes comienza automáticamente en blanco para la nueva semana.
    const currentWeek = getCurrentWeekBoundsAr();
    const weeklyAttRows = targetSecId
      ? await db
          .select({
            courseSubjectId: schema.teacherScheduleAttendance.courseSubjectId,
            date: schema.teacherScheduleAttendance.date,
            horario: schema.teacherScheduleAttendance.horario,
            status: schema.teacherScheduleAttendance.status,
          })
          .from(schema.teacherScheduleAttendance)
          .where(
            and(
              eq(schema.teacherScheduleAttendance.sectionId, targetSecId),
              gte(schema.teacherScheduleAttendance.date, currentWeek.mondayIso),
              lte(schema.teacherScheduleAttendance.date, currentWeek.fridayIso),
            ),
          )
          .orderBy(asc(schema.teacherScheduleAttendance.updatedAt))
      : [];

    const weeklyStatuses: Record<string, "presente" | "ausente"> = {};
    for (const row of weeklyAttRows) {
      if (row.status !== "presente" && row.status !== "ausente") continue;
      const dowIdx = new Date(`${row.date}T12:00:00Z`).getUTCDay();
      const dia = WEEKDAY_NAMES_ES[dowIdx];
      if (!dia) continue;
      const exactKey = `${row.courseSubjectId}::${dia}::${String(row.horario ?? "").trim()}`;
      const dayKey = `${row.courseSubjectId}::${dia}`;
      weeklyStatuses[exactKey] = row.status;
      weeklyStatuses[dayKey] = row.status;
    }

    return NextResponse.json({
      activeCycle,
      sections,
      selectedSectionId: targetSecId,
      items,
      weeklyStatuses,
      currentWeek,
      staff: user.role === "conduccion" ? allStaff : [],
      role: user.role,
      canEdit: user.role === "conduccion",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
