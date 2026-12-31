"use client";

import { useEffect, useMemo, useState } from "react";

const ROLE_OPTIONS = [
  { key: "conduccion", label: "Conducción" },
  { key: "docente", label: "Docentes" },
  { key: "preceptor", label: "Preceptores" },
  { key: "eoe", label: "EOE" },
  { key: "familia", label: "Familias" },
] as const;

const REPEAT_OPTIONS = [
  { key: "unica_vez", label: "Por única vez (solo en la fecha de inicio)" },
  { key: "diario", label: "Diariamente (todos los días del rango)" },
  { key: "semanal", label: "Semanalmente (mismo día de semana que el inicio)" },
  { key: "dias_especificos", label: "Días específicos de la semana" },
] as const;

const WEEKDAYS = [
  { dow: 1, short: "Lun", label: "Lunes" },
  { dow: 2, short: "Mar", label: "Martes" },
  { dow: 3, short: "Mié", label: "Miércoles" },
  { dow: 4, short: "Jue", label: "Jueves" },
  { dow: 5, short: "Vie", label: "Viernes" },
  { dow: 6, short: "Sáb", label: "Sábado" },
  { dow: 0, short: "Dom", label: "Domingo" },
];

export default function CartelesDiariosPage() {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [messages, setMessages] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [userRoleFilter, setUserRoleFilter] = useState<string>("docente");
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: "",
    message: "",
    targetType: "todos" as "todos" | "roles" | "usuario",
    targetRoles: ["docente", "preceptor"] as string[],
    targetUserId: "",
    isGlobalPriority: true,
    startDate: todayIso,
    endDate: "",
    repeatMode: "unica_vez" as "unica_vez" | "diario" | "semanal" | "dias_especificos",
    repeatWeekdays: [1, 2, 3, 4, 5] as number[],
    active: true,
  });

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/daily-welcome/manage", { cache: "no-store" });
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) return;
      const d = await res.json();
      setMessages(d.messages ?? []);
      setUsers(d.users ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function resetForm() {
    setEditingId(null);
    setForm({
      title: "",
      message: "",
      targetType: "todos",
      targetRoles: ["docente", "preceptor"],
      targetUserId: "",
      isGlobalPriority: true,
      startDate: todayIso,
      endDate: "",
      repeatMode: "unica_vez",
      repeatWeekdays: [1, 2, 3, 4, 5],
      active: true,
    });
  }

  function startEdit(m: any) {
    setEditingId(m.id);
    const targetUser = users.find((u) => u.id === m.targetUserId);
    if (targetUser) setUserRoleFilter(targetUser.role);
    setForm({
      title: m.title ?? "",
      message: m.message ?? "",
      targetType: (m.targetType ?? "todos") as any,
      targetRoles: Array.isArray(m.targetRoles) ? m.targetRoles : [],
      targetUserId: m.targetUserId ?? "",
      isGlobalPriority: Boolean(m.isGlobalPriority),
      startDate: m.startDate ?? todayIso,
      endDate: m.endDate ?? "",
      repeatMode: (m.repeatMode ?? "unica_vez") as any,
      repeatWeekdays: Array.isArray(m.repeatWeekdays) ? m.repeatWeekdays : [1, 2, 3, 4, 5],
      active: Boolean(m.active),
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/daily-welcome/manage", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingId ? { id: editingId, ...form } : form),
      });
      const d = await res.json();
      if (!res.ok) {
        setMsg(`Error: ${d.error}`);
      } else {
        setMsg(
          editingId
            ? "Cartel diario actualizado correctamente."
            : "Cartel diario creado y programado correctamente.",
        );
        resetForm();
        load();
      }
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(m: any) {
    setMsg(null);
    const res = await fetch("/api/daily-welcome/manage", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: m.id, active: !m.active }),
    });
    if (res.ok) {
      setMsg(`Cartel "${m.title}" ${!m.active ? "activado" : "pausado"}.`);
      load();
    }
  }

  async function handleDelete(m: any) {
    if (!window.confirm(`¿Eliminar definitivamente el cartel diario "${m.title}"?`)) return;
    setMsg(null);
    const res = await fetch(`/api/daily-welcome/manage?id=${encodeURIComponent(m.id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setMsg(`Cartel "${m.title}" eliminado.`);
      if (editingId === m.id) resetForm();
      load();
    }
  }

  if (forbidden) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center border-rose-500/40 space-y-2">
        <span className="material-symbols-outlined text-rose-400 text-4xl">lock</span>
        <h1 className="text-xl font-bold text-rose-300">Sección Exclusiva para Conducción</h1>
        <p className="text-sm text-slate-300">
          La configuración y programación de Carteles Diarios de Bienvenida está reservada únicamente al equipo de Conducción.
        </p>
      </div>
    );
  }

  const filteredUsers = users.filter((u) => !userRoleFilter || u.role === userRoleFilter);
  const userNameMap = new Map(users.map((u) => [u.id, `${u.name} (${u.role})`]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <span className="text-xs font-mono text-cyan-300">EXCLUSIVO CONDUCCIÓN — MODAL DINÁMICO DIARIO</span>
          <h1 className="text-2xl font-bold">Configuración de Carteles Diarios de Bienvenida</h1>
          <p className="text-sm text-slate-400">
            Personalice carteles diarios por rol, por usuario puntual o globales para toda la comunidad, definiendo vigencia y repeticiones.
          </p>
        </div>
      </div>

      {/* Explicación de la Jerarquía Oficial de Prioridad (Fase 16) */}
      <div className="glass-panel rounded-2xl p-4 border border-cyan-400/35 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl bg-cyan-950/45 border border-cyan-400/45 p-3">
          <div className="font-mono font-black text-cyan-300 uppercase text-[10px]">Prioridad 1 (Máxima)</div>
          <div className="font-bold text-white mt-0.5">Cartel Global / Urgente de Conducción</div>
          <p className="text-slate-300 text-[11px] mt-0.5">
            Prevalece sobre todos los mensajes individuales cuando está marcado como Prioridad Global / Urgente.
          </p>
        </div>
        <div className="rounded-xl bg-amber-950/35 border border-amber-400/40 p-3">
          <div className="font-mono font-black text-amber-300 uppercase text-[10px]">Prioridad 2</div>
          <div className="font-bold text-white mt-0.5">Cumpleaños del Usuario</div>
          <p className="text-slate-300 text-[11px] mt-0.5">
            Saludo festivo automático al usuario logueado en su fecha de nacimiento.
          </p>
        </div>
        <div className="rounded-xl bg-pink-950/35 border border-pink-400/40 p-3">
          <div className="font-mono font-black text-pink-300 uppercase text-[10px]">Prioridad 3</div>
          <div className="font-bold text-white mt-0.5">Cumpleaños de Estudiantes del Curso</div>
          <p className="text-slate-300 text-[11px] mt-0.5">
            Visible únicamente para Docentes y Preceptores que dictan o acompañan el curso de ese estudiante.
          </p>
        </div>
        <div className="rounded-xl bg-slate-900/80 border border-slate-700 p-3">
          <div className="font-mono font-black text-emerald-300 uppercase text-[10px]">Prioridad 4</div>
          <div className="font-bold text-white mt-0.5">Mensajes por Rol, Calendario y Tips</div>
          <p className="text-slate-300 text-[11px] mt-0.5">
            Carteles estándar por rol, cierre mensual, próximas fechas del Calendario Escolar, tips y efemérides.
          </p>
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

      {/* Formulario de creación / edición */}
      <form onSubmit={handleSubmit} className="glass-panel rounded-2xl p-5 space-y-4 border border-slate-700/80">
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <h2 className="text-base font-bold text-cyan-200">
            {editingId ? "Editar Cartel Diario Programado" : "Crear Nuevo Cartel Diario"}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-300 cursor-pointer"
            >
              Cancelar edición
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="space-y-3">
            <div>
              <label className="text-slate-300 font-semibold">Título del Cartel *</label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Ej. Jornada Institucional / Cierre de Notas 1.° Cuatrimestre"
                className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
              />
            </div>

            <div>
              <label className="text-slate-300 font-semibold">Mensaje del Cartel Diario *</label>
              <textarea
                required
                rows={4}
                value={form.message}
                onChange={(e) => setForm({ ...form, message: e.target.value })}
                placeholder="Escriba el mensaje claro y breve que verán los destinatarios al abrir la aplicación..."
                className="mt-1 w-full rounded-xl bg-slate-900 border border-slate-700 p-3 text-sm"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="text-slate-300 font-semibold">Destinatarios *</label>
              <div className="grid grid-cols-3 gap-2 mt-1">
                {[
                  { k: "todos", label: "General (Todos)" },
                  { k: "roles", label: "Por Rol(es)" },
                  { k: "usuario", label: "Usuario puntual" },
                ].map((opt) => (
                  <button
                    key={opt.k}
                    type="button"
                    onClick={() => setForm({ ...form, targetType: opt.k as any })}
                    className={`min-h-[38px] rounded-xl font-bold border cursor-pointer ${
                      form.targetType === opt.k
                        ? "bg-cyan-400 text-slate-950 border-cyan-300"
                        : "bg-slate-900 border-slate-700 text-slate-300"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {form.targetType === "roles" && (
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 space-y-2">
                <span className="text-[11px] text-slate-400">Seleccione uno o varios roles destinatarios:</span>
                <div className="flex flex-wrap gap-2">
                  {ROLE_OPTIONS.map((r) => {
                    const checked = form.targetRoles.includes(r.key);
                    return (
                      <button
                        key={r.key}
                        type="button"
                        onClick={() => {
                          const next = checked
                            ? form.targetRoles.filter((x) => x !== r.key)
                            : [...form.targetRoles, r.key];
                          setForm({ ...form, targetRoles: next });
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                          checked
                            ? "bg-emerald-500/25 border-emerald-400 text-emerald-100"
                            : "bg-slate-900 border-slate-700 text-slate-400"
                        }`}
                      >
                        {checked ? "✓ " : ""}
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {form.targetType === "usuario" && (
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-slate-400">1.° Filtrar por rol</label>
                  <select
                    value={userRoleFilter}
                    onChange={(e) => {
                      setUserRoleFilter(e.target.value);
                      setForm({ ...form, targetUserId: "" });
                    }}
                    className="mt-1 w-full min-h-[36px] rounded-lg bg-slate-900 border border-slate-700 px-2.5"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-400">2.° Usuario destinatario *</label>
                  <select
                    required
                    value={form.targetUserId}
                    onChange={(e) => setForm({ ...form, targetUserId: e.target.value })}
                    className="mt-1 w-full min-h-[36px] rounded-lg bg-slate-900 border border-slate-700 px-2.5"
                  >
                    <option value="">Seleccionar usuario...</option>
                    {filteredUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-slate-300 font-semibold">Fecha de Inicio *</label>
                <input
                  type="date"
                  required
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
              <div>
                <label className="text-slate-300 font-semibold">Repetición *</label>
                <select
                  value={form.repeatMode}
                  onChange={(e) => setForm({ ...form, repeatMode: e.target.value as any })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-2.5"
                >
                  {REPEAT_OPTIONS.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-300 font-semibold">
                  Fecha de Fin {form.repeatMode === "unica_vez" ? "(no aplica)" : "(opcional)"}
                </label>
                <input
                  type="date"
                  disabled={form.repeatMode === "unica_vez"}
                  value={form.repeatMode === "unica_vez" ? form.startDate : form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 disabled:opacity-50"
                />
              </div>
            </div>

            {form.repeatMode === "dias_especificos" && (
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 space-y-1.5">
                <span className="text-[11px] text-slate-400">Días de la semana en que se mostrará:</span>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((w) => {
                    const active = form.repeatWeekdays.includes(w.dow);
                    return (
                      <button
                        key={w.dow}
                        type="button"
                        onClick={() => {
                          const next = active
                            ? form.repeatWeekdays.filter((d) => d !== w.dow)
                            : [...form.repeatWeekdays, w.dow];
                          setForm({ ...form, repeatWeekdays: next });
                        }}
                        className={`px-2.5 py-1 rounded-lg font-bold border cursor-pointer ${
                          active
                            ? "bg-cyan-400 text-slate-950 border-cyan-300"
                            : "bg-slate-900 border-slate-700 text-slate-400"
                        }`}
                      >
                        {w.short}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <label className="flex items-start gap-2.5 rounded-xl bg-cyan-950/35 border border-cyan-400/35 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isGlobalPriority}
                onChange={(e) => setForm({ ...form, isGlobalPriority: e.target.checked })}
                className="mt-0.5 accent-cyan-400"
              />
              <div>
                <span className="font-bold text-cyan-200">
                  Prioridad 1 — Mensaje Global / Urgente de Conducción
                </span>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Si está marcado, prevalece sobre cumpleaños y mensajes individuales. Si se desmarca, respeta primero
                  los cumpleaños del usuario y de estudiantes del curso (Prioridades 2 y 3).
                </p>
              </div>
            </label>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[42px] px-6 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
          >
            {saving ? "Guardando..." : editingId ? "Guardar Cambios del Cartel" : "Programar Cartel Diario"}
          </button>
        </div>
      </form>

      {/* Listado de carteles configurados */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">Carteles Diarios Configurados ({messages.length})</h2>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Cargando carteles diarios...</div>
        ) : messages.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            Aún no hay carteles personalizados creados. El sistema muestra automáticamente cumpleaños, eventos del
            calendario, tips y efemérides según cada rol.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {messages.map((m) => {
              const targetSummary =
                m.targetType === "todos"
                  ? "General (Todos los roles)"
                  : m.targetType === "usuario"
                    ? `Usuario: ${userNameMap.get(m.targetUserId) ?? m.targetUserId}`
                    : `Roles: ${(Array.isArray(m.targetRoles) ? m.targetRoles : []).join(", ")}`;

              const repeatSummary =
                m.repeatMode === "unica_vez"
                  ? `Única vez (${m.startDate})`
                  : m.repeatMode === "diario"
                    ? `Diario (${m.startDate}${m.endDate ? ` al ${m.endDate}` : " en adelante"})`
                    : m.repeatMode === "semanal"
                      ? `Semanal desde ${m.startDate}${m.endDate ? ` al ${m.endDate}` : ""}`
                      : `Días específicos (${(m.repeatWeekdays ?? [])
                          .map((d: number) => WEEKDAYS.find((w) => w.dow === d)?.short ?? d)
                          .join(", ")})`;

              return (
                <div key={m.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          m.active
                            ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                            : "bg-slate-800 border-slate-700 text-slate-400"
                        }`}
                      >
                        {m.active ? "ACTIVO" : "PAUSADO"}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                          m.isGlobalPriority
                            ? "bg-cyan-500/20 border-cyan-400/50 text-cyan-200"
                            : "bg-violet-500/20 border-violet-400/50 text-violet-200"
                        }`}
                      >
                        {m.isGlobalPriority ? "PRIORIDAD 1 (URGENTE / GLOBAL)" : "PRIORIDAD 4 (ESTÁNDAR)"}
                      </span>
                      <span className="text-xs font-mono text-amber-200">{targetSummary}</span>
                      <span className="text-xs font-mono text-slate-400">· {repeatSummary}</span>
                    </div>
                    <h3 className="font-bold text-sm text-white">{m.title}</h3>
                    <p className="text-xs text-slate-300 whitespace-pre-line">{m.message}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(m)}
                      className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-xs font-bold cursor-pointer"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleActive(m)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                    >
                      {m.active ? "Pausar" : "Activar"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(m)}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-semibold cursor-pointer"
                    >
                      Eliminar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
