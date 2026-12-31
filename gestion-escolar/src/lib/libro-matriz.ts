import "server-only";
import { getDb, schema } from "@/db";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  computeAnnualClosure,
  computeExamBoardClosure,
  exactAverageNoRounding,
  formatLibroMatrizGrade,
  formatLibroMatrizFecha,
} from "./grade-math";

export { exactAverageNoRounding, formatLibroMatrizGrade, formatLibroMatrizFecha };

/**
 * Asegura que el estudiante posea un registro de Folio en `libro_matriz_folios`
 * con N.° de Libro y N.° de Folio asignados automáticamente.
 */
export async function ensureStudentFolio(studentId: string) {
  const db = await getDb();
  const [existing] = await db
    .select()
    .from(schema.libroMatrizFolios)
    .where(eq(schema.libroMatrizFolios.studentId, studentId))
    .limit(1);
  if (existing) return existing;

  const allFolios = await db
    .select({ folioNumber: schema.libroMatrizFolios.folioNumber })
    .from(schema.libroMatrizFolios);

  let maxNum = 0;
  for (const f of allFolios) {
    const n = parseInt(String(f.folioNumber).replace(/\D/g, ""), 10);
    if (!Number.isNaN(n) && n > maxNum) maxNum = n;
  }

  const [created] = await db
    .insert(schema.libroMatrizFolios)
    .values({
      studentId,
      bookNumber: "I",
      folioNumber: String(maxNum + 1),
      birthPlace: "Longchamps",
      birthProvince: "Provincia de Bs. As.",
      titleName: "Bachiller en Ciencias Sociales.",
      jurisdictionalNorm: "Resolución Conjunta 1650/24",
      issueCity: "Longchamps",
    })
    .onConflictDoNothing()
    .returning();

  if (created) return created;
  const [refetched] = await db
    .select()
    .from(schema.libroMatrizFolios)
    .where(eq(schema.libroMatrizFolios.studentId, studentId))
    .limit(1);
  return refetched;
}

function monthFromExamDateOrPeriod(examDate: string | null | undefined, period: string | null | undefined): {
  month: string;
  yearOverride: number | null;
} {
  const monthNames = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
  const p = String(period ?? "").toUpperCase();
  if (p.includes("AGO")) {
    const yr = examDate && /^\d{4}/.test(examDate) ? Number(examDate.slice(0, 4)) : null;
    return { month: "AGO", yearOverride: yr };
  }
  if (p.includes("FEB")) {
    const yr = examDate && /^\d{4}/.test(examDate) ? Number(examDate.slice(0, 4)) : null;
    return { month: "FEB", yearOverride: yr };
  }
  if (p.includes("DIC")) {
    const yr = examDate && /^\d{4}/.test(examDate) ? Number(examDate.slice(0, 4)) : null;
    return { month: "DIC", yearOverride: yr };
  }
  if (examDate && /^\d{4}-\d{2}-\d{2}$/.test(examDate)) {
    const yr = Number(examDate.slice(0, 4));
    const mIdx = Number(examDate.slice(5, 7)) - 1;
    return { month: monthNames[mIdx] ?? "DIC", yearOverride: yr };
  }
  return { month: "DIC", yearOverride: null };
}

/**
 * Volcado automático al Libro Matriz:
 * Consolida calificaciones finales APROBADAS (>= 4) provenientes de:
 *  a) Cursada regular e intensificaciones (`annual_grades`)
 *  b) Actas de Mesas Examinadoras (`exam_board_students` con condition = APROBADO y actaCode)
 * Respeta filas con `manualOverride = true` editadas manualmente por Conducción.
 */
export async function syncStudentLibroMatriz(studentId: string, actorUserId?: string): Promise<number> {
  const db = await getDb();
  await ensureStudentFolio(studentId);

  const existingEntries = await db
    .select()
    .from(schema.libroMatrizEntries)
    .where(eq(schema.libroMatrizEntries.studentId, studentId));

  const manualKeys = new Set(
    existingEntries
      .filter((e) => e.manualOverride)
      .map((e) => `${e.yearLevel}::${e.subjectName.toUpperCase()}`),
  );

  // 1. Calificaciones finales aprobadas desde planilla anual (`annual_grades`)
  const annualRows = await db
    .select({
      id: schema.annualGrades.id,
      schoolYear: schema.schoolYears.year,
      subjectId: schema.subjects.id,
      subjectName: schema.subjects.name,
      yearLevel: schema.subjects.yearLevel,
      c1Prelim: schema.annualGrades.c1Prelim,
      c1Close: schema.annualGrades.c1Close,
      c2Prelim: schema.annualGrades.c2Prelim,
      c2Intensif1c: schema.annualGrades.c2Intensif1c,
      c2Close: schema.annualGrades.c2Close,
      intensifDic: schema.annualGrades.intensifDic,
      intensifFeb: schema.annualGrades.intensifFeb,
    })
    .from(schema.annualGrades)
    .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.annualGrades.courseSubjectId))
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
    .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.annualGrades.schoolYearId))
    .where(eq(schema.annualGrades.studentId, studentId));

  let synced = 0;

  for (const r of annualRows) {
    const closure = computeAnnualClosure({
      c1Prelim: r.c1Prelim,
      c1Close: r.c1Close,
      c2Prelim: r.c2Prelim,
      c2Intensif1c: r.c2Intensif1c,
      c2Close: r.c2Close,
      intensifDic: r.intensifDic,
      intensifFeb: r.intensifFeb,
      obsC1: null,
      obsC2: null,
    });

    if (closure.status !== "acreditada" || closure.finalGrade === null || closure.finalGrade < 4) {
      continue;
    }

    const subjUpper = r.subjectName.trim().toUpperCase();
    const key = `${r.yearLevel}::${subjUpper}`;
    if (manualKeys.has(key)) continue;

    const isFeb = closure.accreditationInstance === "intensificacion_febrero";
    const approvalMonth = isFeb ? "FEB" : "DIC";
    const approvalYear = isFeb ? r.schoolYear + 1 : r.schoolYear;

    await db
      .insert(schema.libroMatrizEntries)
      .values({
        studentId,
        subjectId: r.subjectId,
        yearLevel: r.yearLevel,
        subjectName: subjUpper,
        finalGrade: String(closure.finalGrade),
        condition: "Regular",
        actaCode: null,
        approvalMonth,
        approvalYear,
        establishment: "EN ESTE ESTABLECIMIENTO",
        sourceType: isFeb || closure.accreditationInstance === "intensificacion_diciembre" ? "intensificacion" : "cursada",
        sourceRefId: r.id,
        manualOverride: false,
        updatedBy: actorUserId ?? null,
      })
      .onConflictDoUpdate({
        target: [
          schema.libroMatrizEntries.studentId,
          schema.libroMatrizEntries.yearLevel,
          schema.libroMatrizEntries.subjectName,
        ],
        set: {
          finalGrade: String(closure.finalGrade),
          approvalMonth,
          approvalYear,
          sourceType: isFeb || closure.accreditationInstance === "intensificacion_diciembre" ? "intensificacion" : "cursada",
          sourceRefId: r.id,
          updatedBy: actorUserId ?? null,
          updatedAt: new Date(),
        },
      });
    synced++;
  }

  // 2. Actas de Mesas Examinadoras (`exam_board_students`)
  // Fase 14 Módulo 2: Solo las calificaciones aprobadas (4 a 10) se vuelcan al Libro Matriz.
  // Si la calificación final del acta es "Ausente" o 1..3, jamás pasa como aprobada al Libro Matriz.
  const examRows = await db
    .select({
      entryId: schema.examBoardStudents.id,
      boardId: schema.examBoards.id,
      period: schema.examBoards.period,
      actaCode: schema.examBoards.actaCode,
      examDate: schema.examBoards.examDate,
      yearLevel: schema.examBoards.yearLevel,
      schoolYear: schema.schoolYears.year,
      subjectId: schema.subjects.id,
      subjectName: schema.subjects.name,
      agostoGrade: schema.examBoardStudents.agostoGrade,
      diciembreGrade: schema.examBoardStudents.diciembreGrade,
      febreroGrade: schema.examBoardStudents.febreroGrade,
      finalGrade: schema.examBoardStudents.finalGrade,
      condition: schema.examBoardStudents.condition,
    })
    .from(schema.examBoardStudents)
    .innerJoin(schema.examBoards, eq(schema.examBoards.id, schema.examBoardStudents.boardId))
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.examBoards.subjectId))
    .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.examBoards.schoolYearId))
    .where(eq(schema.examBoardStudents.studentId, studentId));

  const approvedBoardIds = new Set<string>();

  for (const eb of examRows) {
    const closure = computeExamBoardClosure({
      agostoGrade: eb.agostoGrade,
      diciembreGrade: eb.diciembreGrade,
      febreroGrade: eb.febreroGrade,
    });

    const hasInstanceGrades = Boolean(eb.agostoGrade || eb.diciembreGrade || eb.febreroGrade);
    const numGrade = hasInstanceGrades
      ? (closure.shouldSyncApprovedToLibroMatriz && closure.finalNumeric !== null ? closure.finalNumeric : NaN)
      : eb.condition === "APROBADO" && eb.finalGrade != null
        ? Number(eb.finalGrade)
        : NaN;

    if (Number.isNaN(numGrade) || numGrade < 4) {
      continue;
    }

    approvedBoardIds.add(eb.boardId);

    const subjUpper = eb.subjectName.trim().toUpperCase();
    const key = `${eb.yearLevel}::${subjUpper}`;
    if (manualKeys.has(key)) continue;

    // Determinar mes según qué columna aprobó
    let resolvedPeriod = eb.period;
    if (eb.agostoGrade && /^\d+$/.test(eb.agostoGrade) && Number(eb.agostoGrade) >= 4) resolvedPeriod = "AGOSTO";
    else if (eb.diciembreGrade && /^\d+$/.test(eb.diciembreGrade) && Number(eb.diciembreGrade) >= 4) resolvedPeriod = "DICIEMBRE";
    else if (eb.febreroGrade && /^\d+$/.test(eb.febreroGrade) && Number(eb.febreroGrade) >= 4) resolvedPeriod = "FEBRERO";

    const { month, yearOverride } = monthFromExamDateOrPeriod(eb.examDate, resolvedPeriod);
    const approvalYear = yearOverride ?? (month === "FEB" ? eb.schoolYear + 1 : eb.schoolYear);

    await db
      .insert(schema.libroMatrizEntries)
      .values({
        studentId,
        subjectId: eb.subjectId,
        yearLevel: eb.yearLevel,
        subjectName: subjUpper,
        finalGrade: String(numGrade),
        condition: "Regular",
        actaCode: eb.actaCode ?? null,
        approvalMonth: month,
        approvalYear,
        establishment: "EN ESTE ESTABLECIMIENTO",
        sourceType: "mesa_examen",
        sourceRefId: eb.boardId,
        manualOverride: false,
        updatedBy: actorUserId ?? null,
      })
      .onConflictDoUpdate({
        target: [
          schema.libroMatrizEntries.studentId,
          schema.libroMatrizEntries.yearLevel,
          schema.libroMatrizEntries.subjectName,
        ],
        set: {
          finalGrade: String(numGrade),
          actaCode: eb.actaCode ?? null,
          approvalMonth: month,
          approvalYear,
          sourceType: "mesa_examen",
          sourceRefId: eb.boardId,
          updatedBy: actorUserId ?? null,
          updatedAt: new Date(),
        },
      });
    synced++;
  }

  // Si una entrada previa de mesa_examen pasó a Ausente o desaprobada (1..3), retirarla para que siga pendiente/desaprobada
  for (const ex of existingEntries) {
    if (!ex.manualOverride && ex.sourceType === "mesa_examen" && ex.sourceRefId && !approvedBoardIds.has(ex.sourceRefId)) {
      await db.delete(schema.libroMatrizEntries).where(eq(schema.libroMatrizEntries.id, ex.id));
    }
  }

  return synced;
}

export async function getLibroMatrizPlanCountsByYear(): Promise<Record<number, number>> {
  const db = await getDb();
  const subs = await db
    .select({ yearLevel: schema.subjects.yearLevel })
    .from(schema.subjects)
    .where(inArray(schema.subjects.yearLevel, [1, 2, 3, 4, 5, 6]));
  const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  for (const s of subs) {
    counts[s.yearLevel] = (counts[s.yearLevel] ?? 0) + 1;
  }
  return counts;
}

export async function getStudentLibroMatrizData(studentId: string) {
  const db = await getDb();
  const [student] = await db.select().from(schema.students).where(eq(schema.students.id, studentId)).limit(1);
  if (!student) return null;

  await syncStudentLibroMatriz(studentId);
  const folio = await ensureStudentFolio(studentId);
  const entries = await db
    .select()
    .from(schema.libroMatrizEntries)
    .where(eq(schema.libroMatrizEntries.studentId, studentId))
    .orderBy(asc(schema.libroMatrizEntries.yearLevel), asc(schema.libroMatrizEntries.subjectName));

  const planCountsByYear = await getLibroMatrizPlanCountsByYear();

  return { student, folio, entries, planCountsByYear };
}
