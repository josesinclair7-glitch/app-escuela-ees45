import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { and, asc, desc, eq, gte, lte } from "drizzle-orm";

function getWeekBounds(isoDate: string): { monday: string; friday: string } {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const dow = dt.getUTCDay();
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const mon = new Date(dt);
  mon.setUTCDate(dt.getUTCDate() + diffToMonday);
  const fri = new Date(mon);
  fri.setUTCDate(mon.getUTCDate() + 4);
  return {
    monday: mon.toISOString().slice(0, 10),
    friday: fri.toISOString().slice(0, 10),
  };
}

/**
 * Fase 2 - Punto 3:
 *  - Acceso restringido exclusivamente al rol CONDUCCIÓN.
 *  - Historial automático alimentado a partir de los estados Presente / Ausente
 *    informados por los Preceptores en el bloque de horarios de Asistencia.
 */
export async function GET(req: Request) {
  try {
    await requireUser(["conduccion"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const date = searchParams.get("date") ?? new Date().toISOString().slice(0, 10);
    const shift = searchParams.get("shift") ?? "";
    const scope = searchParams.get("scope") ?? "semana"; // semana | dia

    const { monday, friday } = getWeekBounds(date);

    const conds =
      scope === "dia"
        ? [eq(schema.teacherScheduleAttendance.date, date)]
        : [
            gte(schema.teacherScheduleAttendance.date, monday),
            lte(schema.teacherScheduleAttendance.date, friday),
          ];
    if (shift) {
      conds.push(eq(schema.teacherScheduleAttendance.shift, shift));
    }

    const records = await db
      .select({
        id: schema.teacherScheduleAttendance.id,
        date: schema.teacherScheduleAttendance.date,
        shift: schema.teacherScheduleAttendance.shift,
        horario: schema.teacherScheduleAttendance.horario,
        status: schema.teacherScheduleAttendance.status,
        observations: schema.teacherScheduleAttendance.observations,
        updatedAt: schema.teacherScheduleAttendance.updatedAt,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        subjectName: schema.subjects.name,
        staffLastName: schema.staff.lastName,
        staffFirstName: schema.staff.firstName,
        recordedByName: schema.users.name,
      })
      .from(schema.teacherScheduleAttendance)
      .innerJoin(schema.sections, eq(schema.sections.id, schema.teacherScheduleAttendance.sectionId))
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teacherScheduleAttendance.courseSubjectId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .leftJoin(schema.staff, eq(schema.staff.id, schema.teacherScheduleAttendance.staffId))
      .leftJoin(schema.users, eq(schema.users.id, schema.teacherScheduleAttendance.recordedBy))
      .where(and(...conds))
      .orderBy(
        desc(schema.teacherScheduleAttendance.date),
        asc(schema.teacherScheduleAttendance.shift),
        asc(schema.sections.yearLevel),
        asc(schema.teacherScheduleAttendance.horario),
      );

    return NextResponse.json({
      date,
      monday,
      friday,
      shift,
      scope,
      records,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
