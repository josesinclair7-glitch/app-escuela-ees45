import "server-only";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { generateNextActaCode } from "@/lib/acta-code";
import { normalizeSubjectKey } from "@/lib/subject-order";

export interface StudentEdteAutoSummary {
  studentId: string;
  currentYearLevel: number;
  isCompletaCarrera: boolean;
  owedPriorSubjectIds: string[];
  owedCount: number;
  autoDefined: boolean; // true cuando adeuda 1..4 materias de ciclos anteriores
  requiresManualEdte: boolean; // true cuando adeuda >= 5 materias
  eligibleExamSubjectIds: Set<string>;
}

/**
 * Fase 16 — Módulos 1 y 2:
 *  1) Automatización EDTE (<= 4 materias adeudadas de ciclos anteriores):
 *     Define automáticamente la trayectoria asignando esas materias a "Mesa examinadora" (A_INTENSIFICAR),
 *     sin requerir carga manual del equipo EDTE. (>= 5 materias sigue requiriendo definición manual EDTE).
 *  2) Regla única y estricta de inclusión en Actas Volantes:
 *     - NINGÚN estudiante puede figurar en actas de materias que correspondan a su ciclo lectivo activo
 *       (bloqueo total para 1.° Año y para toda materia con yearLevel >= año actual del estudiante regular).
 *     - Un estudiante SOLO figura en un Acta Volante si:
 *         Condición 1: Materia de ciclo anterior adeudada en Libro Matriz/historial Y adeuda <= 4 materias en total.
 *         Condición 2: Materia asignada a "Mesa examinadora" (A_INTENSIFICAR) por el EDTE (cuando adeuda >= 5).
 *         Condición 3: Estudiante agregado manualmente al acta por usuario autorizado (`isManual = true`),
 *                      siempre que no sea una materia de su año activo de cursada.
 */
export async function syncAutoEdteAndCleanExamBoards(params: {
  schoolYearId: string;
  cycleYear: number;
  actorUserId?: string;
}): Promise<Map<string, StudentEdteAutoSummary>> {
  const db = await getDb();
  const actor = params.actorUserId ?? "00000000-0000-0000-0000-000000000000";

  const [
    activeEnrs,
    allSubjects,
    allDefs,
    priorPendingOutcomes,
    approvedLm,
    cycleBoards,
    activeCs,
  ] = await Promise.all([
    db
      .select({
        studentId: schema.students.id,
        studentStatus: schema.students.status,
        yearLevel: schema.sections.yearLevel,
      })
      .from(schema.enrollments)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
      .where(
        and(
          eq(schema.enrollments.schoolYearId, params.schoolYearId),
          eq(schema.enrollments.status, "activa"),
          isNull(schema.students.deletedAt),
        ),
      ),
    db.select().from(schema.subjects),
    db
      .select()
      .from(schema.studentTrajectoryDefinitions)
      .where(eq(schema.studentTrajectoryDefinitions.schoolYearId, params.schoolYearId)),
    // IMPORTANTE: Solo outcomes pendientes de CICLOS ANTERIORES (jamás del ciclo lectivo activo)
    db
      .select({
        studentId: schema.subjectOutcomes.studentId,
        subjectId: schema.subjectOutcomes.subjectId,
      })
      .from(schema.subjectOutcomes)
      .where(
        and(
          ne(schema.subjectOutcomes.schoolYearId, params.schoolYearId),
          eq(schema.subjectOutcomes.status, "pendiente"),
        ),
      ),
    db
      .select({
        studentId: schema.libroMatrizEntries.studentId,
        subjectId: schema.libroMatrizEntries.subjectId,
        yearLevel: schema.libroMatrizEntries.yearLevel,
        subjectName: schema.libroMatrizEntries.subjectName,
        finalGrade: schema.libroMatrizEntries.finalGrade,
      })
      .from(schema.libroMatrizEntries),
    db
      .select()
      .from(schema.examBoards)
      .where(eq(schema.examBoards.schoolYearId, params.schoolYearId)),
    db
      .select({
        subjectId: schema.courseSubjects.subjectId,
        staffId: schema.teachingAssignments.staffId,
        hasSubstitute: schema.teachingAssignments.hasSubstitute,
        substituteStaffId: schema.teachingAssignments.substituteStaffId,
      })
      .from(schema.courseSubjects)
      .leftJoin(
        schema.teachingAssignments,
        and(
          eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id),
          eq(schema.teachingAssignments.active, true),
        ),
      )
      .where(eq(schema.courseSubjects.schoolYearId, params.schoolYearId)),
  ]);

  // También incluir estudiantes en estado "completa_carrera" aunque su inscripción de 6° esté finalizada
  const completaStudents = await db
    .select({
      studentId: schema.students.id,
      studentStatus: schema.students.status,
    })
    .from(schema.students)
    .where(and(eq(schema.students.status, "completa_carrera"), isNull(schema.students.deletedAt)));

  const studentRoster = new Map<string, { currentYearLevel: number; isCompletaCarrera: boolean }>();
  for (const e of activeEnrs) {
    studentRoster.set(e.studentId, {
      currentYearLevel: e.yearLevel,
      isCompletaCarrera: e.studentStatus === "completa_carrera",
    });
  }
  for (const c of completaStudents) {
    if (!studentRoster.has(c.studentId)) {
      studentRoster.set(c.studentId, {
        currentYearLevel: 7,
        isCompletaCarrera: true,
      });
    }
  }

  const subjectById = new Map(allSubjects.map((s) => [s.id, s]));

  // Set de materias ya aprobadas en Libro Matriz por estudiante
  const approvedLmByStu = new Map<string, Set<string>>();
  for (const lm of approvedLm) {
    const fg = Number(lm.finalGrade);
    if (!Number.isFinite(fg) || fg < 4) continue;
    const set = approvedLmByStu.get(lm.studentId) ?? new Set<string>();
    if (lm.subjectId) set.add(`id:${lm.subjectId}`);
    set.add(`yrname:${lm.yearLevel}::${normalizeSubjectKey(lm.subjectName)}`);
    approvedLmByStu.set(lm.studentId, set);
  }

  const isApprovedInLm = (studentId: string, subj: { id: string; yearLevel: number; name: string }): boolean => {
    const set = approvedLmByStu.get(studentId);
    if (!set) return false;
    return set.has(`id:${subj.id}`) || set.has(`yrname:${subj.yearLevel}::${normalizeSubjectKey(subj.name)}`);
  };

  const defsByStu = new Map<string, typeof allDefs>();
  for (const d of allDefs) {
    const arr = defsByStu.get(d.studentId) ?? [];
    arr.push(d);
    defsByStu.set(d.studentId, arr);
  }

  const priorOutcomesByStu = new Map<string, Set<string>>();
  for (const po of priorPendingOutcomes) {
    const set = priorOutcomesByStu.get(po.studentId) ?? new Set<string>();
    set.add(po.subjectId);
    priorOutcomesByStu.set(po.studentId, set);
  }

  const teacherBySubj = new Map<string, string | null>();
  for (const cs of activeCs) {
    if (!teacherBySubj.has(cs.subjectId)) {
      const eff = cs.hasSubstitute && cs.substituteStaffId ? cs.substituteStaffId : cs.staffId;
      if (eff) teacherBySubj.set(cs.subjectId, eff);
    }
  }

  const summaries = new Map<string, StudentEdteAutoSummary>();
  const autoTrajectoryUpserts: (typeof schema.studentTrajectoryDefinitions.$inferInsert)[] = [];

  for (const [studentId, meta] of studentRoster.entries()) {
    const { currentYearLevel, isCompletaCarrera } = meta;
    const maxPriorYear = isCompletaCarrera ? 6 : currentYearLevel - 1;

    if (maxPriorYear < 1) {
      // 1.° Año regular: 0 materias adeudadas de años anteriores, jamás entra en actas
      summaries.set(studentId, {
        studentId,
        currentYearLevel,
        isCompletaCarrera,
        owedPriorSubjectIds: [],
        owedCount: 0,
        autoDefined: false,
        requiresManualEdte: false,
        eligibleExamSubjectIds: new Set(),
      });
      continue;
    }

    const stuDefs = defsByStu.get(studentId) ?? [];
    const defBySubj = new Map(stuDefs.map((d) => [d.subjectId, d]));
    const priorOutSubjIds = priorOutcomesByStu.get(studentId) ?? new Set<string>();

    // Identificar todas las materias de ciclos anteriores (yearLevel <= maxPriorYear) que el estudiante adeuda
    const owedPriorSubjects: Array<{ id: string; yearLevel: number; edteState: string | null }> = [];

    for (const d of stuDefs) {
      const subj = subjectById.get(d.subjectId);
      if (!subj || subj.yearLevel > maxPriorYear) continue;
      if (isApprovedInLm(studentId, subj)) continue;
      if (d.edteState === "APROBADA") continue;
      const isOwed =
        d.owedFromPrevious ||
        d.edteState === "A_INTENSIFICAR" ||
        d.edteState === "A_RECURSAR" ||
        d.edteState === "PENDIENTE_DEFINICION" ||
        d.edteState === "SIN_CURSAR";
      if (isOwed) {
        owedPriorSubjects.push({ id: subj.id, yearLevel: subj.yearLevel, edteState: d.edteState });
      }
    }

    for (const poSubjId of priorOutSubjIds) {
      if (defBySubj.has(poSubjId)) continue;
      const subj = subjectById.get(poSubjId);
      if (!subj || subj.yearLevel > maxPriorYear) continue;
      if (isApprovedInLm(studentId, subj)) continue;
      owedPriorSubjects.push({ id: subj.id, yearLevel: subj.yearLevel, edteState: null });
    }

    const owedCount = owedPriorSubjects.length;
    const autoDefined = owedCount >= 1 && owedCount <= 4;
    const requiresManualEdte = owedCount >= 5;
    const eligibleExamSubjectIds = new Set<string>();

    if (autoDefined) {
      // Fase 16 Módulo 1 y 2 (Condición 1): <= 4 materias adeudadas -> definición automática a "Mesa examinadora"
      for (const ow of owedPriorSubjects) {
        if (ow.edteState === "A_RECURSAR") continue; // Si excepcionalmente se marcó recursar, respetar recursada
        eligibleExamSubjectIds.add(ow.id);
        if (ow.edteState !== "A_INTENSIFICAR") {
          autoTrajectoryUpserts.push({
            schoolYearId: params.schoolYearId,
            studentId,
            subjectId: ow.id,
            yearLevel: ow.yearLevel,
            owedFromPrevious: true,
            edteState: "A_INTENSIFICAR",
            updatedBy: actor,
          });
        }
      }
    } else if (requiresManualEdte) {
      // Fase 16 Módulo 1 y 2 (Condición 2): >= 5 materias -> SOLO entran las que el EDTE asignó manualmente a "Mesa examinadora"
      for (const ow of owedPriorSubjects) {
        if (ow.edteState === "A_INTENSIFICAR") {
          eligibleExamSubjectIds.add(ow.id);
        }
      }
    }

    summaries.set(studentId, {
      studentId,
      currentYearLevel,
      isCompletaCarrera,
      owedPriorSubjectIds: owedPriorSubjects.map((o) => o.id),
      owedCount,
      autoDefined,
      requiresManualEdte,
      eligibleExamSubjectIds,
    });
  }

  // Persistir definiciones automáticas (<= 4 adeudadas) en student_trajectory_definitions
  for (const up of autoTrajectoryUpserts) {
    await db
      .insert(schema.studentTrajectoryDefinitions)
      .values(up)
      .onConflictDoUpdate({
        target: [
          schema.studentTrajectoryDefinitions.schoolYearId,
          schema.studentTrajectoryDefinitions.studentId,
          schema.studentTrajectoryDefinitions.subjectId,
        ],
        set: {
          owedFromPrevious: true,
          edteState: "A_INTENSIFICAR",
          updatedAt: new Date(),
        },
      });
  }

  // Depurar exam_board_students existentes en el ciclo activo que violen las 3 condiciones estrictas
  const boardById = new Map(cycleBoards.map((b) => [b.id, b]));
  const boardIds = cycleBoards.map((b) => b.id);
  const existingBoardEntries = boardIds.length
    ? await db
        .select()
        .from(schema.examBoardStudents)
        .where(inArray(schema.examBoardStudents.boardId, boardIds))
    : [];

  const invalidEntryIds: string[] = [];
  for (const entry of existingBoardEntries) {
    const board = boardById.get(entry.boardId);
    if (!board) continue;
    if (board.boardCategory === "completa_carrera") continue;
    const sum = summaries.get(entry.studentId);
    if (!sum) {
      // Si el estudiante no está activo ni completa carrera, solo mantener si fue manual o ya calificado
      if (!entry.isManual && entry.condition === "PENDIENTE") invalidEntryIds.push(entry.id);
      continue;
    }

    // REGLA ABSOLUTA: Ningún estudiante puede figurar en actas de materias de su ciclo lectivo activo (ni superiores)
    if (!sum.isCompletaCarrera && (sum.currentYearLevel <= 1 || board.yearLevel >= sum.currentYearLevel)) {
      invalidEntryIds.push(entry.id);
      continue;
    }

    // Verificar las 3 condiciones únicas de inclusión
    const cond1Or2 = sum.eligibleExamSubjectIds.has(board.subjectId);
    const cond3Manual = Boolean(entry.isManual);
    if (!cond1Or2 && !cond3Manual) {
      invalidEntryIds.push(entry.id);
    }
  }

  if (invalidEntryIds.length > 0) {
    await db
      .delete(schema.examBoardStudents)
      .where(inArray(schema.examBoardStudents.id, invalidEntryIds));
  }

  // Asegurar que todos los candidatos válidos por Condición 1 o Condición 2 estén sincronizados en el Acta Volante de su materia adeudada
  const mutableBoards = [...cycleBoards];
  for (const sum of summaries.values()) {
    for (const subjId of sum.eligibleExamSubjectIds) {
      const subj = subjectById.get(subjId);
      if (!subj) continue;
      let boardsForSubj = mutableBoards.filter(
        (b) => b.subjectId === subjId && b.status === "abierta" && b.boardCategory !== "completa_carrera",
      );
      if (boardsForSubj.length === 0) {
        const { actaSequence, actaCode } = await generateNextActaCode(db, {
          schoolYearId: params.schoolYearId,
          cycleYear: params.cycleYear,
          subjectId: subjId,
          yearLevel: subj.yearLevel,
        });
        const [created] = await db
          .insert(schema.examBoards)
          .values({
            schoolYearId: params.schoolYearId,
            period: "DICIEMBRE",
            subjectId: subjId,
            yearLevel: subj.yearLevel,
            actaSequence,
            actaCode,
            examDate: `${params.cycleYear}-12-15`,
            examTime: "08:00",
            presidentStaffId: teacherBySubj.get(subjId) ?? null,
            createdBy: actor,
          })
          .returning();
        mutableBoards.push(created);
        boardsForSubj = [created];
      }

      for (const b of boardsForSubj) {
        await db
          .insert(schema.examBoardStudents)
          .values({
            boardId: b.id,
            studentId: sum.studentId,
            condition: "PENDIENTE",
            isManual: false,
          })
          .onConflictDoNothing();
      }
    }
  }

  return summaries;
}

/**
 * Devuelve únicamente los studentIds válidos (Condición 1 o Condición 2) para una materia dada.
 */
export async function getStrictExamBoardCandidatesForSubject(
  subjectId: string,
  activeCycle: { id: string; year: number },
  actorUserId?: string,
): Promise<string[]> {
  const summaries = await syncAutoEdteAndCleanExamBoards({
    schoolYearId: activeCycle.id,
    cycleYear: activeCycle.year,
    actorUserId,
  });
  const validIds: string[] = [];
  for (const sum of summaries.values()) {
    if (sum.eligibleExamSubjectIds.has(subjectId)) {
      validIds.push(sum.studentId);
    }
  }
  return validIds;
}
