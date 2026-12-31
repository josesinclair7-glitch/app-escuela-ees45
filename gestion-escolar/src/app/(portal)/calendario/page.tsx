"use client";

import { useEffect, useMemo, useState } from "react";

const CATEGORY_STYLE: Record<
  string,
  { label: string; badge: string; bar: string; dot: string }
> = {
  cursada_regular: {
    label: "Cursada Regular",
    badge: "bg-sky-500/20 border-sky-400/50 text-sky-200",
    bar: "bg-sky-500/35 border-sky-400 text-sky-100",
    dot: "bg-sky-400",
  },
  evaluacion_preliminar: {
    label: "Evaluación Preliminar",
    badge: "bg-violet-500/20 border-violet-400/50 text-violet-200",
    bar: "bg-violet-500/35 border-violet-400 text-violet-100",
    dot: "bg-violet-400",
  },
  cierre_cuatrimestre: {
    label: "Cierre de Cuatrimestre",
    badge: "bg-emerald-500/20 border-emerald-400/50 text-emerald-200",
    bar: "bg-emerald-500/35 border-emerald-400 text-emerald-100",
    dot: "bg-emerald-400",
  },
  intensificacion: {
    label: "Intensificación",
    badge: "bg-amber-500/25 border-amber-400/60 text-amber-100",
    bar: "bg-amber-500/35 border-amber-400 text-amber-100",
    dot: "bg-amber-400",
  },
  feriado_jornada: {
    label: "Feriados / Jornadas",
    badge: "bg-rose-500/20 border-rose-400/50 text-rose-200",
    bar: "bg-rose-500/35 border-rose-400 text-rose-100",
    dot: "bg-rose-400",
  },
};

function mapEventCategory(type: string): string {
  if (type === "intensificacion") return "intensificacion";
  if (type === "evaluacion") return "evaluacion_preliminar";
  if (["feriado", "receso", "jornada", "asueto"].includes(type)) return "feriado_jornada";
  return "cursada_regular";
}

const MONTH_NAMES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

export default function CalendarioPage() {
  const [events, setEvents] = useState<any[]>([]);
  const [periods, setPeriods] = useState<any[]>([]);
  const [currentPeriod, setCurrentPeriod] = useState<any | null>(null);
  const [activeCycle, setActiveCycle] = useState<any | null>(null);
  const [cycles, setCycles] = useState<any[]>([]);
  const [role, setRole] = useState<string>("");
  const [canManageCalendar, setCanManageCalendar] = useState(false);
  const [year, setYear] = useState("");
  const [viewTab, setViewTab] = useState<"timeline" | "mensual">("timeline");

  // Grilla mensual
  const now = new Date();
  const [gridYear, setGridYear] = useState(now.getFullYear());
  const [gridMonth, setGridMonth] = useState(now.getMonth() + 1);

  // Tarjeta de detalle al hacer clic en cualquier bloque/evento
  const [selectedItem, setSelectedItem] = useState<any | null>(null);

  // Edición de fechas de los 6 períodos evaluativos (Conducción)
  const [periodDrafts, setPeriodDrafts] = useState<Record<string, { startDate: string; endDate: string }>>({});

  // Alta / edición de eventos
  const [form, setForm] = useState({
    id: "",
    title: "",
    type: "institucional",
    startDate: "",
    endDate: "",
    visibleToFamilies: true,
    description: "",
    sourceReference: "",
  });
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function load() {
    const res = await fetch(year ? `/api/calendar?year=${year}` : "/api/calendar", { cache: "no-store" });
    if (res.ok) {
      const d = await res.json();
      setEvents(d.events ?? []);
      setPeriods(d.evaluationPeriods ?? []);
      setCurrentPeriod(d.currentPeriod ?? null);
      setActiveCycle(d.activeCycle ?? null);
      setCycles(d.cycles ?? []);
      setRole(d.role ?? "");
      setCanManageCalendar(Boolean(d.canManageCalendar) && d.role !== "familia");
      const drafts: Record<string, { startDate: string; endDate: string }> = {};
      for (const p of d.evaluationPeriods ?? []) {
        drafts[p.id] = { startDate: p.startDate, endDate: p.endDate };
      }
      setPeriodDrafts(drafts);
      if (d.activeCycle?.year && !year) {
        setGridYear(d.activeCycle.year);
      }
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);

  async function savePeriodDates(p: any) {
    const draft = periodDrafts[p.id];
    if (!draft) return;
    setMsg(null);
    const res = await fetch("/api/calendar", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "period",
        id: p.id,
        startDate: draft.startDate,
        endDate: draft.endDate,
      }),
    });
    const d = await res.json();
    if (!res.ok) setMsg({ type: "err", text: d.error || "No se pudo actualizar el período." });
    else {
      setMsg({ type: "ok", text: `Fechas actualizadas para "${p.displayName}" (${draft.startDate} → ${draft.endDate}).` });
      load();
    }
  }

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const isEdit = Boolean(form.id);
    const res = await fetch("/api/calendar", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(isEdit ? { kind: "event", ...form } : form),
    });
    const d = await res.json();
    if (!res.ok) setMsg({ type: "err", text: d.error || "Error al guardar evento." });
    else {
      setMsg({ type: "ok", text: isEdit ? "Evento actualizado en el Calendario Escolar." : "Evento agregado al Calendario Escolar." });
      setForm({
        id: "",
        title: "",
        type: "institucional",
        startDate: "",
        endDate: "",
        visibleToFamilies: true,
        description: "",
        sourceReference: "",
      });
      load();
    }
  }

  async function handleDeleteEvent(id: string) {
    if (!window.confirm("¿Eliminar este evento del Calendario Escolar?")) return;
    await fetch(`/api/calendar?id=${id}`, { method: "DELETE" });
    setSelectedItem(null);
    load();
  }

  // Unificar períodos + eventos para la grilla mensual
  const allBlocks = useMemo(() => {
    const pBlocks = periods.map((p) => ({
      id: `p-${p.id}`,
      rawId: p.id,
      kind: "period" as const,
      title: `${p.order}. ${p.displayName}`,
      startDate: p.startDate,
      endDate: p.endDate,
      category: p.category,
      description: `Estado actual: ${String(p.status).toUpperCase()}`,
      raw: p,
    }));
    const eBlocks = events.map((ev) => ({
      id: `e-${ev.id}`,
      rawId: ev.id,
      kind: "event" as const,
      title: ev.title,
      startDate: ev.startDate,
      endDate: ev.endDate || ev.startDate,
      category: mapEventCategory(ev.type),
      description: ev.description || ev.sourceReference || "",
      raw: ev,
    }));
    return [...pBlocks, ...eBlocks].sort((a, b) => a.startDate.localeCompare(b.startDate));
  }, [periods, events]);

  // Cálculo de la grilla mensual interactiva (Fase 17 Módulo 7: sin coloración de fondo en Sábados y Domingos)
  const monthGrid = useMemo(() => {
    const daysInMonth = new Date(gridYear, gridMonth, 0).getDate();
    const firstDow = new Date(gridYear, gridMonth - 1, 1).getDay();
    const leadingBlanks = (firstDow + 6) % 7; // Lun=0..Dom=6
    const cells: { day: number; iso: string; isWeekend: boolean; items: typeof allBlocks }[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dow = new Date(gridYear, gridMonth - 1, d).getDay(); // 0=Dom, 6=Sáb
      const isWeekend = dow === 0 || dow === 6;
      const iso = `${gridYear}-${String(gridMonth).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      // En sábados y domingos omitir barras de períodos continuos de cursada para mantener el fin de semana limpio sin coloración de fondo
      const items = isWeekend
        ? []
        : allBlocks.filter((b) => iso >= b.startDate && iso <= (b.endDate || b.startDate));
      cells.push({ day: d, iso, isWeekend, items });
    }
    return { leadingBlanks, cells };
  }, [gridYear, gridMonth, allBlocks]);

  function shiftMonth(delta: number) {
    const dt = new Date(gridYear, gridMonth - 1 + delta, 1);
    setGridYear(dt.getFullYear());
    setGridMonth(dt.getMonth() + 1);
  }

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <span className="text-xs font-mono text-cyan-300">
            CALENDARIO ESCOLAR DINÁMICO — RES. CONJUNTA 1650/24 PBA
          </span>
          <h1 className="text-2xl font-bold">Calendario Escolar y Períodos de Evaluación</h1>
          <p className="text-sm text-slate-400">
            Línea de tiempo anual interactiva, grilla mensual y secuencia oficial de instancias evaluativas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl bg-slate-900 border border-slate-700 p-1 text-xs">
            <button
              type="button"
              onClick={() => setViewTab("timeline")}
              className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                viewTab === "timeline" ? "bg-cyan-400 text-slate-950" : "text-slate-300"
              }`}
            >
              Línea de Tiempo
            </button>
            <button
              type="button"
              onClick={() => setViewTab("mensual")}
              className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                viewTab === "mensual" ? "bg-cyan-400 text-slate-950" : "text-slate-300"
              }`}
            >
              Grilla Mensual
            </button>
          </div>
          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
          >
            <option value="">Ciclo Activo</option>
            {cycles.map((c) => (
              <option key={c.id} value={c.year}>
                Ciclo {c.year} ({c.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Indicador visual destacado de "Período Vigente Actual" */}
      {currentPeriod && (
        <div className="rounded-2xl p-4 bg-gradient-to-r from-cyan-950/75 via-slate-900/90 to-violet-950/60 border-2 border-cyan-400/55 shadow-[0_0_24px_rgba(34,211,238,0.14)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-cyan-400/20 border border-cyan-400/50 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-cyan-300 text-2xl">event_upcoming</span>
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-300 font-bold">
                Período Vigente Actual (Hoy: {currentPeriod.todayIso})
              </div>
              <div className="text-base font-bold text-white">{currentPeriod.title}</div>
              <div className="text-xs font-mono text-slate-300">
                Vigencia: {currentPeriod.startDate} → {currentPeriod.endDate}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(CATEGORY_STYLE).map(([k, st]) => (
              <span key={k} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${st.badge}`}>
                <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                {st.label}
              </span>
            ))}
          </div>
        </div>
      )}

      {msg && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border flex items-center justify-between ${
            msg.type === "err"
              ? "bg-rose-950/60 border-rose-400/50 text-rose-100"
              : "bg-emerald-950/60 border-emerald-400/50 text-emerald-100"
          }`}
        >
          <span>{msg.text}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-xs underline cursor-pointer">
            Cerrar
          </button>
        </div>
      )}

      {/* VISTA 1: LÍNEA DE TIEMPO ANUAL INTERACTIVA + 6 PERÍODOS EVALUATIVOS EDITABLES */}
      {viewTab === "timeline" && (
        <div className="space-y-5">
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-white">
                Secuencia Cronológica Oficial de Períodos Evaluativos — Ciclo {activeCycle?.year ?? ""}
              </h2>
              <span className="text-xs text-slate-400">
                Hacé clic en cualquier bloque para ver detalles{canManageCalendar ? " o editá sus fechas directamente" : ""}.
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {periods.map((p) => {
                const st = CATEGORY_STYLE[p.category] ?? CATEGORY_STYLE.cursada_regular;
                const draft = periodDrafts[p.id] ?? { startDate: p.startDate, endDate: p.endDate };
                const isCurrent =
                  currentPeriod?.todayIso &&
                  currentPeriod.todayIso >= p.startDate &&
                  currentPeriod.todayIso <= p.endDate;
                return (
                  <div
                    key={p.id}
                    onClick={() =>
                      setSelectedItem({
                        kind: "period",
                        title: `${p.order}. ${p.displayName}`,
                        startDate: p.startDate,
                        endDate: p.endDate,
                        category: p.category,
                        description: `Instancia evaluativa N° ${p.order} · Estado de carga docente: ${String(p.status).toUpperCase()}`,
                      })
                    }
                    className={`rounded-2xl p-4 border transition cursor-pointer space-y-2.5 ${
                      isCurrent
                        ? "bg-cyan-950/50 border-cyan-400 ring-2 ring-cyan-400/40"
                        : "bg-slate-900/70 border-slate-800 hover:border-slate-600"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.badge}`}>
                        #{p.order} · {st.label}
                      </span>
                      {isCurrent && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-cyan-400 text-slate-950">
                          VIGENTE
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-sm text-white leading-snug">{p.displayName}</h3>

                    {canManageCalendar ? (
                      <div
                        className="space-y-2 pt-1 border-t border-slate-800/80"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div>
                            <label className="text-slate-400">Inicio</label>
                            <input
                              type="date"
                              value={draft.startDate}
                              onChange={(e) =>
                                setPeriodDrafts((prev) => ({
                                  ...prev,
                                  [p.id]: { ...draft, startDate: e.target.value },
                                }))
                              }
                              className="mt-0.5 w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1 font-mono text-[11px]"
                            />
                          </div>
                          <div>
                            <label className="text-slate-400">Fin</label>
                            <input
                              type="date"
                              value={draft.endDate}
                              onChange={(e) =>
                                setPeriodDrafts((prev) => ({
                                  ...prev,
                                  [p.id]: { ...draft, endDate: e.target.value },
                                }))
                              }
                              className="mt-0.5 w-full rounded-lg bg-slate-950 border border-slate-700 px-2 py-1 font-mono text-[11px]"
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => savePeriodDates(p)}
                          className="w-full py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[11px] font-bold cursor-pointer hover:bg-cyan-500/30"
                        >
                          Guardar Fechas
                        </button>
                      </div>
                    ) : (
                      <div className="text-xs font-mono text-cyan-300 pt-1 border-t border-slate-800/80">
                        {p.startDate} → {p.endDate}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* VISTA 2: GRILLA MENSUAL INTERACTIVA */}
      {viewTab === "mensual" && (
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">
              {MONTH_NAMES[gridMonth - 1]} {gridYear}
            </h2>
            <div className="flex items-center gap-1 bg-slate-900 border border-slate-700 rounded-xl p-1">
              <button type="button" onClick={() => shiftMonth(-1)} className="px-3 py-1 rounded-lg hover:bg-slate-800 text-xs font-bold cursor-pointer">
                ◀ Anterior
              </button>
              <button type="button" onClick={() => shiftMonth(1)} className="px-3 py-1 rounded-lg hover:bg-slate-800 text-xs font-bold cursor-pointer">
                Siguiente ▶
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-slate-400">
            {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d, idx) => (
              <div key={d} className={`py-1 ${idx >= 5 ? "text-slate-500" : ""}`}>
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: monthGrid.leadingBlanks }).map((_, i) => (
              <div key={`b-${i}`} className="min-h-[78px] rounded-xl border border-slate-900/40" />
            ))}
            {monthGrid.cells.map((c) => {
              const isToday = currentPeriod?.todayIso === c.iso;
              return (
                <div
                  key={c.iso}
                  className={`min-h-[78px] rounded-xl border p-1.5 flex flex-col gap-1 ${
                    c.isWeekend
                      ? isToday
                        ? "bg-transparent border-cyan-400"
                        : "bg-transparent border-slate-800/45"
                      : isToday
                        ? "bg-cyan-950/50 border-cyan-400"
                        : "bg-slate-900/60 border-slate-800 hover:border-slate-600"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-[11px] font-mono font-bold ${
                        isToday ? "text-cyan-300" : c.isWeekend ? "text-slate-500" : "text-slate-300"
                      }`}
                    >
                      {c.day}
                    </span>
                    <div className="flex gap-0.5">
                      {c.items.slice(0, 3).map((it) => {
                        const st = CATEGORY_STYLE[it.category] ?? CATEGORY_STYLE.cursada_regular;
                        return <span key={it.id} className={`w-2 h-2 rounded-full ${st.dot}`} />;
                      })}
                    </div>
                  </div>
                  <div className="space-y-0.5 overflow-hidden">
                    {c.items.slice(0, 2).map((it) => {
                      const st = CATEGORY_STYLE[it.category] ?? CATEGORY_STYLE.cursada_regular;
                      return (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => setSelectedItem(it)}
                          className={`w-full text-left text-[10px] leading-tight px-1.5 py-0.5 rounded border truncate cursor-pointer ${st.bar}`}
                          title={it.title}
                        >
                          {it.title}
                        </button>
                      );
                    })}
                    {c.items.length > 2 && (
                      <div className="text-[9px] text-slate-400 px-1">+{c.items.length - 2} más</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tarjeta desplegable con detalle del bloque/evento seleccionado */}
      {selectedItem && (
        <div className="glass-panel rounded-2xl p-4 border border-cyan-400/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-mono text-cyan-300">
              {selectedItem.startDate}
              {selectedItem.endDate && selectedItem.endDate !== selectedItem.startDate ? ` → ${selectedItem.endDate}` : ""}
            </div>
            <h3 className="font-bold text-base text-white">{selectedItem.title}</h3>
            {selectedItem.description && <p className="text-xs text-slate-300 mt-0.5">{selectedItem.description}</p>}
          </div>
          <div className="flex items-center gap-2">
            {canManageCalendar && selectedItem.kind === "event" && selectedItem.raw && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      id: selectedItem.raw.id,
                      title: selectedItem.raw.title,
                      type: selectedItem.raw.type,
                      startDate: selectedItem.raw.startDate,
                      endDate: selectedItem.raw.endDate ?? "",
                      visibleToFamilies: Boolean(selectedItem.raw.visibleToFamilies),
                      description: selectedItem.raw.description ?? "",
                      sourceReference: selectedItem.raw.sourceReference ?? "",
                    })
                  }
                  className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-xs font-bold cursor-pointer"
                >
                  Editar Fechas
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteEvent(selectedItem.raw.id)}
                  className="px-3 py-1.5 rounded-lg bg-rose-950/60 border border-rose-400/40 text-rose-200 text-xs font-bold cursor-pointer"
                >
                  Eliminar
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setSelectedItem(null)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* Formulario de carga / edición de eventos (EXCLUSIVO Conducción; oculto para Familias) */}
      {canManageCalendar && role !== "familia" && (
        <form onSubmit={handleSaveEvent} className="glass-panel rounded-2xl p-4 space-y-3 border border-cyan-400/30">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-cyan-200">
              {form.id ? "Editar Evento del Calendario Escolar" : "Agregar Evento / Jornada / Feriado al Calendario"}
            </h2>
            {form.id && (
              <button
                type="button"
                onClick={() =>
                  setForm({
                    id: "",
                    title: "",
                    type: "institucional",
                    startDate: "",
                    endDate: "",
                    visibleToFamilies: true,
                    description: "",
                    sourceReference: "",
                  })
                }
                className="text-xs text-slate-400 underline cursor-pointer"
              >
                Cancelar edición
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-6 gap-2.5 text-xs">
            <input
              required
              placeholder="Título del evento *"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="md:col-span-2 min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
            />
            <select
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value })}
              className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
            >
              <option value="ciclo_lectivo">Cursada Regular / Ciclo</option>
              <option value="evaluacion">Evaluación</option>
              <option value="intensificacion">Intensificación</option>
              <option value="feriado">Feriado</option>
              <option value="receso">Receso Invernal</option>
              <option value="jornada">Jornada Institucional</option>
              <option value="acto">Acto / Efeméride</option>
              <option value="reunion_familias">Reunión Familias</option>
              <option value="institucional">Institucional</option>
            </select>
            <input
              required
              type="date"
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
              className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
            />
            <input
              type="date"
              value={form.endDate}
              onChange={(e) => setForm({ ...form, endDate: e.target.value })}
              className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
            />
            <button
              type="submit"
              className="min-h-[38px] px-4 rounded-xl bg-cyan-400 text-slate-950 font-bold cursor-pointer"
            >
              {form.id ? "Guardar Cambios" : "Cargar Evento"}
            </button>
          </div>
        </form>
      )}

      {/* Listado cronológico de eventos del calendario */}
      <div className="space-y-2.5">
        {events.map((ev) => {
          const cat = mapEventCategory(ev.type);
          const st = CATEGORY_STYLE[cat] ?? CATEGORY_STYLE.cursada_regular;
          return (
            <div
              key={ev.id}
              onClick={() =>
                setSelectedItem({
                  id: `e-${ev.id}`,
                  rawId: ev.id,
                  kind: "event",
                  title: ev.title,
                  startDate: ev.startDate,
                  endDate: ev.endDate || ev.startDate,
                  category: cat,
                  description: ev.description || ev.sourceReference || "",
                  raw: ev,
                })
              }
              className="glass-panel rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer hover:border-cyan-400/40 border border-transparent transition"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-cyan-300">
                    {ev.startDate}
                    {ev.endDate ? ` → ${ev.endDate}` : ""}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${st.badge}`}>
                    {ev.type}
                  </span>
                </div>
                <h3 className="font-bold text-base mt-0.5">{ev.title}</h3>
                {(ev.description || ev.sourceReference) && (
                  <p className="text-xs text-slate-400">{ev.description || ev.sourceReference}</p>
                )}
              </div>
              {canManageCalendar && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setForm({
                      id: ev.id,
                      title: ev.title,
                      type: ev.type,
                      startDate: ev.startDate,
                      endDate: ev.endDate ?? "",
                      visibleToFamilies: Boolean(ev.visibleToFamilies),
                      description: ev.description ?? "",
                      sourceReference: ev.sourceReference ?? "",
                    });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-cyan-300 text-xs font-semibold cursor-pointer self-start sm:self-center"
                >
                  Editar Fechas
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
