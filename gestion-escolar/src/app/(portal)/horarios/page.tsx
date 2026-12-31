"use client";

import { useEffect, useMemo, useState } from "react";

const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"];

function normalizeDay(raw: string): string {
  const u = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (u.startsWith("lun")) return "Lunes";
  if (u.startsWith("mar")) return "Martes";
  if (u.startsWith("mie")) return "Miércoles";
  if (u.startsWith("jue")) return "Jueves";
  if (u.startsWith("vie")) return "Viernes";
  return raw;
}

export default function HorariosInstitucionalesPage() {
  const [forbidden, setForbidden] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [sections, setSections] = useState<any[]>([]);
  const [shiftFilter, setShiftFilter] = useState<"TODOS" | "MAÑANA" | "TARDE">("TODOS");
  const [selectedSectionId, setSelectedSectionId] = useState("");
  const [items, setItems] = useState<any[]>([]);
  const [weeklyStatuses, setWeeklyStatuses] = useState<Record<string, "presente" | "ausente">>({});
  const [currentWeek, setCurrentWeek] = useState<{ mondayIso: string; fridayIso: string } | null>(null);
  const [allStaff, setAllStaff] = useState<any[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  // Modal de edición (exclusivo Conducción)
  const [editItem, setEditItem] = useState<any | null>(null);
  const [editStaffId, setEditStaffId] = useState("");
  const [editSlots, setEditSlots] = useState<{ dia: string; horario: string; turno: string }[]>([]);
  const [saving, setSaving] = useState(false);

  async function load(secId?: string) {
    const url = secId ? `/api/horarios?sectionId=${secId}` : "/api/horarios";
    const res = await fetch(url, { cache: "no-store" });
    if (res.status === 403) {
      setForbidden(true);
      return;
    }
    if (!res.ok) return;
    const d = await res.json();
    setSections(d.sections ?? []);
    setItems(d.items ?? []);
    setWeeklyStatuses(d.weeklyStatuses ?? {});
    setCurrentWeek(d.currentWeek ?? null);
    setAllStaff(d.staff ?? []);
    setCanEdit(Boolean(d.canEdit));
    if (!secId && d.selectedSectionId) {
      setSelectedSectionId(d.selectedSectionId);
    }
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (selectedSectionId) load(selectedSectionId);
  }, [selectedSectionId]);

  const visibleSections = useMemo(() => {
    if (shiftFilter === "TODOS") return sections;
    return sections.filter((s) => s.shift === shiftFilter);
  }, [sections, shiftFilter]);

  const activeSection = sections.find((s) => s.id === selectedSectionId);

  // Agrupar bloques horarios para la grilla semanal (Lunes a Viernes) con estado del semáforo de la semana en curso
  const { timeRows, contraByDay } = useMemo(() => {
    const timeSet = new Set<string>();
    const contra: Record<
      string,
      {
        courseSubjectId: string;
        subjectName: string;
        code: string | null;
        teacher: string;
        horario: string;
        weekStatus: "presente" | "ausente" | null;
      }[]
    > = {
      Lunes: [],
      Martes: [],
      Miércoles: [],
      Jueves: [],
      Viernes: [],
    };
    const grid = new Map<
      string,
      {
        courseSubjectId: string;
        subjectName: string;
        code: string | null;
        teacher: string;
        weekStatus: "presente" | "ausente" | null;
      }[]
    >();

    for (const item of items) {
      const slots: any[] = Array.isArray(item.schedule) ? item.schedule : [];
      for (const sl of slots) {
        const dia = normalizeDay(sl.dia ?? "");
        if (!DAYS.includes(dia)) continue;
        const horario = String(sl.horario ?? "").trim() || "Sin horario";
        const isContra =
          (activeSection?.shift && sl.turno && sl.turno !== activeSection.shift) ||
          horario.toLowerCase().includes("contraturno");

        const exactKey = `${item.courseSubjectId}::${dia}::${horario}`;
        const dayKey = `${item.courseSubjectId}::${dia}`;
        const weekStatus = weeklyStatuses[exactKey] ?? weeklyStatuses[dayKey] ?? null;

        if (isContra) {
          contra[dia].push({
            courseSubjectId: item.courseSubjectId,
            subjectName: item.subjectName,
            code: item.subjectCode ?? null,
            teacher: item.activeTeacherDisplay,
            horario,
            weekStatus,
          });
        } else {
          timeSet.add(horario);
          const key = `${horario}::${dia}`;
          const arr = grid.get(key) ?? [];
          arr.push({
            courseSubjectId: item.courseSubjectId,
            subjectName: item.subjectName,
            code: item.subjectCode ?? null,
            teacher: item.activeTeacherDisplay,
            weekStatus,
          });
          grid.set(key, arr);
        }
      }
    }

    const sortedTimes = [...timeSet].sort((a, b) => a.localeCompare(b));
    return {
      timeRows: sortedTimes.map((t) => ({
        horario: t,
        byDay: DAYS.map((d) => grid.get(`${t}::${d}`) ?? []),
      })),
      contraByDay: contra,
    };
  }, [items, activeSection?.shift, weeklyStatuses]);

  const hasContra = DAYS.some((d) => (contraByDay[d]?.length ?? 0) > 0);

  function openEdit(item: any) {
    setEditItem(item);
    setEditStaffId(item.staffId ?? "");
    setEditSlots(
      Array.isArray(item.schedule) && item.schedule.length
        ? item.schedule.map((s: any) => ({
            dia: s.dia ?? "Lunes",
            horario: s.horario ?? "07:30 a 08:35",
            turno: s.turno ?? item.shift ?? "MAÑANA",
          }))
        : [],
    );
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editItem) return;
    setSaving(true);
    setMsg(null);
    const res = await fetch("/api/course-subjects", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        courseSubjectId: editItem.courseSubjectId,
        assignmentId: editItem.assignmentId,
        staffId: editStaffId || editItem.staffId,
        schedule: editSlots,
        hasSubstitute: Boolean(editItem.hasSubstitute),
        substituteStaffId: editItem.substituteStaffId ?? null,
      }),
    });
    const d = await res.json();
    setSaving(false);
    if (!res.ok) {
      setMsg(`Error: ${d.error}`);
      return;
    }
    setEditItem(null);
    setMsg(`Horario institucional actualizado para ${editItem.subjectName} (${editItem.yearLevel}° ${editItem.divisionLetter}).`);
    load(selectedSectionId);
  }

  if (forbidden) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center border-rose-500/40 space-y-2">
        <span className="material-symbols-outlined text-rose-400 text-4xl">lock</span>
        <h1 className="text-xl font-bold text-rose-300">Sección Exclusiva para Personal Institucional</h1>
        <p className="text-sm text-slate-300">
          Los Horarios Institucionales por Curso están disponibles para Conducción, Docentes, Preceptores y EOE.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <span className="text-xs font-mono text-cyan-300">E.E.S. N° 45 — VINCULADO A POFA Y ASIGNACIONES</span>
          <h1 className="text-2xl font-bold">Horarios Institucionales por Curso</h1>
          <p className="text-sm text-slate-400">
            Consulte la grilla semanal y contraturnos de cada sección.{" "}
            {canEdit ? "Conducción puede editar docentes y franjas horarias." : "Modo consulta institucional (edición exclusiva de Conducción)."}
          </p>
        </div>
        <div className="flex gap-1.5">
          {(["TODOS", "MAÑANA", "TARDE"] as const).map((sh) => (
            <button
              key={sh}
              type="button"
              onClick={() => setShiftFilter(sh)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                shiftFilter === sh
                  ? "bg-cyan-400 text-slate-950 border-cyan-300"
                  : "bg-slate-900 border-slate-700 text-slate-300"
              }`}
            >
              {sh === "TODOS" ? "Todos" : `Turno ${sh}`}
            </button>
          ))}
        </div>
      </div>

      {msg && (
        <div className="rounded-xl bg-cyan-950/60 border border-cyan-400/40 px-4 py-3 text-sm text-cyan-100 flex items-center justify-between">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-xs underline cursor-pointer">
            Cerrar
          </button>
        </div>
      )}

      {/* Selector de curso por botones */}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap gap-2">
        {visibleSections.map((s) => {
          const active = s.id === selectedSectionId;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelectedSectionId(s.id)}
              className={`min-h-[42px] px-4 rounded-xl text-xs font-bold border transition cursor-pointer ${
                active
                  ? "bg-cyan-400 text-slate-950 border-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.35)]"
                  : "bg-slate-900/75 border-slate-700 text-slate-200 hover:border-cyan-400/50"
              }`}
            >
              {s.yearLevel}° {s.divisionLetter} ({s.shift === "MAÑANA" ? "TM" : "TT"})
            </button>
          );
        })}
      </div>

      {/* Grilla Semanal Lunes a Viernes (Semáforo Semanal con Reinicio cada Lunes — Fase 16 Módulo 6) */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-900/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-base text-cyan-200">
              Grilla Semanal —{" "}
              {activeSection
                ? `${activeSection.yearLevel}° ${activeSection.divisionLetter} (Turno ${activeSection.shift})`
                : "Curso"}
            </h2>
            <p className="text-[11px] text-slate-400">
              Semáforo de la semana en curso
              {currentWeek ? ` (${currentWeek.mondayIso} al ${currentWeek.fridayIso})` : ""}: refleja lo registrado por
              Preceptoría o Conducción y se reinicia automáticamente cada lunes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/80 border border-emerald-400/60 text-emerald-200 font-bold">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              Docente Presente
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-950/80 border border-rose-400/60 text-rose-200 font-bold">
              <span className="w-2 h-2 rounded-full bg-rose-400" />
              Docente Ausente
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300">
              <span className="w-2 h-2 rounded-full bg-slate-500" />
              Sin registro esta semana
            </span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-slate-900/80 text-slate-200 uppercase">
              <tr>
                <th className="border border-slate-800 px-3 py-2.5 text-left min-w-[120px]">Horario</th>
                {DAYS.map((d) => (
                  <th key={d} className="border border-slate-800 px-3 py-2.5 text-center min-w-[160px]">
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {timeRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Sin franjas horarias cargadas para esta sección.
                  </td>
                </tr>
              ) : (
                timeRows.map((row) => (
                  <tr key={row.horario} className="hover:bg-slate-800/30">
                    <td className="border border-slate-800 px-3 py-2.5 font-mono font-bold text-cyan-300 whitespace-nowrap">
                      {row.horario}
                    </td>
                    {row.byDay.map((cells, idx) => (
                      <td key={idx} className="border border-slate-800 px-2.5 py-2 align-top">
                        {cells.length > 0 ? (
                          <div className="space-y-1.5">
                            {cells.map((c, ci) => {
                              const cardCls =
                                c.weekStatus === "presente"
                                  ? "bg-emerald-950/75 border-emerald-400/75 shadow-[inset_0_0_0_1px_rgba(52,211,153,0.2)]"
                                  : c.weekStatus === "ausente"
                                    ? "bg-rose-950/75 border-rose-400/75 shadow-[inset_0_0_0_1px_rgba(251,113,133,0.2)]"
                                    : "bg-slate-900/80 border-slate-700/80";
                              return (
                                <div key={ci} className={`rounded-lg border p-2 transition ${cardCls}`}>
                                  <div className="flex items-start justify-between gap-1.5">
                                    <div className="font-bold text-white leading-tight">
                                      {c.subjectName}{" "}
                                      {c.code && (
                                        <span className="font-mono text-[10px] text-cyan-300">[{c.code}]</span>
                                      )}
                                    </div>
                                    {c.weekStatus === "presente" && (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 border border-emerald-400/60 text-emerald-200 text-[9px] font-black uppercase shrink-0">
                                        Presente
                                      </span>
                                    )}
                                    {c.weekStatus === "ausente" && (
                                      <span className="px-1.5 py-0.5 rounded bg-rose-500/30 border border-rose-400/60 text-rose-100 text-[9px] font-black uppercase shrink-0">
                                        Ausente
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-200 mt-0.5">{c.teacher}</div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))
              )}

              {hasContra && (
                <tr className="bg-amber-950/20">
                  <td className="border border-slate-800 px-3 py-2.5 font-mono font-bold text-amber-300">
                    CONTRATURNO
                  </td>
                  {DAYS.map((d) => (
                    <td key={d} className="border border-slate-800 px-2.5 py-2 align-top">
                      {(contraByDay[d] ?? []).length > 0 ? (
                        <div className="space-y-1.5">
                          {contraByDay[d].map((c, ci) => {
                            const contraCls =
                              c.weekStatus === "presente"
                                ? "bg-emerald-950/75 border-emerald-400/75"
                                : c.weekStatus === "ausente"
                                  ? "bg-rose-950/75 border-rose-400/75"
                                  : "bg-amber-500/10 border-amber-400/35";
                            return (
                              <div key={ci} className={`rounded-lg border p-2 ${contraCls}`}>
                                <div className="flex items-start justify-between gap-1.5">
                                  <div className="font-bold text-amber-100">{c.subjectName}</div>
                                  {c.weekStatus === "presente" && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 border border-emerald-400/60 text-emerald-200 text-[9px] font-black uppercase shrink-0">
                                      Presente
                                    </span>
                                  )}
                                  {c.weekStatus === "ausente" && (
                                    <span className="px-1.5 py-0.5 rounded bg-rose-500/30 border border-rose-400/60 text-rose-100 text-[9px] font-black uppercase shrink-0">
                                      Ausente
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] font-mono text-amber-300">{c.horario}</div>
                                <div className="text-[11px] text-slate-200">{c.teacher}</div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detalle de materias del curso (con botón Editar exclusivo para Conducción) */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-900/80 border-b border-slate-800">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Detalle de Materias, Códigos PID y Docentes del Curso
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-900/60 text-slate-400 uppercase text-[10px]">
              <tr>
                <th className="text-left px-4 py-2.5">Materia / PID</th>
                <th className="text-left px-3 py-2.5">Docente Activo</th>
                <th className="text-left px-3 py-2.5">Horarios</th>
                {canEdit && <th className="text-right px-4 py-2.5">Acción (Conducción)</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {items.map((item, idx) => {
                const slots: any[] = Array.isArray(item.schedule) ? item.schedule : [];
                return (
                  <tr key={`${item.courseSubjectId}-${item.assignmentId ?? idx}`} className="hover:bg-slate-800/35">
                    <td className="px-4 py-2.5 font-semibold text-white">
                      {item.subjectName}{" "}
                      {item.subjectCode && (
                        <span className="ml-1 font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300">
                          {item.subjectCode}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-200">{item.activeTeacherDisplay}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-300">
                      {slots.length > 0
                        ? slots.map((s) => `${s.dia} ${s.horario}`).join(" · ")
                        : "Sin horario cargado"}
                    </td>
                    {canEdit && (
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 font-semibold cursor-pointer"
                        >
                          Editar Horario
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Edición de Horario (Exclusivo Conducción) */}
      {editItem && canEdit && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={saveEdit} className="glass-panel rounded-2xl p-6 max-w-lg w-full space-y-4 border border-cyan-400/50">
            <div>
              <h3 className="text-base font-bold">
                Editar Horario — {editItem.subjectName} ({editItem.yearLevel}° {editItem.divisionLetter})
              </h3>
              <p className="text-xs text-slate-400">Los cambios impactan automáticamente en toda la plataforma.</p>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-400">Docente Titular</label>
                <select
                  value={editStaffId}
                  onChange={(e) => setEditStaffId(e.target.value)}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  {allStaff.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.lastName}, {st.firstName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-slate-400 font-semibold">Bloques Horarios</label>
                  <button
                    type="button"
                    onClick={() =>
                      setEditSlots((p) => [
                        ...p,
                        { dia: "Lunes", horario: "07:30 a 08:35", turno: editItem.shift ?? "MAÑANA" },
                      ])
                    }
                    className="px-2.5 py-1 rounded-lg bg-slate-800 border border-cyan-400/40 text-cyan-300 cursor-pointer"
                  >
                    + Agregar Bloque
                  </button>
                </div>
                {editSlots.map((sl, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={sl.dia}
                      onChange={(e) =>
                        setEditSlots((p) => p.map((x, i) => (i === idx ? { ...x, dia: e.target.value } : x)))
                      }
                      className="col-span-4 min-h-[34px] rounded-lg bg-slate-900 border border-slate-700 px-2"
                    >
                      {DAYS.map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                    <input
                      value={sl.horario}
                      onChange={(e) =>
                        setEditSlots((p) => p.map((x, i) => (i === idx ? { ...x, horario: e.target.value } : x)))
                      }
                      placeholder="07:30 a 08:35"
                      className="col-span-4 min-h-[34px] rounded-lg bg-slate-900 border border-slate-700 px-2 font-mono"
                    />
                    <select
                      value={sl.turno}
                      onChange={(e) =>
                        setEditSlots((p) => p.map((x, i) => (i === idx ? { ...x, turno: e.target.value } : x)))
                      }
                      className="col-span-3 min-h-[34px] rounded-lg bg-slate-900 border border-slate-700 px-2"
                    >
                      <option value="MAÑANA">MAÑANA</option>
                      <option value="TARDE">TARDE</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setEditSlots((p) => p.filter((_, i) => i !== idx))}
                      className="col-span-1 text-rose-400 font-bold cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                {saving ? "Guardando..." : "Guardar Horario"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
