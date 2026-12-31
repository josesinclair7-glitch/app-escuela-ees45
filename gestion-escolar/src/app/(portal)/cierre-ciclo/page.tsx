"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const DECISION_LABELS: Record<string, string> = {
  promociona: "Promociona al año siguiente",
  permanece: "Permanece en el mismo año (0 aprobadas)",
  egresa: "Egresado Titulado (6° completo)",
  completa_carrera: "Egresado Completa Carrera (6° c/ adeudadas)",
};

export default function CierreCicloPage() {
  const [data, setData] = useState<any>(null);
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [overrides, setOverrides] = useState<Record<string, { decision: string; division?: string }>>({});
  const [courseFilter, setCourseFilter] = useState("");
  const [searchQ, setSearchQ] = useState("");

  const [showModal, setShowModal] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/cycles?preview=true", { cache: "no-store" });
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleExecuteClose(e: React.FormEvent) {
    e.preventDefault();
    if (!data?.active) return;
    if (confirmText.trim().toUpperCase() !== "CERRAR CICLO") {
      setMsg({ type: "err", text: 'Debe escribir exactamente "CERRAR CICLO" para continuar.' });
      return;
    }
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/cycles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromYear: data.active.year,
        toYear: data.nextYear,
        confirmationText: confirmText.trim().toUpperCase(),
        confirmationPassword: confirmPwd.trim(),
        overrides,
      }),
    });
    const out = await res.json();
    setBusy(false);
    if (!res.ok) {
      setMsg({ type: "err", text: out.error || "No se pudo cerrar el ciclo lectivo." });
      return;
    }
    setShowModal(false);
    setConfirmText("");
    setConfirmPwd("");
    setMsg({
      type: "ok",
      text: `Ciclo ${out.fromYear} cerrado y respaldado automáticamente → Ciclo ${out.toYear} activo (Promovidos: ${out.summary?.promoted ?? 0}, Permanecen: ${out.summary?.stayed ?? 0}, Egresado Titulado: ${out.summary?.graduated ?? 0}, Egresado Completa Carrera: ${out.summary?.completaCarrera ?? 0}).`,
    });
    load();
  }

  if (forbidden) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center border-rose-500/40 space-y-2">
        <span className="material-symbols-outlined text-rose-400 text-4xl">lock</span>
        <h1 className="text-xl font-bold text-rose-300">Sección Exclusiva de Conducción</h1>
        <p className="text-sm text-slate-300">
          El Cierre de Ciclo Lectivo solo puede ser consultado y ejecutado por el Equipo Directivo (Conducción).
        </p>
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">
        Cargando previsualización de Cierre de Ciclo Lectivo...
      </div>
    );
  }

  const items: any[] = data.preview?.items ?? [];
  const courses = [...new Set(items.map((i) => `${i.yearLevel}° ${i.divisionLetter}`))];
  const filtered = items.filter((i) => {
    if (courseFilter && `${i.yearLevel}° ${i.divisionLetter}` !== courseFilter) return false;
    const q = searchQ.trim().toLowerCase();
    if (!q) return true;
    return (
      `${i.lastName} ${i.firstName}`.toLowerCase().includes(q) ||
      String(i.dni ?? "").includes(q) ||
      String(i.legajo ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-mono text-rose-300">EXCLUSIVO CONDUCCIÓN — RES. CONJUNTA 1650/24</span>
          <h1 className="text-2xl font-bold">
            Cierre de Ciclo Lectivo {data.active?.year} → {data.nextYear}
          </h1>
          <p className="text-sm text-slate-400">
            Respaldo automático, archivo histórico inmutable, volcado a Libro Matriz, clasificación de Egresados y
            clonado de planta docente al nuevo ciclo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/archivo-historico"
            className="min-h-[44px] px-4 rounded-xl bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-bold text-xs flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[18px]">inventory_2</span>
            <span>Ciclo Lectivo Histórico y Backups (.JSON / .XLSX / .CSV / .PDF)</span>
          </Link>
          <button
            type="button"
            disabled={busy || data.active?.status === "cerrado"}
            onClick={() => setShowModal(true)}
            className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 text-slate-950 font-black text-xs cursor-pointer disabled:opacity-40"
          >
            Cerrar Ciclo Lectivo {data.active?.year}
          </button>
        </div>
      </div>

      {msg && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border ${
            msg.type === "err"
              ? "bg-rose-950/60 border-rose-400/50 text-rose-100"
              : "bg-emerald-950/60 border-emerald-400/50 text-emerald-100"
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Resumen numérico */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-[11px] uppercase text-slate-400">Matrícula Activa</div>
          <div className="text-2xl font-black font-mono text-white mt-1">{data.preview?.total ?? 0}</div>
        </div>
        <div className="glass-panel rounded-2xl p-4 border border-emerald-400/35">
          <div className="text-[11px] uppercase text-emerald-300">Promocionan (1°–5°)</div>
          <div className="text-2xl font-black font-mono text-emerald-300 mt-1">{data.preview?.promocionan ?? 0}</div>
        </div>
        <div className="glass-panel rounded-2xl p-4 border border-amber-400/35">
          <div className="text-[11px] uppercase text-amber-300">Permanecen (0 aprob.)</div>
          <div className="text-2xl font-black font-mono text-amber-300 mt-1">{data.preview?.permanecen ?? 0}</div>
        </div>
        <div className="glass-panel rounded-2xl p-4 border border-cyan-400/35">
          <div className="text-[11px] uppercase text-cyan-300">Egresado Titulado</div>
          <div className="text-2xl font-black font-mono text-cyan-300 mt-1">{data.preview?.egresan ?? 0}</div>
        </div>
        <div className="glass-panel rounded-2xl p-4 border border-violet-400/35">
          <div className="text-[11px] uppercase text-violet-300">Egresado Completa Carrera</div>
          <div className="text-2xl font-black font-mono text-violet-300 mt-1">{data.preview?.completaCarrera ?? 0}</div>
        </div>
      </div>

      {/* Filtros */}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCourseFilter("")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
              !courseFilter ? "bg-cyan-400 text-slate-950 border-cyan-300" : "bg-slate-900 border-slate-700 text-slate-300"
            }`}
          >
            Todos ({items.length})
          </button>
          {courses.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCourseFilter(c)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                courseFilter === c
                  ? "bg-cyan-400 text-slate-950 border-cyan-300"
                  : "bg-slate-900 border-slate-700 text-slate-300"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={searchQ}
          onChange={(e) => setSearchQ(e.target.value)}
          placeholder="Buscar estudiante, DNI o legajo..."
          className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs w-64"
        />
      </div>

      {/* Tabla de decisiones por estudiante */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="overflow-x-auto max-h-[540px]">
          <table className="w-full text-xs">
            <thead className="bg-slate-900/90 text-slate-400 uppercase text-[10px] sticky top-0">
              <tr>
                <th className="text-left px-4 py-2.5">Curso</th>
                <th className="text-left px-3 py-2.5">Legajo</th>
                <th className="text-left px-3 py-2.5">Estudiante</th>
                <th className="text-center px-3 py-2.5">Aprob. Ciclo</th>
                <th className="text-center px-3 py-2.5">Pendientes</th>
                <th className="text-left px-3 py-2.5">Decisión al Cierre</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filtered.map((item) => {
                const dec = overrides[item.studentId]?.decision ?? item.defaultDecision;
                return (
                  <tr key={item.studentId} className="hover:bg-slate-800/35">
                    <td className="px-4 py-2 font-mono text-cyan-300">
                      {item.yearLevel}° {item.divisionLetter}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-400">{item.legajo}</td>
                    <td className="px-3 py-2 font-semibold text-white">
                      {item.lastName}, {item.firstName}
                    </td>
                    <td className="px-3 py-2 text-center font-mono text-emerald-300 font-bold">
                      {item.approvedInCycle}
                    </td>
                    <td className="px-3 py-2 text-center font-mono text-amber-300">{item.pendingCount}</td>
                    <td className="px-3 py-2">
                      <select
                        value={dec}
                        onChange={(e) =>
                          setOverrides((prev) => ({
                            ...prev,
                            [item.studentId]: { ...prev[item.studentId], decision: e.target.value },
                          }))
                        }
                        className="min-h-[34px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 text-xs"
                      >
                        {item.yearLevel < 6 ? (
                          <>
                            <option value="promociona">{DECISION_LABELS.promociona}</option>
                            <option value="permanece">{DECISION_LABELS.permanece}</option>
                          </>
                        ) : (
                          <>
                            <option value="egresa">{DECISION_LABELS.egresa}</option>
                            <option value="completa_carrera">{DECISION_LABELS.completa_carrera}</option>
                          </>
                        )}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal de doble confirmación */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleExecuteClose}
            className="glass-panel rounded-2xl border-2 border-rose-500/60 max-w-lg w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="space-y-2">
              <span className="text-[11px] font-mono text-rose-300 font-bold">
                DOBLE CONFIRMACIÓN + SNAPSHOT HISTÓRICO MULTIFORMATO
              </span>
              <h3 className="text-lg font-bold text-white">
                Confirmar Cierre del Ciclo Lectivo {data.active?.year}
              </h3>
              <div className="rounded-xl bg-amber-950/60 border border-amber-400/50 p-3 text-xs text-amber-100 space-y-1">
                <p className="font-bold text-amber-200">
                  Aviso importante: se generará automáticamente el Backup Completo del Ciclo {data.active?.year} antes
                  de preparar el año {data.nextYear}:
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-200">
                  <li>Calificaciones de cursada, intensificación, actas volantes y mesas Completa Carrera.</li>
                  <li>Asistencia diaria/por materia de estudiantes e inasistencias docentes.</li>
                  <li>Derivaciones, fichas PPI, intervenciones del EOE y comunicados.</li>
                  <li>Disponible luego en <strong>Ciclo Lectivo Histórico</strong> para descargar en .JSON, .XLSX, .CSV y .PDF.</li>
                </ul>
              </div>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-300 font-semibold">
                  1. Escriba manualmente <span className="font-mono text-rose-300">CERRAR CICLO</span> *
                </label>
                <input
                  required
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="CERRAR CICLO"
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-rose-400/50 px-3 font-mono font-bold uppercase"
                />
              </div>
              <div>
                <label className="text-slate-300 font-semibold">2. Ingrese su contraseña directiva *</label>
                <input
                  required
                  type="password"
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  placeholder="Contraseña de confirmación"
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy || confirmText.trim().toUpperCase() !== "CERRAR CICLO"}
                className="px-4 py-2 rounded-xl bg-rose-500 text-white font-bold text-xs cursor-pointer disabled:opacity-40"
              >
                {busy ? "Ejecutando cierre..." : "Confirmar Cierre de Ciclo"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
