/**
 * Utilidades puras de cálculo exacto de calificaciones (sin redondeo) y flujo lógico de cierre
 * — Resolución Conjunta 1650/24 (DGCyE PBA) — Fase 5 E.E.S. N° 45.
 *
 * Sin "server-only" para poder reutilizarse en cliente, servidor y pruebas unitarias.
 */

export type GradeInstanceKey =
  | "c1Prelim"
  | "c1Close"
  | "c2Prelim"
  | "c2Intensif1c"
  | "c2Close"
  | "intensifDic"
  | "intensifFeb"
  | "finalGrade"
  | "obsC1"
  | "obsC2";

export type GradeInstancesConfig = Record<GradeInstanceKey, boolean>;

export interface AnnualGradeFields {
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
}

export const GRADE_WORDS: Record<number, string> = {
  1: "Uno",
  2: "Dos",
  3: "Tres",
  4: "Cuatro",
  5: "Cinco",
  6: "Seis",
  7: "Siete",
  8: "Ocho",
  9: "Nueve",
  10: "Diez",
};

/**
 * Calcula promedio exacto truncado a máximo 2 decimales,
 * PROHIBIENDO redondeo hacia arriba o hacia abajo (ej. [7, 8] -> 7.5; [8, 8, 9] -> 8.33).
 */
export function exactAverageNoRounding(values: number[]): number {
  const valid = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (!valid.length) return 0;
  // Escalar a enteros (*100) para evitar imprecisión IEEE-754 y truncar sin redondear
  const scaledSum = valid.reduce((acc, v) => acc + Math.trunc(v * 100 + (v >= 0 ? 1e-9 : -1e-9)), 0);
  const truncated = Math.trunc(scaledSum / valid.length);
  return truncated / 100;
}

/**
 * Formatea una calificación exacta sin redondeo (ej. 7.5 -> "7.5" o "7,5", 8 -> "8", 8.33 -> "8.33").
 */
export function formatExactGrade(val: number | string | null | undefined, useComma = false): string {
  if (val === null || val === undefined || val === "") return "";
  const num = typeof val === "number" ? val : Number(String(val).replace(",", "."));
  if (!Number.isFinite(num)) return String(val);
  const sign = num < 0 ? "-" : "";
  const abs = Math.abs(num);
  const scaled = Math.trunc(abs * 100 + 1e-9);
  const intPart = Math.trunc(scaled / 100);
  const dec2 = scaled % 100;
  let out: string;
  if (dec2 === 0) out = `${sign}${intPart}`;
  else if (dec2 % 10 === 0) out = `${sign}${intPart}.${dec2 / 10}`;
  else out = `${sign}${intPart}.${String(dec2).padStart(2, "0")}`;
  return useComma ? out.replace(".", ",") : out;
}

/**
 * Formato oficial del Libro Matriz E.E.S. N° 45 (MODELO LIBRO MATRIZ FRENTE / REVERSO):
 *  - Entero: "8,00 (Ocho)"
 *  - Con decimales (sin redondeo): "7,50 (Siete/50)", "8,33 (Ocho/33)"
 */
export function formatLibroMatrizGrade(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === "") return "";
  const num = typeof val === "number" ? val : Number(String(val).replace(",", "."));
  if (!Number.isFinite(num)) return String(val);
  const scaled = Math.trunc(Math.abs(num) * 100 + 1e-9);
  const intPart = Math.trunc(scaled / 100);
  const dec2 = scaled % 100;
  const decStr = String(dec2).padStart(2, "0");
  const word = GRADE_WORDS[intPart] ?? String(intPart);
  if (dec2 === 0) return `${intPart},00 (${word})`;
  return `${intPart},${decStr} (${word}/${decStr})`;
}

/**
 * Formatea mes abreviado y año de 2 dígitos para Libro Matriz (ej. "DIC 26", "AGO 25", "FEB 27").
 */
export function formatLibroMatrizFecha(month: string | null | undefined, year: number | null | undefined): string {
  const m = String(month ?? "DIC")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\./g, "")
    .trim()
    .toUpperCase()
    .slice(0, 3) || "DIC";
  const y = year ? String(year).slice(-2) : "26";
  return `${m} ${y}`;
}

export type ClosureStage =
  | "APROBADA_CURSADA"
  | "APROBADA_INTENSIF_1C"
  | "PASE_DICIEMBRE"
  | "APROBADA_DICIEMBRE"
  | "PASE_FEBRERO"
  | "APROBADA_FEBRERO"
  | "DESAPROBADA_FEBRERO"
  | "PENDIENTE_MESA"
  | "EN_CURSO";

export interface AnnualClosureResult {
  status: "en_curso" | "acreditada" | "pendiente";
  finalGrade: number | null;
  finalNumericStr: string | null;
  accreditationInstance: string | null;
  stage: ClosureStage;
}

function parseNumericGrade(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const s = String(raw).trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Flujo lógico oficial de cierre (Fase 5 — Módulo 3):
 *  - 1.° y 2.° Cuatrimestre aprueban con 7 a 10 (SIN compensación entre cuatrimestres).
 *  - Intensificación 1.° Cuatrimestre (4 a 10, "Aprobó" o "TEA") recupera el 1.°C antes de Diciembre
 *    sin alterar ni sobrescribir la nota original de 1.°C en el boletín.
 *  - Aprobación directa: ambos cuatrimestres aprobados (7..10) -> final = promedio exacto SIN redondeo.
 *  - Si no aprueba uno o ambos cuatrimestres -> pasa a Diciembre (aprueba con 4..10).
 *  - Si no aprueba en Diciembre -> pasa a Febrero (aprueba con 4..10). En ese caso, la calificación de Febrero
 *    pasa a ser la calificación FINAL del estudiante (esté aprobada 4..10 o desaprobada 1..3).
 */
export function computeAnnualClosure(g: Omit<AnnualGradeFields, "finalGrade">): AnnualClosureResult {
  const c1 = g.c1Close != null && Number.isFinite(g.c1Close) ? g.c1Close : null;
  const c2 = g.c2Close != null && Number.isFinite(g.c2Close) ? g.c2Close : null;
  const int1cNum = parseNumericGrade(g.c2Intensif1c);
  // Fase 15 Módulo 1: Intensificación 1.° Cuatrimestre solo admite notas entre 7 y 10
  const int1cPassed = int1cNum !== null && int1cNum >= 7 && int1cNum <= 10;

  const dicNum = parseNumericGrade(g.intensifDic);
  const febNum = parseNumericGrade(g.intensifFeb);

  // Caso 3: Instancia de Febrero cargada (1 a 10; toma precedencia como calificación FINAL, aprobada 4..10 o desaprobada 1..3)
  if (febNum !== null) {
    const approved = febNum >= 4;
    return {
      status: approved ? "acreditada" : "pendiente",
      finalGrade: febNum,
      finalNumericStr: formatExactGrade(febNum),
      accreditationInstance: approved ? "intensificacion_febrero" : null,
      stage: approved ? "APROBADA_FEBRERO" : "DESAPROBADA_FEBRERO",
    };
  }
  if (g.intensifFeb === "Continúa intensificando" || g.intensifFeb === "CI") {
    return {
      status: "pendiente",
      finalGrade: null,
      finalNumericStr: null,
      accreditationInstance: null,
      stage: "PENDIENTE_MESA",
    };
  }

  // Caso 2: Instancia de Diciembre aprobada (4 a 10)
  if (dicNum !== null && dicNum >= 4) {
    return {
      status: "acreditada",
      finalGrade: dicNum,
      finalNumericStr: formatExactGrade(dicNum),
      accreditationInstance: "intensificacion_diciembre",
      stage: "APROBADA_DICIEMBRE",
    };
  }
  // Si desaprobó Diciembre (1..3 o "CI"), pasa a Febrero
  if (
    (dicNum !== null && dicNum < 4) ||
    g.intensifDic === "CI" ||
    g.intensifDic === "Continúa intensificando"
  ) {
    return {
      status: "pendiente",
      finalGrade: null,
      finalNumericStr: null,
      accreditationInstance: null,
      stage: "PASE_FEBRERO",
    };
  }

  // Caso 1A: Aprobación directa de cursada (AMBOS cuatrimestres >= 7, sin compensación)
  if (c1 !== null && c1 >= 7 && c2 !== null && c2 >= 7) {
    const avg = exactAverageNoRounding([c1, c2]);
    return {
      status: "acreditada",
      finalGrade: avg,
      finalNumericStr: formatExactGrade(avg),
      accreditationInstance: "cursada_cuatrimestral",
      stage: "APROBADA_CURSADA",
    };
  }

  // Caso 1B: 1.°C < 7 recuperado en "Intensificación 1.° Cuatrimestre" antes de Diciembre + 2.°C >= 7
  if (c1 !== null && c1 < 7 && int1cPassed && c2 !== null && c2 >= 7) {
    const finalVal = int1cNum !== null ? exactAverageNoRounding([int1cNum, c2]) : c2;
    return {
      status: "acreditada",
      finalGrade: finalVal,
      finalNumericStr: formatExactGrade(finalVal),
      accreditationInstance: "intensificacion_1c",
      stage: "APROBADA_INTENSIF_1C",
    };
  }

  // Si ambos cuatrimestres tienen nota pero no alcanzó los umbrales de aprobación -> Pase a Diciembre
  if (c1 !== null && c2 !== null) {
    return {
      status: "pendiente",
      finalGrade: null,
      finalNumericStr: null,
      accreditationInstance: null,
      stage: "PASE_DICIEMBRE",
    };
  }

  return {
    status: "en_curso",
    finalGrade: null,
    finalNumericStr: null,
    accreditationInstance: null,
    stage: "EN_CURSO",
  };
}

export type SequentialGradeKey =
  | "c1Prelim"
  | "c1Close"
  | "c2Prelim"
  | "c2Intensif1c"
  | "c2Close"
  | "intensifDic"
  | "intensifFeb";

export interface SequentialGradeLockInfo {
  allowed: boolean;
  reason: string | null;
}

export type SequentialGradeLocks = Record<SequentialGradeKey, SequentialGradeLockInfo>;

/**
 * Fase 6 Módulo 2: Validación secuencial estricta por estudiante.
 *  1. 1.° Preinforme: habilitado inicialmente.
 *  2. 1.° Cuatrimestre: solo si 1.° Preinforme ya tiene calificación cargada.
 *  3. 2.° Preinforme: instancia previa del segundo cuatrimestre.
 *  4. 2.° Cuatrimestre: solo si 2.° Preinforme ya tiene calificación cargada.
 *  5. Intensificación 1.° Cuatrimestre: solo si 1.° Cuatrimestre está desaprobado (1 a 6); se bloquea si es 7 a 10.
 *  6. Diciembre: se bloquea si la cursada está aprobada (7 a 10); se habilita si es menor a 7 (1 a 6) sin haber recuperado.
 *  7. Febrero: solo se habilita si Diciembre está desaprobado (1 a 3 o "Continúa intensificando").
 */
export function getSequentialGradeLocks(
  g: Pick<
    AnnualGradeFields,
    "c1Prelim" | "c1Close" | "c2Prelim" | "c2Intensif1c" | "c2Close" | "intensifDic" | "intensifFeb"
  >,
): SequentialGradeLocks {
  const hasC1Prelim = Boolean(g.c1Prelim && String(g.c1Prelim).trim());
  const hasC2Prelim = Boolean(g.c2Prelim && String(g.c2Prelim).trim());
  const c1 = g.c1Close != null && Number.isFinite(g.c1Close) ? g.c1Close : null;
  const c2 = g.c2Close != null && Number.isFinite(g.c2Close) ? g.c2Close : null;

  const int1cNum = parseNumericGrade(g.c2Intensif1c);
  const int1cPassed = int1cNum !== null && int1cNum >= 7 && int1cNum <= 10;

  const dicNum = parseNumericGrade(g.intensifDic);
  const dicFailed =
    (dicNum !== null && dicNum >= 1 && dicNum <= 3) ||
    g.intensifDic === "CI" ||
    g.intensifDic === "Continúa intensificando";
  const dicPassed = dicNum !== null && dicNum >= 4;

  // 2. 1.° Cuatrimestre
  const c1CloseLock: SequentialGradeLockInfo = hasC1Prelim
    ? { allowed: true, reason: null }
    : { allowed: false, reason: "Debe cargar primero el 1.° Preinforme." };

  // 4. 2.° Cuatrimestre
  const c2CloseLock: SequentialGradeLockInfo = hasC2Prelim
    ? { allowed: true, reason: null }
    : { allowed: false, reason: "Debe cargar primero el 2.° Preinforme." };

  // 5. Intensificación 1.° Cuatrimestre
  let int1cLock: SequentialGradeLockInfo;
  if (c1 === null) {
    int1cLock = { allowed: false, reason: "Debe cargar primero el 1.° Cuatrimestre." };
  } else if (c1 >= 7) {
    int1cLock = {
      allowed: false,
      reason: "1.° Cuatrimestre aprobado (7 a 10): bloqueado para Intensificación 1.° C.",
    };
  } else {
    int1cLock = { allowed: true, reason: null };
  }

  // 6. Diciembre (Regla escolar correcta: 7 a 10 bloquea Diciembre y Febrero; < 7 habilita Diciembre)
  const cursadaApproved =
    (c1 !== null && c1 >= 7 && c2 !== null && c2 >= 7) ||
    (c1 !== null && c1 < 7 && int1cPassed && c2 !== null && c2 >= 7);

  let dicLock: SequentialGradeLockInfo;
  if (cursadaApproved) {
    dicLock = {
      allowed: false,
      reason: "Materia aprobada en cursada (7 a 10): Diciembre y Febrero bloqueados.",
    };
  } else if (c1 === null || c2 === null) {
    dicLock = {
      allowed: false,
      reason: "Debe cargar 1.° y 2.° Cuatrimestre antes de calificar Diciembre.",
    };
  } else {
    dicLock = { allowed: true, reason: null };
  }

  // 7. Febrero (solo si Diciembre está desaprobado 1 a 3 o "Continúa intensificando")
  let febLock: SequentialGradeLockInfo;
  if (cursadaApproved) {
    febLock = {
      allowed: false,
      reason: "Materia aprobada en cursada (7 a 10): Febrero bloqueado.",
    };
  } else if (dicPassed) {
    febLock = {
      allowed: false,
      reason: "Aprobó en Diciembre (4 a 10): Febrero bloqueado.",
    };
  } else if (!dicFailed) {
    febLock = {
      allowed: false,
      reason: "Febrero solo se habilita si Diciembre está desaprobado (1 a 3).",
    };
  } else {
    febLock = { allowed: true, reason: null };
  }

  return {
    c1Prelim: { allowed: true, reason: null },
    c1Close: c1CloseLock,
    c2Prelim: { allowed: true, reason: null },
    c2Intensif1c: int1cLock,
    c2Close: c2CloseLock,
    intensifDic: dicLock,
    intensifFeb: febLock,
  };
}

/* ───────────── TABLAS RESUMEN DE PLANILLA DE CALIFICACIONES (RES. 1650/24) ───────────── */

export interface GradeSheetStudentInput {
  studentId: string;
  c1Close: number | null;
  c2Intensif1c: string | null;
  c2Close: number | null;
  intensifDic: string | null;
  intensifFeb: string | null;
  /** Cantidad de asistencias (presentes) en la materia por instancia (null = no hubo registro de asistencia en el período) */
  presentCountC1: number | null;
  presentCountC2: number | null;
  presentCountDic: number | null;
  presentCountFeb: number | null;
}

export interface PeriodSummaryColumn {
  totalEstudiantes: number;
  aprobados: number;
  desaprobados: number;
  sinEvaluar: number;
}

export interface GradeSheetSummaryTables {
  trayectorias: {
    c1: PeriodSummaryColumn;
    c2: PeriodSummaryColumn;
    dic: PeriodSummaryColumn;
    febMar: PeriodSummaryColumn;
    totales: PeriodSummaryColumn;
  };
  dictadoClases: {
    c1: { totalClases: number; clasesDadas: number };
    c2: { totalClases: number; clasesDadas: number };
  };
}

/**
 * Calcula las 2 Tablas Resumen Automáticas al pie de la Planilla de Calificaciones y su PDF:
 *  - Tabla 1 (1º C | 2º C | DIC | FEB-MAR | TOTALES):
 *    Regla de exclusión: todo estudiante con 0 presentes en el período se contabiliza ÚNICAMENTE
 *    en SIN EVALUAR y se excluye de APROBADAS/OS y DESAPROBADAS/OS para que la suma vertical
 *    cierre exactamente con TOTAL DE ESTUDIANTES.
 *  - Tabla 2 (1º C | 2º C): TOTAL DE CLASES DE LA MATERIA (Presentes + Ausentes del docente)
 *    y CLASES EFECTIVAMENTE DADAS (Presentes del docente).
 */
export function computeGradeSheetSummaryTables(params: {
  students: GradeSheetStudentInput[];
  teacherClassesC1: { present: number; absent: number };
  teacherClassesC2: { present: number; absent: number };
}): GradeSheetSummaryTables {
  const c1: PeriodSummaryColumn = { totalEstudiantes: 0, aprobados: 0, desaprobados: 0, sinEvaluar: 0 };
  const c2: PeriodSummaryColumn = { totalEstudiantes: 0, aprobados: 0, desaprobados: 0, sinEvaluar: 0 };
  const dic: PeriodSummaryColumn = { totalEstudiantes: 0, aprobados: 0, desaprobados: 0, sinEvaluar: 0 };
  const febMar: PeriodSummaryColumn = { totalEstudiantes: 0, aprobados: 0, desaprobados: 0, sinEvaluar: 0 };
  const totales: PeriodSummaryColumn = {
    totalEstudiantes: params.students.length,
    aprobados: 0,
    desaprobados: 0,
    sinEvaluar: 0,
  };

  for (const s of params.students) {
    const int1cNum = parseNumericGrade(s.c2Intensif1c);
    const int1cOk = int1cNum !== null && int1cNum >= 7 && int1cNum <= 10;
    const dicNum = parseNumericGrade(s.intensifDic);
    const febNum = parseNumericGrade(s.intensifFeb);

    // 1.° Cuatrimestre
    c1.totalEstudiantes++;
    if (s.presentCountC1 === 0) {
      c1.sinEvaluar++;
    } else if (s.c1Close !== null && s.c1Close >= 7) {
      c1.aprobados++;
    } else if (s.c1Close !== null && s.c1Close < 7) {
      c1.desaprobados++;
    } else {
      c1.sinEvaluar++;
    }

    // 2.° Cuatrimestre
    c2.totalEstudiantes++;
    if (s.presentCountC2 === 0) {
      c2.sinEvaluar++;
    } else if (s.c2Close !== null && s.c2Close >= 7) {
      c2.aprobados++;
    } else if (s.c2Close !== null && s.c2Close < 7) {
      c2.desaprobados++;
    } else {
      c2.sinEvaluar++;
    }

    const passedCursada =
      (s.c1Close !== null && s.c1Close >= 7 && s.c2Close !== null && s.c2Close >= 7) ||
      (s.c1Close !== null && s.c1Close < 7 && int1cOk && s.c2Close !== null && s.c2Close >= 7);

    // Diciembre: estudiantes que llegan a instancia Diciembre (no aprobaron cursada directa o tienen nota cargada en Dic)
    const inDic = !passedCursada && (s.intensifDic !== null || (s.c1Close !== null && s.c2Close !== null));
    if (inDic) {
      dic.totalEstudiantes++;
      if (s.presentCountDic === 0) {
        dic.sinEvaluar++;
      } else if (dicNum !== null && dicNum >= 4) {
        dic.aprobados++;
      } else if (
        (dicNum !== null && dicNum < 4) ||
        s.intensifDic === "CI" ||
        s.intensifDic === "Continúa intensificando"
      ) {
        dic.desaprobados++;
      } else {
        dic.sinEvaluar++;
      }
    }

    const passedDic = dicNum !== null && dicNum >= 4;

    // Febrero-Marzo: estudiantes que no aprobaron en cursada ni en Diciembre
    const inFeb = !passedCursada && !passedDic && (s.intensifFeb !== null || (inDic && s.intensifDic !== null));
    if (inFeb) {
      febMar.totalEstudiantes++;
      if (s.presentCountFeb === 0) {
        febMar.sinEvaluar++;
      } else if (febNum !== null && febNum >= 4) {
        febMar.aprobados++;
      } else if (
        (febNum !== null && febNum < 4) ||
        s.intensifFeb === "CI" ||
        s.intensifFeb === "Continúa intensificando"
      ) {
        febMar.desaprobados++;
      } else {
        febMar.sinEvaluar++;
      }
    }

    const passedFeb = febNum !== null && febNum >= 4;

    // TOTALES al cierre del ciclo (matrícula única del curso, suma vertical exacta)
    const zeroPresentAllYear =
      s.presentCountC1 === 0 &&
      (s.presentCountC2 === 0 || s.presentCountC2 === null) &&
      s.c1Close === null &&
      s.c2Close === null &&
      s.intensifDic === null &&
      s.intensifFeb === null;

    if (zeroPresentAllYear) {
      totales.sinEvaluar++;
    } else if (passedCursada || passedDic || passedFeb) {
      totales.aprobados++;
    } else if (
      s.intensifFeb !== null ||
      s.intensifDic !== null ||
      (s.c1Close !== null && s.c1Close < 7) ||
      (s.c2Close !== null && s.c2Close < 7)
    ) {
      totales.desaprobados++;
    } else {
      totales.sinEvaluar++;
    }
  }

  return {
    trayectorias: { c1, c2, dic, febMar, totales },
    dictadoClases: {
      c1: {
        totalClases: params.teacherClassesC1.present + params.teacherClassesC1.absent,
        clasesDadas: params.teacherClassesC1.present,
      },
      c2: {
        totalClases: params.teacherClassesC2.present + params.teacherClassesC2.absent,
        clasesDadas: params.teacherClassesC2.present,
      },
    },
  };
}

/**
 * Correcciones 10 Punto 5 — Regla de Promoción, Permanencia, Egreso y Completa Carrera (1° a 6° Año):
 *  - Estudiantes de 1° a 5° año:
 *      - Promueven al año inmediato superior quienes hayan aprobado al menos 1 materia cursada o recursada (`approvedInCycle >= 1`).
 *      - Únicamente permanecen en el mismo año quienes hayan aprobado 0 materias (`approvedInCycle === 0`).
 *  - Estudiantes de 6° año:
 *      - No promueven a un año superior.
 *      - Si aprobaron la totalidad de las materias del plan de estudios (`totalPendingAllYears === 0`) -> "egresa" (estado "egresado").
 *      - Si adeudan una o más materias tras Febrero-Marzo -> "completa_carrera" (estado "completa_carrera").
 */
export type CycleClosureDecision = "promociona" | "permanece" | "egresa" | "completa_carrera";

export function evaluateCycleClosureRule(params: {
  yearLevel: number;
  approvedInCycle: number;
  totalPendingAllYears: number;
}): { decision: CycleClosureDecision; studentStatus: "regular" | "egresado" | "completa_carrera" } {
  if (params.yearLevel >= 6) {
    if (params.totalPendingAllYears === 0) {
      return { decision: "egresa", studentStatus: "egresado" };
    }
    return { decision: "completa_carrera", studentStatus: "completa_carrera" };
  }
  if (params.approvedInCycle >= 1) {
    return { decision: "promociona", studentStatus: "regular" };
  }
  return { decision: "permanece", studentStatus: "regular" };
}

/* ───────────── FASE 14 MÓDULO 2: FLUJO LÓGICO DE ACTAS VOLANTES (AGOSTO -> DICIEMBRE -> FEBRERO) ───────────── */

export interface ExamBoardClosureResult {
  agostoNorm: string | null;
  diciembreNorm: string | null;
  febreroNorm: string | null;
  agostoAllowed: boolean;
  diciembreAllowed: boolean;
  febreroAllowed: boolean;
  diciembreBlockReason: string | null;
  febreroBlockReason: string | null;
  finalNumeric: number | null;
  finalDisplay: string; // "" | "1".."10" | "AUS"
  condition: "PENDIENTE" | "APROBADO" | "DESAPROBADO" | "AUSENTE";
  shouldSyncApprovedToLibroMatriz: boolean;
}

function parseExamInstance(raw: string | number | null | undefined): {
  kind: "empty" | "ausente" | "aprobado" | "desaprobado";
  num: number | null;
  norm: string | null;
} {
  if (raw === null || raw === undefined) return { kind: "empty", num: null, norm: null };
  const s = String(raw).trim().toUpperCase();
  if (!s) return { kind: "empty", num: null, norm: null };
  if (s === "AUS" || s === "AUSENTE") return { kind: "ausente", num: null, norm: "AUS" };
  const n = Number(s);
  if (Number.isInteger(n) && n >= 1 && n <= 10) {
    return {
      kind: n >= 4 ? "aprobado" : "desaprobado",
      num: n,
      norm: String(n),
    };
  }
  return { kind: "empty", num: null, norm: null };
}

/**
 * Calcula las habilitaciones secuenciales y la calificación final automática en Actas Volantes (Fase 14):
 *  - Agosto:
 *      - Aprueba (4 a 10) -> nota final = Agosto; bloquea Diciembre y Febrero.
 *      - Desaprueba (Ausente o 1 a 3) -> habilita Diciembre.
 *  - Diciembre:
 *      - Aprueba (4 a 10) -> nota final = Diciembre; bloquea Febrero.
 *      - Desaprueba (Ausente o 1 a 3) -> habilita Febrero.
 *  - Febrero:
 *      - Su nota (4 a 10, 1 a 3 o Ausente) pasa automáticamente a ser la calificación final del acta.
 *  - Libro Matriz:
 *      - Solo las calificaciones aprobadas (4 a 10) se vuelcan como aprobadas; "Ausente" o 1..3 jamás pasan como aprobadas.
 */
export function computeExamBoardClosure(input: {
  agostoGrade?: string | number | null;
  diciembreGrade?: string | number | null;
  febreroGrade?: string | number | null;
}): ExamBoardClosureResult {
  const ago = parseExamInstance(input.agostoGrade);
  const dic = parseExamInstance(input.diciembreGrade);
  const feb = parseExamInstance(input.febreroGrade);

  if (ago.kind === "aprobado" && ago.num !== null) {
    return {
      agostoNorm: ago.norm,
      diciembreNorm: null,
      febreroNorm: null,
      agostoAllowed: true,
      diciembreAllowed: false,
      febreroAllowed: false,
      diciembreBlockReason: "Aprobó en Agosto (4 a 10); Diciembre y Febrero quedan bloqueados.",
      febreroBlockReason: "Aprobó en Agosto (4 a 10); Diciembre y Febrero quedan bloqueados.",
      finalNumeric: ago.num,
      finalDisplay: String(ago.num),
      condition: "APROBADO",
      shouldSyncApprovedToLibroMatriz: true,
    };
  }

  if (ago.kind === "empty") {
    return {
      agostoNorm: null,
      diciembreNorm: dic.norm,
      febreroNorm: feb.norm,
      agostoAllowed: true,
      diciembreAllowed: false,
      febreroAllowed: false,
      diciembreBlockReason: "Debe registrar primero Agosto (1 a 3 o Ausente) para habilitar Diciembre.",
      febreroBlockReason: "Debe registrar primero Agosto y Diciembre para habilitar Febrero.",
      finalNumeric: null,
      finalDisplay: "",
      condition: "PENDIENTE",
      shouldSyncApprovedToLibroMatriz: false,
    };
  }

  // Agosto desaprobado (1..3 o Ausente) -> habilita Diciembre
  if (dic.kind === "aprobado" && dic.num !== null) {
    return {
      agostoNorm: ago.norm,
      diciembreNorm: dic.norm,
      febreroNorm: null,
      agostoAllowed: true,
      diciembreAllowed: true,
      febreroAllowed: false,
      diciembreBlockReason: null,
      febreroBlockReason: "Aprobó en Diciembre (4 a 10); Febrero queda bloqueado.",
      finalNumeric: dic.num,
      finalDisplay: String(dic.num),
      condition: "APROBADO",
      shouldSyncApprovedToLibroMatriz: true,
    };
  }

  if (dic.kind === "empty") {
    return {
      agostoNorm: ago.norm,
      diciembreNorm: null,
      febreroNorm: feb.norm,
      agostoAllowed: true,
      diciembreAllowed: true,
      febreroAllowed: false,
      diciembreBlockReason: null,
      febreroBlockReason: "Debe registrar primero Diciembre (1 a 3 o Ausente) para habilitar Febrero.",
      finalNumeric: null,
      finalDisplay: "",
      condition: "PENDIENTE",
      shouldSyncApprovedToLibroMatriz: false,
    };
  }

  // Diciembre desaprobado (1..3 o Ausente) -> habilita Febrero
  if (feb.kind === "aprobado" && feb.num !== null) {
    return {
      agostoNorm: ago.norm,
      diciembreNorm: dic.norm,
      febreroNorm: feb.norm,
      agostoAllowed: true,
      diciembreAllowed: true,
      febreroAllowed: true,
      diciembreBlockReason: null,
      febreroBlockReason: null,
      finalNumeric: feb.num,
      finalDisplay: String(feb.num),
      condition: "APROBADO",
      shouldSyncApprovedToLibroMatriz: true,
    };
  }

  if (feb.kind === "desaprobado" && feb.num !== null) {
    return {
      agostoNorm: ago.norm,
      diciembreNorm: dic.norm,
      febreroNorm: feb.norm,
      agostoAllowed: true,
      diciembreAllowed: true,
      febreroAllowed: true,
      diciembreBlockReason: null,
      febreroBlockReason: null,
      finalNumeric: feb.num,
      finalDisplay: String(feb.num),
      condition: "DESAPROBADO",
      shouldSyncApprovedToLibroMatriz: false,
    };
  }

  if (feb.kind === "ausente") {
    return {
      agostoNorm: ago.norm,
      diciembreNorm: dic.norm,
      febreroNorm: "AUS",
      agostoAllowed: true,
      diciembreAllowed: true,
      febreroAllowed: true,
      diciembreBlockReason: null,
      febreroBlockReason: null,
      finalNumeric: null,
      finalDisplay: "AUS",
      condition: "AUSENTE",
      shouldSyncApprovedToLibroMatriz: false,
    };
  }

  return {
    agostoNorm: ago.norm,
    diciembreNorm: dic.norm,
    febreroNorm: null,
    agostoAllowed: true,
    diciembreAllowed: true,
    febreroAllowed: true,
    diciembreBlockReason: null,
    febreroBlockReason: null,
    finalNumeric: null,
    finalDisplay: "",
    condition: "PENDIENTE",
    shouldSyncApprovedToLibroMatriz: false,
  };
}

/* ───────────── FASE 15 MÓDULO 3: VALIDACIÓN DE TRAYECTORIAS EN CONSOLA EDTE ───────────── */

export interface EdteTrajectoryRowInput {
  subjectId: string;
  subjectName?: string;
  yearLevel: number;
  owedFromPrevious?: boolean;
  edteState: string;
}

export interface EdteValidationResult {
  valid: boolean;
  cursadaTotal: number;
  mesaTotal: number;
  owedTotal: number;
  sinCursarAllowed: boolean;
  warnings: string[];
}

/**
 * Valida las 4 reglas obligatorias de Consola EDTE (Fase 15 Módulo 3):
 *  1. Tope de cursada/recursada <= 12 materias (CURSA + A_CURSAR_PRIMERA_VEZ + A_RECURSAR).
 *  2. Tope de Mesas Examinadoras <= 4 materias (A_INTENSIFICAR).
 *  3. "Sin cursar" (SIN_CURSAR) exclusivo para estudiantes con MÁS de 16 materias adeudadas.
 *  4. Exclusión mutua (Cursada vs. Mesa examinadora): no puede ir a Mesa examinadora en una materia
 *     del año que está cursando actualmente ni estar simultáneamente en cursada/recursada y mesa.
 */
export function validateEdteTrajectory(params: {
  rows: EdteTrajectoryRowInput[];
  studentCurrentYearLevel: number;
  isCompletaCarrera?: boolean;
}): EdteValidationResult {
  const { rows, studentCurrentYearLevel, isCompletaCarrera = false } = params;
  const warnings: string[] = [];

  const isCursadaState = (st: string) =>
    st === "CURSA" || st === "A_CURSAR_PRIMERA_VEZ" || st === "A_RECURSAR";

  const cursadaRows = rows.filter((r) => isCursadaState(r.edteState));
  const mesaRows = rows.filter((r) => r.edteState === "A_INTENSIFICAR");
  const sinCursarRows = rows.filter((r) => r.edteState === "SIN_CURSAR");

  const owedTotal = rows.filter(
    (r) =>
      Boolean(r.owedFromPrevious) ||
      r.edteState === "A_INTENSIFICAR" ||
      r.edteState === "A_RECURSAR" ||
      r.edteState === "PENDIENTE_DEFINICION" ||
      (r.yearLevel < studentCurrentYearLevel && r.edteState === "SIN_CURSAR"),
  ).length;

  const cursadaTotal = cursadaRows.length;
  const mesaTotal = mesaRows.length;
  const sinCursarAllowed = owedTotal > 16;

  // Regla 1: Tope de cursada/recursada <= 12
  if (cursadaTotal > 12) {
    warnings.push(
      `Tope de cursada/recursada superado (${cursadaTotal}/12): ningún estudiante puede cursar o recursar más de 12 materias en total por ciclo lectivo (sumando Cursa / Cursa por primera vez + Recursa).`,
    );
  }

  // Regla 2: Tope de mesas examinadoras <= 4
  if (mesaTotal > 4) {
    warnings.push(
      `Tope de Mesas Examinadoras superado (${mesaTotal}/4): cada estudiante puede tener hasta 4 materias en estado «Mesa examinadora».`,
    );
  }

  // Regla 3: Uso exclusivo de "Sin cursar" (> 16 materias adeudadas)
  if (sinCursarRows.length > 0 && !sinCursarAllowed) {
    warnings.push(
      `Opción «Sin cursar» no permitida: solo se habilita cuando el estudiante posee más de 16 materias adeudadas (actualmente registra ${owedTotal}).`,
    );
  }

  // Regla 4: Exclusión mutua (Cursada vs. Mesa examinadora)
  const cursadaSubjectIds = new Set(cursadaRows.map((r) => r.subjectId));
  const conflictCurrentYear = !isCompletaCarrera
    ? mesaRows.filter((r) => r.yearLevel === studentCurrentYearLevel)
    : [];
  const conflictSameSubject = mesaRows.filter((r) => cursadaSubjectIds.has(r.subjectId));
  const conflictAll = [...conflictCurrentYear, ...conflictSameSubject];
  if (conflictAll.length > 0) {
    const names = [
      ...new Set(conflictAll.map((r) => `${r.subjectName ?? r.subjectId} (${r.yearLevel}°)`)),
    ].join(", ");
    warnings.push(
      `Exclusión mutua (Cursada vs. Mesa examinadora): ningún estudiante puede figurar en «Mesa examinadora» de una materia que esté cursando o recursando en el mismo ciclo lectivo (${names}).`,
    );
  }

  return {
    valid: warnings.length === 0,
    cursadaTotal,
    mesaTotal,
    owedTotal,
    sinCursarAllowed,
    warnings,
  };
}

/**
 * Fase 20: Ordenamiento de nómina por materia (Calificaciones, Planilla Anual PDF y Asistencia por materia).
 *  1. Primero: Estudiantes regulares ("CURSA" / "CURSA POR 1RA VEZ"), ordenados alfabéticamente por Apellido y Nombre.
 *  2. Últimos: Estudiantes recursantes ("RECURSA"), ordenados alfabéticamente entre sí por Apellido y Nombre.
 */
export function sortSubjectRosterWithRecursantesLast<
  T extends { lastName: string; firstName: string; cursadaCondition?: string | null },
>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const aRec = a.cursadaCondition === "RECURSA" ? 1 : 0;
    const bRec = b.cursadaCondition === "RECURSA" ? 1 : 0;
    if (aRec !== bRec) return aRec - bRec;
    return (
      a.lastName.localeCompare(b.lastName, "es", { sensitivity: "base" }) ||
      a.firstName.localeCompare(b.firstName, "es", { sensitivity: "base" })
    );
  });
}
