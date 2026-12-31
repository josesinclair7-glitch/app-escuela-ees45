export const WEEKDAYS_ES = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"] as const;

export function normalizeDayName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
}

/** Devuelve el nombre del día en español para una fecha YYYY-MM-DD (sin desfase UTC). */
export function getWeekdayEs(dateIso: string): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  if (!y || !m || !d) return "";
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return WEEKDAYS_ES[dt.getUTCDay()] ?? "";
}

/** Devuelve fecha YYYY-MM-DD y turno actual en hora de Buenos Aires (-03:00). */
export function getArgentinaNow(): {
  todayIso: string;
  weekdayEs: string;
  hour: number;
  activeShifts: ("MAÑANA" | "TARDE")[];
} {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const todayIso = `${get("year")}-${get("month")}-${get("day")}`;
  const hour = Number(get("hour") || 0);
  const weekdayEs = getWeekdayEs(todayIso);

  const activeShifts: ("MAÑANA" | "TARDE")[] = [];
  // Margen amplio por turno (Opción 1 acordada: día de la semana + turno)
  if (hour >= 6 && hour < 13) activeShifts.push("MAÑANA");
  if (hour >= 12 && hour <= 20) activeShifts.push("TARDE");

  return { todayIso, weekdayEs, hour, activeShifts };
}

/**
 * Verifica si un docente puede tomar asistencia en (dateIso) según los bloques horarios
 * asignados a su materia (validación por día de la semana + turno).
 */
export function checkTeacherScheduleWindow(params: {
  schedule: { dia?: string; horario?: string; turno?: string }[];
  fallbackShift: string;
  targetDateIso: string;
}): { allowed: boolean; reason?: string; matchedSlots: { dia: string; horario: string; turno: string }[] } {
  const slots = Array.isArray(params.schedule) ? params.schedule : [];
  const targetDay = getWeekdayEs(params.targetDateIso);
  const normTargetDay = normalizeDayName(targetDay);
  const arNow = getArgentinaNow();

  if (params.targetDateIso !== arNow.todayIso) {
    return {
      allowed: false,
      reason: `Los docentes solo pueden registrar asistencia en el día de la fecha (${arNow.todayIso}). Fecha seleccionada: ${params.targetDateIso}.`,
      matchedSlots: [],
    };
  }

  if (slots.length === 0) {
    return {
      allowed: false,
      reason: "Esta materia aún no tiene días de cursada asignados en el horario del curso.",
      matchedSlots: [],
    };
  }

  const dayMatches = slots
    .filter((sl) => normalizeDayName(sl.dia ?? "") === normTargetDay)
    .map((sl) => ({
      dia: sl.dia ?? targetDay,
      horario: sl.horario ?? "",
      turno: (sl.turno ?? params.fallbackShift ?? "MAÑANA").toUpperCase(),
    }));

  if (dayMatches.length === 0) {
    const validDays = [...new Set(slots.map((s) => s.dia).filter(Boolean))].join(", ");
    return {
      allowed: false,
      reason: `Hoy es ${targetDay} y esta materia se dicta los días: ${validDays}.`,
      matchedSlots: [],
    };
  }

  const shiftOk = dayMatches.some((m) => arNow.activeShifts.includes(m.turno as "MAÑANA" | "TARDE"));
  if (!shiftOk) {
    const expectedShifts = [...new Set(dayMatches.map((m) => m.turno))].join(" / ");
    return {
      allowed: false,
      reason: `Esta clase corresponde al turno ${expectedShifts} (${dayMatches.map((d) => d.horario).join(", ")}) y se encuentra fuera de la franja horaria del turno.`,
      matchedSlots: dayMatches,
    };
  }

  return { allowed: true, matchedSlots: dayMatches };
}

export interface ValidPastClassDateItem {
  date: string; // YYYY-MM-DD
  weekdayEs: string;
  horario: string;
}

/**
 * Fase 17 — Módulo 6:
 * Calcula únicamente los días ANTERIORES a `todayIso` en los que una materia efectivamente
 * tuvo clase según su horario semanal, bloqueando:
 *  - Fecha actual y fechas futuras (`date >= todayIso`).
 *  - Fines de semana (Sábados y Domingos).
 *  - Días sin clases según el Calendario Escolar y Eventos de Jornada (`excludedDates`: feriados, recesos, asuetos, jornadas, suspensiones).
 *  - Días de la semana en que esa materia no se dicta.
 */
export function getValidPastClassDatesForSubject(params: {
  schedule: { dia?: string; horario?: string; turno?: string }[];
  todayIso: string;
  cycleStartIso: string;
  cycleEndIso?: string | null;
  excludedDates?: Set<string>;
}): ValidPastClassDateItem[] {
  const slots = Array.isArray(params.schedule) ? params.schedule : [];
  if (slots.length === 0) return [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.todayIso) || !/^\d{4}-\d{2}-\d{2}$/.test(params.cycleStartIso)) {
    return [];
  }

  // Mapear día normalizado -> horarios de cursada de la materia
  const horariosByNormDay = new Map<string, string[]>();
  for (const sl of slots) {
    const norm = normalizeDayName(sl.dia ?? "");
    if (!norm) continue;
    const arr = horariosByNormDay.get(norm) ?? [];
    if (sl.horario && !arr.includes(sl.horario)) arr.push(sl.horario);
    horariosByNormDay.set(norm, arr);
  }
  if (horariosByNormDay.size === 0) return [];

  const excluded = params.excludedDates ?? new Set<string>();
  const maxPastBoundary =
    params.cycleEndIso && /^\d{4}-\d{2}-\d{2}$/.test(params.cycleEndIso) && params.cycleEndIso < params.todayIso
      ? params.cycleEndIso
      : null;

  const cur = new Date(`${params.cycleStartIso}T12:00:00Z`);
  const todayDt = new Date(`${params.todayIso}T12:00:00Z`);

  const valid: ValidPastClassDateItem[] = [];
  while (cur < todayDt) {
    const iso = cur.toISOString().slice(0, 10);
    if (maxPastBoundary && iso > maxPastBoundary) break;

    const dow = cur.getUTCDay(); // 0=Dom..6=Sáb
    if (dow !== 0 && dow !== 6 && !excluded.has(iso)) {
      const weekdayEs = WEEKDAYS_ES[dow] ?? "";
      const normDay = normalizeDayName(weekdayEs);
      const horarios = horariosByNormDay.get(normDay);
      if (horarios) {
        valid.push({
          date: iso,
          weekdayEs,
          horario: horarios.join(" · "),
        });
      }
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  // Ordenar de más reciente a más antigua para facilitar la carga docente
  return valid.reverse();
}
