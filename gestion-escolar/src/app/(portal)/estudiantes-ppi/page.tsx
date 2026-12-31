"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";

interface SectionItem {
  id: string;
  label: string;
  yearLevel: number;
  shift: string;
}

interface SectionStudentItem {
  studentId: string;
  sectionId: string;
  fullName: string;
  dni: string;
  legajo: string;
}

interface PpiProfile {
  studentId: string;
  legajo: string;
  fullName: string;
  lastName: string;
  firstName: string;
  dni: string;
  birthDate: string | null;
  address: string | null;
  locality: string | null;
  phone: string | null;
  mobile: string | null;
  email: string | null;
  entryDate: string | null;
  enrollmentStatus: string;
  sectionId: string;
  sectionLabel: string;
  shift: string;
  classification: "PPI" | "CUD";
  autoDesvinculado?: boolean;
  pedagogicalInfo: string;
  integratorTeacherName: string;
  integratorTeacherContact: string;
  integratorDays: string;
  integratorSchedule: string;
  updatedAt: string | null;
  attendanceSummary: {
    total: number;
    presentes: number;
    tardes: number;
    ausentesInjustificadas: number;
    ausentesJustificadas: number;
    retiros: number;
    lastDate: string | null;
  };
  trajectories: Array<{
    subjectName: string;
    yearLevel: number;
    edteState: string;
    owedFromPrevious: boolean;
    notes: string | null;
  }>;
  annualGrades: Array<{
    subjectName: string;
    c1Prelim: string | null;
    c1Close: number | null;
    c2Prelim: string | null;
    c2Intensif1c: string | null;
    c2Close: number | null;
    intensifDic: string | null;
    intensifFeb: string | null;
    finalGrade: string | null;
  }>;
  inclusionDocuments: Array<{
    id: string;
    title: string;
    description: string | null;
    filename: string;
    size: number;
    createdAt: string;
  }>;
  teacherActivities: Array<{
    id: string;
    subjectName: string | null;
    title: string;
    description: string | null;
    filename: string | null;
    size: number | null;
    teacherName: string;
    createdAt: string;
  }>;
}

const CLASS_BADGES: Record<string, string> = {
  PPI: "bg-sky-500/20 text-sky-200 border-sky-400/40",
  CUD: "bg-amber-500/20 text-amber-200 border-amber-400/40",
};

export default function EstudiantesPpiPage() {
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<string>("");
  const [schoolYear, setSchoolYear] = useState<number>(2026);
  const [canEditProfile, setCanEditProfile] = useState(false);
  const [canClearDesvinculado, setCanClearDesvinculado] = useState(false);
  const [canUploadActivity, setCanUploadActivity] = useState(false);
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [sectionStudents, setSectionStudents] = useState<SectionStudentItem[]>([]);
  const [profiles, setProfiles] = useState<PpiProfile[]>([]);

  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [filterClass, setFilterClass] = useState<string>("TODOS");
  const [filterSection, setFilterSection] = useState<string>("TODAS");
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Modal/formulario para incorporar nuevo estudiante (1° Curso -> 2° Estudiante)
  const [showAddForm, setShowAddForm] = useState(false);
  const [addSectionId, setAddSectionId] = useState("");
  const [addStudentId, setAddStudentId] = useState("");
  const [addClassification, setAddClassification] = useState<"PPI" | "CUD">("PPI");
  const [addPedagogicalInfo, setAddPedagogicalInfo] = useState("");
  const [addIntegratorName, setAddIntegratorName] = useState("");
  const [addIntegratorContact, setAddIntegratorContact] = useState("");
  const [addIntegratorDays, setAddIntegratorDays] = useState("");
  const [addIntegratorSchedule, setAddIntegratorSchedule] = useState("");

  // Edición de ficha seleccionada (EOE / Conducción)
  const [editing, setEditing] = useState(false);
  const [editClassification, setEditClassification] = useState<"PPI" | "CUD">("PPI");
  const [editPedagogicalInfo, setEditPedagogicalInfo] = useState("");
  const [editIntegratorName, setEditIntegratorName] = useState("");
  const [editIntegratorContact, setEditIntegratorContact] = useState("");
  const [editIntegratorDays, setEditIntegratorDays] = useState("");
  const [editIntegratorSchedule, setEditIntegratorSchedule] = useState("");

  // Subida de actividades específicas (Docentes / EOE / Conducción)
  const [actSubject, setActSubject] = useState("");
  const [actTitle, setActTitle] = useState("");
  const [actDesc, setActDesc] = useState("");
  const [actFile, setActFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrMsg(null);
    try {
      const res = await fetch("/api/estudiantes-ppi");
      const data = await res.json();
      if (!res.ok) {
        setErrMsg(data.error || "No se pudo cargar Estudiantes PPI");
        setLoading(false);
        return;
      }
      setRole(data.role ?? "");
      setSchoolYear(data.schoolYear ?? 2026);
      setCanEditProfile(Boolean(data.canEditProfile));
      setCanClearDesvinculado(Boolean(data.canClearDesvinculado));
      setCanUploadActivity(Boolean(data.canUploadActivity));
      setIsReadOnly(Boolean(data.isReadOnly));
      setSections(data.sections ?? []);
      setSectionStudents(data.sectionStudents ?? []);
      const list: PpiProfile[] = data.profiles ?? [];
      setProfiles(list);
      setSelectedStudentId((prev) => {
        if (prev && list.some((p) => p.studentId === prev)) return prev;
        return list[0]?.studentId ?? "";
      });
    } catch {
      setErrMsg("Error de conexión al consultar Estudiantes PPI.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles.filter((p) => {
      if (filterClass !== "TODOS" && p.classification !== filterClass) return false;
      if (filterSection !== "TODAS" && p.sectionId !== filterSection) return false;
      if (q) {
        const hay = `${p.fullName} ${p.dni} ${p.legajo} ${p.integratorTeacherName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [profiles, filterClass, filterSection, search]);

  const selectedProfile = useMemo(
    () => profiles.find((p) => p.studentId === selectedStudentId) ?? null,
    [profiles, selectedStudentId]
  );

  useEffect(() => {
    if (selectedProfile) {
      setEditClassification(selectedProfile.classification);
      setEditPedagogicalInfo(selectedProfile.pedagogicalInfo);
      setEditIntegratorName(selectedProfile.integratorTeacherName);
      setEditIntegratorContact(selectedProfile.integratorTeacherContact);
      setEditIntegratorDays(selectedProfile.integratorDays);
      setEditIntegratorSchedule(selectedProfile.integratorSchedule);
      setEditing(false);
    }
  }, [selectedProfile]);

  // Filtro encadenado Curso -> Estudiante para incorporación
  const addStudentsForCourse = useMemo(() => {
    if (!addSectionId) return [];
    return sectionStudents.filter((s) => s.sectionId === addSectionId);
  }, [sectionStudents, addSectionId]);

  async function handleSaveNewPpi(e: React.FormEvent) {
    e.preventDefault();
    if (!addStudentId) return;
    setSubmitting(true);
    setMsg(null);
    setErrMsg(null);
    try {
      const res = await fetch("/api/estudiantes-ppi", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: addStudentId,
          classification: addClassification,
          pedagogicalInfo: addPedagogicalInfo,
          integratorTeacherName: addIntegratorName,
          integratorTeacherContact: addIntegratorContact,
          integratorDays: addIntegratorDays,
          integratorSchedule: addIntegratorSchedule,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrMsg(data.error || "No se pudo guardar la ficha PPI.");
      } else {
        setMsg("Ficha PPI guardada y sincronizada correctamente.");
        setShowAddForm(false);
        setSelectedStudentId(addStudentId);
        setAddSectionId("");
        setAddStudentId("");
        setAddPedagogicalInfo("");
        setAddIntegratorName("");
        setAddIntegratorContact("");
        setAddIntegratorDays("");
        setAddIntegratorSchedule("");
        await loadData();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleClearDesvinculado(studentId: string) {
    setSubmitting(true);
    setMsg(null);
    setErrMsg(null);
    try {
      const res = await fetch("/api/estudiantes-ppi", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "clear_desvinculado",
          studentId,
          nextClassification: "NINGUNO",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrMsg(data.error || "No se pudo quitar el estado Desvinculado.");
      } else {
        setMsg("El estado Desvinculado fue quitado manualmente por EOE.");
        await loadData();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateSelected(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProfile) return;
    setSubmitting(true);
    setMsg(null);
    setErrMsg(null);
    try {
      const res = await fetch("/api/estudiantes-ppi", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: selectedProfile.studentId,
          classification: editClassification,
          pedagogicalInfo: editPedagogicalInfo,
          integratorTeacherName: editIntegratorName,
          integratorTeacherContact: editIntegratorContact,
          integratorDays: editIntegratorDays,
          integratorSchedule: editIntegratorSchedule,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrMsg(data.error || "No se pudo actualizar la ficha.");
      } else {
        setMsg("Ficha PPI actualizada.");
        setEditing(false);
        await loadData();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUploadActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProfile || !actTitle.trim()) return;
    setSubmitting(true);
    setMsg(null);
    setErrMsg(null);
    try {
      const form = new FormData();
      form.append("studentId", selectedProfile.studentId);
      form.append("subjectName", actSubject.trim());
      form.append("title", actTitle.trim());
      form.append("description", actDesc.trim());
      if (actFile) form.append("file", actFile);

      const res = await fetch("/api/estudiantes-ppi", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        setErrMsg(data.error || "No se pudo subir la actividad.");
      } else {
        setMsg("Actividad específica subida correctamente para el estudiante.");
        setActSubject("");
        setActTitle("");
        setActDesc("");
        setActFile(null);
        await loadData();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Encabezado institucional */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-sky-300 font-semibold">
            Acompañamiento e Inclusión · Ciclo Lectivo {schoolYear}
          </p>
          <h1 className="text-2xl md:text-3xl font-bold text-white">Estudiantes PPI</h1>
          <p className="text-xs text-slate-300 mt-1">
            Fichas consolidadas de estudiantes con PPI o CUD, Maestra Integradora, legajo, asistencia, trayectoria y actividades específicas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] px-3 py-1.5 rounded-xl border border-slate-700 bg-slate-900/70 text-slate-200">
            {canEditProfile && "Permiso: Edición completa (EOE / Conducción) + Actividades"}
            {!canEditProfile && canUploadActivity && "Permiso: Lectura de ficha + Subida de actividades (Docente)"}
            {isReadOnly && "Permiso: Solo lectura institucional (Preceptor)"}
          </span>

          {canEditProfile && (
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="min-h-[40px] px-4 rounded-xl bg-sky-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">person_add</span>
              <span>{showAddForm ? "Cerrar formulario" : "Incorporar / Clasificar Estudiante"}</span>
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div className="rounded-xl bg-emerald-950/60 border border-emerald-400/40 px-4 py-3 text-sm text-emerald-100">
          {msg}
        </div>
      )}
      {errMsg && (
        <div className="rounded-xl bg-rose-950/60 border border-rose-400/40 px-4 py-3 text-sm text-rose-100">
          {errMsg}
        </div>
      )}

      {/* Formulario de alta/clasificación (solo EOE y Conducción) con selector encadenado Curso -> Estudiante */}
      {canEditProfile && showAddForm && (
        <form
          onSubmit={handleSaveNewPpi}
          className="glass-panel rounded-2xl p-5 border border-sky-400/40 space-y-4"
        >
          <h2 className="text-sm font-bold uppercase tracking-wider text-sky-300">
            Incorporar o Actualizar Estudiante en Estudiantes PPI
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-300 mb-1">1.° Seleccionar Curso *</label>
              <select
                required
                value={addSectionId}
                onChange={(e) => {
                  setAddSectionId(e.target.value);
                  setAddStudentId("");
                }}
                className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
              >
                <option value="">-- Elegir curso --</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} ({s.shift})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-slate-300 mb-1">2.° Seleccionar Estudiante *</label>
              <select
                required
                disabled={!addSectionId}
                value={addStudentId}
                onChange={(e) => setAddStudentId(e.target.value)}
                className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm disabled:opacity-50"
              >
                <option value="">
                  {addSectionId ? "-- Elegir estudiante --" : "Seleccione primero un curso"}
                </option>
                {addStudentsForCourse.map((st) => (
                  <option key={st.studentId} value={st.studentId}>
                    {st.fullName} (DNI {st.dni})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-slate-300 mb-1">Clasificación / Estado *</label>
              <select
                value={addClassification}
                onChange={(e) => setAddClassification(e.target.value as "PPI" | "CUD")}
                className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
              >
                <option value="PPI">PPI</option>
                <option value="CUD">CUD</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-300 mb-1">
              Información Pedagógica Relevante para Docentes
            </label>
            <textarea
              rows={3}
              value={addPedagogicalInfo}
              onChange={(e) => setAddPedagogicalInfo(e.target.value)}
              placeholder="Orientaciones pedagógicas, configuraciones de apoyo, estrategias de evaluación y acompañamiento..."
              className="w-full rounded-xl bg-slate-900 border border-slate-700 p-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] text-slate-300 mb-1">Maestra Integradora (Apellido y Nombre)</label>
              <input
                value={addIntegratorName}
                onChange={(e) => setAddIntegratorName(e.target.value)}
                placeholder="Ej. Gómez, Laura"
                className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-300 mb-1">Contacto</label>
              <input
                value={addIntegratorContact}
                onChange={(e) => setAddIntegratorContact(e.target.value)}
                placeholder="Teléfono / Email"
                className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-300 mb-1">Días de asistencia</label>
              <input
                value={addIntegratorDays}
                onChange={(e) => setAddIntegratorDays(e.target.value)}
                placeholder="Ej. Lunes y Miércoles"
                className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-300 mb-1">Horarios</label>
              <input
                value={addIntegratorSchedule}
                onChange={(e) => setAddIntegratorSchedule(e.target.value)}
                placeholder="Ej. 08:00 a 11:30"
                className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="min-h-[40px] px-4 rounded-xl border border-slate-700 text-slate-200 text-xs"
            >
              Cancelar
            </button>
            <button
              disabled={submitting}
              type="submit"
              className="min-h-[40px] px-5 rounded-xl bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
            >
              {submitting ? "Guardando..." : "Guardar Ficha PPI"}
            </button>
          </div>
        </form>
      )}

      {/* Filtros */}
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-1.5">
          {["TODOS", "PPI", "CUD"].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setFilterClass(c)}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                filterClass === c
                  ? "bg-sky-400 text-slate-950 border-sky-300"
                  : "bg-slate-900/70 text-slate-300 border-slate-700 hover:border-slate-500"
              }`}
            >
              {c === "TODOS" ? "Todos" : c}
            </button>
          ))}
        </div>

        <select
          value={filterSection}
          onChange={(e) => setFilterSection(e.target.value)}
          className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
        >
          <option value="TODAS">Todos los cursos</option>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label} ({s.shift})
            </option>
          ))}
        </select>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por apellido, DNI, legajo o integradora..."
          className="flex-1 min-w-[220px] min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
        />
      </div>

      {loading ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-sm text-slate-300">
          Cargando nómina de Estudiantes PPI...
        </div>
      ) : filteredProfiles.length === 0 ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-sm text-slate-300">
          No hay estudiantes registrados con los filtros actuales.
          {canEditProfile && " Utilizá el botón «Incorporar / Clasificar Estudiante» para agregar uno."}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Columna izquierda: Nómina */}
          <div className="lg:col-span-4 space-y-2 max-h-[75vh] overflow-y-auto pr-1">
            {filteredProfiles.map((p) => {
              const active = p.studentId === selectedStudentId;
              return (
                <button
                  key={p.studentId}
                  type="button"
                  onClick={() => setSelectedStudentId(p.studentId)}
                  className={`w-full text-left glass-panel rounded-2xl p-3.5 border transition cursor-pointer ${
                    active
                      ? "border-sky-400 bg-sky-950/35"
                      : "border-slate-700/60 hover:border-slate-500"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-sm text-white">{p.fullName}</p>
                      <p className="text-[11px] text-slate-300">
                        {p.sectionLabel} · {p.shift} · Legajo {p.legajo}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        CLASS_BADGES[p.classification] ?? CLASS_BADGES.PPI
                      }`}
                    >
                      {p.classification}
                    </span>
                  </div>
                  {p.integratorTeacherName && (
                    <p className="text-[11px] text-sky-200 mt-1.5">
                      Integradora: {p.integratorTeacherName}
                    </p>
                  )}
                </button>
              );
            })}
          </div>

          {/* Columna derecha: Ficha consolidada */}
          {selectedProfile && (
            <div className="lg:col-span-8 space-y-4">
              {/* Bloque 1: Información cargada por EOE / Conducción */}
              <div className="glass-panel rounded-2xl p-5 border border-sky-400/30 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl font-bold text-white">{selectedProfile.fullName}</h2>
                      <span
                        className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${
                          CLASS_BADGES[selectedProfile.classification] ?? CLASS_BADGES.PPI
                        }`}
                      >
                        {selectedProfile.classification}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 mt-1">
                      Curso: {selectedProfile.sectionLabel} ({selectedProfile.shift}) · DNI {selectedProfile.dni} · Legajo {selectedProfile.legajo}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canEditProfile && !editing && (
                      <button
                        type="button"
                        onClick={() => setEditing(true)}
                        className="min-h-[36px] px-3 rounded-xl bg-sky-500/20 border border-sky-400/40 text-sky-200 text-xs font-semibold cursor-pointer"
                      >
                        Editar Ficha PPI
                      </button>
                    )}
                  </div>
                </div>

                {editing && canEditProfile ? (
                  <form onSubmit={handleUpdateSelected} className="space-y-3 border-t border-slate-700/70 pt-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-slate-300 mb-1">Clasificación / Estado</label>
                        <select
                          value={editClassification}
                          onChange={(e) =>
                            setEditClassification(e.target.value as "PPI" | "CUD")
                          }
                          className="w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
                        >
                          <option value="PPI">PPI</option>
                          <option value="CUD">CUD</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-300 mb-1">Maestra Integradora (Apellido y Nombre)</label>
                        <input
                          value={editIntegratorName}
                          onChange={(e) => setEditIntegratorName(e.target.value)}
                          className="w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] text-slate-300 mb-1">Contacto Integradora</label>
                        <input
                          value={editIntegratorContact}
                          onChange={(e) => setEditIntegratorContact(e.target.value)}
                          className="w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-300 mb-1">Días que asiste</label>
                        <input
                          value={editIntegratorDays}
                          onChange={(e) => setEditIntegratorDays(e.target.value)}
                          className="w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-300 mb-1">Horarios</label>
                        <input
                          value={editIntegratorSchedule}
                          onChange={(e) => setEditIntegratorSchedule(e.target.value)}
                          className="w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">
                        Información Pedagógica Relevante
                      </label>
                      <textarea
                        rows={3}
                        value={editPedagogicalInfo}
                        onChange={(e) => setEditPedagogicalInfo(e.target.value)}
                        className="w-full rounded-xl bg-slate-900 border border-slate-700 p-3 text-xs"
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditing(false)}
                        className="min-h-[36px] px-3 rounded-xl border border-slate-700 text-xs text-slate-200"
                      >
                        Cancelar
                      </button>
                      <button
                        disabled={submitting}
                        type="submit"
                        className="min-h-[36px] px-4 rounded-xl bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer"
                      >
                        Guardar cambios
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-slate-700/70 pt-3">
                    <div className="space-y-1.5">
                      <p className="text-[11px] uppercase tracking-wider text-sky-300 font-semibold">
                        Información Pedagógica Relevante
                      </p>
                      <p className="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {selectedProfile.pedagogicalInfo || "Sin observaciones pedagógicas cargadas aún."}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-900/60 border border-slate-700/70 p-3 space-y-1 text-xs">
                      <p className="text-[11px] uppercase tracking-wider text-sky-300 font-semibold">
                        Maestra Integradora
                      </p>
                      <p className="text-slate-100">
                        <span className="text-slate-400">Nombre:</span>{" "}
                        {selectedProfile.integratorTeacherName || "No asignada"}
                      </p>
                      <p className="text-slate-100">
                        <span className="text-slate-400">Contacto:</span>{" "}
                        {selectedProfile.integratorTeacherContact || "-"}
                      </p>
                      <p className="text-slate-100">
                        <span className="text-slate-400">Días:</span>{" "}
                        {selectedProfile.integratorDays || "-"}
                      </p>
                      <p className="text-slate-100">
                        <span className="text-slate-400">Horarios:</span>{" "}
                        {selectedProfile.integratorSchedule || "-"}
                      </p>
                    </div>
                  </div>
                )}

                {selectedProfile.inclusionDocuments.length > 0 && (
                  <div className="border-t border-slate-700/70 pt-3 space-y-2">
                    <p className="text-[11px] uppercase tracking-wider text-sky-300 font-semibold">
                      Documentación del Proyecto de Inclusión (EOE)
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {selectedProfile.inclusionDocuments.map((doc) => (
                        <a
                          key={doc.id}
                          href={`/api/eoe?downloadInclusionDocId=${encodeURIComponent(doc.id)}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-sky-200 hover:border-sky-400"
                        >
                          <span className="material-symbols-outlined text-[16px]">download</span>
                          <span>{doc.title}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Bloque 2: Datos sincronizados automáticamente desde el sistema */}
              <div className="glass-panel rounded-2xl p-5 border border-slate-700/70 space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-teal-300">
                  Información Sincronizada Automáticamente del Sistema
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Legajo */}
                  <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3 text-xs space-y-1">
                    <p className="font-bold text-slate-200 mb-1">Datos del Legajo</p>
                    <p><span className="text-slate-400">Legajo:</span> {selectedProfile.legajo}</p>
                    <p><span className="text-slate-400">DNI:</span> {selectedProfile.dni}</p>
                    <p><span className="text-slate-400">Nacimiento:</span> {selectedProfile.birthDate || "-"}</p>
                    <p><span className="text-slate-400">Domicilio:</span> {selectedProfile.address || "-"} {selectedProfile.locality ? `(${selectedProfile.locality})` : ""}</p>
                    <p><span className="text-slate-400">Teléfonos:</span> {[selectedProfile.phone, selectedProfile.mobile].filter(Boolean).join(" / ") || "-"}</p>
                    <p><span className="text-slate-400">Estado matrícula:</span> {selectedProfile.enrollmentStatus}</p>
                  </div>

                  {/* Asistencia */}
                  <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3 text-xs space-y-1.5">
                    <p className="font-bold text-slate-200">Historial / Resumen de Asistencia</p>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div className="rounded-lg bg-emerald-950/50 border border-emerald-500/30 p-2 text-center">
                        <p className="text-base font-bold text-emerald-300">{selectedProfile.attendanceSummary.presentes}</p>
                        <p className="text-[10px] text-slate-300">Presentes</p>
                      </div>
                      <div className="rounded-lg bg-rose-950/50 border border-rose-500/30 p-2 text-center">
                        <p className="text-base font-bold text-rose-300">{selectedProfile.attendanceSummary.ausentesInjustificadas}</p>
                        <p className="text-[10px] text-slate-300">Aus. Injust.</p>
                      </div>
                      <div className="rounded-lg bg-amber-950/50 border border-amber-500/30 p-2 text-center">
                        <p className="text-base font-bold text-amber-300">
                          {selectedProfile.attendanceSummary.tardes + selectedProfile.attendanceSummary.ausentesJustificadas}
                        </p>
                        <p className="text-[10px] text-slate-300">Tarde / Just.</p>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Total registros: {selectedProfile.attendanceSummary.total}
                      {selectedProfile.attendanceSummary.lastDate
                        ? ` · Último registro: ${selectedProfile.attendanceSummary.lastDate}`
                        : ""}
                    </p>
                  </div>
                </div>

                {/* Trayectoria pedagógica actual */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-200">Trayectoria Pedagógica Actual</p>
                  {selectedProfile.annualGrades.length > 0 ? (
                    <div className="overflow-x-auto rounded-xl border border-slate-800">
                      <table className="w-full text-[11px] text-left">
                        <thead className="bg-slate-900 text-slate-300">
                          <tr>
                            <th className="px-2.5 py-2">Materia</th>
                            <th className="px-2 py-2">1° Pre</th>
                            <th className="px-2 py-2">1° C</th>
                            <th className="px-2 py-2">2° Pre</th>
                            <th className="px-2 py-2">Int 1° C</th>
                            <th className="px-2 py-2">2° C</th>
                            <th className="px-2 py-2">Dic</th>
                            <th className="px-2 py-2">Feb</th>
                            <th className="px-2 py-2">Final</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {selectedProfile.annualGrades.map((g, idx) => (
                            <tr key={`${g.subjectName}-${idx}`}>
                              <td className="px-2.5 py-1.5 font-medium text-white">{g.subjectName}</td>
                              <td className="px-2 py-1.5">{g.c1Prelim ?? "-"}</td>
                              <td className="px-2 py-1.5">{g.c1Close ?? "-"}</td>
                              <td className="px-2 py-1.5">{g.c2Prelim ?? "-"}</td>
                              <td className="px-2 py-1.5">{g.c2Intensif1c ?? "-"}</td>
                              <td className="px-2 py-1.5">{g.c2Close ?? "-"}</td>
                              <td className="px-2 py-1.5">{g.intensifDic ?? "-"}</td>
                              <td className="px-2 py-1.5">{g.intensifFeb ?? "-"}</td>
                              <td className="px-2 py-1.5 font-bold text-sky-300">{g.finalGrade ?? "-"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">Sin calificaciones anuales registradas aún en el ciclo lectivo.</p>
                  )}

                  {selectedProfile.trajectories.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {selectedProfile.trajectories.map((t, i) => (
                        <span
                          key={`${t.subjectName}-${i}`}
                          className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-200"
                        >
                          {t.subjectName} ({t.yearLevel}°): <strong className="text-sky-300">{t.edteState}</strong>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Bloque 3: Actividades y materiales específicos (carga por Docentes) */}
              <div className="glass-panel rounded-2xl p-5 border border-violet-400/30 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-violet-300">
                      Actividades y Materiales Específicos para {selectedProfile.firstName}
                    </h3>
                    <p className="text-[11px] text-slate-300">
                      Espacio habilitado para que los Docentes suban actividades adaptadas o materiales de apoyo.
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {selectedProfile.teacherActivities.length} actividad(es)
                  </span>
                </div>

                {canUploadActivity && (
                  <form
                    onSubmit={handleUploadActivity}
                    className="rounded-xl bg-slate-900/60 border border-violet-500/30 p-3.5 space-y-3"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <input
                        value={actSubject}
                        onChange={(e) => setActSubject(e.target.value)}
                        placeholder="Materia (ej. Prácticas del Lenguaje)"
                        className="min-h-[38px] rounded-xl bg-slate-950 border border-slate-700 px-3 text-xs"
                      />
                      <input
                        required
                        value={actTitle}
                        onChange={(e) => setActTitle(e.target.value)}
                        placeholder="Título de la actividad o material *"
                        className="min-h-[38px] rounded-xl bg-slate-950 border border-slate-700 px-3 text-xs"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={actDesc}
                      onChange={(e) => setActDesc(e.target.value)}
                      placeholder="Consigna o descripción pedagógica..."
                      className="w-full rounded-xl bg-slate-950 border border-slate-700 p-2.5 text-xs"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <input
                        type="file"
                        onChange={(e) => setActFile(e.target.files?.[0] ?? null)}
                        className="text-xs text-slate-300"
                      />
                      <button
                        disabled={submitting}
                        type="submit"
                        className="min-h-[38px] px-4 rounded-xl bg-violet-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                      >
                        Subir Actividad Específica
                      </button>
                    </div>
                  </form>
                )}

                {selectedProfile.teacherActivities.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No hay actividades específicas cargadas para este estudiante todavía.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedProfile.teacherActivities.map((act) => (
                      <div
                        key={act.id}
                        className="rounded-xl bg-slate-900/60 border border-slate-800 p-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-bold text-xs text-white">{act.title}</p>
                            {act.subjectName && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-200 border border-violet-400/30">
                                {act.subjectName}
                              </span>
                            )}
                          </div>
                          {act.description && (
                            <p className="text-xs text-slate-300 mt-1">{act.description}</p>
                          )}
                          <p className="text-[10px] text-slate-400 mt-1">
                            Cargado por {act.teacherName} · {new Date(act.createdAt).toLocaleDateString("es-AR")}
                          </p>
                        </div>
                        {act.filename && (
                          <a
                            href={`/api/estudiantes-ppi?downloadActivityId=${encodeURIComponent(act.id)}`}
                            className="min-h-[34px] px-3 rounded-xl bg-violet-500/20 border border-violet-400/40 text-violet-200 text-xs font-semibold flex items-center gap-1.5 hover:bg-violet-500/30"
                          >
                            <span className="material-symbols-outlined text-[16px]">download</span>
                            <span>{act.filename}</span>
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
