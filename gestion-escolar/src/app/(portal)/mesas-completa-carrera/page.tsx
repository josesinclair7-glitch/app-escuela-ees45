"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

export default function MesasCompletaCarreraPage() {
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<any[]>([]);
  const [boards, setBoards] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [staff, setStaff] = useState<any[]>([]);
  const [resendConfigured, setResendConfigured] = useState(false);

  const [statusFilter, setStatusFilter] = useState<"todas" | "pendiente" | "mesa_asignada">("todas");
  const [activeTab, setActiveTab] = useState<"mesas" | "acceso">("mesas");
  const [alumniRequests, setAlumniRequests] = useState<any[]>([]);
  const [alumniPendingCount, setAlumniPendingCount] = useState(0);
  const [busyAlumniId, setBusyAlumniId] = useState<string | null>(null);
  const [rejectModalItem, setRejectModalItem] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Selección agrupada de ítems pendientes (misma materia/año) para crear una mesa examinadora
  const [selectedItems, setSelectedItems] = useState<
    Record<string, { requestId: string; subjectName: string; subjectId?: string | null; yearLevel: number; studentName: string }>
  >({});
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignForm, setAssignForm] = useState({
    examDate: new Date().toISOString().slice(0, 10),
    examTime: "08:30",
    presidentStaffId: "",
    vocal1StaffId: "",
    vocal2StaffId: "",
  });
  const [busyAssign, setBusyAssign] = useState(false);

  // Modal Carga Manual de Egresado Histórico / Externo (Bloque 4.3)
  const [showManualModal, setShowManualModal] = useState(false);
  const [busyManual, setBusyManual] = useState(false);
  const [manualForm, setManualForm] = useState({
    fullName: "",
    dni: "",
    graduationYear: "2022",
    email: "",
    yearLevel: 6,
    subjectMode: "plan" as "plan" | "custom",
    subjectId: "",
    customSubjectName: "",
    examDate: new Date().toISOString().slice(0, 10),
    examTime: "09:00",
    presidentStaffId: "",
    vocal1StaffId: "",
    vocal2StaffId: "",
  });

  async function loadAll() {
    setLoading(true);
    try {
      const res = await fetch("/api/completa-carrera/manage", { cache: "no-store" });
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) return;
      const d = await res.json();
      setRequests(d.requests ?? []);
      setBoards(d.boards ?? []);
      setSubjects(d.subjects ?? []);
      setStaff(d.staff ?? []);
      setResendConfigured(Boolean(d.resendConfigured));
      if (!manualForm.subjectId && d.subjects?.[0]?.id) {
        setManualForm((p) => ({ ...p, subjectId: d.subjects[0].id, yearLevel: d.subjects[0].yearLevel }));
      }
      const accRes = await fetch("/api/completa-carrera/access-requests", { cache: "no-store" });
      if (accRes.ok) {
        const accData = await accRes.json();
        setAlumniRequests(accData.requests ?? []);
        setAlumniPendingCount(Number(accData.pendingCount ?? 0));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredRequests = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter === "pendiente" && r.status === "mesa_asignada") return false;
      if (statusFilter === "mesa_asignada" && r.status !== "mesa_asignada") return false;
      if (!q) return true;
      return (
        String(r.fullName ?? "").toLowerCase().includes(q) ||
        String(r.dni ?? "").includes(q) ||
        String(r.requestCode ?? "").toLowerCase().includes(q) ||
        String(r.email ?? "").toLowerCase().includes(q)
      );
    });
  }, [requests, statusFilter, searchQ]);

  const selectedList = Object.values(selectedItems);

  function togglePendingSubjectItem(itemKey: string, payload: {
    requestId: string;
    subjectName: string;
    subjectId?: string | null;
    yearLevel: number;
    studentName: string;
  }) {
    setSelectedItems((prev) => {
      if (prev[itemKey]) {
        const copy = { ...prev };
        delete copy[itemKey];
        return copy;
      }
      const existing = Object.values(prev);
      if (
        existing.length > 0 &&
        (existing[0].subjectName.toLowerCase() !== payload.subjectName.toLowerCase() ||
          Number(existing[0].yearLevel) !== Number(payload.yearLevel))
      ) {
        setMsg({
          type: "err",
          text: `Para agrupar varios egresados en una misma mesa, deben corresponder a la misma materia y año (${existing[0].subjectName} ${existing[0].yearLevel}°).`,
        });
        return prev;
      }
      return { ...prev, [itemKey]: payload };
    });
  }

  async function handleCreateAssignedBoard(e: React.FormEvent) {
    e.preventDefault();
    if (selectedList.length === 0) return;
    setBusyAssign(true);
    setMsg(null);
    const res = await fetch("/api/completa-carrera/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "assign_board",
        items: selectedList,
        ...assignForm,
      }),
    });
    const d = await res.json();
    setBusyAssign(false);
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo generar la mesa examinadora." });
      return;
    }
    setShowAssignModal(false);
    setSelectedItems({});
    setMsg({
      type: "ok",
      text: `Acta Volante ${d.actaCode} creada para los docentes del tribunal. ${d.emailMessage}`,
    });
    await loadAll();
  }

  async function handleCreateManualHistorical(e: React.FormEvent) {
    e.preventDefault();
    setBusyManual(true);
    setMsg(null);
    const res = await fetch("/api/completa-carrera/manage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "manual_historical",
        ...manualForm,
      }),
    });
    const d = await res.json();
    setBusyManual(false);
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo crear la mesa histórica manual." });
      return;
    }
    setShowManualModal(false);
    setManualForm((p) => ({
      ...p,
      fullName: "",
      dni: "",
      email: "",
      customSubjectName: "",
    }));
    setMsg({
      type: "ok",
      text: `Mesa histórica manual creada (Acta ${d.actaCode}, aislada de la matrícula regular). ${d.emailMessage}`,
    });
    await loadAll();
  }

  async function handleAlumniDecision(id: string, action: "authorize" | "reject", reason?: string) {
    setBusyAlumniId(id);
    setMsg(null);
    const res = await fetch("/api/completa-carrera/access-requests", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action, rejectionReason: reason || null }),
    });
    const d = await res.json();
    setBusyAlumniId(null);
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo procesar la solicitud." });
      return;
    }
    setRejectModalItem(null);
    setRejectReason("");
    setMsg({ type: "ok", text: d.message });
    await loadAll();
  }

  if (forbidden) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center border-rose-500/40 space-y-2">
        <span className="material-symbols-outlined text-rose-400 text-4xl">lock</span>
        <h1 className="text-xl font-bold text-rose-300">Sección Exclusiva de Conducción</h1>
        <p className="text-sm text-slate-300">
          La gestión de Mesas Completa Carrera está habilitada únicamente para el Equipo Directivo.
        </p>
      </div>
    );
  }

  const subjectsForYear = subjects.filter((s) => Number(s.yearLevel) === Number(manualForm.yearLevel));

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <div className="glass-panel rounded-2xl p-5 border border-amber-400/45 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/60 text-amber-200 text-[11px] font-bold uppercase">
              Exclusivo Conducción · Programa Completa Carrera
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                resendConfigured
                  ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-200"
                  : "bg-slate-800 border-slate-700 text-slate-300"
              }`}
            >
              {resendConfigured ? "Resend Email Activo" : "Email en modo respaldo (RESEND_API_KEY pendiente)"}
            </span>
          </div>
          <h1 className="text-2xl font-bold text-white">Mesas Completa Carrera</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Bandeja de solicitudes de egresados, conformación de tribunales (hasta 3 docentes), carga de egresados
            históricos externos y sincronización automática con Actas Volantes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowManualModal(true)}
            className="min-h-[42px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-[0_0_18px_rgba(251,191,36,0.3)]"
          >
            <span className="material-symbols-outlined text-[18px]">person_add</span>
            <span>Agregar mesa manual (Estudiante externo / histórico)</span>
          </button>
          <Link
            href="/actas-volantes"
            className="min-h-[42px] px-4 rounded-xl bg-violet-500/20 border border-violet-400/50 text-violet-200 font-bold text-xs flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[18px]">description</span>
            <span>Ver en Actas Volantes</span>
          </Link>
        </div>
      </div>

      {msg && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border flex items-center justify-between gap-2 ${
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

      {/* Selector de pestañas: Mesas vs. Solicitudes de Acceso (Exalumnos) */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab("mesas")}
          className={`min-h-[42px] px-4 rounded-xl text-xs font-bold border cursor-pointer flex items-center gap-2 ${
            activeTab === "mesas"
              ? "bg-amber-400 text-slate-950 border-amber-300"
              : "bg-slate-900/80 border-slate-700 text-slate-300"
          }`}
        >
          <span className="material-symbols-outlined text-[18px]">workspace_premium</span>
          <span>Bandeja de Mesas y Solicitudes ({requests.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("acceso")}
          className={`min-h-[42px] px-4 rounded-xl text-xs font-bold border cursor-pointer flex items-center gap-2 ${
            activeTab === "acceso"
              ? "bg-cyan-400 text-slate-950 border-cyan-300"
              : "bg-slate-900/80 border-slate-700 text-slate-300"
          }`}
        >
          <span className="material-symbols-outlined text-[18px]">person_check</span>
          <span>Solicitudes de Acceso (Exalumnos)</span>
          {alumniPendingCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-extrabold">
              {alumniPendingCount}
            </span>
          )}
        </button>
      </div>

      {activeTab === "acceso" && (
        <div className="glass-panel rounded-2xl p-5 space-y-4 border border-cyan-400/35">
          <div>
            <h2 className="text-base font-bold text-white">Solicitudes de Acceso (Exalumnos)</h2>
            <p className="text-xs text-slate-400">
              Autorizá el ingreso de exalumnos al rol Estudiante (Egresado no titulado) usando su DNI y correo electrónico.
            </p>
          </div>
          {alumniRequests.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              No hay solicitudes de acceso de exalumnos registradas.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="text-left px-3 py-2.5">Fecha envío</th>
                    <th className="text-left px-3 py-2.5">DNI</th>
                    <th className="text-left px-3 py-2.5">Apellido y Nombre</th>
                    <th className="text-center px-3 py-2.5">Año de egreso</th>
                    <th className="text-left px-3 py-2.5">Correo electrónico</th>
                    <th className="text-center px-3 py-2.5">Estado</th>
                    <th className="text-right px-3 py-2.5">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {alumniRequests.map((ar) => (
                    <tr key={ar.id} className="hover:bg-slate-800/35">
                      <td className="px-3 py-2.5 font-mono text-slate-400">
                        {new Date(ar.createdAt).toLocaleString("es-AR", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-cyan-200 font-bold">{ar.dni}</td>
                      <td className="px-3 py-2.5 font-bold text-white">{ar.fullName}</td>
                      <td className="px-3 py-2.5 text-center font-mono text-amber-200">{ar.graduationYear}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-200">{ar.email}</td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                            ar.status === "autorizado"
                              ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                              : ar.status === "rechazado"
                                ? "bg-rose-500/20 border-rose-400/50 text-rose-200"
                                : "bg-amber-500/20 border-amber-400/50 text-amber-200"
                          }`}
                        >
                          {ar.status}
                        </span>
                        {ar.rejectionReason && (
                          <div className="text-[10px] text-rose-300 mt-0.5">{ar.rejectionReason}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {ar.status === "pendiente" ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyAlumniId === ar.id}
                              onClick={() => void handleAlumniDecision(ar.id, "authorize")}
                              className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold text-[11px] cursor-pointer disabled:opacity-50"
                            >
                              Autorizar acceso
                            </button>
                            <button
                              type="button"
                              disabled={busyAlumniId === ar.id}
                              onClick={() => {
                                setRejectModalItem(ar);
                                setRejectReason("");
                              }}
                              className="px-3 py-1.5 rounded-lg bg-rose-950/70 border border-rose-400/50 text-rose-200 font-bold text-[11px] cursor-pointer disabled:opacity-50"
                            >
                              Rechazar
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500">Procesada</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === "mesas" && (
      <div className="space-y-5">
      {/* Barra flotante cuando hay solicitudes seleccionadas para conformar mesa */}
      {selectedList.length > 0 && (
        <div className="rounded-2xl bg-cyan-950/85 border-2 border-cyan-400/70 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-cyan-100">
            <strong className="text-white">{selectedList.length}</strong> estudiante(s) seleccionado(s) para{" "}
            <strong className="text-amber-200">
              {selectedList[0].subjectName} ({selectedList[0].yearLevel}° Año)
            </strong>
            : {selectedList.map((s) => s.studentName).join(" · ")}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedItems({})}
              className="min-h-[38px] px-3 rounded-xl bg-slate-800 text-xs font-semibold cursor-pointer"
            >
              Limpiar selección
            </button>
            <button
              type="button"
              onClick={() => setShowAssignModal(true)}
              className="min-h-[38px] px-4 rounded-xl bg-cyan-400 text-slate-950 font-extrabold text-xs cursor-pointer"
            >
              Conformar Mesa Examinadora ({selectedList.length})
            </button>
          </div>
        </div>
      )}

      {/* 1. Bandeja de Solicitudes de Egresados */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">1. Bandeja de Solicitudes de Egresados</h2>
            <p className="text-xs text-slate-400">
              Tildá una o varias solicitudes pendientes de la misma materia para asignarles fecha, horario y tribunal.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(["todas", "pendiente", "mesa_asignada"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  statusFilter === f
                    ? "bg-amber-400 text-slate-950 border-amber-300"
                    : "bg-slate-900 border-slate-700 text-slate-300"
                }`}
              >
                {f === "todas" ? "Todas" : f === "pendiente" ? "Pendientes" : "Mesa asignada"}
              </button>
            ))}
            <input
              type="search"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Buscar DNI, apellido o código..."
              className="min-h-[36px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs w-56"
            />
          </div>
        </div>

        {loading ? (
          <p className="text-xs text-slate-400 py-6 text-center">Cargando solicitudes...</p>
        ) : filteredRequests.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center">
            No hay solicitudes de inscripción a Mesas Completa Carrera con este filtro.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="text-left px-3 py-2.5">Solicitud</th>
                  <th className="text-left px-3 py-2.5">Egresado / DNI</th>
                  <th className="text-left px-3 py-2.5">Correo</th>
                  <th className="text-left px-3 py-2.5">Materias Solicitadas (tildar para crear mesa)</th>
                  <th className="text-center px-3 py-2.5">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredRequests.map((req) => {
                  const reqSubs: any[] = Array.isArray(req.requestedSubjects) ? req.requestedSubjects : [];
                  return (
                    <tr key={req.id} className="hover:bg-slate-800/35">
                      <td className="px-3 py-2.5 font-mono">
                        <div className="font-bold text-amber-200">{req.requestCode}</div>
                        <div className="text-[10px] text-slate-400">
                          {new Date(req.createdAt).toLocaleDateString("es-AR")}
                          {req.source === "manual_historico" ? " · Histórico" : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-white">{req.fullName}</div>
                        <div className="font-mono text-[11px] text-slate-400">
                          DNI {req.dni}
                          {req.graduationYear ? ` · Egreso ${req.graduationYear}` : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-cyan-200">{req.email || "—"}</td>
                      <td className="px-3 py-2.5 space-y-1">
                        {reqSubs.map((rs, idx) => {
                          const itemKey = `${req.id}-${idx}`;
                          const isPending = rs.status !== "mesa_asignada";
                          const checked = Boolean(selectedItems[itemKey]);
                          return (
                            <div key={itemKey} className="flex flex-wrap items-center gap-2">
                              {isPending ? (
                                <label className="inline-flex items-center gap-2 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      togglePendingSubjectItem(itemKey, {
                                        requestId: req.id,
                                        subjectName: rs.subjectName,
                                        subjectId: rs.subjectId,
                                        yearLevel: rs.yearLevel,
                                        studentName: req.fullName,
                                      })
                                    }
                                    className="w-4 h-4 accent-cyan-400"
                                  />
                                  <span className="font-semibold text-white">
                                    {rs.subjectName} ({rs.yearLevel}° Año)
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedItems({
                                        [itemKey]: {
                                          requestId: req.id,
                                          subjectName: rs.subjectName,
                                          subjectId: rs.subjectId,
                                          yearLevel: rs.yearLevel,
                                          studentName: req.fullName,
                                        },
                                      });
                                      setShowAssignModal(true);
                                    }}
                                    className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-[10px] font-bold cursor-pointer"
                                  >
                                    Crear mesa
                                  </button>
                                </label>
                              ) : (
                                <span className="text-emerald-200">
                                  ✓ <strong>{rs.subjectName}</strong> ({rs.yearLevel}°) — {rs.examDate}{" "}
                                  {rs.examTime || ""} {rs.actaCode ? `[Acta ${rs.actaCode}]` : ""}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                            req.status === "mesa_asignada"
                              ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                              : "bg-amber-500/20 border-amber-400/50 text-amber-200"
                          }`}
                        >
                          {req.status === "mesa_asignada" ? "Mesa asignada" : "Pendiente"}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2. Mesas Completa Carrera Conformadas */}
      <div className="glass-panel rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-bold text-white">
          2. Mesas Completa Carrera Conformadas ({boards.length})
        </h2>
        {boards.length === 0 ? (
          <p className="text-xs text-slate-400">Aún no se conformaron mesas de Completa Carrera.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {boards.map((b) => (
              <div key={b.id} className="rounded-xl bg-slate-900/80 border border-violet-400/35 p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-[11px] text-amber-300">
                      ACTA {b.actaCode || `${b.yearLevel}°`} · {b.yearLevel}° Año
                    </span>
                    <h3 className="text-sm font-bold text-white">{b.displaySubjectName}</h3>
                  </div>
                  <a
                    href={`/api/exam-boards?pdfBoardId=${b.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 font-bold text-[11px]"
                  >
                    PDF Acta
                  </a>
                </div>
                <p className="text-slate-300">
                  Fecha: <strong>{b.examDate}</strong> · Horario: <strong>{b.examTime || "—"}</strong>
                </p>
                <p className="text-slate-400">
                  Tribunal: <span className="text-slate-200">{b.tribunalNames.join(" / ") || "Sin asignar"}</span>
                </p>
                <div className="pt-1 border-t border-slate-800 space-y-1">
                  {(b.students ?? []).map((st: any) => (
                    <div key={st.id} className="flex items-center justify-between gap-2">
                      <span className="text-white font-semibold">
                        {st.lastName}, {st.firstName} (DNI {st.dni})
                        {st.isHistoricalExternal && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[9px] uppercase">
                            Egresado histórico
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-cyan-300">
                        {st.finalGrade ? `${st.condition} (${st.finalGrade})` : st.condition}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal Conformar Mesa desde Solicitudes */}
      {showAssignModal && selectedList.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateAssignedBoard}
            className="glass-panel rounded-2xl max-w-lg w-full p-6 border border-cyan-400/50 space-y-4 text-xs"
          >
            <div>
              <h3 className="text-base font-bold text-white">
                Conformar Mesa Completa Carrera — {selectedList[0].subjectName} ({selectedList[0].yearLevel}° Año)
              </h3>
              <p className="text-slate-400 mt-0.5">
                Se generará el Acta Volante para el tribunal y se notificará automáticamente por panel y correo (Resend).
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400">Fecha (Día) *</label>
                <input
                  type="date"
                  required
                  value={assignForm.examDate}
                  onChange={(e) => setAssignForm({ ...assignForm, examDate: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
              <div>
                <label className="text-slate-400">Horario de inicio *</label>
                <input
                  type="time"
                  required
                  value={assignForm.examTime}
                  onChange={(e) => setAssignForm({ ...assignForm, examTime: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="text-slate-400">1.° Docente (Presidente) *</label>
                <select
                  required
                  value={assignForm.presidentStaffId}
                  onChange={(e) => setAssignForm({ ...assignForm, presidentStaffId: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  <option value="">Seleccionar docente...</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.lastName}, {s.firstName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400">2.° Docente (Vocal 1 · opcional)</label>
                <select
                  value={assignForm.vocal1StaffId}
                  onChange={(e) => setAssignForm({ ...assignForm, vocal1StaffId: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  <option value="">Sin 2.° docente</option>
                  {staff
                    .filter((s) => s.id !== assignForm.presidentStaffId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.lastName}, {s.firstName}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400">3.° Docente (Vocal 2 · opcional)</label>
                <select
                  value={assignForm.vocal2StaffId}
                  onChange={(e) => setAssignForm({ ...assignForm, vocal2StaffId: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  <option value="">Sin 3.° docente</option>
                  {staff
                    .filter((s) => s.id !== assignForm.presidentStaffId && s.id !== assignForm.vocal1StaffId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.lastName}, {s.firstName}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowAssignModal(false)}
                className="min-h-[38px] px-4 rounded-xl bg-slate-800 font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyAssign}
                className="min-h-[38px] px-5 rounded-xl bg-cyan-400 text-slate-950 font-extrabold cursor-pointer disabled:opacity-50"
              >
                {busyAssign ? "Creando acta y notificando..." : "Confirmar Mesa y Enviar Aviso"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Agregar Mesa Manual (Estudiante externo / histórico) — Bloque 4.3 */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateManualHistorical}
            className="glass-panel rounded-2xl max-w-xl w-full p-6 border border-amber-400/60 space-y-4 text-xs my-6"
          >
            <div>
              <span className="text-[10px] font-mono uppercase text-amber-300">
                AISLADO DE MATRÍCULA REGULAR Y ESTADÍSTICAS DE ASISTENCIA
              </span>
              <h3 className="text-base font-bold text-white">
                Agregar mesa manual (Estudiante externo / histórico)
              </h3>
              <p className="text-slate-400 mt-0.5">
                Para egresados de ciclos anteriores que no figuren en la matrícula ni en el Libro Matriz digital.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400">Apellido y Nombre *</label>
                <input
                  required
                  value={manualForm.fullName}
                  onChange={(e) => setManualForm({ ...manualForm, fullName: e.target.value })}
                  placeholder="Ej.: GÓMEZ, Juan Ignacio"
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
              <div>
                <label className="text-slate-400">DNI *</label>
                <input
                  required
                  value={manualForm.dni}
                  onChange={(e) => setManualForm({ ...manualForm, dni: e.target.value })}
                  placeholder="Ej.: 42111222"
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                />
              </div>
              <div>
                <label className="text-slate-400">Año de egreso (exacto o aprox.)</label>
                <input
                  type="number"
                  min={1990}
                  max={2030}
                  value={manualForm.graduationYear}
                  onChange={(e) => setManualForm({ ...manualForm, graduationYear: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
              <div>
                <label className="text-slate-400">Correo electrónico (opcional)</label>
                <input
                  type="email"
                  value={manualForm.email}
                  onChange={(e) => setManualForm({ ...manualForm, email: e.target.value })}
                  placeholder="egresado@correo.com"
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-slate-800">
              <div>
                <label className="text-slate-400">Año / Curso de la materia *</label>
                <select
                  value={manualForm.yearLevel}
                  onChange={(e) => {
                    const yr = Number(e.target.value);
                    const firstSub = subjects.find((s) => Number(s.yearLevel) === yr);
                    setManualForm({
                      ...manualForm,
                      yearLevel: yr,
                      subjectId: firstSub?.id ?? "",
                    });
                  }}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  {[1, 2, 3, 4, 5, 6].map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}.° Año
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="text-slate-400">Materia *</label>
                  <button
                    type="button"
                    onClick={() =>
                      setManualForm((p) => ({
                        ...p,
                        subjectMode: p.subjectMode === "plan" ? "custom" : "plan",
                      }))
                    }
                    className="text-[11px] text-amber-300 underline cursor-pointer"
                  >
                    {manualForm.subjectMode === "plan"
                      ? "Escribir materia de plan antiguo (texto libre)"
                      : "Elegir del plan de estudios actual"}
                  </button>
                </div>
                {manualForm.subjectMode === "plan" ? (
                  <select
                    required
                    value={manualForm.subjectId}
                    onChange={(e) => setManualForm({ ...manualForm, subjectId: e.target.value })}
                    className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  >
                    {subjectsForYear.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    required
                    value={manualForm.customSubjectName}
                    onChange={(e) => setManualForm({ ...manualForm, customSubjectName: e.target.value })}
                    placeholder="Nombre de la materia (plan antiguo)..."
                    className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-amber-400/50 px-3"
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400">Fecha de examen *</label>
                <input
                  type="date"
                  required
                  value={manualForm.examDate}
                  onChange={(e) => setManualForm({ ...manualForm, examDate: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
              <div>
                <label className="text-slate-400">Horario *</label>
                <input
                  type="time"
                  required
                  value={manualForm.examTime}
                  onChange={(e) => setManualForm({ ...manualForm, examTime: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-slate-400">1.° Docente (Presidente) *</label>
                <select
                  required
                  value={manualForm.presidentStaffId}
                  onChange={(e) => setManualForm({ ...manualForm, presidentStaffId: e.target.value })}
                  className="mt-1 w-full min-h-[36px] rounded-xl bg-slate-900 border border-slate-700 px-2.5"
                >
                  <option value="">Seleccionar...</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.lastName}, {s.firstName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400">2.° Docente (opcional)</label>
                <select
                  value={manualForm.vocal1StaffId}
                  onChange={(e) => setManualForm({ ...manualForm, vocal1StaffId: e.target.value })}
                  className="mt-1 w-full min-h-[36px] rounded-xl bg-slate-900 border border-slate-700 px-2.5"
                >
                  <option value="">Sin 2.° docente</option>
                  {staff
                    .filter((s) => s.id !== manualForm.presidentStaffId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.lastName}, {s.firstName}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400">3.° Docente (opcional)</label>
                <select
                  value={manualForm.vocal2StaffId}
                  onChange={(e) => setManualForm({ ...manualForm, vocal2StaffId: e.target.value })}
                  className="mt-1 w-full min-h-[36px] rounded-xl bg-slate-900 border border-slate-700 px-2.5"
                >
                  <option value="">Sin 3.° docente</option>
                  {staff
                    .filter((s) => s.id !== manualForm.presidentStaffId && s.id !== manualForm.vocal1StaffId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.lastName}, {s.firstName}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="min-h-[38px] px-4 rounded-xl bg-slate-800 font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyManual}
                className="min-h-[38px] px-5 rounded-xl bg-amber-400 text-slate-950 font-extrabold cursor-pointer disabled:opacity-50"
              >
                {busyManual ? "Creando acta..." : "Crear Mesa Histórica y Acta Volante"}
              </button>
            </div>
          </form>
        </div>
      )}
      </div>
      )}

      {/* Modal motivo breve al Rechazar solicitud de exalumno */}
      {rejectModalItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAlumniDecision(rejectModalItem.id, "reject", rejectReason);
            }}
            className="glass-panel rounded-2xl max-w-md w-full p-5 border border-rose-400/50 space-y-3 text-xs"
          >
            <h3 className="text-base font-bold text-white">Rechazar solicitud de acceso</h3>
            <p className="text-slate-300">
              Vas a rechazar el alta de <strong>{rejectModalItem.fullName}</strong> (DNI {rejectModalItem.dni}) sin
              otorgar acceso a la plataforma.
            </p>
            <div>
              <label className="text-slate-400">Motivo breve (opcional)</label>
              <input
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Ej.: DNI no coincide con registros del establecimiento"
                className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setRejectModalItem(null)}
                className="min-h-[38px] px-4 rounded-xl bg-slate-800 font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-rose-500 text-white font-bold cursor-pointer"
              >
                Confirmar rechazo
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
