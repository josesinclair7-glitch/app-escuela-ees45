"use client";

import { useEffect, useMemo, useState } from "react";

function buildRecentWeeksList(count = 16): { monday: string; friday: string; label: string }[] {
  const now = new Date();
  const base = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dow = base.getUTCDay();
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  const currentMon = new Date(base);
  currentMon.setUTCDate(base.getUTCDate() + diffToMon);

  const list: { monday: string; friday: string; label: string }[] = [];
  for (let i = 0; i < count; i++) {
    const mon = new Date(currentMon);
    mon.setUTCDate(currentMon.getUTCDate() - i * 7);
    const fri = new Date(mon);
    fri.setUTCDate(mon.getUTCDate() + 4);
    const mIso = mon.toISOString().slice(0, 10);
    const fIso = fri.toISOString().slice(0, 10);
    const prefix = i === 0 ? "Semana actual" : i === 1 ? "Semana anterior" : `Hace ${i} semanas`;
    list.push({
      monday: mIso,
      friday: fIso,
      label: `${prefix}: ${mIso} al ${fIso}`,
    });
  }
  return list;
}

export default function AsistenciaDocentePage() {
  const recentWeeks = useMemo(() => buildRecentWeeksList(16), []);
  const [date, setDate] = useState(recentWeeks[0]?.monday ?? new Date().toISOString().slice(0, 10));
  const [shift, setShift] = useState("");
  const [scope, setScope] = useState<"semana" | "dia">("semana");
  const [statusFilter, setStatusFilter] = useState<"" | "presente" | "ausente">("");
  const [records, setRecords] = useState<any[]>([]);
  const [weekBounds, setWeekBounds] = useState<{ monday: string; friday: string }>({ monday: "", friday: "" });
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({ date, scope });
    if (shift) params.set("shift", shift);
    fetch(`/api/attendance/staff?${params.toString()}`)
      .then(async (r) => {
        if (r.status === 403) {
          setForbidden(true);
          setLoading(false);
          return;
        }
        const d = r.ok ? await r.json() : null;
        if (d) {
          setRecords(d.records ?? []);
          setWeekBounds({ monday: d.monday ?? "", friday: d.friday ?? "" });
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [date, shift, scope]);

  if (forbidden) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center border-rose-500/40 space-y-2">
        <span className="material-symbols-outlined text-rose-400 text-4xl">lock</span>
        <h1 className="text-xl font-bold text-rose-300">Sección Exclusiva para Conducción</h1>
        <p className="text-sm text-slate-300">
          El historial consolidado de asistencia del personal docente está reservado exclusivamente para el rol Conducción.
          Preceptoría informa los presentes y ausentes desde el bloque horario de Asistencia.
        </p>
      </div>
    );
  }

  const filtered = statusFilter ? records.filter((r) => r.status === statusFilter) : records;
  const presCount = records.filter((r) => r.status === "presente").length;
  const ausCount = records.filter((r) => r.status === "ausente").length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Historial de Asistencia del Personal Docente (Conducción)</h1>
          <p className="text-sm text-slate-400">
            El Informe Semanal PDF incluye únicamente a los docentes con ausencias en la semana seleccionada (actual o anteriores).
          </p>
        </div>
        <a
          href={`/api/reports?type=asistencia-docente-semanal&date=${date}`}
          className="min-h-[42px] px-4 rounded-xl bg-teal-400 text-slate-950 font-bold text-xs flex items-center gap-2 self-start shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
          <span>
            Informe Semanal PDF (Solo Ausentes{weekBounds.monday ? `: ${weekBounds.monday} a ${weekBounds.friday}` : ""})
          </span>
        </a>
      </div>

      {/* Selector de semanas anteriores / actual + filtros */}
      <div className="glass-panel rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <label className="text-xs font-bold uppercase text-teal-300">Semana a consultar / descargar:</label>
            <select
              value={recentWeeks.some((w) => w.monday === weekBounds.monday) ? weekBounds.monday : ""}
              onChange={(e) => {
                if (e.target.value) {
                  setScope("semana");
                  setDate(e.target.value);
                }
              }}
              className="min-h-[40px] rounded-xl bg-slate-900 border border-teal-400/50 px-3 text-xs font-semibold text-teal-100 min-w-[260px]"
            >
              <option value="" disabled>
                Semana personalizada ({weekBounds.monday} al {weekBounds.friday})
              </option>
              {recentWeeks.map((w) => (
                <option key={w.monday} value={w.monday}>
                  {w.label}
                </option>
              ))}
            </select>

            <span className="text-xs text-slate-400">o elegir fecha exacta:</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
            />
          </div>

          <div className="flex items-center gap-2.5 text-xs font-mono">
            <span className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-300">
              Presentes: <strong>{presCount}</strong>
            </span>
            <span className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-300">
              Ausentes: <strong>{ausCount}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-800/70">
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as "semana" | "dia")}
            className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
          >
            <option value="semana">
              Ver semana completa {weekBounds.monday ? `(${weekBounds.monday} al ${weekBounds.friday})` : ""}
            </option>
            <option value="dia">Ver solo el día ({date})</option>
          </select>
          <select
            value={shift}
            onChange={(e) => setShift(e.target.value)}
            className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
          >
            <option value="">Ambos Turnos</option>
            <option value="MAÑANA">Turno Mañana</option>
            <option value="TARDE">Turno Tarde</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
          >
            <option value="">Todos los estados en pantalla</option>
            <option value="ausente">Solo Ausentes</option>
            <option value="presente">Solo Presentes</option>
          </select>
        </div>
      </div>

      {/* Tabla histórica */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-900/80 text-xs uppercase text-slate-400">
              <tr>
                <th className="text-left px-4 py-3">Fecha</th>
                <th className="text-left px-4 py-3">Turno</th>
                <th className="text-left px-4 py-3">Curso</th>
                <th className="text-left px-4 py-3">Horario</th>
                <th className="text-left px-4 py-3">Materia</th>
                <th className="text-left px-4 py-3">Docente</th>
                <th className="text-center px-4 py-3">Estado</th>
                <th className="text-left px-4 py-3">Informado por</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    Consultando historial de asistencia docente...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    No hay registros horarios informados por Preceptoría en el período seleccionado.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono text-xs">{r.date}</td>
                    <td className="px-4 py-2.5 text-xs">{r.shift}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-cyan-300">
                      {r.yearLevel}° {r.divisionLetter}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-300">{r.horario}</td>
                    <td className="px-4 py-2.5 font-medium">{r.subjectName}</td>
                    <td className="px-4 py-2.5">
                      {r.staffLastName ? `${r.staffLastName}, ${r.staffFirstName ?? ""}` : "Sin designar"}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase border ${
                          r.status === "ausente"
                            ? "bg-rose-500/20 border-rose-400/50 text-rose-200"
                            : "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-400">{r.recordedByName ?? "Preceptoría"}</td>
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
