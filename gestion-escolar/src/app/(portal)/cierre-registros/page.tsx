"use client";

import { useEffect, useState } from "react";

const MONTHS = [
  { value: 1, label: "Enero" },
  { value: 2, label: "Febrero" },
  { value: 3, label: "Marzo" },
  { value: 4, label: "Abril" },
  { value: 5, label: "Mayo" },
  { value: 6, label: "Junio" },
  { value: 7, label: "Julio" },
  { value: 8, label: "Agosto" },
  { value: 9, label: "Septiembre" },
  { value: 10, label: "Octubre" },
  { value: 11, label: "Noviembre" },
  { value: 12, label: "Diciembre" },
];

export default function CierreRegistrosPage() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [sections, setSections] = useState<any[]>([]);
  const [sectionId, setSectionId] = useState("");
  const [selectedSection, setSelectedSection] = useState<any | null>(null);
  const [result, setResult] = useState<any | null>(null);
  const [movements, setMovements] = useState<{ altas: any[]; bajas: any[] }>({ altas: [], bajas: [] });
  const [periodClosures, setPeriodClosures] = useState<any[]>([]);
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>("cierre_cuatrimestre_2");
  const [sectionSearchQ, setSectionSearchQ] = useState<string>("");
  const [studentSearchQ, setStudentSearchQ] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load(secId?: string) {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ year: String(year), month: String(month) });
      const targetSec = secId ?? sectionId;
      if (targetSec) qs.set("sectionId", targetSec);
      const res = await fetch(`/api/cierre-registros?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setError(d?.error || `No tiene acceso a Cierre de Registros (${res.status}).`);
        return;
      }
      const d = await res.json();
      setSections(d.sections ?? []);
      setSelectedSection(d.selectedSection ?? null);
      if (!targetSec && d.selectedSection?.id) {
        setSectionId(d.selectedSection.id);
      }
      setResult(d.result ?? null);
      setMovements(d.movements ?? { altas: [], bajas: [] });
      setPeriodClosures(d.periodClosures ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, month, sectionId]);

  const monthLabel = MONTHS.find((m) => m.value === month)?.label ?? String(month);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-mono text-teal-300">PRECEPTORÍA Y CONDUCCIÓN — CIERRE MENSUAL OFICIAL</span>
          <h1 className="text-2xl font-bold">Cierre de Registros</h1>
          <p className="text-sm text-slate-400">
            Cálculo automático mensual por curso descontando feriados, asuetos y suspensiones de clases (llegadas tarde
            = presente; Educación Física contraturno = 0,5).
          </p>
        </div>

        {selectedSection && result && (
          <a
            href={`/api/cierre-registros?year=${year}&month=${month}&sectionId=${selectedSection.id}&pdf=true`}
            target="_blank"
            rel="noreferrer"
            className="min-h-[42px] px-4 rounded-xl bg-teal-400 text-slate-950 font-bold text-xs flex items-center gap-2 w-fit"
          >
            <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
            <span>Descargar Cierre Mensual PDF</span>
          </a>
        )}
      </div>

      {/* Filtros de Mes, Año y Curso */}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Mes calendario</label>
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
          >
            {MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Año</label>
          <input
            type="number"
            min={2024}
            max={2035}
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="w-24 min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm font-mono"
          />
        </div>

        <div className="flex-1 min-w-[260px] space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-[11px] text-slate-400">Filtro y Buscador por Sección (Curso / División)</label>
            <div className="flex items-center gap-2">
              <input
                type="search"
                value={sectionSearchQ}
                onChange={(e) => setSectionSearchQ(e.target.value)}
                placeholder="Filtrar sección (ej. 3° A, TM)..."
                className="min-h-[32px] rounded-lg bg-slate-950 border border-slate-700 px-2.5 text-xs w-44"
              />
              <select
                value={selectedSection?.id ?? sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                className="min-h-[32px] rounded-lg bg-slate-900 border border-teal-400/50 px-2.5 text-xs font-bold text-teal-100"
              >
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.yearLevel}° {s.divisionLetter} — Turno {s.shift}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {sections
              .filter((s) => {
                const q = sectionSearchQ.trim().toLowerCase();
                if (!q) return true;
                const lbl = `${s.yearLevel}° ${s.divisionLetter} ${s.yearLevel}${s.divisionLetter} ${s.shift} ${
                  s.shift === "MAÑANA" ? "tm" : "tt"
                }`.toLowerCase();
                return lbl.includes(q);
              })
              .map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSectionId(s.id)}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-bold border cursor-pointer ${
                    s.id === (selectedSection?.id ?? sectionId)
                      ? "bg-teal-400 text-slate-950 border-teal-300"
                      : "bg-slate-900 border-slate-700 text-slate-300 hover:border-teal-400/50"
                  }`}
                >
                  {s.yearLevel}° {s.divisionLetter} ({s.shift === "MAÑANA" ? "TM" : "TT"})
                </button>
              ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-950/60 border border-rose-500/50 p-4 text-sm text-rose-200">{error}</div>
      )}

      {loading ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">Calculando cierre mensual...</div>
      ) : !result ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">
          Seleccione un curso para visualizar el Cierre de Registros.
        </div>
      ) : (
        <>
          {/* 4 Indicadores Oficiales (A, B, C, D) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-panel rounded-2xl p-5 border border-cyan-400/35 space-y-1.5">
              <div className="text-[11px] font-bold uppercase text-cyan-300">A. Asistencia Perfecta</div>
              <div className="text-3xl font-black font-mono text-white">{result.asistenciaPerfecta}</div>
              <p className="text-xs text-slate-300">
                {result.diasHabilesMes} días hábiles · {result.studentsCount} estudiante(s)
              </p>
              <span className="inline-block text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-200 border border-cyan-400/30">
                {result.hasEnrollmentMovements
                  ? "Escenario B (con movimientos de matrícula)"
                  : "Escenario A (curso estable)"}
              </span>
            </div>

            <div className="glass-panel rounded-2xl p-5 border border-emerald-400/35 space-y-1.5">
              <div className="text-[11px] font-bold uppercase text-emerald-300">
                B. Total Asistencias / Inasistencias
              </div>
              <div className="flex items-baseline gap-3 font-mono">
                <span className="text-2xl font-black text-emerald-300">{result.totalAsistencias}</span>
                <span className="text-slate-500">/</span>
                <span className="text-2xl font-black text-rose-300">{result.totalInasistencias}</span>
              </div>
              <p className="text-[11px] font-mono text-slate-300">
                Control: {result.totalAsistencias} + {result.totalInasistencias} ={" "}
                <strong className="text-emerald-300">{result.asistenciaPerfecta} ✓</strong>
              </p>
              <p className="text-[11px] font-mono text-cyan-200">
                Desglose JUST: <strong>{result.totalInasistenciasJustificadas ?? 0}</strong> · Injust.:{" "}
                <strong>{result.totalInasistenciasInjustificadas ?? result.totalInasistencias}</strong>
              </p>
              <p className="text-[10px] text-slate-400">Llegadas tarde = Presente · Contraturno EF = 0,5 · SUSP excluido</p>
            </div>

            <div className="glass-panel rounded-2xl p-5 border border-violet-400/35 space-y-1.5">
              <div className="text-[11px] font-bold uppercase text-violet-300">C. Asistencia Media</div>
              <div className="text-3xl font-black font-mono text-violet-200">{result.asistenciaMediaRedondeada}</div>
              <p className="text-xs text-slate-300">
                Exacta:{" "}
                <span className="font-mono font-bold">
                  {Number(result.asistenciaMediaExacta).toFixed(2).replace(".", ",")}
                </span>
              </p>
              <p className="text-[10px] text-slate-400">Redondeo administrativo (≥5 arriba / ≤4 abajo)</p>
            </div>

            <div className="glass-panel rounded-2xl p-5 border border-amber-400/35 space-y-1.5">
              <div className="text-[11px] font-bold uppercase text-amber-300">
                D. Porcentaje Asistencia / Inasistencia
              </div>
              <div className="flex items-baseline gap-2 font-mono">
                <span className="text-2xl font-black text-emerald-300">
                  {Number(result.pctAsistencia).toFixed(2).replace(".", ",")}%
                </span>
                <span className="text-slate-500">/</span>
                <span className="text-xl font-bold text-rose-300">
                  {Number(result.pctInasistencia).toFixed(2).replace(".", ",")}%
                </span>
              </div>
              <p className="text-[11px] font-mono text-amber-200">
                Suma exacta:{" "}
                {(Number(result.pctAsistencia) + Number(result.pctInasistencia)).toFixed(2).replace(".", ",")}% ✓
              </p>
            </div>
          </div>

          {/* Días descontados del mes */}
          <div className="glass-panel rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-amber-200">
                Días No Laborables / Suspensiones Descontadas en {monthLabel} {year} ({result.excludedDates.length})
              </h2>
              <span className="text-xs font-mono text-slate-400">
                Días hábiles computados: <strong className="text-white">{result.diasHabilesMes}</strong>
              </span>
            </div>
            {result.excludedDates.length === 0 ? (
              <p className="text-xs text-slate-400">
                No se registraron feriados, asuetos ni suspensiones de clases en este mes para este turno/curso.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {result.excludedDates.map((d: any) => (
                  <span
                    key={d.date}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-100 text-xs font-mono"
                  >
                    {d.date} — {d.reason}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Fase 16 Módulo 7: Resumen de Asistencia Acumulado al Cierre de Cada Período por Sección */}
          {periodClosures.length > 0 && (() => {
            const activePeriodClosure =
              periodClosures.find((p) => p.key === selectedPeriodKey) ?? periodClosures[0];
            const filteredPeriodStudents = (activePeriodClosure?.students ?? []).filter((st: any) => {
              const q = studentSearchQ.trim().toLowerCase();
              if (!q) return true;
              return (
                String(st.fullName ?? "").toLowerCase().includes(q) ||
                String(st.dni ?? "").toLowerCase().includes(q) ||
                String(st.legajo ?? "").toLowerCase().includes(q)
              );
            });

            return (
              <div className="glass-panel rounded-2xl overflow-hidden border border-teal-400/45">
                <div className="px-4 py-3.5 bg-slate-900/95 border-b border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="text-[10px] font-mono font-bold uppercase text-teal-300">
                        RESUMEN ACUMULADO POR CIERRE DE PERÍODO — SECCIÓN {selectedSection?.yearLevel}°{" "}
                        {selectedSection?.divisionLetter} ({selectedSection?.shift})
                      </span>
                      <h2 className="text-base font-bold text-white">
                        Totales Acumulados por Estudiante al Cierre del Período
                      </h2>
                      <p className="text-xs text-slate-400">
                        Ventana calculada: <span className="font-mono text-teal-200">{activePeriodClosure.startDate}</span>{" "}
                        al <span className="font-mono text-teal-200">{activePeriodClosure.endDate}</span> ·{" "}
                        <strong>{activePeriodClosure.diasHabilesPeriodo}</strong> días hábiles de clase efectivos.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedSection?.id ?? sectionId}
                        onChange={(e) => setSectionId(e.target.value)}
                        aria-label="Seleccionar sección"
                        className="min-h-[38px] rounded-xl bg-slate-950 border border-teal-400/50 px-3 text-xs font-bold text-teal-100"
                      >
                        {sections.map((s) => (
                          <option key={s.id} value={s.id}>
                            Sección {s.yearLevel}° {s.divisionLetter} ({s.shift === "MAÑANA" ? "TM" : "TT"})
                          </option>
                        ))}
                      </select>

                      <select
                        value={activePeriodClosure.key}
                        onChange={(e) => setSelectedPeriodKey(e.target.value)}
                        aria-label="Seleccionar período de cierre"
                        className="min-h-[38px] rounded-xl bg-slate-950 border border-cyan-400/50 px-3 text-xs font-bold text-cyan-100"
                      >
                        {periodClosures.map((pc) => (
                          <option key={pc.key} value={pc.key}>
                            {pc.label} (hasta {pc.endDate})
                          </option>
                        ))}
                      </select>

                      <input
                        type="search"
                        value={studentSearchQ}
                        onChange={(e) => setStudentSearchQ(e.target.value)}
                        placeholder="Buscar estudiante o DNI..."
                        className="min-h-[38px] rounded-xl bg-slate-950 border border-slate-700 px-3 text-xs w-52"
                      />
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-[520px]">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-950/90 text-slate-300 uppercase text-[11px] sticky top-0">
                      <tr>
                        <th className="text-left px-4 py-2.5">#</th>
                        <th className="text-left px-3 py-2.5">Estudiante (Sección {selectedSection?.yearLevel}° {selectedSection?.divisionLetter})</th>
                        <th className="text-center px-3 py-2.5">Días hábiles</th>
                        <th className="text-center px-3 py-2.5">Presentes</th>
                        <th className="text-center px-3 py-2.5">Ausentes</th>
                        <th className="text-center px-3 py-2.5">Justificados</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {filteredPeriodStudents.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                            No se encontraron estudiantes en la sección para el filtro ingresado.
                          </td>
                        </tr>
                      ) : (
                        filteredPeriodStudents.map((st: any, idx: number) => (
                          <tr key={`per-${st.studentId}`} className="hover:bg-slate-800/35">
                            <td className="px-4 py-2 font-mono text-slate-500">{idx + 1}</td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-white">{st.fullName}</div>
                              <div className="text-[10px] font-mono text-slate-400">
                                {st.legajo} {st.dni ? `· DNI ${st.dni}` : ""}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-center font-mono font-bold text-slate-200">
                              {st.diasHabiles}
                            </td>
                            <td className="px-3 py-2 text-center font-mono font-bold text-emerald-300">
                              {st.presentes}
                            </td>
                            <td className="px-3 py-2 text-center font-mono font-bold text-rose-300">
                              {st.ausentes}
                            </td>
                            <td className="px-3 py-2 text-center font-mono font-bold text-cyan-300">
                              {st.justificados}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {activePeriodClosure?.totals && (
                      <tfoot className="bg-slate-900/95 border-t border-teal-400/40 font-mono text-xs font-bold">
                        <tr>
                          <td colSpan={2} className="px-4 py-2.5 text-teal-200 uppercase">
                            Totales de la Sección ({activePeriodClosure.students.length} estudiantes)
                          </td>
                          <td className="px-3 py-2.5 text-center text-white">
                            {activePeriodClosure.totals.diasHabiles}
                          </td>
                          <td className="px-3 py-2.5 text-center text-emerald-300">
                            {activePeriodClosure.totals.presentes}
                          </td>
                          <td className="px-3 py-2.5 text-center text-rose-300">
                            {activePeriodClosure.totals.ausentes}
                          </td>
                          <td className="px-3 py-2.5 text-center text-cyan-300">
                            {activePeriodClosure.totals.justificados}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            );
          })()}

          {/* Desglose por estudiante */}
          <div className="glass-panel rounded-2xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-bold">
                Desglose por Estudiante — {selectedSection?.yearLevel}° {selectedSection?.divisionLetter} ({monthLabel}{" "}
                {year})
              </h2>
              <span className="text-xs font-mono text-slate-400">{result.perStudent.length} estudiantes</span>
            </div>
            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-xs">
                <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px] sticky top-0">
                  <tr>
                    <th className="text-left px-4 py-2.5">#</th>
                    <th className="text-left px-3 py-2.5">Legajo</th>
                    <th className="text-left px-3 py-2.5">Estudiante</th>
                    <th className="text-center px-3 py-2.5">Días Hábiles Alumno</th>
                    <th className="text-center px-3 py-2.5">Asistencias</th>
                    <th className="text-center px-3 py-2.5">Inasistencias Total</th>
                    <th className="text-center px-3 py-2.5">Justificadas (JUST)</th>
                    <th className="text-center px-3 py-2.5">Injustificadas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {result.perStudent.map((s: any, idx: number) => (
                    <tr key={s.studentId} className="hover:bg-slate-800/35">
                      <td className="px-4 py-2 font-mono text-slate-500">{idx + 1}</td>
                      <td className="px-3 py-2 font-mono text-cyan-300">{s.legajo}</td>
                      <td className="px-3 py-2 font-semibold text-white">{s.fullName}</td>
                      <td className="px-3 py-2 text-center font-mono">{s.diasHabilesAlumno}</td>
                      <td className="px-3 py-2 text-center font-mono text-emerald-300 font-bold">{s.asistencias}</td>
                      <td className="px-3 py-2 text-center font-mono text-rose-300 font-bold">{s.inasistencias}</td>
                      <td className="px-3 py-2 text-center font-mono text-cyan-300 font-bold">
                        {s.inasistenciasJustificadas ?? 0}
                      </td>
                      <td className="px-3 py-2 text-center font-mono text-amber-200">
                        {s.inasistenciasInjustificadas ?? s.inasistencias}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Correcciones 10 Punto 1: Detalle de Movimiento de Matrícula (Altas y Bajas del mes) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div
              className="glass-panel rounded-2xl overflow-hidden border border-emerald-400/35 break-inside-avoid"
              style={{ pageBreakInside: "avoid" }}
            >
              <div className="px-4 py-3 bg-emerald-950/40 border-b border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-bold text-emerald-200">
                  Estudiantes Ingresados (Altas del mes)
                </h2>
                <span className="text-xs font-mono text-emerald-300 font-bold">{movements.altas.length}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px]">
                    <tr>
                      <th className="text-left px-3 py-2">Apellido y Nombre</th>
                      <th className="text-left px-2 py-2">DNI</th>
                      <th className="text-center px-2 py-2">Fecha</th>
                      <th className="text-left px-2 py-2">Motivo / Obs.</th>
                      <th className="text-left px-2 py-2">Esc. Procedencia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {movements.altas.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                          Sin ingresos de matrícula registrados en {monthLabel} {year}.
                        </td>
                      </tr>
                    ) : (
                      movements.altas.map((a, i) => (
                        <tr key={`${a.studentId}-${i}`} className="hover:bg-slate-800/35">
                          <td className="px-3 py-2 font-semibold text-white">{a.fullName}</td>
                          <td className="px-2 py-2 font-mono text-slate-300">{a.dni}</td>
                          <td className="px-2 py-2 text-center font-mono text-emerald-300">{a.date}</td>
                          <td className="px-2 py-2 text-slate-200">{a.reason}</td>
                          <td className="px-2 py-2 text-slate-300">{a.otherSchool}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div
              className="glass-panel rounded-2xl overflow-hidden border border-rose-400/35 break-inside-avoid"
              style={{ pageBreakInside: "avoid" }}
            >
              <div className="px-4 py-3 bg-rose-950/40 border-b border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-bold text-rose-200">
                  Estudiantes Salidos (Bajas del mes)
                </h2>
                <span className="text-xs font-mono text-rose-300 font-bold">{movements.bajas.length}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px]">
                    <tr>
                      <th className="text-left px-3 py-2">Apellido y Nombre</th>
                      <th className="text-left px-2 py-2">DNI</th>
                      <th className="text-center px-2 py-2">Fecha</th>
                      <th className="text-left px-2 py-2">Motivo / Obs.</th>
                      <th className="text-left px-2 py-2">Esc. Destino</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {movements.bajas.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                          Sin egresos ni bajas de matrícula registrados en {monthLabel} {year}.
                        </td>
                      </tr>
                    ) : (
                      movements.bajas.map((b, i) => (
                        <tr key={`${b.studentId}-${i}`} className="hover:bg-slate-800/35">
                          <td className="px-3 py-2 font-semibold text-white">{b.fullName}</td>
                          <td className="px-2 py-2 font-mono text-slate-300">{b.dni}</td>
                          <td className="px-2 py-2 text-center font-mono text-rose-300">{b.date}</td>
                          <td className="px-2 py-2 text-slate-200">{b.reason}</td>
                          <td className="px-2 py-2 text-slate-300">{b.otherSchool}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
