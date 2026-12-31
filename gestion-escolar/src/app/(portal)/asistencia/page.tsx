"use client";

import { useEffect, useMemo, useState } from "react";
import PpiBadge from "@/components/PpiBadge";
import ConfirmModal from "@/components/ConfirmModal";
import { SCHOOL_DAY_EVENT_TYPES, isEducacionFisicaSubject } from "@/lib/attendance-closure";

type InstStatus = "presente" | "ausente" | "tarde" | "retiro_anticipado" | "SUSP";
type SubjStatus = "presente" | "ausente" | "tarde";

const COURSE_TONES = [
  { bg: "rgba(6, 182, 212, 0.20)", border: "#22D3EE", text: "#A5F3FC", glow: "rgba(34, 211, 238, 0.30)" }, // 1° A - Cian
  { bg: "rgba(37, 99, 235, 0.22)", border: "#60A5FA", text: "#BFDBFE", glow: "rgba(96, 165, 250, 0.30)" }, // 1° B - Azul cielo
  { bg: "rgba(16, 185, 129, 0.20)", border: "#34D399", text: "#A7F3D0", glow: "rgba(52, 211, 153, 0.30)" }, // 2° A - Esmeralda
  { bg: "rgba(20, 184, 166, 0.22)", border: "#2DD4BF", text: "#99F6E4", glow: "rgba(45, 212, 191, 0.30)" }, // 2° B - Turquesa
  { bg: "rgba(139, 92, 246, 0.22)", border: "#A78BFA", text: "#DDD6FE", glow: "rgba(167, 139, 250, 0.30)" }, // 3° A - Violeta
  { bg: "rgba(245, 158, 11, 0.20)", border: "#FBBF24", text: "#FDE68A", glow: "rgba(251, 191, 36, 0.30)" }, // 4° A - Ámbar
  { bg: "rgba(249, 115, 22, 0.22)", border: "#FB923C", text: "#FED7AA", glow: "rgba(251, 146, 60, 0.30)" }, // 5° A - Naranja
  { bg: "rgba(236, 72, 153, 0.20)", border: "#F472B6", text: "#FBCFE8", glow: "rgba(244, 114, 182, 0.30)" }, // 6° A - Magenta
];

interface DaySubjectSlot {
  courseSubjectId: string;
  staffId: string | null;
  subjectName: string;
  teacherName: string;
  horario: string;
  turno: string;
  teacherStatus: string | null;
}

export default function AsistenciaPage() {
  const [role, setRole] = useState<string>("");
  const [tab, setTab] = useState<"institucional" | "materia">("institucional");
  const [date, setDate] = useState("");
  const [weekdayName, setWeekdayName] = useState("");
  const [sections, setSections] = useState<any[]>([]);
  const [shiftFilter, setShiftFilter] = useState<"MAÑANA" | "TARDE" | "TODOS">("MAÑANA");
  const [takenSectionIds, setTakenSectionIds] = useState<string[]>([]);
  const [takenInfoBySection, setTakenInfoBySection] = useState<
    Record<string, { preceptorName: string; recordedAt: string }>
  >({});
  const [daySubjects, setDaySubjects] = useState<DaySubjectSlot[]>([]);
  const [savingSlotKey, setSavingSlotKey] = useState<string | null>(null);
  const [sectionId, setSectionId] = useState("");
  const [roster, setRoster] = useState<any[]>([]);
  const [instState, setInstState] = useState<
    Record<string, { status: InstStatus; justified: boolean; observations: string }>
  >({});

  // Asistencia por materia (Docentes / Conducción) + Fase 17 Módulo 6: Carga de clases pasadas
  const [todayServerIso, setTodayServerIso] = useState("");
  const [pastClassMode, setPastClassMode] = useState(false);
  const [validPastDates, setValidPastDates] = useState<
    { date: string; weekdayEs: string; horario: string; alreadyRecorded: boolean }[]
  >([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [courseSubjectId, setCourseSubjectId] = useState("");
  const [topic, setTopic] = useState("");
  const [subjRoster, setSubjRoster] = useState<any[]>([]);
  const [subjWindow, setSubjWindow] = useState<{ allowed: boolean; reason?: string }>({ allowed: true });
  const [subjState, setSubjState] = useState<Record<string, { status: SubjStatus; observations: string }>>({});

  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showRetroConfirm, setShowRetroConfirm] = useState(false);

  // Fase 5 Módulo 5: Acceso temporal / invitado para preceptores en cursos de otro preceptor
  const [tempAccessList, setTempAccessList] = useState<any[]>([]);
  const [allSchoolSections, setAllSchoolSections] = useState<any[]>([]);
  const [showTempModal, setShowTempModal] = useState(false);
  const [tempSectionId, setTempSectionId] = useState<string>("");
  const [tempReason, setTempReason] = useState<string>("Cobertura temporal de asistencia por licencia/ausencia de preceptor");
  const [busyTemp, setBusyTemp] = useState(false);

  // Fase 7 Módulo 3 + Punto 2: Eventos de jornada (toda la institución o por curso/sección) con código SUSP
  const [dayEvents, setDayEvents] = useState<any[]>([]);
  const [dayEventType, setDayEventType] = useState<string>("suspension_edilicia");
  const [dayEventScope, setDayEventScope] = useState<"institucion" | "curso">("institucion");
  const [dayEventSectionId, setDayEventSectionId] = useState<string>("");
  const [dayEventShift, setDayEventShift] = useState<string>("TODOS");
  const [dayEventReason, setDayEventReason] = useState<string>("");
  const [savingDayEvent, setSavingDayEvent] = useState(false);

  async function loadDayEvents(targetDate: string) {
    const r = await fetch(`/api/attendance/day-events?date=${targetDate}`, { cache: "no-store" });
    if (r.ok) {
      const d = await r.json();
      setDayEvents(d.events ?? []);
    }
  }

  useEffect(() => {
    if (date) loadDayEvents(date);
  }, [date]);

  async function saveDayEvent(e: React.FormEvent) {
    e.preventDefault();
    if (dayEventScope === "curso" && !dayEventSectionId) {
      setMsg("Seleccione el curso/sección al que aplica el evento.");
      return;
    }
    setSavingDayEvent(true);
    setMsg(null);
    const res = await fetch("/api/attendance/day-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date,
        scope: dayEventScope,
        sectionId: dayEventScope === "curso" ? dayEventSectionId : null,
        shift: dayEventScope === "institucion" ? dayEventShift : "TODOS",
        eventType: dayEventType,
        reason: dayEventReason.trim() || null,
      }),
    });
    setSavingDayEvent(false);
    if (res.ok) {
      const out = await res.json().catch(() => ({}));
      setDayEventReason("");
      setMsg(
        `Evento de jornada registrado (${out.autoFilledStudents ?? 0} registros autocompletados como "JUST - Suspensión (S/C)"). Se descuenta de los Días Hábiles Efectivos en Cierre de Registros.`,
      );
      await loadDayEvents(date);
      if (sectionId) {
        const rr = await fetch(`/api/attendance/institutional?sectionId=${sectionId}&date=${date}`, { cache: "no-store" });
        if (rr.ok) {
          const dd = await rr.json();
          setRoster(dd.roster ?? []);
          const nextMap: Record<string, { status: InstStatus; justified: boolean; observations: string }> = {};
          for (const s of dd.roster ?? []) {
            nextMap[s.id] = {
              status: (s.attendance?.status ?? "presente") as InstStatus,
              justified: Boolean(s.attendance?.justified),
              observations: s.attendance?.observations ?? "",
            };
          }
          setInstState(nextMap);
        }
      }
    } else {
      const d = await res.json().catch(() => null);
      setMsg(`Error: ${d?.error || "No se pudo registrar el evento de jornada"}`);
    }
  }

  async function deleteDayEvent(id: string) {
    await fetch(`/api/attendance/day-events?id=${id}`, { method: "DELETE" });
    await loadDayEvents(date);
    if (sectionId) {
      const rr = await fetch(`/api/attendance/institutional?sectionId=${sectionId}&date=${date}`, { cache: "no-store" });
      if (rr.ok) {
        const dd = await rr.json();
        setRoster(dd.roster ?? []);
        const nextMap: Record<string, { status: InstStatus; justified: boolean; observations: string }> = {};
        for (const s of dd.roster ?? []) {
          nextMap[s.id] = {
            status: (s.attendance?.status ?? "presente") as InstStatus,
            justified: Boolean(s.attendance?.justified),
            observations: s.attendance?.observations ?? "",
          };
        }
        setInstState(nextMap);
      }
    }
  }

  async function refreshSectionsAndTemp(userRole?: string) {
    const r = await fetch("/api/sections", { cache: "no-store" });
    if (r.ok) {
      const d = await r.json();
      if (d?.sections?.length) {
        setSections(d.sections);
        setSectionId((prev) => (d.sections.some((s: any) => s.id === prev) ? prev : d.sections[0].id));
        const hasMorning = d.sections.some((s: any) => s.shift === "MAÑANA");
        const hasAfternoon = d.sections.some((s: any) => s.shift === "TARDE");
        if (hasMorning && hasAfternoon) setShiftFilter("TODOS");
        else if (hasAfternoon) setShiftFilter("TARDE");
        else setShiftFilter("MAÑANA");
      }
    }
    const effectiveRole = userRole ?? role;
    if (effectiveRole === "preceptor" || effectiveRole === "conduccion") {
      const tr = await fetch("/api/attendance/temp-access", { cache: "no-store" });
      if (tr.ok) {
        const td = await tr.json();
        setTempAccessList(td.activeTemp ?? []);
        setAllSchoolSections(td.allSections ?? []);
      }
    }
  }

  async function handleGrantTempAccess(e: React.FormEvent) {
    e.preventDefault();
    setBusyTemp(true);
    setMsg(null);
    const res = await fetch("/api/attendance/temp-access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sectionId: tempSectionId || null,
        reason: tempReason,
      }),
    });
    setBusyTemp(false);
    if (res.ok) {
      setShowTempModal(false);
      setMsg("Acceso temporal / invitado habilitado por el día de hoy (auditado). Ya puede tomar asistencia en el curso cubierto.");
      await refreshSectionsAndTemp("preceptor");
    } else {
      const d = await res.json().catch(() => ({}));
      setMsg(`Error al habilitar acceso temporal: ${d.error ?? "Error"}`);
    }
  }

  async function handleRevokeTempAccess() {
    setBusyTemp(true);
    const res = await fetch("/api/attendance/temp-access", { method: "DELETE" });
    setBusyTemp(false);
    if (res.ok) {
      setMsg("Acceso temporal / invitado finalizado. Volvió a sus cursos titulares asignados.");
      await refreshSectionsAndTemp("preceptor");
    }
  }

  useEffect(() => {
    fetch("/api/dashboard")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        const loadedRole = d.role ?? "";
        setRole(loadedRole);
        const initToday = d.today || new Date().toISOString().slice(0, 10);
        setDate(initToday);
        setTodayServerIso(initToday);
        if (loadedRole === "docente") setTab("materia");
        refreshSectionsAndTemp(loadedRole);
      });

    fetch("/api/attendance/subject")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.subjects?.length) {
          setSubjects(d.subjects);
          setCourseSubjectId(d.subjects[0].id);
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visibleSections = useMemo(() => {
    if (shiftFilter === "TODOS") return sections;
    return sections.filter((s) => s.shift === shiftFilter);
  }, [sections, shiftFilter]);

  function handleChangeShift(nextShift: "MAÑANA" | "TARDE" | "TODOS") {
    setShiftFilter(nextShift);
    const list = nextShift === "TODOS" ? sections : sections.filter((s) => s.shift === nextShift);
    if (list.length > 0 && !list.some((s) => s.id === sectionId)) {
      setSectionId(list[0].id);
    }
  }

  useEffect(() => {
    if (tab !== "institucional" || !sectionId || !date || role === "docente") return;
    fetch(`/api/attendance/institutional?sectionId=${sectionId}&date=${date}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.roster) return;
        setRoster(d.roster);
        setWeekdayName(d.weekdayName ?? "");
        setTakenSectionIds(d.takenSectionIds ?? []);
        setTakenInfoBySection(d.takenInfoBySection ?? {});
        setDaySubjects(d.daySubjects ?? []);
        const init: Record<string, { status: InstStatus; justified: boolean; observations: string }> = {};
        for (const s of d.roster) {
          init[s.id] = {
            status: s.attendance?.status ?? "presente",
            justified: Boolean(s.attendance?.justified),
            observations: s.attendance?.observations ?? "",
          };
        }
        setInstState(init);
      });
  }, [tab, sectionId, date, role]);

  useEffect(() => {
    if (tab !== "materia" || !courseSubjectId || !date) return;
    const qs = new URLSearchParams({
      courseSubjectId,
      date,
      ...(pastClassMode ? { pastClassMode: "true" } : {}),
    });
    fetch(`/api/attendance/subject?${qs.toString()}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.roster) return;
        const pastList = Array.isArray(d.validPastClassDates) ? d.validPastClassDates : [];
        setValidPastDates(pastList);
        if (d.todayIso) setTodayServerIso(d.todayIso);

        // Si acaba de activar "Registrar asistencia de clases pasadas" y la fecha actual no es un día pasado válido de esa materia,
        // seleccionar automáticamente el día anterior con clase más reciente.
        if (pastClassMode && pastList.length > 0 && !pastList.some((p: any) => p.date === date)) {
          setDate(pastList[0].date);
          return;
        }

        setSubjRoster(d.roster);
        setTopic(d.topic ?? "");
        setSubjWindow(d.windowCheck ?? { allowed: true });
        const init: Record<string, { status: SubjStatus; observations: string }> = {};
        for (const s of d.roster) {
          init[s.id] = {
            status: s.attendance?.status ?? "presente",
            observations: s.attendance?.observations ?? "",
          };
        }
        setSubjState(init);
      });
  }, [tab, courseSubjectId, date, pastClassMode]);

  // Fase 2 Punto 2b: Marcar Presente / Ausente del docente en cada bloque horario del día
  async function handleMarkTeacherSlot(slot: DaySubjectSlot, status: "presente" | "ausente") {
    const key = `${slot.courseSubjectId}::${slot.horario}`;
    setSavingSlotKey(key);
    const res = await fetch("/api/attendance/institutional", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sectionId,
        courseSubjectId: slot.courseSubjectId,
        staffId: slot.staffId,
        date,
        horario: slot.horario,
        turno: slot.turno,
        status,
      }),
    });
    setSavingSlotKey(null);
    if (res.ok) {
      setDaySubjects((prev) =>
        prev.map((ds) =>
          ds.courseSubjectId === slot.courseSubjectId && ds.horario === slot.horario
            ? { ...ds, teacherStatus: status }
            : ds,
        ),
      );
      setMsg(
        `Asistencia docente registrada: ${slot.teacherName} (${slot.subjectName} · ${slot.horario}) → ${status.toUpperCase()}.`,
      );
    } else {
      const d = await res.json();
      setMsg(`Error al registrar asistencia docente: ${d.error}`);
    }
  }

  function markAllInstitutional(targetStatus: InstStatus) {
    if (tab === "institucional") {
      const next: Record<string, { status: InstStatus; justified: boolean; observations: string }> = {};
      for (const s of roster) {
        next[s.id] = {
          status: targetStatus,
          justified: instState[s.id]?.justified ?? false,
          observations: instState[s.id]?.observations ?? "",
        };
      }
      setInstState(next);
    } else {
      const next: Record<string, { status: SubjStatus; observations: string }> = {};
      for (const s of subjRoster) {
        next[s.id] = {
          status: (targetStatus === "retiro_anticipado" ? "ausente" : targetStatus) as SubjStatus,
          observations: subjState[s.id]?.observations ?? "",
        };
      }
      setSubjState(next);
    }
  }

  async function saveInstitutional() {
    setSaving(true);
    setMsg(null);
    const entries = roster.map((s) => ({
      studentId: s.id,
      ...(instState[s.id] ?? { status: "presente", justified: false, observations: "" }),
    }));
    const res = await fetch("/api/attendance/institutional", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sectionId, date, entries }),
    });
    const d = await res.json();
    setSaving(false);
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setMsg(
        `Asistencia institucional guardada (${d.saved} estudiantes) por ${d.takenBy ?? "Preceptoría"}. Alertas automáticas: ${d.triggeredAlerts?.length ?? 0}.`,
      );
      setTakenSectionIds((prev) => [...new Set([...prev, sectionId])]);
      if (d.takenBy) {
        setTakenInfoBySection((prev) => ({
          ...prev,
          [sectionId]: { preceptorName: d.takenBy, recordedAt: d.recordedAt ?? new Date().toISOString() },
        }));
      }
    }
  }

  async function saveSubject() {
    setSaving(true);
    setMsg(null);
    const entries = subjRoster.map((s) => ({
      studentId: s.id,
      ...(subjState[s.id] ?? { status: "presente", observations: "" }),
    }));
    const res = await fetch("/api/attendance/subject", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseSubjectId, date, topic, entries, pastClassMode }),
    });
    const d = await res.json();
    setSaving(false);
    if (!res.ok) setMsg(`Bloqueado: ${d.error}`);
    else {
      setMsg(
        pastClassMode
          ? `Asistencia de clase pasada (${date}) registrada correctamente (${d.saved} estudiantes).`
          : `Asistencia por materia guardada (${d.saved} estudiantes).`,
      );
      if (pastClassMode) {
        setValidPastDates((prev) =>
          prev.map((p) => (p.date === date ? { ...p, alreadyRecorded: true } : p)),
        );
      }
    }
  }

  const activeSection = sections.find((s) => s.id === sectionId);
  const currentList = tab === "institucional" ? roster : subjRoster;

  const countPresentesInclTarde =
    tab === "institucional"
      ? roster.filter((s) => instState[s.id]?.status === "presente" || instState[s.id]?.status === "tarde").length
      : subjRoster.filter((s) => subjState[s.id]?.status === "presente" || subjState[s.id]?.status === "tarde").length;
  const countTardes =
    tab === "institucional"
      ? roster.filter((s) => instState[s.id]?.status === "tarde").length
      : subjRoster.filter((s) => subjState[s.id]?.status === "tarde").length;
  const countAusentes =
    tab === "institucional"
      ? roster.filter((s) => instState[s.id]?.status === "ausente").length
      : subjRoster.filter((s) => subjState[s.id]?.status === "ausente").length;

  const formatReadableDate = (iso: string) => {
    if (!iso) return "";
    const [y, m, d] = iso.split("-");
    if (!y || !m || !d) return iso;
    const dt = new Date(Number(y), Number(m) - 1, Number(d));
    const wd = dt.toLocaleDateString("es-AR", { weekday: "long" });
    return `${wd.charAt(0).toUpperCase() + wd.slice(1)} ${d}/${m}/${y}`;
  };
  const isRetroactiveClass = Boolean(tab === "materia" && pastClassMode && date && todayServerIso && date !== todayServerIso);

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          {/* Fase 19 Módulo 2: Encabezado destacado de fecha actual por defecto */}
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/60 text-cyan-100 text-xs font-bold">
              <span className="material-symbols-outlined text-[15px]">today</span>
              Asistencia de HOY: {formatReadableDate(todayServerIso || date)}
            </span>
            {weekdayName && date && date !== todayServerIso && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/60 text-amber-200 text-xs font-bold">
                <span className="material-symbols-outlined text-[14px]">event</span>
                Fecha seleccionada: {formatReadableDate(date)}
              </span>
            )}
          </div>
          <h1 className="text-2xl font-bold">Módulo de Asistencia (Res. 1650/24 — Anexo 4)</h1>
          <p className="text-sm text-slate-400">
            {role === "docente"
              ? "Toma de asistencia por materia habilitada en los días y turnos de cursada asignados."
              : "Toma de asistencia institucional por turno (8 secciones) y registro horario de presencia docente."}
          </p>
        </div>
        {/* Fase 2 Punto 1: Descarga de Informes PDF restringida exclusivamente a Conducción */}
        <div className="flex flex-wrap items-center gap-2 self-start">
          {role === "preceptor" && (
            tempAccessList.length > 0 ? (
              <button
                type="button"
                disabled={busyTemp}
                onClick={handleRevokeTempAccess}
                className="min-h-[42px] px-4 rounded-xl bg-amber-500/20 border border-amber-400/60 text-amber-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">vpn_key_off</span>
                <span>Acceso Temporal Activo — Finalizar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowTempModal(true)}
                className="min-h-[42px] px-4 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-[0_0_15px_rgba(251,191,36,0.3)]"
              >
                <span className="material-symbols-outlined text-[18px]">vpn_key</span>
                <span>Acceso Temporal / Invitado (Otro Curso)</span>
              </button>
            )
          )}
          {role === "conduccion" && date && (
            <a
              href={`/api/reports?type=parte-diario&date=${date}`}
              className="min-h-[42px] px-4 rounded-xl bg-slate-900 border border-cyan-400/40 text-cyan-300 text-sm font-semibold flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
              <span>Parte Diario General PDF ({date})</span>
            </a>
          )}
        </div>
      </div>

      {/* Modal Acceso Temporal / Invitado para Preceptores */}
      {showTempModal && role === "preceptor" && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleGrantTempAccess}
            className="glass-panel rounded-2xl p-6 max-w-md w-full space-y-4 border border-amber-400/50"
          >
            <div>
              <h2 className="text-base font-bold text-amber-200">
                Acceso Temporal / Invitado para Toma de Asistencia
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                Habilita temporalmente por el día de hoy la toma de lista en cursos asignados a otro preceptor. El registro queda auditado con su usuario.
              </p>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-400">Curso a cubrir</label>
                <select
                  value={tempSectionId}
                  onChange={(e) => setTempSectionId(e.target.value)}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  <option value="">Todos los cursos de la escuela (por hoy)</option>
                  {allSchoolSections
                    .filter((s) => !sections.some((my) => my.id === s.id))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.yearLevel}° {s.divisionLetter} ({s.shift})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400">Motivo de cobertura</label>
                <input
                  required
                  value={tempReason}
                  onChange={(e) => setTempReason(e.target.value)}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowTempModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyTemp}
                className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                {busyTemp ? "Habilitando..." : "Activar Acceso Temporal"}
              </button>
            </div>
          </form>
        </div>
      )}

      {role !== "docente" && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab("institucional")}
            className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold border cursor-pointer ${
              tab === "institucional"
                ? "bg-teal-500/20 border-teal-400 text-teal-200"
                : "bg-slate-900/60 border-slate-700 text-slate-400"
            }`}
          >
            A. Asistencia Institucional (Preceptoría)
          </button>
          <button
            type="button"
            onClick={() => setTab("materia")}
            className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold border cursor-pointer ${
              tab === "materia"
                ? "bg-violet-500/20 border-violet-400 text-violet-200"
                : "bg-slate-900/60 border-slate-700 text-slate-400"
            }`}
          >
            B. Asistencia por Materia (Docentes)
          </button>
        </div>
      )}

      {msg && (
        <div className="rounded-xl bg-cyan-950/60 border border-cyan-400/40 px-4 py-3 text-sm text-cyan-100">
          {msg}
        </div>
      )}

      {tab === "institucional" ? (
        <>
          {/* Fase 2 Punto 2a: Selector de Turno (Turno Mañana: 1A, 1B, 2A, 2B | Turno Tarde: 3A, 4A, 5A, 6A) */}
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-300 mr-1">Turno:</span>
                <button
                  type="button"
                  onClick={() => handleChangeShift("MAÑANA")}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer transition ${
                    shiftFilter === "MAÑANA"
                      ? "bg-cyan-400 text-slate-950 border-cyan-300"
                      : "bg-slate-900/70 border-slate-700 text-slate-300 hover:border-cyan-400/50"
                  }`}
                >
                  Turno Mañana (1°A, 1°B, 2°A, 2°B)
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeShift("TARDE")}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer transition ${
                    shiftFilter === "TARDE"
                      ? "bg-amber-400 text-slate-950 border-amber-300"
                      : "bg-slate-900/70 border-slate-700 text-slate-300 hover:border-amber-400/50"
                  }`}
                >
                  Turno Tarde (3°A, 4°A, 5°A, 6°A)
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeShift("TODOS")}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border cursor-pointer transition ${
                    shiftFilter === "TODOS"
                      ? "bg-teal-400 text-slate-950 border-teal-300"
                      : "bg-slate-900/70 border-slate-700 text-slate-400"
                  }`}
                >
                  Ver los 8 Cursos
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                />
                <button
                  type="button"
                  onClick={() => markAllInstitutional("ausente")}
                  className="min-h-[40px] px-3.5 rounded-xl bg-rose-500/20 border border-rose-400/50 text-rose-200 text-xs font-bold hover:bg-rose-500/30 cursor-pointer flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[18px]">group_off</span>
                  <span>Todos Ausentes</span>
                </button>
                <button
                  type="button"
                  onClick={() => markAllInstitutional("presente")}
                  className="min-h-[40px] px-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-xs font-semibold hover:bg-emerald-500/25 cursor-pointer"
                >
                  Todos Presentes
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
              {visibleSections.map((s) => {
                const globalIdx = sections.findIndex((x) => x.id === s.id);
                const tone = COURSE_TONES[(globalIdx >= 0 ? globalIdx : 0) % COURSE_TONES.length];
                const selected = s.id === sectionId;
                const taken = takenSectionIds.includes(s.id);
                const auditInfo = takenInfoBySection[s.id];
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSectionId(s.id)}
                    className="min-h-[68px] rounded-xl p-2.5 text-left border transition cursor-pointer flex flex-col justify-between"
                    style={{
                      backgroundColor: selected ? tone.bg : "rgba(15, 23, 42, 0.55)",
                      borderColor: selected ? tone.border : "rgba(148, 163, 184, 0.25)",
                      boxShadow: selected ? `0 0 18px ${tone.glow}` : undefined,
                    }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-base" style={{ color: tone.text }}>
                        {s.yearLevel}° {s.divisionLetter}
                      </span>
                      {taken && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-300">
                          ✓
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-300 truncate">
                      {s.shift} {taken ? "· Tomada" : "· Pendiente"}
                    </span>
                    {taken && auditInfo?.preceptorName && (
                      <span className="text-[10px] font-semibold text-emerald-300 truncate">
                        Por: {auditInfo.preceptorName}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Fase 7 Módulo 3: Registro de Suspensión de Clases / Día No Laborable */}
          {(role === "preceptor" || role === "conduccion") && (
            <div className="glass-panel rounded-2xl p-4 space-y-3 border border-amber-400/35">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-amber-200 flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[18px]">event_busy</span>
                    <span>Eventos de Jornada / Suspensión de Clases ({date})</span>
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Los días marcados aquí se descuentan automáticamente de los días hábiles del mes en{" "}
                    <strong className="text-amber-200">Cierre de Registros</strong>.
                  </p>
                </div>
              </div>

              <form onSubmit={saveDayEvent} className="grid grid-cols-1 md:grid-cols-12 gap-2 text-xs">
                <select
                  value={dayEventType}
                  onChange={(e) => setDayEventType(e.target.value)}
                  className="md:col-span-3 min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  {SCHOOL_DAY_EVENT_TYPES.map((ev) => (
                    <option key={ev.key} value={ev.key}>
                      {ev.label}
                    </option>
                  ))}
                </select>
                <select
                  value={dayEventScope}
                  onChange={(e) => {
                    const sc = e.target.value as "institucion" | "curso";
                    setDayEventScope(sc);
                    if (sc === "curso" && !dayEventSectionId && sectionId) {
                      setDayEventSectionId(sectionId);
                    }
                  }}
                  className="md:col-span-2 min-h-[38px] rounded-xl bg-slate-900 border border-amber-400/50 px-3"
                >
                  <option value="institucion">Toda la institución</option>
                  <option value="curso">Por curso / sección</option>
                </select>
                {dayEventScope === "curso" ? (
                  <select
                    required
                    value={dayEventSectionId}
                    onChange={(e) => setDayEventSectionId(e.target.value)}
                    className="md:col-span-2 min-h-[38px] rounded-xl bg-slate-900 border border-cyan-400/50 px-3"
                  >
                    <option value="">Elegir curso...</option>
                    {(allSchoolSections.length > 0 ? allSchoolSections : sections).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.yearLevel}° {s.divisionLetter} ({s.shift})
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    value={dayEventShift}
                    onChange={(e) => setDayEventShift(e.target.value)}
                    className="md:col-span-2 min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  >
                    <option value="TODOS">Ambos Turnos</option>
                    <option value="MAÑANA">Turno Mañana</option>
                    <option value="TARDE">Turno Tarde</option>
                  </select>
                )}
                <input
                  value={dayEventReason}
                  onChange={(e) => setDayEventReason(e.target.value)}
                  placeholder="Detalle breve opcional (ej. corte de agua, alerta meteorológica)..."
                  className="md:col-span-3 min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
                <button
                  type="submit"
                  disabled={savingDayEvent}
                  className="md:col-span-2 min-h-[38px] px-3 rounded-xl bg-amber-400 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingDayEvent ? "Guardando..." : "Registrar Evento"}
                </button>
              </form>

              {dayEvents.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {dayEvents.map((ev) => {
                    const label =
                      SCHOOL_DAY_EVENT_TYPES.find((t) => t.key === ev.eventType)?.label ?? ev.eventType;
                    return (
                      <div
                        key={ev.id}
                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-100 text-xs"
                      >
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-400/30 text-amber-50 font-bold">
                          S/C · SUSP
                        </span>
                        <span className="font-bold">{label}</span>
                        <span className="font-mono text-[10px] opacity-80">({ev.scopeLabel ?? ev.shift})</span>
                        {ev.reason && <span className="text-amber-200/90">— {ev.reason}</span>}
                        <button
                          type="button"
                          onClick={() => deleteDayEvent(ev.id)}
                          className="text-rose-300 font-bold hover:text-rose-200 cursor-pointer ml-1"
                          title="Quitar evento"
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Fase 2 Punto 2b: Materias del día con control Presente / Ausente del docente por horario */}
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <span className="material-symbols-outlined text-cyan-300 text-[19px]">schedule</span>
                <span>
                  Materias que cursa{" "}
                  {activeSection ? `${activeSection.yearLevel}° ${activeSection.divisionLetter}` : "el curso"} el{" "}
                  <span className="text-cyan-300">{weekdayName || date}</span> ({date}) — Asistencia Docente por Horario
                </span>
              </h2>
              <span className="text-xs font-mono text-slate-400">
                Presentes (c/tardes): <strong className="text-emerald-300">{countPresentesInclTarde}</strong> · Tardes:{" "}
                <strong className="text-amber-300">{countTardes}</strong> · Ausentes:{" "}
                <strong className="text-rose-300">{countAusentes}</strong>
              </span>
            </div>

            {daySubjects.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {daySubjects.map((ds, i) => {
                  const slotKey = `${ds.courseSubjectId}::${ds.horario}`;
                  const busy = savingSlotKey === slotKey;
                  return (
                    <div
                      key={`${slotKey}-${i}`}
                      className="rounded-xl bg-slate-900/75 border border-slate-800 px-3.5 py-3 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-100 truncate">{ds.subjectName}</span>
                        <span className="font-mono text-cyan-300 shrink-0">{ds.horario}</span>
                      </div>
                      <p className="text-slate-300 truncate">
                        Docente: <strong>{ds.teacherName}</strong> {ds.turno ? `· ${ds.turno}` : ""}
                      </p>

                      {(role === "preceptor" || role === "conduccion") && (
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                          <span className="text-[11px] text-slate-400">Estado docente:</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleMarkTeacherSlot(ds, "presente")}
                              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border cursor-pointer transition ${
                                ds.teacherStatus === "presente"
                                  ? "bg-emerald-500/30 border-emerald-400 text-emerald-200"
                                  : "bg-slate-950 border-slate-700 text-slate-400 hover:text-emerald-300"
                              }`}
                            >
                              Presente
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleMarkTeacherSlot(ds, "ausente")}
                              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border cursor-pointer transition ${
                                ds.teacherStatus === "ausente"
                                  ? "bg-rose-500/30 border-rose-400 text-rose-200"
                                  : "bg-slate-950 border-slate-700 text-slate-400 hover:text-rose-300"
                              }`}
                            >
                              Ausente
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                No hay módulos regulares programados para {weekdayName || "esta fecha"} en la grilla horaria del curso.
              </p>
            )}
          </div>
        </>
      ) : (
        <div className="glass-panel rounded-2xl p-4 space-y-3">
          {/* Fase 17 Módulo 6: Botón "Registrar asistencia de clases pasadas" con selector restringido solo a días anteriores con clase */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
            <div className="text-xs text-slate-300">
              {pastClassMode ? (
                <span className="text-amber-200 font-semibold">
                  Modo activo: Carga de clases pasadas (solo días hábiles anteriores en que se dictó la materia).
                </span>
              ) : (
                <span>Toma de lista habitual en el día y horario de cursada asignado.</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                if (!pastClassMode) {
                  setPastClassMode(true);
                  if (validPastDates[0]?.date) {
                    setDate(validPastDates[0].date);
                  }
                } else {
                  setPastClassMode(false);
                  if (todayServerIso) setDate(todayServerIso);
                }
              }}
              className={`min-h-[38px] px-4 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer transition ${
                pastClassMode
                  ? "bg-amber-400 text-slate-950 border-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.3)]"
                  : "bg-violet-500/20 border-violet-400/50 text-violet-200 hover:bg-violet-500/30"
              }`}
            >
              <span className="material-symbols-outlined text-[17px]">history</span>
              <span>
                {pastClassMode
                  ? "Salir de clases pasadas (volver a hoy)"
                  : "Registrar asistencia de clases pasadas"}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {pastClassMode ? (
              <select
                value={validPastDates.some((vp) => vp.date === date) ? date : (validPastDates[0]?.date ?? "")}
                onChange={(e) => setDate(e.target.value)}
                aria-label="Seleccionar día anterior con clase"
                className="min-h-[42px] rounded-xl bg-slate-950 border border-amber-400/60 px-3 text-xs font-bold text-amber-100 min-w-[260px]"
              >
                {validPastDates.length === 0 ? (
                  <option value="">Sin días anteriores con clase disponibles</option>
                ) : (
                  validPastDates.map((vp) => (
                    <option key={vp.date} value={vp.date}>
                      {vp.date} · {vp.weekdayEs} ({vp.horario}) —{" "}
                      {vp.alreadyRecorded ? "Registrada (editable)" : "Pendiente de carga"}
                    </option>
                  ))
                )}
              </select>
            ) : (
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                disabled={role === "docente"}
                className="min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm disabled:opacity-60"
              />
            )}
            <select
              value={courseSubjectId}
              onChange={(e) => setCourseSubjectId(e.target.value)}
              className="min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm flex-1 min-w-[240px]"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.yearLevel}° {s.divisionLetter} ({s.shift}) — {s.subjectName}{" "}
                  {role === "docente" ? (s.windowCheck?.allowed ? " [HABILITADA HOY]" : " [FUERA DE DÍA/TURNO]") : ""}
                </option>
              ))}
            </select>
            <input
              placeholder="Tema desarrollado en la clase..."
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm flex-1 min-w-[200px]"
            />
            <button
              type="button"
              onClick={() => markAllInstitutional("ausente")}
              disabled={role === "docente" && !subjWindow.allowed}
              className="min-h-[42px] px-3.5 rounded-xl bg-rose-500/20 border border-rose-400/50 text-rose-200 text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              Todos Ausentes
            </button>
          </div>

          {isRetroactiveClass && (
            <div className="rounded-xl bg-amber-950/75 border border-amber-400/70 px-4 py-3 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-amber-300 text-[20px]">history_toggle_off</span>
                <span className="font-bold text-amber-100">
                  Estás cargando asistencia retroactiva del día {formatReadableDate(date)}
                </span>
              </div>
              <span className="text-[11px] text-amber-200/90">
                Al guardar se solicitará confirmación explícita antes de registrar los cambios.
              </span>
            </div>
          )}

          {role === "docente" && !subjWindow.allowed && (
            <div className="rounded-xl bg-amber-950/60 border border-amber-400/40 px-3.5 py-2.5 text-xs text-amber-200 flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px]">schedule</span>
              <span>{subjWindow.reason}</span>
            </div>
          )}
        </div>
      )}

      {/* Fase 3 Punto 5a: Auditoría visible del Preceptor que realizó la toma de lista */}
      {tab === "institucional" && sectionId && takenInfoBySection[sectionId] && (
        <div className="rounded-xl bg-emerald-950/45 border border-emerald-400/40 px-4 py-2.5 text-xs text-emerald-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-emerald-300 text-[18px]">verified_user</span>
            <span>
              Toma de lista realizada por:{" "}
              <strong className="text-emerald-200">{takenInfoBySection[sectionId].preceptorName}</strong>
            </span>
          </div>
          <span className="font-mono text-[11px] text-emerald-300">
            Registro auditado:{" "}
            {new Date(takenInfoBySection[sectionId].recordedAt).toLocaleString("es-AR")}
          </span>
        </div>
      )}

      {/* Aviso Contraturno Educación Física (Fase 7 Módulo 3) */}
      {tab === "materia" &&
        (() => {
          const curSub = subjects.find((s) => s.id === courseSubjectId);
          if (!curSub || !isEducacionFisicaSubject(curSub.subjectName)) return null;
          return (
            <div className="rounded-xl bg-violet-950/60 border border-violet-400/50 px-4 py-3 text-xs text-violet-100 flex items-center gap-2">
              <span className="material-symbols-outlined text-violet-300 text-[18px]">sports_soccer</span>
              <span>
                <strong>Asistencia de Contraturno (Educación Física):</strong> cada ausencia registrada aquí computa
                automáticamente <strong>0,5 inasistencia</strong> (y <strong>0,5 asistencia</strong>) en el acumulado
                anual y en el Cierre de Registros mensual.
              </span>
            </div>
          );
        })()}

      {/* Nómina completa de estudiantes del curso */}
      <div className="glass-panel rounded-2xl divide-y divide-slate-800/70">
        {currentList.map((s, index) => {
          const cur = tab === "institucional" ? instState[s.id] : subjState[s.id];
          const statuses =
            tab === "institucional"
              ? (["presente", "ausente", "tarde", "retiro_anticipado"] as const)
              : (["presente", "ausente", "tarde"] as const);
          return (
            <div key={s.id} className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                  <span>
                    <span className="text-slate-500 font-mono mr-2">{index + 1}.</span>
                    {s.lastName}, {s.firstName}
                  </span>
                  <PpiBadge
                    studentId={s.id}
                    studentName={`${s.lastName}, ${s.firstName}`}
                    hasPpi={s.hasInclusionProject}
                    role={role}
                  />
                  {tab === "materia" && s.cursadaCondition === "RECURSA" && (
                    <span
                      title="Estudiante recursante en esta materia (ubicado al final de la nómina)"
                      className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-400/40"
                    >
                      Recursa{s.originCourseLabel ? ` · ${s.originCourseLabel}` : ""}
                    </span>
                  )}
                </p>
                <p className="text-xs text-slate-400 font-mono flex flex-wrap items-center gap-2">
                  <span>
                    {s.legajo} · DNI {s.dni}
                  </span>
                  {tab === "institucional" && cur?.status === "SUSP" && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/60 text-amber-100 text-[10px] font-bold">
                      JUST - Suspensión (S/C · No computable)
                    </span>
                  )}
                  {tab === "institucional" && instState[s.id]?.status === "ausente" && instState[s.id]?.justified && (
                    <span className="px-2 py-0.5 rounded-full bg-cyan-500/25 border border-cyan-400/60 text-cyan-100 text-[10px] font-bold">
                      JUST (Inasistencia Justificada Individual)
                    </span>
                  )}
                  {tab === "materia" && s.subject75Info?.exceeded28Institutional && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        s.subject75Info.meets75Rule
                          ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                          : "bg-rose-500/20 border-rose-400/50 text-rose-200"
                      }`}
                      title={`Superó 28 faltas institucionales (${s.subject75Info.institutionalAbsences}). Control 75% por materia: ${s.subject75Info.subjectAttendancePct}% (incluye ${s.subject75Info.justifiedCount} JUST válidas).`}
                    >
                      Control 75% (&gt;28 inst.): {s.subject75Info.subjectAttendancePct}%
                      {s.subject75Info.justifiedCount > 0 ? ` (${s.subject75Info.justifiedCount} JUST)` : ""}
                    </span>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {statuses.map((st) => {
                  const active = cur?.status === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      disabled={tab === "materia" && role === "docente" && !subjWindow.allowed}
                      onClick={() => {
                        if (tab === "institucional") {
                          setInstState((p) => ({
                            ...p,
                            [s.id]: {
                              ...(p[s.id] ?? { justified: false, observations: "" }),
                              status: st as InstStatus,
                            },
                          }));
                        } else {
                          setSubjState((p) => ({
                            ...p,
                            [s.id]: { ...(p[s.id] ?? { observations: "" }), status: st as SubjStatus },
                          }));
                        }
                      }}
                      className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border capitalize cursor-pointer disabled:opacity-40 ${
                        active
                          ? st === "presente"
                            ? "bg-emerald-500/25 border-emerald-400 text-emerald-200"
                            : st === "ausente"
                              ? "bg-rose-500/25 border-rose-400 text-rose-200"
                              : "bg-amber-500/25 border-amber-400 text-amber-200"
                          : "bg-slate-900/60 border-slate-700 text-slate-400"
                      }`}
                    >
                      {st.replace("_", " ")}
                    </button>
                  );
                })}
                {tab === "institucional" && (
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 ml-1" title="Inasistencia Justificada Individual (JUST — Res. 1650/24)">
                    <input
                      type="checkbox"
                      disabled={instState[s.id]?.status === "SUSP"}
                      checked={Boolean(instState[s.id]?.justified)}
                      onChange={(e) =>
                        setInstState((p) => ({
                          ...p,
                          [s.id]: {
                            ...(p[s.id] ?? { status: "ausente", observations: "" }),
                            justified: e.target.checked,
                          },
                        }))
                      }
                    />
                    JUST
                  </label>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Fase 19 Módulo 2: Banda de advertencia explícita en carga retroactiva antes de guardar */}
      {isRetroactiveClass && (
        <div className="rounded-2xl bg-amber-950/80 border-2 border-amber-400/75 px-4 py-3.5 text-sm text-amber-100 flex flex-wrap items-center justify-between gap-3 shadow-[0_0_20px_rgba(251,191,36,0.18)]">
          <div className="flex items-center gap-2.5">
            <span className="material-symbols-outlined text-amber-300 text-[22px]">warning</span>
            <span>
              Estás cargando asistencia retroactiva del día{" "}
              <strong className="text-amber-200 underline">{formatReadableDate(date)}</strong>
            </span>
          </div>
          <span className="text-xs font-mono text-amber-200/90">Verificá la fecha antes de confirmar</span>
        </div>
      )}

      {/* Botón de Guardar Asistencia abajo luego de toda la matrícula */}
      <div className="glass-panel rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-cyan-400/30">
        <div className="text-xs text-slate-300">
          Total nómina: <strong className="text-white">{currentList.length}</strong> estudiantes · Presentes (incl. tardes):{" "}
          <strong className="text-emerald-300">{countPresentesInclTarde}</strong> · Ausentes:{" "}
          <strong className="text-rose-300">{countAusentes}</strong>
        </div>
        <button
          type="button"
          disabled={
            saving || currentList.length === 0 || (tab === "materia" && role === "docente" && !subjWindow.allowed)
          }
          onClick={() => {
            if (tab === "institucional") {
              void saveInstitutional();
            } else if (isRetroactiveClass) {
              setShowRetroConfirm(true);
            } else {
              void saveSubject();
            }
          }}
          className={`min-h-[48px] px-7 rounded-xl font-bold text-sm cursor-pointer disabled:opacity-40 flex items-center justify-center gap-2 ${
            isRetroactiveClass
              ? "bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-[0_0_20px_rgba(251,191,36,0.3)]"
              : "bg-gradient-to-r from-cyan-400 to-blue-600 text-slate-950 shadow-[0_0_20px_rgba(0,240,255,0.28)]"
          }`}
        >
          <span className="material-symbols-outlined text-[20px]">
            {isRetroactiveClass ? "history" : "save"}
          </span>
          <span>
            {saving
              ? "Guardando asistencia..."
              : isRetroactiveClass
                ? `Confirmar asistencia retroactiva (${date})`
                : "Guardar Asistencia del Curso"}
          </span>
        </button>
      </div>

      <ConfirmModal
        open={showRetroConfirm}
        title="Confirmar carga de asistencia retroactiva"
        tone="warning"
        busy={saving}
        confirmLabel={`Sí, guardar día ${date}`}
        description={
          <p>
            Estás cargando asistencia retroactiva del día{" "}
            <strong className="text-amber-200">{formatReadableDate(date)}</strong> ({countPresentesInclTarde}{" "}
            presentes y {countAusentes} ausentes). ¿Confirmás que corresponde a esa fecha de clase?
          </p>
        }
        onCancel={() => setShowRetroConfirm(false)}
        onConfirm={async () => {
          setShowRetroConfirm(false);
          await saveSubject();
        }}
      />
    </div>
  );
}
