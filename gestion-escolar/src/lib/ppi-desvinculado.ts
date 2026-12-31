import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";

export interface DesvinculadoStatus {
  classification: string;
  autoDesvinculado: boolean;
  consecutiveDays: number;
  maxConsecutiveDays: number;
  lastStreakEndDate: string | null;
  desvinculadoClearedAt: Date | null;
}

/**
 * Fase 15 Módulo 5: Calcula únicamente los días consecutivos de inasistencia en días hábiles
 * efectivos (excluyendo feriados, asuetos y suspensiones de school_day_events),
 * SIN etiquetar ni clasificar a los estudiantes como "Desvinculado".
 */
export async function syncDesvinculadoFromAttendance(
  schoolYearId: string,
): Promise<Map<string, DesvinculadoStatus>> {
  const db = await getDb();

  // Limpiar cualquier etiqueta automática previa "Desvinculado" en student_ppi_profiles
  await db
    .update(schema.studentPpiProfiles)
    .set({ classification: "NINGUNO", autoDesvinculado: false })
    .where(eq(schema.studentPpiProfiles.classification, "Desvinculado"));

  const [events, activeEnrs, attRows, existingProfiles] = await Promise.all([
    db
      .select()
      .from(schema.schoolDayEvents)
      .where(eq(schema.schoolDayEvents.schoolYearId, schoolYearId)),
    db
      .select({
        studentId: schema.enrollments.studentId,
        sectionId: schema.enrollments.sectionId,
        shift: schema.sections.shift,
      })
      .from(schema.enrollments)
      .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .where(
        and(
          eq(schema.enrollments.schoolYearId, schoolYearId),
          eq(schema.enrollments.status, "activa"),
          isNull(schema.students.deletedAt),
        ),
      ),
    db
      .select({
        studentId: schema.attendanceInstitutional.studentId,
        sectionId: schema.attendanceInstitutional.sectionId,
        date: schema.attendanceInstitutional.date,
        status: schema.attendanceInstitutional.status,
      })
      .from(schema.attendanceInstitutional)
      .where(eq(schema.attendanceInstitutional.schoolYearId, schoolYearId))
      .orderBy(asc(schema.attendanceInstitutional.date)),
    db.select().from(schema.studentPpiProfiles),
  ]);

  const isExcludedDay = (date: string, sectionId: string, shift: string): boolean => {
    return events.some(
      (ev) =>
        ev.date === date &&
        (ev.sectionId == null || ev.sectionId === sectionId) &&
        (ev.shift === "TODOS" || ev.shift === shift),
    );
  };

  const attByStudent = new Map<string, typeof attRows>();
  for (const r of attRows) {
    const arr = attByStudent.get(r.studentId) ?? [];
    arr.push(r);
    attByStudent.set(r.studentId, arr);
  }

  const profileMap = new Map(existingProfiles.map((p) => [p.studentId, p]));
  const result = new Map<string, DesvinculadoStatus>();

  for (const enr of activeEnrs) {
    const recs = attByStudent.get(enr.studentId) ?? [];
    let currentConsecutive = 0;
    let maxConsecutive = 0;
    let lastStreakEndDate: string | null = null;

    for (const r of recs) {
      if (isExcludedDay(r.date, enr.sectionId, enr.shift)) {
        continue;
      }
      if (r.status === "ausente") {
        currentConsecutive += 1;
        if (currentConsecutive > maxConsecutive) maxConsecutive = currentConsecutive;
        if (currentConsecutive >= 3) {
          lastStreakEndDate = r.date;
        }
      } else {
        currentConsecutive = 0;
      }
    }

    const existing = profileMap.get(enr.studentId);
    const cleanCls =
      existing?.classification === "PPI" || existing?.classification === "CUD"
        ? existing.classification
        : "NINGUNO";

    result.set(enr.studentId, {
      classification: cleanCls,
      autoDesvinculado: false,
      consecutiveDays: currentConsecutive,
      maxConsecutiveDays: maxConsecutive,
      lastStreakEndDate,
      desvinculadoClearedAt: existing?.desvinculadoClearedAt ?? null,
    });
  }

  return result;
}
