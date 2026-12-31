import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, getAccessibleSectionIds } from "@/lib/rbac";
import { sortByOfficialSubjectOrder } from "@/lib/subject-order";
import { computeAnnualClosure } from "@/lib/grade-math";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

/**
 * GET /api/dashboard/section-stats?sectionId=...
 * Fase 11 Módulo 7: Resumen estadístico completo de un curso al seleccionarlo en el Tablero Institucional:
 *  1. Matrícula (total, varones, mujeres, PPI)
 *  2. Asistencia estudiantil (estudiantes con mayor cantidad de inasistencias)
 *  3. Rendimiento académico (materias aprobadas / total que cursan, recursan o adeudan en mesas)
 *  4. Horas de clase (horas dictadas vs horas sin clase)
 *  5. Asistencia docente (docentes del curso con clases dictadas e inasistencias)
 *  6. Cumplimiento de planillas (qué docentes completaron en tiempo y forma y quiénes no)
 */
export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "eoe", "docente"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const sectionId = searchParams.get("sectionId");
    if (!sectionId) {
      return NextResponse.json({ error: "sectionId requerido" }, { status: 400 });
    }

    const allowed = await getAccessibleSectionIds(user);
    if (allowed !== null && !allowed.includes(sectionId)) {
      return NextResponse.json({ error: "No tiene acceso a las estadísticas de este curso" }, { status: 403 });
    }

    const [sec] = await db.select().from(schema.sections).where(eq(schema.sections.id, sectionId)).limit(1);
    if (!sec) return NextResponse.json({ error: "Sección no encontrada" }, { status: 404 });

    // 1. Matrícula del curso (total, varones, mujeres, PPI)
    const enrolled = await db
      .select({
        studentId: schema.students.id,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
        sex: schema.students.sex,
        hasInclusionProject: schema.students.hasInclusionProject,
      })
      .from(schema.enrollments)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .where(
        and(
          eq(schema.enrollments.schoolYearId, sec.schoolYearId),
          eq(schema.enrollments.sectionId, sectionId),
          eq(schema.enrollments.status, "activa"),
          isNull(schema.students.deletedAt),
        ),
      )
      .orderBy(asc(schema.students.lastName), asc(schema.students.firstName));

    let varones = 0;
    let mujeres = 0;
    let ppiCount = 0;
    for (const st of enrolled) {
      const sx = String(st.sex ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase();
      if (sx.includes("MUJER") || sx.startsWith("F") || sx.includes("FEM")) mujeres++;
      else if (sx.includes("VARON") || sx.includes("MASC") || sx === "M" || sx === "V") varones++;
      if (st.hasInclusionProject) ppiCount++;
    }

    const stuIds = enrolled.map((e) => e.studentId);

    // 2. Asistencia estudiantil: mayores inasistencias
    const instAtt = stuIds.length
      ? await db
          .select({
            studentId: schema.attendanceInstitutional.studentId,
            status: schema.attendanceInstitutional.status,
            justified: schema.attendanceInstitutional.justified,
          })
          .from(schema.attendanceInstitutional)
          .where(
            and(
              eq(schema.attendanceInstitutional.schoolYearId, sec.schoolYearId),
              inArray(schema.attendanceInstitutional.studentId, stuIds),
            ),
          )
      : [];

    const absMap = new Map<string, { total: number; justified: number }>();
    for (const a of instAtt) {
      const cur = absMap.get(a.studentId) ?? { total: 0, justified: 0 };
      if (a.status === "ausente") {
        cur.total += 1;
        if (a.justified) cur.justified += 1;
      } else if (a.status === "retiro_anticipado") {
        cur.total += 0.5;
        if (a.justified) cur.justified += 0.5;
      }
      absMap.set(a.studentId, cur);
    }

    const topAbsentStudents = enrolled
      .map((st) => {
        const ab = absMap.get(st.studentId) ?? { total: 0, justified: 0 };
        return {
          studentId: st.studentId,
          fullName: `${st.lastName}, ${st.firstName}`,
          legajo: st.legajo,
          hasInclusionProject: st.hasInclusionProject,
          absences: Math.round(ab.total * 100) / 100,
          justified: Math.round(ab.justified * 100) / 100,
        };
      })
      .sort((a, b) => b.absences - a.absences)
      .slice(0, 12);

    // 3. Materias del curso, docentes asignados, rendimiento académico y cumplimiento de planillas
    const csRows = await db
      .select({
        courseSubjectId: schema.courseSubjects.id,
        subjectId: schema.subjects.id,
        subjectName: schema.subjects.name,
        subjectCode: schema.subjects.code,
        weeklyModules: schema.courseSubjects.weeklyModules,
        staffId: schema.teachingAssignments.staffId,
        hasSubstitute: schema.teachingAssignments.hasSubstitute,
        substituteStaffId: schema.teachingAssignments.substituteStaffId,
        teacherLastName: schema.staff.lastName,
        teacherFirstName: schema.staff.firstName,
      })
      .from(schema.courseSubjects)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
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
          eq(schema.courseSubjects.schoolYearId, sec.schoolYearId),
          eq(schema.courseSubjects.sectionId, sectionId),
        ),
      );

    const orderedCs = sortByOfficialSubjectOrder(
      csRows,
      (r) => r.subjectName,
      () => sec.yearLevel,
      (r) => r.subjectCode,
    );
    const csIds = [...new Set(orderedCs.map((c) => c.courseSubjectId))];

    const [annualRows, examRows, teacherSlots] = await Promise.all([
      stuIds.length
        ? db
            .select({
              studentId: schema.annualGrades.studentId,
              courseSubjectId: schema.annualGrades.courseSubjectId,
              c1Prelim: schema.annualGrades.c1Prelim,
              c1Close: schema.annualGrades.c1Close,
              c2Prelim: schema.annualGrades.c2Prelim,
              c2Intensif1c: schema.annualGrades.c2Intensif1c,
              c2Close: schema.annualGrades.c2Close,
              intensifDic: schema.annualGrades.intensifDic,
              intensifFeb: schema.annualGrades.intensifFeb,
              finalGrade: schema.annualGrades.finalGrade,
            })
            .from(schema.annualGrades)
            .where(
              and(
                eq(schema.annualGrades.schoolYearId, sec.schoolYearId),
                inArray(schema.annualGrades.studentId, stuIds),
              ),
            )
        : [],
      stuIds.length
        ? db
            .select({
              studentId: schema.examBoardStudents.studentId,
              subjectId: schema.examBoards.subjectId,
              finalGrade: schema.examBoardStudents.finalGrade,
              condition: schema.examBoardStudents.condition,
            })
            .from(schema.examBoardStudents)
            .innerJoin(schema.examBoards, eq(schema.examBoards.id, schema.examBoardStudents.boardId))
            .where(
              and(
                eq(schema.examBoards.schoolYearId, sec.schoolYearId),
                inArray(schema.examBoardStudents.studentId, stuIds),
              ),
            )
        : [],
      db
        .select({
          courseSubjectId: schema.teacherScheduleAttendance.courseSubjectId,
          staffId: schema.teacherScheduleAttendance.staffId,
          status: schema.teacherScheduleAttendance.status,
        })
        .from(schema.teacherScheduleAttendance)
        .where(
          and(
            eq(schema.teacherScheduleAttendance.schoolYearId, sec.schoolYearId),
            eq(schema.teacherScheduleAttendance.sectionId, sectionId),
          ),
        ),
    ]);

    // 3b. Rendimiento académico por estudiante (aprobadas / total que cursa, recursa o adeuda en mesas)
    const courseSubjectsCount = csIds.length;
    const academicPerformance = enrolled.map((st) => {
      const myAnn = annualRows.filter((g) => g.studentId === st.studentId);
      const myExams = examRows.filter((e) => e.studentId === st.studentId);
      const extraRecurseCs = myAnn.filter((g) => !csIds.includes(g.courseSubjectId)).length;
      const totalSubjects = courseSubjectsCount + extraRecurseCs + myExams.length;

      let approved = 0;
      for (const g of myAnn) {
        const cl = computeAnnualClosure({
          c1Prelim: g.c1Prelim,
          c1Close: g.c1Close,
          c2Prelim: g.c2Prelim,
          c2Intensif1c: g.c2Intensif1c,
          c2Close: g.c2Close,
          intensifDic: g.intensifDic,
          intensifFeb: g.intensifFeb,
          obsC1: null,
          obsC2: null,
        });
        const fg = g.finalGrade != null ? Number(g.finalGrade) : null;
        if (cl.status === "acreditada" || (fg !== null && fg >= 4)) approved++;
      }
      for (const ex of myExams) {
        if (ex.condition === "APROBADO" || (ex.finalGrade != null && Number(ex.finalGrade) >= 4)) {
          approved++;
        }
      }

      return {
        studentId: st.studentId,
        fullName: `${st.lastName}, ${st.firstName}`,
        legajo: st.legajo,
        hasInclusionProject: st.hasInclusionProject,
        approvedSubjects: approved,
        totalSubjects,
        pendingExamBoards: myExams.length,
      };
    });

    // 4 & 5. Horas de clase (dictadas vs sin clase) y Asistencia docente por docente del curso
    let hoursWithClass = 0;
    let hoursWithoutClass = 0;
    const slotStatsByCs = new Map<string, { present: number; absent: number }>();
    for (const sl of teacherSlots) {
      const cur = slotStatsByCs.get(sl.courseSubjectId) ?? { present: 0, absent: 0 };
      if (sl.status === "presente") {
        hoursWithClass++;
        cur.present++;
      } else if (sl.status === "ausente") {
        hoursWithoutClass++;
        cur.absent++;
      }
      slotStatsByCs.set(sl.courseSubjectId, cur);
    }

    // 6. Cumplimiento de planillas de calificaciones por materia/docente
    const loadedStudentsByCs = new Map<string, Set<string>>();
    for (const g of annualRows) {
      const hasAnyValue =
        Boolean(g.c1Prelim) ||
        g.c1Close != null ||
        Boolean(g.c2Prelim) ||
        g.c2Close != null ||
        g.finalGrade != null;
      if (hasAnyValue) {
        const set = loadedStudentsByCs.get(g.courseSubjectId) ?? new Set<string>();
        set.add(g.studentId);
        loadedStudentsByCs.set(g.courseSubjectId, set);
      }
    }

    const seenCs = new Set<string>();
    const teachersAndCompliance: {
      courseSubjectId: string;
      subjectName: string;
      teacherName: string;
      classesGiven: number;
      teacherAbsences: number;
      gradedStudents: number;
      totalStudents: number;
      completionPct: number;
      completedOnTime: boolean;
    }[] = [];

    for (const cs of orderedCs) {
      if (seenCs.has(cs.courseSubjectId)) continue;
      seenCs.add(cs.courseSubjectId);
      const tName = cs.teacherLastName
        ? `${cs.teacherLastName}, ${cs.teacherFirstName ?? ""}`.trim()
        : "Sin designar";
      const slots = slotStatsByCs.get(cs.courseSubjectId) ?? { present: 0, absent: 0 };
      const gradedCount = loadedStudentsByCs.get(cs.courseSubjectId)?.size ?? 0;
      const totalSt = enrolled.length;
      const completionPct = totalSt > 0 ? Math.round((gradedCount / totalSt) * 100) : 0;

      teachersAndCompliance.push({
        courseSubjectId: cs.courseSubjectId,
        subjectName: cs.subjectName,
        teacherName: tName,
        classesGiven: slots.present,
        teacherAbsences: slots.absent,
        gradedStudents: gradedCount,
        totalStudents: totalSt,
        completionPct,
        completedOnTime: totalSt > 0 && completionPct >= 80,
      });
    }

    const totalCoursePairs = academicPerformance.reduce((a, r) => a + courseSubjectsCount, 0);
    const totalCourseApproved = academicPerformance.reduce(
      (a, r) => a + Math.min(courseSubjectsCount, r.approvedSubjects),
      0,
    );
    const courseApprovalPct =
      totalCoursePairs > 0 ? Math.round((totalCourseApproved / totalCoursePairs) * 1000) / 10 : 0;

    return NextResponse.json({
      section: {
        id: sec.id,
        label: `${sec.yearLevel}° ${sec.divisionLetter}`,
        yearLevel: sec.yearLevel,
        divisionLetter: sec.divisionLetter,
        shift: sec.shift,
        approvalPct: courseApprovalPct,
      },
      enrollment: {
        total: enrolled.length,
        varones,
        mujeres,
        otrosSinEspecificar: Math.max(0, enrolled.length - varones - mujeres),
        ppiCount,
      },
      topAbsentStudents,
      academicPerformance,
      classHours: {
        withClass: hoursWithClass,
        withoutClass: hoursWithoutClass,
        totalRegistered: hoursWithClass + hoursWithoutClass,
      },
      teachersAndCompliance,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
