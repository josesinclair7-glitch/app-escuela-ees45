"use client";

import { useEffect, useMemo, useState } from "react";
import PpiBadge from "@/components/PpiBadge";

const REFERRAL_STATUSES = [
  "pendiente",
  "recibida",
  "en_evaluacion",
  "en_intervencion",
  "en_seguimiento",
  "cerrada",
];

export default function EoePage() {
  const [data, setData] = useState<any>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<"ausentismo" | "derivaciones" | "inclusion" | "intervenciones">("ausentismo");
  const [sortCriterion, setSortCriterion] = useState<"acumulado" | "consecutivos">("acumulado");
  const [alertChip, setAlertChip] = useState<"todos" | "consecutivas" | "acum10" | "critico20" | "ppi">("todos");
  const [courseFilter, setCourseFilter] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [selectedCycleYear, setSelectedCycleYear] = useState<string>("");

  const [students, setStudents] = useState<any[]>([]);
  const [refForm, setRefForm] = useState({ studentId: "", reason: "", description: "", priority: "media" });
  const [refResponses, setRefResponses] = useState<Record<string, { status: string; eoeResponse: string }>>({});
  const [intForm, setIntForm] = useState({
    studentId: "",
    type: "entrevista",
    description: "",
    agreements: "",
    strategies: "",
  });

  // Proyectos de Inclusión (EOE)
  const [incStudentId, setIncStudentId] = useState("");
  const [incActive, setIncActive] = useState(true);
  const [incNotes, setIncNotes] = useState("");
  const [incDocTitle, setIncDocTitle] = useState("");
  const [incDocFile, setIncDocFile] = useState<File | null>(null);

  // Fase 5: Calendario mensual interactivo de asistencia (Verde/Rojo/Amarillo)
  const [calendarStudentId, setCalendarStudentId] = useState("");
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [selectedDayInfo, setSelectedDayInfo] = useState<{
    date: string;
    status: string;
    justified?: boolean;
    observations?: string | null;
  } | null>(null);

  // Fase 6 Módulo 3: Modal de acceso rápido al Legajo y Teléfono familiar
  const [quickLegajoStudent, setQuickLegajoStudent] = useState<any | null>(null);

  // Fase 6 Módulo 7: Filtros obligatorios Curso -> Estudiante en desplegables del Panel EOE
  const [calCourseFilter, setCalCourseFilter] = useState("");
  const [refCourseFilter, setRefCourseFilter] = useState("");
  const [incCourseFilter, setIncCourseFilter] = useState("");
  const [intCourseFilter, setIntCourseFilter] = useState("");

  // Fase 16 Módulo 3: Estado de los 3 cuadros/acordeones desplegables de inasistencias
  const [openPanels, setOpenPanels] = useState<{
    acumuladas: boolean;
    consecutivas: boolean;
    topes: boolean;
  }>({
    acumuladas: true,
    consecutivas: true,
    topes: true,
  });

  const [msg, setMsg] = useState<string | null>(null);

  async function load(yearOverride?: string) {
    setLoadError(null);
    const yr = yearOverride !== undefined ? yearOverride : selectedCycleYear;
    try {
      const [eoeRes, stuRes] = await Promise.all([
        fetch(yr ? `/api/eoe?year=${yr}` : "/api/eoe", { cache: "no-store" }),
        fetch("/api/students", { cache: "no-store" }),
      ]);
      if (eoeRes.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (!eoeRes.ok) {
        const errJson = await eoeRes.json().catch(() => null);
        setLoadError(errJson?.error || `No tiene acceso o ocurrió un error (${eoeRes.status}).`);
        return;
      }
      const ed = await eoeRes.json();
      setData(ed);
      const map: Record<string, { status: string; eoeResponse: string }> = {};
      for (const r of ed.referrals ?? []) {
        map[r.id] = { status: r.status, eoeResponse: r.eoeResponse ?? "" };
      }
      setRefResponses(map);

      if (stuRes.ok) {
        const sd = await stuRes.json();
        const activeList = (sd.students ?? []).filter((s: any) => s.exitStatus === "ACTIVO");
        const list = activeList.length > 0 ? activeList : sd.students ?? [];
        setStudents(list);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Error de conexión al cargar Panel EOE.");
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sincronizar datos de inclusión al elegir estudiante
  useEffect(() => {
    if (!incStudentId || !data?.absenteeismDatabase) return;
    const found = data.absenteeismDatabase.find((s: any) => s.studentId === incStudentId);
    if (found) {
      setIncActive(Boolean(found.hasInclusionProject));
      setIncNotes(found.inclusionNotes ?? "");
    }
  }, [incStudentId, data?.absenteeismDatabase]);

  const sortedAbsenteeism = useMemo(() => {
    const rows: any[] = data?.absenteeismDatabase ?? [];
    return rows
      .filter((r) => {
        if (courseFilter && r.courseLabel !== courseFilter) return false;
        if (alertChip === "consecutivas" && !(r.consecutiveDays >= 3 || r.maxConsecutiveDays >= 3))
          return false;
        if (alertChip === "acum10" && r.accumulatedAbsences < 10) return false;
        if (alertChip === "critico20" && r.accumulatedAbsences < 20) return false;
        if (alertChip === "ppi" && !r.hasInclusionProject) return false;
        if (searchQ.trim()) {
          const norm = (v: string) =>
            v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
          const qNorm = norm(searchQ.trim()).replace(/\./g, "");
          const hay = norm(`${r.lastName} ${r.firstName} ${r.firstName} ${r.lastName} ${r.dni} ${r.legajo}`);
          if (!hay.includes(qNorm)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortCriterion === "consecutivos") {
          const diff = (b.consecutiveDays || b.maxConsecutiveDays) - (a.consecutiveDays || a.maxConsecutiveDays);
          if (diff !== 0) return diff;
          return b.accumulatedAbsences - a.accumulatedAbsences;
        }
        const diff = b.accumulatedAbsences - a.accumulatedAbsences;
        if (diff !== 0) return diff;
        return b.consecutiveDays - a.consecutiveDays;
      });
  }, [data?.absenteeismDatabase, sortCriterion, alertChip, courseFilter, searchQ]);

  const availableCourses = useMemo(() => {
    const set = new Set<string>((data?.absenteeismDatabase ?? []).map((r: any) => r.courseLabel));
    return [...set].sort();
  }, [data?.absenteeismDatabase]);

  async function createReferral(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/eoe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "referral", ...refForm }),
    });
    const d = await res.json();
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setMsg("Derivación enviada al EOE correctamente.");
      setRefForm((p) => ({ ...p, reason: "", description: "" }));
      load();
    }
  }

  async function saveReferralFollowUp(id: string) {
    const cur = refResponses[id];
    if (!cur) return;
    const res = await fetch("/api/eoe", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "referral",
        id,
        status: cur.status,
        eoeResponse: cur.eoeResponse,
      }),
    });
    if (res.ok) {
      setMsg("Estado y respuesta de seguimiento actualizados en la derivación.");
      load();
    }
  }

  async function createIntervention(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/eoe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "intervention", ...intForm }),
    });
    const d = await res.json();
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setMsg("Intervención confidencial registrada bajo auditoría.");
      setIntForm((p) => ({ ...p, description: "", agreements: "", strategies: "" }));
      load();
    }
  }

  async function handleSaveInclusionMark(e: React.FormEvent) {
    e.preventDefault();
    if (!incStudentId) return;
    const res = await fetch("/api/inclusion", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentId: incStudentId,
        hasInclusionProject: incActive,
        inclusionNotes: incNotes || null,
      }),
    });
    const d = await res.json();
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setMsg("Marca de Proyecto de Inclusión actualizada en el Legajo y visible para Docentes del curso.");
      load();
    }
  }

  async function handleUploadInclusionDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!incStudentId || !incDocTitle || !incDocFile) return;
    const fd = new FormData();
    fd.append("studentId", incStudentId);
    fd.append("title", incDocTitle);
    fd.append("file", incDocFile);
    const res = await fetch("/api/inclusion", { method: "POST", body: fd });
    const d = await res.json();
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setMsg("Documentación de Proyecto de Inclusión cargada y habilitada para los Docentes del estudiante.");
      setIncDocTitle("");
      setIncDocFile(null);
      load();
    }
  }

  async function handleDeleteInclusionDoc(docId: string) {
    if (!window.confirm("¿Eliminar este documento de Proyecto de Inclusión?")) return;
    await fetch(`/api/inclusion?id=${docId}`, { method: "DELETE" });
    load();
  }

  if (loadError) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center space-y-4">
        <p className="text-sm text-rose-300 font-semibold">{loadError}</p>
        <button
          type="button"
          onClick={() => load()}
          className="min-h-[40px] px-4 rounded-xl bg-rose-400 text-slate-950 font-bold text-sm cursor-pointer"
        >
          Reintentar
        </button>
      </div>
    );
  }

  if (!data) {
    return <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">Cargando Panel EOE...</div>;
  }

  const inclusionStudents = (data.absenteeismDatabase ?? []).filter((s: any) => s.hasInclusionProject);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-mono text-rose-300">CONFIDENCIALIDAD PROTEGIDA — LEY 25.326</span>
          <h1 className="text-2xl font-bold">Equipo de Orientación Escolar (EOE) y Trayectorias</h1>
          <p className="text-sm text-slate-400">
            Base de datos de ausentismo, derivaciones Preceptoría ↔ EOE, Proyectos de Inclusión e intervenciones.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(data.availableCycles ?? []).length > 0 && (
            <select
              value={selectedCycleYear}
              onChange={(e) => {
                setSelectedCycleYear(e.target.value);
                load(e.target.value);
              }}
              className="min-h-[40px] rounded-xl bg-slate-900 border border-rose-400/50 px-3 text-xs font-bold"
              title="Consultar Ciclo Lectivo (Solo lectura para ciclos cerrados)"
            >
              <option value="">Ciclo Activo ({data.selectedYear})</option>
              {(data.availableCycles ?? []).map((c: any) => (
                <option key={c.year} value={String(c.year)}>
                  Ciclo {c.year} ({c.status})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setTab("ausentismo")}
            className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer ${
              tab === "ausentismo"
                ? "bg-amber-500/20 border-amber-400 text-amber-200"
                : "bg-slate-900/60 border-slate-700 text-slate-400"
            }`}
          >
            1. Base de Alertas de Ausentismo
          </button>
          <button
            type="button"
            onClick={() => setTab("derivaciones")}
            className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer ${
              tab === "derivaciones"
                ? "bg-orange-500/20 border-orange-400 text-orange-200"
                : "bg-slate-900/60 border-slate-700 text-slate-400"
            }`}
          >
            2. Derivaciones ({data.referrals?.length ?? 0})
          </button>
          {data.canReadConfidential && (
            <>
              <button
                type="button"
                onClick={() => setTab("inclusion")}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  tab === "inclusion"
                    ? "bg-fuchsia-500/20 border-fuchsia-400 text-fuchsia-200"
                    : "bg-slate-900/60 border-slate-700 text-slate-400"
                }`}
              >
                3. Proyectos de Inclusión ({inclusionStudents.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("intervenciones")}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  tab === "intervenciones"
                    ? "bg-rose-500/20 border-rose-400 text-rose-200"
                    : "bg-slate-900/60 border-slate-700 text-slate-400"
                }`}
              >
                4. Intervenciones Confidenciales
              </button>
            </>
          )}
        </div>
      </div>

      {msg && (
        <div className="rounded-xl bg-rose-950/60 border border-rose-400/40 px-4 py-3 text-sm text-rose-100 flex items-center justify-between">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-xs underline cursor-pointer">
            Cerrar
          </button>
        </div>
      )}

      {/* ────── PESTAÑA 1: 3 CUADROS DESPLEGABLES DE INASISTENCIAS (Fase 16 Módulo 3) ────── */}
      {tab === "ausentismo" && (
        <div className="space-y-4">
          {/* Buscador y filtro por curso unificados para los 3 cuadros desplegables */}
          <div className="glass-panel rounded-2xl p-4 space-y-3 border border-slate-700/80">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white">
                  Monitoreo de Inasistencias a la Fecha Actual — 3 Cuadros Desplegables
                </h2>
                <p className="text-xs text-slate-400">
                  Hacé clic en el encabezado de cada cuadro para desplegar u ocultar su listado, o usá{" "}
                  <strong className="text-cyan-200">Legajo / Tel.</strong> para consultar el celular familiar.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOpenPanels({ acumuladas: true, consecutivas: true, topes: true })}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-200 cursor-pointer hover:border-cyan-400/50"
                >
                  Expandir los 3
                </button>
                <button
                  type="button"
                  onClick={() => setOpenPanels({ acumuladas: false, consecutivas: false, topes: false })}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-400 cursor-pointer hover:border-slate-600"
                >
                  Contraer todos
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
              <input
                type="search"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Buscar estudiante por Apellido, Nombre, DNI o Legajo (sin importar acentos)..."
                className="flex-1 min-w-[240px] min-h-[40px] rounded-xl bg-slate-900 border border-cyan-400/40 px-3.5 text-xs"
              />
              <select
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
              >
                <option value="">Todos los cursos</option>
                {availableCourses.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setAlertChip(alertChip === "ppi" ? "todos" : "ppi")}
                className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                  alertChip === "ppi"
                    ? "bg-violet-400 text-slate-950 border-violet-300"
                    : "bg-slate-900 border-slate-700 text-slate-300"
                }`}
              >
                {alertChip === "ppi" ? "Solo PPI (Activo)" : "Filtrar PPI"}
              </button>
            </div>
          </div>

          {(() => {
            const baseFiltered: any[] = (data.absenteeismDatabase ?? []).filter((r: any) => {
              if (courseFilter && r.courseLabel !== courseFilter) return false;
              if (alertChip === "ppi" && !r.hasInclusionProject) return false;
              if (searchQ.trim()) {
                const norm = (v: string) =>
                  v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
                const qNorm = norm(searchQ.trim()).replace(/\./g, "");
                const hay = norm(`${r.lastName} ${r.firstName} ${r.firstName} ${r.lastName} ${r.dni} ${r.legajo}`);
                if (!hay.includes(qNorm)) return false;
              }
              return true;
            });

            // Cuadro 1: Inasistencias acumuladas (mayor a menor)
            const listAcumuladas = [...baseFiltered].sort(
              (a, b) =>
                b.accumulatedAbsences - a.accumulatedAbsences ||
                a.lastName.localeCompare(b.lastName, "es"),
            );

            // Cuadro 2: 3 o más inasistencias consecutivas a la fecha actual
            const listConsecutivas = baseFiltered
              .filter((r) => r.consecutiveDays >= 3)
              .sort(
                (a, b) =>
                  b.consecutiveDays - a.consecutiveDays ||
                  b.accumulatedAbsences - a.accumulatedAbsences,
              );

            // Cuadro 3: Topes superados (10, 20 y 28)
            const listTopes = baseFiltered
              .filter((r) => r.accumulatedAbsences >= 10)
              .sort(
                (a, b) =>
                  b.accumulatedAbsences - a.accumulatedAbsences ||
                  a.lastName.localeCompare(b.lastName, "es"),
              );
            const count28 = listTopes.filter((r) => r.accumulatedAbsences >= 28).length;
            const count20 = listTopes.filter((r) => r.accumulatedAbsences >= 20 && r.accumulatedAbsences < 28).length;
            const count10 = listTopes.filter((r) => r.accumulatedAbsences >= 10 && r.accumulatedAbsences < 20).length;

            const renderActionButtons = (r: any) => (
              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setQuickLegajoStudent(r)}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-bold cursor-pointer hover:bg-cyan-500/30"
                >
                  Legajo / Tel.
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCalCourseFilter(r.courseLabel);
                    setCalendarStudentId(r.studentId);
                    setSelectedDayInfo(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                    calendarStudentId === r.studentId
                      ? "bg-emerald-500/30 border-emerald-400 text-emerald-100"
                      : "bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700"
                  }`}
                >
                  Calendario
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRefCourseFilter(r.courseLabel);
                    setRefForm((p) => ({
                      ...p,
                      studentId: r.studentId,
                      reason: `Seguimiento por ausentismo (${r.accumulatedAbsences} acum. / ${r.consecutiveDays} consec.)`,
                    }));
                    setTab("derivaciones");
                  }}
                  className="px-3 py-1 rounded-lg bg-orange-500/20 border border-orange-400/40 text-orange-200 text-xs font-semibold cursor-pointer"
                >
                  Derivar
                </button>
              </div>
            );

            const getTopeBadge = (acc: number) => {
              if (acc >= 28) {
                return (
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-black uppercase bg-red-600 text-white border border-red-300 shadow">
                    TOPE 28 SUPERADO ({acc})
                  </span>
                );
              }
              if (acc >= 20) {
                return (
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-black uppercase bg-orange-500/35 text-orange-100 border border-orange-400">
                    TOPE 20 SUPERADO ({acc})
                  </span>
                );
              }
              return (
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold uppercase bg-amber-500/25 text-amber-100 border border-amber-400/70">
                  TOPE 10 SUPERADO ({acc})
                </span>
              );
            };

            return (
              <div className="space-y-4">
                {/* ── CUADRO DESPLEGABLE 1: INASISTENCIAS ACUMULADAS (MAYOR A MENOR) ── */}
                <div className="glass-panel rounded-2xl overflow-hidden border border-cyan-500/35">
                  <button
                    type="button"
                    onClick={() => setOpenPanels((p) => ({ ...p, acumuladas: !p.acumuladas }))}
                    className="w-full px-4 py-3.5 bg-slate-900/90 hover:bg-slate-800/80 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-7 h-7 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-300 font-mono text-xs font-black flex items-center justify-center">
                        1
                      </span>
                      <div>
                        <h3 className="text-sm font-bold text-white">
                          Inasistencias Acumuladas (Mayor a Menor)
                        </h3>
                        <p className="text-xs text-slate-400">
                          Totalidad de estudiantes ordenados en forma descendente según sus faltas acumuladas a la fecha.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 font-mono text-xs font-bold">
                        {listAcumuladas.length} estudiante(s)
                      </span>
                      <span className="text-xs text-slate-300 font-bold">
                        {openPanels.acumuladas ? "▲ Ocultar" : "▼ Desplegar"}
                      </span>
                    </div>
                  </button>

                  {openPanels.acumuladas && (
                    <div className="overflow-x-auto max-h-[400px] border-t border-slate-800">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-950/90 text-xs uppercase text-slate-400 sticky top-0">
                          <tr>
                            <th className="text-left px-4 py-2.5">Curso</th>
                            <th className="text-left px-4 py-2.5">Estudiante</th>
                            <th className="text-center px-4 py-2.5">Faltas Acumuladas</th>
                            <th className="text-center px-4 py-2.5">Última Falta</th>
                            <th className="text-right px-4 py-2.5">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {listAcumuladas.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-400">
                                No hay estudiantes para los filtros seleccionados.
                              </td>
                            </tr>
                          ) : (
                            listAcumuladas.map((r: any) => (
                              <tr key={`acum-${r.studentId}`} className="hover:bg-slate-800/40">
                                <td className="px-4 py-2 font-mono text-xs text-cyan-300">
                                  {r.courseLabel} ({r.shift === "MAÑANA" ? "TM" : "TT"})
                                </td>
                                <td className="px-4 py-2">
                                  <div className="font-semibold flex items-center gap-2 flex-wrap">
                                    <span>
                                      {r.lastName}, {r.firstName}
                                    </span>
                                    <PpiBadge
                                      studentId={r.studentId}
                                      studentName={`${r.lastName}, ${r.firstName}`}
                                      hasPpi={r.hasInclusionProject}
                                    />
                                  </div>
                                  <div className="text-xs font-mono text-slate-400 flex flex-wrap gap-2">
                                    <span>{r.legajo} · DNI {r.dni}</span>
                                    {r.contactPhone && (
                                      <span className="text-emerald-300 font-semibold">Tel: {r.contactPhone}</span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-2 text-center">
                                  <span
                                    className={`px-2.5 py-1 rounded-full font-mono text-xs font-bold border ${
                                      r.accumulatedAbsences >= 28
                                        ? "bg-red-600/35 border-red-400 text-red-100"
                                        : r.accumulatedAbsences >= 20
                                          ? "bg-orange-500/30 border-orange-400 text-orange-100"
                                          : r.accumulatedAbsences >= 10
                                            ? "bg-amber-500/25 border-amber-400 text-amber-100"
                                            : "bg-slate-800 border-slate-700 text-slate-200"
                                    }`}
                                  >
                                    {r.accumulatedAbsences}
                                  </span>
                                </td>
                                <td className="px-4 py-2 text-center font-mono text-xs text-slate-400">
                                  {r.lastAbsentDate ?? "—"}
                                </td>
                                <td className="px-4 py-2 text-right">{renderActionButtons(r)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* ── CUADRO DESPLEGABLE 2: 3 O MÁS INASISTENCIAS CONSECUTIVAS A LA FECHA ── */}
                <div className="glass-panel rounded-2xl overflow-hidden border border-rose-500/45">
                  <button
                    type="button"
                    onClick={() => setOpenPanels((p) => ({ ...p, consecutivas: !p.consecutivas }))}
                    className="w-full px-4 py-3.5 bg-rose-950/35 hover:bg-rose-950/55 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-7 h-7 rounded-lg bg-rose-500/25 border border-rose-400/60 text-rose-200 font-mono text-xs font-black flex items-center justify-center">
                        2
                      </span>
                      <div>
                        <h3 className="text-sm font-bold text-rose-100">
                          3 o más Inasistencias Consecutivas (A la fecha actual)
                        </h3>
                        <p className="text-xs text-rose-200/75">
                          Estudiantes que registran 3 o más días hábiles seguidos de ausencia activa sin retorno registrado.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="px-3 py-1 rounded-full bg-rose-500/30 border border-rose-400/60 text-rose-100 font-mono text-xs font-bold">
                        {listConsecutivas.length} en alerta
                      </span>
                      <span className="text-xs text-rose-200 font-bold">
                        {openPanels.consecutivas ? "▲ Ocultar" : "▼ Desplegar"}
                      </span>
                    </div>
                  </button>

                  {openPanels.consecutivas && (
                    <div className="overflow-x-auto max-h-[380px] border-t border-rose-500/30">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-950/90 text-xs uppercase text-slate-400 sticky top-0">
                          <tr>
                            <th className="text-left px-4 py-2.5">Curso</th>
                            <th className="text-left px-4 py-2.5">Estudiante</th>
                            <th className="text-center px-4 py-2.5">Faltas Seguidas Actuales</th>
                            <th className="text-center px-4 py-2.5">Total Acumulado</th>
                            <th className="text-center px-4 py-2.5">Última Falta</th>
                            <th className="text-right px-4 py-2.5">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {listConsecutivas.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-400">
                                Ningún estudiante registra 3 o más inasistencias consecutivas activas a la fecha actual.
                              </td>
                            </tr>
                          ) : (
                            listConsecutivas.map((r: any) => (
                              <tr
                                key={`consec-${r.studentId}`}
                                className="bg-rose-950/20 hover:bg-rose-950/40 border-l-4 border-l-rose-500"
                              >
                                <td className="px-4 py-2 font-mono text-xs text-cyan-300">
                                  {r.courseLabel} ({r.shift === "MAÑANA" ? "TM" : "TT"})
                                </td>
                                <td className="px-4 py-2">
                                  <div className="font-semibold flex items-center gap-2 flex-wrap">
                                    <span>
                                      {r.lastName}, {r.firstName}
                                    </span>
                                    <PpiBadge
                                      studentId={r.studentId}
                                      studentName={`${r.lastName}, ${r.firstName}`}
                                      hasPpi={r.hasInclusionProject}
                                    />
                                  </div>
                                  <div className="text-xs font-mono text-slate-400 flex flex-wrap gap-2">
                                    <span>{r.legajo} · DNI {r.dni}</span>
                                    {r.contactPhone && (
                                      <span className="text-emerald-300 font-semibold">Tel: {r.contactPhone}</span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-2 text-center">
                                  <span className="px-3 py-1 rounded-full font-mono text-xs font-black bg-rose-500 text-white shadow">
                                    {r.consecutiveDays} días seguidos
                                  </span>
                                </td>
                                <td className="px-4 py-2 text-center font-mono text-xs text-slate-200">
                                  {r.accumulatedAbsences}
                                </td>
                                <td className="px-4 py-2 text-center font-mono text-xs text-slate-400">
                                  {r.lastAbsentDate ?? "—"}
                                </td>
                                <td className="px-4 py-2 text-right">{renderActionButtons(r)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* ── CUADRO DESPLEGABLE 3: TOPES SUPERADOS (10, 20 Y 28) ── */}
                <div className="glass-panel rounded-2xl overflow-hidden border border-amber-400/45">
                  <button
                    type="button"
                    onClick={() => setOpenPanels((p) => ({ ...p, topes: !p.topes }))}
                    className="w-full px-4 py-3.5 bg-amber-950/30 hover:bg-amber-950/45 flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-7 h-7 rounded-lg bg-amber-500/25 border border-amber-400/60 text-amber-200 font-mono text-xs font-black flex items-center justify-center">
                        3
                      </span>
                      <div>
                        <h3 className="text-sm font-bold text-amber-100">
                          Topes de Inasistencias Superados (10 · 20 · 28)
                        </h3>
                        <p className="text-xs text-amber-200/75">
                          Estudiantes que alcanzaron o superaron los umbrales normativos de 10, 20 o 28 inasistencias.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span className="px-2.5 py-0.5 rounded-full bg-red-600/80 border border-red-300 text-white font-mono text-[11px] font-black">
                        28+: {count28}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-orange-500/35 border border-orange-400 text-orange-100 font-mono text-[11px] font-bold">
                        20+: {count20}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-500/25 border border-amber-400 text-amber-100 font-mono text-[11px] font-bold">
                        10+: {count10}
                      </span>
                      <span className="text-xs text-amber-200 font-bold ml-1">
                        {openPanels.topes ? "▲ Ocultar" : "▼ Desplegar"}
                      </span>
                    </div>
                  </button>

                  {openPanels.topes && (
                    <div className="overflow-x-auto max-h-[400px] border-t border-amber-500/30">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-950/90 text-xs uppercase text-slate-400 sticky top-0">
                          <tr>
                            <th className="text-left px-4 py-2.5">Curso</th>
                            <th className="text-left px-4 py-2.5">Estudiante</th>
                            <th className="text-center px-4 py-2.5">Tope Alcanzado</th>
                            <th className="text-center px-4 py-2.5">Consecutivas</th>
                            <th className="text-right px-4 py-2.5">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {listTopes.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-400">
                                Ningún estudiante ha superado el tope de 10 inasistencias para los filtros actuales.
                              </td>
                            </tr>
                          ) : (
                            listTopes.map((r: any) => (
                              <tr
                                key={`tope-${r.studentId}`}
                                className={
                                  r.accumulatedAbsences >= 28
                                    ? "bg-red-950/35 hover:bg-red-950/50 border-l-4 border-l-red-500"
                                    : r.accumulatedAbsences >= 20
                                      ? "bg-orange-950/25 hover:bg-orange-950/40 border-l-4 border-l-orange-400"
                                      : "bg-amber-950/15 hover:bg-amber-950/30 border-l-4 border-l-amber-400"
                                }
                              >
                                <td className="px-4 py-2 font-mono text-xs text-cyan-300">
                                  {r.courseLabel} ({r.shift === "MAÑANA" ? "TM" : "TT"})
                                </td>
                                <td className="px-4 py-2">
                                  <div className="font-semibold flex items-center gap-2 flex-wrap">
                                    <span>
                                      {r.lastName}, {r.firstName}
                                    </span>
                                    <PpiBadge
                                      studentId={r.studentId}
                                      studentName={`${r.lastName}, ${r.firstName}`}
                                      hasPpi={r.hasInclusionProject}
                                    />
                                  </div>
                                  <div className="text-xs font-mono text-slate-400 flex flex-wrap gap-2">
                                    <span>{r.legajo} · DNI {r.dni}</span>
                                    {r.contactPhone && (
                                      <span className="text-emerald-300 font-semibold">Tel: {r.contactPhone}</span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-2 text-center">{getTopeBadge(r.accumulatedAbsences)}</td>
                                <td className="px-4 py-2 text-center font-mono text-xs text-slate-300">
                                  {r.consecutiveDays} día(s)
                                </td>
                                <td className="px-4 py-2 text-right">{renderActionButtons(r)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* ────── FASE 5: CALENDARIO MENSUAL INTERACTIVO DE ASISTENCIA POR ESTUDIANTE ────── */}
          {(() => {
            const [yearStr, monthStr] = calendarMonth.split("-");
            const yearNum = Number(yearStr) || new Date().getFullYear();
            const monthNum = Number(monthStr) || new Date().getMonth() + 1; // 1..12
            const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
            const firstDow = new Date(yearNum, monthNum - 1, 1).getDay(); // 0=Dom..6=Sab
            const leadingBlanks = (firstDow + 6) % 7; // Lunes = 0 .. Domingo = 6

            const monthNames = [
              "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
              "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
            ];
            const selectedStudentRow = (data.absenteeismDatabase ?? []).find(
              (s: any) => s.studentId === calendarStudentId
            );
            const stuRecords: Array<{
              date: string;
              status: string;
              justified?: boolean;
              observations?: string | null;
            }> = data.attendanceByStudent?.[calendarStudentId] ?? [];

            const byDate = new Map<
              string,
              { date: string; status: string; justified?: boolean; observations?: string | null }
            >();
            for (const rec of stuRecords) {
              byDate.set(rec.date, rec);
            }

            let monthPresent = 0;
            let monthAbsent = 0;
            let monthLate = 0;
            const cells: Array<{
              day: number;
              iso: string;
              rec?: { date: string; status: string; justified?: boolean; observations?: string | null };
            }> = [];
            for (let d = 1; d <= daysInMonth; d++) {
              const iso = `${yearNum}-${String(monthNum).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
              const rec = byDate.get(iso);
              if (rec?.status === "presente") monthPresent++;
              else if (rec?.status === "ausente") monthAbsent++;
              else if (rec?.status === "tarde") monthLate++;
              cells.push({ day: d, iso, rec });
            }

            function shiftMonth(delta: number) {
              const dt = new Date(yearNum, monthNum - 1 + delta, 1);
              setCalendarMonth(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`);
              setSelectedDayInfo(null);
            }

            return (
              <div className="glass-panel rounded-2xl p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold">
                      Calendario Mensual de Asistencia del Estudiante
                    </h2>
                    <p className="text-xs text-slate-400">
                      Código de colores: <span className="text-emerald-300 font-semibold">Verde = Presente</span> ·{" "}
                      <span className="text-rose-300 font-semibold">Rojo = Ausente</span> ·{" "}
                      <span className="text-amber-300 font-semibold">Amarillo = Llegada tarde</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={calCourseFilter}
                      onChange={(e) => {
                        setCalCourseFilter(e.target.value);
                        setCalendarStudentId("");
                        setSelectedDayInfo(null);
                      }}
                      className="min-h-[38px] rounded-xl bg-slate-900 border border-cyan-400/50 px-3 text-xs"
                    >
                      <option value="">1. Elegir Curso</option>
                      {availableCourses.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <select
                      disabled={!calCourseFilter}
                      value={calendarStudentId}
                      onChange={(e) => {
                        setCalendarStudentId(e.target.value);
                        setSelectedDayInfo(null);
                      }}
                      className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs max-w-[280px] disabled:opacity-50"
                    >
                      <option value="">
                        {calCourseFilter ? "2. Elegir estudiante..." : "Primero elija un curso"}
                      </option>
                      {calCourseFilter &&
                        (data.absenteeismDatabase ?? [])
                          .filter((s: any) => s.courseLabel === calCourseFilter)
                          .map((s: any) => (
                            <option key={s.studentId} value={s.studentId}>
                              {s.lastName}, {s.firstName} ({s.legajo})
                            </option>
                          ))}
                    </select>

                    <div className="flex items-center gap-1 bg-slate-900 border border-slate-700 rounded-xl p-1">
                      <button
                        type="button"
                        onClick={() => shiftMonth(-1)}
                        className="px-2.5 py-1 rounded-lg hover:bg-slate-800 text-xs font-bold cursor-pointer"
                      >
                        ◀
                      </button>
                      <span className="px-2 text-xs font-bold min-w-[125px] text-center">
                        {monthNames[monthNum - 1]} {yearNum}
                      </span>
                      <button
                        type="button"
                        onClick={() => shiftMonth(1)}
                        className="px-2.5 py-1 rounded-lg hover:bg-slate-800 text-xs font-bold cursor-pointer"
                      >
                        ▶
                      </button>
                    </div>
                  </div>
                </div>

                {selectedStudentRow && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 font-semibold">
                      {selectedStudentRow.lastName}, {selectedStudentRow.firstName} ({selectedStudentRow.courseLabel})
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-semibold">
                      Presentes en el mes: {monthPresent}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-400/50 text-rose-200 font-semibold">
                      Ausentes en el mes: {monthAbsent}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-200 font-semibold">
                      Llegadas tarde en el mes: {monthLate}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-slate-400">
                  {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => (
                    <div key={d} className="py-1">
                      {d}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1.5">
                  {Array.from({ length: leadingBlanks }).map((_, idx) => (
                    <div key={`blank-${idx}`} className="h-12 rounded-xl bg-slate-950/30 border border-slate-900/60" />
                  ))}
                  {cells.map((cell) => {
                    const st = cell.rec?.status;
                    let cls = "bg-slate-900/50 border-slate-800 text-slate-400";
                    let label = "";
                    if (st === "presente") {
                      cls = "bg-emerald-500/25 border-emerald-400 text-emerald-100 hover:bg-emerald-500/35";
                      label = "P";
                    } else if (st === "ausente") {
                      cls = "bg-rose-500/30 border-rose-400 text-rose-100 hover:bg-rose-500/40";
                      label = "A";
                    } else if (st === "tarde") {
                      cls = "bg-amber-400/30 border-amber-300 text-amber-100 hover:bg-amber-400/40";
                      label = "T";
                    }
                    const isSelected = selectedDayInfo?.date === cell.iso;
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        onClick={() =>
                          setSelectedDayInfo(
                            cell.rec ?? { date: cell.iso, status: "sin_registro" }
                          )
                        }
                        className={`h-12 rounded-xl border flex flex-col items-center justify-center transition cursor-pointer ${cls} ${
                          isSelected ? "ring-2 ring-cyan-400" : ""
                        }`}
                        title={
                          cell.rec
                            ? `${cell.iso}: ${cell.rec.status.toUpperCase()}${cell.rec.observations ? ` — ${cell.rec.observations}` : ""}`
                            : `${cell.iso}: Sin registro`
                        }
                      >
                        <span className="text-xs font-bold">{cell.day}</span>
                        {label && <span className="text-[10px] font-mono font-bold">{label}</span>}
                      </button>
                    );
                  })}
                </div>

                {selectedDayInfo && (
                  <div className="rounded-xl bg-slate-900/80 border border-slate-700 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-cyan-300 font-bold">{selectedDayInfo.date}</span>
                      {" · "}
                      <span className="font-semibold uppercase">
                        {selectedDayInfo.status === "presente"
                          ? "Presente (Verde)"
                          : selectedDayInfo.status === "ausente"
                            ? "Ausente (Rojo)"
                            : selectedDayInfo.status === "tarde"
                              ? "Llegada Tarde (Amarillo)"
                              : "Sin registro de asistencia"}
                      </span>
                      {selectedDayInfo.justified && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200">Justificada</span>
                      )}
                      {selectedDayInfo.observations && (
                        <p className="text-slate-300 mt-1">Observaciones: {selectedDayInfo.observations}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedDayInfo(null)}
                      className="text-slate-400 underline cursor-pointer"
                    >
                      Ocultar
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* ────── PESTAÑA 2: FLUJO DE DERIVACIONES PRECEPTORES ↔ EOE (Punto 6b) ────── */}
      {tab === "derivaciones" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={createReferral} className="glass-panel rounded-2xl p-5 space-y-3 h-fit">
            <h2 className="text-base font-bold">Enviar Derivación al EOE (Preceptoría / Conducción)</h2>
            <select
              required
              value={refCourseFilter}
              onChange={(e) => {
                setRefCourseFilter(e.target.value);
                setRefForm((p) => ({ ...p, studentId: "" }));
              }}
              className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-cyan-400/50 px-3 text-sm"
            >
              <option value="">1. Seleccionar Curso *</option>
              {availableCourses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              required
              disabled={!refCourseFilter}
              value={refForm.studentId}
              onChange={(e) => setRefForm({ ...refForm, studentId: e.target.value })}
              className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm disabled:opacity-50"
            >
              <option value="">
                {refCourseFilter ? "2. Seleccionar estudiante *" : "Primero seleccione un curso"}
              </option>
              {refCourseFilter &&
                (data.absenteeismDatabase ?? [])
                  .filter((s: any) => s.courseLabel === refCourseFilter)
                  .map((s: any) => (
                    <option key={s.studentId} value={s.studentId}>
                      {s.legajo} — {s.lastName}, {s.firstName}
                    </option>
                  ))}
            </select>
            <input
              required
              placeholder="Motivo de derivación *"
              value={refForm.reason}
              onChange={(e) => setRefForm({ ...refForm, reason: e.target.value })}
              className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
            />
            <select
              value={refForm.priority}
              onChange={(e) => setRefForm({ ...refForm, priority: e.target.value })}
              className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
            >
              <option value="baja">Prioridad Baja</option>
              <option value="media">Prioridad Media</option>
              <option value="alta">Prioridad Alta</option>
              <option value="urgente">Urgente</option>
            </select>
            <textarea
              rows={3}
              placeholder="Descripción pedagógica / institucional para el EOE..."
              value={refForm.description}
              onChange={(e) => setRefForm({ ...refForm, description: e.target.value })}
              className="w-full rounded-xl bg-slate-900 border border-slate-700 p-3 text-sm"
            />
            <button
              type="submit"
              className="w-full min-h-[42px] px-4 rounded-xl bg-orange-400 text-slate-950 font-bold text-sm cursor-pointer"
            >
              Enviar Derivación al EOE
            </button>
          </form>

          <div className="lg:col-span-2 glass-panel rounded-2xl p-5 space-y-3">
            <h2 className="text-base font-bold">Bandeja de Derivaciones y Respuesta / Seguimiento del EOE</h2>
            {(data.referrals ?? []).length === 0 ? (
              <p className="text-sm text-slate-400">Sin derivaciones registradas aún.</p>
            ) : (
              <div className="space-y-3">
                {data.referrals.map((r: any) => {
                  const edit = refResponses[r.id] ?? { status: r.status, eoeResponse: r.eoeResponse ?? "" };
                  return (
                    <div key={r.id} className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold">
                            {r.lastName}, {r.firstName}{" "}
                            <span className="font-mono text-xs text-cyan-300">({r.legajo})</span>
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Fecha: {r.date} · Derivado por: {r.createdByName ?? "Preceptoría"} · Prioridad:{" "}
                            <strong className="uppercase text-amber-300">{r.priority}</strong>
                          </p>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-mono uppercase bg-slate-800 text-orange-300 border border-orange-400/30">
                          {r.status.replace("_", " ")}
                        </span>
                      </div>

                      <p className="text-xs text-slate-200">
                        <strong>Motivo:</strong> {r.reason} {r.description ? `— ${r.description}` : ""}
                      </p>

                      {data.canReadConfidential ? (
                        <div className="pt-2 border-t border-slate-800 space-y-2">
                          <div className="flex flex-col sm:flex-row gap-2">
                            <select
                              value={edit.status}
                              onChange={(e) =>
                                setRefResponses((p) => ({
                                  ...p,
                                  [r.id]: { ...edit, status: e.target.value },
                                }))
                              }
                              className="min-h-[36px] rounded-lg bg-slate-950 border border-slate-700 px-2.5 text-xs"
                            >
                              {REFERRAL_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {st.replace("_", " ").toUpperCase()}
                                </option>
                              ))}
                            </select>
                            <input
                              placeholder="Respuesta / devolución de seguimiento del EOE para Preceptoría..."
                              value={edit.eoeResponse}
                              onChange={(e) =>
                                setRefResponses((p) => ({
                                  ...p,
                                  [r.id]: { ...edit, eoeResponse: e.target.value },
                                }))
                              }
                              className="flex-1 min-h-[36px] rounded-lg bg-slate-950 border border-slate-700 px-3 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => saveReferralFollowUp(r.id)}
                              className="px-3.5 py-1.5 rounded-lg bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                            >
                              Guardar Respuesta
                            </button>
                          </div>
                        </div>
                      ) : (
                        r.eoeResponse && (
                          <div className="rounded-lg bg-emerald-950/35 border border-emerald-400/30 px-3 py-2 text-xs text-emerald-100">
                            <strong>Seguimiento / Respuesta EOE:</strong> {r.eoeResponse}
                          </div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ────── PESTAÑA 3: PROYECTOS DE INCLUSIÓN Y DOCUMENTACIÓN PARA DOCENTES (Punto 6c) ────── */}
      {tab === "inclusion" && data.canReadConfidential && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={handleSaveInclusionMark}
              className="glass-panel rounded-2xl p-5 space-y-3 border border-fuchsia-400/30"
            >
              <h2 className="text-base font-bold text-fuchsia-200">
                1. Asignar / Actualizar Proyecto de Inclusión en Legajo
              </h2>
              <p className="text-xs text-slate-400">
                La marca se guarda en el Legajo Digital y es visible para los Docentes en la nómina de sus cursos.
              </p>

              <select
                value={incCourseFilter}
                onChange={(e) => {
                  setIncCourseFilter(e.target.value);
                  setIncStudentId("");
                }}
                className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-fuchsia-400/50 px-3 text-sm"
              >
                <option value="">1. Seleccionar Curso *</option>
                {availableCourses.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                required
                disabled={!incCourseFilter}
                value={incStudentId}
                onChange={(e) => setIncStudentId(e.target.value)}
                className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm disabled:opacity-50"
              >
                <option value="">
                  {incCourseFilter ? "2. Seleccionar estudiante *" : "Primero seleccione un curso"}
                </option>
                {incCourseFilter &&
                  (data.absenteeismDatabase ?? [])
                    .filter((s: any) => s.courseLabel === incCourseFilter)
                    .map((s: any) => (
                      <option key={s.studentId} value={s.studentId}>
                        {s.legajo} — {s.lastName}, {s.firstName} (DNI {s.dni})
                      </option>
                    ))}
              </select>

              <label className="flex items-center gap-2.5 text-sm font-semibold text-fuchsia-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={incActive}
                  onChange={(e) => setIncActive(e.target.checked)}
                  className="w-4 h-4 accent-fuchsia-500"
                />
                <span>El estudiante cuenta con Proyecto de Inclusión activo</span>
              </label>

              <textarea
                rows={2}
                placeholder="Orientaciones pedagógicas / configuraciones de apoyo visibles para sus docentes..."
                value={incNotes}
                onChange={(e) => setIncNotes(e.target.value)}
                className="w-full rounded-xl bg-slate-900 border border-slate-700 p-3 text-xs"
              />

              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-fuchsia-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Guardar en Legajo del Estudiante
              </button>
            </form>

            <form
              onSubmit={handleUploadInclusionDoc}
              className="glass-panel rounded-2xl p-5 space-y-3 border border-fuchsia-400/30"
            >
              <h2 className="text-base font-bold text-fuchsia-200">
                2. Subir Documentación de Inclusión para Docentes
              </h2>
              <p className="text-xs text-slate-400">
                Los docentes asignados al curso del estudiante podrán descargar estos archivos desde su nómina.
              </p>

              <select
                required
                disabled={!incCourseFilter}
                value={incStudentId}
                onChange={(e) => setIncStudentId(e.target.value)}
                className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm disabled:opacity-50"
              >
                <option value="">
                  {incCourseFilter ? "2. Seleccionar estudiante *" : "Primero elija un curso arriba"}
                </option>
                {incCourseFilter &&
                  (data.absenteeismDatabase ?? [])
                    .filter((s: any) => s.courseLabel === incCourseFilter)
                    .map((s: any) => (
                      <option key={s.studentId} value={s.studentId}>
                        {s.legajo} — {s.lastName}, {s.firstName}
                      </option>
                    ))}
              </select>

              <input
                required
                placeholder="Título del documento (ej: PPI 2026 / Configuraciones de Apoyo) *"
                value={incDocTitle}
                onChange={(e) => setIncDocTitle(e.target.value)}
                className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
              />

              <input
                required
                type="file"
                onChange={(e) => setIncDocFile(e.target.files?.[0] ?? null)}
                className="text-xs"
              />

              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Subir Documento de Inclusión
              </button>
            </form>
          </div>

          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h2 className="text-base font-bold">Estudiantes con Proyecto de Inclusión y Documentos Cargados</h2>
            {inclusionStudents.length === 0 ? (
              <p className="text-xs text-slate-400">Aún no hay estudiantes marcados con Proyecto de Inclusión.</p>
            ) : (
              <div className="space-y-2.5">
                {inclusionStudents.map((st: any) => {
                  const docs = (data.inclusionDocuments ?? []).filter((d: any) => d.studentId === st.studentId);
                  return (
                    <div
                      key={st.studentId}
                      className="rounded-xl bg-slate-900/70 border border-fuchsia-500/30 p-3.5 text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-bold text-sm text-white">
                            {st.lastName}, {st.firstName}
                          </span>{" "}
                          <span className="font-mono text-fuchsia-300">
                            ({st.legajo} · {st.courseLabel})
                          </span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full bg-fuchsia-500/20 text-fuchsia-200 font-bold">
                          PROYECTO DE INCLUSIÓN ACTIVO
                        </span>
                      </div>
                      {st.inclusionNotes && <p className="text-slate-300">{st.inclusionNotes}</p>}
                      {docs.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {docs.map((doc: any) => (
                            <span
                              key={doc.id}
                              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700"
                            >
                              <a
                                href={`/api/inclusion/${doc.id}/download`}
                                className="text-cyan-300 underline font-medium"
                              >
                                {doc.title} ({doc.filename})
                              </a>
                              <button
                                type="button"
                                onClick={() => handleDeleteInclusionDoc(doc.id)}
                                className="text-rose-400 font-bold cursor-pointer"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ────── PESTAÑA 4: INTERVENCIONES CONFIDENCIALES EOE ────── */}
      {tab === "intervenciones" && data.canReadConfidential && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={createIntervention} className="glass-panel rounded-2xl p-5 space-y-3 border-rose-500/30 h-fit">
            <h2 className="text-base font-bold text-rose-300">Registrar Intervención Confidencial (EOE)</h2>
            <select
              required
              value={intCourseFilter}
              onChange={(e) => {
                setIntCourseFilter(e.target.value);
                setIntForm((p) => ({ ...p, studentId: "" }));
              }}
              className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-rose-400/50 px-3 text-xs"
            >
              <option value="">1. Seleccionar Curso *</option>
              {availableCourses.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              required
              disabled={!intCourseFilter}
              value={intForm.studentId}
              onChange={(e) => setIntForm({ ...intForm, studentId: e.target.value })}
              className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs disabled:opacity-50"
            >
              <option value="">
                {intCourseFilter ? "2. Seleccionar estudiante *" : "Primero seleccione un curso"}
              </option>
              {intCourseFilter &&
                (data.absenteeismDatabase ?? [])
                  .filter((s: any) => s.courseLabel === intCourseFilter)
                  .map((s: any) => (
                    <option key={s.studentId} value={s.studentId}>
                      {s.legajo} — {s.lastName}, {s.firstName}
                    </option>
                  ))}
            </select>
            <select
              value={intForm.type}
              onChange={(e) => setIntForm({ ...intForm, type: e.target.value })}
              className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
            >
              <option value="entrevista">Entrevista</option>
              <option value="reunion_familia">Reunión con familia</option>
              <option value="estrategia">Estrategia de acompañamiento</option>
              <option value="acuerdo_institucional">Acuerdo institucional</option>
              <option value="seguimiento">Seguimiento</option>
            </select>
            <textarea
              required
              rows={3}
              placeholder="Registro confidencial de intervención *"
              value={intForm.description}
              onChange={(e) => setIntForm({ ...intForm, description: e.target.value })}
              className="w-full rounded-xl bg-slate-900 border border-slate-700 p-3 text-sm"
            />
            <input
              placeholder="Acuerdos y estrategias definidas..."
              value={intForm.agreements}
              onChange={(e) => setIntForm({ ...intForm, agreements: e.target.value })}
              className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
            />
            <button
              type="submit"
              className="w-full min-h-[40px] px-4 rounded-xl bg-rose-400 text-slate-950 font-bold text-sm cursor-pointer"
            >
              Guardar Intervención Auditada
            </button>
          </form>

          <div className="lg:col-span-2 glass-panel rounded-2xl p-5 space-y-3 border-rose-500/30">
            <h2 className="text-base font-bold text-rose-300">Historia de Intervenciones Confidenciales</h2>
            {(data.interventions ?? []).length === 0 ? (
              <p className="text-sm text-slate-400">Sin intervenciones registradas.</p>
            ) : (
              data.interventions.map((i: any) => (
                <div key={i.id} className="rounded-xl bg-slate-900/70 border border-rose-500/20 p-3 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="font-bold text-sm">
                      {i.lastName}, {i.firstName} ({i.legajo})
                    </span>
                    <span className="font-mono text-rose-300">
                      {i.date} · {i.type}
                    </span>
                  </div>
                  <p className="text-slate-200">{i.description}</p>
                  {i.agreements && <p className="text-slate-400">Acuerdos: {i.agreements}</p>}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ────── MODAL ACCESO RÁPIDO A LEGAJO Y TELÉFONO FAMILIAR (Fase 6 Módulo 3) ────── */}
      {quickLegajoStudent && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setQuickLegajoStudent(null)}
        >
          <div
            className="glass-panel rounded-2xl border border-cyan-400/50 max-w-xl w-full p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <span className="text-[11px] font-mono text-cyan-300">
                  LEGAJO {quickLegajoStudent.legajo} · {quickLegajoStudent.courseLabel} ({quickLegajoStudent.shift})
                </span>
                <h3 className="text-lg font-bold text-white">
                  {quickLegajoStudent.lastName}, {quickLegajoStudent.firstName}
                </h3>
                <p className="text-xs text-slate-400">
                  DNI {quickLegajoStudent.dni}
                  {quickLegajoStudent.birthDate ? ` · Nac.: ${quickLegajoStudent.birthDate}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickLegajoStudent(null)}
                className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 text-xs cursor-pointer"
              >
                Cerrar
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 space-y-1">
                <div className="text-[10px] font-bold uppercase text-slate-400">Datos del Estudiante</div>
                <div>
                  <span className="text-slate-400">Domicilio:</span>{" "}
                  <span className="text-slate-200">{quickLegajoStudent.address || "No registrado"}</span>
                </div>
                <div>
                  <span className="text-slate-400">Localidad:</span>{" "}
                  <span className="text-slate-200">{quickLegajoStudent.locality || "—"}</span>
                </div>
                <div>
                  <span className="text-slate-400">Tel. Estudiante:</span>{" "}
                  <span className="text-emerald-300 font-mono font-bold">
                    {quickLegajoStudent.phone || "Sin teléfono"}
                  </span>
                </div>
              </div>

              <div className="rounded-xl bg-rose-950/40 border border-rose-500/40 p-3 space-y-1">
                <div className="text-[10px] font-bold uppercase text-rose-200">Indicadores de Ausentismo</div>
                <div>
                  <span className="text-slate-300">Acumulado:</span>{" "}
                  <span className="font-mono font-bold text-rose-200">
                    {quickLegajoStudent.accumulatedAbsences} ({quickLegajoStudent.absentDays} aus.)
                  </span>
                </div>
                <div>
                  <span className="text-slate-300">Consecutivas:</span>{" "}
                  <span className="font-mono font-bold text-rose-200">
                    {quickLegajoStudent.consecutiveDays} día(s) · máx {quickLegajoStudent.maxConsecutiveDays}
                  </span>
                </div>
                <div>
                  <span className="text-slate-300">Última falta:</span>{" "}
                  <span className="font-mono text-slate-200">{quickLegajoStudent.lastAbsentDate || "—"}</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-emerald-950/35 border border-emerald-500/40 p-4 space-y-2">
              <div className="text-xs font-bold uppercase text-emerald-200">
                Teléfonos de Contacto Familiar / Responsables
              </div>
              {(quickLegajoStudent.guardians ?? []).length === 0 ? (
                <p className="text-xs text-slate-400">
                  No hay responsables cargados en el legajo.{" "}
                  {quickLegajoStudent.contactPhone && `Teléfono alternativo: ${quickLegajoStudent.contactPhone}`}
                </p>
              ) : (
                <div className="space-y-2">
                  {(quickLegajoStudent.guardians ?? []).map((g: any, idx: number) => {
                    const digits = String(g.phone ?? "").replace(/\D/g, "");
                    return (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-900/80 border border-slate-800 px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-bold text-white">
                            {g.name || "Responsable"} <span className="text-slate-400 font-normal">({g.relationship})</span>
                          </div>
                          <div className="font-mono text-emerald-300 font-bold">
                            {g.phone || "Sin celular registrado"}
                          </div>
                          {g.email && <div className="text-[11px] text-slate-400">{g.email}</div>}
                        </div>
                        {digits.length >= 8 && (
                          <div className="flex gap-1.5">
                            <a
                              href={`tel:${digits}`}
                              className="px-2.5 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 font-bold"
                            >
                              Llamar
                            </a>
                            <a
                              href={`https://wa.me/${digits.startsWith("54") ? digits : `549${digits}`}`}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-bold"
                            >
                              WhatsApp
                            </a>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <a
                href={`/matriculacion?q=${encodeURIComponent(quickLegajoStudent.dni)}`}
                className="px-3.5 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold hover:bg-slate-700"
              >
                Abrir Legajo Completo
              </a>
              <a
                href={`/api/reports?type=legajo&studentId=${quickLegajoStudent.studentId}`}
                target="_blank"
                rel="noreferrer"
                className="px-3.5 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400"
              >
                Descargar Legajo PDF
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
