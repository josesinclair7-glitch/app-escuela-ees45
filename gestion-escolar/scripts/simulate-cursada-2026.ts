import assert from "node:assert/strict";
import { and, asc, eq, ilike, inArray, isNull } from "drizzle-orm";
import { openCliDb, schema } from "./db-cli";
import {
  computeAnnualClosure,
  evaluateCycleClosureRule,
  getSequentialGradeLocks,
  type AnnualGradeFields,
} from "../src/lib/grade-math";
import { sortByOfficialSubjectOrder } from "../src/lib/subject-order";

/** PRNG determinístico (Mulberry32) para resultados realistas, reproducibles y auditables. */
function createRng(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

function shuffleInPlace<T>(rng: () => number, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

type SimProfile = "SOBRESALIENTE" | "REGULAR_TOTAL" | "TRAYECTORIA_MIXTA" | "SIN_APROBADAS";

function coherentPrelim(rng: () => number, cuatGrade: number, isSobresaliente = false): "TEA" | "TEP" | "TED" {
  if (isSobresaliente || cuatGrade >= 8) return "TEA";
  if (cuatGrade === 7) return rng() < 0.78 ? "TEA" : "TEP";
  if (cuatGrade >= 4) return "TEP";
  return "TED";
}

/**
 * Fase 15 Módulo 1 — Reglas estrictas de carga en CURSADAS:
 *  - Intensificación 1.° Cuatrimestre (c2Intensif1c): ÚNICAMENTE 7, 8, 9 o 10 (o null si no aprobó Int.1°C / no correspondía).
 *  - Diciembre (intensifDic): ÚNICAMENTE 1..10 o "CI" (sin "Ausente").
 *  - Febrero (intensifFeb): ÚNICAMENTE 1..10 (sin "Ausente" ni "CI"; obligatorio si Diciembre fue 1..3 o "CI").
 */
function generateApprovedSubjectRow(
  rng: () => number,
  mode: "sobresaliente" | "directa_regular" | "intensif_1c" | "diciembre" | "febrero",
): Omit<AnnualGradeFields, "finalGrade"> {
  if (mode === "sobresaliente") {
    const c1 = randInt(rng, 8, 10);
    const c2 = randInt(rng, 8, 10);
    return {
      c1Prelim: "TEA",
      c1Close: c1,
      c2Prelim: "TEA",
      c2Intensif1c: null,
      c2Close: c2,
      intensifDic: null,
      intensifFeb: null,
      obsC1: "Trayectoria destacada y sostenida.",
      obsC2: "Excelente desempeño anual.",
    };
  }

  if (mode === "directa_regular") {
    const c1 = randInt(rng, 7, 8);
    const c2 = randInt(rng, 7, 8);
    return {
      c1Prelim: coherentPrelim(rng, c1),
      c1Close: c1,
      c2Prelim: coherentPrelim(rng, c2),
      c2Intensif1c: null,
      c2Close: c2,
      intensifDic: null,
      intensifFeb: null,
      obsC1: null,
      obsC2: null,
    };
  }

  if (mode === "intensif_1c") {
    // 1°C desaprobado (4..6) -> recupera en Intensificación 1°C con nota estricta entre 7 y 10 + 2°C aprobado (7..8)
    const c1 = randInt(rng, 4, 6);
    const int1 = randInt(rng, 7, 10);
    const c2 = randInt(rng, 7, 8);
    return {
      c1Prelim: coherentPrelim(rng, c1),
      c1Close: c1,
      c2Prelim: coherentPrelim(rng, c2),
      c2Intensif1c: String(int1),
      c2Close: c2,
      intensifDic: null,
      intensifFeb: null,
      obsC1: "Saberes del 1.° Cuatrimestre en proceso.",
      obsC2: "Acreditó saberes del 1.°C en Intensificación (7 a 10).",
    };
  }

  if (mode === "diciembre") {
    const pattern = rng();
    let c1: number;
    let int1c: string | null;
    let c2: number;
    if (pattern < 0.45) {
      // Aprobó 1°C (7..8) pero desaprobó 2°C (4..6)
      c1 = randInt(rng, 7, 8);
      int1c = null;
      c2 = randInt(rng, 4, 6);
    } else if (pattern < 0.75) {
      // Desaprobó 1°C (4..6), recuperó Int.1°C con 7..9, pero desaprobó 2°C (4..6)
      c1 = randInt(rng, 4, 6);
      int1c = String(randInt(rng, 7, 9));
      c2 = randInt(rng, 4, 6);
    } else {
      // Desaprobó 1°C (4..6), no acreditó en Int.1°C (null -> pasa a Diciembre), y 2°C (5..7)
      c1 = randInt(rng, 4, 6);
      int1c = null;
      c2 = randInt(rng, 5, 7);
    }
    const dic = randInt(rng, 4, 8);
    return {
      c1Prelim: coherentPrelim(rng, c1),
      c1Close: c1,
      c2Prelim: coherentPrelim(rng, c2),
      c2Intensif1c: int1c,
      c2Close: c2,
      intensifDic: String(dic),
      intensifFeb: null,
      obsC1: c1 < 7 ? "Requiere intensificación de saberes." : null,
      obsC2: "Pasa a período de intensificación de Diciembre.",
    };
  }

  // mode === "febrero": desaprueba cursada, en Diciembre obtiene 1..3 o "CI", y aprueba Febrero con 4..8
  const c1 = randInt(rng, 3, 6);
  const c2 = randInt(rng, 4, 6);
  const dicFail = rng() < 0.4 ? "CI" : String(randInt(rng, 2, 3));
  const febPass = randInt(rng, 4, 8);
  return {
    c1Prelim: coherentPrelim(rng, c1),
    c1Close: c1,
    c2Prelim: coherentPrelim(rng, c2),
    c2Intensif1c: null,
    c2Close: c2,
    intensifDic: dicFail,
    intensifFeb: String(febPass),
    obsC1: "Saberes pendientes de acreditación.",
    obsC2: "Acredita la asignatura en la instancia de Febrero.",
  };
}

/**
 * Genera una fila anual coherente para una materia DESAPROBADA al cierre de Febrero:
 *  - Int. 1°C: null (no alcanzó el 7..10 requerido)
 *  - Diciembre: 1..3 o "CI" (sin "Ausente")
 *  - Febrero: 1..3 numérico obligatorio (sin "Ausente")
 */
function generateFailedSubjectRow(
  rng: () => number,
  severeProfile: boolean,
): Omit<AnnualGradeFields, "finalGrade"> {
  const c1 = severeProfile ? randInt(rng, 1, 5) : randInt(rng, 2, 7);
  const c2 = c1 >= 7 ? randInt(rng, 2, 5) : severeProfile ? randInt(rng, 1, 4) : randInt(rng, 2, 6);

  const dicFail = rng() < (severeProfile ? 0.5 : 0.38) ? "CI" : String(randInt(rng, 1, 3));
  const febFail = String(randInt(rng, 1, 3));

  return {
    c1Prelim: coherentPrelim(rng, c1),
    c1Close: c1,
    c2Prelim: coherentPrelim(rng, c2),
    c2Intensif1c: null,
    c2Close: c2,
    intensifDic: dicFail,
    intensifFeb: febFail,
    obsC1: c1 < 7 ? "Trayectoria con saberes pendientes." : null,
    obsC2: "Adeuda la materia tras el período de intensificación de Febrero.",
  };
}

async function main() {
  const { db, close } = await openCliDb();
  try {
    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);
    assert.ok(activeCycle, "No se encontró un ciclo lectivo activo (2026).");

    const [conduccionUser] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.role, "conduccion"))
      .limit(1);
    const actorId = conduccionUser?.id ?? "00000000-0000-0000-0000-000000000000";

    // ─── Fase 15 Módulo 4 y 5: Limpieza de "Proyectos de Investigación en Ciencias Sociales" duplicada y "Desvinculado" ───
    await db
      .delete(schema.libroMatrizEntries)
      .where(ilike(schema.libroMatrizEntries.subjectName, "PROYECTOS DE INVESTIGAC%"));
    await db
      .update(schema.studentPpiProfiles)
      .set({ classification: "NINGUNO", autoDesvinculado: false })
      .where(eq(schema.studentPpiProfiles.classification, "Desvinculado"));

    // ─────────────────── 1. LIMPIEZA PREVIA: MESAS EXAMINADORAS / ACTAS VOLANTES ───────────────────
    const cycleBoards = await db
      .select({ id: schema.examBoards.id })
      .from(schema.examBoards)
      .where(eq(schema.examBoards.schoolYearId, activeCycle.id));
    const cycleBoardIds = cycleBoards.map((b) => b.id);

    let clearedBoardEntries = 0;
    if (cycleBoardIds.length > 0) {
      const existingBoardStudents = await db
        .select({ id: schema.examBoardStudents.id })
        .from(schema.examBoardStudents)
        .where(inArray(schema.examBoardStudents.boardId, cycleBoardIds));
      clearedBoardEntries = existingBoardStudents.length;

      await db
        .update(schema.examBoardStudents)
        .set({
          agostoGrade: null,
          agostoGradedBy: null,
          diciembreGrade: null,
          diciembreGradedBy: null,
          febreroGrade: null,
          febreroGradedBy: null,
          finalGrade: null,
          finalGradedBy: null,
          finalPendingSaberes: null,
          condition: "PENDIENTE",
          updatedAt: new Date(),
        })
        .where(inArray(schema.examBoardStudents.boardId, cycleBoardIds));
    }

    await db
      .delete(schema.libroMatrizEntries)
      .where(eq(schema.libroMatrizEntries.manualOverride, false));

    const prevOutcomes = await db
      .select({ id: schema.subjectOutcomes.id })
      .from(schema.subjectOutcomes)
      .where(eq(schema.subjectOutcomes.schoolYearId, activeCycle.id));
    if (prevOutcomes.length > 0) {
      await db
        .delete(schema.intensifications)
        .where(
          inArray(
            schema.intensifications.outcomeId,
            prevOutcomes.map((o) => o.id),
          ),
        );
    }
    await db
      .delete(schema.annualGrades)
      .where(eq(schema.annualGrades.schoolYearId, activeCycle.id));
    await db
      .delete(schema.subjectOutcomes)
      .where(eq(schema.subjectOutcomes.schoolYearId, activeCycle.id));

    // ─────────────────── 2. NÓMINA Y MATERIAS EN ORDEN OFICIAL POR AÑO ───────────────────
    const sections = await db
      .select()
      .from(schema.sections)
      .where(and(eq(schema.sections.schoolYearId, activeCycle.id), eq(schema.sections.status, "activa")))
      .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber));

    const allCs = await db
      .select({
        id: schema.courseSubjects.id,
        sectionId: schema.courseSubjects.sectionId,
        subjectId: schema.subjects.id,
        subjectName: schema.subjects.name,
        subjectCode: schema.subjects.code,
        yearLevel: schema.subjects.yearLevel,
        enabled: schema.courseSubjects.enabled,
      })
      .from(schema.courseSubjects)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .where(and(eq(schema.courseSubjects.schoolYearId, activeCycle.id), eq(schema.courseSubjects.enabled, true)));

    const activeEnrs = await db
      .select({
        studentId: schema.students.id,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        sectionId: schema.enrollments.sectionId,
      })
      .from(schema.enrollments)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .where(
        and(
          eq(schema.enrollments.schoolYearId, activeCycle.id),
          eq(schema.enrollments.status, "activa"),
          isNull(schema.students.deletedAt),
        ),
      )
      .orderBy(asc(schema.students.lastName), asc(schema.students.firstName));

    const edteDefs = await db
      .select()
      .from(schema.studentTrajectoryDefinitions)
      .where(eq(schema.studentTrajectoryDefinitions.schoolYearId, activeCycle.id));

    const rng = createRng(20260045);

    const profileCounts: Record<SimProfile, number> = {
      SOBRESALIENTE: 0,
      REGULAR_TOTAL: 0,
      TRAYECTORIA_MIXTA: 0,
      SIN_APROBADAS: 0,
    };

    let totalSimulatedPairs = 0;
    let totalApprovedPairs = 0;
    let totalLibroMatrizSynced = 0;
    let dicCiCount = 0;

    const sectionStatsSummary: Array<{
      sectionLabel: string;
      students: number;
      subjects: number;
      approvedPairs: number;
      totalPairs: number;
      approvalPct: number;
    }> = [];

    for (const sec of sections) {
      const secStudents = activeEnrs.filter((e) => e.sectionId === sec.id);
      const secSubjects = sortByOfficialSubjectOrder(
        allCs.filter((c) => c.sectionId === sec.id),
        (c) => c.subjectName,
        () => sec.yearLevel,
        (c) => c.subjectCode,
      );

      const nStu = secStudents.length;
      if (nStu === 0 || secSubjects.length === 0) continue;

      const nSobr = Math.max(1, Math.round(nStu * 0.18));
      const nSin = Math.max(1, Math.round(nStu * 0.08));
      const nReg = Math.max(2, Math.round(nStu * 0.26));
      const nMix = Math.max(1, nStu - nSobr - nSin - nReg);

      const bucket: SimProfile[] = [
        ...Array(nSobr).fill("SOBRESALIENTE"),
        ...Array(nReg).fill("REGULAR_TOTAL"),
        ...Array(nMix).fill("TRAYECTORIA_MIXTA"),
        ...Array(nSin).fill("SIN_APROBADAS"),
      ];
      while (bucket.length < nStu) bucket.push("TRAYECTORIA_MIXTA");
      bucket.length = nStu;
      shuffleInPlace(rng, bucket);

      let secApprovedPairs = 0;
      let secTotalPairs = 0;

      for (let idx = 0; idx < secStudents.length; idx++) {
        const stu = secStudents[idx];
        const profile = bucket[idx];
        profileCounts[profile]++;

        const stuEdte = edteDefs.filter((d) => d.studentId === stu.studentId);
        const regularForStu = secSubjects.filter((cs) => {
          const d = stuEdte.find((x) => x.subjectId === cs.subjectId);
          return !(d && (d.edteState === "SIN_CURSAR" || d.edteState === "APROBADA"));
        });
        const extraRecurseCsIds = stuEdte
          .filter((d) => d.edteState === "A_RECURSAR" && d.recurseCourseSubjectId)
          .map((d) => d.recurseCourseSubjectId!)
          .filter((csId) => !regularForStu.some((r) => r.id === csId));
        const extraRecurseSubs = allCs.filter((c) => extraRecurseCsIds.includes(c.id));
        const seenSubjectIds = new Set<string>();
        const studentSubjects = [...regularForStu, ...extraRecurseSubs].filter((cs) => {
          if (seenSubjectIds.has(cs.subjectId)) return false;
          seenSubjectIds.add(cs.subjectId);
          return true;
        });

        const mCount = studentSubjects.length;
        if (mCount === 0) continue;

        const indices = studentSubjects.map((_, i) => i);
        shuffleInPlace(rng, indices);

        const failedIndexSet = new Set<number>();
        if (profile === "SIN_APROBADAS") {
          for (const i of indices) failedIndexSet.add(i);
        } else if (profile === "TRAYECTORIA_MIXTA") {
          const owedOptions = mCount >= 10 ? [2, 3, 4, 4, 5, 6] : [1, 2, 3, 3, 4, 5];
          const rawOwed = pick(rng, owedOptions);
          const owedCount = Math.min(mCount - 1, Math.max(1, rawOwed));
          for (let k = 0; k < owedCount; k++) {
            failedIndexSet.add(indices[k]);
          }
        }

        const [existingFolio] = await db
          .select()
          .from(schema.libroMatrizFolios)
          .where(eq(schema.libroMatrizFolios.studentId, stu.studentId))
          .limit(1);
        if (!existingFolio) {
          await db
            .insert(schema.libroMatrizFolios)
            .values({
              studentId: stu.studentId,
              bookNumber: "I",
              folioNumber: stu.legajo.replace(/\D/g, "") || "1",
              birthPlace: "Longchamps",
              birthProvince: "Provincia de Bs. As.",
              titleName: "Bachiller en Ciencias Sociales.",
              jurisdictionalNorm: "Resolución Conjunta 1650/24",
              issueCity: "Longchamps",
            })
            .onConflictDoNothing();
        }

        for (let sIdx = 0; sIdx < studentSubjects.length; sIdx++) {
          const cs = studentSubjects[sIdx];
          const shouldFail = failedIndexSet.has(sIdx);

          let rowFields: Omit<AnnualGradeFields, "finalGrade">;
          if (shouldFail) {
            rowFields = generateFailedSubjectRow(rng, profile === "SIN_APROBADAS");
          } else if (profile === "SOBRESALIENTE") {
            rowFields = generateApprovedSubjectRow(rng, "sobresaliente");
          } else {
            const roll = rng();
            const mode =
              roll < 0.5
                ? "directa_regular"
                : roll < 0.7
                  ? "intensif_1c"
                  : roll < 0.88
                    ? "diciembre"
                    : "febrero";
            rowFields = generateApprovedSubjectRow(rng, mode);
          }

          // Verificaciones estrictas de Fase 15 Módulo 1
          if (rowFields.c2Intensif1c !== null) {
            assert.ok(
              ["7", "8", "9", "10"].includes(rowFields.c2Intensif1c),
              `Int. 1°C inválida: ${rowFields.c2Intensif1c}`,
            );
          }
          if (rowFields.intensifDic !== null) {
            assert.ok(
              ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "CI"].includes(rowFields.intensifDic),
              `Diciembre inválido: ${rowFields.intensifDic}`,
            );
            if (rowFields.intensifDic === "CI") {
              dicCiCount++;
              assert.ok(rowFields.intensifFeb !== null, "Todo CI en Diciembre debe recibir nota 1..10 en Febrero");
            }
          }
          if (rowFields.intensifFeb !== null) {
            assert.ok(
              ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"].includes(rowFields.intensifFeb),
              `Febrero inválido: ${rowFields.intensifFeb}`,
            );
          }

          const locks = getSequentialGradeLocks(rowFields);
          assert.equal(locks.c1Close.allowed, true);
          assert.equal(locks.c2Close.allowed, true);
          if (rowFields.c2Intensif1c !== null) assert.equal(locks.c2Intensif1c.allowed, true);
          if (rowFields.intensifDic !== null) assert.equal(locks.intensifDic.allowed, true);
          if (rowFields.intensifFeb !== null) assert.equal(locks.intensifFeb.allowed, true);

          const closure = computeAnnualClosure(rowFields);
          if (shouldFail) {
            assert.equal(closure.status, "pendiente");
            assert.ok(closure.finalGrade !== null && closure.finalGrade >= 1 && closure.finalGrade <= 3);
          } else {
            assert.equal(closure.status, "acreditada");
            assert.ok(closure.finalGrade !== null && closure.finalGrade >= 4);
          }

          const [insertedGrade] = await db
            .insert(schema.annualGrades)
            .values({
              schoolYearId: activeCycle.id,
              courseSubjectId: cs.id,
              studentId: stu.studentId,
              c1Prelim: rowFields.c1Prelim,
              c1Close: rowFields.c1Close,
              c2Prelim: rowFields.c2Prelim,
              c2Intensif1c: rowFields.c2Intensif1c,
              c2Close: rowFields.c2Close,
              intensifDic: rowFields.intensifDic,
              intensifFeb: rowFields.intensifFeb,
              finalGrade: closure.finalNumericStr,
              obsC1: rowFields.obsC1,
              obsC2: rowFields.obsC2,
              recordedBy: actorId,
              updatedBy: actorId,
            })
            .returning({ id: schema.annualGrades.id });

          await db
            .insert(schema.subjectOutcomes)
            .values({
              studentId: stu.studentId,
              subjectId: cs.subjectId,
              schoolYearId: activeCycle.id,
              courseSubjectId: cs.id,
              status: closure.status,
              finalGrade: closure.finalNumericStr,
              accreditedAt: closure.status === "acreditada" ? `${activeCycle.year}-12-20` : null,
              accreditationInstance: closure.accreditationInstance,
              recordedBy: actorId,
            })
            .onConflictDoUpdate({
              target: [
                schema.subjectOutcomes.studentId,
                schema.subjectOutcomes.subjectId,
                schema.subjectOutcomes.schoolYearId,
              ],
              set: {
                courseSubjectId: cs.id,
                status: closure.status,
                finalGrade: closure.finalNumericStr,
                accreditedAt: closure.status === "acreditada" ? `${activeCycle.year}-12-20` : null,
                accreditationInstance: closure.accreditationInstance,
                recordedBy: actorId,
                updatedAt: new Date(),
              },
            });

          if (closure.status === "acreditada" && closure.finalGrade !== null && closure.finalGrade >= 4) {
            const isFeb = closure.accreditationInstance === "intensificacion_febrero";
            const approvalMonth = isFeb ? "FEB" : "DIC";
            const approvalYear = isFeb ? activeCycle.year + 1 : activeCycle.year;
            const subjUpper = cs.subjectName.trim().toUpperCase();

            await db
              .insert(schema.libroMatrizEntries)
              .values({
                studentId: stu.studentId,
                subjectId: cs.subjectId,
                yearLevel: cs.yearLevel,
                subjectName: subjUpper,
                finalGrade: String(closure.finalGrade),
                condition: "Regular",
                actaCode: null,
                approvalMonth,
                approvalYear,
                establishment: "EN ESTE ESTABLECIMIENTO",
                sourceType:
                  isFeb || closure.accreditationInstance === "intensificacion_diciembre"
                    ? "intensificacion"
                    : "cursada",
                sourceRefId: insertedGrade.id,
                manualOverride: false,
                updatedBy: actorId,
              })
              .onConflictDoNothing();
            totalLibroMatrizSynced++;
          }

          secTotalPairs++;
          totalSimulatedPairs++;
          if (closure.status === "acreditada") {
            secApprovedPairs++;
            totalApprovedPairs++;
          }
        }
      }

      sectionStatsSummary.push({
        sectionLabel: `${sec.yearLevel}° ${sec.divisionLetter} (${sec.shift})`,
        students: secStudents.length,
        subjects: secSubjects.length,
        approvedPairs: secApprovedPairs,
        totalPairs: secTotalPairs,
        approvalPct: secTotalPairs > 0 ? Math.round((secApprovedPairs / secTotalPairs) * 1000) / 10 : 0,
      });
    }

    const sixthSec = sections.find((s) => s.yearLevel === 6);
    let sixthTitulados = 0;
    let sixthCompletaCarrera = 0;
    if (sixthSec) {
      const sixthStudents = activeEnrs.filter((e) => e.sectionId === sixthSec.id);
      const sixthCs = allCs.filter((c) => c.sectionId === sixthSec.id);
      const sixthGrades = await db
        .select()
        .from(schema.annualGrades)
        .where(eq(schema.annualGrades.schoolYearId, activeCycle.id));

      for (const st of sixthStudents) {
        const myGrades = sixthGrades.filter((g) => g.studentId === st.studentId);
        let approved6 = 0;
        for (const g of myGrades) {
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
          if (cl.status === "acreditada") approved6++;
        }
        const owedPrior = edteDefs.filter(
          (d) =>
            d.studentId === st.studentId &&
            d.yearLevel < 6 &&
            (d.owedFromPrevious ||
              d.edteState === "A_INTENSIFICAR" ||
              d.edteState === "A_RECURSAR" ||
              d.edteState === "PENDIENTE_DEFINICION"),
        ).length;
        const totalPendingAllYears = Math.max(0, sixthCs.length - approved6) + owedPrior;
        const rule = evaluateCycleClosureRule({
          yearLevel: 6,
          approvedInCycle: approved6,
          totalPendingAllYears,
        });
        if (rule.decision === "egresa") sixthTitulados++;
        else sixthCompletaCarrera++;
      }
    }

    const overallApprovalPct =
      totalSimulatedPairs > 0 ? Math.round((totalApprovedPairs / totalSimulatedPairs) * 1000) / 10 : 0;

    console.log(
      JSON.stringify(
        {
          ok: true,
          schoolYear: activeCycle.year,
          clearedExamBoardEntries: clearedBoardEntries,
          totalStudentsSimulated:
            profileCounts.SOBRESALIENTE +
            profileCounts.REGULAR_TOTAL +
            profileCounts.TRAYECTORIA_MIXTA +
            profileCounts.SIN_APROBADAS,
          profiles: profileCounts,
          diciembreCiCasesAllResolvedInFebrero: dicCiCount,
          totalSimulatedSubjectEnrollments: totalSimulatedPairs,
          totalApprovedSubjectEnrollments: totalApprovedPairs,
          overallInstitutionalApprovalPct: overallApprovalPct,
          libroMatrizApprovedSynced: totalLibroMatrizSynced,
          sectionBreakdown: sectionStatsSummary,
          sixthYearProjection: {
            egresadoTitulado: sixthTitulados,
            egresadoCompletaCarrera: sixthCompletaCarrera,
          },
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
