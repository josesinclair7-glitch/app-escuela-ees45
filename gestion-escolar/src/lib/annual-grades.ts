import "server-only";
import { getDb, schema } from "@/db";
import { notifyUser } from "@/lib/notifications";
import {
  type GradeInstanceKey,
  type GradeInstancesConfig,
  type AnnualGradeFields,
  computeAnnualClosure,
  exactAverageNoRounding,
  formatExactGrade,
  computeGradeSheetSummaryTables,
} from "./grade-math";
import { sortByOfficialSubjectOrder } from "./subject-order";
import { and, asc, desc, eq, inArray, isNull, lte } from "drizzle-orm";

export type { GradeInstanceKey, GradeInstancesConfig, AnnualGradeFields };
export { computeAnnualClosure, exactAverageNoRounding, formatExactGrade };

export type CursadaPeriodKey =
  | "cursada_preinforme_1"
  | "cursada_cuatrimestre_1"
  | "cursada_preinforme_2"
  | "cursada_intensificacion_1"
  | "cursada_cuatrimestre_2"
  | "cursada_diciembre"
  | "cursada_febrero";

export type MesaPeriodKey = "mesa_agosto" | "mesa_diciembre" | "mesa_febrero";
export type MesaPeriodsConfig = Record<MesaPeriodKey, boolean>;

export const MANDATORY_EVALUATION_PERIODS: {
  key: GradeInstanceKey;
  periodKey: CursadaPeriodKey;
  ruleCode: CursadaPeriodKey;
  legacyRuleCode: string;
  name: string;
  shortLabel: string;
  kind: "valoracion_preliminar" | "cuatrimestre" | "intensificacion";
  gradeType: "conceptual" | "numerica";
  sortOrder: number;
  defaultStart: (year: number) => string;
  defaultEnd: (year: number) => string;
}[] = [
  {
    key: "c1Prelim",
    periodKey: "cursada_preinforme_1",
    ruleCode: "cursada_preinforme_1",
    legacyRuleCode: "INST:c1Prelim",
    name: "1.° Preinforme",
    shortLabel: "1.° Preinforme",
    kind: "valoracion_preliminar",
    gradeType: "conceptual",
    sortOrder: 1,
    defaultStart: (y) => `${y}-05-01`,
    defaultEnd: (y) => `${y}-05-31`,
  },
  {
    key: "c1Close",
    periodKey: "cursada_cuatrimestre_1",
    ruleCode: "cursada_cuatrimestre_1",
    legacyRuleCode: "INST:c1Close",
    name: "1.° Cuatrimestre",
    shortLabel: "1.° Cuatrimestre",
    kind: "cuatrimestre",
    gradeType: "numerica",
    sortOrder: 2,
    defaultStart: (y) => `${y}-07-01`,
    defaultEnd: (y) => `${y}-07-31`,
  },
  {
    key: "c2Prelim",
    periodKey: "cursada_preinforme_2",
    ruleCode: "cursada_preinforme_2",
    legacyRuleCode: "INST:c2Prelim",
    name: "2.° Preinforme",
    shortLabel: "2.° Preinforme",
    kind: "valoracion_preliminar",
    gradeType: "conceptual",
    sortOrder: 3,
    defaultStart: (y) => `${y}-10-01`,
    defaultEnd: (y) => `${y}-10-31`,
  },
  {
    key: "c2Intensif1c",
    periodKey: "cursada_intensificacion_1",
    ruleCode: "cursada_intensificacion_1",
    legacyRuleCode: "INST:c2Intensif1c",
    name: "Intensificación 1.° Cuatrimestre",
    shortLabel: "Int. 1.° Cuatrim.",
    kind: "intensificacion",
    gradeType: "numerica",
    sortOrder: 4,
    defaultStart: (y) => `${y}-08-15`,
    defaultEnd: (y) => `${y}-11-15`,
  },
  {
    key: "c2Close",
    periodKey: "cursada_cuatrimestre_2",
    ruleCode: "cursada_cuatrimestre_2",
    legacyRuleCode: "INST:c2Close",
    name: "2.° Cuatrimestre",
    shortLabel: "2.° Cuatrimestre",
    kind: "cuatrimestre",
    gradeType: "numerica",
    sortOrder: 5,
    defaultStart: (y) => `${y}-11-15`,
    defaultEnd: (y) => `${y}-12-05`,
  },
  {
    key: "intensifDic",
    periodKey: "cursada_diciembre",
    ruleCode: "cursada_diciembre",
    legacyRuleCode: "INST:intensifDic",
    name: "Diciembre",
    shortLabel: "Diciembre",
    kind: "intensificacion",
    gradeType: "numerica",
    sortOrder: 6,
    defaultStart: (y) => `${y}-12-09`,
    defaultEnd: (y) => `${y}-12-23`,
  },
  {
    key: "intensifFeb",
    periodKey: "cursada_febrero",
    ruleCode: "cursada_febrero",
    legacyRuleCode: "INST:intensifFeb",
    name: "Febrero",
    shortLabel: "Febrero",
    kind: "intensificacion",
    gradeType: "numerica",
    sortOrder: 7,
    defaultStart: (y) => `${y + 1}-02-10`,
    defaultEnd: (y) => `${y + 1}-02-28`,
  },
];

export const MANDATORY_MESA_PERIODS: {
  periodKey: MesaPeriodKey;
  ruleCode: MesaPeriodKey;
  name: string;
  sortOrder: number;
  defaultStart: (year: number) => string;
  defaultEnd: (year: number) => string;
}[] = [
  {
    periodKey: "mesa_agosto",
    ruleCode: "mesa_agosto",
    name: "Agosto",
    sortOrder: 101,
    defaultStart: (y) => `${y}-08-01`,
    defaultEnd: (y) => `${y}-08-31`,
  },
  {
    periodKey: "mesa_diciembre",
    ruleCode: "mesa_diciembre",
    name: "Diciembre",
    sortOrder: 102,
    defaultStart: (y) => `${y}-12-10`,
    defaultEnd: (y) => `${y}-12-28`,
  },
  {
    periodKey: "mesa_febrero",
    ruleCode: "mesa_febrero",
    name: "Febrero",
    sortOrder: 103,
    defaultStart: (y) => `${y + 1}-02-10`,
    defaultEnd: (y) => `${y + 1}-02-28`,
  },
];

/** Las 7 instancias de cursada habilitables en Calificaciones y Boletines (Fase 14 Módulo 1). */
export const CURSADA_TOGGLE_DEFS: {
  key: GradeInstanceKey;
  periodKey: CursadaPeriodKey;
  label: string;
  shortLabel: string;
}[] = MANDATORY_EVALUATION_PERIODS.map((p) => ({
  key: p.key,
  periodKey: p.periodKey,
  label: p.name,
  shortLabel: p.shortLabel,
}));

export const GRADE_INSTANCE_DEFS: {
  key: GradeInstanceKey;
  label: string;
  shortLabel: string;
  group: "1° Cuatrimestre" | "2° Cuatrimestre" | "Intensificación y Final" | "Observaciones";
}[] = [
  { key: "c1Prelim", label: "1.° Preinforme", shortLabel: "1.° Preinforme", group: "1° Cuatrimestre" },
  { key: "c1Close", label: "1.° Cuatrimestre", shortLabel: "1.° Cuatrimestre", group: "1° Cuatrimestre" },
  { key: "c2Prelim", label: "2.° Preinforme", shortLabel: "2.° Preinforme", group: "2° Cuatrimestre" },
  { key: "c2Intensif1c", label: "Intensificación 1.° Cuatrimestre", shortLabel: "Int. 1.°C", group: "2° Cuatrimestre" },
  { key: "c2Close", label: "2.° Cuatrimestre", shortLabel: "2.° Cuatrimestre", group: "2° Cuatrimestre" },
  { key: "intensifDic", label: "Diciembre", shortLabel: "Diciembre", group: "Intensificación y Final" },
  { key: "intensifFeb", label: "Febrero", shortLabel: "Febrero", group: "Intensificación y Final" },
  { key: "finalGrade", label: "Calificación Final (Automática)", shortLabel: "Calif. Final", group: "Intensificación y Final" },
  { key: "obsC1", label: "Observación 1.° Cuatrimestre", shortLabel: "Obs. 1.°C", group: "Observaciones" },
  { key: "obsC2", label: "Observación 2.° Cuatrimestre", shortLabel: "Obs. 2.°C", group: "Observaciones" },
];

export const DEFAULT_GRADE_INSTANCES: GradeInstancesConfig = {
  c1Prelim: false,
  c1Close: false,
  c2Prelim: false,
  c2Intensif1c: false,
  c2Close: true,
  intensifDic: true,
  intensifFeb: true,
  finalGrade: false,
  obsC1: false,
  obsC2: true,
};

export const VALID_PRELIM_VALUES = ["TEA", "TEP", "TED"] as const;
export const VALID_INTENSIF_1C_VALUES = ["7", "8", "9", "10"] as const;
export const VALID_INTENSIF_DIC_VALUES = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "CI",
] as const;
export const VALID_INTENSIF_FEB_VALUES = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
] as const;
export const VALID_INTENSIF_DIC_FEB_VALUES = VALID_INTENSIF_DIC_VALUES;

export type CursadaCondition = "CURSA" | "CURSA POR 1RA VEZ" | "RECURSA";

export function parseDbNumeric(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export function emptyAnnualGradeFields(): AnnualGradeFields {
  return {
    c1Prelim: null,
    c1Close: null,
    c2Prelim: null,
    c2Intensif1c: null,
    c2Close: null,
    intensifDic: null,
    intensifFeb: null,
    finalGrade: null,
    obsC1: null,
    obsC2: null,
  };
}

export async function getActiveSchoolYear() {
  const db = await getDb();
  const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
  return cycles.find((c) => c.status === "activo") ?? cycles[0] ?? null;
}

/**
 * Garantiza que el ciclo lectivo tenga exactamente las 7 instancias oficiales de evaluación en `evaluation_periods`.
 * Reutiliza y normaliza filas heredadas (preservando su estado abierto/cerrado) para no perder claves foráneas.
 */
export async function ensureSevenMandatoryPeriods(schoolYearId: string) {
  const db = await getDb();
  const [cycle] = await db
    .select()
    .from(schema.schoolYears)
    .where(eq(schema.schoolYears.id, schoolYearId))
    .limit(1);
  const year = cycle?.year ?? 2026;

  const existing = await db
    .select()
    .from(schema.evaluationPeriods)
    .where(eq(schema.evaluationPeriods.schoolYearId, schoolYearId))
    .orderBy(asc(schema.evaluationPeriods.sortOrder));

  const legacyMatch = (
    row: (typeof existing)[number],
    def: (typeof MANDATORY_EVALUATION_PERIODS)[number],
  ): boolean => {
    if (row.ruleCode?.startsWith("mesa_")) return false;
    if (row.ruleCode === def.ruleCode || row.ruleCode === def.legacyRuleCode) return true;
    if (row.ruleCode?.startsWith("cursada_")) return false;
    const n = row.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (def.key === "c1Prelim") return n.includes("1") && (n.includes("preliminar") || n.includes("preinforme"));
    if (def.key === "c1Close") return n.includes("1") && n.includes("cuatrimestre") && !n.includes("intensif");
    if (def.key === "c2Prelim") return n.includes("2") && (n.includes("preliminar") || n.includes("preinforme"));
    if (def.key === "c2Intensif1c") return n.includes("intensif") && n.includes("1");
    if (def.key === "c2Close") return n.includes("2") && n.includes("cuatrimestre") && !n.includes("intensif");
    if (def.key === "intensifDic") return n.includes("diciembre");
    if (def.key === "intensifFeb") return n.includes("febrero");
    return false;
  };

  const claimedIds = new Set<string>();
  for (const def of MANDATORY_EVALUATION_PERIODS) {
    let match = existing.find(
      (e) => !claimedIds.has(e.id) && (e.ruleCode === def.ruleCode || e.ruleCode === def.legacyRuleCode),
    );
    if (!match) {
      match = existing.find((e) => !claimedIds.has(e.id) && legacyMatch(e, def));
    }

    if (match) {
      claimedIds.add(match.id);
      if (
        match.name !== def.name ||
        match.ruleCode !== def.ruleCode ||
        match.sortOrder !== def.sortOrder ||
        match.kind !== def.kind ||
        match.gradeType !== def.gradeType
      ) {
        await db
          .update(schema.evaluationPeriods)
          .set({
            name: def.name,
            ruleCode: def.ruleCode,
            sortOrder: def.sortOrder,
            kind: def.kind,
            gradeType: def.gradeType,
          })
          .where(eq(schema.evaluationPeriods.id, match.id));
      }
    } else {
      await db.insert(schema.evaluationPeriods).values({
        schoolYearId,
        name: def.name,
        kind: def.kind,
        gradeType: def.gradeType,
        startDate: def.defaultStart(year),
        endDate: def.defaultEnd(year),
        status: "cerrado",
        allSubjects: true,
        sortOrder: def.sortOrder,
        ruleCode: def.ruleCode,
      });
    }
  }

  const cursadaRuleCodes = MANDATORY_EVALUATION_PERIODS.map((d) => d.ruleCode);
  return db
    .select()
    .from(schema.evaluationPeriods)
    .where(
      and(
        eq(schema.evaluationPeriods.schoolYearId, schoolYearId),
        inArray(schema.evaluationPeriods.ruleCode, cursadaRuleCodes),
      ),
    )
    .orderBy(asc(schema.evaluationPeriods.sortOrder));
}

/**
 * Garantiza que existan los 3 períodos independientes de Actas Volantes / Mesas Examinadoras (`mesa_*`),
 * completamente separados de `cursada_*` (Fase 14 Módulo 2).
 */
export async function ensureThreeMesaPeriods(schoolYearId: string) {
  const db = await getDb();
  const [cycle] = await db
    .select()
    .from(schema.schoolYears)
    .where(eq(schema.schoolYears.id, schoolYearId))
    .limit(1);
  const year = cycle?.year ?? 2026;

  const mesaCodes = MANDATORY_MESA_PERIODS.map((m) => m.ruleCode);
  const existing = await db
    .select()
    .from(schema.evaluationPeriods)
    .where(
      and(
        eq(schema.evaluationPeriods.schoolYearId, schoolYearId),
        inArray(schema.evaluationPeriods.ruleCode, mesaCodes),
      ),
    );

  for (const def of MANDATORY_MESA_PERIODS) {
    const match = existing.find((e) => e.ruleCode === def.ruleCode);
    if (!match) {
      await db.insert(schema.evaluationPeriods).values({
        schoolYearId,
        name: def.name,
        kind: "mesa_examinadora",
        gradeType: "numerica",
        startDate: def.defaultStart(year),
        endDate: def.defaultEnd(year),
        status: "cerrado",
        allSubjects: true,
        sortOrder: def.sortOrder,
        ruleCode: def.ruleCode,
      });
    } else if (match.name !== def.name || match.sortOrder !== def.sortOrder) {
      await db
        .update(schema.evaluationPeriods)
        .set({ name: def.name, sortOrder: def.sortOrder })
        .where(eq(schema.evaluationPeriods.id, match.id));
    }
  }

  return db
    .select()
    .from(schema.evaluationPeriods)
    .where(
      and(
        eq(schema.evaluationPeriods.schoolYearId, schoolYearId),
        inArray(schema.evaluationPeriods.ruleCode, mesaCodes),
      ),
    )
    .orderBy(asc(schema.evaluationPeriods.sortOrder));
}

export async function getMesaPeriodsConfig(schoolYearId: string): Promise<MesaPeriodsConfig> {
  const periods = await ensureThreeMesaPeriods(schoolYearId);
  const byRule = new Map(periods.map((p) => [p.ruleCode, p.status === "abierto"]));
  return {
    mesa_agosto: Boolean(byRule.get("mesa_agosto")),
    mesa_diciembre: Boolean(byRule.get("mesa_diciembre")),
    mesa_febrero: Boolean(byRule.get("mesa_febrero")),
  };
}

export async function notifyTeachersMesaPeriodOpened(periodNames: string[]): Promise<number> {
  if (!periodNames.length) return 0;
  const db = await getDb();
  const docentes = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.role, "docente"), eq(schema.users.status, "activo")));

  let sent = 0;
  for (const name of periodNames) {
    for (const d of docentes) {
      await notifyUser({
        userId: d.id,
        type: "mesa_periodo_abierto",
        title: `Mesa examinadora abierta para calificar: ${name}`,
        body: `Conducción habilitó la carga de calificaciones de mesas examinadoras para el período "${name}". Ya podés calificar tus Actas Volantes asignadas.`,
        link: "/actas-volantes",
        sendEmail: true,
        sendPush: true,
      });
      sent++;
    }
  }
  return sent;
}

/**
 * Envía automáticamente notificación interna + correo/push (si están configurados) a todos los docentes activos
 * avisando que un período de evaluación quedó abierto para carga de calificaciones.
 */
export async function notifyTeachersPeriodOpened(periodNames: string[]): Promise<number> {
  if (!periodNames.length) return 0;
  const db = await getDb();
  const docentes = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.role, "docente"), eq(schema.users.status, "activo")));

  let sent = 0;
  for (const name of periodNames) {
    for (const d of docentes) {
      await notifyUser({
        userId: d.id,
        type: "periodo_abierto",
        title: `Período de cursada abierto para calificar: ${name}`,
        body: `Conducción habilitó la carga de calificaciones de cursada para "${name}". Ya podés registrar notas en tus materias asignadas.`,
        link: "/calificaciones",
        sendEmail: true,
        sendPush: true,
      });
      sent++;
    }
  }
  return sent;
}

/**
 * Única fuente de verdad: lee el estado `abierto`/`cerrado` de los 7 períodos obligatorios en `evaluation_periods`.
 */
export async function getGradeInstancesConfig(schoolYearId: string): Promise<GradeInstancesConfig> {
  const periods = await ensureSevenMandatoryPeriods(schoolYearId);
  const byRule = new Map(periods.map((p) => [p.ruleCode, p.status === "abierto"]));

  const c1Prelim = Boolean(byRule.get("cursada_preinforme_1"));
  const c1Close = Boolean(byRule.get("cursada_cuatrimestre_1"));
  const c2Prelim = Boolean(byRule.get("cursada_preinforme_2"));
  const c2Intensif1c = Boolean(byRule.get("cursada_intensificacion_1"));
  const c2Close = Boolean(byRule.get("cursada_cuatrimestre_2"));
  const intensifDic = Boolean(byRule.get("cursada_diciembre"));
  const intensifFeb = Boolean(byRule.get("cursada_febrero"));

  return {
    c1Prelim,
    c1Close,
    c2Prelim,
    c2Intensif1c,
    c2Close,
    intensifDic,
    intensifFeb,
    finalGrade: false, // Se calcula automáticamente sin redondeo
    obsC1: c1Prelim || c1Close,
    obsC2: c2Prelim || c2Intensif1c || c2Close,
  };
}

/**
 * Actualiza el estado `abierto`/`cerrado` de los 7 períodos `cursada_*` directamente en `evaluation_periods`.
 * Acepta tanto claves de columna (`c1Prelim`, `intensifDic`, ...) como claves internas (`cursada_*`).
 */
export async function setGradeInstancesConfig(
  schoolYearId: string,
  partial: Partial<GradeInstancesConfig> & Partial<Record<CursadaPeriodKey, boolean>>,
  userId: string,
): Promise<{ before: GradeInstancesConfig; after: GradeInstancesConfig; newlyOpenedNames: string[] }> {
  const db = await getDb();
  const periods = await ensureSevenMandatoryPeriods(schoolYearId);
  const before = await getGradeInstancesConfig(schoolYearId);
  const newlyOpenedNames: string[] = [];

  for (const def of MANDATORY_EVALUATION_PERIODS) {
    const rawBool =
      typeof partial[def.periodKey] === "boolean"
        ? partial[def.periodKey]
        : typeof partial[def.key] === "boolean"
          ? partial[def.key]
          : undefined;
    if (typeof rawBool !== "boolean") continue;
    const nextOpen = rawBool;
    const row = periods.find((p) => p.ruleCode === def.ruleCode);
    if (!row) continue;
    const wasOpen = row.status === "abierto";
    if (wasOpen !== nextOpen) {
      await db
        .update(schema.evaluationPeriods)
        .set({ status: nextOpen ? "abierto" : "cerrado" })
        .where(eq(schema.evaluationPeriods.id, row.id));
      if (nextOpen) newlyOpenedNames.push(def.name);
    }
  }

  const after = await getGradeInstancesConfig(schoolYearId);
  const key = `grade_instances_${schoolYearId}`;
  await db
    .insert(schema.settings)
    .values({ key, value: after, updatedBy: userId })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: { value: after, updatedBy: userId, updatedAt: new Date() },
    });

  return { before, after, newlyOpenedNames };
}

/**
 * Wrapper de compatibilidad sobre el motor puro `computeAnnualClosure` (sin redondeo).
 */
export function deriveOutcomeFromAnnualGrade(g: AnnualGradeFields): {
  status: "en_curso" | "acreditada" | "pendiente";
  finalNumericStr: string | null;
  accreditationInstance: string | null;
} {
  const res = computeAnnualClosure(g);
  return {
    status: res.status,
    finalNumericStr: res.finalNumericStr,
    accreditationInstance: res.accreditationInstance,
  };
}

/**
 * Resume la calificación/valoración actual "a la fecha" para la Planilla Sábana de Doble Entrada.
 */
export function summarizeGradeToDate(g: AnnualGradeFields | null | undefined): string {
  if (!g) return "—";
  if (g.finalGrade != null) return `${formatExactGrade(g.finalGrade, true)} (Final)`;
  if (g.intensifFeb) {
    return /^\d+$/.test(g.intensifFeb) ? `${g.intensifFeb} (Feb)` : "Cont. Int.";
  }
  if (g.intensifDic) {
    return /^\d+$/.test(g.intensifDic) ? `${g.intensifDic} (Dic)` : "CI (Dic)";
  }
  const c1 = g.c1Close != null ? String(g.c1Close) : g.c1Prelim;
  const c2 = g.c2Close != null ? String(g.c2Close) : g.c2Prelim;
  if (c1 && c2) return `1C:${c1} | 2C:${c2}`;
  if (c2) return `2C:${c2}`;
  if (c1) return c1;
  return "—";
}

/**
 * Obtiene la nómina completa de una materia-curso (courseSubjectId) incluyendo:
 *  - Estudiantes matriculados en la sección (excluyendo los que por EDTE tengan SIN_CURSAR o APROBADA en esa materia).
 *  - Estudiantes de otros cursos asignados por el EDTE como A_RECURSAR en esta materia-curso (Punto 12).
 *  - Indicación explícita de condición de cursada: "CURSA", "CURSA POR 1RA VEZ" o "RECURSA".
 */
export async function getCourseSubjectAnnualRoster(courseSubjectId: string) {
  const db = await getDb();

  const [cs] = await db
    .select({
      id: schema.courseSubjects.id,
      schoolYearId: schema.courseSubjects.schoolYearId,
      sectionId: schema.courseSubjects.sectionId,
      subjectId: schema.courseSubjects.subjectId,
      subjectName: schema.subjects.name,
      subjectYearLevel: schema.subjects.yearLevel,
      yearLevel: schema.sections.yearLevel,
      divisionLetter: schema.sections.divisionLetter,
      shift: schema.sections.shift,
    })
    .from(schema.courseSubjects)
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
    .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
    .where(eq(schema.courseSubjects.id, courseSubjectId))
    .limit(1);

  if (!cs) return null;

  // Cantidad de secciones de ese año en el ciclo (para resolver recursantes sin sección explícita cuando es división única)
  const sameYearSections = await db
    .select({ id: schema.sections.id })
    .from(schema.sections)
    .where(and(eq(schema.sections.schoolYearId, cs.schoolYearId), eq(schema.sections.yearLevel, cs.yearLevel)));
  const isSingleDivisionYear = sameYearSections.length === 1;

  // 1. Estudiantes regulares de la sección
  const regularStudents = await db
    .select({
      id: schema.students.id,
      legajo: schema.students.legajo,
      lastName: schema.students.lastName,
      firstName: schema.students.firstName,
      dni: schema.students.dni,
      hasInclusionProject: schema.students.hasInclusionProject,
      enrollmentCondition: schema.enrollments.condition,
      originYearLevel: schema.sections.yearLevel,
      originDivisionLetter: schema.sections.divisionLetter,
    })
    .from(schema.enrollments)
    .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
    .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
    .where(
      and(
        eq(schema.enrollments.sectionId, cs.sectionId),
        eq(schema.enrollments.status, "activa"),
        isNull(schema.students.deletedAt),
      ),
    )
    .orderBy(asc(schema.students.lastName), asc(schema.students.firstName));

  // 2. Definiciones EDTE para este ciclo
  const allEdteForCycle = await db
    .select({
      studentId: schema.studentTrajectoryDefinitions.studentId,
      subjectId: schema.studentTrajectoryDefinitions.subjectId,
      edteState: schema.studentTrajectoryDefinitions.edteState,
      recurseCourseSubjectId: schema.studentTrajectoryDefinitions.recurseCourseSubjectId,
    })
    .from(schema.studentTrajectoryDefinitions)
    .where(eq(schema.studentTrajectoryDefinitions.schoolYearId, cs.schoolYearId));

  const studentsWithAnyEdte = new Set(allEdteForCycle.map((d) => d.studentId));
  const edteForThisSubject = new Map(
    allEdteForCycle.filter((d) => d.subjectId === cs.subjectId).map((d) => [d.studentId, d]),
  );

  // IDs de estudiantes de otros cursos que recursan específicamente en este courseSubjectId
  const externalRecurseStudentIds = allEdteForCycle
    .filter(
      (d) =>
        d.subjectId === cs.subjectId &&
        d.edteState === "A_RECURSAR" &&
        (d.recurseCourseSubjectId === courseSubjectId || (!d.recurseCourseSubjectId && isSingleDivisionYear)),
    )
    .map((d) => d.studentId)
    .filter((sid) => !regularStudents.some((r) => r.id === sid));

  const externalRecursantes = externalRecurseStudentIds.length
    ? await db
        .select({
          id: schema.students.id,
          legajo: schema.students.legajo,
          lastName: schema.students.lastName,
          firstName: schema.students.firstName,
          dni: schema.students.dni,
          hasInclusionProject: schema.students.hasInclusionProject,
          enrollmentCondition: schema.enrollments.condition,
          originYearLevel: schema.sections.yearLevel,
          originDivisionLetter: schema.sections.divisionLetter,
        })
        .from(schema.students)
        .leftJoin(
          schema.enrollments,
          and(
            eq(schema.enrollments.studentId, schema.students.id),
            eq(schema.enrollments.schoolYearId, cs.schoolYearId),
            eq(schema.enrollments.status, "activa"),
          ),
        )
        .leftJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
        .where(and(inArray(schema.students.id, externalRecurseStudentIds), isNull(schema.students.deletedAt)))
    : [];

  // Historial previo de resultados en esta materia en otros ciclos (para detectar recursada histórica)
  const allCandidateIds = [...regularStudents.map((s) => s.id), ...externalRecursantes.map((s) => s.id)];
  const priorOutcomes = allCandidateIds.length
    ? await db
        .select({
          studentId: schema.subjectOutcomes.studentId,
          schoolYearId: schema.subjectOutcomes.schoolYearId,
          status: schema.subjectOutcomes.status,
        })
        .from(schema.subjectOutcomes)
        .where(and(eq(schema.subjectOutcomes.subjectId, cs.subjectId), inArray(schema.subjectOutcomes.studentId, allCandidateIds)))
    : [];

  const hasPriorPendingOutcome = new Set(
    priorOutcomes
      .filter((o) => o.schoolYearId !== cs.schoolYearId && o.status === "pendiente")
      .map((o) => o.studentId),
  );

  // Construir lista combinada filtrando SIN_CURSAR / APROBADA de EDTE
  const combined: {
    id: string;
    legajo: string;
    lastName: string;
    firstName: string;
    dni: string;
    hasInclusionProject: boolean;
    cursadaCondition: CursadaCondition;
    isExternalRecursante: boolean;
    originCourseLabel: string | null;
  }[] = [];

  for (const s of regularStudents) {
    const edteDef = edteForThisSubject.get(s.id);
    if (edteDef && (edteDef.edteState === "SIN_CURSAR" || edteDef.edteState === "APROBADA")) {
      continue;
    }

    let cond: CursadaCondition = "CURSA";
    const condRaw = (s.enrollmentCondition ?? "").toLowerCase();
    if (
      edteDef?.edteState === "A_RECURSAR" ||
      hasPriorPendingOutcome.has(s.id) ||
      /recurs|permanenc|repit/.test(condRaw)
    ) {
      cond = "RECURSA";
    } else if (
      edteDef?.edteState === "A_CURSAR_PRIMERA_VEZ" ||
      studentsWithAnyEdte.has(s.id) ||
      /1ra|primera/.test(condRaw)
    ) {
      cond = "CURSA POR 1RA VEZ";
    }

    combined.push({
      id: s.id,
      legajo: s.legajo,
      lastName: s.lastName,
      firstName: s.firstName,
      dni: s.dni,
      hasInclusionProject: Boolean(s.hasInclusionProject),
      cursadaCondition: cond,
      isExternalRecursante: false,
      originCourseLabel: null,
    });
  }

  for (const s of externalRecursantes) {
    combined.push({
      id: s.id,
      legajo: s.legajo,
      lastName: s.lastName,
      firstName: s.firstName,
      dni: s.dni,
      hasInclusionProject: Boolean(s.hasInclusionProject),
      cursadaCondition: "RECURSA",
      isExternalRecursante: true,
      originCourseLabel:
        s.originYearLevel && s.originDivisionLetter ? `${s.originYearLevel}° ${s.originDivisionLetter}` : null,
    });
  }

  combined.sort((a, b) => a.lastName.localeCompare(b.lastName, "es") || a.firstName.localeCompare(b.firstName, "es"));

  // Cargar calificaciones anuales existentes
  const existingAnnual = await db
    .select()
    .from(schema.annualGrades)
    .where(
      and(
        eq(schema.annualGrades.schoolYearId, cs.schoolYearId),
        eq(schema.annualGrades.courseSubjectId, courseSubjectId),
      ),
    );
  const annualMap = new Map(existingAnnual.map((g) => [g.studentId, g]));

  const instances = await getGradeInstancesConfig(cs.schoolYearId);

  const rosterBuilt = combined.map((stu) => {
    const g = annualMap.get(stu.id);
    const fields: AnnualGradeFields = g
      ? {
          c1Prelim: g.c1Prelim,
          c1Close: g.c1Close,
          c2Prelim: g.c2Prelim,
          c2Intensif1c: g.c2Intensif1c,
          c2Close: g.c2Close,
          intensifDic: g.intensifDic,
          intensifFeb: g.intensifFeb,
          finalGrade: parseDbNumeric(g.finalGrade),
          obsC1: g.obsC1,
          obsC2: g.obsC2,
        }
      : emptyAnnualGradeFields();

    return {
      ...stu,
      annualGrade: fields,
      updatedAt: g?.updatedAt ?? null,
    };
  });

  // Tablas Resumen Automáticas (Tabla 1: Trayectorias y Calificaciones; Tabla 2: Dictado de Clases)
  const subjAttRows = await db
    .select({
      studentId: schema.attendanceSubject.studentId,
      status: schema.attendanceSubject.status,
      date: schema.subjectClasses.date,
    })
    .from(schema.attendanceSubject)
    .innerJoin(schema.subjectClasses, eq(schema.subjectClasses.id, schema.attendanceSubject.classId))
    .where(eq(schema.subjectClasses.courseSubjectId, courseSubjectId));

  const hasClassesC1 = subjAttRows.some((r) => {
    const m = Number(r.date.slice(5, 7));
    return m >= 3 && m <= 7;
  });
  const hasClassesC2 = subjAttRows.some((r) => {
    const m = Number(r.date.slice(5, 7));
    return m >= 8 && m <= 11;
  });
  const hasClassesDic = subjAttRows.some((r) => Number(r.date.slice(5, 7)) === 12);
  const hasClassesFeb = subjAttRows.some((r) => {
    const m = Number(r.date.slice(5, 7));
    return m === 1 || m === 2;
  });

  const presC1 = new Map<string, number>();
  const presC2 = new Map<string, number>();
  const presDic = new Map<string, number>();
  const presFeb = new Map<string, number>();
  for (const r of subjAttRows) {
    if (r.status !== "presente" && r.status !== "tarde") continue;
    const m = Number(r.date.slice(5, 7));
    if (m >= 3 && m <= 7) presC1.set(r.studentId, (presC1.get(r.studentId) ?? 0) + 1);
    else if (m >= 8 && m <= 11) presC2.set(r.studentId, (presC2.get(r.studentId) ?? 0) + 1);
    else if (m === 12) presDic.set(r.studentId, (presDic.get(r.studentId) ?? 0) + 1);
    else if (m === 1 || m === 2) presFeb.set(r.studentId, (presFeb.get(r.studentId) ?? 0) + 1);
  }

  const teacherSlotRows = await db
    .select({
      date: schema.teacherScheduleAttendance.date,
      status: schema.teacherScheduleAttendance.status,
    })
    .from(schema.teacherScheduleAttendance)
    .where(
      and(
        eq(schema.teacherScheduleAttendance.schoolYearId, cs.schoolYearId),
        eq(schema.teacherScheduleAttendance.courseSubjectId, courseSubjectId),
      ),
    );

  const teacherClassesC1 = { present: 0, absent: 0 };
  const teacherClassesC2 = { present: 0, absent: 0 };
  for (const tr of teacherSlotRows) {
    const m = Number(tr.date.slice(5, 7));
    const bucket = m <= 7 ? teacherClassesC1 : teacherClassesC2;
    if (tr.status === "presente") bucket.present++;
    else if (tr.status === "ausente") bucket.absent++;
  }

  const summaryTables = computeGradeSheetSummaryTables({
    students: rosterBuilt.map((r) => ({
      studentId: r.id,
      c1Close: r.annualGrade.c1Close,
      c2Intensif1c: r.annualGrade.c2Intensif1c,
      c2Close: r.annualGrade.c2Close,
      intensifDic: r.annualGrade.intensifDic,
      intensifFeb: r.annualGrade.intensifFeb,
      presentCountC1: hasClassesC1 ? (presC1.get(r.id) ?? 0) : null,
      presentCountC2: hasClassesC2 ? (presC2.get(r.id) ?? 0) : null,
      presentCountDic: hasClassesDic ? (presDic.get(r.id) ?? 0) : null,
      presentCountFeb: hasClassesFeb ? (presFeb.get(r.id) ?? 0) : null,
    })),
    teacherClassesC1,
    teacherClassesC2,
  });

  return {
    courseSubject: cs,
    instances,
    roster: rosterBuilt,
    summaryTables,
  };
}

/**
 * Calcula las inasistencias institucionales según la regla ASIST_TOPE_INSTITUCIONAL (Res. 1650/24 Anexo 4:
 * ausente = 1, retiro_anticipado = 0.5, tarde = 0.25), separadas por 1° y 2° Cuatrimestre y total a una fecha.
 */
export function computeInstitutionalAbsences(
  records: { date: string; status: string }[],
  opts?: { upToDate?: string; c1EndDate?: string },
) {
  const c1End = opts?.c1EndDate ?? `${new Date().getFullYear()}-07-31`;
  let c1 = 0;
  let c2 = 0;
  let total = 0;
  let ausentes = 0;
  let tardes = 0;
  let retiros = 0;

  for (const r of records) {
    if (opts?.upToDate && r.date > opts.upToDate) continue;
    let w = 0;
    if (r.status === "ausente") {
      w = 1;
      ausentes++;
    } else if (r.status === "retiro_anticipado") {
      w = 0.5;
      retiros++;
    } else if (r.status === "tarde") {
      w = 0.25;
      tardes++;
    }
    if (w > 0) {
      total += w;
      if (r.date <= c1End) c1 += w;
      else c2 += w;
    }
  }

  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ""));
  return {
    c1,
    c2,
    total,
    c1Formatted: fmt(c1),
    c2Formatted: fmt(c2),
    totalFormatted: fmt(total),
    ausentes,
    tardes,
    retiros,
  };
}

/**
 * Construye el Boletín Anual Completo de un estudiante (formato oficial BOLETIN.png + fila Inasistencias).
 */
export async function getStudentAnnualBoletin(studentId: string) {
  const db = await getDb();
  const [stu] = await db.select().from(schema.students).where(eq(schema.students.id, studentId)).limit(1);
  if (!stu) return null;

  const activeCycle = await getActiveSchoolYear();
  const enrs = await db
    .select({
      schoolYearId: schema.enrollments.schoolYearId,
      year: schema.schoolYears.year,
      sectionId: schema.sections.id,
      yearLevel: schema.sections.yearLevel,
      divisionLetter: schema.sections.divisionLetter,
      shift: schema.sections.shift,
      status: schema.enrollments.status,
    })
    .from(schema.enrollments)
    .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.enrollments.schoolYearId))
    .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
    .where(eq(schema.enrollments.studentId, studentId))
    .orderBy(desc(schema.schoolYears.year));

  const currentEnr =
    (activeCycle ? enrs.find((e) => e.schoolYearId === activeCycle.id) : null) ?? enrs[0] ?? null;
  const targetSchoolYearId = currentEnr?.schoolYearId ?? activeCycle?.id ?? null;
  const targetYear = currentEnr?.year ?? activeCycle?.year ?? 2026;

  // Materias del curso actual del estudiante
  const sectionSubjects = currentEnr
    ? await db
        .select({
          courseSubjectId: schema.courseSubjects.id,
          subjectId: schema.subjects.id,
          subjectName: schema.subjects.name,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
        })
        .from(schema.courseSubjects)
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
        .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
        .where(eq(schema.courseSubjects.sectionId, currentEnr.sectionId))
        .orderBy(asc(schema.subjects.name))
    : [];

  // Orden oficial de asignaturas por año (Fase 7 Módulo 6)
  const orderedSectionSubjects = sortByOfficialSubjectOrder(
    sectionSubjects,
    (s) => s.subjectName,
    () => currentEnr?.yearLevel ?? null,
  );
  sectionSubjects.length = 0;
  sectionSubjects.push(...orderedSectionSubjects);

  // Definiciones EDTE del estudiante en el ciclo
  const edteDefs = targetSchoolYearId
    ? await db
        .select()
        .from(schema.studentTrajectoryDefinitions)
        .where(
          and(
            eq(schema.studentTrajectoryDefinitions.schoolYearId, targetSchoolYearId),
            eq(schema.studentTrajectoryDefinitions.studentId, studentId),
          ),
        )
    : [];
  const edteBySubject = new Map(edteDefs.map((d) => [d.subjectId, d]));

  // Calificaciones anuales del estudiante en el ciclo
  const stuAnnual = targetSchoolYearId
    ? await db
        .select()
        .from(schema.annualGrades)
        .where(and(eq(schema.annualGrades.studentId, studentId), eq(schema.annualGrades.schoolYearId, targetSchoolYearId)))
    : [];
  const annualByCs = new Map(stuAnnual.map((g) => [g.courseSubjectId, g]));

  // Materias que recursa en otros cursos (con o sin sección específica en EDTE, o con nota anual cargada en otro curso)
  const sectionCsIdSet = new Set(sectionSubjects.map((s) => s.courseSubjectId));
  const sectionSubjIdSet = new Set(sectionSubjects.map((s) => s.subjectId));

  const explicitRecurseCsIds = edteDefs
    .filter((d) => d.edteState === "A_RECURSAR" && d.recurseCourseSubjectId)
    .map((d) => d.recurseCourseSubjectId!);

  const annualExtraCsIds = stuAnnual
    .map((g) => g.courseSubjectId)
    .filter((csId) => !sectionCsIdSet.has(csId));

  const recurseSubjectIdsWithoutCs = edteDefs
    .filter((d) => d.edteState === "A_RECURSAR" && !d.recurseCourseSubjectId && !sectionSubjIdSet.has(d.subjectId))
    .map((d) => d.subjectId);

  const matchedCsForUnassignedRecurse =
    targetSchoolYearId && recurseSubjectIdsWithoutCs.length > 0
      ? await db
          .select({
            courseSubjectId: schema.courseSubjects.id,
            subjectId: schema.courseSubjects.subjectId,
          })
          .from(schema.courseSubjects)
          .where(
            and(
              eq(schema.courseSubjects.schoolYearId, targetSchoolYearId),
              inArray(schema.courseSubjects.subjectId, recurseSubjectIdsWithoutCs),
            ),
          )
      : [];

  const firstCsBySubj = new Map<string, string>();
  for (const m of matchedCsForUnassignedRecurse) {
    if (!firstCsBySubj.has(m.subjectId)) firstCsBySubj.set(m.subjectId, m.courseSubjectId);
  }

  const allExtraCsIds = [
    ...new Set([
      ...explicitRecurseCsIds,
      ...annualExtraCsIds,
      ...[...firstCsBySubj.values()],
    ]),
  ].filter((csId) => !sectionCsIdSet.has(csId));

  const extraSubjects = allExtraCsIds.length
    ? await db
        .select({
          courseSubjectId: schema.courseSubjects.id,
          subjectId: schema.subjects.id,
          subjectName: schema.subjects.name,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
        })
        .from(schema.courseSubjects)
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
        .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
        .where(inArray(schema.courseSubjects.id, allExtraCsIds))
    : [];

  // Si aún queda alguna materia marcada como A_RECURSAR cuyo subjectId no tenga courseSubject creado en el ciclo
  const coveredRecurseSubjIds = new Set([
    ...sectionSubjects.map((s) => s.subjectId),
    ...extraSubjects.map((s) => s.subjectId),
  ]);
  const fallbackRecurseSubjIds = edteDefs
    .filter((d) => d.edteState === "A_RECURSAR" && !coveredRecurseSubjIds.has(d.subjectId))
    .map((d) => d.subjectId);

  const fallbackRecurseSubjects = fallbackRecurseSubjIds.length
    ? await db
        .select({
          subjectId: schema.subjects.id,
          subjectName: schema.subjects.name,
          yearLevel: schema.subjects.yearLevel,
        })
        .from(schema.subjects)
        .where(inArray(schema.subjects.id, fallbackRecurseSubjIds))
    : [];

  const rows: {
    courseSubjectId: string;
    subjectName: string;
    cursadaCondition: CursadaCondition;
    c1Prelim: string | null;
    c1Close: number | null;
    c2Prelim: string | null;
    c2Intensif1c: string | null;
    c2Close: number | null;
    intensifDic: string | null;
    intensifFeb: string | null;
    finalGrade: number | null;
    obsC1: string | null;
    obsC2: string | null;
  }[] = [];

  for (const s of sectionSubjects) {
    const edte = edteBySubject.get(s.subjectId);
    if (edte && (edte.edteState === "SIN_CURSAR" || edte.edteState === "APROBADA")) continue;
    const g = annualByCs.get(s.courseSubjectId);
    const cond: CursadaCondition =
      edte?.edteState === "A_RECURSAR"
        ? "RECURSA"
        : edte?.edteState === "A_CURSAR_PRIMERA_VEZ" || edteDefs.length > 0
          ? "CURSA POR 1RA VEZ"
          : "CURSA";
    rows.push({
      courseSubjectId: s.courseSubjectId,
      subjectName: s.subjectName,
      cursadaCondition: cond,
      c1Prelim: g?.c1Prelim ?? null,
      c1Close: g?.c1Close ?? null,
      c2Prelim: g?.c2Prelim ?? null,
      c2Intensif1c: g?.c2Intensif1c ?? null,
      c2Close: g?.c2Close ?? null,
      intensifDic: g?.intensifDic ?? null,
      intensifFeb: g?.intensifFeb ?? null,
      finalGrade: parseDbNumeric(g?.finalGrade),
      obsC1: g?.obsC1 ?? null,
      obsC2: g?.obsC2 ?? null,
    });
  }

  for (const s of extraSubjects) {
    const g = annualByCs.get(s.courseSubjectId);
    rows.push({
      courseSubjectId: s.courseSubjectId,
      subjectName: `${s.subjectName} (Recursa en ${s.yearLevel}° ${s.divisionLetter})`,
      cursadaCondition: "RECURSA",
      c1Prelim: g?.c1Prelim ?? null,
      c1Close: g?.c1Close ?? null,
      c2Prelim: g?.c2Prelim ?? null,
      c2Intensif1c: g?.c2Intensif1c ?? null,
      c2Close: g?.c2Close ?? null,
      intensifDic: g?.intensifDic ?? null,
      intensifFeb: g?.intensifFeb ?? null,
      finalGrade: parseDbNumeric(g?.finalGrade),
      obsC1: g?.obsC1 ?? null,
      obsC2: g?.obsC2 ?? null,
    });
  }

  for (const fs of fallbackRecurseSubjects) {
    rows.push({
      courseSubjectId: `recursa-${fs.subjectId}`,
      subjectName: `${fs.subjectName} (Recursa · ${fs.yearLevel}° Año)`,
      cursadaCondition: "RECURSA",
      c1Prelim: null,
      c1Close: null,
      c2Prelim: null,
      c2Intensif1c: null,
      c2Close: null,
      intensifDic: null,
      intensifFeb: null,
      finalGrade: null,
      obsC1: null,
      obsC2: null,
    });
  }

  // Fase 4 Punto 1c: Mesas Examinadoras y Materias Pendientes de Acreditación del estudiante
  const rawExamEnrollments = await db
    .select({
      id: schema.examBoardStudents.id,
      boardId: schema.examBoards.id,
      schoolYearId: schema.examBoards.schoolYearId,
      subjectId: schema.subjects.id,
      subjectName: schema.subjects.name,
      yearLevel: schema.examBoards.yearLevel,
      period: schema.examBoards.period,
      examDate: schema.examBoards.examDate,
      initialPendingSaberes: schema.examBoardStudents.initialPendingSaberes,
      agostoGrade: schema.examBoardStudents.agostoGrade,
      diciembreGrade: schema.examBoardStudents.diciembreGrade,
      febreroGrade: schema.examBoardStudents.febreroGrade,
      finalGrade: schema.examBoardStudents.finalGrade,
      finalPendingSaberes: schema.examBoardStudents.finalPendingSaberes,
      condition: schema.examBoardStudents.condition,
    })
    .from(schema.examBoardStudents)
    .innerJoin(schema.examBoards, eq(schema.examBoards.id, schema.examBoardStudents.boardId))
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.examBoards.subjectId))
    .where(
      and(
        eq(schema.examBoardStudents.studentId, studentId),
        targetSchoolYearId ? eq(schema.examBoards.schoolYearId, targetSchoolYearId) : undefined,
      ),
    )
    .orderBy(asc(schema.examBoards.yearLevel), asc(schema.subjects.name));

  // Consolidar por materia si el estudiante figura en varias actas del ciclo para la misma materia
  const examBySubject = new Map<
    string,
    {
      id: string;
      subjectId: string;
      subjectName: string;
      yearLevel: number;
      periods: string[];
      examDate: string | null;
      initialPendingSaberes: string | null;
      agostoGrade: string | null;
      diciembreGrade: string | null;
      febreroGrade: string | null;
      finalGrade: string | null;
      finalPendingSaberes: string | null;
      condition: string;
    }
  >();

  for (const eb of rawExamEnrollments) {
    const fg = eb.finalGrade != null ? String(Number(eb.finalGrade)) : null;
    const prev = examBySubject.get(eb.subjectId);
    if (!prev) {
      examBySubject.set(eb.subjectId, {
        id: eb.id,
        subjectId: eb.subjectId,
        subjectName: eb.subjectName,
        yearLevel: eb.yearLevel,
        periods: [eb.period],
        examDate: eb.examDate ?? null,
        initialPendingSaberes: eb.initialPendingSaberes ?? null,
        agostoGrade: eb.agostoGrade ?? null,
        diciembreGrade: eb.diciembreGrade ?? null,
        febreroGrade: eb.febreroGrade ?? null,
        finalGrade: fg,
        finalPendingSaberes: eb.finalPendingSaberes ?? null,
        condition: eb.condition ?? "INSCRIPTO EN MESA",
      });
    } else {
      if (!prev.periods.includes(eb.period)) prev.periods.push(eb.period);
      prev.agostoGrade = prev.agostoGrade || eb.agostoGrade || null;
      prev.diciembreGrade = prev.diciembreGrade || eb.diciembreGrade || null;
      prev.febreroGrade = prev.febreroGrade || eb.febreroGrade || null;
      prev.finalGrade = prev.finalGrade || fg || null;
      prev.initialPendingSaberes = prev.initialPendingSaberes || eb.initialPendingSaberes || null;
      prev.finalPendingSaberes = prev.finalPendingSaberes || eb.finalPendingSaberes || null;
      if (eb.condition === "APROBADO") prev.condition = "APROBADO";
      else if (prev.condition === "PENDIENTE" && eb.condition) prev.condition = eb.condition;
    }
  }

  // También incluir materias asignadas a Mesa Examinadora / Pendientes de Acreditación por EDTE o trayectoria previa aún sin acta impresa
  const excludedFromExam = new Set(
    edteDefs.filter((d) => d.edteState === "A_RECURSAR" || d.edteState === "APROBADA").map((d) => d.subjectId),
  );
  const edteExamSubjIds = edteDefs
    .filter((d) => (d.owedFromPrevious || d.edteState === "A_INTENSIFICAR") && !excludedFromExam.has(d.subjectId))
    .map((d) => d.subjectId);

  const pendingOutcomes = await db
    .select({ subjectId: schema.subjectOutcomes.subjectId })
    .from(schema.subjectOutcomes)
    .where(and(eq(schema.subjectOutcomes.studentId, studentId), eq(schema.subjectOutcomes.status, "pendiente")));

  const candidateExamSubjIds = [
    ...new Set([
      ...edteExamSubjIds,
      ...pendingOutcomes.map((o) => o.subjectId).filter((sid) => !excludedFromExam.has(sid)),
    ]),
  ].filter((sid) => !examBySubject.has(sid));

  if (candidateExamSubjIds.length > 0) {
    const extraExamSubs = await db
      .select({
        id: schema.subjects.id,
        name: schema.subjects.name,
        yearLevel: schema.subjects.yearLevel,
      })
      .from(schema.subjects)
      .where(inArray(schema.subjects.id, candidateExamSubjIds))
      .orderBy(asc(schema.subjects.yearLevel), asc(schema.subjects.name));

    for (const es of extraExamSubs) {
      const def = edteBySubject.get(es.id);
      examBySubject.set(es.id, {
        id: `pending-${es.id}`,
        subjectId: es.id,
        subjectName: es.name,
        yearLevel: es.yearLevel,
        periods: ["MESA EXAMINADORA"],
        examDate: null,
        initialPendingSaberes: def?.notes ?? null,
        agostoGrade: null,
        diciembreGrade: null,
        febreroGrade: null,
        finalGrade: null,
        finalPendingSaberes: null,
        condition: "INSCRIPTO / PENDIENTE",
      });
    }
  }

  const examRows = [...examBySubject.values()].sort(
    (a, b) => a.yearLevel - b.yearLevel || a.subjectName.localeCompare(b.subjectName, "es"),
  );

  // Inasistencias institucionales del ciclo separadas en 1°C (hasta 31/07) y 2°C (desde 01/08)
  const attRecords = targetSchoolYearId
    ? await db
        .select({
          date: schema.attendanceInstitutional.date,
          status: schema.attendanceInstitutional.status,
        })
        .from(schema.attendanceInstitutional)
        .where(
          and(
            eq(schema.attendanceInstitutional.studentId, studentId),
            eq(schema.attendanceInstitutional.schoolYearId, targetSchoolYearId),
          ),
        )
    : [];

  const absences = computeInstitutionalAbsences(attRecords, { c1EndDate: `${targetYear}-07-31` });

  return {
    student: stu,
    enrollment: currentEnr,
    schoolYear: targetYear,
    rows,
    examRows,
    absences,
  };
}

/**
 * Construye la Planilla Sábana de Doble Entrada por Curso (Punto 9):
 * Filas = estudiantes del curso; Columnas = todas las materias del curso con sus calificaciones a la fecha
 * + inasistencias acumuladas a la fecha de descarga.
 */
export async function getSectionSabanaSummary(sectionId: string, upToDate: string) {
  const db = await getDb();
  const [sec] = await db
    .select({
      id: schema.sections.id,
      schoolYearId: schema.sections.schoolYearId,
      yearLevel: schema.sections.yearLevel,
      divisionLetter: schema.sections.divisionLetter,
      shift: schema.sections.shift,
      orientation: schema.sections.orientation,
      year: schema.schoolYears.year,
    })
    .from(schema.sections)
    .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.sections.schoolYearId))
    .where(eq(schema.sections.id, sectionId))
    .limit(1);

  if (!sec) return null;

  const courseSubs = await db
    .select({
      id: schema.courseSubjects.id,
      subjectId: schema.subjects.id,
      subjectName: schema.subjects.name,
    })
    .from(schema.courseSubjects)
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
    .where(eq(schema.courseSubjects.sectionId, sectionId))
    .orderBy(asc(schema.subjects.name));

  const students = await db
    .select({
      id: schema.students.id,
      legajo: schema.students.legajo,
      dni: schema.students.dni,
      lastName: schema.students.lastName,
      firstName: schema.students.firstName,
    })
    .from(schema.enrollments)
    .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
    .where(
      and(
        eq(schema.enrollments.sectionId, sectionId),
        eq(schema.enrollments.status, "activa"),
        isNull(schema.students.deletedAt),
      ),
    )
    .orderBy(asc(schema.students.lastName), asc(schema.students.firstName));

  const csIds = courseSubs.map((c) => c.id);
  const stuIds = students.map((s) => s.id);

  const annualRows =
    csIds.length && stuIds.length
      ? await db
          .select()
          .from(schema.annualGrades)
          .where(
            and(
              eq(schema.annualGrades.schoolYearId, sec.schoolYearId),
              inArray(schema.annualGrades.courseSubjectId, csIds),
              inArray(schema.annualGrades.studentId, stuIds),
            ),
          )
      : [];

  const gradeCellMap = new Map<string, AnnualGradeFields>();
  for (const r of annualRows) {
    gradeCellMap.set(`${r.studentId}:${r.courseSubjectId}`, {
      c1Prelim: r.c1Prelim,
      c1Close: r.c1Close,
      c2Prelim: r.c2Prelim,
      c2Intensif1c: r.c2Intensif1c,
      c2Close: r.c2Close,
      intensifDic: r.intensifDic,
      intensifFeb: r.intensifFeb,
      finalGrade: parseDbNumeric(r.finalGrade),
      obsC1: r.obsC1,
      obsC2: r.obsC2,
    });
  }

  const attRows = stuIds.length
    ? await db
        .select({
          studentId: schema.attendanceInstitutional.studentId,
          date: schema.attendanceInstitutional.date,
          status: schema.attendanceInstitutional.status,
        })
        .from(schema.attendanceInstitutional)
        .where(
          and(
            eq(schema.attendanceInstitutional.schoolYearId, sec.schoolYearId),
            inArray(schema.attendanceInstitutional.studentId, stuIds),
            lte(schema.attendanceInstitutional.date, upToDate),
          ),
        )
    : [];

  const attByStu = new Map<string, { date: string; status: string }[]>();
  for (const a of attRows) {
    const arr = attByStu.get(a.studentId) ?? [];
    arr.push({ date: a.date, status: a.status });
    attByStu.set(a.studentId, arr);
  }

  const matrix = students.map((stu) => {
    const cells: Record<string, { summary: string; detail: AnnualGradeFields | null }> = {};
    for (const cs of courseSubs) {
      const detail = gradeCellMap.get(`${stu.id}:${cs.id}`) ?? null;
      cells[cs.id] = {
        summary: summarizeGradeToDate(detail),
        detail,
      };
    }
    const abs = computeInstitutionalAbsences(attByStu.get(stu.id) ?? [], {
      upToDate,
      c1EndDate: `${sec.year}-07-31`,
    });
    return {
      student: stu,
      cells,
      absences: abs,
    };
  });

  return {
    section: sec,
    upToDate,
    subjects: courseSubs,
    rows: matrix,
  };
}
