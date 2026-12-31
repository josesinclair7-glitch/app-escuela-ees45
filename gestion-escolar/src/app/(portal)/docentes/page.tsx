"use client";

import { useEffect, useState } from "react";

const DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"];
const CARGO_CATEGORIES = ["Conducción", "Preceptor", "Bibliotecaria", "EOE"] as const;
const POSITION_OPTIONS = [
  "DOCENTE",
  "CONDUCCIÓN - DIRECTOR/A",
  "CONDUCCIÓN - VICEDIRECTOR/A",
  "CONDUCCIÓN - SECRETARIO/A",
  "CONDUCCIÓN - PROSECRETARIO/A",
  "PRECEPTOR",
  "BIBLIOTECARIA",
  "EOE - ORIENTADOR/A EDUCACIONAL",
  "EOE - ORIENTADOR/A SOCIAL",
  "EOE - ORIENTADOR/A DE LOS APRENDIZAJES",
];

export default function DocentesPofaPage() {
  const [tab, setTab] = useState<"cursos" | "cargos" | "legajos" | "pofa">("cursos");
  const [sections, setSections] = useState<any[]>([]);
  const [selectedSectionId, setSelectedSectionId] = useState("");
  const [courseItems, setCourseItems] = useState<any[]>([]);
  const [allStaff, setAllStaff] = useState<any[]>([]);
  const [canEdit, setCanEdit] = useState(false);

  // Fase 17 Módulo 1: Gestión de Cargos Institucionales (Conducción, Preceptor, Bibliotecaria, EOE)
  const [cargos, setCargos] = useState<any[]>([]);
  const [cargoCatFilter, setCargoCatFilter] = useState<string>("TODOS");
  const [showCargoModal, setShowCargoModal] = useState(false);
  const [savingCargo, setSavingCargo] = useState(false);
  const [cargoForm, setCargoForm] = useState({
    id: "",
    category: "Preceptor",
    cargoName: "PRECEPTOR/A",
    shift: "MAÑANA",
    staffId: "",
    revista: "TITULAR",
    scheduleText: "",
    cupof: "",
    newStaff: { lastName: "", firstName: "", dni: "", cuil: "", email: "", phone: "" },
    hasSubstitute: false,
    substituteStaffId: "",
    disableTitularEdit: true,
    newSubstitute: { lastName: "", firstName: "", dni: "", cuil: "", email: "", phone: "" },
  });

  // Base de datos Legajos de Docentes
  const [legajos, setLegajos] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [selectedLegajo, setSelectedLegajo] = useState<any>(null);
  const [legajoForm, setLegajoForm] = useState({
    id: "",
    lastName: "",
    firstName: "",
    dni: "",
    cuil: "",
    birthDate: "",
    email: "",
    phone: "",
    position: "DOCENTE",
    revista: "TITULAR",
    canEditApp: true,
    notes: "",
  });
  const [showNewLegajoModal, setShowNewLegajoModal] = useState(false);
  const [savingLegajo, setSavingLegajo] = useState(false);

  // Fase 5 Módulo 6: Sincronización de ACCESOS_APP_ESCUELA_45 (Google Drive) — Solo Conducción
  const [accesosConfig, setAccesosConfig] = useState<any>({
    folderUrl: "https://drive.google.com/drive/folders/1PoaZ92PAzpWRVmfy5TSDoEr0S51dpmDg",
    directFileUrl: "",
    lastSyncAt: null,
    lastFileName: null,
    lastStats: null,
  });
  const [syncingAccesos, setSyncingAccesos] = useState(false);
  const [showAccesosOpts, setShowAccesosOpts] = useState(false);
  const [accesosFile, setAccesosFile] = useState<File | null>(null);

  async function loadAccesosConfig() {
    const r = await fetch("/api/accesos-sync", { cache: "no-store" });
    if (r.ok) {
      const d = await r.json();
      if (d.config) setAccesosConfig(d.config);
    }
  }

  async function handleSyncAccesosFromDrive() {
    setSyncingAccesos(true);
    setMsg(null);
    const res = await fetch("/api/accesos-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        folderUrl: accesosConfig.folderUrl,
        directFileUrl: accesosConfig.directFileUrl,
      }),
    });
    const d = await res.json();
    setSyncingAccesos(false);
    if (!res.ok) {
      if (d.config) setAccesosConfig(d.config);
      setShowAccesosOpts(true);
      setMsg(d.error || "No se pudo sincronizar ACCESOS_APP_ESCUELA_45 desde Google Drive.");
    } else {
      setAccesosConfig(d.config);
      const st = d.stats;
      setMsg(
        `ACCESOS_APP_ESCUELA_45 sincronizado (${st.totalProcessed} registros): ${st.staffInserted} legajos nuevos, ${st.staffUpdated} actualizados, ${st.usersInvited} correos @abc.gob.ar pre-autorizados (acreditación al ingresar).`,
      );
      loadTeacherLegajos();
    }
  }

  async function handleUploadAccesosFile(e: React.FormEvent) {
    e.preventDefault();
    if (!accesosFile) return;
    setSyncingAccesos(true);
    setMsg(null);
    const fd = new FormData();
    fd.append("file", accesosFile);
    const res = await fetch("/api/accesos-sync", { method: "POST", body: fd });
    const d = await res.json();
    setSyncingAccesos(false);
    if (!res.ok) setMsg(`Error al importar ACCESOS_APP_ESCUELA_45: ${d.error}`);
    else {
      setAccesosConfig(d.config);
      setAccesosFile(null);
      const st = d.stats;
      setMsg(
        `Archivo ACCESOS_APP_ESCUELA_45 procesado (${st.totalProcessed} registros): ${st.staffInserted} legajos nuevos, ${st.staffUpdated} actualizados, ${st.usersInvited} cuentas @abc.gob.ar habilitadas para acreditación.`,
      );
      loadTeacherLegajos();
    }
  }

  // Importación POFA
  const [draft, setDraft] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  // Modal Editar Docente, Horario y Suplente de una Materia
  const [editItem, setEditItem] = useState<any>(null);
  const [editStaffId, setEditStaffId] = useState("");
  const [newTeacherLast, setNewTeacherLast] = useState("");
  const [newTeacherFirst, setNewTeacherFirst] = useState("");
  const [editRevista, setEditRevista] = useState("TITULAR");
  const [editSlots, setEditSlots] = useState<{ dia: string; horario: string; turno: string }[]>([]);

  // Campos de Suplencia (Fase 3 Punto 4b)
  const [hasSubstitute, setHasSubstitute] = useState(false);
  const [substituteStaffId, setSubstituteStaffId] = useState("");
  const [disableTitularEdit, setDisableTitularEdit] = useState(true);
  const [newSubForm, setNewSubForm] = useState({
    lastName: "",
    firstName: "",
    dni: "",
    cuil: "",
    birthDate: "",
    email: "",
    phone: "",
  });

  async function loadCourseSubjects(secId?: string) {
    const url = secId ? `/api/course-subjects?sectionId=${secId}` : "/api/course-subjects";
    const res = await fetch(url);
    if (!res.ok) return;
    const d = await res.json();
    setSections(d.sections ?? []);
    setAllStaff(d.staff ?? []);
    setCanEdit(Boolean(d.canEdit));
    if (!secId && d.sections?.[0]?.id) {
      setSelectedSectionId(d.sections[0].id);
      setCourseItems((d.items ?? []).filter((i: any) => i.sectionId === d.sections[0].id));
    } else {
      setCourseItems(d.items ?? []);
    }
  }

  async function loadTeacherLegajos() {
    const res = await fetch("/api/teacher-legajos");
    if (!res.ok) return;
    const d = await res.json();
    setLegajos(d.legajos ?? []);
    setCanEdit(Boolean(d.canEdit));
    if (selectedLegajo) {
      const refreshed = (d.legajos ?? []).find((l: any) => l.id === selectedLegajo.id);
      if (refreshed) setSelectedLegajo(refreshed);
    }
  }

  async function loadCargos() {
    const res = await fetch("/api/staff-cargos", { cache: "no-store" });
    if (!res.ok) return;
    const d = await res.json();
    setCargos(d.cargos ?? []);
    if (d.staff?.length) setAllStaff(d.staff);
    setCanEdit(Boolean(d.canEdit));
  }

  useEffect(() => {
    loadCourseSubjects();
    loadTeacherLegajos();
    loadCargos();
    loadAccesosConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedSectionId) loadCourseSubjects(selectedSectionId);
  }, [selectedSectionId]);

  function openEditModal(item: any) {
    setEditItem(item);
    setEditStaffId(item.staffId ?? "");
    setNewTeacherLast("");
    setNewTeacherFirst("");
    setEditRevista(item.revista ?? "TITULAR");
    setHasSubstitute(Boolean(item.hasSubstitute));
    setSubstituteStaffId(item.substituteStaffId ?? "");
    setDisableTitularEdit(true);
    setNewSubForm({
      lastName: "",
      firstName: "",
      dni: "",
      cuil: "",
      birthDate: "",
      email: "",
      phone: "",
    });
    setEditSlots(
      Array.isArray(item.schedule) && item.schedule.length
        ? item.schedule.map((s: any) => ({
            dia: s.dia ?? "Lunes",
            horario: s.horario ?? "07:30 a 09:30",
            turno: s.turno ?? item.shift ?? "MAÑANA",
          }))
        : [],
    );
  }

  async function saveAssignment(e: React.FormEvent) {
    e.preventDefault();
    if (!editItem) return;
    const res = await fetch("/api/course-subjects", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        courseSubjectId: editItem.courseSubjectId,
        assignmentId: editItem.assignmentId,
        staffId: editStaffId || null,
        newStaffLastName: !editStaffId ? newTeacherLast : undefined,
        newStaffFirstName: !editStaffId ? newTeacherFirst : undefined,
        revista: editRevista,
        schedule: editSlots,
        hasSubstitute,
        substituteStaffId: hasSubstitute ? substituteStaffId || null : null,
        newSubstitute: hasSubstitute && !substituteStaffId ? newSubForm : null,
        disableTitularEdit: hasSubstitute ? disableTitularEdit : false,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg(`Error: ${d.error}`);
      return;
    }
    setMsg(
      hasSubstitute
        ? `Asignación y suplencia actualizadas para ${editItem.subjectName}. ${
            d.createdSubstituteAccount
              ? "Se creó automáticamente el Legajo del Suplente y se habilitó su acceso @abc.gob.ar a la app."
              : "Legajo del suplente vinculado."
          }`
        : `Docente y horario actualizados para ${editItem.subjectName} (${editItem.yearLevel}° ${editItem.divisionLetter}).`,
    );
    setEditItem(null);
    loadCourseSubjects(selectedSectionId);
    loadTeacherLegajos();
  }

  function openLegajoDrawer(leg: any) {
    setSelectedLegajo(leg);
    setLegajoForm({
      id: leg.id,
      lastName: leg.lastName ?? "",
      firstName: leg.firstName ?? "",
      dni: leg.dni ?? "",
      cuil: leg.cuil ?? "",
      birthDate: leg.birthDate ?? "",
      email: leg.email ?? "",
      phone: leg.phone ?? "",
      position: leg.position ?? "DOCENTE",
      revista: leg.revista ?? "TITULAR",
      canEditApp: leg.canEditApp !== false,
      notes: leg.notes ?? "",
    });
  }

  async function handleSaveLegajo(e: React.FormEvent) {
    e.preventDefault();
    setSavingLegajo(true);
    setMsg(null);
    const isNew = !legajoForm.id;
    const res = await fetch("/api/teacher-legajos", {
      method: isNew ? "POST" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(legajoForm),
    });
    const d = await res.json();
    setSavingLegajo(false);
    if (!res.ok) {
      setMsg(`Error: ${d.error}`);
      return;
    }
    setMsg(
      isNew
        ? "Nuevo Legajo Docente creado y habilitado."
        : "Legajo Docente y permisos de edición actualizados correctamente.",
    );
    setShowNewLegajoModal(false);
    await loadTeacherLegajos();
    await loadCargos();
    await loadCourseSubjects(selectedSectionId);
  }

  function openNewCargoModal() {
    setCargoForm({
      id: "",
      category: "Preceptor",
      cargoName: "PRECEPTOR/A",
      shift: "MAÑANA",
      staffId: "",
      revista: "TITULAR",
      scheduleText: "",
      cupof: "",
      newStaff: { lastName: "", firstName: "", dni: "", cuil: "", email: "", phone: "" },
      hasSubstitute: false,
      substituteStaffId: "",
      disableTitularEdit: true,
      newSubstitute: { lastName: "", firstName: "", dni: "", cuil: "", email: "", phone: "" },
    });
    setShowCargoModal(true);
  }

  function openEditCargoModal(c: any) {
    setCargoForm({
      id: c.id,
      category: c.category ?? "Preceptor",
      cargoName: c.cargoName ?? "PRECEPTOR/A",
      shift: c.shift ?? "MAÑANA",
      staffId: c.staffId ?? "",
      revista: c.revista ?? "TITULAR",
      scheduleText: c.scheduleText ?? "",
      cupof: c.cupof ?? "",
      newStaff: { lastName: "", firstName: "", dni: "", cuil: "", email: "", phone: "" },
      hasSubstitute: Boolean(c.hasSubstitute),
      substituteStaffId: c.substituteStaffId ?? "",
      disableTitularEdit: true,
      newSubstitute: { lastName: "", firstName: "", dni: "", cuil: "", email: "", phone: "" },
    });
    setShowCargoModal(true);
  }

  async function handleSaveCargo(e: React.FormEvent) {
    e.preventDefault();
    setSavingCargo(true);
    setMsg(null);
    const isEdit = Boolean(cargoForm.id);
    const res = await fetch("/api/staff-cargos", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cargoForm),
    });
    const d = await res.json();
    setSavingCargo(false);
    if (!res.ok) {
      setMsg(`Error: ${d.error}`);
      return;
    }
    setMsg(
      isEdit
        ? `Cargo institucional "${cargoForm.cargoName}" (${cargoForm.category}) actualizado correctamente.`
        : `Cargo institucional "${cargoForm.cargoName}" (${cargoForm.category}) creado correctamente.`,
    );
    setShowCargoModal(false);
    await loadCargos();
    await loadTeacherLegajos();
  }

  async function handleDeleteCargo(c: any) {
    if (!window.confirm(`¿Eliminar el cargo "${c.cargoName}" (${c.category})?`)) return;
    const res = await fetch(`/api/staff-cargos?id=${encodeURIComponent(c.id)}`, { method: "DELETE" });
    if (res.ok) {
      setMsg(`Cargo "${c.cargoName}" eliminado.`);
      loadCargos();
    }
  }

  async function handleQuickToggleEditPermission(leg: any) {
    if (!canEdit) return;
    const nextVal = !leg.canEditApp;
    const res = await fetch("/api/teacher-legajos", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: leg.id, canEditApp: nextVal }),
    });
    if (res.ok) {
      setMsg(
        `Permiso de edición en la app ${nextVal ? "HABILITADO" : "DENEGADO (Licencia / Solo lectura)"} para ${leg.lastName}, ${leg.firstName}.`,
      );
      loadTeacherLegajos();
    }
  }

  async function handleUploadPofa(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setMsg(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/pofa", { method: "POST", body: fd });
    const d = await res.json();
    setUploading(false);
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setDraft(d.importDraft);
      setTab("pofa");
      setMsg(`POFA interpretada (${d.importDraft.rows?.length ?? 0} filas). Revise las asignaciones antes de confirmar.`);
    }
  }

  async function confirmDraft() {
    if (!draft) return;
    const res = await fetch("/api/pofa", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ importId: draft.id }),
    });
    const d = await res.json();
    if (!res.ok) setMsg(`Error al confirmar: ${d.error}`);
    else {
      setMsg(`POFA confirmada e incorporada a la base de datos (${d.applied} asignaciones aplicadas).`);
      setDraft(null);
      loadTeacherLegajos();
      loadCourseSubjects(selectedSectionId);
    }
  }

  const filteredLegajos = legajos.filter((s) =>
    `${s.lastName} ${s.firstName} ${s.cuil ?? ""} ${s.dni ?? ""} ${s.email ?? ""} ${s.position ?? ""}`
      .toLowerCase()
      .includes(q.toLowerCase()),
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Docentes, Legajos Integrales, Suplencias y POFA</h1>
          <p className="text-sm text-slate-400">
            Gestión de horarios, alta automática de suplentes con legajo y acceso @abc.gob.ar, y seguimiento integral docente.
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={openNewCargoModal}
              className="min-h-[42px] px-4 rounded-xl bg-teal-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">work</span>
              <span>Nuevo Cargo Institucional</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setLegajoForm({
                  id: "",
                  lastName: "",
                  firstName: "",
                  dni: "",
                  cuil: "",
                  birthDate: "",
                  email: "",
                  phone: "",
                  position: "DOCENTE",
                  revista: "TITULAR",
                  canEditApp: true,
                  notes: "",
                });
                setShowNewLegajoModal(true);
              }}
              className="min-h-[42px] px-4 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">person_add</span>
              <span>Nuevo Legajo Personal</span>
            </button>
            <label className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-600 text-slate-950 font-semibold text-xs flex items-center gap-2 cursor-pointer">
              <span className="material-symbols-outlined text-[18px]">upload_file</span>
              <span>{uploading ? "Interpretando POFA..." : "Importar POFA (Excel / CSV)"}</span>
              <input type="file" accept=".xlsx,.csv" onChange={handleUploadPofa} className="hidden" />
            </label>
          </div>
        )}
      </div>

      {msg && (
        <div className="rounded-xl bg-cyan-950/60 border border-cyan-400/40 px-4 py-3 text-sm text-cyan-100 flex items-center justify-between gap-2">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-xs underline cursor-pointer">
            Cerrar
          </button>
        </div>
      )}

      {/* Pestañas */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab("cursos")}
          className={`min-h-[40px] px-4 rounded-xl text-xs font-bold border cursor-pointer ${
            tab === "cursos"
              ? "bg-cyan-500/20 border-cyan-400 text-cyan-200"
              : "bg-slate-900/60 border-slate-700 text-slate-400"
          }`}
        >
          1. Horas Cátedra / Materias por Curso
        </button>
        <button
          type="button"
          onClick={() => setTab("cargos")}
          className={`min-h-[40px] px-4 rounded-xl text-xs font-bold border cursor-pointer ${
            tab === "cargos"
              ? "bg-teal-500/20 border-teal-400 text-teal-200"
              : "bg-slate-900/60 border-slate-700 text-slate-400"
          }`}
        >
          2. Cargos Institucionales ({cargos.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("legajos")}
          className={`min-h-[40px] px-4 rounded-xl text-xs font-bold border cursor-pointer ${
            tab === "legajos"
              ? "bg-cyan-500/20 border-cyan-400 text-cyan-200"
              : "bg-slate-900/60 border-slate-700 text-slate-400"
          }`}
        >
          3. Base de Datos: Legajos de Personal ({legajos.length})
        </button>
        {draft && (
          <button
            type="button"
            onClick={() => setTab("pofa")}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-bold border cursor-pointer ${
              tab === "pofa"
                ? "bg-amber-500/20 border-amber-400 text-amber-200"
                : "bg-slate-900/60 border-slate-700 text-amber-300"
            }`}
          >
            4. Revisión Borrador POFA
          </button>
        )}
      </div>

      {/* ────── PESTAÑA 1: MATERIAS, HORARIOS Y SUPLENCIAS POR CURSO ────── */}
      {tab === "cursos" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {sections.map((s) => {
              const active = s.id === selectedSectionId;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedSectionId(s.id)}
                  className={`min-h-[42px] px-4 rounded-xl text-sm font-bold border transition cursor-pointer ${
                    active
                      ? "bg-cyan-500/25 border-cyan-400 text-cyan-200 shadow-[0_0_14px_rgba(0,240,255,0.22)]"
                      : "bg-slate-900/70 border-slate-700 text-slate-300 hover:border-cyan-400/40"
                  }`}
                >
                  {s.yearLevel}° {s.divisionLetter} <span className="text-xs font-normal opacity-80">({s.shift})</span>
                </button>
              );
            })}
          </div>

          <div className="glass-panel rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-900/70 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="text-left px-4 py-3">Materia</th>
                    <th className="text-left px-4 py-3">Docente Titular / Asignado</th>
                    <th className="text-left px-4 py-3">Suplente Activo</th>
                    <th className="text-left px-4 py-3">Días y Horarios</th>
                    {canEdit && <th className="text-right px-4 py-3">Acción</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {courseItems.map((item) => {
                    const slots: any[] = Array.isArray(item.schedule) ? item.schedule : [];
                    return (
                      <tr
                        key={`${item.courseSubjectId}-${item.assignmentId ?? "none"}`}
                        className="hover:bg-slate-800/40"
                      >
                        <td className="px-4 py-3 font-semibold">{item.subjectName}</td>
                        <td className="px-4 py-3">
                          {item.teacherLastName ? (
                            <div>
                              <span>
                                {item.teacherLastName}, {item.teacherFirstName}
                              </span>
                              <span className="ml-2 text-[10px] font-mono text-slate-400">
                                ({item.revista ?? "TITULAR"})
                              </span>
                            </div>
                          ) : (
                            <span className="text-amber-300 text-xs">SIN DESIGNAR</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {item.hasSubstitute && item.substituteLastName ? (
                            <div className="inline-flex flex-col">
                              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 text-xs font-bold w-fit">
                                Suplente: {item.substituteLastName}, {item.substituteFirstName}
                              </span>
                              {item.substituteEmail && (
                                <span className="text-[10px] font-mono text-slate-400 mt-0.5">
                                  {item.substituteEmail}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-500">Sin suplente</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {slots.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {slots.map((sl, i) => (
                                <span
                                  key={i}
                                  className="px-2 py-0.5 rounded-lg bg-slate-900 border border-cyan-500/30 text-xs font-mono text-cyan-200"
                                >
                                  {sl.dia} {sl.horario}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-500">Sin horario cargado</span>
                          )}
                        </td>
                        {canEdit && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 text-xs font-semibold cursor-pointer"
                            >
                              Editar Docente / Horario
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
        </div>
      )}

      {/* ────── PESTAÑA 2: CARGOS INSTITUCIONALES (Conducción · Preceptor · Bibliotecaria · EOE — Fase 17 Módulo 1) ────── */}
      {tab === "cargos" && (
        <div className="space-y-4">
          <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase text-slate-300 mr-1">Categoría de Cargo:</span>
              {["TODOS", ...CARGO_CATEGORIES].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCargoCatFilter(cat)}
                  className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    cargoCatFilter === cat
                      ? "bg-teal-400 text-slate-950 border-teal-300"
                      : "bg-slate-900 border-slate-700 text-slate-300 hover:border-teal-400/50"
                  }`}
                >
                  {cat === "TODOS" ? `Todos los Cargos (${cargos.length})` : `${cat} (${cargos.filter((c) => c.category === cat).length})`}
                </button>
              ))}
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={openNewCargoModal}
                className="min-h-[38px] px-4 rounded-xl bg-teal-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                + Agregar Cargo Institucional
              </button>
            )}
          </div>

          <div className="glass-panel rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-900/80 uppercase text-slate-400">
                  <tr>
                    <th className="text-left px-4 py-3">Categoría</th>
                    <th className="text-left px-4 py-3">Cargo / Función</th>
                    <th className="text-left px-4 py-3">Turno / Horario</th>
                    <th className="text-left px-4 py-3">Agente Designado (Revista)</th>
                    <th className="text-left px-4 py-3">Suplente Activo</th>
                    {canEdit && <th className="text-right px-4 py-3">Acciones</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {cargos
                    .filter((c) => cargoCatFilter === "TODOS" || c.category === cargoCatFilter)
                    .map((c) => (
                      <tr key={c.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold border bg-teal-500/15 border-teal-400/45 text-teal-200">
                            {c.category}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-bold text-sm text-white">
                          {c.cargoName}
                          {c.cupof && <span className="ml-2 font-mono text-[10px] text-slate-400">CUPOF {c.cupof}</span>}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-300">
                          <div>Turno {c.shift}</div>
                          {c.scheduleText && <div className="text-[11px] text-slate-400">{c.scheduleText}</div>}
                        </td>
                        <td className="px-4 py-3">
                          {c.titularName ? (
                            <div>
                              <span className="font-semibold text-white">{c.titularName}</span>
                              <span className="ml-2 font-mono text-[10px] text-cyan-300">({c.revista})</span>
                              {c.titularEmail && (
                                <div className="font-mono text-[11px] text-slate-400">{c.titularEmail}</div>
                              )}
                            </div>
                          ) : (
                            <span className="text-amber-300">VACANTE / SIN DESIGNAR</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {c.hasSubstitute && c.substituteName ? (
                            <div className="inline-flex flex-col">
                              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 font-bold w-fit">
                                Suplente: {c.substituteName}
                              </span>
                              {c.substituteEmail && (
                                <span className="font-mono text-[10px] text-slate-400 mt-0.5">{c.substituteEmail}</span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-500">Sin suplente</span>
                          )}
                        </td>
                        {canEdit && (
                          <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditCargoModal(c)}
                              className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 font-bold cursor-pointer"
                            >
                              Editar / Suplente
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCargo(c)}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/40 text-rose-200 font-semibold cursor-pointer"
                            >
                              Eliminar
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  {cargos.filter((c) => cargoCatFilter === "TODOS" || c.category === cargoCatFilter).length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No hay cargos registrados en esta categoría.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ────── MODAL ALTA / EDICIÓN DE CARGO INSTITUCIONAL ────── */}
      {showCargoModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSaveCargo} className="w-full max-w-2xl glass-panel rounded-2xl p-6 space-y-4 my-6 border border-teal-400/45">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-mono text-teal-300">POFA — CARGOS INSTITUCIONALES E.E.S. N° 45</span>
                <h2 className="text-lg font-bold">
                  {cargoForm.id ? "Editar Cargo Institucional y Suplencia" : "Registrar Nuevo Cargo Institucional"}
                </h2>
              </div>
              <button type="button" onClick={() => setShowCargoModal(false)} className="text-slate-400 cursor-pointer">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="text-slate-400">Categoría Oficial *</label>
                <select
                  value={cargoForm.category}
                  onChange={(e) => {
                    const cat = e.target.value;
                    const defaultName =
                      cat === "Conducción"
                        ? "DIRECTOR/A"
                        : cat === "Preceptor"
                          ? "PRECEPTOR/A"
                          : cat === "Bibliotecaria"
                            ? "BIBLIOTECARIA/O"
                            : "ORIENTADOR/A EDUCACIONAL (EOE)";
                    setCargoForm({ ...cargoForm, category: cat, cargoName: cargoForm.id ? cargoForm.cargoName : defaultName });
                  }}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-teal-400/50 px-3 font-bold text-teal-100"
                >
                  {CARGO_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400">Denominación del Cargo *</label>
                <input
                  required
                  value={cargoForm.cargoName}
                  onChange={(e) => setCargoForm({ ...cargoForm, cargoName: e.target.value })}
                  placeholder="Ej. SECRETARIO/A, PRECEPTOR/A, BIBLIOTECARIA..."
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
              <div>
                <label className="text-slate-400">Turno</label>
                <select
                  value={cargoForm.shift}
                  onChange={(e) => setCargoForm({ ...cargoForm, shift: e.target.value })}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  <option value="MAÑANA">MAÑANA</option>
                  <option value="TARDE">TARDE</option>
                  <option value="AMBOS">AMBOS TURNOS</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="text-slate-400">Personal Designado en el Cargo</label>
                <select
                  value={cargoForm.staffId}
                  onChange={(e) => setCargoForm({ ...cargoForm, staffId: e.target.value })}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  <option value="">+ Dar de alta nuevo agente (crea Legajo y acceso @abc.gob.ar)...</option>
                  {allStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.lastName}, {s.firstName} ({s.position ?? "PERSONAL"})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400">Situación de Revista</label>
                <select
                  value={cargoForm.revista}
                  onChange={(e) => setCargoForm({ ...cargoForm, revista: e.target.value })}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  <option value="TITULAR">TITULAR</option>
                  <option value="PROVISIONAL">PROVISIONAL</option>
                  <option value="SUPLENTE">SUPLENTE</option>
                </select>
              </div>
            </div>

            {!cargoForm.staffId && (
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <input
                  placeholder="Apellido nuevo agente"
                  value={cargoForm.newStaff.lastName}
                  onChange={(e) => setCargoForm({ ...cargoForm, newStaff: { ...cargoForm.newStaff, lastName: e.target.value } })}
                  className="min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-2.5"
                />
                <input
                  placeholder="Nombre nuevo agente"
                  value={cargoForm.newStaff.firstName}
                  onChange={(e) => setCargoForm({ ...cargoForm, newStaff: { ...cargoForm.newStaff, firstName: e.target.value } })}
                  className="min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-2.5"
                />
                <input
                  type="email"
                  placeholder="correo@abc.gob.ar"
                  value={cargoForm.newStaff.email}
                  onChange={(e) => setCargoForm({ ...cargoForm, newStaff: { ...cargoForm.newStaff, email: e.target.value } })}
                  className="min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 font-mono"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-slate-400">Horario / Cursos asignados (opcional)</label>
                <input
                  value={cargoForm.scheduleText}
                  onChange={(e) => setCargoForm({ ...cargoForm, scheduleText: e.target.value })}
                  placeholder="Ej. Lunes a Viernes 07:30 a 12:00 · Cursos 1°A y 2°A"
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
              <div>
                <label className="text-slate-400">CUPOF (opcional)</label>
                <input
                  value={cargoForm.cupof}
                  onChange={(e) => setCargoForm({ ...cargoForm, cupof: e.target.value })}
                  placeholder="Identificador CUPOF POFA"
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                />
              </div>
            </div>

            <div className="rounded-xl bg-amber-950/25 border border-amber-400/40 p-3.5 space-y-2.5 text-xs">
              <label className="flex items-center gap-2 font-bold text-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cargoForm.hasSubstitute}
                  onChange={(e) => setCargoForm({ ...cargoForm, hasSubstitute: e.target.checked })}
                  className="accent-amber-400"
                />
                <span>¿El cargo tiene suplente activo?</span>
              </label>

              {cargoForm.hasSubstitute && (
                <div className="space-y-2.5">
                  <select
                    value={cargoForm.substituteStaffId}
                    onChange={(e) => setCargoForm({ ...cargoForm, substituteStaffId: e.target.value })}
                    className="w-full min-h-[38px] rounded-xl bg-slate-950 border border-amber-400/40 px-3"
                  >
                    <option value="">+ Registrar nuevo suplente (genera legajo y acceso @abc.gob.ar)...</option>
                    {allStaff
                      .filter((s) => s.id !== cargoForm.staffId)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.lastName}, {s.firstName} ({s.email || "sin correo"})
                        </option>
                      ))}
                  </select>

                  {!cargoForm.substituteStaffId && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        required
                        placeholder="Apellido suplente *"
                        value={cargoForm.newSubstitute.lastName}
                        onChange={(e) =>
                          setCargoForm({
                            ...cargoForm,
                            newSubstitute: { ...cargoForm.newSubstitute, lastName: e.target.value },
                          })
                        }
                        className="min-h-[36px] rounded-lg bg-slate-950 border border-slate-700 px-2.5"
                      />
                      <input
                        required
                        placeholder="Nombre suplente *"
                        value={cargoForm.newSubstitute.firstName}
                        onChange={(e) =>
                          setCargoForm({
                            ...cargoForm,
                            newSubstitute: { ...cargoForm.newSubstitute, firstName: e.target.value },
                          })
                        }
                        className="min-h-[36px] rounded-lg bg-slate-950 border border-slate-700 px-2.5"
                      />
                      <input
                        type="email"
                        placeholder="suplente@abc.gob.ar"
                        value={cargoForm.newSubstitute.email}
                        onChange={(e) =>
                          setCargoForm({
                            ...cargoForm,
                            newSubstitute: { ...cargoForm.newSubstitute, email: e.target.value },
                          })
                        }
                        className="min-h-[36px] rounded-lg bg-slate-950 border border-amber-400/50 px-2.5 font-mono"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowCargoModal(false)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-800 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingCargo}
                className="min-h-[40px] px-5 rounded-xl bg-teal-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                {savingCargo ? "Guardando..." : "Guardar Cargo Institucional"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ────── PESTAÑA 3: BASE DE DATOS DE LEGAJOS DE DOCENTES Y CARGOS ────── */}
      {tab === "legajos" && (
        <div className="space-y-4">
          {/* Panel exclusivo Conducción: Importación desde ACCESOS_APP_ESCUELA_45 en Google Drive */}
          {canEdit && (
            <div className="glass-panel rounded-2xl p-4 border border-cyan-400/35 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold text-white">
                      Fuente de Legajos y Correos Institucionales: ACCESOS_APP_ESCUELA_45 (Google Drive)
                    </h2>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-400/35">
                      SEPARADO DEL MATRICULADOR
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Carpeta Drive:{" "}
                    <a
                      href={accesosConfig.folderUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-cyan-300 underline font-mono break-all"
                    >
                      {accesosConfig.folderUrl}
                    </a>
                  </p>
                  <p className="text-[11px] font-mono text-slate-400">
                    {accesosConfig.lastSyncAt
                      ? `Última sincronización: ${new Date(accesosConfig.lastSyncAt).toLocaleString("es-AR")} · Archivo: ${
                          accesosConfig.lastFileName ?? "ACCESOS_APP_ESCUELA_45"
                        } · Procesados: ${accesosConfig.lastStats?.totalProcessed ?? 0}`
                      : "Importa legajos docentes, habilita correos @abc.gob.ar (acreditación al ingresar) y asigna materias/cargos según clasificación."}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={syncingAccesos}
                    onClick={handleSyncAccesosFromDrive}
                    className="min-h-[38px] px-4 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[17px]">sync</span>
                    <span>{syncingAccesos ? "Sincronizando..." : "Sincronizar ACCESOS_APP desde Drive"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAccesosOpts((v) => !v)}
                    className="min-h-[38px] px-3 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                  >
                    Enlace / Subir Copia
                  </button>
                </div>
              </div>

              {showAccesosOpts && (
                <div className="border-t border-slate-800 pt-3 grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                  <div className="space-y-2">
                    <label className="text-slate-400">Enlace directo opcional al Google Sheet ACCESOS_APP_ESCUELA_45</label>
                    <div className="flex gap-2">
                      <input
                        value={accesosConfig.directFileUrl ?? ""}
                        onChange={(e) => setAccesosConfig({ ...accesosConfig, directFileUrl: e.target.value })}
                        placeholder="https://docs.google.com/spreadsheets/d/..."
                        className="flex-1 min-h-[36px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch("/api/accesos-sync", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              mode: "config",
                              folderUrl: accesosConfig.folderUrl,
                              directFileUrl: accesosConfig.directFileUrl,
                            }),
                          });
                          setMsg("Enlace directo de ACCESOS_APP_ESCUELA_45 guardado.");
                        }}
                        className="px-3 rounded-xl bg-slate-800 border border-cyan-400/40 text-cyan-300 font-bold cursor-pointer"
                      >
                        Guardar
                      </button>
                    </div>
                  </div>
                  <form onSubmit={handleUploadAccesosFile} className="space-y-2">
                    <label className="text-slate-400">Subir copia de ACCESOS_APP_ESCUELA_45 (.xlsx o .csv)</label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="file"
                        accept=".xlsx,.csv,.txt"
                        onChange={(e) => setAccesosFile(e.target.files?.[0] ?? null)}
                        className="text-xs text-slate-300"
                      />
                      <button
                        type="submit"
                        disabled={!accesosFile || syncingAccesos}
                        className="px-3.5 py-1.5 rounded-xl bg-emerald-400 text-slate-950 font-bold cursor-pointer disabled:opacity-40"
                      >
                        Importar Legajos y Accesos
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar legajo docente por apellido, DNI, CUIT, correo @abc.gob.ar o cargo..."
              className="w-full max-w-lg min-h-[42px] rounded-xl bg-slate-900/80 border border-slate-700 px-3.5 text-sm"
            />
            <span className="text-xs font-mono text-slate-400">
              Mostrando <strong className="text-white">{filteredLegajos.length}</strong> legajos docentes
            </span>
          </div>

          <div className="glass-panel rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-900/80 uppercase text-slate-400">
                  <tr>
                    <th className="text-left px-3.5 py-3">Docente / Cargo</th>
                    <th className="text-left px-3.5 py-3">DNI / CUIT</th>
                    <th className="text-left px-3.5 py-3">Correo ABC / Celular</th>
                    <th className="text-center px-3 py-3">Cursos / Materias</th>
                    <th className="text-center px-3 py-3">Inasistencias</th>
                    <th className="text-center px-3 py-3">Toma de Lista</th>
                    <th className="text-center px-3 py-3">Calificó en Tiempo</th>
                    <th className="text-center px-3 py-3">Permiso Edición App</th>
                    <th className="text-right px-3.5 py-3">Legajo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredLegajos.map((leg) => {
                    const tr = leg.tracking;
                    return (
                      <tr key={leg.id} className="hover:bg-slate-800/40">
                        <td className="px-3.5 py-2.5">
                          <div className="font-bold text-sm text-white">
                            {leg.lastName}, {leg.firstName}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {leg.position} · {leg.revista || "—"}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 font-mono">
                          <div>DNI: {leg.dni || "—"}</div>
                          <div className="text-slate-400">CUIT: {leg.cuil || "—"}</div>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-mono text-cyan-300">{leg.email || "Sin correo @abc"}</div>
                          <div className="text-slate-400">Cel: {leg.phone || "—"}</div>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono">
                          <span className="text-white font-bold">{leg.coursesInCharge.length}</span> cursos ·{" "}
                          <span className="text-cyan-300 font-bold">{leg.assignments.length}</span> mat.
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full font-mono font-bold border ${
                              tr.absencesCount > 0
                                ? "bg-rose-500/20 border-rose-400/50 text-rose-200"
                                : "bg-emerald-500/15 border-emerald-400/30 text-emerald-300"
                            }`}
                          >
                            {tr.absencesCount}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono">
                          <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-200">
                            {tr.totalAttendanceClasses} clases
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          {tr.gradingTimeliness === "sin_cursos" ? (
                            <span className="text-slate-500">—</span>
                          ) : tr.gradingTimeliness === "en_tiempo_y_forma" ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-bold">
                              Sí ({tr.overallGradingPct ?? 100}%)
                            </span>
                          ) : tr.gradingTimeliness === "parcial" ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 font-bold">
                              Parcial ({tr.overallGradingPct}%)
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/50 text-rose-200 font-bold">
                              Pendiente (0%)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => handleQuickToggleEditPermission(leg)}
                            className={`px-2.5 py-1 rounded-full font-bold text-[10px] uppercase border cursor-pointer disabled:cursor-default ${
                              leg.canEditApp
                                ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                                : "bg-rose-500/25 border-rose-400/60 text-rose-200"
                            }`}
                          >
                            {leg.canEditApp ? "Permitido" : "Denegado (Lic.)"}
                          </button>
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => openLegajoDrawer(leg)}
                            className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 font-bold cursor-pointer"
                          >
                            Abrir Legajo
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ────── PESTAÑA 3: BORRADOR POFA ────── */}
      {tab === "pofa" && draft && (
        <div className="glass-panel rounded-2xl p-5 space-y-3 border-amber-400/40">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-amber-300">Revisión previa de POFA: {draft.filename}</h2>
              <p className="text-xs text-slate-400">
                Cargos: {draft.summary?.cargosCount ?? 0} · Asignaciones docentes: {draft.summary?.docentesCount ?? 0}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="px-3 py-2 rounded-xl bg-slate-800 text-xs cursor-pointer"
              >
                Descartar
              </button>
              <button
                type="button"
                onClick={confirmDraft}
                className="px-4 py-2 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Confirmar e Incorporar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ────── MODAL EDITAR DOCENTE / HORARIO Y ALTA AUTOMÁTICA DE SUPLENTE (Punto 4b) ────── */}
      {editItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={saveAssignment} className="w-full max-w-2xl glass-panel rounded-2xl p-6 space-y-4 my-6">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-mono text-cyan-300">
                  {editItem.yearLevel}° {editItem.divisionLetter} ({editItem.shift})
                </span>
                <h2 className="text-lg font-bold">{editItem.subjectName}</h2>
              </div>
              <button type="button" onClick={() => setEditItem(null)} className="text-slate-400 cursor-pointer">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="space-y-4 text-sm max-h-[72vh] overflow-y-auto pr-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-xs text-slate-400">Docente Titular / Asignado</label>
                  <select
                    value={editStaffId}
                    onChange={(e) => setEditStaffId(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  >
                    <option value="">+ Dar de alta nuevo docente titular...</option>
                    {allStaff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.lastName}, {s.firstName} ({s.position ?? "DOCENTE"})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs text-slate-400">Situación de Revista</label>
                  <select
                    value={editRevista}
                    onChange={(e) => setEditRevista(e.target.value)}
                    className="mt-1 w-full min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  >
                    <option value="TITULAR">TITULAR</option>
                    <option value="TITULAR INTERINO">TITULAR INTERINO</option>
                    <option value="PROVISIONAL">PROVISIONAL</option>
                    <option value="SUPLENTE">SUPLENTE</option>
                  </select>
                </div>
              </div>

              {!editStaffId && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    placeholder="Apellido nuevo docente *"
                    value={newTeacherLast}
                    onChange={(e) => setNewTeacherLast(e.target.value)}
                    className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  />
                  <input
                    placeholder="Nombre nuevo docente"
                    value={newTeacherFirst}
                    onChange={(e) => setNewTeacherFirst(e.target.value)}
                    className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  />
                </div>
              )}

              {/* BLOQUE DE GESTIÓN DE SUPLENTES */}
              <div className="rounded-2xl bg-amber-950/25 border border-amber-400/40 p-4 space-y-3">
                <label className="flex items-center gap-2.5 font-bold text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasSubstitute}
                    onChange={(e) => setHasSubstitute(e.target.checked)}
                    className="w-4 h-4 accent-amber-400"
                  />
                  <span>¿El docente titular tiene suplente activo en esta materia?</span>
                </label>

                {hasSubstitute && (
                  <div className="space-y-3 pt-1">
                    <div>
                      <label className="text-xs text-slate-300">
                        Seleccionar suplente existente o registrar nuevo suplente (crea Legajo y habilita acceso automáticamente)
                      </label>
                      <select
                        value={substituteStaffId}
                        onChange={(e) => setSubstituteStaffId(e.target.value)}
                        className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-950 border border-amber-400/40 px-3 text-xs"
                      >
                        <option value="">+ Registrar nuevo docente suplente (generar nuevo Legajo y acceso App)...</option>
                        {allStaff
                          .filter((s) => s.id !== editStaffId)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.lastName}, {s.firstName} ({s.email || "sin correo"})
                            </option>
                          ))}
                      </select>
                    </div>

                    {!substituteStaffId && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <input
                          required
                          placeholder="Apellido del suplente *"
                          value={newSubForm.lastName}
                          onChange={(e) => setNewSubForm({ ...newSubForm, lastName: e.target.value })}
                          className="min-h-[38px] rounded-xl bg-slate-950 border border-slate-700 px-3"
                        />
                        <input
                          required
                          placeholder="Nombre del suplente *"
                          value={newSubForm.firstName}
                          onChange={(e) => setNewSubForm({ ...newSubForm, firstName: e.target.value })}
                          className="min-h-[38px] rounded-xl bg-slate-950 border border-slate-700 px-3"
                        />
                        <input
                          placeholder="DNI del suplente"
                          value={newSubForm.dni}
                          onChange={(e) => setNewSubForm({ ...newSubForm, dni: e.target.value })}
                          className="min-h-[38px] rounded-xl bg-slate-950 border border-slate-700 px-3"
                        />
                        <input
                          placeholder="CUIT / CUIL del suplente"
                          value={newSubForm.cuil}
                          onChange={(e) => setNewSubForm({ ...newSubForm, cuil: e.target.value })}
                          className="min-h-[38px] rounded-xl bg-slate-950 border border-slate-700 px-3"
                        />
                        <div>
                          <label className="text-[11px] text-slate-400">Fecha de nacimiento</label>
                          <input
                            type="date"
                            value={newSubForm.birthDate}
                            onChange={(e) => setNewSubForm({ ...newSubForm, birthDate: e.target.value })}
                            className="mt-0.5 w-full min-h-[38px] rounded-xl bg-slate-950 border border-slate-700 px-3"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400">Celular</label>
                          <input
                            placeholder="Ej: 11 5555-5555"
                            value={newSubForm.phone}
                            onChange={(e) => setNewSubForm({ ...newSubForm, phone: e.target.value })}
                            className="mt-0.5 w-full min-h-[38px] rounded-xl bg-slate-950 border border-slate-700 px-3"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-[11px] text-amber-200 font-semibold">
                            Correo institucional @abc.gob.ar (habilita ingreso inmediato a la App)
                          </label>
                          <input
                            type="email"
                            placeholder="docente.suplente@abc.gob.ar"
                            value={newSubForm.email}
                            onChange={(e) => setNewSubForm({ ...newSubForm, email: e.target.value })}
                            className="mt-0.5 w-full min-h-[38px] rounded-xl bg-slate-950 border border-amber-400/50 px-3 font-mono"
                          />
                        </div>
                      </div>
                    )}

                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={disableTitularEdit}
                        onChange={(e) => setDisableTitularEdit(e.target.checked)}
                        className="accent-rose-400"
                      />
                      <span>
                        Pausar permiso de edición de asistencia/calificaciones al docente titular mientras dure la licencia
                      </span>
                    </label>
                  </div>
                )}
              </div>

              {/* HORARIOS */}
              <div className="space-y-2 border-t border-slate-800 pt-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase text-slate-300">Días y Horarios de Cursada</label>
                  <button
                    type="button"
                    onClick={() =>
                      setEditSlots((p) => [
                        ...p,
                        { dia: "Lunes", horario: "07:30 a 09:30", turno: editItem.shift ?? "MAÑANA" },
                      ])
                    }
                    className="text-xs px-2.5 py-1 rounded-lg bg-cyan-500/20 text-cyan-300 cursor-pointer"
                  >
                    + Agregar bloque
                  </button>
                </div>
                {editSlots.map((sl, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={sl.dia}
                      onChange={(e) =>
                        setEditSlots((p) => p.map((x, i) => (i === idx ? { ...x, dia: e.target.value } : x)))
                      }
                      className="col-span-4 min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-2 text-xs"
                    >
                      {DAYS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                    <input
                      value={sl.horario}
                      onChange={(e) =>
                        setEditSlots((p) => p.map((x, i) => (i === idx ? { ...x, horario: e.target.value } : x)))
                      }
                      placeholder="07:30 a 09:30"
                      className="col-span-4 min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-2 text-xs"
                    />
                    <select
                      value={sl.turno}
                      onChange={(e) =>
                        setEditSlots((p) => p.map((x, i) => (i === idx ? { ...x, turno: e.target.value } : x)))
                      }
                      className="col-span-3 min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-2 text-xs"
                    >
                      <option value="MAÑANA">MAÑANA</option>
                      <option value="TARDE">TARDE</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setEditSlots((p) => p.filter((_, i) => i !== idx))}
                      className="col-span-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-800 text-sm cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-5 rounded-xl bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer"
              >
                Guardar Asignación
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ────── DRAWER / MODAL LEGAJO INTEGRAL DOCENTE (Editar + Historial Automático) ────── */}
      {(selectedLegajo || showNewLegajoModal) && (
        <div className="fixed inset-0 z-50 bg-black/75 flex justify-end">
          <div className="w-full max-w-2xl glass-sidebar h-full overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-xs font-mono text-cyan-300">
                  {showNewLegajoModal ? "ALTA DE LEGAJO DOCENTE" : "LEGAJO INTEGRAL DOCENTE"}
                </span>
                <h2 className="text-xl font-bold">
                  {showNewLegajoModal
                    ? "Nuevo Legajo de Personal Docente"
                    : `${selectedLegajo.lastName}, ${selectedLegajo.firstName}`}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedLegajo(null);
                  setShowNewLegajoModal(false);
                }}
                className="p-2 rounded-xl bg-slate-800 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <form onSubmit={handleSaveLegajo} className="glass-panel rounded-2xl p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-cyan-200">Datos Personales, Laborales y Permisos</h3>
                {selectedLegajo?.hasAppAccount && (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 font-mono text-[10px]">
                    Cuenta App Vinculada
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-400">Apellido *</label>
                  <input
                    required
                    disabled={!canEdit}
                    value={legajoForm.lastName}
                    onChange={(e) => setLegajoForm({ ...legajoForm, lastName: e.target.value })}
                    className="mt-0.5 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  />
                </div>
                <div>
                  <label className="text-slate-400">Nombre</label>
                  <input
                    disabled={!canEdit}
                    value={legajoForm.firstName}
                    onChange={(e) => setLegajoForm({ ...legajoForm, firstName: e.target.value })}
                    className="mt-0.5 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  />
                </div>
                <div>
                  <label className="text-slate-400">DNI</label>
                  <input
                    disabled={!canEdit}
                    value={legajoForm.dni}
                    onChange={(e) => setLegajoForm({ ...legajoForm, dni: e.target.value })}
                    className="mt-0.5 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-400">CUIT / CUIL</label>
                  <input
                    disabled={!canEdit}
                    value={legajoForm.cuil}
                    onChange={(e) => setLegajoForm({ ...legajoForm, cuil: e.target.value })}
                    placeholder="20-XXXXXXXX-X"
                    className="mt-0.5 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-400">Fecha de Nacimiento</label>
                  <input
                    type="date"
                    disabled={!canEdit}
                    value={legajoForm.birthDate}
                    onChange={(e) => setLegajoForm({ ...legajoForm, birthDate: e.target.value })}
                    className="mt-0.5 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  />
                </div>
                <div>
                  <label className="text-slate-400">Celular</label>
                  <input
                    disabled={!canEdit}
                    value={legajoForm.phone}
                    onChange={(e) => setLegajoForm({ ...legajoForm, phone: e.target.value })}
                    placeholder="11 XXXX-XXXX"
                    className="mt-0.5 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-slate-400">Correo Institucional (@abc.gob.ar)</label>
                  <input
                    type="email"
                    disabled={!canEdit}
                    value={legajoForm.email}
                    onChange={(e) => setLegajoForm({ ...legajoForm, email: e.target.value })}
                    placeholder="apellido.nombre@abc.gob.ar"
                    className="mt-0.5 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-400">Cargo / Categoría Institucional</label>
                  <input
                    list="institutional-positions-list"
                    disabled={!canEdit}
                    value={legajoForm.position}
                    onChange={(e) => setLegajoForm({ ...legajoForm, position: e.target.value })}
                    placeholder="DOCENTE, CONDUCCIÓN, PRECEPTOR, BIBLIOTECARIA, EOE..."
                    className="mt-0.5 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  />
                  <datalist id="institutional-positions-list">
                    {POSITION_OPTIONS.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="text-slate-400">Situación de Revista</label>
                  <select
                    disabled={!canEdit}
                    value={legajoForm.revista}
                    onChange={(e) => setLegajoForm({ ...legajoForm, revista: e.target.value })}
                    className="mt-0.5 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  >
                    <option value="TITULAR">TITULAR</option>
                    <option value="TITULAR INTERINO">TITULAR INTERINO</option>
                    <option value="PROVISIONAL">PROVISIONAL</option>
                    <option value="SUPLENTE">SUPLENTE</option>
                  </select>
                </div>
              </div>

              {/* Control de permisos de edición (licencia prolongada) */}
              <div className="rounded-xl bg-slate-950/80 border border-slate-700 p-3 flex items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-slate-100">
                    Permiso para editar asistencia y calificaciones en la App
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Desactive este interruptor si el docente se encuentra en licencia prolongada para impedir modificaciones.
                  </p>
                </div>
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={legajoForm.canEditApp}
                  onChange={(e) => setLegajoForm({ ...legajoForm, canEditApp: e.target.checked })}
                  className="w-5 h-5 accent-emerald-400 cursor-pointer shrink-0"
                />
              </div>

              {canEdit && (
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingLegajo}
                    className="min-h-[38px] px-5 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    {savingLegajo ? "Guardando..." : "Guardar Datos del Legajo"}
                  </button>
                </div>
              )}
            </form>

            {/* Historial y Seguimiento Automático (solo en legajos existentes) */}
            {!showNewLegajoModal && selectedLegajo && (
              <>
                {/* Cursos a cargo, Materias que dicta, Horarios, Toma de Lista y Calificación en Tiempo */}
                <div className="glass-panel rounded-2xl p-4 space-y-2.5 text-xs">
                  <h3 className="font-bold text-sm text-white">
                    Cursos a Cargo ({selectedLegajo.coursesInCharge.length}), Materias, Horarios y Cumplimiento
                  </h3>
                  {selectedLegajo.assignments.length === 0 ? (
                    <p className="text-slate-400">No registra materias activas asignadas en el ciclo actual.</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedLegajo.assignments.map((a: any) => (
                        <div
                          key={a.assignmentId}
                          className="rounded-xl bg-slate-900/75 border border-slate-800 p-3 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-cyan-200">
                              {a.courseLabel} ({a.shift}) — {a.subjectName}
                            </span>
                            <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                              {a.roleInSubject}
                            </span>
                          </div>
                          <div className="text-slate-400 font-mono text-[11px]">
                            Horarios:{" "}
                            {a.schedule.length > 0
                              ? a.schedule.map((s: any) => `${s.dia} ${s.horario}`).join(" · ")
                              : "Sin horario cargado"}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[11px]">
                            <span>
                              Toma de lista:{" "}
                              <strong className="text-white">{a.attendanceClassesTaken} clases</strong>
                              {a.lastAttendanceDate ? ` (últ. ${a.lastAttendanceDate})` : " (sin registros)"}
                            </span>
                            <span>
                              Calificaciones cargadas:{" "}
                              <strong
                                className={
                                  a.gradingPct >= 100
                                    ? "text-emerald-300"
                                    : a.gradingPct > 0
                                      ? "text-amber-300"
                                      : "text-rose-300"
                                }
                              >
                                {a.gradedStudents}/{a.expectedStudents} ({a.gradingPct}%)
                              </strong>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Inasistencias registradas */}
                <div className="glass-panel rounded-2xl p-4 space-y-2 text-xs">
                  <h3 className="font-bold text-sm text-rose-200">
                    Historial de Inasistencias ({selectedLegajo.tracking.absencesCount})
                  </h3>
                  {selectedLegajo.tracking.recentAbsences.length === 0 ? (
                    <p className="text-slate-400">Sin inasistencias registradas por Preceptoría.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {selectedLegajo.tracking.recentAbsences.map((ab: any) => (
                        <div
                          key={ab.id}
                          className="rounded-lg bg-rose-950/30 border border-rose-500/30 px-3 py-1.5 flex justify-between"
                        >
                          <span>
                            {ab.yearLevel}° {ab.divisionLetter} — {ab.subjectName} ({ab.horario})
                          </span>
                          <span className="font-mono text-rose-200">{ab.date}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Comunicados / Actividades emitidos */}
                <div className="glass-panel rounded-2xl p-4 space-y-2 text-xs">
                  <h3 className="font-bold text-sm text-violet-200">
                    Comunicados y Actividades Emitidos ({selectedLegajo.tracking.communicationsCount})
                  </h3>
                  {selectedLegajo.tracking.recentCommunications.length === 0 ? (
                    <p className="text-slate-400">No registra comunicados ni actividades emitidos desde la app.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {selectedLegajo.tracking.recentCommunications.map((cm: any) => (
                        <div
                          key={cm.id}
                          className="rounded-lg bg-slate-900/70 border border-slate-800 px-3 py-1.5 flex justify-between gap-2"
                        >
                          <span className="truncate">
                            <strong>[{cm.kind}]</strong> {cm.title}
                          </span>
                          <span className="font-mono text-slate-400 shrink-0">
                            {new Date(cm.createdAt).toLocaleDateString("es-AR")}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
