"use client";

import { useEffect, useState } from "react";
import ConfirmModal from "@/components/ConfirmModal";

export default function AdminPage() {
  const [tab, setTab] = useState<"usuarios" | "periodos" | "reglas" | "secciones" | "auditoria">("usuarios");
  const [users, setUsers] = useState<any[]>([]);
  const [masterPersonnel, setMasterPersonnel] = useState<any[]>([]);
  const [userSections, setUserSections] = useState<any[]>([]);
  const [substitutions, setSubstitutions] = useState<any[]>([]);
  const [staffList, setStaffList] = useState<any[]>([]);
  const [teacherSubs, setTeacherSubs] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [periods, setPeriods] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);
  const [sections, setSections] = useState<any[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [pendingClosePeriod, setPendingClosePeriod] = useState<{ id: string; name: string } | null>(null);
  const [closingPeriodBusy, setClosingPeriodBusy] = useState(false);

  // Fase 17 Módulo 2: Cuadro Maestro Unificado (Personal + Usuarios + Correos @abc.gob.ar — Titular / Provisional / Suplente)
  const [masterEmailDrafts, setMasterEmailDrafts] = useState<Record<string, string>>({});
  const [masterSearchQ, setMasterSearchQ] = useState("");
  const [masterRoleFilter, setMasterRoleFilter] = useState("");
  const [masterRevistaFilter, setMasterRevistaFilter] = useState("");
  const [showMasterModal, setShowMasterModal] = useState(false);
  const [savingMaster, setSavingMaster] = useState(false);
  const [masterForm, setMasterForm] = useState({
    staffId: "" as string | null,
    userId: "" as string | null,
    displayName: "",
    dni: "",
    email: "",
    role: "docente",
    position: "DOCENTE",
    revista: "TITULAR" as "TITULAR" | "PROVISIONAL" | "SUPLENTE",
    accountStatus: "activo",
    canEditApp: true,
    sectionIds: [] as string[],
  });

  // Fase 6 Módulo 5: Suplencias de Docentes
  const [teacherSubForm, setTeacherSubForm] = useState({
    titularStaffId: "",
    substituteStaffId: "",
    substituteName: "",
    substituteEmail: "",
    substituteDni: "",
    disableTitularEdit: true,
  });
  const [syncingRefAccesos, setSyncingRefAccesos] = useState(false);

  const [newSec, setNewSec] = useState({ yearLevel: 3, division: "B", shift: "TARDE", orientation: "Ciclo Básico" });

  // Modal Asignación de cursos a Preceptor (máx. 2)
  const [editingPreceptor, setEditingPreceptor] = useState<any | null>(null);
  const [precDraftSecs, setPrecDraftSecs] = useState<string[]>([]);

  // Modal / Formulario Suplencia de Preceptoría
  const [subForm, setSubForm] = useState({
    titularUserId: "",
    substituteUserId: "",
    substituteName: "",
    substituteEmail: "",
    startDate: new Date().toISOString().slice(0, 10),
    endDate: "",
    reason: "Licencia médica / administrativa",
    suspendTitular: false,
  });

  async function loadAll() {
    const [uRes, pRes, rRes, sRes] = await Promise.all([
      fetch("/api/admin/users?audit=true", { cache: "no-store" }),
      fetch("/api/periods", { cache: "no-store" }),
      fetch("/api/rules", { cache: "no-store" }),
      fetch("/api/sections", { cache: "no-store" }),
    ]);
    if (uRes.ok) {
      const ud = await uRes.json();
      setUsers(ud.users ?? []);
      setMasterPersonnel(ud.masterPersonnel ?? []);
      setUserSections(ud.userSections ?? []);
      setSubstitutions(ud.preceptorSubstitutions ?? []);
      setStaffList(ud.staff ?? []);
      setTeacherSubs(ud.teacherSubstitutions ?? []);
      setAudit(ud.audit ?? []);
      const drafts: Record<string, string> = {};
      for (const row of ud.masterPersonnel ?? []) {
        drafts[row.rowKey] = row.email ?? "";
      }
      setMasterEmailDrafts(drafts);
      const firstPrec = (ud.users ?? []).find((u: any) => u.role === "preceptor");
      if (firstPrec && !subForm.titularUserId) {
        setSubForm((p) => ({ ...p, titularUserId: firstPrec.id }));
      }
    }
    if (pRes.ok) setPeriods((await pRes.json()).periods ?? []);
    if (rRes.ok) setRules((await rRes.json()).rules ?? []);
    if (sRes.ok) setSections((await sRes.json()).sections ?? []);
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openNewMasterModal() {
    setMasterForm({
      staffId: null,
      userId: null,
      displayName: "",
      dni: "",
      email: "",
      role: "docente",
      position: "DOCENTE",
      revista: "TITULAR",
      accountStatus: "activo",
      canEditApp: true,
      sectionIds: [],
    });
    setShowMasterModal(true);
  }

  function openEditMasterModal(row: any) {
    setMasterForm({
      staffId: row.staffId ?? null,
      userId: row.userId ?? null,
      displayName: row.displayName ?? "",
      dni: row.dni ?? "",
      email: row.email ?? "",
      role: row.role ?? "docente",
      position: row.position ?? "DOCENTE",
      revista: (["TITULAR", "PROVISIONAL", "SUPLENTE"].includes(row.revista) ? row.revista : "TITULAR") as any,
      accountStatus: row.accountStatus === "suspendido" ? "suspendido" : "activo",
      canEditApp: row.canEditApp !== false,
      sectionIds: Array.isArray(row.sectionIds) ? row.sectionIds.slice(0, 2) : [],
    });
    setShowMasterModal(true);
  }

  async function saveMasterModal(e: React.FormEvent) {
    e.preventDefault();
    setSavingMaster(true);
    setMsg(null);
    const isEdit = Boolean(masterForm.staffId || masterForm.userId);
    const res = await fetch("/api/admin/users", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        isEdit
          ? {
              kind: "update_master_personnel",
              ...masterForm,
            }
          : {
              name: masterForm.displayName,
              dni: masterForm.dni,
              email: masterForm.email,
              role: masterForm.role,
              position: masterForm.position,
              revista: masterForm.revista,
              status: masterForm.accountStatus,
              sectionIds: masterForm.sectionIds,
            },
      ),
    });
    const d = await res.json();
    setSavingMaster(false);
    if (!res.ok) {
      setMsg({ type: "err", text: `Error: ${d.error}` });
      return;
    }
    setShowMasterModal(false);
    setMsg({
      type: "ok",
      text: isEdit
        ? `Registro de ${masterForm.displayName} (${masterForm.revista}) actualizado en el Cuadro Maestro.`
        : `Personal ${masterForm.displayName} (${masterForm.revista}) incorporado al Cuadro Maestro.`,
    });
    loadAll();
  }

  async function saveQuickMasterEmail(row: any) {
    const email = (masterEmailDrafts[row.rowKey] ?? "").trim().toLowerCase();
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "update_master_personnel",
        staffId: row.staffId,
        userId: row.userId,
        displayName: row.displayName,
        dni: row.dni,
        email,
        role: row.role,
        position: row.position,
        revista: row.revista === "—" ? "TITULAR" : row.revista,
        accountStatus: "activo",
        canEditApp: row.canEditApp,
        sectionIds: row.sectionIds,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo actualizar el correo @abc.gob.ar." });
      return;
    }
    setMsg({
      type: "ok",
      text: email
        ? `Correo institucional guardado (${email}) para ${row.displayName} y acceso habilitado.`
        : `Correo limpiado para ${row.displayName}.`,
    });
    loadAll();
  }

  async function deleteMasterRow(row: any) {
    if (
      !window.confirm(
        `¿Eliminar el registro de "${row.displayName}" (${row.position} · ${row.revista}) y revocar su acceso a la aplicación?`,
      )
    ) {
      return;
    }
    const qs = new URLSearchParams();
    if (row.staffId) qs.set("staffId", row.staffId);
    if (row.userId) qs.set("userId", row.userId);
    const res = await fetch(`/api/admin/users?${qs.toString()}`, { method: "DELETE" });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo eliminar el registro." });
      return;
    }
    setMsg({ type: "ok", text: `Registro de ${row.displayName} eliminado del Cuadro Maestro.` });
    loadAll();
  }

  async function updateUserStatus(id: string, status: string) {
    await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    loadAll();
  }

  async function savePreceptorSections() {
    if (!editingPreceptor) return;
    if (precDraftSecs.length > 2) {
      setMsg({ type: "err", text: "Un preceptor puede tener asignados como máximo 2 cursos." });
      return;
    }
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "assign_preceptor_sections",
        userId: editingPreceptor.id,
        sectionIds: precDraftSecs,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo guardar la asignación de cursos." });
      return;
    }
    setMsg({
      type: "ok",
      text: `Cursos asignados correctamente a ${editingPreceptor.name} (${precDraftSecs.length}/2).`,
    });
    setEditingPreceptor(null);
    loadAll();
  }

  async function createPreceptorSub(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "create_preceptor_substitution",
        ...subForm,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo designar el suplente." });
      return;
    }
    setMsg({
      type: "ok",
      text: "Suplencia de preceptoría activada. El suplente dispone de los mismos cursos y accesos que el titular.",
    });
    setSubForm((p) => ({ ...p, substituteUserId: "", substituteName: "", substituteEmail: "" }));
    loadAll();
  }

  async function endPreceptorSub(id: string) {
    const reactivateTitular = window.confirm(
      "¿Finalizar esta suplencia de preceptoría? (Si el titular estaba suspendido, también se reactivará su cuenta.)",
    );
    if (!reactivateTitular) return;
    await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "end_preceptor_substitution", id, reactivateTitular: true }),
    });
    setMsg({ type: "ok", text: "Suplencia de preceptoría finalizada." });
    loadAll();
  }

  async function createTeacherSub(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "create_teacher_substitution", ...teacherSubForm }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo designar el docente suplente." });
      return;
    }
    setMsg({
      type: "ok",
      text: `Suplencia docente activada (${d.updatedAssignments ?? 0} materia/s vinculada/s) y acceso habilitado en la app.`,
    });
    setTeacherSubForm((p) => ({ ...p, substituteStaffId: "", substituteName: "", substituteEmail: "", substituteDni: "" }));
    loadAll();
  }

  async function endTeacherSub(titularStaffId: string, substituteStaffId: string) {
    if (!window.confirm("¿Finalizar esta suplencia docente y reactivar la edición del titular?")) return;
    await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "end_teacher_substitution",
        titularStaffId,
        substituteStaffId,
        reactivateTitular: true,
      }),
    });
    setMsg({ type: "ok", text: "Suplencia docente finalizada." });
    loadAll();
  }

  async function syncFromLocalReferencia() {
    setSyncingRefAccesos(true);
    setMsg(null);
    try {
      const res = await fetch("/api/accesos-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "local_referencia" }),
      });
      const d = await res.json();
      if (!res.ok) {
        setMsg({ type: "err", text: d.error || "Error al importar ACCESOS_APP_ESCUELA_45.xlsx." });
      } else {
        setMsg({
          type: "ok",
          text: `Sincronización desde referencia_stitch/ACCESOS_APP_ESCUELA_45.xlsx completada: ${d.totalRows ?? 0} registros procesados (${d.usersCreated ?? 0} cuentas nuevas, ${d.usersUpdated ?? 0} actualizadas).`,
        });
        loadAll();
      }
    } finally {
      setSyncingRefAccesos(false);
    }
  }

  async function togglePeriod(id: string, status: string) {
    const res = await fetch("/api/periods", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo actualizar el período." });
      return;
    }
    setMsg({
      type: "ok",
      text:
        status === "abierto"
          ? `Período "${d.period?.name}" ABIERTO. Se notificó automáticamente a ${d.notifiedCount ?? 0} docente(s) activos.`
          : `Período "${d.period?.name}" CERRADO para carga docente.`,
    });
    loadAll();
  }

  async function updatePeriodDates(p: any, startDate: string, endDate: string) {
    await fetch("/api/periods", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: p.id, startDate, endDate }),
    });
    loadAll();
  }

  async function createSection(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/sections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newSec),
    });
    const d = await res.json();
    if (!res.ok) setMsg({ type: "err", text: `Error: ${d.error}` });
    else {
      setMsg({ type: "ok", text: `Sección ${d.section.yearLevel}° ${d.section.divisionLetter} creada.` });
      loadAll();
    }
  }

  const preceptors = users.filter((u) => u.role === "preceptor");
  const sectionLabel = (sid: string) => {
    const s = sections.find((x) => x.id === sid);
    return s ? `${s.yearLevel}° ${s.divisionLetter}` : sid.slice(0, 6);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Panel de Conducción y Administración Integral</h1>
        <p className="text-sm text-slate-400">
          Gestión de usuarios y accesos (@abc.gob.ar), asignación de cursos a preceptores (máx. 2), suplencias, 7 períodos de evaluación, reglas 1650/24 y auditoría.
        </p>
      </div>

      {msg && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border flex items-center justify-between ${
            msg.type === "err"
              ? "bg-rose-950/60 border-rose-400/50 text-rose-100"
              : "bg-cyan-950/60 border-cyan-400/40 text-cyan-100"
          }`}
        >
          <span>{msg.text}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-xs underline cursor-pointer">
            Cerrar
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["usuarios", "Cuadro Maestro Personal, Correos @abc y Suplencias"],
            ["periodos", "Períodos de Evaluación (7 instancias)"],
            ["reglas", "Motor de Reglas 1650/24"],
            ["secciones", "Cursos y Secciones"],
            ["auditoria", "Historial de Auditoría"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold border cursor-pointer ${
              tab === k
                ? "bg-cyan-500/20 border-cyan-400 text-cyan-200"
                : "bg-slate-900/60 border-slate-700 text-slate-400"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "usuarios" && (
        <div className="space-y-5">
          {/* Fase 17 Módulo 2: CUADRO MAESTRO UNIFICADO DE PERSONAL, ROLES, SITUACIÓN DE REVISTA Y CORREOS @abc.gob.ar */}
          <div className="glass-panel rounded-2xl p-5 space-y-4 border border-cyan-400/40">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-mono font-bold uppercase text-cyan-300">
                  VISTA MAESTRA CENTRALIZADA — TITULARES · PROVISIONALES · SUPLENTES
                </span>
                <h2 className="text-lg font-bold text-white">
                  Cuadro Maestro de Personal Institucional y Correos @abc.gob.ar
                </h2>
                <p className="text-xs text-slate-400">
                  Centraliza el alta, edición y baja de todo el personal (Conducción, Docentes, Preceptores,
                  Bibliotecaria, EOE y Familias), situación de revista y cuentas <span className="font-mono text-cyan-300">@abc.gob.ar</span>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={syncingRefAccesos}
                  onClick={syncFromLocalReferencia}
                  className="min-h-[38px] px-3.5 rounded-xl bg-slate-800 border border-cyan-400/45 text-cyan-200 font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  {syncingRefAccesos ? "Sincronizando..." : "Importar ACCESOS_APP_ESCUELA_45"}
                </button>
                <button
                  type="button"
                  onClick={openNewMasterModal}
                  className="min-h-[38px] px-4 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">person_add</span>
                  <span>+ Agregar Personal / Usuario</span>
                </button>
              </div>
            </div>

            {/* Barra de búsqueda y filtros por Rol/Cargo y Situación de Revista */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 text-xs">
              <input
                type="search"
                value={masterSearchQ}
                onChange={(e) => setMasterSearchQ(e.target.value)}
                placeholder="Buscar por Apellido, Nombre, DNI, Cargo o correo @abc.gob.ar..."
                className="md:col-span-2 min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
              />
              <select
                value={masterRoleFilter}
                onChange={(e) => setMasterRoleFilter(e.target.value)}
                className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
              >
                <option value="">Todos los Roles / Cargos</option>
                <option value="conduccion">Conducción</option>
                <option value="docente">Docente</option>
                <option value="preceptor">Preceptor</option>
                <option value="bibliotecaria">Bibliotecaria</option>
                <option value="eoe">EOE</option>
                <option value="familia">Familia</option>
              </select>
              <select
                value={masterRevistaFilter}
                onChange={(e) => setMasterRevistaFilter(e.target.value)}
                className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
              >
                <option value="">Toda Situación de Revista</option>
                <option value="TITULAR">TITULAR</option>
                <option value="PROVISIONAL">PROVISIONAL</option>
                <option value="SUPLENTE">SUPLENTE</option>
              </select>
            </div>

            <div className="overflow-x-auto max-h-[540px] rounded-xl border border-slate-800">
              <table className="w-full text-xs">
                <thead className="bg-slate-950/95 text-slate-400 uppercase text-[10px] sticky top-0 z-10">
                  <tr>
                    <th className="text-left px-3 py-2.5">Apellido y Nombre / DNI</th>
                    <th className="text-left px-3 py-2.5">Rol / Cargo</th>
                    <th className="text-center px-2.5 py-2.5">Revista</th>
                    <th className="text-left px-3 py-2.5">Correo @abc.gob.ar (Editable)</th>
                    <th className="text-left px-2.5 py-2.5">Cursos (Preceptor)</th>
                    <th className="text-center px-2.5 py-2.5">Acceso</th>
                    <th className="text-right px-3 py-2.5">Operaciones CRUD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {masterPersonnel
                    .filter((row) => {
                      if (masterRoleFilter) {
                        if (masterRoleFilter === "bibliotecaria") {
                          if (!String(row.position ?? "").toUpperCase().includes("BIBLIOTEC")) return false;
                        } else if (row.role !== masterRoleFilter) {
                          return false;
                        }
                      }
                      if (masterRevistaFilter && row.revista !== masterRevistaFilter) return false;
                      const q = masterSearchQ.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        String(row.displayName ?? "").toLowerCase().includes(q) ||
                        String(row.dni ?? "").toLowerCase().includes(q) ||
                        String(row.email ?? "").toLowerCase().includes(q) ||
                        String(row.position ?? "").toLowerCase().includes(q)
                      );
                    })
                    .map((row) => {
                      const mySecs: string[] = Array.isArray(row.sectionIds) ? row.sectionIds : [];
                      const revCls =
                        row.revista === "TITULAR"
                          ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                          : row.revista === "PROVISIONAL"
                            ? "bg-cyan-500/20 border-cyan-400/50 text-cyan-200"
                            : row.revista === "SUPLENTE"
                              ? "bg-amber-500/20 border-amber-400/50 text-amber-200"
                              : "bg-slate-800 border-slate-700 text-slate-400";

                      return (
                        <tr key={row.rowKey} className="hover:bg-slate-800/35">
                          <td className="px-3 py-2.5">
                            <div className="font-bold text-white">{row.displayName}</div>
                            {row.dni && <div className="text-[10px] font-mono text-slate-400">DNI {row.dni}</div>}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-cyan-200">{row.position}</div>
                            <div className="text-[10px] font-mono uppercase text-slate-400">Rol: {row.role}</div>
                          </td>
                          <td className="px-2.5 py-2.5 text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${revCls}`}>
                              {row.revista}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="email"
                                value={masterEmailDrafts[row.rowKey] ?? ""}
                                onChange={(e) =>
                                  setMasterEmailDrafts((p) => ({ ...p, [row.rowKey]: e.target.value }))
                                }
                                placeholder={row.role === "familia" ? "correo@ejemplo.com" : "usuario@abc.gob.ar"}
                                className="w-48 min-h-[30px] rounded-lg bg-slate-900 border border-slate-700 px-2 font-mono text-[11px]"
                              />
                              {(masterEmailDrafts[row.rowKey] ?? "") !== (row.email ?? "") && (
                                <button
                                  type="button"
                                  onClick={() => saveQuickMasterEmail(row)}
                                  className="px-2 py-1 rounded-lg bg-cyan-400 text-slate-950 font-bold text-[10px] cursor-pointer shrink-0"
                                >
                                  Guardar
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-2.5 py-2.5">
                            {row.role === "preceptor" ? (
                              <div className="flex flex-wrap items-center gap-1">
                                {mySecs.map((sid) => (
                                  <span
                                    key={sid}
                                    className="px-1.5 py-0.5 rounded bg-teal-500/20 border border-teal-400/40 text-teal-200 font-mono font-bold text-[10px]"
                                  >
                                    {sectionLabel(sid)}
                                  </span>
                                ))}
                                {row.userId && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingPreceptor({ id: row.userId, name: row.displayName });
                                      setPrecDraftSecs(mySecs.slice(0, 2));
                                    }}
                                    className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-cyan-300 text-[10px] cursor-pointer"
                                  >
                                    Cursos (máx. 2)
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                                row.accountStatus === "activo"
                                  ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                                  : row.accountStatus === "suspendido"
                                    ? "bg-amber-500/20 border-amber-400/50 text-amber-200"
                                    : "bg-slate-800 border-slate-700 text-slate-400"
                              }`}
                            >
                              {row.accountStatus === "sin_correo" ? "SIN CORREO" : String(row.accountStatus).toUpperCase()}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => openEditMasterModal(row)}
                              className="px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 font-bold cursor-pointer"
                            >
                              Editar
                            </button>
                            {row.userId && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateUserStatus(
                                    row.userId,
                                    row.accountStatus === "activo" ? "suspendido" : "activo",
                                  )
                                }
                                className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 cursor-pointer"
                              >
                                {row.accountStatus === "activo" ? "Pausar" : "Activar"}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => deleteMasterRow(row)}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-200 font-semibold cursor-pointer"
                            >
                              Eliminar
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Modal Alta / Edición en el Cuadro Maestro Unificado */}
          {showMasterModal && (
            <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
              <form
                onSubmit={saveMasterModal}
                className="w-full max-w-xl glass-panel rounded-2xl p-6 space-y-4 border border-cyan-400/50"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-mono text-cyan-300">CUADRO MAESTRO DE PERSONAL E.E.S. N° 45</span>
                    <h3 className="text-lg font-bold">
                      {masterForm.staffId || masterForm.userId
                        ? "Editar Personal / Acceso Institucional"
                        : "Agregar Personal (Titular · Provisional · Suplente)"}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMasterModal(false)}
                    className="text-slate-400 cursor-pointer"
                  >
                    <span className="material-symbols-outlined">close</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="sm:col-span-2">
                    <label className="text-slate-300 font-semibold">Apellido y Nombre *</label>
                    <input
                      required
                      value={masterForm.displayName}
                      onChange={(e) => setMasterForm({ ...masterForm, displayName: e.target.value })}
                      placeholder="APELLIDO, Nombre"
                      className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-slate-300 font-semibold">DNI</label>
                    <input
                      value={masterForm.dni}
                      onChange={(e) => setMasterForm({ ...masterForm, dni: e.target.value })}
                      placeholder="Sin puntos"
                      className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-slate-300 font-semibold">Situación de Revista *</label>
                    <select
                      disabled={masterForm.role === "familia"}
                      value={masterForm.revista}
                      onChange={(e) => setMasterForm({ ...masterForm, revista: e.target.value as any })}
                      className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-cyan-400/45 px-3 font-bold text-cyan-100 disabled:opacity-50"
                    >
                      <option value="TITULAR">TITULAR</option>
                      <option value="PROVISIONAL">PROVISIONAL</option>
                      <option value="SUPLENTE">SUPLENTE</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-300 font-semibold">Rol en el Sistema *</label>
                    <select
                      value={masterForm.role}
                      onChange={(e) => {
                        const r = e.target.value;
                        const defaultPos =
                          r === "conduccion"
                            ? "CONDUCCIÓN"
                            : r === "preceptor"
                              ? "PRECEPTOR"
                              : r === "eoe"
                                ? "EOE"
                                : r === "familia"
                                  ? "FAMILIA"
                                  : "DOCENTE";
                        setMasterForm({ ...masterForm, role: r, position: defaultPos, sectionIds: [] });
                      }}
                      className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                    >
                      <option value="conduccion">Conducción (@abc.gob.ar)</option>
                      <option value="docente">Docente / Bibliotecaria (@abc.gob.ar)</option>
                      <option value="preceptor">Preceptor (@abc.gob.ar · máx. 2 cursos)</option>
                      <option value="eoe">EOE (@abc.gob.ar)</option>
                      <option value="familia">Familia</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-300 font-semibold">Cargo Institucional *</label>
                    <input
                      required
                      list="master-cargo-options"
                      value={masterForm.position}
                      onChange={(e) => setMasterForm({ ...masterForm, position: e.target.value })}
                      placeholder="DOCENTE, DIRECTOR/A, PRECEPTOR, BIBLIOTECARIA, EOE..."
                      className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                    />
                    <datalist id="master-cargo-options">
                      <option value="DOCENTE" />
                      <option value="CONDUCCIÓN - DIRECTOR/A" />
                      <option value="CONDUCCIÓN - SECRETARIO/A" />
                      <option value="PRECEPTOR" />
                      <option value="BIBLIOTECARIA" />
                      <option value="EOE" />
                    </datalist>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-slate-300 font-semibold">
                      Correo {masterForm.role === "familia" ? "Familiar *" : "Institucional @abc.gob.ar"}
                    </label>
                    <input
                      type="email"
                      required={masterForm.role === "familia"}
                      value={masterForm.email}
                      onChange={(e) => setMasterForm({ ...masterForm, email: e.target.value })}
                      placeholder={masterForm.role === "familia" ? "familia@ejemplo.com" : "agente@abc.gob.ar"}
                      className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                    />
                  </div>
                </div>

                {masterForm.role === "preceptor" && (
                  <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 space-y-2 text-xs">
                    <span className="text-slate-300 font-semibold">Cursos asignados al Preceptor (máximo 2):</span>
                    <div className="flex flex-wrap gap-1.5">
                      {sections.map((s) => {
                        const active = masterForm.sectionIds.includes(s.id);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              if (active) {
                                setMasterForm((p) => ({
                                  ...p,
                                  sectionIds: p.sectionIds.filter((x) => x !== s.id),
                                }));
                              } else if (masterForm.sectionIds.length < 2) {
                                setMasterForm((p) => ({ ...p, sectionIds: [...p.sectionIds, s.id] }));
                              } else {
                                setMsg({
                                  type: "err",
                                  text: "Un preceptor puede tener como máximo 2 cursos asignados.",
                                });
                              }
                            }}
                            className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${
                              active
                                ? "bg-teal-400 text-slate-950 border-teal-300"
                                : "bg-slate-900 border-slate-700 text-slate-300"
                            }`}
                          >
                            {s.yearLevel}° {s.divisionLetter}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowMasterModal(false)}
                    className="min-h-[40px] px-4 rounded-xl bg-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingMaster}
                    className="min-h-[40px] px-5 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    {savingMaster ? "Guardando..." : "Guardar en Cuadro Maestro"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Suplencias de Preceptoría */}
          <div className="glass-panel rounded-2xl p-5 space-y-4 border border-teal-400/35">
            <div>
              <h2 className="text-base font-bold text-teal-300">Suplencias de Preceptoría</h2>
              <p className="text-xs text-slate-400">
                Designe un preceptor suplente (@abc.gob.ar) para otorgarle exactamente los mismos cursos y accesos que el titular mientras dure su licencia.
              </p>
            </div>

            <form onSubmit={createPreceptorSub} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="text-slate-400">Preceptor/a Titular *</label>
                <select
                  required
                  value={subForm.titularUserId}
                  onChange={(e) => setSubForm({ ...subForm, titularUserId: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  <option value="">Seleccionar...</option>
                  {preceptors.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400">Suplente existente (opcional)</label>
                <select
                  value={subForm.substituteUserId}
                  onChange={(e) => setSubForm({ ...subForm, substituteUserId: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  <option value="">+ Crear nuevo suplente @abc.gob.ar</option>
                  {preceptors
                    .filter((p) => p.id !== subForm.titularUserId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </div>
              {!subForm.substituteUserId && (
                <>
                  <div>
                    <label className="text-slate-400">Nombre completo del Suplente *</label>
                    <input
                      required
                      value={subForm.substituteName}
                      onChange={(e) => setSubForm({ ...subForm, substituteName: e.target.value })}
                      placeholder="APELLIDO, Nombre"
                      className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400">Correo @abc.gob.ar del Suplente *</label>
                    <input
                      required
                      type="email"
                      value={subForm.substituteEmail}
                      onChange={(e) => setSubForm({ ...subForm, substituteEmail: e.target.value })}
                      placeholder="suplente@abc.gob.ar"
                      className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="text-slate-400">Desde</label>
                <input
                  type="date"
                  required
                  value={subForm.startDate}
                  onChange={(e) => setSubForm({ ...subForm, startDate: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
              <div>
                <label className="text-slate-400">Hasta (opcional)</label>
                <input
                  type="date"
                  value={subForm.endDate}
                  onChange={(e) => setSubForm({ ...subForm, endDate: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
              <div className="flex items-end">
                <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer pb-2">
                  <input
                    type="checkbox"
                    checked={subForm.suspendTitular}
                    onChange={(e) => setSubForm({ ...subForm, suspendTitular: e.target.checked })}
                  />
                  <span>Pausar titular por licencia</span>
                </label>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full min-h-[38px] px-4 rounded-xl bg-teal-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Designar Preceptor Suplente
                </button>
              </div>
            </form>

            {substitutions.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-800">
                {substitutions.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-xl bg-slate-900/75 border border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-white">{s.substituteName}</span>{" "}
                      <span className="text-slate-400">suple a</span>{" "}
                      <span className="font-semibold text-teal-300">{s.titularName}</span>{" "}
                      <span className="font-mono text-slate-400">
                        ({s.startDate} → {s.endDate || "Sin fecha de cierre"})
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                          s.active ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {s.active ? "ACTIVA" : "FINALIZADA"}
                      </span>
                      {s.active && (
                        <button
                          type="button"
                          onClick={() => endPreceptorSub(s.id)}
                          className="px-2.5 py-1 rounded-lg bg-rose-950/60 border border-rose-400/40 text-rose-200 cursor-pointer"
                        >
                          Finalizar
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Fase 6 Módulo 5A: Suplencias de Docentes */}
          <div className="glass-panel rounded-2xl p-5 space-y-4 border border-violet-400/35">
            <div>
              <h2 className="text-base font-bold text-violet-300">Suplencias de Docentes</h2>
              <p className="text-xs text-slate-400">
                Designe un profesor suplente (@abc.gob.ar) para heredar automáticamente los cursos, materias, toma de
                lista, planillas de calificaciones y mesas examinadoras del docente titular.
              </p>
            </div>

            <form onSubmit={createTeacherSub} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="text-slate-400">Docente Titular *</label>
                <select
                  required
                  value={teacherSubForm.titularStaffId}
                  onChange={(e) => setTeacherSubForm({ ...teacherSubForm, titularStaffId: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  <option value="">Seleccionar titular...</option>
                  {staffList.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.lastName}, {st.firstName} {st.email ? `(${st.email})` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400">Suplente existente (opcional)</label>
                <select
                  value={teacherSubForm.substituteStaffId}
                  onChange={(e) => setTeacherSubForm({ ...teacherSubForm, substituteStaffId: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  <option value="">+ Dar de alta nuevo suplente @abc.gob.ar</option>
                  {staffList
                    .filter((st) => st.id !== teacherSubForm.titularStaffId)
                    .map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.lastName}, {st.firstName}
                      </option>
                    ))}
                </select>
              </div>
              {!teacherSubForm.substituteStaffId && (
                <>
                  <div>
                    <label className="text-slate-400">Apellido y Nombre del Suplente *</label>
                    <input
                      required
                      value={teacherSubForm.substituteName}
                      onChange={(e) => setTeacherSubForm({ ...teacherSubForm, substituteName: e.target.value })}
                      placeholder="APELLIDO, Nombre"
                      className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400">Correo @abc.gob.ar del Suplente *</label>
                    <input
                      required
                      type="email"
                      value={teacherSubForm.substituteEmail}
                      onChange={(e) => setTeacherSubForm({ ...teacherSubForm, substituteEmail: e.target.value })}
                      placeholder="suplente@abc.gob.ar"
                      className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                    />
                  </div>
                </>
              )}
              <div className="flex items-end">
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer pb-2">
                  <input
                    type="checkbox"
                    checked={teacherSubForm.disableTitularEdit}
                    onChange={(e) => setTeacherSubForm({ ...teacherSubForm, disableTitularEdit: e.target.checked })}
                  />
                  <span>Bloquear edición del titular durante licencia</span>
                </label>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full min-h-[38px] px-4 rounded-xl bg-violet-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Designar Docente Suplente
                </button>
              </div>
            </form>

            {teacherSubs.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-800">
                {teacherSubs.map((ts) => (
                  <div
                    key={ts.key}
                    className="rounded-xl bg-slate-900/75 border border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-white">{ts.substituteName}</span>{" "}
                      <span className="text-slate-400">suple a</span>{" "}
                      <span className="font-semibold text-violet-300">{ts.titularName}</span>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Materias: {(ts.courses ?? []).join(" · ")}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => endTeacherSub(ts.titularStaffId, ts.substituteStaffId)}
                      className="px-2.5 py-1 rounded-lg bg-rose-950/60 border border-rose-400/40 text-rose-200 cursor-pointer"
                    >
                      Finalizar Suplencia
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "periodos" && (
        <div className="space-y-3">
          <div className="rounded-xl bg-slate-900/75 border border-cyan-500/30 px-4 py-3 text-xs text-slate-300">
            <strong className="text-cyan-300">Ventana activa sincronizada con Planillas de Calificaciones:</strong>{" "}
            Las 7 instancias oficiales controlan directamente qué columnas pueden editar los docentes. Al{" "}
            <strong>Abrir</strong> un período, se envía una notificación automática a todos los docentes activos.
          </div>
          {periods.map((p, idx) => {
            const isOpen = p.status === "abierto";
            return (
              <div
                key={p.id}
                className={`glass-panel rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 border ${
                  isOpen ? "border-emerald-400/45" : "border-slate-800"
                }`}
              >
                <div className="space-y-1">
                  <p className="font-bold text-sm">
                    {idx + 1}. {p.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                    <input
                      type="date"
                      defaultValue={p.startDate}
                      onBlur={(e) => updatePeriodDates(p, e.target.value, p.endDate)}
                      className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-0.5 text-xs"
                    />
                    <span>→</span>
                    <input
                      type="date"
                      defaultValue={p.endDate}
                      onBlur={(e) => updatePeriodDates(p, p.startDate, e.target.value)}
                      className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-0.5 text-xs"
                    />
                    <span>· {p.gradeType}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-mono font-bold uppercase px-3 py-1 rounded-full border ${
                      isOpen
                        ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-300"
                        : "bg-rose-500/15 border-rose-400/40 text-rose-300"
                    }`}
                  >
                    {isOpen ? "ABIERTO" : "CERRADO"}
                  </span>
                  {!isOpen ? (
                    <button
                      type="button"
                      onClick={() => togglePeriod(p.id, "abierto")}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer"
                    >
                      Abrir (Notificar Docentes)
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPendingClosePeriod({ id: p.id, name: p.name })}
                      className="px-3.5 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-bold cursor-pointer"
                    >
                      Cerrar Período
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === "reglas" && (
        <div className="space-y-3">
          {rules.map((r) => (
            <div key={r.id} className="glass-panel rounded-2xl p-4 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-cyan-300">
                  {r.code} · Ciclo {r.schoolYear} · v{r.version}
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">{r.status}</span>
              </div>
              <h3 className="font-bold text-sm">{r.name}</h3>
              <p className="text-xs text-slate-300">{r.description}</p>
              <p className="text-[11px] text-slate-400 font-mono">
                {r.normReference} — {r.article} · Vigencia: {r.validFrom}
              </p>
            </div>
          ))}
        </div>
      )}

      {tab === "secciones" && (
        <div className="space-y-4">
          <form onSubmit={createSection} className="glass-panel rounded-2xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
            <select
              value={newSec.yearLevel}
              onChange={(e) => setNewSec({ ...newSec, yearLevel: Number(e.target.value) })}
              className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n}° Año
                </option>
              ))}
            </select>
            <input
              required
              placeholder="División (A, B, C...)"
              value={newSec.division}
              onChange={(e) => setNewSec({ ...newSec, division: e.target.value })}
              className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
            />
            <select
              value={newSec.shift}
              onChange={(e) => setNewSec({ ...newSec, shift: e.target.value })}
              className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
            >
              <option value="MAÑANA">MAÑANA</option>
              <option value="TARDE">TARDE</option>
              <option value="VESPERTINO">VESPERTINO</option>
            </select>
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-xl bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer"
            >
              Agregar Sección
            </button>
          </form>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {sections.map((s) => (
              <div key={s.id} className="glass-panel rounded-xl p-3 text-xs space-y-1">
                <p className="font-bold text-base">
                  {s.yearLevel}° {s.divisionLetter}
                </p>
                <p className="text-slate-400">
                  División {s.divisionNumber} · {s.shift}
                </p>
                <p className="text-cyan-300 font-mono">{s.orientation}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "auditoria" && (
        <div className="glass-panel rounded-2xl overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-900/70 uppercase text-slate-400">
              <tr>
                <th className="text-left px-3 py-2.5">Fecha / Hora</th>
                <th className="text-left px-3 py-2.5">Usuario</th>
                <th className="text-left px-3 py-2.5">Rol</th>
                <th className="text-left px-3 py-2.5">Acción</th>
                <th className="text-left px-3 py-2.5">Entidad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {audit.map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2 font-mono">{new Date(a.createdAt).toLocaleString("es-AR")}</td>
                  <td className="px-3 py-2 font-mono">{a.userEmail ?? "sistema"}</td>
                  <td className="px-3 py-2 uppercase">{a.role ?? "-"}</td>
                  <td className="px-3 py-2 font-mono text-cyan-300">
                    {a.action} {a.sensitive ? "🔒" : ""}
                  </td>
                  <td className="px-3 py-2">{a.entity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal asignar máximo 2 cursos a Preceptor */}
      {editingPreceptor && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="glass-panel rounded-2xl p-6 max-w-md w-full space-y-4 border border-teal-400/50">
            <div>
              <h3 className="text-base font-bold">Asignar Cursos a Preceptor/a</h3>
              <p className="text-xs text-slate-400">
                {editingPreceptor.name} · Seleccione hasta <strong>2 cursos</strong> como máximo.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {sections.map((s) => {
                const selected = precDraftSecs.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      if (selected) {
                        setPrecDraftSecs((p) => p.filter((x) => x !== s.id));
                      } else if (precDraftSecs.length < 2) {
                        setPrecDraftSecs((p) => [...p, s.id]);
                      } else {
                        setMsg({ type: "err", text: "Solo se permiten hasta 2 cursos por preceptor." });
                      }
                    }}
                    className={`min-h-[42px] rounded-xl border text-xs font-bold cursor-pointer ${
                      selected
                        ? "bg-teal-400 text-slate-950 border-teal-300"
                        : "bg-slate-900 border-slate-700 text-slate-200"
                    }`}
                  >
                    {s.yearLevel}° {s.divisionLetter} ({s.shift === "MAÑANA" ? "TM" : "TT"})
                  </button>
                );
              })}
            </div>
            <div className="flex justify-between items-center pt-2">
              <span className="text-xs font-mono text-teal-300">{precDraftSecs.length} / 2 cursos</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPreceptor(null)}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={savePreceptorSections}
                  className="px-4 py-2 rounded-xl bg-teal-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Guardar Cursos
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingClosePeriod)}
        title="Confirmar cierre de período de evaluación"
        tone="warning"
        busy={closingPeriodBusy}
        confirmLabel="Sí, cerrar período"
        description={
          <p>
            Vas a cerrar el período <strong className="text-white">{pendingClosePeriod?.name}</strong>. A partir de este
            momento, los docentes pasarán a <strong className="text-amber-200">modo solo lectura</strong> y no podrán
            cargar ni modificar notas hasta que Conducción vuelva a abrirlo.
          </p>
        }
        onCancel={() => setPendingClosePeriod(null)}
        onConfirm={async () => {
          if (!pendingClosePeriod) return;
          setClosingPeriodBusy(true);
          try {
            await togglePeriod(pendingClosePeriod.id, "cerrado");
          } finally {
            setClosingPeriodBusy(false);
            setPendingClosePeriod(null);
          }
        }}
      />
    </div>
  );
}
