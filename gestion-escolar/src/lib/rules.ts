import "server-only";
import { getDb, schema } from "@/db";
import { and, eq } from "drizzle-orm";

export interface DefaultRuleSeed {
  code: string;
  name: string;
  description: string;
  category: "evaluacion" | "asistencia" | "promocion" | "alertas" | "calendario";
  normReference: string;
  article: string;
  validFrom: string;
  status: "vigente" | "pendiente_verificacion";
  value: Record<string, unknown>;
  verifiedSource: string;
}

/**
 * Reglas normativas verificadas directamente en los textos oficiales descargados
 * de https://normas.gba.gob.ar/ar-b/resolucion-conjunta/2024/1650/440121
 */
export const VERIFIED_RULES_1650_24: DefaultRuleSeed[] = [
  {
    code: "ASIST_TOPE_INSTITUCIONAL",
    name: "Límite anual de inasistencias institucionales y cómputo",
    description:
      "Tope de 28 inasistencias institucionales por ciclo lectivo. 1 falta por turno único, 0.5 por turno cuando existe contraturno/doble turno, 0.25 por llegada tarde de hasta 20 minutos.",
    category: "asistencia",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 4, Incisos 7, 8, 9 y 10",
    validFrom: "2024-06-25",
    status: "vigente",
    value: {
      maxInstitutionalAbsences: 28,
      singleShiftWeight: 1,
      doubleOrContraShiftWeight: 0.5,
      lateArrivalUpToMinutes: 20,
      lateArrivalWeight: 0.25,
      continuesAttendingAfterLimit: true,
    },
    verifiedSource: "normativa_oficial/Anexo_4.pdf",
  },
  {
    code: "ASIST_PORCENTAJE_MATERIA",
    name: "Asistencia mínima por materia al superar el tope institucional",
    description:
      "Si el estudiante supera las 28 inasistencias institucionales, se evalúa el 75% de asistencia sobre las clases efectivamente dictadas por materia; si no lo alcanza, intensifica.",
    category: "asistencia",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 4, Inciso 11",
    validFrom: "2024-06-25",
    status: "vigente",
    value: {
      minAttendancePercentBySubject: 75,
      triggerOnInstitutionalExceeded: true,
      actionIfBelow: "intensificacion_obligatoria",
    },
    verifiedSource: "normativa_oficial/Anexo_4.pdf",
  },
  {
    code: "ASIST_ALERTA_CONSECUTIVAS",
    name: "Alerta automática por inasistencias consecutivas",
    description:
      "Ante 3 o más inasistencias consecutivas, Conducción, Preceptoría y EOE deben comunicarse con responsables, labrar acta en legajo y procurar el reintegro.",
    category: "alertas",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 4, Inciso 23",
    validFrom: "2024-06-25",
    status: "vigente",
    value: {
      consecutiveAbsencesThreshold: 3,
      notifyRoles: ["eoe", "preceptor", "conduccion"],
      requiresActInLegajo: true,
    },
    verifiedSource: "normativa_oficial/Anexo_4.pdf",
  },
  {
    code: "ASIST_UMBRALES_CITACION",
    name: "Umbrales escalonados de inasistencias acumuladas y Plan de Continuidad",
    description:
      "10 faltas: reunión con responsables. 20 faltas: segunda citación. 28 faltas: reunión Conducción + EOE + responsables y Plan de Continuidad Pedagógica Personalizado.",
    category: "alertas",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 4, Incisos 24, 25, 26 y 27",
    validFrom: "2024-06-25",
    status: "vigente",
    value: {
      firstWarningAt: 10,
      secondWarningAt: 20,
      criticalLimitAt: 28,
      repeatedAbsenceMonthlyThreshold: 5,
    },
    verifiedSource: "normativa_oficial/Anexo_4.pdf",
  },
  {
    code: "EVAL_VALORACIONES_PRELIMINARES",
    name: "Valoraciones preliminares cuatrimestrales (TEA / TEP / TED)",
    description:
      "A mediados de cada cuatrimestre (mayo y octubre) se informan avances mediante TEA, TEP y TED.",
    category: "evaluacion",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 5, Inciso 2",
    validFrom: "2024-06-25",
    status: "vigente",
    value: {
      categories: ["TEA", "TEP", "TED"],
      months: [5, 10],
    },
    verifiedSource: "normativa_oficial/Anexo_5.pdf",
  },
  {
    code: "EVAL_CUATRIMESTRES_ESCALA",
    name: "Escala numérica cuatrimestral y aprobación de cursada",
    description:
      "Calificación entera de 1 a 10 al cierre de cada cuatrimestre. Aprobación de 7 a 10. Si ambos cuatrimestres ≥ 7, la calificación final es el promedio. Prohibido ponderar convivencia.",
    category: "evaluacion",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 5, Incisos 3, 4 y 8",
    validFrom: "2024-06-25",
    status: "vigente",
    value: {
      minGrade: 1,
      maxGrade: 10,
      passingTermGrade: 7,
      integerOnly: true,
      excludeConductFromGrade: true,
    },
    verifiedSource: "normativa_oficial/Anexo_5.pdf",
  },
  {
    code: "EVAL_INTENSIFICACION",
    name: "Períodos de intensificación y acreditación de materias",
    description:
      "En diciembre, febrero/marzo y períodos institucionales, la aprobación de saberes intensificados se califica de 4 a 10. Si no aprueba, se consigna 'Continúa intensificando'.",
    category: "evaluacion",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 5, Incisos 5, 6, 8, 9, 25 y 34",
    validFrom: "2024-06-25",
    status: "vigente",
    value: {
      minPassingIntensificationGrade: 4,
      maxGrade: 10,
      notPassedLabel: "Continúa intensificando",
      instances: ["2do_cuatrimestre", "diciembre", "febrero_marzo"],
    },
    verifiedSource: "normativa_oficial/Anexo_5.pdf",
  },
  {
    code: "EVAL_PENDIENTES_EDTE",
    name: "Acreditación por materia, tope de 4 pendientes e intervención EDTE",
    description:
      "Las materias aprobadas no se recursan. Hasta 4 pendientes se intensifican; con 5 o más interviene el EDTE para definir 4 a intensificar y el resto a recursar. Máximo 12 materias por año.",
    category: "promocion",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 5, Incisos 1, 12, 13, 14 y 17",
    validFrom: "2024-06-25",
    status: "vigente",
    value: {
      maxPendingToIntensify: 4,
      edteInterventionFromPending: 5,
      maxTotalSubjectsPerYear: 12,
      repeatFullYearIfAllPending: true,
      approvedSubjectsNeverRepeated: true,
    },
    verifiedSource: "normativa_oficial/Anexo_5.pdf",
  },
  {
    code: "EVAL_MODELOS_INTENSIFICACION",
    name: "Combinación institucional de Modelos de Intensificación",
    description:
      "Combinación adoptada por la institución (A: M1+M2, B: M1+M3, C: M1+M2+M3, D: M1+M4), vigente por un mínimo de 3 ciclos lectivos.",
    category: "evaluacion",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 5, Incisos 26 a 36",
    validFrom: "2024-06-25",
    status: "vigente",
    value: {
      combination: "A",
      models: ["Modelo 1", "Modelo 2"],
      minDurationYears: 3,
    },
    verifiedSource: "normativa_oficial/Anexo_5.pdf",
  },
  {
    code: "EVAL_EGRESO_COMISIONES",
    name: "Comisiones Evaluadoras para completar el Nivel (6° año)",
    description:
      "Estudiantes de 6° con materias pendientes intensifican en diciembre y febrero/marzo, y luego rinden en Comisiones Evaluadoras desde abril (aprobación 4 a 10).",
    category: "promocion",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 5, Incisos 16 y 21",
    validFrom: "2024-06-25",
    status: "vigente",
    value: {
      minPassingCommissionGrade: 4,
      maxGrade: 10,
      commissionsStartMonth: 4,
    },
    verifiedSource: "normativa_oficial/Anexo_5.pdf",
  },
];

export async function getRuleValue<T extends Record<string, unknown>>(
  code: string,
  schoolYear: number,
): Promise<T | null> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(schema.academicRules)
    .where(and(eq(schema.academicRules.code, code), eq(schema.academicRules.schoolYear, schoolYear)))
    .limit(1);
  if (rows.length === 0) return null;
  return rows[0].value as T;
}

/**
 * Evalúa la situación normativa de un estudiante bajo Res. 1650/24 (sin inventar criterios).
 */
export function evaluateTrajectory1650(params: {
  pendingCount: number;
  totalSubjectsCount: number;
  yearLevel: number;
  maxPending?: number;
  edteFrom?: number;
}): {
  status: "promociona" | "intensifica_hasta_4" | "requiere_edte" | "recursa_completo" | "egresa" | "egreso_pendiente";
  label: string;
  needsEdte: boolean;
} {
  const maxPending = params.maxPending ?? 4;
  const edteFrom = params.edteFrom ?? 5;

  if (params.yearLevel >= 6) {
    if (params.pendingCount === 0) {
      return { status: "egresa", label: "Egresa — Nivel Completo", needsEdte: false };
    }
    return {
      status: "egreso_pendiente",
      label: `Egreso con ${params.pendingCount} pendiente(s) — Intensificación / Comisiones`,
      needsEdte: params.pendingCount >= edteFrom,
    };
  }

  if (params.totalSubjectsCount > 0 && params.pendingCount >= params.totalSubjectsCount) {
    return {
      status: "recursa_completo",
      label: "Todas pendientes — Recursado del año completo (Anexo 5, Inc. 17)",
      needsEdte: true,
    };
  }

  if (params.pendingCount === 0) {
    return { status: "promociona", label: "Aprobación total — Promociona al año siguiente", needsEdte: false };
  }

  if (params.pendingCount <= maxPending) {
    return {
      status: "intensifica_hasta_4",
      label: `Avanza con ${params.pendingCount} pendiente(s) en intensificación (Anexo 5, Inc. 12)`,
      needsEdte: false,
    };
  }

  return {
    status: "requiere_edte",
    label: `${params.pendingCount} pendientes — Intervención EDTE obligatoria (4 intensifican, ${params.pendingCount - maxPending} recursan)`,
    needsEdte: true,
  };
}
