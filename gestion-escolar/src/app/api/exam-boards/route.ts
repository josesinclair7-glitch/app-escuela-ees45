import { NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { getDb, schema } from "@/db";
import {
  HttpError,
  requireUser,
  handleApiError,
  getTeacherCourseSubjectIds,
  canTeacherEditApp,
  assertTeacherCanEdit,
} from "@/lib/rbac";
import { canUserManageEdte } from "@/lib/edte-auth";
import { ensureThreeMesaPeriods, getMesaPeriodsConfig } from "@/lib/annual-grades";
import { computeExamBoardClosure } from "@/lib/grade-math";
import { getShieldDataUri } from "@/lib/pdf-brand";
import { generateNextActaCode, ensureActaCodesForExistingBoards } from "@/lib/acta-code";
import { syncStudentLibroMatriz } from "@/lib/libro-matriz";
import { syncAutoEdteAndCleanExamBoards, getStrictExamBoardCandidatesForSubject } from "@/lib/exam-board-rules";
import { recordAudit } from "@/lib/audit";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";

interface ActaVolanteStudentRow {
  fullName: string;
  courseSectionShift: string;
  initialSaberes: string;
  agosto: string;
  diciembre: string;
  febrero: string;
  finalGrade: string;
  finalSaberes: string;
}

function renderActaVolanteOfficialPage(
  doc: jsPDF,
  opts: {
    cycleYear: number;
    subjectName: string;
    professorName: string;
    yearLevel: number;
    sectionLabel: string;
    shiftLabel: string;
    preceptorName: string;
    periodTitle?: string;
    actaCode?: string | null;
    students: ActaVolanteStudentRow[];
  },
  addPageFirst: boolean,
) {
  if (addPageFirst) doc.addPage();
  const pageWidth = doc.internal.pageSize.getWidth();

  const shield = getShieldDataUri();
  if (shield) {
    try {
      doc.addImage(shield, "JPEG", 12, 8, 16, 20);
    } catch {
      // ignore
    }
  }

  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(13.5);
  doc.text("ESCUELA DE EDUCACIÓN SECUNDARIA N° 45", pageWidth / 2, 14, { align: "center" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`PLANILLA DE CALIFICACIONES ${opts.cycleYear}`, pageWidth / 2, 20.5, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(12);
  doc.text("MESAS EXAMINADORAS", pageWidth / 2, 26.5, { align: "center" });

  if (opts.actaCode) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(`ACTA N°: ${opts.actaCode}`, pageWidth - 12, 14, { align: "right" });
  }

  doc.setFontSize(8.8);
  doc.setFont("helvetica", "bold");
  doc.text("MATERIA: ", 12, 34.5);
  doc.setFont("helvetica", "normal");
  doc.text(opts.subjectName, 30, 34.5);

  doc.setFont("helvetica", "bold");
  doc.text("PROFESOR/A: ", 105, 34.5);
  doc.setFont("helvetica", "normal");
  doc.text(opts.professorName, 130, 34.5);

  doc.setFont("helvetica", "bold");
  doc.text("AÑO: ", 12, 41);
  doc.setFont("helvetica", "normal");
  doc.text(`${opts.yearLevel}°`, 23, 41);

  doc.setFont("helvetica", "bold");
  doc.text("SECCIÓN: ", 42, 41);
  doc.setFont("helvetica", "normal");
  doc.text(opts.sectionLabel, 60, 41);

  doc.setFont("helvetica", "bold");
  doc.text("TURNO: ", 82, 41);
  doc.setFont("helvetica", "normal");
  doc.text(opts.shiftLabel, 97, 41);

  doc.setFont("helvetica", "bold");
  doc.text("PRECEPTOR/A: ", 130, 41);
  doc.setFont("helvetica", "normal");
  doc.text(opts.preceptorName, 157, 41);

  const totalRows = Math.max(28, opts.students.length);
  const bodyRows: string[][] = [];
  for (let i = 0; i < totalRows; i++) {
    const st = opts.students[i];
    bodyRows.push([
      String(i + 1),
      st?.fullName ?? "",
      st?.courseSectionShift ?? "",
      st?.initialSaberes ?? "",
      st?.agosto ?? "",
      st?.diciembre ?? "",
      st?.febrero ?? "",
      st?.finalGrade ?? "",
      st?.finalSaberes ?? "",
    ]);
  }

  autoTable(doc, {
    startY: 45,
    margin: { left: 10, right: 10 },
    theme: "grid",
    head: [
      [
        { content: "N°", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
        { content: "APELLIDO/S Y NOMBRE/S", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
        { content: "AÑO/\nSECCIÓN/\nTURNO", rowSpan: 2, styles: { halign: "center", valign: "middle", fontSize: 6.2 } },
        {
          content: "SABERES PENDIENTES AL\nINICIO DEL CICLO LECTIVO",
          rowSpan: 2,
          styles: { halign: "center", valign: "middle", fontSize: 6.5 },
        },
        { content: opts.periodTitle ?? "PERÍODOS DE EXAMEN", colSpan: 3, styles: { halign: "center", fontSize: 6.8 } },
        {
          content: "CALIF.\nFINAL",
          rowSpan: 2,
          styles: { halign: "center", valign: "middle", fontSize: 6.5 },
        },
        {
          content: "SABERES PENDIENTES AL\nFINALIZAR EL CICLO LECTIVO",
          rowSpan: 2,
          styles: { halign: "center", valign: "middle", fontSize: 6.5 },
        },
      ],
      [
        { content: "AGOSTO", styles: { halign: "center", fontSize: 6.3 } },
        { content: "DICIEMBRE", styles: { halign: "center", fontSize: 6.3 } },
        { content: "FEBRERO", styles: { halign: "center", fontSize: 6.3 } },
      ],
    ],
    body: bodyRows,
    styles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.3,
      fontSize: 7.4,
      cellPadding: 1.35,
      minCellHeight: 7.1,
      valign: "middle",
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: "bold",
      lineColor: [0, 0, 0],
      lineWidth: 0.45,
    },
    columnStyles: {
      0: { cellWidth: 8, halign: "center" },
      1: { cellWidth: 50 },
      2: { cellWidth: 16, halign: "center", fontSize: 6.8 },
      3: { cellWidth: 34, fontSize: 6.8 },
      4: { cellWidth: 15, halign: "center" },
      5: { cellWidth: 16, halign: "center" },
      6: { cellWidth: 15, halign: "center" },
      7: { cellWidth: 14, halign: "center", fontStyle: "bold" },
      8: { cellWidth: 22, fontSize: 6.8 },
    },
  });
}

async function getPendingCandidateStudentIdsForSubject(subjectId: string, schoolYearId?: string) {
  const db = await getDb();

  // Fase 7 Módulo 2: Obtener el año curricular de la materia para validar que SOLO se incluyan alumnos de años SUPERIORES
  // (materias adeudadas de ciclos lectivos anteriores) y NUNCA alumnos de 1.° Año.
  const [subj] = await db
    .select({ id: schema.subjects.id, yearLevel: schema.subjects.yearLevel })
    .from(schema.subjects)
    .where(eq(schema.subjects.id, subjectId))
    .limit(1);
  if (!subj) return [];

  const pendingDefs = await db
    .select({
      studentId: schema.studentTrajectoryDefinitions.studentId,
      edteState: schema.studentTrajectoryDefinitions.edteState,
      owedFromPrevious: schema.studentTrajectoryDefinitions.owedFromPrevious,
    })
    .from(schema.studentTrajectoryDefinitions)
    .where(
      and(
        eq(schema.studentTrajectoryDefinitions.subjectId, subjectId),
        schoolYearId ? eq(schema.studentTrajectoryDefinitions.schoolYearId, schoolYearId) : undefined,
      ),
    );

  const excludedByEdte = new Set(
    pendingDefs
      .filter((d) => d.edteState === "A_RECURSAR" || d.edteState === "APROBADA")
      .map((d) => d.studentId),
  );

  const fromEdte = pendingDefs
    .filter((d) => (d.owedFromPrevious || d.edteState === "A_INTENSIFICAR") && !excludedByEdte.has(d.studentId))
    .map((d) => d.studentId);

  const pendingOutcomes = await db
    .select({ studentId: schema.subjectOutcomes.studentId })
    .from(schema.subjectOutcomes)
    .where(and(eq(schema.subjectOutcomes.subjectId, subjectId), eq(schema.subjectOutcomes.status, "pendiente")));

  const fromOutcomes = pendingOutcomes
    .map((o) => o.studentId)
    .filter((sid) => !excludedByEdte.has(sid));

  const rawCandidates = [...new Set([...fromEdte, ...fromOutcomes])];
  if (rawCandidates.length === 0) return [];

  // Verificar el año actual de cursada de cada candidato en el ciclo lectivo activo:
  // 1) Bloqueo de actas en 1.° Año (ningún estudiante de 1.° Año puede figurar en actas de pendientes)
  // 2) Regla de años anteriores: solo materias con subj.yearLevel < studentCurrentYearLevel
  const activeEnrs = await db
    .select({
      studentId: schema.enrollments.studentId,
      yearLevel: schema.sections.yearLevel,
    })
    .from(schema.enrollments)
    .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
    .where(
      and(
        inArray(schema.enrollments.studentId, rawCandidates),
        eq(schema.enrollments.status, "activa"),
        schoolYearId ? eq(schema.enrollments.schoolYearId, schoolYearId) : undefined,
      ),
    );
  const currentYearByStu = new Map(activeEnrs.map((e) => [e.studentId, e.yearLevel]));

  return rawCandidates.filter((sid) => {
    const curYr = currentYearByStu.get(sid);
    if (curYr === undefined) return false;
    if (curYr <= 1) return false; // Bloqueo estricto 1.° Año
    return subj.yearLevel < curYr; // Solo materias de años anteriores
  });
}

/**
 * Fase 3 Punto 1 + Fase 16 Módulo 2:
 * Garantiza que todo Docente tenga acceso automático a las Mesas Examinadoras de sus materias asignadas,
 * incluyendo ESTRICTAMENTE a los estudiantes que adeudan la materia de ciclos anteriores (Condición 1 o 2)
 * o fueron agregados manualmente (Condición 3), JAMÁS estudiantes que cursan ese mismo año activo.
 */
async function ensureTeacherAssignedBoardsAndStudents(
  activeCycle: { id: string; year: number },
  teacherCsIds: string[],
  staffId: string | null,
  userId: string,
) {
  if (!teacherCsIds.length) return [];
  const db = await getDb();

  const myCourseSubs = await db
    .select({
      csId: schema.courseSubjects.id,
      subjectId: schema.subjects.id,
      subjectName: schema.subjects.name,
      yearLevel: schema.subjects.yearLevel,
      sectionId: schema.courseSubjects.sectionId,
    })
    .from(schema.courseSubjects)
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
    .where(inArray(schema.courseSubjects.id, teacherCsIds));

  const mySubjectIds = [...new Set(myCourseSubs.map((c) => c.subjectId))];
  if (!mySubjectIds.length) return [];

  const summaries = await syncAutoEdteAndCleanExamBoards({
    schoolYearId: activeCycle.id,
    cycleYear: activeCycle.year,
    actorUserId: userId,
  });

  const existingBoards = await db
    .select()
    .from(schema.examBoards)
    .where(
      and(
        eq(schema.examBoards.schoolYearId, activeCycle.id),
        inArray(schema.examBoards.subjectId, mySubjectIds),
      ),
    );

  for (const subjId of mySubjectIds) {
    const csForThisSubj = myCourseSubs.filter((c) => c.subjectId === subjId);
    const meta = csForThisSubj[0];
    let subjBoards = existingBoards.filter((b) => b.subjectId === subjId);

    const candidateStudentIds: string[] = [];
    for (const sum of summaries.values()) {
      if (sum.eligibleExamSubjectIds.has(subjId)) {
        candidateStudentIds.push(sum.studentId);
      }
    }

    // Solo autogenerar mesa si existen candidatos válidos de años anteriores (nunca con alumnos del año activo)
    if (subjBoards.length === 0 && candidateStudentIds.length > 0) {
      const { actaSequence, actaCode } = await generateNextActaCode(db, {
        schoolYearId: activeCycle.id,
        cycleYear: activeCycle.year,
        subjectId: subjId,
        yearLevel: meta.yearLevel,
      });
      const [created] = await db
        .insert(schema.examBoards)
        .values({
          schoolYearId: activeCycle.id,
          period: "DICIEMBRE",
          subjectId: subjId,
          yearLevel: meta.yearLevel,
          actaSequence,
          actaCode,
          examDate: `${activeCycle.year}-12-15`,
          examTime: "08:00",
          presidentStaffId: staffId,
          createdBy: userId,
        })
        .returning();
      subjBoards = [created];
      existingBoards.push(created);
    } else if (staffId) {
      for (const b of subjBoards) {
        if (!b.presidentStaffId) {
          await db
            .update(schema.examBoards)
            .set({ presidentStaffId: staffId })
            .where(eq(schema.examBoards.id, b.id));
          b.presidentStaffId = staffId;
        }
      }
    }

    for (const b of subjBoards) {
      if (b.status !== "abierta") continue;
      for (const sid of candidateStudentIds) {
        await db
          .insert(schema.examBoardStudents)
          .values({ boardId: b.id, studentId: sid, condition: "PENDIENTE", isManual: false })
          .onConflictDoNothing();
      }
    }
  }

  return mySubjectIds;
}

async function canTeacherAccessBoard(
  user: { role: string; staffId: string | null },
  board: {
    subjectId: string;
    presidentStaffId: string | null;
    vocal1StaffId: string | null;
    vocal2StaffId: string | null;
  },
  teacherSubjectIds: string[],
): Promise<boolean> {
  if (user.role === "conduccion") return true;
  if (user.role !== "docente") return false;
  if (user.staffId && [board.presidentStaffId, board.vocal1StaffId, board.vocal2StaffId].includes(user.staffId)) {
    return true;
  }
  const hasAssignedTribunal = Boolean(board.presidentStaffId || board.vocal1StaffId || board.vocal2StaffId);
  if (!hasAssignedTribunal && teacherSubjectIds.includes(board.subjectId)) {
    return true;
  }
  return false;
}

export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "eoe", "docente"]);
    const canManage = await canUserManageEdte(user);
    const db = await getDb();
    const { searchParams } = new URL(req.url);

    const period = searchParams.get("period") ?? "";
    const suggestSubjectId = searchParams.get("suggestSubjectId");
    const pdfBoardId = searchParams.get("pdfBoardId");
    const pdfAll = searchParams.get("pdfAll") === "true";

    // Fase 5 Módulo 2: Bloqueo estricto de descarga PDF de actas (únicamente Conducción y Preceptores)
    const canDownloadPdf = user.role === "conduccion" || user.role === "preceptor";
    if ((pdfBoardId || pdfAll) && !canDownloadPdf) {
      return NextResponse.json(
        { error: "La descarga de actas en formato PDF está restringida exclusivamente a Conducción y Preceptores." },
        { status: 403 },
      );
    }

    await ensureActaCodesForExistingBoards();

    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);

    // Fase 16 Módulos 1 y 2: Automatizar EDTE (<= 4) y depurar estudiantes inválidos del ciclo activo en Actas Volantes
    if (activeCycle && user.role !== "docente") {
      await syncAutoEdteAndCleanExamBoards({
        schoolYearId: activeCycle.id,
        cycleYear: activeCycle.year,
        actorUserId: user.id,
      });
    }

    // Si es Docente: sincronizar automáticamente sus mesas asignadas y sus estudiantes sin requerir habilitación de Conducción
    let teacherSubjectIds: string[] = [];
    if (user.role === "docente" && activeCycle) {
      const teacherCsIds = await getTeacherCourseSubjectIds(user);
      teacherSubjectIds = await ensureTeacherAssignedBoardsAndStudents(
        activeCycle,
        teacherCsIds,
        user.staffId,
        user.id,
      );
    }

    // 1. Sugerir estudiantes con esa materia pendiente al crear manualmente un acta
    if (suggestSubjectId && canManage) {
      if (suggestSubjectId === "TODAS" || !activeCycle) {
        return NextResponse.json({ suggested: [] });
      }
      const ids = await getStrictExamBoardCandidatesForSubject(suggestSubjectId, activeCycle, user.id);
      const suggested = ids.length
        ? await db
            .select({
              id: schema.students.id,
              legajo: schema.students.legajo,
              lastName: schema.students.lastName,
              firstName: schema.students.firstName,
              dni: schema.students.dni,
              hasInclusionProject: schema.students.hasInclusionProject,
            })
            .from(schema.students)
            .where(and(inArray(schema.students.id, ids), isNull(schema.students.deletedAt)))
            .orderBy(asc(schema.students.lastName))
        : [];

      return NextResponse.json({ suggested });
    }

    // Helper para generar PDF de una o múltiples actas volantes
    async function buildPdfForBoardIds(targetBoardIds: string[], filename: string) {
      const boardsData = await db
        .select({
          id: schema.examBoards.id,
          schoolYearId: schema.examBoards.schoolYearId,
          period: schema.examBoards.period,
          examDate: schema.examBoards.examDate,
          examTime: schema.examBoards.examTime,
          yearLevel: schema.examBoards.yearLevel,
          actaCode: schema.examBoards.actaCode,
          boardCategory: schema.examBoards.boardCategory,
          customSubjectName: schema.examBoards.customSubjectName,
          subjectId: schema.examBoards.subjectId,
          presidentStaffId: schema.examBoards.presidentStaffId,
          vocal1StaffId: schema.examBoards.vocal1StaffId,
          vocal2StaffId: schema.examBoards.vocal2StaffId,
          subjectName: schema.subjects.name,
        })
        .from(schema.examBoards)
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.examBoards.subjectId))
        .where(inArray(schema.examBoards.id, targetBoardIds))
        .orderBy(asc(schema.examBoards.yearLevel), asc(schema.subjects.name));

      if (!boardsData.length) {
        return NextResponse.json({ error: "No hay actas disponibles para descargar" }, { status: 404 });
      }

      const staffAll = await db.select().from(schema.staff);
      const staffName = (sid: string | null) => {
        if (!sid) return "....................................................";
        const st = staffAll.find((x) => x.id === sid);
        return st ? `${st.lastName}, ${st.firstName}` : "....................................................";
      };

      const preceptorStaff = staffAll.find((s) => (s.position ?? "").toUpperCase().includes("PRECEPTOR"));
      const defaultPreceptorLabel = preceptorStaff
        ? `${preceptorStaff.lastName}, ${preceptorStaff.firstName}`
        : "........................................";

      const cycleSections = activeCycle
        ? await db.select().from(schema.sections).where(eq(schema.sections.schoolYearId, activeCycle.id))
        : [];

      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

      for (let bIdx = 0; bIdx < boardsData.length; bIdx++) {
        const b = boardsData[bIdx];
        if (user.role === "docente" && !canManage) {
          const allowed = await canTeacherAccessBoard(user, b, teacherSubjectIds);
          if (!allowed) {
            return NextResponse.json(
              { error: "No tiene asignada esta materia o mesa examinadora" },
              { status: 403 },
            );
          }
        }

        const enrolled = await db
          .select({
            studentId: schema.students.id,
            lastName: schema.students.lastName,
            firstName: schema.students.firstName,
            initialPendingSaberes: schema.examBoardStudents.initialPendingSaberes,
            agostoGrade: schema.examBoardStudents.agostoGrade,
            agostoGradedBy: schema.examBoardStudents.agostoGradedBy,
            diciembreGrade: schema.examBoardStudents.diciembreGrade,
            diciembreGradedBy: schema.examBoardStudents.diciembreGradedBy,
            febreroGrade: schema.examBoardStudents.febreroGrade,
            febreroGradedBy: schema.examBoardStudents.febreroGradedBy,
            finalGrade: schema.examBoardStudents.finalGrade,
            finalGradedBy: schema.examBoardStudents.finalGradedBy,
            finalPendingSaberes: schema.examBoardStudents.finalPendingSaberes,
            condition: schema.examBoardStudents.condition,
            yearLevel: schema.sections.yearLevel,
            divisionLetter: schema.sections.divisionLetter,
            shift: schema.sections.shift,
          })
          .from(schema.examBoardStudents)
          .innerJoin(schema.students, eq(schema.students.id, schema.examBoardStudents.studentId))
          .leftJoin(
            schema.enrollments,
            and(
              eq(schema.enrollments.studentId, schema.students.id),
              eq(schema.enrollments.schoolYearId, b.schoolYearId),
              eq(schema.enrollments.status, "activa"),
            ),
          )
          .leftJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
          .where(eq(schema.examBoardStudents.boardId, b.id))
          .orderBy(asc(schema.students.lastName), asc(schema.students.firstName));

        const matchingYearSecs = cycleSections.filter((s) => s.yearLevel === b.yearLevel);
        const secLetters = matchingYearSecs.map((s) => s.divisionLetter).join("/") || "A";
        const secShift = matchingYearSecs[0]?.shift ?? "MAÑANA / TARDE";

        const stuRows: ActaVolanteStudentRow[] = enrolled.map((s) => {
          const closure = computeExamBoardClosure({
            agostoGrade: s.agostoGrade,
            diciembreGrade: s.diciembreGrade,
            febreroGrade: s.febreroGrade,
          });
          const fin =
            closure.finalDisplay ||
            (s.condition === "AUSENTE" && s.finalGrade == null
              ? "AUS"
              : s.finalGrade != null
                ? String(Math.round(Number(s.finalGrade)))
                : "");
          const ago = closure.agostoNorm ?? s.agostoGrade ?? "";
          const dic = closure.diciembreNorm ?? s.diciembreGrade ?? "";
          const feb = closure.febreroNorm ?? s.febreroGrade ?? "";
          const shiftShort = s.shift === "MAÑANA" ? "TM" : s.shift === "TARDE" ? "TT" : "";
          return {
            fullName: `${s.lastName}, ${s.firstName}`,
            courseSectionShift: s.yearLevel ? `${s.yearLevel}°${s.divisionLetter} ${shiftShort}`.trim() : "",
            initialSaberes: s.initialPendingSaberes ?? "",
            agosto: ago,
            diciembre: dic,
            febrero: feb,
            finalGrade: fin,
            finalSaberes: s.finalPendingSaberes ?? "",
          };
        });

        const tribunalPdfNames = [
          b.presidentStaffId ? staffName(b.presidentStaffId) : null,
          b.vocal1StaffId ? staffName(b.vocal1StaffId) : null,
          b.vocal2StaffId ? staffName(b.vocal2StaffId) : null,
        ].filter(Boolean);

        renderActaVolanteOfficialPage(
          doc,
          {
            cycleYear: activeCycle?.year ?? 2026,
            subjectName: b.subjectName,
            professorName: tribunalPdfNames.length > 0 ? tribunalPdfNames.join(" / ") : staffName(null),
            yearLevel: b.yearLevel,
            sectionLabel: secLetters,
            shiftLabel: secShift,
            preceptorName: defaultPreceptorLabel,
            periodTitle: b.period === "TODOS" ? "PERÍODOS DE EXAMEN" : `MESA ${b.period}`,
            actaCode: b.actaCode,
            students: stuRows,
          },
          bIdx > 0,
        );
      }

      return new NextResponse(Buffer.from(doc.output("arraybuffer")), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${filename}"`,
        },
      });
    }

    if (pdfBoardId) {
      return await buildPdfForBoardIds([pdfBoardId], `acta_volante_mesa_${pdfBoardId.slice(0, 8)}.pdf`);
    }

    // 3. Listado de Actas de Mesas Examinadoras (Docente ve automáticamente tanto donde es tribunal como sus materias asignadas)
    const mesaPeriods = activeCycle ? await ensureThreeMesaPeriods(activeCycle.id) : [];
    const mesaConfig = activeCycle
      ? await getMesaPeriodsConfig(activeCycle.id)
      : { mesa_agosto: false, mesa_diciembre: false, mesa_febrero: false };

    const conds = [];
    if (period && period !== "TODOS") conds.push(eq(schema.examBoards.period, period));
    if (user.role === "docente" && !canManage) {
      if (!user.staffId) {
        return NextResponse.json({
          boards: [],
          subjects: [],
          staff: [],
          mesaPeriods,
          mesaConfig,
          canCreate: false,
          canCreateBoards: false,
          canGrade: false,
          canDownloadPdf,
          canDownloadBoardPdf: canDownloadPdf,
          role: user.role,
        });
      }
      conds.push(
        or(
          eq(schema.examBoards.presidentStaffId, user.staffId),
          eq(schema.examBoards.vocal1StaffId, user.staffId),
          eq(schema.examBoards.vocal2StaffId, user.staffId),
        )!,
      );
    }

    const boardsRaw = await db
      .select({
        id: schema.examBoards.id,
        period: schema.examBoards.period,
        boardCategory: schema.examBoards.boardCategory,
        customSubjectName: schema.examBoards.customSubjectName,
        subjectId: schema.examBoards.subjectId,
        subjectName: schema.subjects.name,
        yearLevel: schema.examBoards.yearLevel,
        actaSequence: schema.examBoards.actaSequence,
        actaCode: schema.examBoards.actaCode,
        examDate: schema.examBoards.examDate,
        examTime: schema.examBoards.examTime,
        bookNumber: schema.examBoards.bookNumber,
        folioNumber: schema.examBoards.folioNumber,
        presidentStaffId: schema.examBoards.presidentStaffId,
        vocal1StaffId: schema.examBoards.vocal1StaffId,
        vocal2StaffId: schema.examBoards.vocal2StaffId,
        status: schema.examBoards.status,
      })
      .from(schema.examBoards)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.examBoards.subjectId))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(asc(schema.examBoards.yearLevel), asc(schema.subjects.name), desc(schema.examBoards.examDate));

    if (pdfAll) {
      return await buildPdfForBoardIds(
        boardsRaw.map((b) => b.id),
        `actas_volantes_mesas_${(period || "todos").toLowerCase()}.pdf`,
      );
    }

    const staffAll = await db.select().from(schema.staff).orderBy(asc(schema.staff.lastName));
    const staffMap = new Map(staffAll.map((s) => [s.id, `${s.lastName}, ${s.firstName}`]));

    // Fase 17 Módulo 5: Mapear usuarios de cada miembro activo del tribunal (hasta 3 docentes)
    // para que los 3 docentes asignados compartan permiso de carga y edición sobre el acta.
    const allTribunalStaffIds = [
      ...new Set(
        boardsRaw
          .flatMap((b) => [b.presidentStaffId, b.vocal1StaffId, b.vocal2StaffId])
          .filter((x): x is string => Boolean(x)),
      ),
    ];
    const tribunalUserRows = allTribunalStaffIds.length
      ? await db
          .select({ id: schema.users.id, staffId: schema.users.staffId })
          .from(schema.users)
          .where(inArray(schema.users.staffId, allTribunalStaffIds))
      : [];
    const userIdsByStaffId = new Map<string, string[]>();
    for (const tu of tribunalUserRows) {
      if (!tu.staffId) continue;
      const arr = userIdsByStaffId.get(tu.staffId) ?? [];
      arr.push(tu.id);
      userIdsByStaffId.set(tu.staffId, arr);
    }

    const tribunalUserSetByBoard = new Map<string, Set<string>>();
    for (const b of boardsRaw) {
      const set = new Set<string>();
      for (const sid of [b.presidentStaffId, b.vocal1StaffId, b.vocal2StaffId]) {
        if (!sid) continue;
        for (const uid of userIdsByStaffId.get(sid) ?? []) set.add(uid);
      }
      tribunalUserSetByBoard.set(b.id, set);
    }

    const boardIds = boardsRaw.map((b) => b.id);

    // Fase 19 Módulo 3: Última modificación por acta volante (quién guardó y cuándo) desde auditoría inmutable
    const lastModByBoard = new Map<string, { byName: string; at: string }>();
    if (boardIds.length > 0) {
      const auditRows = await db
        .select({
          entityId: schema.auditLog.entityId,
          userEmail: schema.auditLog.userEmail,
          userName: schema.users.name,
          createdAt: schema.auditLog.createdAt,
        })
        .from(schema.auditLog)
        .leftJoin(schema.users, eq(schema.users.id, schema.auditLog.userId))
        .where(
          and(
            eq(schema.auditLog.entity, "exam_boards"),
            inArray(schema.auditLog.entityId, boardIds),
            inArray(schema.auditLog.action, ["exam_board.update_grades", "exam_board.add_student", "exam_board.reassign_teacher"]),
          ),
        )
        .orderBy(desc(schema.auditLog.createdAt));

      for (const ar of auditRows) {
        if (!ar.entityId || lastModByBoard.has(ar.entityId)) continue;
        lastModByBoard.set(ar.entityId, {
          byName: ar.userName || ar.userEmail || "Usuario institucional",
          at: ar.createdAt instanceof Date ? ar.createdAt.toISOString() : String(ar.createdAt),
        });
      }
    }

    const enrolledAll = boardIds.length
      ? await db
          .select({
            id: schema.examBoardStudents.id,
            boardId: schema.examBoardStudents.boardId,
            studentId: schema.students.id,
            legajo: schema.students.legajo,
            lastName: schema.students.lastName,
            firstName: schema.students.firstName,
            dni: schema.students.dni,
            hasInclusionProject: schema.students.hasInclusionProject,
            isHistoricalExternal: schema.students.isHistoricalExternal,
            initialPendingSaberes: schema.examBoardStudents.initialPendingSaberes,
            agostoGrade: schema.examBoardStudents.agostoGrade,
            agostoGradedBy: schema.examBoardStudents.agostoGradedBy,
            diciembreGrade: schema.examBoardStudents.diciembreGrade,
            diciembreGradedBy: schema.examBoardStudents.diciembreGradedBy,
            febreroGrade: schema.examBoardStudents.febreroGrade,
            febreroGradedBy: schema.examBoardStudents.febreroGradedBy,
            finalGrade: schema.examBoardStudents.finalGrade,
            finalGradedBy: schema.examBoardStudents.finalGradedBy,
            finalPendingSaberes: schema.examBoardStudents.finalPendingSaberes,
            condition: schema.examBoardStudents.condition,
            isManual: schema.examBoardStudents.isManual,
          })
          .from(schema.examBoardStudents)
          .innerJoin(schema.students, eq(schema.students.id, schema.examBoardStudents.studentId))
          .where(inArray(schema.examBoardStudents.boardId, boardIds))
          .orderBy(asc(schema.students.lastName))
      : [];

    const isLockedForCurrentTeacher = (boardId: string, hasValue: boolean, gradedBy: string | null) => {
      if (user.role === "conduccion") return false;
      if (!hasValue || !gradedBy) return false;
      if (gradedBy === user.id) return false;
      // Si quien calificó integra el tribunal activo actual de 1..3 docentes, los 3 miembros del tribunal pueden editar
      const activeTribunalUsers = tribunalUserSetByBoard.get(boardId);
      if (activeTribunalUsers && activeTribunalUsers.has(gradedBy)) return false;
      return true;
    };

    const enrolledWithLocks = enrolledAll.map((e) => ({
      ...e,
      agostoLocked: isLockedForCurrentTeacher(e.boardId, Boolean(e.agostoGrade), e.agostoGradedBy),
      diciembreLocked: isLockedForCurrentTeacher(e.boardId, Boolean(e.diciembreGrade), e.diciembreGradedBy),
      febreroLocked: isLockedForCurrentTeacher(e.boardId, Boolean(e.febreroGrade), e.febreroGradedBy),
      finalLocked: isLockedForCurrentTeacher(e.boardId, e.finalGrade != null, e.finalGradedBy),
    }));

    const boards = boardsRaw.map((b) => {
      const tribunalMembers: {
        slot: string;
        staffId: string;
        name: string;
        isCurrentUser: boolean;
      }[] = [];
      if (b.presidentStaffId) {
        tribunalMembers.push({
          slot: "Docente 1 (Presidente)",
          staffId: b.presidentStaffId,
          name: staffMap.get(b.presidentStaffId) ?? "Docente asignado",
          isCurrentUser: user.staffId === b.presidentStaffId,
        });
      }
      if (b.vocal1StaffId && b.vocal1StaffId !== b.presidentStaffId) {
        tribunalMembers.push({
          slot: "Docente 2 (Vocal 1)",
          staffId: b.vocal1StaffId,
          name: staffMap.get(b.vocal1StaffId) ?? "Docente asignado",
          isCurrentUser: user.staffId === b.vocal1StaffId,
        });
      }
      if (
        b.vocal2StaffId &&
        b.vocal2StaffId !== b.presidentStaffId &&
        b.vocal2StaffId !== b.vocal1StaffId
      ) {
        tribunalMembers.push({
          slot: "Docente 3 (Vocal 2)",
          staffId: b.vocal2StaffId,
          name: staffMap.get(b.vocal2StaffId) ?? "Docente asignado",
          isCurrentUser: user.staffId === b.vocal2StaffId,
        });
      }

      const lastMod = lastModByBoard.get(b.id) ?? null;

      return {
        ...b,
        subjectName: b.customSubjectName || b.subjectName,
        presidentName: b.presidentStaffId ? staffMap.get(b.presidentStaffId) ?? "-" : "Sin asignar",
        vocal1Name: b.vocal1StaffId ? staffMap.get(b.vocal1StaffId) ?? "-" : "Sin asignar",
        vocal2Name: b.vocal2StaffId ? staffMap.get(b.vocal2StaffId) ?? "-" : "Sin asignar",
        tribunalMembers,
        lastModifiedByName: lastMod?.byName ?? null,
        lastModifiedAt: lastMod?.at ?? null,
        students: enrolledWithLocks.filter((e) => e.boardId === b.id),
      };
    });

    const subjectsList = canManage
      ? await db.select().from(schema.subjects).orderBy(asc(schema.subjects.yearLevel), asc(schema.subjects.name))
      : [];

    const allStudents =
      canManage && activeCycle
        ? await db
            .select({
              id: schema.students.id,
              legajo: schema.students.legajo,
              lastName: schema.students.lastName,
              firstName: schema.students.firstName,
              dni: schema.students.dni,
              status: schema.students.status,
              hasInclusionProject: schema.students.hasInclusionProject,
              sectionId: schema.enrollments.sectionId,
              yearLevel: schema.sections.yearLevel,
              divisionLetter: schema.sections.divisionLetter,
            })
            .from(schema.students)
            .leftJoin(
              schema.enrollments,
              and(
                eq(schema.enrollments.studentId, schema.students.id),
                eq(schema.enrollments.schoolYearId, activeCycle.id),
                eq(schema.enrollments.status, "activa"),
              ),
            )
            .leftJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
            .where(isNull(schema.students.deletedAt))
            .orderBy(asc(schema.students.lastName), asc(schema.students.firstName))
        : [];

    const activeSections =
      canManage && activeCycle
        ? await db
            .select()
            .from(schema.sections)
            .where(eq(schema.sections.schoolYearId, activeCycle.id))
            .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber))
        : [];

    // Fase 3 Punto 1d: Preceptores y EOE NO pueden calificar en mesas examinadoras (sólo Conducción y Docentes habilitados en su legajo)
    const teacherCanEdit = user.role === "docente" ? await canTeacherEditApp(user) : false;
    const canGrade = user.role === "conduccion" || (user.role === "docente" && teacherCanEdit);

    return NextResponse.json({
      role: user.role,
      activeCycle,
      mesaPeriods,
      mesaConfig,
      boards,
      subjects: subjectsList,
      staff: canManage ? staffAll : [],
      sections: activeSections,
      allStudents,
      canCreate: canManage,
      canCreateBoards: canManage,
      canGrade,
      canDownloadPdf,
      canDownloadBoardPdf: canDownloadPdf,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "docente"]);
    if (!(await canUserManageEdte(user))) {
      return NextResponse.json({ error: "No tiene permiso para generar actas de mesas examinadoras" }, { status: 403 });
    }
    await assertTeacherCanEdit(user);

    const body = await req.json();
    const db = await getDb();

    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);
    if (!activeCycle) return NextResponse.json({ error: "No hay ciclo lectivo activo" }, { status: 400 });

    const rawPeriod = String(body.period ?? "DICIEMBRE").toUpperCase();
    if (!["TODOS", "AGOSTO", "DICIEMBRE", "FEBRERO"].includes(rawPeriod)) {
      return NextResponse.json(
        { error: "El período debe ser TODOS, AGOSTO, DICIEMBRE o FEBRERO" },
        { status: 400 },
      );
    }

    const periodsToGenerate = rawPeriod === "TODOS" ? ["AGOSTO", "DICIEMBRE", "FEBRERO"] : [rawPeriod];

    let targetSubjects: { id: string; name: string; yearLevel: number }[] = [];
    if (body.subjectId === "TODAS") {
      const allSubs = await db
        .select({ id: schema.subjects.id, name: schema.subjects.name, yearLevel: schema.subjects.yearLevel })
        .from(schema.subjects)
        .orderBy(asc(schema.subjects.yearLevel), asc(schema.subjects.name));
      for (const s of allSubs) {
        const cands = await getStrictExamBoardCandidatesForSubject(s.id, activeCycle, user.id);
        if (cands.length > 0) targetSubjects.push(s);
      }
      if (targetSubjects.length === 0) {
        return NextResponse.json(
          { error: "No hay materias con estudiantes pendientes registrados para generar en lote." },
          { status: 400 },
        );
      }
    } else {
      const [subj] = await db
        .select({ id: schema.subjects.id, name: schema.subjects.name, yearLevel: schema.subjects.yearLevel })
        .from(schema.subjects)
        .where(eq(schema.subjects.id, body.subjectId))
        .limit(1);
      if (!subj) return NextResponse.json({ error: "Materia inexistente" }, { status: 404 });
      targetSubjects = [subj];
    }

    const createdBoards = [];

    for (const subj of targetSubjects) {
      const hasExplicitManualStudents = Array.isArray(body.studentIds) && body.studentIds.length > 0;
      let studentIds: string[] = [];
      let markAsManual = false;

      if (body.subjectId === "TODAS" || !hasExplicitManualStudents) {
        studentIds = await getStrictExamBoardCandidatesForSubject(subj.id, activeCycle, user.id);
      } else {
        // Validar que ningún estudiante manual pertenezca a un año activo <= año de la materia (salvo completa_carrera)
        const manualIds = (body.studentIds as string[]).map(String);
        const enrs = await db
          .select({
            studentId: schema.students.id,
            status: schema.students.status,
            yearLevel: schema.sections.yearLevel,
          })
          .from(schema.students)
          .leftJoin(
            schema.enrollments,
            and(
              eq(schema.enrollments.studentId, schema.students.id),
              eq(schema.enrollments.schoolYearId, activeCycle.id),
              eq(schema.enrollments.status, "activa"),
            ),
          )
          .leftJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
          .where(inArray(schema.students.id, manualIds));

        for (const e of enrs) {
          if (e.status !== "completa_carrera" && (!e.yearLevel || e.yearLevel <= 1 || subj.yearLevel >= e.yearLevel)) {
            return NextResponse.json(
              {
                error: `Ningún estudiante puede figurar en actas de materias de su mismo ciclo lectivo activo o superiores (${subj.yearLevel}° Año).`,
              },
              { status: 400 },
            );
          }
        }
        studentIds = manualIds;
        markAsManual = true;
      }

      let defaultPres = body.presidentStaffId || null;
      if (!defaultPres) {
        const [asg] = await db
          .select({
            staffId: schema.teachingAssignments.staffId,
            hasSubstitute: schema.teachingAssignments.hasSubstitute,
            substituteStaffId: schema.teachingAssignments.substituteStaffId,
          })
          .from(schema.courseSubjects)
          .innerJoin(
            schema.teachingAssignments,
            and(
              eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id),
              eq(schema.teachingAssignments.active, true),
            ),
          )
          .where(and(eq(schema.courseSubjects.schoolYearId, activeCycle.id), eq(schema.courseSubjects.subjectId, subj.id)))
          .limit(1);
        defaultPres =
          asg?.hasSubstitute && asg.substituteStaffId ? asg.substituteStaffId : (asg?.staffId ?? null);
      }

      for (const per of periodsToGenerate) {
        const { actaSequence, actaCode } = await generateNextActaCode(db, {
          schoolYearId: activeCycle.id,
          cycleYear: activeCycle.year,
          subjectId: subj.id,
          yearLevel: subj.yearLevel,
        });
        const [board] = await db
          .insert(schema.examBoards)
          .values({
            schoolYearId: activeCycle.id,
            period: per,
            subjectId: subj.id,
            yearLevel: subj.yearLevel,
            actaSequence,
            actaCode,
            examDate: body.examDate || new Date().toISOString().slice(0, 10),
            examTime: body.examTime || "08:00",
            bookNumber: body.bookNumber || null,
            folioNumber: body.folioNumber || null,
            presidentStaffId: defaultPres,
            vocal1StaffId: body.vocal1StaffId || null,
            vocal2StaffId: body.vocal2StaffId || null,
            observations: body.observations || null,
            createdBy: user.id,
          })
          .returning();

        for (const sid of studentIds) {
          await db
            .insert(schema.examBoardStudents)
            .values({ boardId: board.id, studentId: sid, condition: "PENDIENTE", isManual: markAsManual })
            .onConflictDoNothing();
        }
        createdBoards.push(board);
      }
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "exam_board.create_batch",
      entity: "exam_boards",
      after: {
        period: rawPeriod,
        generatedCount: createdBoards.length,
      },
    });

    return NextResponse.json({ boards: createdBoards, count: createdBoards.length }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PATCH /api/exam-boards — Fase 3 Punto 1:
 *  - Preceptores tienen BLOQUEADO el permiso de calificación en mesas examinadoras (403).
 *  - Todos los Docentes tienen acceso automático a calificar las mesas de sus materias/tribunales asignados
 *    (sin requerir habilitación previa de Conducción, respetando staff.canEditApp).
 */
export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion", "docente", "preceptor"]);
    const body = await req.json();
    const db = await getDb();

    const [board] = await db.select().from(schema.examBoards).where(eq(schema.examBoards.id, body.boardId)).limit(1);
    if (!board) return NextResponse.json({ error: "Acta no encontrada" }, { status: 404 });

    // Fase 16 Módulo 2 (Condición 3): Inclusión manual de estudiante por usuario autorizado (Conducción / Preceptor)
    if (body.action === "add_manual_student") {
      if (user.role !== "conduccion" && user.role !== "preceptor") {
        return NextResponse.json(
          { error: "Solo Conducción o Preceptoría pueden agregar manualmente un estudiante al acta volante." },
          { status: 403 },
        );
      }
      const studentId = String(body.studentId ?? "").trim();
      if (!studentId) {
        return NextResponse.json({ error: "Debe seleccionar un estudiante." }, { status: 400 });
      }
      const [stuRow] = await db
        .select({
          id: schema.students.id,
          status: schema.students.status,
          lastName: schema.students.lastName,
          firstName: schema.students.firstName,
          yearLevel: schema.sections.yearLevel,
        })
        .from(schema.students)
        .leftJoin(
          schema.enrollments,
          and(
            eq(schema.enrollments.studentId, schema.students.id),
            eq(schema.enrollments.schoolYearId, board.schoolYearId),
            eq(schema.enrollments.status, "activa"),
          ),
        )
        .leftJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
        .where(eq(schema.students.id, studentId))
        .limit(1);

      if (!stuRow) {
        return NextResponse.json({ error: "Estudiante no encontrado." }, { status: 404 });
      }
      if (
        stuRow.status !== "completa_carrera" &&
        (!stuRow.yearLevel || stuRow.yearLevel <= 1 || board.yearLevel >= stuRow.yearLevel)
      ) {
        return NextResponse.json(
          {
            error: `Bloqueado: ${stuRow.lastName}, ${stuRow.firstName} cursa ${stuRow.yearLevel ?? 1}° Año y no puede figurar en un acta de ${board.yearLevel}° Año (mismo ciclo lectivo activo o superior).`,
          },
          { status: 400 },
        );
      }

      await db
        .insert(schema.examBoardStudents)
        .values({
          boardId: board.id,
          studentId: stuRow.id,
          condition: "PENDIENTE",
          isManual: true,
        })
        .onConflictDoUpdate({
          target: [schema.examBoardStudents.boardId, schema.examBoardStudents.studentId],
          set: { isManual: true, updatedAt: new Date() },
        });

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "exam_board.add_manual_student",
        entity: "exam_board_students",
        entityId: board.id,
        after: { boardId: board.id, studentId: stuRow.id, isManual: true },
      });

      return NextResponse.json({ ok: true, studentName: `${stuRow.lastName}, ${stuRow.firstName}` });
    }

    // Bloqueo estricto: Preceptor jamás puede calificar ni reasignar docentes en mesas examinadoras
    if (user.role === "preceptor") {
      return NextResponse.json(
        { error: "El rol Preceptor no tiene permisos para calificar en mesas examinadoras." },
        { status: 403 },
      );
    }

    await assertTeacherCanEdit(user);

    if (user.role === "docente") {
      const teacherCsIds = await getTeacherCourseSubjectIds(user);
      const mySubs = teacherCsIds.length
        ? await db
            .select({ subjectId: schema.courseSubjects.subjectId })
            .from(schema.courseSubjects)
            .where(inArray(schema.courseSubjects.id, teacherCsIds))
        : [];
      const teacherSubjectIds = [...new Set(mySubs.map((s) => s.subjectId))];
      const allowed = await canTeacherAccessBoard(user, board, teacherSubjectIds);
      if (!allowed) {
        return NextResponse.json(
          { error: "No tiene asignada esta materia ni integra el tribunal de esta mesa examinadora" },
          { status: 403 },
        );
      }
    }

    if (
      body.presidentStaffId !== undefined ||
      body.vocal1StaffId !== undefined ||
      body.vocal2StaffId !== undefined
    ) {
      if (user.role !== "conduccion") {
        return NextResponse.json(
          { error: "Solo Conducción puede asignar o modificar el tribunal docente de un acta volante." },
          { status: 403 },
        );
      }
      const rawPres =
        body.presidentStaffId !== undefined
          ? body.presidentStaffId
            ? String(body.presidentStaffId)
            : null
          : board.presidentStaffId;
      const rawV1 =
        body.vocal1StaffId !== undefined
          ? body.vocal1StaffId
            ? String(body.vocal1StaffId)
            : null
          : board.vocal1StaffId;
      const rawV2 =
        body.vocal2StaffId !== undefined
          ? body.vocal2StaffId
            ? String(body.vocal2StaffId)
            : null
          : board.vocal2StaffId;

      // Evitar duplicados entre los hasta 3 integrantes del tribunal
      const uniqueTribunal = [...new Set([rawPres, rawV1, rawV2].filter((x): x is string => Boolean(x)))];
      const nextPresId = uniqueTribunal[0] ?? null;
      const nextV1Id = uniqueTribunal[1] ?? null;
      const nextV2Id = uniqueTribunal[2] ?? null;

      await db
        .update(schema.examBoards)
        .set({
          presidentStaffId: nextPresId,
          vocal1StaffId: nextV1Id,
          vocal2StaffId: nextV2Id,
        })
        .where(eq(schema.examBoards.id, board.id));

      board.presidentStaffId = nextPresId;
      board.vocal1StaffId = nextV1Id;
      board.vocal2StaffId = nextV2Id;

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "exam_board.reassign_tribunal",
        entity: "exam_boards",
        entityId: board.id,
        before: {
          presidentStaffId: board.presidentStaffId,
          vocal1StaffId: board.vocal1StaffId,
          vocal2StaffId: board.vocal2StaffId,
        },
        after: {
          presidentStaffId: nextPresId,
          vocal1StaffId: nextV1Id,
          vocal2StaffId: nextV2Id,
        },
      });
    }

    if (Array.isArray(body.entries)) {
      const mesaConfig = await getMesaPeriodsConfig(board.schoolYearId);

      // Fase 17 Módulo 5: Resolver los userIds de los hasta 3 docentes que integran actualmente el tribunal
      const currentTribStaffIds = [board.presidentStaffId, board.vocal1StaffId, board.vocal2StaffId].filter(
        (x): x is string => Boolean(x),
      );
      const currentTribUsers = currentTribStaffIds.length
        ? await db
            .select({ id: schema.users.id })
            .from(schema.users)
            .where(inArray(schema.users.staffId, currentTribStaffIds))
        : [];
      const activeTribunalUserIds = new Set(currentTribUsers.map((u) => u.id));

      for (const e of body.entries) {
        const [existingEntry] = await db
          .select()
          .from(schema.examBoardStudents)
          .where(eq(schema.examBoardStudents.id, e.id))
          .limit(1);
        if (!existingEntry) continue;

        const normExam = (v: unknown): string | null => {
          if (v === null || v === undefined) return null;
          const s = String(v).trim().toUpperCase();
          if (!s) return null;
          if (s === "AUS" || s === "AUSENTE") return "AUS";
          return s;
        };

        const prevAgo = normExam(existingEntry.agostoGrade);
        const prevDic = normExam(existingEntry.diciembreGrade);
        const prevFeb = normExam(existingEntry.febreroGrade);

        const reqAgo = e.agostoGrade !== undefined ? normExam(e.agostoGrade) : prevAgo;
        const reqDic = e.diciembreGrade !== undefined ? normExam(e.diciembreGrade) : prevDic;
        const reqFeb = e.febreroGrade !== undefined ? normExam(e.febreroGrade) : prevFeb;

        const agoChanged = reqAgo !== prevAgo;
        const dicChanged = reqDic !== prevDic;
        const febChanged = reqFeb !== prevFeb;
        const saberesChanged =
          (e.initialPendingSaberes !== undefined &&
            (e.initialPendingSaberes || null) !== (existingEntry.initialPendingSaberes || null)) ||
          (e.finalPendingSaberes !== undefined &&
            (e.finalPendingSaberes || null) !== (existingEntry.finalPendingSaberes || null));

        if (!agoChanged && !dicChanged && !febChanged && !saberesChanged) {
          continue;
        }

        // Fase 14 Módulo 2 — Regla de ventana activa independiente (mesa_agosto / mesa_diciembre / mesa_febrero)
        if (agoChanged && !mesaConfig.mesa_agosto) {
          throw new HttpError(
            403,
            'El período de mesa "Agosto" (mesa_agosto) se encuentra CERRADO. Solo se puede cargar o modificar calificaciones mientras figure en estado Abierto.',
          );
        }
        if (dicChanged && !mesaConfig.mesa_diciembre) {
          throw new HttpError(
            403,
            'El período de mesa "Diciembre" (mesa_diciembre) se encuentra CERRADO. Solo se puede cargar o modificar calificaciones mientras figure en estado Abierto.',
          );
        }
        if (febChanged && !mesaConfig.mesa_febrero) {
          throw new HttpError(
            403,
            'El período de mesa "Febrero" (mesa_febrero) se encuentra CERRADO. Solo se puede cargar o modificar calificaciones mientras figure en estado Abierto.',
          );
        }

        // Fase 13 + Fase 17 Módulo 5 — Los 3 docentes activos del tribunal pueden cargar y editar las notas mientras mesa_* esté Abierto;
        // si una nota previa fue cargada por un docente que YA NO integra el tribunal, queda bloqueada salvo para Conducción.
        const checkLocked = (
          prevVal: string | null,
          prevGradedBy: string | null,
          changed: boolean,
          label: string,
        ) => {
          if (!changed || user.role === "conduccion") return;
          if (
            prevVal !== null &&
            prevGradedBy &&
            prevGradedBy !== user.id &&
            !activeTribunalUserIds.has(prevGradedBy)
          ) {
            throw new HttpError(
              403,
              `La calificación de ${label} fue cargada por un docente anterior fuera del tribunal actual y se encuentra bloqueada. Solo Conducción puede modificarla.`,
            );
          }
        };

        checkLocked(prevAgo, existingEntry.agostoGradedBy, agoChanged, "Agosto");
        checkLocked(prevDic, existingEntry.diciembreGradedBy, dicChanged, "Diciembre");
        checkLocked(prevFeb, existingEntry.febreroGradedBy, febChanged, "Febrero");

        // Fase 14 Módulo 2 — Validación secuencial y cálculo automático de Calificación Final
        const preClosure = computeExamBoardClosure({
          agostoGrade: reqAgo,
          diciembreGrade: null,
          febreroGrade: null,
        });
        if (dicChanged && reqDic !== null && !preClosure.diciembreAllowed) {
          throw new HttpError(400, preClosure.diciembreBlockReason ?? "Instancia Diciembre bloqueada.");
        }

        const midClosure = computeExamBoardClosure({
          agostoGrade: reqAgo,
          diciembreGrade: preClosure.diciembreAllowed ? reqDic : null,
          febreroGrade: null,
        });
        if (febChanged && reqFeb !== null && !midClosure.febreroAllowed) {
          throw new HttpError(400, midClosure.febreroBlockReason ?? "Instancia Febrero bloqueada.");
        }

        const closure = computeExamBoardClosure({
          agostoGrade: reqAgo,
          diciembreGrade: preClosure.diciembreAllowed ? reqDic : null,
          febreroGrade: midClosure.febreroAllowed ? reqFeb : null,
        });

        const nextAgo = closure.agostoNorm;
        const nextDic = closure.diciembreNorm;
        const nextFeb = closure.febreroNorm;
        const nextFin = closure.finalNumeric != null ? String(closure.finalNumeric) : null;

        const nextAgoBy =
          nextAgo == null
            ? null
            : nextAgo !== prevAgo || !existingEntry.agostoGradedBy
              ? user.id
              : existingEntry.agostoGradedBy;
        const nextDicBy =
          nextDic == null
            ? null
            : nextDic !== prevDic || !existingEntry.diciembreGradedBy
              ? user.id
              : existingEntry.diciembreGradedBy;
        const nextFebBy =
          nextFeb == null
            ? null
            : nextFeb !== prevFeb || !existingEntry.febreroGradedBy
              ? user.id
              : existingEntry.febreroGradedBy;
        const nextFinBy =
          nextFin == null
            ? null
            : nextFin !== (existingEntry.finalGrade != null ? String(existingEntry.finalGrade) : null) ||
                !existingEntry.finalGradedBy
              ? user.id
              : existingEntry.finalGradedBy;

        const [updatedEntry] = await db
          .update(schema.examBoardStudents)
          .set({
            initialPendingSaberes:
              e.initialPendingSaberes !== undefined ? e.initialPendingSaberes || null : undefined,
            agostoGrade: nextAgo,
            agostoGradedBy: nextAgoBy,
            diciembreGrade: nextDic,
            diciembreGradedBy: nextDicBy,
            febreroGrade: nextFeb,
            febreroGradedBy: nextFebBy,
            finalGrade: nextFin,
            finalGradedBy: nextFinBy,
            finalPendingSaberes:
              e.finalPendingSaberes !== undefined ? e.finalPendingSaberes || null : undefined,
            condition: closure.condition,
            updatedAt: new Date(),
          })
          .where(eq(schema.examBoardStudents.id, e.id))
          .returning();

        // Fase 14 Módulo 2: Sincronizar Libro Matriz (solo vuelca aprobadas 4..10; Ausente o 1..3 jamás se vuelcan como aprobadas)
        if (updatedEntry) {
          await syncStudentLibroMatriz(updatedEntry.studentId, user.id);
        }
      }
    }

    if (body.status && user.role === "conduccion") {
      await db.update(schema.examBoards).set({ status: body.status }).where(eq(schema.examBoards.id, board.id));
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "exam_board.update_grades",
      entity: "exam_boards",
      entityId: board.id,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
