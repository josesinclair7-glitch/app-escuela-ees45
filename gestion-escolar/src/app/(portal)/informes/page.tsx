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
      label: `${prefix} (${mIso} al ${fIso})`,
    });
  }
  return list;
}

export default function InformesPage() {
  const recentWeeks = useMemo(() => buildRecentWeeksList(16), []);
  const [activeTab, setActiveTab] = useState<"estudiantes" | "docentes">("estudiantes");

  const [sections, setSections] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);

  // Filtros bloque 1: Informes de Estudiantes
  const [stuShift, setStuShift] = useState<string>("");
  const [sectionId, setSectionId] = useState<string>("");
  const [stuSearch, setStuSearch] = useState<string>("");
  const [studentId, setStudentId] = useState<string>("");
  const [date, setDate] = useState<string>(new Date().toISOString().slice(0, 10));

  // Filtros bloque 2: Informes de Docentes
  const [docSearch, setDocSearch] = useState<string>("");
  const [docShift, setDocShift] = useState<string>("");
  const [docCourseLabel, setDocCourseLabel] = useState<string>("");
  const [selectedStaffId, setSelectedStaffId] = useState<string>("");
  const [selectedWeekMonday, setSelectedWeekMonday] = useState<string>(recentWeeks[0]?.monday ?? "");

  const [forbidden, setForbidden] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    fetch("/api/dashboard", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || d.role !== "conduccion") {
          setForbidden(true);
          setChecking(false);
          return;
        }
        setChecking(false);
        Promise.all([
          fetch("/api/sections", { cache: "no-store" }),
          fetch("/api/students", { cache: "no-store" }),
          fetch("/api/teacher-legajos", { cache: "no-store" }),
        ]).then(async ([sr, str, tr]) => {
          let firstSectionId = "";
          if (sr.ok) {
            const sd = await sr.json();
            const secs = sd.sections ?? [];
            setSections(secs);
            firstSectionId = secs[0]?.id ?? "";
            setSectionId(firstSectionId);
          }
          if (str.ok) {
            const std = await str.json();
            const allStus = std.students ?? [];
            setStudents(allStus);
            const firstOfCourse = allStus.find((s: any) => s.sectionId === firstSectionId) ?? allStus[0];
            if (firstOfCourse?.id) setStudentId(firstOfCourse.id);
          }
          if (tr.ok) {
            const td = await tr.json();
            const legajos = td.legajos ?? [];
            setTeachers(legajos);
            if (legajos[0]?.id) setSelectedStaffId(legajos[0].id);
          }
        });
      })
      .catch(() => {
        setChecking(false);
      });
  }, []);

  // Secciones filtradas por turno en pestaña Estudiantes
  const visibleSections = useMemo(() => {
    if (!stuShift) return sections;
    return sections.filter((s) => s.shift === stuShift);
  }, [sections, stuShift]);

  useEffect(() => {
    if (visibleSections.length > 0 && !visibleSections.some((s) => s.id === sectionId)) {
      setSectionId(visibleSections[0].id);
    }
  }, [visibleSections, sectionId]);

  // Búsqueda global instantánea de estudiantes (por Apellido, Nombre, DNI o Legajo)
  const quickSearchStudentMatches = useMemo(() => {
    const term = stuSearch.trim().toLowerCase();
    if (!term) return [];
    return students
      .filter((s) => {
        if (stuShift && s.shift && s.shift !== stuShift) return false;
        const hay = `${s.lastName} ${s.firstName} ${s.dni} ${s.legajo}`.toLowerCase();
        return hay.includes(term);
      })
      .slice(0, 12);
  }, [students, stuSearch, stuShift]);

  // Filtro encadenado Curso -> Estudiante (con filtro de texto opcional)
  const studentsOfSelectedCourse = useMemo(() => {
    const term = stuSearch.trim().toLowerCase();
    return students.filter((s) => {
      if (sectionId && s.sectionId !== sectionId) return false;
      if (term) {
        const hay = `${s.lastName} ${s.firstName} ${s.dni} ${s.legajo}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [students, sectionId, stuSearch]);

  useEffect(() => {
    if (studentsOfSelectedCourse.length > 0 && !studentsOfSelectedCourse.some((s) => s.id === studentId)) {
      setStudentId(studentsOfSelectedCourse[0].id);
    }
  }, [studentsOfSelectedCourse, studentId]);

  // Filtro y búsqueda optimizada de Docentes
  const filteredTeachers = useMemo(() => {
    const term = docSearch.trim().toLowerCase();
    return teachers.filter((t) => {
      const assigns: any[] = t.assignments ?? [];
      if (docShift && !assigns.some((a) => a.shift === docShift)) return false;
      if (docCourseLabel && !assigns.some((a) => a.courseLabel === docCourseLabel)) return false;
      if (term) {
        const subjectsStr = assigns.map((a) => `${a.subjectName} ${a.courseLabel}`).join(" ");
        const hay = `${t.lastName} ${t.firstName} ${t.dni ?? ""} ${t.cuil ?? ""} ${t.email ?? ""} ${subjectsStr}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [teachers, docSearch, docShift, docCourseLabel]);

  useEffect(() => {
    if (filteredTeachers.length > 0 && !filteredTeachers.some((t) => t.id === selectedStaffId)) {
      setSelectedStaffId(filteredTeachers[0].id);
    }
  }, [filteredTeachers, selectedStaffId]);

  if (checking) {
    return <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">Verificando permisos...</div>;
  }

  if (forbidden) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center border-rose-500/40 space-y-2">
        <span className="material-symbols-outlined text-rose-400 text-4xl">lock</span>
        <h1 className="text-xl font-bold text-rose-300">Sección Exclusiva para Conducción</h1>
        <p className="text-sm text-slate-300">
          El acceso y descarga del centro de Informes Oficiales se encuentra restringido exclusivamente al equipo de Conducción.
        </p>
      </div>
    );
  }

  const activeSecObj = sections.find((s) => s.id === sectionId);
  const selectedStudentObj = students.find((s) => s.id === studentId);
  const selectedTeacherObj = teachers.find((t) => t.id === selectedStaffId);
  const selectedDocSectionObj = docCourseLabel
    ? sections.find((s) => `${s.yearLevel}° ${s.divisionLetter}` === docCourseLabel)
    : null;

  const padronQuery = new URLSearchParams({ type: "padron-docentes" });
  if (docShift) padronQuery.set("shift", docShift);
  if (selectedDocSectionObj?.id) padronQuery.set("sectionId", selectedDocSectionObj.id);
  if (docSearch.trim()) padronQuery.set("q", docSearch.trim());

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Informes y Exportaciones Oficiales (Conducción)</h1>
          <p className="text-sm text-slate-400">
            Documentos aptos para impresión (fondo blanco, alto contraste y ahorro de tinta) con escudo oficial de la E.E.S. N° 45.
          </p>
        </div>

        {/* Fase 4 Punto 3: División clara en 2 grandes bloques / pestañas */}
        <div className="inline-flex rounded-2xl bg-slate-900/90 border border-slate-700 p-1.5 gap-1.5 self-start">
          <button
            type="button"
            onClick={() => setActiveTab("estudiantes")}
            className={`min-h-[42px] px-4 rounded-xl text-sm font-bold flex items-center gap-2 transition cursor-pointer ${
              activeTab === "estudiantes"
                ? "bg-cyan-400 text-slate-950 shadow-[0_0_16px_rgba(34,211,238,0.35)]"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <span className="material-symbols-outlined text-[19px]">school</span>
            <span>1. Informes de Estudiantes ({students.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("docentes")}
            className={`min-h-[42px] px-4 rounded-xl text-sm font-bold flex items-center gap-2 transition cursor-pointer ${
              activeTab === "docentes"
                ? "bg-teal-400 text-slate-950 shadow-[0_0_16px_rgba(45,212,191,0.35)]"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <span className="material-symbols-outlined text-[19px]">badge</span>
            <span>2. Informes de Docentes ({teachers.length})</span>
          </button>
        </div>
      </div>

      {/* ═══════════════════ BLOQUE 1: INFORMES DE ESTUDIANTES ═══════════════════ */}
      {activeTab === "estudiantes" && (
        <div className="space-y-5">
          <div className="glass-panel rounded-2xl p-5 space-y-4 border border-cyan-400/35">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px]">manage_search</span>
                <span>Buscador Rápido y Filtros de Estudiantes</span>
              </h2>
              {stuSearch && (
                <button
                  type="button"
                  onClick={() => setStuSearch("")}
                  className="text-xs text-cyan-300 underline cursor-pointer"
                >
                  Limpiar búsqueda
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5">
                <label className="text-xs font-semibold text-slate-300">
                  Buscar por Apellido, Nombre, DNI o N° de Legajo
                </label>
                <input
                  type="search"
                  value={stuSearch}
                  onChange={(e) => setStuSearch(e.target.value)}
                  placeholder="Ej.: Aguilo, 54050576 o A1/2026..."
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-cyan-400/50 px-3.5 text-sm"
                />
              </div>

              <div className="md:col-span-2">
                <label className="text-xs font-semibold text-slate-300">Turno</label>
                <select
                  value={stuShift}
                  onChange={(e) => setStuShift(e.target.value)}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                >
                  <option value="">Todos</option>
                  <option value="MAÑANA">Mañana</option>
                  <option value="TARDE">Tarde</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="text-xs font-semibold text-cyan-300">Curso / Sección</label>
                <select
                  value={sectionId}
                  onChange={(e) => setSectionId(e.target.value)}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-cyan-500/50 px-3 text-sm"
                >
                  {visibleSections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.yearLevel}° {s.divisionLetter} ({s.shift})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="text-xs font-semibold text-slate-300">Fecha de corte / Parte diario</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                />
              </div>
            </div>

            {/* Resultados rápidos clicables al escribir en el buscador global */}
            {quickSearchStudentMatches.length > 0 && (
              <div className="rounded-xl bg-slate-950/80 border border-cyan-500/30 p-3 space-y-2">
                <p className="text-[11px] font-mono text-cyan-300">
                  Coincidencias rápidas en toda la escuela ({quickSearchStudentMatches.length}) — clic para seleccionar legajo:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {quickSearchStudentMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        if (m.sectionId) setSectionId(m.sectionId);
                        setStudentId(m.id);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-xs border transition cursor-pointer ${
                        m.id === studentId
                          ? "bg-cyan-400 text-slate-950 font-bold border-cyan-300"
                          : "bg-slate-900 border-slate-700 text-slate-200 hover:border-cyan-400/60"
                      }`}
                    >
                      {m.legajo} · {m.lastName}, {m.firstName} ({m.yearLevel ? `${m.yearLevel}°${m.divisionLetter}` : m.exitStatus})
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-5">
                <label className="text-xs font-semibold text-cyan-300">
                  Estudiante de {activeSecObj ? `${activeSecObj.yearLevel}° ${activeSecObj.divisionLetter}` : "la sección"} (
                  {studentsOfSelectedCourse.length})
                </label>
                <select
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  disabled={studentsOfSelectedCourse.length === 0}
                  className="mt-1 w-full min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm disabled:opacity-50"
                >
                  {studentsOfSelectedCourse.length === 0 ? (
                    <option value="">Sin coincidencias en este curso</option>
                  ) : (
                    studentsOfSelectedCourse.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.legajo} — {s.lastName}, {s.firstName} (DNI {s.dni})
                      </option>
                    ))
                  )}
                </select>
              </div>

              {selectedStudentObj && (
                <div className="lg:col-span-7 rounded-xl bg-slate-900/85 border border-slate-700 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-white">
                        {selectedStudentObj.lastName}, {selectedStudentObj.firstName}
                      </span>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-200">
                        {selectedStudentObj.legajo}
                      </span>
                      {selectedStudentObj.hasInclusionProject && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40">
                          PPI
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-slate-400">
                      DNI {selectedStudentObj.dni} ·{" "}
                      {selectedStudentObj.yearLevel
                        ? `${selectedStudentObj.yearLevel}° ${selectedStudentObj.divisionLetter} (${selectedStudentObj.shift})`
                        : selectedStudentObj.exitStatus}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={`/api/reports?type=legajo&studentId=${selectedStudentObj.id}`}
                      className="px-3 py-1.5 rounded-xl bg-violet-400 text-slate-950 font-bold text-xs flex items-center gap-1"
                    >
                      <span className="material-symbols-outlined text-[16px]">folder_shared</span>
                      <span>Legajo PDF</span>
                    </a>
                    <a
                      href={`/api/reports?type=boletin&studentId=${selectedStudentObj.id}`}
                      className="px-3 py-1.5 rounded-xl bg-sky-400 text-slate-950 font-bold text-xs flex items-center gap-1"
                    >
                      <span className="material-symbols-outlined text-[16px]">grading</span>
                      <span>Boletín Integral PDF</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="glass-panel rounded-2xl p-5 space-y-3 border border-violet-400/30">
              <h3 className="font-bold text-base">Legajo Digital Individual</h3>
              <p className="text-xs text-slate-400">
                Datos personales, domicilio, responsables, marca PPI, historial de cursos, inasistencias y calificaciones del estudiante seleccionado.
              </p>
              {studentId ? (
                <a
                  href={`/api/reports?type=legajo&studentId=${studentId}`}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-400 text-slate-950 font-bold text-xs"
                >
                  <span className="material-symbols-outlined text-[16px]">picture_as_pdf</span>
                  <span>Exportar Legajo PDF</span>
                </a>
              ) : (
                <span className="text-xs text-slate-500">Seleccione un estudiante arriba</span>
              )}
            </div>

            <div className="glass-panel rounded-2xl p-5 space-y-3 border border-sky-400/30">
              <h3 className="font-bold text-base">Boletín Integral / RITE Individual</h3>
              <p className="text-xs text-slate-400">
                Incluye en un único PDF oficial las materias de cursada regular, materias que recursa, mesas examinadoras e inasistencias.
              </p>
              {studentId ? (
                <a
                  href={`/api/reports?type=boletin&studentId=${studentId}`}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-400 text-slate-950 font-bold text-xs"
                >
                  <span className="material-symbols-outlined text-[16px]">picture_as_pdf</span>
                  <span>Exportar Boletín Integral PDF</span>
                </a>
              ) : (
                <span className="text-xs text-slate-500">Seleccione un estudiante arriba</span>
              )}
            </div>

            <div className="glass-panel rounded-2xl p-5 space-y-3 border border-emerald-400/30">
              <h3 className="font-bold text-base text-emerald-300">Planilla Sábana por Curso (Doble Entrada)</h3>
              <p className="text-xs text-slate-400">
                Cuadro de doble entrada del curso{" "}
                {activeSecObj ? `${activeSecObj.yearLevel}° ${activeSecObj.divisionLetter}` : "seleccionado"} con todas las materias e inasistencias al {date}.
              </p>
              {sectionId ? (
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/api/reports?type=sabana-calificaciones&format=xlsx&sectionId=${sectionId}&date=${date}`}
                    className="px-3.5 py-2 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs"
                  >
                    Excel (.xlsx)
                  </a>
                  <a
                    href={`/api/reports?type=sabana-calificaciones&format=pdf&sectionId=${sectionId}&date=${date}`}
                    className="px-3.5 py-2 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs"
                  >
                    PDF Apto Impresión
                  </a>
                </div>
              ) : (
                <p className="text-xs text-amber-300">Seleccione un curso arriba.</p>
              )}
            </div>

            <div className="glass-panel rounded-2xl p-5 space-y-3 border border-cyan-400/30">
              <h3 className="font-bold text-base">Parte Diario General de Asistencia</h3>
              <p className="text-xs text-slate-400">
                Formato oficial DGCyE para las 8 secciones (1°A a 6°A): Matriculadas/os, Presentes, Ausentes y Totales al {date}.
              </p>
              <a
                href={`/api/reports?type=parte-diario&date=${date}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs"
              >
                <span className="material-symbols-outlined text-[16px]">picture_as_pdf</span>
                <span>Descargar Parte Diario PDF ({date})</span>
              </a>
            </div>

            <div className="glass-panel rounded-2xl p-5 space-y-3 md:col-span-2">
              <h3 className="font-bold text-base">Listado Oficial de Matrícula (Por Curso o Padrón General)</h3>
              <p className="text-xs text-slate-400">
                Exportación en PDF apto para impresión o planilla Excel (.xlsx) del curso{" "}
                {activeSecObj ? `${activeSecObj.yearLevel}° ${activeSecObj.divisionLetter}` : "actual"} o de las 8 secciones completas.
              </p>
              <div className="flex flex-wrap gap-2">
                {sectionId && (
                  <>
                    <a
                      href={`/api/reports?type=matricula&format=pdf&sectionId=${sectionId}`}
                      className="px-3.5 py-2 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs"
                    >
                      Curso {activeSecObj ? `${activeSecObj.yearLevel}°${activeSecObj.divisionLetter}` : ""} PDF
                    </a>
                    <a
                      href={`/api/reports?type=matricula&format=xlsx&sectionId=${sectionId}`}
                      className="px-3.5 py-2 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs"
                    >
                      Curso {activeSecObj ? `${activeSecObj.yearLevel}°${activeSecObj.divisionLetter}` : ""} Excel
                    </a>
                  </>
                )}
                <a
                  href="/api/reports?type=matricula&format=pdf"
                  className="px-3.5 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 font-semibold text-xs"
                >
                  Toda la Escuela PDF
                </a>
                <a
                  href="/api/reports?type=matricula&format=xlsx"
                  className="px-3.5 py-2 rounded-xl bg-slate-800 border border-emerald-500/40 text-emerald-300 font-semibold text-xs"
                >
                  Toda la Escuela Excel (.xlsx)
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════ BLOQUE 2: INFORMES DE DOCENTES ═══════════════════ */}
      {activeTab === "docentes" && (
        <div className="space-y-5">
          <div className="glass-panel rounded-2xl p-5 space-y-4 border border-teal-400/35">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-teal-300 flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px]">person_search</span>
                <span>Buscador Rápido y Filtros del Plantel Docente</span>
              </h2>
              {(docSearch || docShift || docCourseLabel) && (
                <button
                  type="button"
                  onClick={() => {
                    setDocSearch("");
                    setDocShift("");
                    setDocCourseLabel("");
                  }}
                  className="text-xs text-teal-300 underline cursor-pointer"
                >
                  Limpiar filtros
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5">
                <label className="text-xs font-semibold text-slate-300">
                  Buscar por Apellido, Nombre, DNI, CUIT, Correo @abc.gob.ar o Materia
                </label>
                <input
                  type="search"
                  value={docSearch}
                  onChange={(e) => setDocSearch(e.target.value)}
                  placeholder="Ej.: Granella, Historia, DNI/CUIT o @abc.gob.ar..."
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-teal-400/50 px-3.5 text-sm"
                />
              </div>

              <div className="md:col-span-2">
                <label className="text-xs font-semibold text-slate-300">Turno</label>
                <select
                  value={docShift}
                  onChange={(e) => setDocShift(e.target.value)}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                >
                  <option value="">Todos</option>
                  <option value="MAÑANA">Mañana</option>
                  <option value="TARDE">Tarde</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="text-xs font-semibold text-slate-300">Curso Asignado</label>
                <select
                  value={docCourseLabel}
                  onChange={(e) => setDocCourseLabel(e.target.value)}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                >
                  <option value="">Todos los cursos</option>
                  {sections.map((s) => {
                    const lbl = `${s.yearLevel}° ${s.divisionLetter}`;
                    return (
                      <option key={s.id} value={lbl}>
                        {lbl} ({s.shift})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="text-xs font-semibold text-teal-300">
                  Docente Filtrado ({filteredTeachers.length})
                </label>
                <select
                  value={selectedStaffId}
                  onChange={(e) => setSelectedStaffId(e.target.value)}
                  disabled={filteredTeachers.length === 0}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-teal-500/50 px-3 text-sm disabled:opacity-50"
                >
                  {filteredTeachers.length === 0 ? (
                    <option value="">Sin docentes para el filtro</option>
                  ) : (
                    filteredTeachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.lastName}, {t.firstName} {t.dni ? `(DNI ${t.dni})` : ""}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {selectedTeacherObj && (
              <div className="rounded-xl bg-slate-900/85 border border-slate-700 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-white">
                      {selectedTeacherObj.lastName}, {selectedTeacherObj.firstName}
                    </span>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-teal-500/20 text-teal-200">
                      {selectedTeacherObj.position ?? "DOCENTE"}
                    </span>
                  </div>
                  <p className="text-xs font-mono text-slate-400">
                    DNI: {selectedTeacherObj.dni || "S/D"} · CUIT: {selectedTeacherObj.cuil || "S/D"} · Correo:{" "}
                    {selectedTeacherObj.email || "Sin correo ABC"} · Materias:{" "}
                    {(selectedTeacherObj.assignments ?? []).length} · Inasistencias:{" "}
                    {(selectedTeacherObj.absences ?? []).length}
                  </p>
                </div>
                <a
                  href={`/api/reports?type=legajo-docente&staffId=${selectedTeacherObj.id}`}
                  className="px-4 py-2 rounded-xl bg-teal-400 text-slate-950 font-bold text-xs flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[17px]">picture_as_pdf</span>
                  <span>Descargar Legajo Docente PDF</span>
                </a>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="glass-panel rounded-2xl p-5 space-y-3 border border-teal-400/35">
              <h3 className="font-bold text-base">Legajo Integral Individual de Docente</h3>
              <p className="text-xs text-slate-400">
                Ficha oficial PDF con CUIT, DNI, fecha de nacimiento, correo @abc.gob.ar, cursos, materias, suplencias, toma de lista e historial de inasistencias.
              </p>
              {selectedStaffId ? (
                <a
                  href={`/api/reports?type=legajo-docente&staffId=${selectedStaffId}`}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-400 text-slate-950 font-bold text-xs"
                >
                  <span className="material-symbols-outlined text-[16px]">badge</span>
                  <span>Exportar Legajo Docente PDF</span>
                </a>
              ) : (
                <span className="text-xs text-slate-500">Seleccione un docente en el buscador</span>
              )}
            </div>

            <div className="glass-panel rounded-2xl p-5 space-y-3 border border-amber-400/35">
              <h3 className="font-bold text-base">Informe Semanal de Inasistencias Docentes</h3>
              <p className="text-xs text-slate-400">
                Incluye únicamente a los docentes que registraron ausencias durante la semana elegida (omite asistencia perfecta).
              </p>
              <select
                value={selectedWeekMonday}
                onChange={(e) => setSelectedWeekMonday(e.target.value)}
                className="w-full min-h-[38px] rounded-xl bg-slate-900 border border-amber-400/40 px-2.5 text-xs text-amber-100"
              >
                {recentWeeks.map((w) => (
                  <option key={w.monday} value={w.monday}>
                    {w.label}
                  </option>
                ))}
              </select>
              <a
                href={`/api/reports?type=asistencia-docente-semanal&date=${selectedWeekMonday || date}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs"
              >
                <span className="material-symbols-outlined text-[16px]">picture_as_pdf</span>
                <span>Descargar Informe Semanal PDF</span>
              </a>
            </div>

            <div className="glass-panel rounded-2xl p-5 space-y-3 border border-emerald-400/35">
              <h3 className="font-bold text-base">Padrón Docente y Distribución POFA</h3>
              <p className="text-xs text-slate-400">
                Distribución completa de materias, cursos, horarios, correos @abc.gob.ar y suplencias activas (respeta los filtros superiores).
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={`/api/reports?${padronQuery.toString()}&format=pdf`}
                  className="px-3.5 py-2 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs"
                >
                  Descargar PDF
                </a>
                <a
                  href={`/api/reports?${padronQuery.toString()}&format=xlsx`}
                  className="px-3.5 py-2 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs"
                >
                  Descargar Excel (.xlsx)
                </a>
              </div>
            </div>
          </div>

          {/* Tabla rápida de localización y exportación directa de Legajos Docentes */}
          <div className="glass-panel rounded-2xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-900/85 border-b border-slate-800 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Resultados de Búsqueda Rápida Docente ({filteredTeachers.length})
              </h3>
              <span className="text-[11px] font-mono text-slate-400">Clic en cualquier fila para descargar su Legajo PDF</span>
            </div>
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-900/90 text-slate-400 uppercase sticky top-0">
                  <tr>
                    <th className="text-left px-4 py-2.5">Docente</th>
                    <th className="text-left px-3 py-2.5">DNI / CUIT</th>
                    <th className="text-left px-3 py-2.5">Correo @abc.gob.ar</th>
                    <th className="text-left px-3 py-2.5">Cursos y Materias</th>
                    <th className="text-center px-3 py-2.5">Inasist.</th>
                    <th className="text-right px-4 py-2.5">Exportar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredTeachers.slice(0, 50).map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => setSelectedStaffId(t.id)}
                      className={`hover:bg-slate-800/50 cursor-pointer ${
                        t.id === selectedStaffId ? "bg-teal-500/10" : ""
                      }`}
                    >
                      <td className="px-4 py-2.5 font-semibold text-white">
                        {t.lastName}, {t.firstName}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-300">
                        {[t.dni, t.cuil].filter(Boolean).join(" · ") || "—"}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-teal-300">{t.email || "—"}</td>
                      <td className="px-3 py-2.5 text-slate-300">
                        {(t.assignments ?? []).length > 0
                          ? (t.assignments ?? [])
                              .map((a: any) => `${a.subjectName} (${a.courseLabel})`)
                              .join(" · ")
                          : "Sin cursos activos"}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono">
                        {(t.absences ?? []).length}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <a
                          href={`/api/reports?type=legajo-docente&staffId=${t.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-400 text-slate-950 font-bold text-[11px]"
                        >
                          <span className="material-symbols-outlined text-[14px]">download</span>
                          <span>Legajo PDF</span>
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
