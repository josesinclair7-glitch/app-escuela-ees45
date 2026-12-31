"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const CODE_BADGE: Record<string, string> = {
  PRESENTE: "bg-emerald-500/20 border-emerald-400/50 text-emerald-200",
  AUSENTE: "bg-rose-500/25 border-rose-400/60 text-rose-200",
  JUST: "bg-cyan-500/20 border-cyan-400/50 text-cyan-200",
  TARDE: "bg-amber-500/20 border-amber-400/50 text-amber-200",
  RETIRO: "bg-orange-500/20 border-orange-400/50 text-orange-200",
  CONTRATURNO_EF: "bg-violet-500/20 border-violet-400/50 text-violet-200",
  SUSP: "bg-slate-700/60 border-slate-500 text-slate-200",
};

export default function AsistenciaFamiliasPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    fetch("/api/families/attendance", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setData(d))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">
        Cargando resumen de asistencia e inasistencias...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center text-slate-300">
        Esta sección es exclusiva para el perfil Familias.
      </div>
    );
  }

  if (!data.aicAccepted) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center space-y-4 border-sky-400/40">
        <span className="material-symbols-outlined text-sky-400 text-4xl">gavel</span>
        <h1 className="text-xl font-bold text-sky-200">Aceptación previa de los AIC</h1>
        <p className="text-sm text-slate-300 max-w-lg mx-auto">
          Antes de consultar el detalle de asistencia e inasistencias, debés descargar y aceptar los Acuerdos
          Institucionales de Convivencia (AIC) en el inicio del portal familiar.
        </p>
        <Link
          href="/familias"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 text-slate-950 font-bold text-sm"
        >
          Ir a Inicio Familias
        </Link>
      </div>
    );
  }

  const reports: any[] = data.reports ?? [];
  const rep = reports[selectedIdx] ?? reports[0];

  if (!rep) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">
        No hay estudiantes vinculados a esta cuenta familiar.
      </div>
    );
  }

  const barColor =
    rep.accumulatedAbsences >= 28
      ? "bg-rose-500"
      : rep.accumulatedAbsences >= 20
        ? "bg-orange-400"
        : rep.accumulatedAbsences >= 10
          ? "bg-amber-400"
          : "bg-emerald-400";

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <span className="text-xs font-mono text-sky-300">
            PORTAL DE FAMILIAS — CICLO LECTIVO {data.activeCycleYear}
          </span>
          <h1 className="text-2xl font-bold">Asistencia e Inasistencias</h1>
          <p className="text-sm text-slate-400">
            Resumen acumulado del ciclo lectivo, indicador respecto al tope anual de 28 faltas y desglose cronológico.
          </p>
        </div>

        <a
          href={`/api/families/attendance?studentId=${rep.student.studentId}&pdf=true`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-400 text-slate-950 font-bold text-xs hover:bg-sky-300 w-fit"
        >
          <span className="material-symbols-outlined text-base">picture_as_pdf</span>
          <span>Descargar Resumen PDF</span>
        </a>
      </div>

      {reports.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {reports.map((r, idx) => (
            <button
              key={r.student.studentId}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                idx === selectedIdx
                  ? "bg-sky-400 text-slate-950 border-sky-300"
                  : "bg-slate-900 border-slate-700 text-slate-300"
              }`}
            >
              {r.student.lastName}, {r.student.firstName} ({r.student.courseLabel})
            </button>
          ))}
        </div>
      )}

      {/* Indicador visual hacia el tope anual de 28 inasistencias */}
      <div className="glass-panel rounded-2xl p-5 border border-sky-400/35 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-white">
              {rep.student.lastName}, {rep.student.firstName}
            </h2>
            <p className="text-xs font-mono text-sky-300">
              {rep.student.courseLabel} · Legajo {rep.student.legajo} · DNI {rep.student.dni}
            </p>
          </div>
          <div className="text-right">
            <div className="text-3xl font-black font-mono text-white">
              {String(rep.accumulatedAbsences).replace(".", ",")}{" "}
              <span className="text-base font-normal text-slate-400">/ {rep.limitAnnual}</span>
            </div>
            <div className="text-[11px] text-slate-400">Tope anual institucional (Res. 1650/24)</div>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="w-full h-3.5 rounded-full bg-slate-900 border border-slate-700 overflow-hidden">
            <div className={`h-full transition-all ${barColor}`} style={{ width: `${rep.pctOfLimit}%` }} />
          </div>
          <div className="flex flex-wrap items-center justify-between text-xs text-slate-300">
            <span>
              Justificadas (JUST): <strong className="text-cyan-300">{rep.justifiedAbsences}</strong> · Injustificadas:{" "}
              <strong className="text-rose-300">{rep.unjustifiedAbsences}</strong>
            </span>
            <span className="font-mono font-bold">{rep.pctOfLimit}% del tope anual</span>
          </div>
        </div>

        {rep.exceeded28 && (
          <div className="rounded-xl bg-rose-950/60 border border-rose-400/50 p-3 text-xs text-rose-100">
            <strong>Atención (Tope de 28 faltas superado):</strong> Según la Resolución 1650/24, se habilita el
            seguimiento del <strong>75% de asistencia por asignatura</strong>. Las faltas marcadas como{" "}
            <strong>Justificadas (JUST)</strong> no perjudican el porcentaje por materia.
          </div>
        )}
      </div>

      {/* Tabla automática del 75% por asignatura cuando supera 28 faltas institucionales */}
      {rep.exceeded28 && (
        <div className="glass-panel rounded-2xl overflow-hidden border border-rose-400/40">
          <div className="px-4 py-3 bg-rose-950/40 border-b border-slate-800">
            <h2 className="text-sm font-bold text-rose-200">
              Porcentaje de Asistencia por Asignatura (Umbral 75% — Res. 1650/24)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="text-left px-4 py-2.5">Asignatura</th>
                  <th className="text-center px-3 py-2.5">Clases Dictadas</th>
                  <th className="text-center px-3 py-2.5">Presentes</th>
                  <th className="text-center px-3 py-2.5">JUST Válidas</th>
                  <th className="text-center px-3 py-2.5">% Asistencia</th>
                  <th className="text-center px-3 py-2.5">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {rep.subjectAttendance75.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-4 text-center text-slate-400">
                      Sin clases registradas por asignatura aún.
                    </td>
                  </tr>
                ) : (
                  rep.subjectAttendance75.map((s: any) => (
                    <tr key={s.courseSubjectId} className="hover:bg-slate-800/35">
                      <td className="px-4 py-2.5 font-semibold text-white">{s.subjectName}</td>
                      <td className="px-3 py-2.5 text-center font-mono">{s.totalClassesTaught}</td>
                      <td className="px-3 py-2.5 text-center font-mono text-emerald-300">{s.presentCount}</td>
                      <td className="px-3 py-2.5 text-center font-mono text-cyan-300">{s.justifiedCount}</td>
                      <td className="px-3 py-2.5 text-center font-mono font-bold">
                        {Number(s.subjectAttendancePct).toFixed(2).replace(".", ",")}%
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            s.meets75Rule
                              ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                              : "bg-rose-500/20 border-rose-400/50 text-rose-200"
                          }`}
                        >
                          {s.meets75Rule ? "CUMPLE (≥75%)" : "EN RIESGO (<75%)"}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Desglose cronológico por fecha */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold">Desglose Cronológico por Fecha ({rep.chronological.length} registros)</h2>
        </div>
        <div className="overflow-x-auto max-h-[520px]">
          <table className="w-full text-xs">
            <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px] sticky top-0">
              <tr>
                <th className="text-left px-4 py-2.5">Fecha</th>
                <th className="text-left px-3 py-2.5">Estado Registrado</th>
                <th className="text-center px-3 py-2.5">Cómputo</th>
                <th className="text-left px-3 py-2.5">Observaciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {rep.chronological.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                    Sin registros de asistencia cargados en este ciclo lectivo.
                  </td>
                </tr>
              ) : (
                rep.chronological.map((c: any, idx: number) => (
                  <tr key={`${c.date}-${c.code}-${idx}`} className="hover:bg-slate-800/35">
                    <td className="px-4 py-2.5 font-mono text-sky-300 whitespace-nowrap">{c.date}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                          CODE_BADGE[c.code] ?? "bg-slate-800 border-slate-700 text-slate-200"
                        }`}
                      >
                        {c.label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono font-bold">
                      {c.weight > 0 ? String(c.weight).replace(".", ",") : "0"}
                    </td>
                    <td className="px-3 py-2.5 text-slate-300">{c.observations || "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
