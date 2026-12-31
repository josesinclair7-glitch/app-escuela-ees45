import { NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import ExcelJS from "exceljs";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { canUserManageEdte, EDTE_AUTH_SETTING_KEY, getEdteAuthorizedStaffIds } from "@/lib/edte-auth";
import { generateNextActaCode } from "@/lib/acta-code";
import { validateEdteTrajectory } from "@/lib/grade-math";
import { sortByOfficialSubjectOrder } from "@/lib/subject-order";
import { syncAutoEdteAndCleanExamBoards } from "@/lib/exam-board-rules";
import {
  buildInstitutionalPdfHeader,
  addInstitutionalPdfPagination,
  PRINT_HEAD_STYLES,
  PRINT_TABLE_STYLES,
} from "@/lib/pdf-brand";
import { recordAudit } from "@/lib/audit";
import { and, asc, desc, eq, ilike, inArray, isNull, lte, or } from "drizzle-orm";

const YEAR_WORDS: Record<number, string> = {
  1: "PRIMERO",
  2: "SEGUNDO",
  3: "TERCERO",
  4: "CUARTO",
  5: "QUINTO",
  6: "SEXTO",
};

const STATE_LABELS: Record<string, string> = {
  CURSA: "CURSA",
  PENDIENTE_DEFINICION: "PENDIENTE DE DEFINICIÓN",
  APROBADA: "APROBADA",
  A_INTENSIFICAR: "MESA EXAMINADORA",
  A_RECURSAR: "A RECURSAR",
  A_CURSAR_PRIMERA_VEZ: "A CURSAR POR PRIMERA VEZ",
  SIN_CURSAR: "SIN CURSAR",
};

/**
 * Sincroniza automáticamente al estudiante con las Actas Volantes de Mesas Examinadoras:
 *  - Si adeuda <= 4 materias: incluye automáticamente todas las adeudadas en Actas Volantes.
 *  - Si adeuda >= 5 materias (definición manual EDTE): las marcadas A_INTENSIFICAR van a Actas Volantes,
 *    y las marcadas A_RECURSAR impactan en Planillas de Calificaciones (quitándolas de Actas abiertas).
 */
async function syncStudentExamBoards(params: {
  studentId: string;
  schoolYearId: string;
  schoolYear: number;
  userId: string;
  rows: {
    subjectId: string;
    yearLevel: number;
    owedFromPrevious: boolean;
    edteState: string;
    notes?: string;
  }[];
}) {
  const db = await getDb();

  // Fase 7 Módulo 2: Verificar el año actual de cursada del estudiante
  const [curEnr] = await db
    .select({ yearLevel: schema.sections.yearLevel })
    .from(schema.enrollments)
    .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
    .where(
      and(
        eq(schema.enrollments.studentId, params.studentId),
        eq(schema.enrollments.schoolYearId, params.schoolYearId),
      ),
    )
    .limit(1);
  const studentCurrentYear = curEnr?.yearLevel ?? 1;

  // Bloqueo de actas en 1.° Año + Regla de años anteriores (solo materias con yearLevel < studentCurrentYear)
  const eligibleRows =
    studentCurrentYear <= 1 ? [] : params.rows.filter((r) => r.yearLevel < studentCurrentYear);

  const owedRows = eligibleRows.filter(
    (r) => r.owedFromPrevious || r.edteState === "A_INTENSIFICAR" || r.edteState === "A_RECURSAR",
  );
  const isUpToFour = owedRows.length > 0 && owedRows.length <= 4;

  const examSubjectRows = eligibleRows.filter((r) => {
    if (
      r.edteState === "CURSA" ||
      r.edteState === "APROBADA" ||
      r.edteState === "A_CURSAR_PRIMERA_VEZ" ||
      r.edteState === "SIN_CURSAR"
    ) {
      return false;
    }
    if (r.edteState === "A_RECURSAR") {
      return false;
    }
    if (isUpToFour) {
      return r.owedFromPrevious || r.edteState === "A_INTENSIFICAR";
    }
    return r.edteState === "A_INTENSIFICAR" || r.owedFromPrevious;
  });

  const examSubjectIds = new Set(examSubjectRows.map((r) => r.subjectId));

  // Quitar al estudiante de actas abiertas de este ciclo en materias que ya NO rinde en mesa (ej: A_RECURSAR o APROBADA)
  const existingCycleBoards = await db
    .select({ id: schema.examBoards.id, subjectId: schema.examBoards.subjectId, status: schema.examBoards.status })
    .from(schema.examBoards)
    .where(eq(schema.examBoards.schoolYearId, params.schoolYearId));

  const boardsToRemoveFrom = existingCycleBoards
    .filter((b) => b.status === "abierta" && !examSubjectIds.has(b.subjectId))
    .map((b) => b.id);

  if (boardsToRemoveFrom.length > 0) {
    await db
      .delete(schema.examBoardStudents)
      .where(
        and(
          eq(schema.examBoardStudents.studentId, params.studentId),
          inArray(schema.examBoardStudents.boardId, boardsToRemoveFrom),
          eq(schema.examBoardStudents.condition, "PENDIENTE"),
        ),
      );
  }

  let syncedBoardsCount = 0;

  for (const row of examSubjectRows) {
    // Buscar si ya existen actas abiertas de esta materia en el ciclo; si no, crear el Acta Volante base (DICIEMBRE)
    let subjectBoards = existingCycleBoards.filter((b) => b.subjectId === row.subjectId);

    if (subjectBoards.length === 0) {
      // Buscar un docente titular/asignado de esa materia para preasignar como Profesor/Presidente
      const [teacherAsg] = await db
        .select({ staffId: schema.teachingAssignments.staffId })
        .from(schema.courseSubjects)
        .innerJoin(
          schema.teachingAssignments,
          and(
            eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id),
            eq(schema.teachingAssignments.active, true),
          ),
        )
        .where(
          and(
            eq(schema.courseSubjects.schoolYearId, params.schoolYearId),
            eq(schema.courseSubjects.subjectId, row.subjectId),
          ),
        )
        .limit(1);

      const { actaSequence, actaCode } = await generateNextActaCode(db, {
        schoolYearId: params.schoolYearId,
        cycleYear: params.schoolYear,
        subjectId: row.subjectId,
        yearLevel: row.yearLevel,
      });

      const [createdBoard] = await db
        .insert(schema.examBoards)
        .values({
          schoolYearId: params.schoolYearId,
          period: "DICIEMBRE",
          subjectId: row.subjectId,
          yearLevel: row.yearLevel,
          actaSequence,
          actaCode,
          examDate: `${params.schoolYear}-12-15`,
          examTime: "08:00",
          presidentStaffId: teacherAsg?.staffId ?? null,
          createdBy: params.userId,
        })
        .returning();

      subjectBoards = [{ id: createdBoard.id, subjectId: row.subjectId, status: createdBoard.status }];
      existingCycleBoards.push(subjectBoards[0]);
    }

    for (const b of subjectBoards) {
      await db
        .insert(schema.examBoardStudents)
        .values({
          boardId: b.id,
          studentId: params.studentId,
          initialPendingSaberes: row.notes || null,
          condition: "PENDIENTE",
        })
        .onConflictDoUpdate({
          target: [schema.examBoardStudents.boardId, schema.examBoardStudents.studentId],
          set: {
            initialPendingSaberes: row.notes || undefined,
            updatedAt: new Date(),
          },
        });
      syncedBoardsCount++;
    }
  }

  return syncedBoardsCount;
}

export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "eoe", "docente"]);
    const canManage = await canUserManageEdte(user);
    const db = await getDb();
    const { searchParams } = new URL(req.url);

    const yearParam = searchParams.get("year");
    const sectionFilter = searchParams.get("sectionId") ?? "";
    const dni = (searchParams.get("dni") ?? "").trim();
    const q = (searchParams.get("q") ?? "").trim();
    const studentId = searchParams.get("studentId");
    const format = searchParams.get("format");
    const relevamiento = searchParams.get("relevamiento"); // "pdf" | "xlsx" (Fase 6 Módulo 4)

    const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const targetCycle =
      (yearParam ? cycles.find((c) => c.year === Number(yearParam)) : cycles.find((c) => c.status === "activo")) ??
      cycles[0];

    const authorizedStaffIds = await getEdteAuthorizedStaffIds();
    const allTeachers =
      user.role === "conduccion"
        ? await db.select().from(schema.staff).orderBy(asc(schema.staff.lastName), asc(schema.staff.firstName))
        : [];

    if (!canManage && user.role !== "eoe" && user.role !== "docente") {
      return NextResponse.json({
        canManageEdte: false,
        canEditEdte: false,
        isConduccion: false,
        cycles,
        activeCycle: targetCycle,
        sections: [],
        authorizedStaffIds: [],
        allTeachers: [],
        students: [],
      });
    }

    if (!targetCycle) {
      return NextResponse.json({ canManageEdte: canManage, cycles: [], sections: [], students: [] });
    }

    // Fase 16 Módulo 1: Para estudiantes con <= 4 materias adeudadas de ciclos anteriores, definir automáticamente su trayectoria a "Mesa examinadora"
    const autoSummaries =
      targetCycle.status === "activo"
        ? await syncAutoEdteAndCleanExamBoards({
            schoolYearId: targetCycle.id,
            cycleYear: targetCycle.year,
            actorUserId: user.id,
          })
        : new Map();

    const cycleSections = await db
      .select()
      .from(schema.sections)
      .where(eq(schema.sections.schoolYearId, targetCycle.id))
      .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber));

    // Fase 6 Módulo 4: Descarga de Relevamiento de Materias Adeudadas por Curso (PDF / Excel) con N.° de Acta y Calificación
    if (relevamiento === "pdf" || relevamiento === "xlsx") {
      if (!canManage && user.role !== "eoe") {
        return NextResponse.json({ error: "Sin permisos para descargar relevamiento EDTE" }, { status: 403 });
      }

      const targetSec = sectionFilter ? cycleSections.find((s) => s.id === sectionFilter) ?? null : null;
      const enrConditions = [
        eq(schema.enrollments.schoolYearId, targetCycle.id),
        eq(schema.enrollments.status, "activa"),
        isNull(schema.students.deletedAt),
      ];
      if (sectionFilter) {
        enrConditions.push(eq(schema.enrollments.sectionId, sectionFilter));
      }

      const enrolledStudents = await db
        .select({
          studentId: schema.students.id,
          legajo: schema.students.legajo,
          dni: schema.students.dni,
          lastName: schema.students.lastName,
          firstName: schema.students.firstName,
          sectionId: schema.sections.id,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          shift: schema.sections.shift,
        })
        .from(schema.enrollments)
        .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
        .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
        .where(and(...enrConditions))
        .orderBy(
          asc(schema.sections.yearLevel),
          asc(schema.sections.divisionNumber),
          asc(schema.students.lastName),
          asc(schema.students.firstName),
        );

      const stuIds = enrolledStudents.map((s) => s.studentId);
      const stuMap = new Map(enrolledStudents.map((s) => [s.studentId, s]));

      const allSubjects = await db.select().from(schema.subjects);
      const subjectMap = new Map(allSubjects.map((s) => [s.id, s]));

      const trajDefs = stuIds.length
        ? await db
            .select()
            .from(schema.studentTrajectoryDefinitions)
            .where(
              and(
                eq(schema.studentTrajectoryDefinitions.schoolYearId, targetCycle.id),
                inArray(schema.studentTrajectoryDefinitions.studentId, stuIds),
              ),
            )
        : [];

      const boardRows = stuIds.length
        ? await db
            .select({
              studentId: schema.examBoardStudents.studentId,
              subjectId: schema.examBoards.subjectId,
              actaCode: schema.examBoards.actaCode,
              period: schema.examBoards.period,
              agostoGrade: schema.examBoardStudents.agostoGrade,
              diciembreGrade: schema.examBoardStudents.diciembreGrade,
              febreroGrade: schema.examBoardStudents.febreroGrade,
              finalGrade: schema.examBoardStudents.finalGrade,
              condition: schema.examBoardStudents.condition,
            })
            .from(schema.examBoardStudents)
            .innerJoin(schema.examBoards, eq(schema.examBoards.id, schema.examBoardStudents.boardId))
            .where(
              and(
                eq(schema.examBoards.schoolYearId, targetCycle.id),
                inArray(schema.examBoardStudents.studentId, stuIds),
              ),
            )
        : [];

      const pendingOutcomes = stuIds.length
        ? await db
            .select({
              studentId: schema.subjectOutcomes.studentId,
              subjectId: schema.subjects.id,
              status: schema.subjectOutcomes.status,
              finalGrade: schema.subjectOutcomes.finalGrade,
            })
            .from(schema.subjectOutcomes)
            .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.subjectOutcomes.courseSubjectId))
            .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
            .where(
              and(
                inArray(schema.subjectOutcomes.studentId, stuIds),
                eq(schema.subjectOutcomes.status, "pendiente"),
              ),
            )
        : [];

      interface RelevamientoRow {
        courseLabel: string;
        shift: string;
        studentName: string;
        legajo: string;
        dni: string;
        subjectName: string;
        subjectYear: number;
        edteState: string;
        actaCode: string;
        gradeDisplay: string;
        condition: string;
      }

      const keyMap = new Map<string, RelevamientoRow>();

      const addOrMerge = (params: {
        studentId: string;
        subjectId: string;
        edteState?: string;
        actaCode?: string | null;
        gradeDisplay?: string;
        condition?: string;
      }) => {
        const stu = stuMap.get(params.studentId);
        const sub = subjectMap.get(params.subjectId);
        if (!stu || !sub) return;
        const k = `${params.studentId}::${params.subjectId}`;
        const existing = keyMap.get(k);
        if (!existing) {
          keyMap.set(k, {
            courseLabel: `${stu.yearLevel}° ${stu.divisionLetter}`,
            shift: stu.shift,
            studentName: `${stu.lastName}, ${stu.firstName}`,
            legajo: stu.legajo,
            dni: stu.dni,
            subjectName: sub.name,
            subjectYear: sub.yearLevel,
            edteState: params.edteState ?? "ADEUDADA",
            actaCode: params.actaCode || "Sin acta asignada",
            gradeDisplay: params.gradeDisplay || "Sin calificar",
            condition: params.condition || "PENDIENTE",
          });
        } else {
          if (params.edteState && existing.edteState === "ADEUDADA") existing.edteState = params.edteState;
          if (params.actaCode) {
            existing.actaCode =
              existing.actaCode === "Sin acta asignada"
                ? params.actaCode
                : existing.actaCode.includes(params.actaCode)
                  ? existing.actaCode
                  : `${existing.actaCode} / ${params.actaCode}`;
          }
          if (params.gradeDisplay && params.gradeDisplay !== "Sin calificar") {
            existing.gradeDisplay = params.gradeDisplay;
          }
          if (params.condition && params.condition !== "PENDIENTE") {
            existing.condition = params.condition;
          }
        }
      };

      for (const td of trajDefs) {
        const stu = stuMap.get(td.studentId);
        if (!stu) continue;
        const isOwed = td.owedFromPrevious || td.edteState === "A_INTENSIFICAR" || td.edteState === "A_RECURSAR";
        if (!isOwed) continue;
        addOrMerge({
          studentId: td.studentId,
          subjectId: td.subjectId,
          edteState: STATE_LABELS[td.edteState] ?? td.edteState,
        });
      }

      for (const po of pendingOutcomes) {
        addOrMerge({
          studentId: po.studentId,
          subjectId: po.subjectId,
          edteState: "PENDIENTE",
          gradeDisplay: po.finalGrade != null ? `${po.finalGrade} (Desaprobada)` : "Sin calificar",
        });
      }

      for (const br of boardRows) {
        const rawGrade = br.finalGrade || br.febreroGrade || br.diciembreGrade || br.agostoGrade || "";
        let gradeDisplay = "Sin calificar";
        if (rawGrade) {
          const n = Number(String(rawGrade).replace(",", "."));
          if (Number.isFinite(n)) {
            gradeDisplay = `${rawGrade} (${n >= 4 ? "Aprobada" : "Desaprobada"})`;
          } else {
            gradeDisplay = rawGrade;
          }
        }
        addOrMerge({
          studentId: br.studentId,
          subjectId: br.subjectId,
          actaCode: br.actaCode ?? `Mesa ${br.period}`,
          gradeDisplay,
          condition: br.condition ?? "PENDIENTE",
        });
      }

      const rows = [...keyMap.values()].sort(
        (a, b) =>
          a.courseLabel.localeCompare(b.courseLabel, "es") ||
          a.studentName.localeCompare(b.studentName, "es") ||
          a.subjectYear - b.subjectYear ||
          a.subjectName.localeCompare(b.subjectName, "es"),
      );

      const courseTitle = targetSec
        ? `${targetSec.yearLevel}° ${targetSec.divisionLetter} (Turno ${targetSec.shift})`
        : "Todos los Cursos";
      const fileSlug = targetSec
        ? `${targetSec.yearLevel}${targetSec.divisionLetter}_${targetCycle.year}`
        : `Todos_${targetCycle.year}`;

      if (relevamiento === "xlsx") {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet("Relevamiento Adeudadas");
        ws.addRow([`E.E.S. N° 45 — RELEVAMIENTO DE MATERIAS ADEUDADAS (${courseTitle}) — CICLO ${targetCycle.year}`]);
        ws.addRow([
          "Curso",
          "Estudiante",
          "Legajo",
          "DNI",
          "Materia Adeudada",
          "Año Materia",
          "Estado EDTE",
          "N.° de Acta",
          "Calificación Registrada",
          "Condición",
        ]);
        ws.getRow(2).font = { bold: true };
        for (const r of rows) {
          ws.addRow([
            r.courseLabel,
            r.studentName,
            r.legajo,
            r.dni,
            r.subjectName,
            `${r.subjectYear}°`,
            r.edteState,
            r.actaCode,
            r.gradeDisplay,
            r.condition,
          ]);
        }
        ws.columns.forEach((col) => {
          col.width = 22;
        });
        const buf = Buffer.from(await wb.xlsx.writeBuffer());
        return new NextResponse(buf, {
          status: 200,
          headers: {
            "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": `attachment; filename="Relevamiento_Adeudadas_${fileSlug}.xlsx"`,
          },
        });
      }

      // PDF imprimible blanco de alto contraste con escudo E.E.S. N° 45
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      buildInstitutionalPdfHeader(
        doc,
        `RELEVAMIENTO DE MATERIAS ADEUDADAS — ${courseTitle.toUpperCase()}`,
        `Ciclo Lectivo ${targetCycle.year} · Total de materias adeudadas relevadas: ${rows.length}`,
      );

      autoTable(doc, {
        startY: 34,
        head: [
          [
            "Curso",
            "Estudiante",
            "Legajo / DNI",
            "Materia Adeudada (Año)",
            "Estado EDTE",
            "N.° de Acta",
            "Calificación Registrada",
            "Condición",
          ],
        ],
        body:
          rows.length > 0
            ? rows.map((r) => [
                r.courseLabel,
                r.studentName,
                `${r.legajo} · ${r.dni}`,
                `${r.subjectName} (${r.subjectYear}°)`,
                r.edteState,
                r.actaCode,
                r.gradeDisplay,
                r.condition,
              ])
            : [["—", "No se registran estudiantes con materias adeudadas en este curso.", "", "", "", "", "", ""]],
        headStyles: PRINT_HEAD_STYLES,
        styles: { ...PRINT_TABLE_STYLES, fontSize: 8 },
      });

      addInstitutionalPdfPagination(doc);
      const pdfBytes = Buffer.from(doc.output("arraybuffer"));
      return new NextResponse(pdfBytes, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="Relevamiento_Adeudadas_${fileSlug}.pdf"`,
        },
      });
    }

    // Detalle editable de trayectoria de un estudiante específico
    if (studentId) {
      const [stu] = await db.select().from(schema.students).where(eq(schema.students.id, studentId)).limit(1);
      if (!stu) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

      const [enr] = await db
        .select({
          sectionId: schema.sections.id,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          shift: schema.sections.shift,
        })
        .from(schema.enrollments)
        .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
        .where(and(eq(schema.enrollments.studentId, studentId), eq(schema.enrollments.schoolYearId, targetCycle.id)))
        .limit(1);

      const currentLevel = enr?.yearLevel ?? 6;

      // Fase 7 Módulo 2: Verificar si un alumno de 1.° Año estuvo matriculado en 1.° Año en un ciclo lectivo anterior (recursante)
      let isFirstYearRepeater = false;
      if (currentLevel === 1) {
        const priorFirstYearEnrs = await db
          .select({ id: schema.enrollments.id, year: schema.schoolYears.year })
          .from(schema.enrollments)
          .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
          .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.enrollments.schoolYearId))
          .where(
            and(
              eq(schema.enrollments.studentId, studentId),
              eq(schema.sections.yearLevel, 1),
            ),
          );
        isFirstYearRepeater = priorFirstYearEnrs.some((e) => e.year < targetCycle.year);
      }

      const rawPlanSubjects = await db
        .select()
        .from(schema.subjects)
        .where(lte(schema.subjects.yearLevel, currentLevel))
        .orderBy(asc(schema.subjects.yearLevel), asc(schema.subjects.name));

      const planSubjects = sortByOfficialSubjectOrder(
        rawPlanSubjects,
        (s) => s.name,
        (s) => s.yearLevel,
        (s) => s.code,
      );

      const savedDefs = await db
        .select()
        .from(schema.studentTrajectoryDefinitions)
        .where(
          and(
            eq(schema.studentTrajectoryDefinitions.schoolYearId, targetCycle.id),
            eq(schema.studentTrajectoryDefinitions.studentId, studentId),
          ),
        );
      const defMap = new Map(savedDefs.map((d) => [d.subjectId, d]));

      const availableCourseSubjects = await db
        .select({
          courseSubjectId: schema.courseSubjects.id,
          subjectId: schema.courseSubjects.subjectId,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          shift: schema.sections.shift,
        })
        .from(schema.courseSubjects)
        .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
        .where(eq(schema.courseSubjects.schoolYearId, targetCycle.id));

      // Correcciones 10 Punto 5: Consultar historial acumulado de materias APROBADAS en ciclos anteriores (Libro Matriz / Outcomes)
      // para ocultar y bloquear cualquier materia que ya figure como Aprobada en algún ciclo lectivo anterior.
      const [approvedLm, approvedOutcomes] = await Promise.all([
        db
          .select({
            subjectId: schema.libroMatrizEntries.subjectId,
            yearLevel: schema.libroMatrizEntries.yearLevel,
            subjectName: schema.libroMatrizEntries.subjectName,
            approvalYear: schema.libroMatrizEntries.approvalYear,
          })
          .from(schema.libroMatrizEntries)
          .where(eq(schema.libroMatrizEntries.studentId, studentId)),
        db
          .select({
            subjectId: schema.subjectOutcomes.subjectId,
            schoolYearId: schema.subjectOutcomes.schoolYearId,
          })
          .from(schema.subjectOutcomes)
          .where(
            and(
              eq(schema.subjectOutcomes.studentId, studentId),
              eq(schema.subjectOutcomes.status, "acreditada"),
            ),
          ),
      ]);

      const approvedPriorSubjectIds = new Set<string>();
      const approvedPriorNameKeys = new Set<string>();
      for (const lm of approvedLm) {
        if (lm.approvalYear < targetCycle.year) {
          if (lm.subjectId) approvedPriorSubjectIds.add(lm.subjectId);
          approvedPriorNameKeys.add(`${lm.yearLevel}::${lm.subjectName.trim().toUpperCase()}`);
        }
      }
      for (const oc of approvedOutcomes) {
        if (oc.schoolYearId !== targetCycle.id) {
          approvedPriorSubjectIds.add(oc.subjectId);
        }
      }

      const filteredPlanSubjects = planSubjects.filter((subj) => {
        if (subj.yearLevel >= currentLevel) return true;
        if (approvedPriorSubjectIds.has(subj.id)) return false;
        if (approvedPriorNameKeys.has(`${subj.yearLevel}::${subj.name.trim().toUpperCase()}`)) return false;
        return true;
      });
      const approvedHiddenCount = planSubjects.length - filteredPlanSubjects.length;

      const isCompletaCarrera = stu.status === "completa_carrera";

      const rows = filteredPlanSubjects.map((subj) => {
        const saved = defMap.get(subj.id);
        const isCurrentYear = subj.yearLevel === currentLevel && !isCompletaCarrera;
        // Fase 15 Módulo 4: Materias del año actual -> "CURSA"; materias de años anteriores sin registro de deuda -> por defecto "APROBADA" (salvo Completa Carrera)
        const defaultState = isCurrentYear ? "CURSA" : isCompletaCarrera ? "PENDIENTE_DEFINICION" : "APROBADA";
        const edteState = saved?.edteState ?? defaultState;
        const owedFromPrevious =
          saved?.owedFromPrevious ??
          (!isCurrentYear &&
            (edteState === "PENDIENTE_DEFINICION" ||
              edteState === "A_INTENSIFICAR" ||
              edteState === "A_RECURSAR"));

        const recurseOptions = availableCourseSubjects
          .filter((cs) => cs.subjectId === subj.id)
          .map((cs) => ({
            courseSubjectId: cs.courseSubjectId,
            label: `${cs.yearLevel}° ${cs.divisionLetter} (${cs.shift})`,
          }));

        return {
          subjectId: subj.id,
          yearLevel: subj.yearLevel,
          yearWord: YEAR_WORDS[subj.yearLevel] ?? `${subj.yearLevel}°`,
          subjectName: subj.name,
          owedFromPrevious,
          edteState,
          recurseCourseSubjectId: saved?.recurseCourseSubjectId ?? recurseOptions[0]?.courseSubjectId ?? null,
          recurseOptions,
          notes: saved?.notes ?? "",
        };
      });

      if (format === "pdf") {
        const doc = new jsPDF();
        buildInstitutionalPdfHeader(
          doc,
          "DEFINICIÓN DE TRAYECTORIA EDUCATIVA (EDTE — RES. 1650/24)",
          `Estudiante: ${stu.lastName}, ${stu.firstName} · DNI ${stu.dni} · Ciclo ${targetCycle.year}`,
        );
        doc.setFontSize(9.5);
        doc.setFont("helvetica", "bold");
        doc.text(
          `Curso Actual: ${enr ? `${enr.yearLevel}° ${enr.divisionLetter} (Turno ${enr.shift})` : "-"}   |   Legajo: ${stu.legajo}`,
          14,
          38,
        );
        autoTable(doc, {
          startY: 43,
          theme: "grid",
          head: [["Año de Estudio", "Materia", "Adeuda Ciclo Ant.", "Estado / Definición EDTE", "Saberes Pendientes"]],
          body: rows.map((r) => [
            r.yearWord,
            r.subjectName,
            r.owedFromPrevious ? "SÍ" : "NO",
            STATE_LABELS[r.edteState] ?? r.edteState,
            r.notes || "",
          ]),
          styles: { ...PRINT_TABLE_STYLES, fontSize: 8 },
          headStyles: PRINT_HEAD_STYLES,
        });
        addInstitutionalPdfPagination(doc);
        return new NextResponse(Buffer.from(doc.output("arraybuffer")), {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="trayectoria_edte_${stu.dni}_${targetCycle.year}.pdf"`,
          },
        });
      }

      return NextResponse.json({
        student: stu,
        enrollment: enr ?? null,
        cycle: targetCycle,
        rows,
        canEdit: canManage,
      });
    }

    // Fase 2 Punto 4a: Listado completo de estudiantes agrupables y filtrables por curso
    const conds = [isNull(schema.students.deletedAt)];
    if (sectionFilter) conds.push(eq(schema.sections.id, sectionFilter));
    if (dni) conds.push(ilike(schema.students.dni, `%${dni}%`));
    if (q) {
      const p = `%${q}%`;
      conds.push(
        or(
          ilike(schema.students.lastName, p),
          ilike(schema.students.firstName, p),
          ilike(schema.students.legajo, p),
        )!,
      );
    }

    const stuRows = await db
      .select({
        id: schema.students.id,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
        hasInclusionProject: schema.students.hasInclusionProject,
        sectionId: schema.sections.id,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        divisionNumber: schema.sections.divisionNumber,
        shift: schema.sections.shift,
      })
      .from(schema.students)
      .innerJoin(
        schema.enrollments,
        and(
          eq(schema.enrollments.studentId, schema.students.id),
          eq(schema.enrollments.schoolYearId, targetCycle.id),
          eq(schema.enrollments.status, "activa"),
        ),
      )
      .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
      .where(and(...conds))
      .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber), asc(schema.students.lastName));

    const allDefs = await db
      .select()
      .from(schema.studentTrajectoryDefinitions)
      .where(eq(schema.studentTrajectoryDefinitions.schoolYearId, targetCycle.id));

    const studentsWithCounts = stuRows.map((s) => {
      const sDefs = allDefs.filter((d) => d.studentId === s.id);
      const autoSum = autoSummaries.get(s.id);
      const owedCount = autoSum ? autoSum.owedCount : sDefs.filter((d) => d.owedFromPrevious).length;
      const recurseCount = sDefs.filter((d) => d.edteState === "A_RECURSAR").length;
      const intensifyCount = sDefs.filter((d) => d.edteState === "A_INTENSIFICAR").length;
      return {
        ...s,
        owedCount,
        recurseCount,
        intensifyCount,
        autoDefined: owedCount >= 1 && owedCount <= 4,
        requiresManualEdte: owedCount >= 5,
      };
    });

    return NextResponse.json({
      canManageEdte: canManage && user.role !== "docente",
      canEditEdte: canManage && user.role !== "docente",
      isConduccion: user.role === "conduccion",
      cycles,
      activeCycle: targetCycle,
      sections: cycleSections,
      authorizedStaffIds,
      allTeachers,
      students: studentsWithCounts,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    // Fase 13 Módulo 2: Docentes tienen acceso exclusivamente en modo solo lectura en EDTE
    const user = await requireUser(["conduccion", "preceptor"]);
    const body = await req.json();
    const db = await getDb();

    if (body.kind === "authorize_teachers") {
      if (user.role !== "conduccion") {
        return NextResponse.json({ error: "Solo Conducción puede habilitar docentes al EDTE" }, { status: 403 });
      }
      const staffIds: string[] = Array.isArray(body.staffIds) ? body.staffIds.map(String) : [];
      await db
        .insert(schema.settings)
        .values({ key: EDTE_AUTH_SETTING_KEY, value: staffIds, updatedBy: user.id })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: staffIds, updatedBy: user.id, updatedAt: new Date() },
        });

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "edte.authorize_teachers",
        entity: "settings",
        entityId: EDTE_AUTH_SETTING_KEY,
        after: { staffIds },
      });

      return NextResponse.json({ ok: true, authorizedStaffIds: staffIds });
    }

    if (!(await canUserManageEdte(user))) {
      return NextResponse.json({ error: "No tiene habilitación para editar trayectorias EDTE" }, { status: 403 });
    }

    if (body.kind === "reset_trajectory") {
      const { studentId, schoolYearId } = body;
      if (!studentId || !schoolYearId) {
        return NextResponse.json({ error: "studentId y schoolYearId requeridos" }, { status: 400 });
      }
      await db
        .delete(schema.studentTrajectoryDefinitions)
        .where(
          and(
            eq(schema.studentTrajectoryDefinitions.studentId, studentId),
            eq(schema.studentTrajectoryDefinitions.schoolYearId, schoolYearId),
          ),
        );
      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "edte.trajectory.reset",
        entity: "student_trajectory_definitions",
        entityId: studentId,
      });
      return NextResponse.json({ ok: true });
    }

    // Guardar trayectoria y sincronizar automáticamente hacia Actas Volantes y Planillas de Calificaciones
    if (body.kind === "save_trajectory") {
      const { studentId, schoolYearId, rows } = body as {
        studentId: string;
        schoolYearId: string;
        rows: {
          subjectId: string;
          yearLevel: number;
          owedFromPrevious: boolean;
          edteState: string;
          recurseCourseSubjectId?: string | null;
          notes?: string;
        }[];
      };
      if (!studentId || !schoolYearId || !Array.isArray(rows)) {
        return NextResponse.json({ error: "Datos incompletos" }, { status: 400 });
      }

      const [cycleRow] = await db
        .select()
        .from(schema.schoolYears)
        .where(eq(schema.schoolYears.id, schoolYearId))
        .limit(1);

      const [stuRow] = await db
        .select({ status: schema.students.status })
        .from(schema.students)
        .where(eq(schema.students.id, studentId))
        .limit(1);
      const [enrRow] = await db
        .select({ yearLevel: schema.sections.yearLevel })
        .from(schema.enrollments)
        .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
        .where(
          and(
            eq(schema.enrollments.studentId, studentId),
            eq(schema.enrollments.schoolYearId, schoolYearId),
          ),
        )
        .limit(1);

      const studentCurrentYearLevel = enrRow?.yearLevel ?? 6;
      const isCompletaCarrera = stuRow?.status === "completa_carrera";

      const subjNames = await db
        .select({ id: schema.subjects.id, name: schema.subjects.name })
        .from(schema.subjects);
      const subjNameMap = new Map(subjNames.map((s) => [s.id, s.name]));

      const owedTotal = rows.filter(
        (r) => r.owedFromPrevious || r.edteState === "A_INTENSIFICAR" || r.edteState === "A_RECURSAR",
      ).length;

      // Si adeuda 4 o menos, toda materia de años anteriores marcada como adeudada (y no recursada explícitamente) pasa automáticamente a Mesa examinadora
      const normalizedRows = rows.map((r) => {
        if (
          owedTotal > 0 &&
          owedTotal <= 4 &&
          r.owedFromPrevious &&
          r.yearLevel < studentCurrentYearLevel &&
          r.edteState === "APROBADA"
        ) {
          return { ...r, edteState: "A_INTENSIFICAR" };
        }
        return r;
      });

      // Fase 15 Módulo 3: Validar las 4 reglas obligatorias antes de guardar
      const validation = validateEdteTrajectory({
        rows: normalizedRows.map((r) => ({
          subjectId: r.subjectId,
          subjectName: subjNameMap.get(r.subjectId) ?? r.subjectId,
          yearLevel: r.yearLevel,
          owedFromPrevious: r.owedFromPrevious,
          edteState: r.edteState,
        })),
        studentCurrentYearLevel,
        isCompletaCarrera,
      });

      if (!validation.valid) {
        return NextResponse.json(
          {
            error: validation.warnings.join(" · "),
            warnings: validation.warnings,
          },
          { status: 400 },
        );
      }

      for (const r of normalizedRows) {
        const recurseId = r.edteState === "A_RECURSAR" ? r.recurseCourseSubjectId || null : null;
        await db
          .insert(schema.studentTrajectoryDefinitions)
          .values({
            schoolYearId,
            studentId,
            subjectId: r.subjectId,
            yearLevel: r.yearLevel,
            owedFromPrevious: Boolean(r.owedFromPrevious),
            edteState: r.edteState,
            recurseCourseSubjectId: recurseId,
            notes: r.notes ?? null,
            updatedBy: user.id,
          })
          .onConflictDoUpdate({
            target: [
              schema.studentTrajectoryDefinitions.schoolYearId,
              schema.studentTrajectoryDefinitions.studentId,
              schema.studentTrajectoryDefinitions.subjectId,
            ],
            set: {
              owedFromPrevious: Boolean(r.owedFromPrevious),
              edteState: r.edteState,
              recurseCourseSubjectId: recurseId,
              notes: r.notes ?? null,
              updatedBy: user.id,
              updatedAt: new Date(),
            },
          });

        if (r.owedFromPrevious || r.edteState === "A_INTENSIFICAR" || r.edteState === "A_RECURSAR") {
          await db
            .insert(schema.subjectOutcomes)
            .values({
              studentId,
              subjectId: r.subjectId,
              schoolYearId,
              courseSubjectId: recurseId,
              status: "pendiente",
              notes: r.notes || `EDTE: ${r.edteState}`,
              recordedBy: user.id,
            })
            .onConflictDoUpdate({
              target: [
                schema.subjectOutcomes.studentId,
                schema.subjectOutcomes.subjectId,
                schema.subjectOutcomes.schoolYearId,
              ],
              set: {
                status: "pendiente",
                courseSubjectId: recurseId,
                notes: r.notes || `EDTE: ${r.edteState}`,
                recordedBy: user.id,
                updatedAt: new Date(),
              },
            });
        } else if (r.edteState === "APROBADA") {
          await db
            .insert(schema.subjectOutcomes)
            .values({
              studentId,
              subjectId: r.subjectId,
              schoolYearId,
              status: "acreditada",
              recordedBy: user.id,
            })
            .onConflictDoUpdate({
              target: [
                schema.subjectOutcomes.studentId,
                schema.subjectOutcomes.subjectId,
                schema.subjectOutcomes.schoolYearId,
              ],
              set: {
                status: "acreditada",
                recordedBy: user.id,
                updatedAt: new Date(),
              },
            });
        }
      }

      // Fase 2 Punto 4b: Sincronizar automáticamente en Actas Volantes de Mesas Examinadoras
      const syncedBoards = await syncStudentExamBoards({
        studentId,
        schoolYearId,
        schoolYear: cycleRow?.year ?? 2026,
        userId: user.id,
        rows: normalizedRows,
      });

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "edte.trajectory.save",
        entity: "student_trajectory_definitions",
        entityId: studentId,
        after: {
          owedCount: owedTotal,
          recurseCount: normalizedRows.filter((r) => r.edteState === "A_RECURSAR").length,
          syncedExamBoards: syncedBoards,
        },
      });

      return NextResponse.json({
        ok: true,
        saved: normalizedRows.length,
        syncedExamBoards: syncedBoards,
        owedTotal,
      });
    }

    return NextResponse.json({ error: "Operación no reconocida" }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}
