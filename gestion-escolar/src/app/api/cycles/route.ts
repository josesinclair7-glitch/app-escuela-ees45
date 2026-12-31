import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import {
  computeAnnualClosure,
  computeExamBoardClosure,
  evaluateCycleClosureRule,
  type CycleClosureDecision,
} from "@/lib/grade-math";
import { syncStudentLibroMatriz } from "@/lib/libro-matriz";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";

interface OwedSubjectRef {
  subjectId: string;
  yearLevel: number;
  subjectNameUpper: string;
}

async function computeStudentCycleMetrics(schoolYearId: string, studentIds: string[]) {
  const db = await getDb();
  const approvedInCycleByStu = new Map<string, number>();
  const pendingAllByStu = new Map<string, number>();
  const owedSubjectsByStu = new Map<string, Map<string, OwedSubjectRef>>();

  if (studentIds.length === 0) {
    return { approvedInCycleByStu, pendingAllByStu, owedSubjectsByStu };
  }

  const [
    allAnnual,
    allOutcomes,
    trajDefs,
    examEntries,
    matrizEntries,
    activeEnrs,
    cycleCourseSubjects,
  ] = await Promise.all([
    db
      .select({
        studentId: schema.annualGrades.studentId,
        schoolYearId: schema.annualGrades.schoolYearId,
        courseSubjectId: schema.annualGrades.courseSubjectId,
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
        finalGrade: schema.annualGrades.finalGrade,
      })
      .from(schema.annualGrades)
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.annualGrades.courseSubjectId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .where(inArray(schema.annualGrades.studentId, studentIds)),
    db
      .select({
        studentId: schema.subjectOutcomes.studentId,
        schoolYearId: schema.subjectOutcomes.schoolYearId,
        subjectId: schema.subjects.id,
        subjectName: schema.subjects.name,
        yearLevel: schema.subjects.yearLevel,
        status: schema.subjectOutcomes.status,
      })
      .from(schema.subjectOutcomes)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.subjectOutcomes.subjectId))
      .where(inArray(schema.subjectOutcomes.studentId, studentIds)),
    db
      .select({
        studentId: schema.studentTrajectoryDefinitions.studentId,
        subjectId: schema.subjects.id,
        subjectName: schema.subjects.name,
        yearLevel: schema.studentTrajectoryDefinitions.yearLevel,
        owedFromPrevious: schema.studentTrajectoryDefinitions.owedFromPrevious,
        edteState: schema.studentTrajectoryDefinitions.edteState,
      })
      .from(schema.studentTrajectoryDefinitions)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.studentTrajectoryDefinitions.subjectId))
      .where(
        and(
          eq(schema.studentTrajectoryDefinitions.schoolYearId, schoolYearId),
          inArray(schema.studentTrajectoryDefinitions.studentId, studentIds),
        ),
      ),
    db
      .select({
        studentId: schema.examBoardStudents.studentId,
        subjectId: schema.subjects.id,
        subjectName: schema.subjects.name,
        yearLevel: schema.examBoards.yearLevel,
        agostoGrade: schema.examBoardStudents.agostoGrade,
        diciembreGrade: schema.examBoardStudents.diciembreGrade,
        febreroGrade: schema.examBoardStudents.febreroGrade,
        finalGrade: schema.examBoardStudents.finalGrade,
        condition: schema.examBoardStudents.condition,
      })
      .from(schema.examBoardStudents)
      .innerJoin(schema.examBoards, eq(schema.examBoards.id, schema.examBoardStudents.boardId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.examBoards.subjectId))
      .where(inArray(schema.examBoardStudents.studentId, studentIds)),
    db
      .select({
        studentId: schema.libroMatrizEntries.studentId,
        yearLevel: schema.libroMatrizEntries.yearLevel,
        subjectName: schema.libroMatrizEntries.subjectName,
        finalGrade: schema.libroMatrizEntries.finalGrade,
      })
      .from(schema.libroMatrizEntries)
      .where(inArray(schema.libroMatrizEntries.studentId, studentIds)),
    db
      .select({
        studentId: schema.enrollments.studentId,
        sectionId: schema.enrollments.sectionId,
      })
      .from(schema.enrollments)
      .where(
        and(
          eq(schema.enrollments.schoolYearId, schoolYearId),
          inArray(schema.enrollments.studentId, studentIds),
        ),
      ),
    db
      .select({
        id: schema.courseSubjects.id,
        sectionId: schema.courseSubjects.sectionId,
        subjectId: schema.subjects.id,
        subjectName: schema.subjects.name,
        yearLevel: schema.subjects.yearLevel,
      })
      .from(schema.courseSubjects)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .where(
        and(
          eq(schema.courseSubjects.schoolYearId, schoolYearId),
          eq(schema.courseSubjects.enabled, true),
        ),
      ),
  ]);

  const makeKey = (yr: number, name: string) => `${yr}::${name.trim().toUpperCase()}`;
  const approvedAllYearsByStu = new Map<string, Set<string>>();
  const approvedInCycleKeysByStu = new Map<string, Set<string>>();

  const markApproved = (sid: string, yr: number, name: string, inCurrentCycle = false) => {
    const k = makeKey(yr, name);
    const s = approvedAllYearsByStu.get(sid) ?? new Set<string>();
    s.add(k);
    approvedAllYearsByStu.set(sid, s);
    if (inCurrentCycle) {
      const cs = approvedInCycleKeysByStu.get(sid) ?? new Set<string>();
      cs.add(k);
      approvedInCycleKeysByStu.set(sid, cs);
    }
  };

  for (const m of matrizEntries) {
    const fg = m.finalGrade != null ? Number(m.finalGrade) : NaN;
    if (!Number.isNaN(fg) && fg >= 4) {
      markApproved(m.studentId, m.yearLevel, m.subjectName, false);
    }
  }

  for (const ag of allAnnual) {
    const closure = computeAnnualClosure({
      c1Prelim: ag.c1Prelim,
      c1Close: ag.c1Close,
      c2Prelim: ag.c2Prelim,
      c2Intensif1c: ag.c2Intensif1c,
      c2Close: ag.c2Close,
      intensifDic: ag.intensifDic,
      intensifFeb: ag.intensifFeb,
      obsC1: null,
      obsC2: null,
    });
    const fg = ag.finalGrade != null ? Number(ag.finalGrade) : null;
    const isApproved = closure.status === "acreditada" || (fg !== null && fg >= 4);
    if (isApproved) {
      markApproved(ag.studentId, ag.yearLevel, ag.subjectName, ag.schoolYearId === schoolYearId);
    }
  }

  for (const oc of allOutcomes) {
    if (oc.status === "acreditada") {
      markApproved(oc.studentId, oc.yearLevel, oc.subjectName, oc.schoolYearId === schoolYearId);
    }
  }

  for (const td of trajDefs) {
    if (td.edteState === "APROBADA") {
      markApproved(td.studentId, td.yearLevel, td.subjectName, false);
    }
  }

  for (const eb of examEntries) {
    const cls = computeExamBoardClosure({
      agostoGrade: eb.agostoGrade,
      diciembreGrade: eb.diciembreGrade,
      febreroGrade: eb.febreroGrade,
    });
    const hasInst = Boolean(eb.agostoGrade || eb.diciembreGrade || eb.febreroGrade);
    const isApproved = hasInst
      ? cls.shouldSyncApprovedToLibroMatriz
      : eb.condition === "APROBADO" && eb.finalGrade != null && Number(eb.finalGrade) >= 4;
    if (isApproved) {
      markApproved(eb.studentId, eb.yearLevel, eb.subjectName, false);
    }
  }

  const addOwedIfNotApproved = (sid: string, subjectId: string, yr: number, name: string) => {
    const k = makeKey(yr, name);
    if (approvedAllYearsByStu.get(sid)?.has(k)) return;
    const map = owedSubjectsByStu.get(sid) ?? new Map<string, OwedSubjectRef>();
    map.set(k, { subjectId, yearLevel: yr, subjectNameUpper: name.trim().toUpperCase() });
    owedSubjectsByStu.set(sid, map);
  };

  // 1. Materias de la sección actual en el ciclo que cierra (p. ej. todas las materias de 6.° Año)
  const csBySection = new Map<string, typeof cycleCourseSubjects>();
  for (const cs of cycleCourseSubjects) {
    const arr = csBySection.get(cs.sectionId) ?? [];
    arr.push(cs);
    csBySection.set(cs.sectionId, arr);
  }
  const excludedCurrentByStu = new Map<string, Set<string>>();
  for (const td of trajDefs) {
    if (td.edteState === "SIN_CURSAR" || td.edteState === "APROBADA") {
      const s = excludedCurrentByStu.get(td.studentId) ?? new Set<string>();
      s.add(makeKey(td.yearLevel, td.subjectName));
      excludedCurrentByStu.set(td.studentId, s);
    }
  }
  for (const enr of activeEnrs) {
    const secSubs = csBySection.get(enr.sectionId) ?? [];
    for (const cs of secSubs) {
      const k = makeKey(cs.yearLevel, cs.subjectName);
      if (excludedCurrentByStu.get(enr.studentId)?.has(k)) continue;
      addOwedIfNotApproved(enr.studentId, cs.subjectId, cs.yearLevel, cs.subjectName);
    }
  }

  // 2. Materias adeudadas de 1.° a 6.° Año en EDTE, Actas Volantes, subject_outcomes o annual_grades
  for (const td of trajDefs) {
    if (
      td.owedFromPrevious ||
      td.edteState === "A_INTENSIFICAR" ||
      td.edteState === "A_RECURSAR" ||
      td.edteState === "PENDIENTE_DEFINICION"
    ) {
      addOwedIfNotApproved(td.studentId, td.subjectId, td.yearLevel, td.subjectName);
    }
  }
  for (const eb of examEntries) {
    addOwedIfNotApproved(eb.studentId, eb.subjectId, eb.yearLevel, eb.subjectName);
  }
  for (const oc of allOutcomes) {
    if (oc.status === "pendiente") {
      addOwedIfNotApproved(oc.studentId, oc.subjectId, oc.yearLevel, oc.subjectName);
    }
  }
  for (const ag of allAnnual) {
    addOwedIfNotApproved(ag.studentId, ag.subjectId, ag.yearLevel, ag.subjectName);
  }

  for (const sid of studentIds) {
    approvedInCycleByStu.set(sid, approvedInCycleKeysByStu.get(sid)?.size ?? 0);
    pendingAllByStu.set(sid, owedSubjectsByStu.get(sid)?.size ?? 0);
  }

  return { approvedInCycleByStu, pendingAllByStu, owedSubjectsByStu };
}

/**
 * GET /api/cycles — Lista ciclos lectivos y previsualización de cierre del ciclo activo.
 */
export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "eoe", "preceptor"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const preview = searchParams.get("preview") === "true";

    if (preview && user.role !== "conduccion") {
      return NextResponse.json(
        { error: "El Cierre de Ciclo Lectivo es exclusivo del rol Conducción." },
        { status: 403 },
      );
    }

    const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const active = cycles.find((c) => c.status === "activo") ?? cycles[0];

    if (!preview || !active) {
      return NextResponse.json({ cycles, active });
    }

    const activeEnrollments = await db
      .select({
        enrollmentId: schema.enrollments.id,
        studentId: schema.students.id,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
        sectionId: schema.sections.id,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        shift: schema.sections.shift,
      })
      .from(schema.enrollments)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
      .where(
        and(
          eq(schema.enrollments.schoolYearId, active.id),
          eq(schema.enrollments.status, "activa"),
          isNull(schema.students.deletedAt),
        ),
      );

    const stuIds = activeEnrollments.map((e) => e.studentId);
    const { approvedInCycleByStu, pendingAllByStu } = await computeStudentCycleMetrics(active.id, stuIds);

    const items = activeEnrollments.map((e) => {
      const approvedInCycle = approvedInCycleByStu.get(e.studentId) ?? 0;
      const pendingCount = pendingAllByStu.get(e.studentId) ?? 0;
      const rule = evaluateCycleClosureRule({
        yearLevel: e.yearLevel,
        approvedInCycle,
        totalPendingAllYears: pendingCount,
      });
      return {
        ...e,
        approvedInCycle,
        pendingCount,
        defaultDecision: rule.decision,
      };
    });

    return NextResponse.json({
      cycles,
      active,
      nextYear: active.year + 1,
      preview: {
        total: items.length,
        promocionan: items.filter((i) => i.defaultDecision === "promociona").length,
        permanecen: items.filter((i) => i.defaultDecision === "permanece").length,
        egresan: items.filter((i) => i.defaultDecision === "egresa").length,
        completaCarrera: items.filter((i) => i.defaultDecision === "completa_carrera").length,
        items: items.sort(
          (a, b) => a.yearLevel - b.yearLevel || a.lastName.localeCompare(b.lastName, "es"),
        ),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * POST /api/cycles — Correcciones 10 Punto 5:
 * Proceso Automatizado de Cierre de Ciclo Lectivo (Doble confirmación, Backup automático, Archivo inmutable,
 * Volcado a Libro Matriz, Regla 1°-5° >=1 aprobada / 6° Egresado vs Completa Carrera, Clonado Docente y Accesos).
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const db = await getDb();

    // 1. Seguridad y doble confirmación obligatoria
    const confirmationText = String(body.confirmationText ?? "").trim().toUpperCase();
    const confirmationPassword = String(body.confirmationPassword ?? "").trim();
    if (confirmationText !== "CERRAR CICLO") {
      return NextResponse.json(
        { error: 'Confirmación inválida: debe escribir exactamente "CERRAR CICLO" para proceder.' },
        { status: 400 },
      );
    }
    const expectedPwd = process.env.CLOSE_CYCLE_PASSWORD;
    if (expectedPwd) {
      if (confirmationPassword !== expectedPwd) {
        return NextResponse.json({ error: "Contraseña directiva incorrecta." }, { status: 403 });
      }
    } else if (confirmationPassword.length < 4) {
      return NextResponse.json(
        { error: "Debe ingresar su contraseña de confirmación (mínimo 4 caracteres)." },
        { status: 400 },
      );
    }

    const fromYear = Number(body.fromYear ?? 2026);
    const toYear = Number(body.toYear ?? fromYear + 1);
    const overrides: Record<string, { decision: CycleClosureDecision; division?: string }> =
      body.overrides ?? {};

    const [sourceCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.year, fromYear))
      .limit(1);
    if (!sourceCycle) return NextResponse.json({ error: `Ciclo ${fromYear} no encontrado` }, { status: 404 });
    if (sourceCycle.status === "cerrado") {
      return NextResponse.json({ error: `El ciclo ${fromYear} ya se encuentra cerrado` }, { status: 409 });
    }

    // 2. Respaldo automático y Archivo Histórico Inmutable antes de modificar la base de datos
    const [snapStudents, snapEnrollments, snapGrades, snapAttendance, snapInterventions] = await Promise.all([
      db.select().from(schema.students),
      db.select().from(schema.enrollments).where(eq(schema.enrollments.schoolYearId, sourceCycle.id)),
      db.select().from(schema.annualGrades).where(eq(schema.annualGrades.schoolYearId, sourceCycle.id)),
      db.select().from(schema.attendanceInstitutional).where(eq(schema.attendanceInstitutional.schoolYearId, sourceCycle.id)),
      db.select().from(schema.interventions),
    ]);

    const backupDir = path.resolve(process.cwd(), "..", ".gei-data", "backups");
    fs.mkdirSync(backupDir, { recursive: true });
    const backupFile = path.join(backupDir, `cycle_${fromYear}_${Date.now()}.json`);
    fs.writeFileSync(
      backupFile,
      JSON.stringify(
        {
          archivedAt: new Date().toISOString(),
          closedBy: user.email,
          cycle: sourceCycle,
          counts: {
            students: snapStudents.length,
            enrollments: snapEnrollments.length,
            annualGrades: snapGrades.length,
            attendance: snapAttendance.length,
            interventions: snapInterventions.length,
          },
          students: snapStudents,
          enrollments: snapEnrollments,
          annualGrades: snapGrades,
          attendanceInstitutional: snapAttendance,
          interventions: snapInterventions,
        },
        null,
        2,
      ),
      "utf-8",
    );

    await db
      .insert(schema.settings)
      .values({
        key: `cycle_archive_${fromYear}`,
        value: {
          archivedAt: new Date().toISOString(),
          backupFile,
          closedBy: user.email,
          counts: {
            students: snapStudents.length,
            enrollments: snapEnrollments.length,
            annualGrades: snapGrades.length,
            attendance: snapAttendance.length,
            interventions: snapInterventions.length,
          },
        },
        updatedBy: user.id,
      })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: {
          value: {
            archivedAt: new Date().toISOString(),
            backupFile,
            closedBy: user.email,
          },
          updatedBy: user.id,
          updatedAt: new Date(),
        },
      });

    // 3. Crear o recuperar ciclo destino (ej. 2027)
    let [targetCycle] = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.year, toYear)).limit(1);
    if (!targetCycle) {
      [targetCycle] = await db
        .insert(schema.schoolYears)
        .values({
          year: toYear,
          status: "activo",
          startDate: `${toYear}-03-01`,
          endDate: `${toYear}-12-18`,
          notes: `Ciclo Lectivo ${toYear} abierto por cierre del ciclo ${fromYear}`,
        })
        .returning();
    } else {
      await db.update(schema.schoolYears).set({ status: "activo" }).where(eq(schema.schoolYears.id, targetCycle.id));
    }

    // 4. Clonar secciones activas del ciclo origen en el ciclo destino
    const sourceSections = await db
      .select()
      .from(schema.sections)
      .where(eq(schema.sections.schoolYearId, sourceCycle.id));

    const targetSectionMap = new Map<string, string>();
    const sourceToTargetSectionId = new Map<string, string>();
    for (const s of sourceSections) {
      const existing = await db
        .select()
        .from(schema.sections)
        .where(
          and(
            eq(schema.sections.schoolYearId, targetCycle.id),
            eq(schema.sections.yearLevel, s.yearLevel),
            eq(schema.sections.divisionLetter, s.divisionLetter),
          ),
        )
        .limit(1);
      if (existing.length) {
        targetSectionMap.set(`${s.yearLevel}-${s.divisionLetter}`, existing[0].id);
        sourceToTargetSectionId.set(s.id, existing[0].id);
      } else {
        const [ins] = await db
          .insert(schema.sections)
          .values({
            schoolYearId: targetCycle.id,
            yearLevel: s.yearLevel,
            divisionLetter: s.divisionLetter,
            divisionNumber: s.divisionNumber,
            shift: s.shift,
            orientation: s.orientation,
            status: s.status,
          })
          .returning();
        targetSectionMap.set(`${s.yearLevel}-${s.divisionLetter}`, ins.id);
        sourceToTargetSectionId.set(s.id, ins.id);
      }
    }

    // 5. Continuidad Docente y de Accesos: clonar `course_subjects` y `teaching_assignments` (planta docente, materias y horarios)
    const sourceCourseSubjects = await db
      .select()
      .from(schema.courseSubjects)
      .where(eq(schema.courseSubjects.schoolYearId, sourceCycle.id));

    const sourceCsIds = sourceCourseSubjects.map((c) => c.id);
    const sourceAssignments = sourceCsIds.length
      ? await db
          .select()
          .from(schema.teachingAssignments)
          .where(
            and(
              inArray(schema.teachingAssignments.courseSubjectId, sourceCsIds),
              eq(schema.teachingAssignments.active, true),
            ),
          )
      : [];

    let clonedAssignments = 0;
    for (const cs of sourceCourseSubjects) {
      const targetSecId = sourceToTargetSectionId.get(cs.sectionId);
      if (!targetSecId) continue;

      const [existingCs] = await db
        .select()
        .from(schema.courseSubjects)
        .where(
          and(
            eq(schema.courseSubjects.schoolYearId, targetCycle.id),
            eq(schema.courseSubjects.sectionId, targetSecId),
            eq(schema.courseSubjects.subjectId, cs.subjectId),
          ),
        )
        .limit(1);

      const targetCsId = existingCs
        ? existingCs.id
        : (
            await db
              .insert(schema.courseSubjects)
              .values({
                schoolYearId: targetCycle.id,
                sectionId: targetSecId,
                subjectId: cs.subjectId,
                weeklyModules: cs.weeklyModules,
                enabled: cs.enabled,
              })
              .returning()
          )[0].id;

      const asgsForCs = sourceAssignments.filter((a) => a.courseSubjectId === cs.id);
      for (const a of asgsForCs) {
        await db
          .insert(schema.teachingAssignments)
          .values({
            courseSubjectId: targetCsId,
            staffId: a.staffId,
            hasSubstitute: a.hasSubstitute,
            substituteStaffId: a.substituteStaffId,
            revista: a.revista,
            schedule: a.schedule,
            active: true,
          })
          .onConflictDoNothing();
        clonedAssignments++;
      }
    }

    // 6. Clonar reglas normativas al nuevo ciclo
    const sourceRules = await db
      .select()
      .from(schema.academicRules)
      .where(eq(schema.academicRules.schoolYear, fromYear));
    for (const r of sourceRules) {
      await db
        .insert(schema.academicRules)
        .values({
          code: r.code,
          schoolYear: toYear,
          name: r.name,
          description: r.description,
          category: r.category,
          normReference: r.normReference,
          article: r.article,
          validFrom: r.validFrom,
          status: r.status,
          value: r.value,
          version: 1,
          verifiedSource: r.verifiedSource,
          updatedBy: user.id,
        })
        .onConflictDoNothing();
    }

    // 7. Volcado al Libro Matriz + Promoción / Permanencia / Egreso / Completa Carrera
    const activeEnrollments = await db
      .select({
        enrollmentId: schema.enrollments.id,
        studentId: schema.students.id,
        sectionId: schema.sections.id,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
      })
      .from(schema.enrollments)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
      .where(
        and(
          eq(schema.enrollments.schoolYearId, sourceCycle.id),
          eq(schema.enrollments.status, "activa"),
          isNull(schema.students.deletedAt),
        ),
      );

    const stuIds = activeEnrollments.map((e) => e.studentId);
    const { approvedInCycleByStu, pendingAllByStu, owedSubjectsByStu } = await computeStudentCycleMetrics(
      sourceCycle.id,
      stuIds,
    );

    const today = new Date().toISOString().slice(0, 10);
    let promoted = 0;
    let graduated = 0;
    let completaCarrera = 0;
    let stayed = 0;

    for (const e of activeEnrollments) {
      // Volcar y consolidar calificaciones definitivas en Libro Matriz digital
      await syncStudentLibroMatriz(e.studentId, user.id);

      const ov = overrides[e.studentId];
      const computedRule = evaluateCycleClosureRule({
        yearLevel: e.yearLevel,
        approvedInCycle: approvedInCycleByStu.get(e.studentId) ?? 0,
        totalPendingAllYears: pendingAllByStu.get(e.studentId) ?? 0,
      });
      const decision: CycleClosureDecision = ov?.decision ?? computedRule.decision;

      // Finalizar inscripción del ciclo cerrado
      await db
        .update(schema.enrollments)
        .set({ status: "finalizada", outcome: decision, endDate: today })
        .where(eq(schema.enrollments.id, e.enrollmentId));

      if (decision === "egresa") {
        await db
          .update(schema.students)
          .set({ status: "egresado", updatedAt: new Date() })
          .where(eq(schema.students.id, e.studentId));
        await db.insert(schema.enrollmentMovements).values({
          studentId: e.studentId,
          schoolYearId: sourceCycle.id,
          type: "egreso",
          fromSectionId: e.sectionId,
          date: today,
          reason: `Egresado Titulado (0 materias adeudadas en los 6 años) — Ciclo ${fromYear}`,
          userId: user.id,
        });
        graduated++;
      } else if (decision === "completa_carrera") {
        const stuOwed = [...(owedSubjectsByStu.get(e.studentId)?.values() ?? [])];
        await db
          .update(schema.students)
          .set({ status: "completa_carrera", updatedAt: new Date() })
          .where(eq(schema.students.id, e.studentId));
        await db.insert(schema.enrollmentMovements).values({
          studentId: e.studentId,
          schoolYearId: sourceCycle.id,
          type: "egreso",
          fromSectionId: e.sectionId,
          date: today,
          reason: `Egresado Completa Carrera (${stuOwed.length} materia/s adeudada/s entre 1.° y 6.° año) — Ciclo ${fromYear}`,
          userId: user.id,
        });
        // Dejar inicializadas sus materias adeudadas en el siguiente ciclo lectivo para mesas examinadoras / finalización
        for (const ow of stuOwed) {
          await db
            .insert(schema.studentTrajectoryDefinitions)
            .values({
              schoolYearId: targetCycle.id,
              studentId: e.studentId,
              subjectId: ow.subjectId,
              yearLevel: ow.yearLevel,
              owedFromPrevious: true,
              edteState: "PENDIENTE_DEFINICION",
              updatedBy: user.id,
            })
            .onConflictDoNothing();
        }
        completaCarrera++;
      } else {
        const nextLevel = decision === "promociona" ? Math.min(6, e.yearLevel + 1) : e.yearLevel;
        const preferredDiv = ov?.division ?? (nextLevel >= 3 ? "A" : e.divisionLetter);
        const destSecId =
          targetSectionMap.get(`${nextLevel}-${preferredDiv}`) ??
          targetSectionMap.get(`${nextLevel}-A`);
        if (destSecId) {
          await db
            .insert(schema.enrollments)
            .values({
              studentId: e.studentId,
              schoolYearId: targetCycle.id,
              sectionId: destSecId,
              status: "activa",
              condition: decision === "promociona" ? "CONTINÚA AÑO ESTUDIO SIGUIENTE" : "CONTINÚA EN EL MISMO AÑO DE ESTUDIO",
              startDate: `${toYear}-03-01`,
            })
            .onConflictDoNothing();

          await db.insert(schema.enrollmentMovements).values({
            studentId: e.studentId,
            schoolYearId: targetCycle.id,
            type: decision === "promociona" ? "promocion" : "permanencia",
            fromSectionId: e.sectionId,
            toSectionId: destSecId,
            date: today,
            reason: `Cierre de ciclo ${fromYear} → ${toYear}`,
            userId: user.id,
          });
        }
        if (decision === "promociona") promoted++;
        else stayed++;
      }
    }

    // 8. Cerrar todos los períodos de evaluación del ciclo finalizado y cerrar el ciclo
    await db
      .update(schema.evaluationPeriods)
      .set({ status: "cerrado" })
      .where(eq(schema.evaluationPeriods.schoolYearId, sourceCycle.id));

    await db
      .update(schema.schoolYears)
      .set({ status: "cerrado", closedAt: new Date(), closedBy: user.id })
      .where(eq(schema.schoolYears.id, sourceCycle.id));

    await db
      .insert(schema.settings)
      .values({ key: "activeCycleYear", value: toYear, updatedBy: user.id })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: { value: toYear, updatedBy: user.id, updatedAt: new Date() },
      });

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "cycle.close_and_promote",
      entity: "school_years",
      entityId: sourceCycle.id,
      after: { fromYear, toYear, promoted, graduated, completaCarrera, stayed, clonedAssignments, backupFile },
    });

    return NextResponse.json({
      ok: true,
      fromYear,
      toYear,
      backupFile,
      summary: {
        promoted,
        graduated,
        completaCarrera,
        stayed,
        clonedAssignments,
        totalProcessed: activeEnrollments.length,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
