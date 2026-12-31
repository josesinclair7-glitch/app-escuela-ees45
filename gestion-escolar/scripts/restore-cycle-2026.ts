import { openCliDb, schema } from "./db-cli";
import { and, eq, gt, inArray } from "drizzle-orm";

async function main() {
  const { db, close } = await openCliDb();
  try {
    const [cycle2026] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.year, 2026))
      .limit(1);

    if (!cycle2026) {
      throw new Error("No se encontró el Ciclo Lectivo 2026 en la base de datos.");
    }

    const futureCycles = await db
      .select()
      .from(schema.schoolYears)
      .where(gt(schema.schoolYears.year, 2026));

    // 1. Reactivar todas las inscripciones de 2026 finalizadas por cierres de ciclo
    const finalized2026 = await db
      .select()
      .from(schema.enrollments)
      .where(and(eq(schema.enrollments.schoolYearId, cycle2026.id), eq(schema.enrollments.status, "finalizada")));

    const sixthYearClosedIds = finalized2026
      .filter((e) => e.outcome === "egresa" || e.outcome === "completa_carrera")
      .map((e) => e.studentId);

    if (finalized2026.length > 0) {
      await db
        .update(schema.enrollments)
        .set({ status: "activa", outcome: null, endDate: null })
        .where(and(eq(schema.enrollments.schoolYearId, cycle2026.id), eq(schema.enrollments.status, "finalizada")));
    }

    if (sixthYearClosedIds.length > 0) {
      await db
        .update(schema.students)
        .set({ status: "regular", updatedAt: new Date() })
        .where(inArray(schema.students.id, sixthYearClosedIds));

      await db
        .delete(schema.enrollmentMovements)
        .where(
          and(
            eq(schema.enrollmentMovements.schoolYearId, cycle2026.id),
            eq(schema.enrollmentMovements.type, "egreso"),
            inArray(schema.enrollmentMovements.studentId, sixthYearClosedIds),
          ),
        );
    }

    // 2. Eliminar COMPLETAMENTE todos los ciclos posteriores a 2026 (2027, 2028, etc.) respetando FKs
    const removedYears: number[] = [];
    for (const fc of futureCycles) {
      const csList = await db
        .select({ id: schema.courseSubjects.id })
        .from(schema.courseSubjects)
        .where(eq(schema.courseSubjects.schoolYearId, fc.id));
      const csIds = csList.map((c) => c.id);

      const boards = await db
        .select({ id: schema.examBoards.id })
        .from(schema.examBoards)
        .where(eq(schema.examBoards.schoolYearId, fc.id));
      const boardIds = boards.map((b) => b.id);
      if (boardIds.length > 0) {
        await db.delete(schema.examBoardStudents).where(inArray(schema.examBoardStudents.boardId, boardIds));
      }
      await db.delete(schema.examBoards).where(eq(schema.examBoards.schoolYearId, fc.id));

      if (csIds.length > 0) {
        const classes = await db
          .select({ id: schema.subjectClasses.id })
          .from(schema.subjectClasses)
          .where(inArray(schema.subjectClasses.courseSubjectId, csIds));
        const classIds = classes.map((c) => c.id);
        if (classIds.length > 0) {
          await db.delete(schema.attendanceSubject).where(inArray(schema.attendanceSubject.classId, classIds));
        }
        await db.delete(schema.subjectClasses).where(inArray(schema.subjectClasses.courseSubjectId, csIds));
        await db.delete(schema.teachingAssignments).where(inArray(schema.teachingAssignments.courseSubjectId, csIds));
        await db.delete(schema.annualGrades).where(inArray(schema.annualGrades.courseSubjectId, csIds));
        await db.delete(schema.teacherActivities).where(inArray(schema.teacherActivities.courseSubjectId, csIds));
      }

      await db.delete(schema.teacherScheduleAttendance).where(eq(schema.teacherScheduleAttendance.schoolYearId, fc.id));
      await db.delete(schema.attendanceInstitutional).where(eq(schema.attendanceInstitutional.schoolYearId, fc.id));
      await db.delete(schema.schoolDayEvents).where(eq(schema.schoolDayEvents.schoolYearId, fc.id));
      await db.delete(schema.absenceThresholdAlerts).where(eq(schema.absenceThresholdAlerts.schoolYearId, fc.id));
      await db.delete(schema.studentTrajectoryDefinitions).where(eq(schema.studentTrajectoryDefinitions.schoolYearId, fc.id));
      await db.delete(schema.subjectOutcomes).where(eq(schema.subjectOutcomes.schoolYearId, fc.id));
      await db.delete(schema.enrollmentMovements).where(eq(schema.enrollmentMovements.schoolYearId, fc.id));
      await db.delete(schema.enrollments).where(eq(schema.enrollments.schoolYearId, fc.id));
      await db.delete(schema.calendarEvents).where(eq(schema.calendarEvents.schoolYearId, fc.id));
      await db.delete(schema.evaluationPeriods).where(eq(schema.evaluationPeriods.schoolYearId, fc.id));
      await db.delete(schema.pofaImports).where(eq(schema.pofaImports.schoolYearId, fc.id));
      const fcSecs = await db
        .select({ id: schema.sections.id })
        .from(schema.sections)
        .where(eq(schema.sections.schoolYearId, fc.id));
      const fcSecIds = fcSecs.map((s) => s.id);
      if (fcSecIds.length > 0) {
        await db.delete(schema.preceptorTempAccess).where(inArray(schema.preceptorTempAccess.sectionId, fcSecIds));
        await db.delete(schema.userSections).where(inArray(schema.userSections.sectionId, fcSecIds));
      }
      await db.delete(schema.courseSubjects).where(eq(schema.courseSubjects.schoolYearId, fc.id));
      await db.delete(schema.sections).where(eq(schema.sections.schoolYearId, fc.id));
      await db.delete(schema.academicRules).where(eq(schema.academicRules.schoolYear, fc.year));
      await db.delete(schema.schoolYears).where(eq(schema.schoolYears.id, fc.id));
      removedYears.push(fc.year);
    }

    // 3. Reactivar Ciclo Lectivo 2026
    await db
      .update(schema.schoolYears)
      .set({ status: "activo", closedAt: null, closedBy: null })
      .where(eq(schema.schoolYears.id, cycle2026.id));

    await db
      .insert(schema.settings)
      .values({ key: "activeCycleYear", value: 2026 })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: { value: 2026, updatedAt: new Date() },
      });

    const activeEnrs = await db
      .select()
      .from(schema.enrollments)
      .where(and(eq(schema.enrollments.schoolYearId, cycle2026.id), eq(schema.enrollments.status, "activa")));
    const secs2026 = await db
      .select()
      .from(schema.sections)
      .where(eq(schema.sections.schoolYearId, cycle2026.id));
    const remainingCycles = await db.select().from(schema.schoolYears);

    console.log(
      JSON.stringify(
        {
          ok: true,
          removedYears,
          remainingCycles: remainingCycles.map((c) => `${c.year} (${c.status})`),
          sections2026: secs2026.length,
          activeEnrollments2026: activeEnrs.length,
        },
        null,
        2,
      ),
    );
  } finally {
    await close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
