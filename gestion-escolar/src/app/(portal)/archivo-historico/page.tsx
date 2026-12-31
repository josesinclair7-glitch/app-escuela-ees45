"use client";

import { useEffect, useState } from "react";

export default function ArchivoHistoricoPage() {
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const [canDownload, setCanDownload] = useState(false);
  const [availableYears, setAvailableYears] = useState<number[]>([]);
  const [allCycles, setAllCycles] = useState<any[]>([]);
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [snapshot, setSnapshot] = useState<any>(null);
  const [tab, setTab] = useState<"calificaciones" | "asistencia" | "actas" | "completa_carrera" | "eoe" | "auditoria">(
    "calificaciones",
  );
  const [searchQ, setSearchQ] = useState("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [generating, setGenerating] = useState(false);

  // Modal de edición auditada de registro histórico (exclusivo Conducción)
  const [editingRow, setEditingRow] = useState<any | null>(null);
  const [editFinalGrade, setEditFinalGrade] = useState("");
  const [editObs, setEditObs] = useState("");
  const [editNote, setEditNote] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  async function loadSnapshot(targetYear?: number | null) {
    setLoading(true);
    try {
      const qs = targetYear ? `?year=${targetYear}` : "";
      const res = await fetch(`/api/historical-backups${qs}`, { cache: "no-store" });
      if (!res.ok) return;
      const d = await res.json();
      setRole(d.role ?? "");
      setCanEdit(Boolean(d.canEdit));
      setCanDownload(Boolean(d.canDownloadMultiformat));
      setAvailableYears(d.availableYears ?? []);
      setAllCycles(d.allCycles ?? []);
      setSelectedYear(d.selectedYear ?? null);
      setSnapshot(d.snapshot ?? null);
      if (d.role === "eoe") setTab("eoe");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSnapshot(null);
  }, []);

  async function handleGenerateSnapshotForYear(yr: number) {
    setGenerating(true);
    setMsg(null);
    const res = await fetch("/api/historical-backups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ year: yr }),
    });
    const d = await res.json();
    setGenerating(false);
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo generar el snapshot." });
      return;
    }
    setMsg({
      type: "ok",
      text: `Respaldo completo del Ciclo Lectivo ${yr} generado y guardado en base de datos.`,
    });
    await loadSnapshot(yr);
  }

  async function handleSaveHistoricalEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRow || !selectedYear) return;
    setSavingEdit(true);
    setMsg(null);
    const res = await fetch("/api/historical-backups", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        year: selectedYear,
        gradeRowId: editingRow.id,
        finalGrade: editFinalGrade,
        obsC2: editObs,
        editNote,
      }),
    });
    const d = await res.json();
    setSavingEdit(false);
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo guardar la rectificación histórica." });
      return;
    }
    setEditingRow(null);
    setMsg({
      type: "ok",
      text: `Modificación histórica guardada con registro de auditoría (${d.auditEntry?.editedByEmail} · ${new Date(d.auditEntry?.editedAt).toLocaleString("es-AR")}).`,
    });
    await loadSnapshot(selectedYear);
  }

  const snapData = snapshot?.data ?? {};
  const q = searchQ.trim().toLowerCase();

  return (
    <div className="space-y-5">
      {/* Cabecera y Selector "Ciclo Lectivo Histórico" */}
      <div className="glass-panel rounded-2xl p-5 border border-cyan-400/40 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-[11px] font-bold uppercase">
              Archivo Histórico Institucional · Separado del Ciclo Activo
            </span>
            {!canEdit && (
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[11px] font-bold">
                Modo Solo Consulta ({role.toUpperCase()})
              </span>
            )}
          </div>
          <h1 className="text-2xl font-bold text-white">Ciclo Lectivo Histórico y Respaldos Multiformato</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Consulta aislada de ciclos cerrados y descargas de respaldo en JSON, Excel (.XLSX), CSV y Compendio PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="text-xs font-bold text-cyan-200">Ciclo Lectivo Histórico:</label>
          <select
            value={selectedYear ?? ""}
            onChange={(e) => {
              const yr = Number(e.target.value);
              if (yr) void loadSnapshot(yr);
            }}
            className="min-h-[40px] rounded-xl bg-slate-900 border border-cyan-400/50 px-3 text-sm font-bold text-white"
          >
            {availableYears.length === 0 ? (
              <option value="">Sin ciclos cerrados aún</option>
            ) : (
              availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  Ciclo Lectivo {yr}
                </option>
              ))
            )}
          </select>

          {canEdit && allCycles[0]?.year && (
            <button
              type="button"
              disabled={generating}
              onClick={() => handleGenerateSnapshotForYear(selectedYear || allCycles[0].year)}
              className="min-h-[40px] px-4 rounded-xl bg-cyan-500/20 border border-cyan-400/50 text-cyan-100 text-xs font-bold cursor-pointer hover:bg-cyan-500/30 disabled:opacity-50"
            >
              {generating
                ? "Generando snapshot..."
                : `Generar / Actualizar Respaldo ${selectedYear || allCycles[0].year}`}
            </button>
          )}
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

      {/* Bloque 6.3: Botones de descarga Multiformato (Exclusivo Conducción) */}
      {canDownload && selectedYear && snapshot && (
        <div className="glass-panel rounded-2xl p-4 border border-emerald-400/40 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-emerald-200">
              Descargar Backup Completo — Ciclo Lectivo {selectedYear}
            </h2>
            <p className="text-xs text-slate-400">
              Incluye Calificaciones, Asistencia estudiantil y docente, Actas Volantes, Completa Carrera y EOE/PPI.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/historical-backups?year=${selectedYear}&format=json`}
              className="min-h-[38px] px-3.5 rounded-xl bg-slate-800 border border-cyan-400/50 text-cyan-200 font-bold text-xs flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[17px]">data_object</span>
              <span>.JSON (Integral)</span>
            </a>
            <a
              href={`/api/historical-backups?year=${selectedYear}&format=xlsx`}
              className="min-h-[38px] px-3.5 rounded-xl bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[17px]">table_view</span>
              <span>.XLSX (5 Hojas)</span>
            </a>
            <a
              href={`/api/historical-backups?year=${selectedYear}&format=csv`}
              className="min-h-[38px] px-3.5 rounded-xl bg-teal-500/25 border border-teal-400/50 text-teal-100 font-bold text-xs flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[17px]">csv</span>
              <span>.CSV</span>
            </a>
            <a
              href={`/api/historical-backups?year=${selectedYear}&format=pdf`}
              className="min-h-[38px] px-3.5 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[17px]">picture_as_pdf</span>
              <span>.PDF (Compendio EES 45)</span>
            </a>
          </div>
        </div>
      )}

      {loading ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">
          Cargando archivo histórico...
        </div>
      ) : !snapshot ? (
        <div className="glass-panel rounded-2xl p-8 text-center space-y-3">
          <p className="text-sm text-slate-300">
            Todavía no hay ciclos lectivos cerrados con snapshot histórico registrado.
          </p>
          {canEdit && allCycles[0]?.year && (
            <p className="text-xs text-slate-400">
              El snapshot se genera automáticamente al ejecutar el <strong>Cierre de Ciclo Lectivo</strong>, o podés
              generar un respaldo preventivo del ciclo {allCycles[0].year} con el botón superior.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Pestañas según área del rol */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {role !== "eoe" && (
                <button
                  type="button"
                  onClick={() => setTab("calificaciones")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    tab === "calificaciones"
                      ? "bg-blue-400 text-slate-950 border-blue-300"
                      : "bg-slate-900 border-slate-700 text-slate-300"
                  }`}
                >
                  Calificaciones ({snapData.calificaciones?.length ?? 0})
                </button>
              )}
              {role !== "docente" && (
                <button
                  type="button"
                  onClick={() => setTab("asistencia")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    tab === "asistencia"
                      ? "bg-cyan-400 text-slate-950 border-cyan-300"
                      : "bg-slate-900 border-slate-700 text-slate-300"
                  }`}
                >
                  Asistencia ({snapData.asistenciaEstudiantes?.length ?? 0})
                </button>
              )}
              {role !== "eoe" && (
                <button
                  type="button"
                  onClick={() => setTab("actas")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    tab === "actas"
                      ? "bg-violet-400 text-slate-950 border-violet-300"
                      : "bg-slate-900 border-slate-700 text-slate-300"
                  }`}
                >
                  Actas Volantes ({snapData.actasVolantes?.length ?? 0})
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setTab("completa_carrera")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    tab === "completa_carrera"
                      ? "bg-amber-400 text-slate-950 border-amber-300"
                      : "bg-slate-900 border-slate-700 text-slate-300"
                  }`}
                >
                  Completa Carrera ({snapData.completaCarrera?.length ?? 0})
                </button>
              )}
              {(role === "conduccion" || role === "eoe" || role === "preceptor") && (
                <button
                  type="button"
                  onClick={() => setTab("eoe")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    tab === "eoe"
                      ? "bg-rose-400 text-slate-950 border-rose-300"
                      : "bg-slate-900 border-slate-700 text-slate-300"
                  }`}
                >
                  EOE y PPI ({(snapData.eoe?.ppi?.length ?? 0) + (snapData.eoe?.derivaciones?.length ?? 0)})
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setTab("auditoria")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    tab === "auditoria"
                      ? "bg-emerald-400 text-slate-950 border-emerald-300"
                      : "bg-slate-900 border-slate-700 text-slate-300"
                  }`}
                >
                  Historial de Ediciones ({(snapshot.editHistory ?? []).length})
                </button>
              )}
            </div>

            <input
              type="search"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Filtrar por estudiante, DNI, curso o materia..."
              className="min-h-[36px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs w-64"
            />
          </div>

          {tab === "calificaciones" && (
            <div className="glass-panel rounded-2xl overflow-hidden">
              <div className="overflow-x-auto max-h-[520px]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-900/90 text-slate-400 uppercase text-[10px] sticky top-0">
                    <tr>
                      <th className="text-left px-3 py-2.5">Curso</th>
                      <th className="text-left px-3 py-2.5">Materia</th>
                      <th className="text-left px-3 py-2.5">Estudiante / DNI</th>
                      <th className="text-center px-2 py-2.5">1°C</th>
                      <th className="text-center px-2 py-2.5">2°C</th>
                      <th className="text-center px-2 py-2.5">Dic</th>
                      <th className="text-center px-2 py-2.5">Feb</th>
                      <th className="text-center px-2 py-2.5">Final</th>
                      {canEdit && <th className="text-center px-2 py-2.5">Acción</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {(snapData.calificaciones ?? [])
                      .filter(
                        (c: any) =>
                          !q ||
                          c.studentName.toLowerCase().includes(q) ||
                          c.dni.includes(q) ||
                          c.subjectName.toLowerCase().includes(q) ||
                          c.course.toLowerCase().includes(q),
                      )
                      .slice(0, 300)
                      .map((c: any) => (
                        <tr key={c.id} className="hover:bg-slate-800/35">
                          <td className="px-3 py-2 font-mono text-cyan-300">{c.course}</td>
                          <td className="px-3 py-2 font-semibold text-white">{c.subjectName}</td>
                          <td className="px-3 py-2">
                            <div className="text-white">{c.studentName}</div>
                            <div className="text-[10px] font-mono text-slate-400">DNI {c.dni}</div>
                          </td>
                          <td className="px-2 py-2 text-center font-mono">{c.c1Close ?? "—"}</td>
                          <td className="px-2 py-2 text-center font-mono">{c.c2Close ?? "—"}</td>
                          <td className="px-2 py-2 text-center font-mono">{c.intensifDic ?? "—"}</td>
                          <td className="px-2 py-2 text-center font-mono">{c.intensifFeb ?? "—"}</td>
                          <td className="px-2 py-2 text-center font-mono font-bold text-emerald-300">
                            {c.finalGrade ?? "—"}
                          </td>
                          {canEdit && (
                            <td className="px-2 py-2 text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRow(c);
                                  setEditFinalGrade(c.finalGrade ?? "");
                                  setEditObs(c.obsC2 ?? "");
                                  setEditNote("");
                                }}
                                className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[11px] font-bold cursor-pointer"
                              >
                                Editar
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "asistencia" && (
            <div className="glass-panel rounded-2xl overflow-hidden">
              <div className="overflow-x-auto max-h-[520px]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-900/90 text-slate-400 uppercase text-[10px] sticky top-0">
                    <tr>
                      <th className="text-left px-3 py-2.5">Curso</th>
                      <th className="text-left px-3 py-2.5">Estudiante / DNI</th>
                      <th className="text-center px-2 py-2.5">Presentes</th>
                      <th className="text-center px-2 py-2.5">Tardes</th>
                      <th className="text-center px-2 py-2.5">Aus. Injust.</th>
                      <th className="text-center px-2 py-2.5">Aus. Just.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {(snapData.asistenciaEstudiantes ?? [])
                      .filter(
                        (a: any) =>
                          !q ||
                          a.studentName.toLowerCase().includes(q) ||
                          a.dni.includes(q) ||
                          a.course.toLowerCase().includes(q),
                      )
                      .map((a: any) => (
                        <tr key={a.studentId}>
                          <td className="px-3 py-2 font-mono text-cyan-300">{a.course}</td>
                          <td className="px-3 py-2 font-semibold text-white">
                            {a.studentName} <span className="font-mono text-slate-400">(DNI {a.dni})</span>
                          </td>
                          <td className="px-2 py-2 text-center font-mono text-emerald-300">{a.presentes}</td>
                          <td className="px-2 py-2 text-center font-mono text-amber-200">{a.tardes}</td>
                          <td className="px-2 py-2 text-center font-mono text-rose-300">{a.ausentesInjustificados}</td>
                          <td className="px-2 py-2 text-center font-mono text-cyan-200">{a.ausentesJustificados}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "actas" && (
            <div className="glass-panel rounded-2xl overflow-hidden">
              <div className="overflow-x-auto max-h-[520px]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-900/90 text-slate-400 uppercase text-[10px] sticky top-0">
                    <tr>
                      <th className="text-left px-3 py-2.5">Acta</th>
                      <th className="text-left px-3 py-2.5">Materia</th>
                      <th className="text-left px-3 py-2.5">Fecha</th>
                      <th className="text-left px-3 py-2.5">Estudiante</th>
                      <th className="text-center px-2 py-2.5">Final</th>
                      <th className="text-center px-2 py-2.5">Condición</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {(snapData.actasVolantes ?? [])
                      .filter(
                        (ac: any) =>
                          !q ||
                          ac.studentName.toLowerCase().includes(q) ||
                          ac.subjectName.toLowerCase().includes(q) ||
                          String(ac.actaCode ?? "").toLowerCase().includes(q),
                      )
                      .map((ac: any) => (
                        <tr key={ac.entryId}>
                          <td className="px-3 py-2 font-mono text-violet-300">{ac.actaCode ?? `${ac.yearLevel}°`}</td>
                          <td className="px-3 py-2 text-white">
                            {ac.subjectName} ({ac.yearLevel}°)
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-300">{ac.examDate}</td>
                          <td className="px-3 py-2 text-white">
                            {ac.studentName} (DNI {ac.dni})
                          </td>
                          <td className="px-2 py-2 text-center font-mono font-bold">{ac.finalGrade ?? "—"}</td>
                          <td className="px-2 py-2 text-center font-mono text-cyan-300">{ac.condition}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "completa_carrera" && canEdit && (
            <div className="glass-panel rounded-2xl p-4 space-y-2 text-xs">
              {(snapData.completaCarrera ?? []).length === 0 ? (
                <p className="text-slate-400">Sin registros de Mesas Completa Carrera en este snapshot.</p>
              ) : (
                (snapData.completaCarrera ?? []).map((m: any) => (
                  <div
                    key={m.requestCode}
                    className="rounded-xl bg-slate-900/80 border border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <strong className="font-mono text-amber-200">{m.requestCode}</strong> ·{" "}
                      <strong className="text-white">{m.fullName}</strong> (DNI {m.dni}) — {m.subjectsSummary}
                    </div>
                    <span className="font-mono text-cyan-300 uppercase">{m.status}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "eoe" && (
            <div className="glass-panel rounded-2xl p-4 space-y-4 text-xs">
              <div>
                <h3 className="font-bold text-rose-200 mb-2">
                  Estudiantes PPI / Inclusión ({snapData.eoe?.ppi?.length ?? 0})
                </h3>
                <div className="space-y-1.5">
                  {(snapData.eoe?.ppi ?? []).map((p: any) => (
                    <div
                      key={p.studentId}
                      className="rounded-lg bg-slate-900/75 border border-slate-800 px-3 py-2 flex flex-wrap justify-between gap-2"
                    >
                      <span>
                        <strong className="text-white">{p.studentName}</strong> (DNI {p.dni}) ·{" "}
                        <span className="text-amber-200 font-bold">{p.classification}</span>
                      </span>
                      <span className="text-slate-400">
                        Integradora: {p.integratorTeacherName || "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              {role !== "preceptor" && (
                <div>
                  <h3 className="font-bold text-amber-200 mb-2">
                    Derivaciones e Intervenciones EOE ({(snapData.eoe?.derivaciones?.length ?? 0) + (snapData.eoe?.intervenciones?.length ?? 0)})
                  </h3>
                  <div className="space-y-1.5">
                    {(snapData.eoe?.derivaciones ?? []).map((d: any) => (
                      <div key={d.id} className="rounded-lg bg-slate-900/65 border border-slate-800 px-3 py-2">
                        <strong className="text-white">{d.studentName}</strong> ({d.date}) — {d.reason} [{d.status}]
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "auditoria" && canEdit && (
            <div className="glass-panel rounded-2xl p-4 space-y-2 text-xs">
              {(snapshot.editHistory ?? []).length === 0 ? (
                <p className="text-slate-400">Sin modificaciones históricas posteriores al cierre.</p>
              ) : (
                (snapshot.editHistory ?? []).map((eh: any, idx: number) => (
                  <div
                    key={idx}
                    className="rounded-xl bg-slate-900/80 border border-emerald-400/35 px-3.5 py-2.5 space-y-0.5"
                  >
                    <div className="flex flex-wrap justify-between gap-2">
                      <strong className="text-emerald-300">
                        {eh.editedByName} ({eh.editedByEmail})
                      </strong>
                      <span className="font-mono text-slate-400">
                        {new Date(eh.editedAt).toLocaleString("es-AR")}
                      </span>
                    </div>
                    <p className="text-white">{eh.summary}</p>
                    <p className="text-slate-400">Motivo: {eh.reason}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal edición histórica auditada (Exclusivo Conducción) */}
      {editingRow && canEdit && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveHistoricalEdit}
            className="glass-panel rounded-2xl max-w-md w-full p-6 border border-amber-400/60 space-y-4 text-xs"
          >
            <div>
              <h3 className="text-base font-bold text-white">Editar Registro Histórico (Auditado)</h3>
              <p className="text-slate-300 mt-0.5">
                {editingRow.studentName} · <strong>{editingRow.subjectName}</strong> ({editingRow.course})
              </p>
              <p className="text-[11px] text-amber-200 mt-1">
                Quedará registrado tu usuario y fecha/hora exacta de esta rectificación histórica.
              </p>
            </div>
            <div>
              <label className="text-slate-400">Calificación Final</label>
              <input
                value={editFinalGrade}
                onChange={(e) => setEditFinalGrade(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
              />
            </div>
            <div>
              <label className="text-slate-400">Observación</label>
              <input
                value={editObs}
                onChange={(e) => setEditObs(e.target.value)}
                className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
              />
            </div>
            <div>
              <label className="text-slate-400">Motivo de rectificación histórica *</label>
              <input
                required
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Ej.: Acta rectificatoria / Equivalencia..."
                className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="min-h-[38px] px-4 rounded-xl bg-slate-800 font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="min-h-[38px] px-5 rounded-xl bg-amber-400 text-slate-950 font-extrabold cursor-pointer disabled:opacity-50"
              >
                {savingEdit ? "Guardando..." : "Guardar Rectificación"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
