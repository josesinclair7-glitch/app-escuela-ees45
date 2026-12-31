/**
 * Fase 7 Módulos 3, 4 y 5:
 * Lógica pura de cálculo de Cierre de Registros mensual, contraturno Educación Física (0,5)
 * y umbrales de alertas automáticas (10, 20, 28 inasistencias).
 *
 * Sin `server-only` para poder ser testeado directamente con `npm test` y compartido en cliente/servidor.
 */

export const SCHOOL_DAY_EVENT_TYPES = [
  { key: "suspension_edilicia", label: "Suspensión por factores edilicios (agua, luz)" },
  { key: "ausencia_docentes", label: "Ausencia de docentes" },
  { key: "lluvia", label: "Lluvia" },
  { key: "feriado", label: "Feriado" },
  { key: "asueto", label: "Asueto" },
  { key: "otras_causas", label: "Otras causas" },
] as const;

export type SchoolDayEventType = (typeof SCHOOL_DAY_EVENT_TYPES)[number]["key"];

export const ABSENCE_THRESHOLDS = [10, 20, 28] as const;

export function isEducacionFisicaSubject(subjectName: string, subjectCode?: string | null): boolean {
  const norm = String(subjectName ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  const code = String(subjectCode ?? "").trim().toUpperCase();
  return norm.includes("EDUCACION FISICA") || norm.includes("ED FISICA") || code === "EFC";
}

export function formatAbsenceThresholdMessage(studentFullName: string, threshold: number): string {
  return `${studentFullName} ha alcanzado las ${threshold} inasistencias, deberá acercarse al establecimiento a firmar el acta de notificación de inasistencias.`;
}

/**
 * Redondeo administrativo a número entero (Fase 7 Módulo 5.C):
 *  - Primer decimal >= 5 -> redondea hacia arriba (ej. 26.6 -> 27)
 *  - Primer decimal <= 4 -> redondea hacia abajo (ej. 26.48 -> 26)
 */
export function roundAdministrativeMean(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const intPart = Math.floor(value);
  const firstDecimal = Math.floor((value - intPart) * 10 + 1e-9);
  return firstDecimal >= 5 ? intPart + 1 : intPart;
}

/**
 * Porcentajes a 2 decimales con cierre exacto al 100,00% (Fase 7 Módulo 5.D):
 * Si la suma da 99,99% o 100,01%, ajusta ±0,01% en % de inasistencia para que sume exactamente 100,00%.
 */
export function computeBalancedPercentages(
  totalAsistencias: number,
  totalInasistencias: number,
  asistenciaPerfecta: number,
): { pctAsistencia: number; pctInasistencia: number } {
  if (asistenciaPerfecta <= 0) {
    return { pctAsistencia: 0, pctInasistencia: 0 };
  }
  const pctAsistencia = Math.round(((totalAsistencias * 100) / asistenciaPerfecta) * 100) / 100;
  let pctInasistencia = Math.round(((totalInasistencias * 100) / asistenciaPerfecta) * 100) / 100;
  const diffCents = Math.round((100 - (pctAsistencia + pctInasistencia)) * 100);
  if (diffCents !== 0) {
    pctInasistencia = Math.round((pctInasistencia + diffCents / 100) * 100) / 100;
  }
  return { pctAsistencia, pctInasistencia };
}

export interface MonthlyStudentRecord {
  studentId: string;
  fullName: string;
  legajo: string;
  /** Fecha YYYY-MM-DD desde la cual pertenece al curso (opcional; si es anterior al mes, cursa desde el día 1) */
  enrolledFrom?: string | null;
  /** Fecha YYYY-MM-DD de baja/pase/egreso (opcional; si es posterior o null, cursa hasta fin de mes) */
  enrolledUntil?: string | null;
}

export interface MonthlyAttendanceEntry {
  studentId: string;
  date: string; // YYYY-MM-DD
  /** "presente" | "tarde" | "ausente" | "retiro_anticipado" | "cuarto_falta" | "SUSP" */
  status: string;
  /** true cuando es Inasistencia Justificada Individual (JUST — Res. 1650/24) */
  justified?: boolean;
}

export interface MonthlyEfAbsenceEntry {
  studentId: string;
  date: string; // YYYY-MM-DD
}

export interface StudentMonthlySummary {
  studentId: string;
  fullName: string;
  legajo: string;
  diasHabilesAlumno: number;
  asistencias: number;
  inasistencias: number;
  inasistenciasJustificadas: number;
  inasistenciasInjustificadas: number;
}

export interface MonthlyCierreResult {
  year: number;
  month: number; // 1..12
  diasHabilesMes: number;
  workingDates: string[];
  excludedDates: { date: string; reason: string }[];
  asistenciaPerfecta: number;
  totalAsistencias: number;
  totalInasistencias: number;
  totalInasistenciasJustificadas: number;
  totalInasistenciasInjustificadas: number;
  asistenciaMediaExacta: number;
  asistenciaMediaRedondeada: number;
  pctAsistencia: number;
  pctInasistencia: number;
  studentsCount: number;
  hasEnrollmentMovements: boolean;
  perStudent: StudentMonthlySummary[];
}

/**
 * Obtiene los días hábiles (Lunes a Viernes) de un mes calendario descontando las fechas excluidas
 * (feriados, asuetos, lluvia, suspensión edilicia, ausencia de docentes, otras causas).
 */
export function getWorkingDatesForMonth(
  year: number,
  month: number, // 1..12
  excludedMap: Map<string, string>,
): { workingDates: string[]; excludedDates: { date: string; reason: string }[] } {
  const daysInMonth = new Date(year, month, 0).getDate();
  const workingDates: string[] = [];
  const excludedDates: { date: string; reason: string }[] = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month - 1, d);
    const dow = dt.getDay(); // 0=Dom, 6=Sab
    if (dow === 0 || dow === 6) continue;
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const reason = excludedMap.get(iso);
    if (reason) {
      excludedDates.push({ date: iso, reason });
    } else {
      workingDates.push(iso);
    }
  }
  return { workingDates, excludedDates };
}

/**
 * Ejecuta los 4 cálculos exactos del Cierre de Registros mensual (Fase 7 Módulo 5):
 *  - Escenario A (curso estable) y Escenario B (altas/bajas dentro del mes).
 *  - Llegadas tarde = PRESENTE (1 asistencia, 0 inasistencia).
 *  - Fracciones: 1/2 falta (retiro anticipado o contraturno EF ausente) = 0,5 inasistencia y 0,5 asistencia;
 *    1/4 falta = 0,25 inasistencia y 0,75 asistencia.
 *  - Garantiza siempre: Total de asistencias + Total de inasistencias = Asistencia perfecta.
 */
export function computeMonthlyCierreRegistros(params: {
  year: number;
  month: number;
  excludedDatesMap: Map<string, string>;
  students: MonthlyStudentRecord[];
  institutionalAttendance: MonthlyAttendanceEntry[];
  efAbsences?: MonthlyEfAbsenceEntry[];
}): MonthlyCierreResult {
  const { workingDates, excludedDates } = getWorkingDatesForMonth(
    params.year,
    params.month,
    params.excludedDatesMap,
  );
  const diasHabilesMes = workingDates.length;

  // Mapear asistencia institucional por (studentId, date)
  const instMap = new Map<string, { status: string; justified: boolean }>();
  for (const a of params.institutionalAttendance) {
    instMap.set(`${a.studentId}::${a.date}`, { status: a.status, justified: Boolean(a.justified) });
  }

  // Mapear ausencias de contraturno Educación Física por (studentId, date)
  const efAbsentSet = new Set<string>();
  for (const ef of params.efAbsences ?? []) {
    efAbsentSet.add(`${ef.studentId}::${ef.date}`);
  }

  let asistenciaPerfecta = 0;
  let totalAsistencias = 0;
  let totalInasistencias = 0;
  let totalInasistenciasJustificadas = 0;
  let totalInasistenciasInjustificadas = 0;
  let hasEnrollmentMovements = false;
  const perStudent: StudentMonthlySummary[] = [];

  for (const stu of params.students) {
    // Filtrar días hábiles reales que el estudiante perteneció al curso (Escenario A / B)
    // y excluir además cualquier día con código interno `SUSP` (Suspensión de clases no computable)
    const studentWorkingDates = workingDates.filter((iso) => {
      if (stu.enrolledFrom && iso < stu.enrolledFrom) return false;
      if (stu.enrolledUntil && iso > stu.enrolledUntil) return false;
      const rec = instMap.get(`${stu.studentId}::${iso}`);
      if (rec?.status === "SUSP") return false;
      return true;
    });

    if (studentWorkingDates.length !== diasHabilesMes) {
      hasEnrollmentMovements = true;
    }

    let stuAsist = 0;
    let stuInasist = 0;
    let stuInasistJust = 0;
    let stuInasistInjust = 0;

    for (const iso of studentWorkingDates) {
      const rec = instMap.get(`${stu.studentId}::${iso}`);
      const status = rec?.status;
      const isJust = Boolean(rec?.justified);
      const efAbsent = efAbsentSet.has(`${stu.studentId}::${iso}`);

      let dayInasist = 0;
      let dayJust = 0;
      if (status === "ausente") {
        dayInasist = 1;
        if (isJust) dayJust = 1;
      } else if (status === "retiro_anticipado") {
        dayInasist = 0.5;
        if (isJust) dayJust = 0.5;
      } else if (status === "cuarto_falta") {
        dayInasist = 0.25;
        if (isJust) dayJust = 0.25;
      } else {
        // "presente", "tarde" (criterio Fase 7: llegada tarde = PRESENTE) o día sin falta registrada
        dayInasist = 0;
      }

      // Contraturno Educación Física: suma 0,5 inasistencia sin exceder 1,0 en el día hábil para conservar la ecuación de control diaria (= 1)
      if (efAbsent) {
        dayInasist = Math.min(1, dayInasist + 0.5);
      }

      const dayInjust = Math.round(Math.max(0, dayInasist - dayJust) * 100) / 100;
      const dayAsist = Math.round((1 - dayInasist) * 100) / 100;
      stuInasist = Math.round((stuInasist + dayInasist) * 100) / 100;
      stuInasistJust = Math.round((stuInasistJust + dayJust) * 100) / 100;
      stuInasistInjust = Math.round((stuInasistInjust + dayInjust) * 100) / 100;
      stuAsist = Math.round((stuAsist + dayAsist) * 100) / 100;
    }

    const stuPerfecta = studentWorkingDates.length;
    asistenciaPerfecta = Math.round((asistenciaPerfecta + stuPerfecta) * 100) / 100;
    totalAsistencias = Math.round((totalAsistencias + stuAsist) * 100) / 100;
    totalInasistencias = Math.round((totalInasistencias + stuInasist) * 100) / 100;
    totalInasistenciasJustificadas = Math.round((totalInasistenciasJustificadas + stuInasistJust) * 100) / 100;
    totalInasistenciasInjustificadas = Math.round((totalInasistenciasInjustificadas + stuInasistInjust) * 100) / 100;

    perStudent.push({
      studentId: stu.studentId,
      fullName: stu.fullName,
      legajo: stu.legajo,
      diasHabilesAlumno: stuPerfecta,
      asistencias: stuAsist,
      inasistencias: stuInasist,
      inasistenciasJustificadas: stuInasistJust,
      inasistenciasInjustificadas: stuInasistInjust,
    });
  }

  const asistenciaMediaExacta =
    diasHabilesMes > 0 ? Math.round((totalAsistencias / diasHabilesMes) * 100) / 100 : 0;
  const asistenciaMediaRedondeada = roundAdministrativeMean(asistenciaMediaExacta);
  const { pctAsistencia, pctInasistencia } = computeBalancedPercentages(
    totalAsistencias,
    totalInasistencias,
    asistenciaPerfecta,
  );

  return {
    year: params.year,
    month: params.month,
    diasHabilesMes,
    workingDates,
    excludedDates,
    asistenciaPerfecta,
    totalAsistencias,
    totalInasistencias,
    totalInasistenciasJustificadas,
    totalInasistenciasInjustificadas,
    asistenciaMediaExacta,
    asistenciaMediaRedondeada,
    pctAsistencia,
    pctInasistencia,
    studentsCount: params.students.length,
    hasEnrollmentMovements,
    perStudent,
  };
}

/**
 * Res. 1650/24 PBA — Control del 75% de asistencia por asignatura cuando se superan las 28 inasistencias institucionales:
 * Las faltas individuales marcadas como JUST (salud, duelo, paternidad, violencia de género, representación institucional, etc.)
 * NO perjudican el porcentaje de asistencia en la materia (se computan como justificación válida sobre las clases dictadas).
 */
export interface SubjectAttendance75Result {
  institutionalAbsences: number;
  exceeded28Institutional: boolean;
  totalClassesTaught: number;
  presentCount: number;
  justifiedCount: number;
  unjustifiedCount: number;
  subjectAttendancePct: number;
  meets75Rule: boolean;
}

export function computeSubjectAttendance75Rule(params: {
  institutionalAbsences: number;
  subjectRecords: { date: string; status: string }[];
  institutionalJustifiedDates: Set<string>;
}): SubjectAttendance75Result {
  const exceeded28Institutional = params.institutionalAbsences > 28;
  const totalClassesTaught = params.subjectRecords.length;
  let presentCount = 0;
  let justifiedCount = 0;
  let unjustifiedCount = 0;

  for (const r of params.subjectRecords) {
    if (r.status === "presente" || r.status === "tarde") {
      presentCount++;
    } else if (r.status === "ausente") {
      if (params.institutionalJustifiedDates.has(r.date)) {
        justifiedCount++;
      } else {
        unjustifiedCount++;
      }
    }
  }

  const effectivePresent = presentCount + justifiedCount;
  const subjectAttendancePct =
    totalClassesTaught > 0 ? Math.round(((effectivePresent * 100) / totalClassesTaught) * 100) / 100 : 100;

  return {
    institutionalAbsences: Math.round(params.institutionalAbsences * 100) / 100,
    exceeded28Institutional,
    totalClassesTaught,
    presentCount,
    justifiedCount,
    unjustifiedCount,
    subjectAttendancePct,
    meets75Rule: subjectAttendancePct >= 75,
  };
}

export interface StudentPeriodClosureRow {
  studentId: string;
  fullName: string;
  legajo: string;
  dni?: string;
  diasHabiles: number;
  presentes: number;
  ausentes: number;
  justificados: number;
}

export interface PeriodAttendanceClosureSummary {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  diasHabilesPeriodo: number;
  totals: {
    diasHabiles: number;
    presentes: number;
    ausentes: number;
    justificados: number;
  };
  students: StudentPeriodClosureRow[];
}

/**
 * Fase 16 — Módulo 7:
 * Calcula el resumen de asistencia acumulado al cierre de un período [startDate..endDate]
 * para la lista completa de estudiantes de una sección (curso/división), descontando feriados,
 * asuetos y suspensiones de jornada, y respetando llegadas tarde = Presente y EF contraturno = 0,5.
 */
export function computePeriodAttendanceClosure(params: {
  key: string;
  label: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  excludedDatesMap: Map<string, string>;
  students: (MonthlyStudentRecord & { dni?: string })[];
  institutionalAttendance: MonthlyAttendanceEntry[];
  efAbsences?: MonthlyEfAbsenceEntry[];
}): PeriodAttendanceClosureSummary {
  const workingDates: string[] = [];
  if (params.startDate <= params.endDate) {
    const cur = new Date(`${params.startDate}T12:00:00Z`);
    const endDt = new Date(`${params.endDate}T12:00:00Z`);
    while (cur <= endDt) {
      const dow = cur.getUTCDay();
      const iso = cur.toISOString().slice(0, 10);
      if (dow !== 0 && dow !== 6 && !params.excludedDatesMap.has(iso)) {
        workingDates.push(iso);
      }
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
  }

  const instMap = new Map<string, { status: string; justified: boolean }>();
  for (const a of params.institutionalAttendance) {
    if (a.date < params.startDate || a.date > params.endDate) continue;
    instMap.set(`${a.studentId}::${a.date}`, { status: a.status, justified: Boolean(a.justified) });
  }

  const efAbsentSet = new Set<string>();
  for (const ef of params.efAbsences ?? []) {
    if (ef.date < params.startDate || ef.date > params.endDate) continue;
    efAbsentSet.add(`${ef.studentId}::${ef.date}`);
  }

  let totDiasHabiles = 0;
  let totPresentes = 0;
  let totAusentes = 0;
  let totJustificados = 0;

  const studentRows: StudentPeriodClosureRow[] = params.students.map((stu) => {
    const stuDates = workingDates.filter((iso) => {
      if (stu.enrolledFrom && iso < stu.enrolledFrom) return false;
      if (stu.enrolledUntil && iso > stu.enrolledUntil) return false;
      const rec = instMap.get(`${stu.studentId}::${iso}`);
      if (rec?.status === "SUSP" || rec?.status === "suspension") return false;
      return true;
    });

    let presentes = 0;
    let ausentes = 0;
    let justificados = 0;

    for (const iso of stuDates) {
      const rec = instMap.get(`${stu.studentId}::${iso}`);
      const status = rec?.status;
      const isJust = Boolean(rec?.justified);
      const efAbsent = efAbsentSet.has(`${stu.studentId}::${iso}`);

      let dayInasist = 0;
      let dayJust = 0;
      if (status === "ausente") {
        dayInasist = 1;
        if (isJust) dayJust = 1;
      } else if (status === "retiro_anticipado" || status === "contraturno") {
        dayInasist = 0.5;
        if (isJust) dayJust = 0.5;
      } else if (status === "cuarto_falta") {
        dayInasist = 0.25;
        if (isJust) dayJust = 0.25;
      }

      if (efAbsent) {
        dayInasist = Math.min(1, dayInasist + 0.5);
      }

      const dayPres = Math.round((1 - dayInasist) * 100) / 100;
      ausentes = Math.round((ausentes + dayInasist) * 100) / 100;
      justificados = Math.round((justificados + dayJust) * 100) / 100;
      presentes = Math.round((presentes + dayPres) * 100) / 100;
    }

    const diasHabiles = stuDates.length;
    totDiasHabiles += diasHabiles;
    totPresentes = Math.round((totPresentes + presentes) * 100) / 100;
    totAusentes = Math.round((totAusentes + ausentes) * 100) / 100;
    totJustificados = Math.round((totJustificados + justificados) * 100) / 100;

    return {
      studentId: stu.studentId,
      fullName: stu.fullName,
      legajo: stu.legajo,
      dni: stu.dni,
      diasHabiles,
      presentes,
      ausentes,
      justificados,
    };
  });

  return {
    key: params.key,
    label: params.label,
    startDate: params.startDate,
    endDate: params.endDate,
    diasHabilesPeriodo: workingDates.length,
    totals: {
      diasHabiles: totDiasHabiles,
      presentes: totPresentes,
      ausentes: totAusentes,
      justificados: totJustificados,
    },
    students: studentRows,
  };
}
