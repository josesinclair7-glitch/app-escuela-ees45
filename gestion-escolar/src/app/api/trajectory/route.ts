import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, getAccessibleSectionIds } from "@/lib/rbac";
import { and, asc, desc, eq, inArray } from "drizzle-orm";

/**
 * GET /api/trajectory?studentId=...
 * Lectura de la trayectoria académica de un estudiante (sin datos personales/familiares ni EOE).
 * Para Docentes: estrictamente restringido a estudiantes que cursan en sus secciones asignadas.
 */
export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "eoe", "docente"]);
    const { searchParams } = new URL(req.url);
    const studentId = searchParams.get("studentId");
    if (!studentId) return NextResponse.json({ error: "studentId requerido" }, { status: 400 });

    const db = await getDb();
    const secIds = await getAccessibleSectionIds(user);

    if (secIds !== null) {
      if (!secIds.length) return NextResponse.json({ error: "Sin secciones asignadas" }, { status: 403 });
      const enr = await db
        .select({ id: schema.enrollments.id })
        .from(schema.enrollments)
        .where(and(eq(schema.enrollments.studentId, studentId), inArray(schema.enrollments.sectionId, secIds)))
        .limit(1);
      if (!enr.length) {
        return NextResponse.json(
          { error: "No tiene acceso a la trayectoria de estudiantes de otros cursos" },
          { status: 403 },
        );
      }
    }

    const [stu] = await db
      .select({
        id: schema.students.id,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
        status: schema.students.status,
      })
      .from(schema.students)
      .where(eq(schema.students.id, studentId))
      .limit(1);
    if (!stu) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

    const historyCourses = await db
      .select({
        year: schema.schoolYears.year,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        shift: schema.sections.shift,
        status: schema.enrollments.status,
        outcome: schema.enrollments.outcome,
      })
      .from(schema.enrollments)
      .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.enrollments.schoolYearId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
      .where(eq(schema.enrollments.studentId, studentId))
      .orderBy(desc(schema.schoolYears.year));

    const legacyGrades = await db
      .select({
        subjectName: schema.subjects.name,
        periodName: schema.evaluationPeriods.name,
        numeric: schema.grades.numeric,
        conceptual: schema.grades.conceptual,
        observations: schema.grades.observations,
      })
      .from(schema.grades)
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.grades.courseSubjectId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .innerJoin(schema.evaluationPeriods, eq(schema.evaluationPeriods.id, schema.grades.periodId))
      .where(eq(schema.grades.studentId, studentId))
      .orderBy(asc(schema.evaluationPeriods.sortOrder), asc(schema.subjects.name));

    const annualRows = await db
      .select({
        subjectName: schema.subjects.name,
        c1Prelim: schema.annualGrades.c1Prelim,
        c1Close: schema.annualGrades.c1Close,
        c2Prelim: schema.annualGrades.c2Prelim,
        c2Intensif1c: schema.annualGrades.c2Intensif1c,
        c2Close: schema.annualGrades.c2Close,
        intensifDic: schema.annualGrades.intensifDic,
        intensifFeb: schema.annualGrades.intensifFeb,
        finalGrade: schema.annualGrades.finalGrade,
        obsC1: schema.annualGrades.obsC1,
        obsC2: schema.annualGrades.obsC2,
      })
      .from(schema.annualGrades)
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.annualGrades.courseSubjectId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .where(eq(schema.annualGrades.studentId, studentId))
      .orderBy(asc(schema.subjects.name));

    const expandedAnnual = annualRows.flatMap((r) => {
      const out: {
        subjectName: string;
        periodName: string;
        numeric: string | null;
        conceptual: string | null;
        observations: string | null;
      }[] = [];
      if (r.c1Prelim || r.c1Close != null || r.obsC1) {
        out.push({
          subjectName: r.subjectName,
          periodName: "1° Cuatrimestre",
          numeric: r.c1Close != null ? String(r.c1Close) : null,
          conceptual: r.c1Prelim,
          observations: r.obsC1,
        });
      }
      if (r.c2Prelim || r.c2Close != null || r.c2Intensif1c || r.obsC2) {
        out.push({
          subjectName: r.subjectName,
          periodName: "2° Cuatrimestre",
          numeric: r.c2Close != null ? String(r.c2Close) : null,
          conceptual: [r.c2Prelim, r.c2Intensif1c ? `Int.1C:${r.c2Intensif1c}` : null].filter(Boolean).join(" / ") || null,
          observations: r.obsC2,
        });
      }
      if (r.intensifDic || r.intensifFeb || r.finalGrade != null) {
        out.push({
          subjectName: r.subjectName,
          periodName: "Final / Intensificación",
          numeric: r.finalGrade != null ? String(r.finalGrade) : null,
          conceptual: [r.intensifDic ? `Dic:${r.intensifDic}` : null, r.intensifFeb ? `Feb:${r.intensifFeb}` : null]
            .filter(Boolean)
            .join(" · ") || null,
          observations: null,
        });
      }
      return out;
    });

    const grades = [...expandedAnnual, ...legacyGrades];

    const outcomes = await db
      .select({
        schoolYear: schema.schoolYears.year,
        subjectName: schema.subjects.name,
        yearLevel: schema.subjects.yearLevel,
        status: schema.subjectOutcomes.status,
        finalGrade: schema.subjectOutcomes.finalGrade,
      })
      .from(schema.subjectOutcomes)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.subjectOutcomes.subjectId))
      .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.subjectOutcomes.schoolYearId))
      .where(eq(schema.subjectOutcomes.studentId, studentId));

    return NextResponse.json({
      student: stu,
      historyCourses,
      grades,
      outcomes,
      readOnly: true,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
