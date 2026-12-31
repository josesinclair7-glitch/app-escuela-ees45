"use client";

import { useEffect, useMemo, useState } from "react";
import PpiBadge from "@/components/PpiBadge";
import { validateEdteTrajectory } from "@/lib/grade-math";

const STATE_STYLES: Record<string, string> = {
  CURSA: "bg-sky-500/25 text-sky-200 border-sky-400/60",
  PENDIENTE_DEFINICION: "bg-orange-500/25 text-orange-200 border-orange-400/60",
  A_RECURSAR: "bg-amber-500/25 text-amber-200 border-amber-400/60",
  A_CURSAR_PRIMERA_VEZ: "bg-emerald-500/25 text-emerald-200 border-emerald-400/60",
  A_INTENSIFICAR: "bg-cyan-500/25 text-cyan-200 border-cyan-400/60",
  APROBADA: "bg-teal-500/15 text-teal-300 border-teal-500/30",
  SIN_CURSAR: "bg-slate-800/80 text-slate-300 border-slate-600/50",
};

const EXAM_GRADE_OPTIONS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "AUS"];

export default function EdteAndActasPage() {
  const [role, setRole] = useState<string>("");
  const [tab, setTab] = useState<"trayectorias" | "actas" | "cierre">("trayectorias");
  const [canManageEdte, setCanManageEdte] = useState(false);
  const [isConduccion, setIsConduccion] = useState(false);
  const [cycles, setCycles] = useState<any[]>([]);
  const [edteSections, setEdteSections] = useState<any[]>([]);
  const [selectedSectionFilter, setSelectedSectionFilter] = useState("");
  const [year, setYear] = useState("");
  const [dniFilter, setDniFilter] = useState("");
  const [nameFilter, setNameFilter] = useState("");
  const [students, setStudents] = useState<any[]>([]);

  // Habilitación de docentes al EDTE (Conducción)
  const [allTeachers, setAllTeachers] = useState<any[]>([]);
  const [authorizedStaffIds, setAuthorizedStaffIds] = useState<string[]>([]);
  const [teacherToAuthorize, setTeacherToAuthorize] = useState("");

  // Estudiante seleccionado para definir trayectoria
  const [selectedStudent, setSelectedStudent] = useState<any>(null);
  const [selectedEnrollment, setSelectedEnrollment] = useState<any>(null);
  const [selectedCycle, setSelectedCycle] = useState<any>(null);
  const [trajRows, setTrajRows] = useState<any[]>([]);
  const [savingTraj, setSavingTraj] = useState(false);

  // Actas Volantes de Mesas Examinadoras
  const [periodFilter, setPeriodFilter] = useState("TODOS");
  const [boards, setBoards] = useState<any[]>([]);
  const [subjectsList, setSubjectsList] = useState<any[]>([]);
  const [boardStaff, setBoardStaff] = useState<any[]>([]);
  const [allStudentsForBoard, setAllStudentsForBoard] = useState<any[]>([]);
  const [canCreateBoard, setCanCreateBoard] = useState(false);
  const [canGradeBoard, setCanGradeBoard] = useState(false);
  const [canDownloadBoardPdf, setCanDownloadBoardPdf] = useState(false);
  const [newBoard, setNewBoard] = useState({
    period: "TODOS",
    subjectId: "",
    examDate: new Date().toISOString().slice(0, 10),
    examTime: "08:00",
    bookNumber: "1",
    folioNumber: "1",
    presidentStaffId: "",
    vocal1StaffId: "",
    vocal2StaffId: "",
    studentIds: [] as string[],
  });
  const [extraStudentId, setExtraStudentId] = useState("");
  const [expandedBoardId, setExpandedBoardId] = useState<string | null>(null);
  const [boardGrades, setBoardGrades] = useState<
    Record<
      string,
      {
        initialPendingSaberes: string;
        agostoGrade: string;
        diciembreGrade: string;
        febreroGrade: string;
        finalGrade: string;
        finalPendingSaberes: string;
        condition: string;
      }
    >
  >({});

  // Cierre de Ciclo 2026 -> 2027
  const [cyclePreview, setCyclePreview] = useState<any>(null);
  const [overrides, setOverrides] = useState<Record<string, { decision: "promociona" | "permanece" | "egresa" }>>({});
  const [closingBusy, setClosingBusy] = useState(false);

  const [msg, setMsg] = useState<string | null>(null);

  async function loadEdteSearch(customDni = dniFilter, customQ = nameFilter, secId = selectedSectionFilter) {
    const params = new URLSearchParams();
    if (year) params.set("year", year);
    if (secId) params.set("sectionId", secId);
    if (customDni) params.set("dni", customDni);
    if (customQ) params.set("q", customQ);
    const res = await fetch(`/api/edte?${params.toString()}`);
    if (!res.ok) return;
    const d = await res.json();
    setCanManageEdte(Boolean(d.canEditEdte ?? d.canManageEdte));
    setIsConduccion(Boolean(d.isConduccion));
    setCycles(d.cycles ?? []);
    setEdteSections(d.sections ?? []);
    setAuthorizedStaffIds(d.authorizedStaffIds ?? []);
    setAllTeachers(d.allTeachers ?? []);
    setStudents(d.students ?? []);
  }

  async function loadStudentTrajectory(studentId: string) {
    const params = new URLSearchParams({ studentId });
    if (year) params.set("year", year);
    const res = await fetch(`/api/edte?${params.toString()}`);
    if (!res.ok) return;
    const d = await res.json();
    setSelectedStudent(d.student);
    setSelectedEnrollment(d.enrollment);
    setSelectedCycle(d.cycle);
    setTrajRows(d.rows ?? []);
  }

  async function loadBoards(p = periodFilter) {
    const query = p && p !== "TODOS" ? `?period=${p}` : "";
    const res = await fetch(`/api/exam-boards${query}`);
    if (!res.ok) return;
    const d = await res.json();
    if (d.role) setRole(d.role);
    const loadedBoards = d.boards ?? [];
    setBoards(loadedBoards);
    setSubjectsList(d.subjects ?? []);
    setBoardStaff(d.staff ?? []);
    setAllStudentsForBoard(d.allStudents ?? []);
    setCanCreateBoard(Boolean(d.canCreate));
    setCanGradeBoard(Boolean(d.canGrade));
    setCanDownloadBoardPdf(Boolean(d.canDownloadPdf));
    if (d.role === "docente" && loadedBoards.length > 0 && !expandedBoardId) {
      setExpandedBoardId(loadedBoards[0].id);
    }
    if (!newBoard.subjectId && d.subjects?.[0]?.id) {
      setNewBoard((prev) => ({ ...prev, subjectId: d.subjects[0].id }));
    }
  }

  async function loadCyclePreview() {
    const res = await fetch("/api/cycles?preview=true");
    if (res.ok) setCyclePreview(await res.json());
  }

  useEffect(() => {
    loadEdteSearch();
    loadBoards();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);

  useEffect(() => {
    loadEdteSearch(dniFilter, nameFilter, selectedSectionFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSectionFilter]);

  useEffect(() => {
    loadBoards(periodFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodFilter]);

  useEffect(() => {
    if (!canCreateBoard || !newBoard.subjectId || newBoard.subjectId === "TODAS") return;
    fetch(`/api/exam-boards?suggestSubjectId=${newBoard.subjectId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.suggested) {
          setNewBoard((prev) => ({ ...prev, studentIds: d.suggested.map((s: any) => s.id) }));
        }
      });
  }, [canCreateBoard, newBoard.subjectId]);

  const groupedStudentsByCourse = useMemo(() => {
    const groups = new Map<string, { sectionId: string; label: string; shift: string; items: any[] }>();
    for (const s of students) {
      const key = s.sectionId ?? `${s.yearLevel}-${s.divisionLetter}`;
      if (!groups.has(key)) {
        groups.set(key, {
          sectionId: key,
          label: `${s.yearLevel}° ${s.divisionLetter}`,
          shift: s.shift,
          items: [],
        });
      }
      groups.get(key)!.items.push(s);
    }
    return [...groups.values()];
  }, [students]);

  async function toggleAuthorizedTeacher(staffId: string, add: boolean) {
    const next = add
      ? [...new Set([...authorizedStaffIds, staffId])]
      : authorizedStaffIds.filter((id) => id !== staffId);
    const res = await fetch("/api/edte", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "authorize_teachers", staffIds: next }),
    });
    if (res.ok) {
      setAuthorizedStaffIds(next);
      setTeacherToAuthorize("");
      setMsg("Permisos de acceso docente al EDTE actualizados.");
    }
  }

  async function saveTrajectory() {
    if (!selectedStudent || !selectedCycle) return;
    const check = validateEdteTrajectory({
      rows: trajRows,
      studentCurrentYearLevel: selectedEnrollment?.yearLevel ?? 6,
      isCompletaCarrera: selectedStudent?.status === "completa_carrera",
    });
    if (!check.valid) {
      setMsg(`Advertencia de trayectoria: ${check.warnings.join(" · ")}`);
      return;
    }
    setSavingTraj(true);
    setMsg(null);
    const res = await fetch("/api/edte", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "save_trajectory",
        studentId: selectedStudent.id,
        schoolYearId: selectedCycle.id,
        rows: trajRows,
      }),
    });
    const d = await res.json();
    setSavingTraj(false);
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setMsg(
        `Trayectoria guardada para ${selectedStudent.lastName}, ${selectedStudent.firstName}. Sincronización automática completada: Actas Volantes (${d.syncedExamBoards} inscripción/es) y Planillas de Calificaciones.`,
      );
      loadEdteSearch();
      loadBoards();
    }
  }

  async function resetTrajectory() {
    if (!selectedStudent || !selectedCycle) return;
    if (!window.confirm("¿Rehacer y restablecer la definición manual de trayectoria de este estudiante?")) return;
    await fetch("/api/edte", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "reset_trajectory",
        studentId: selectedStudent.id,
        schoolYearId: selectedCycle.id,
      }),
    });
    setMsg("Definición restablecida.");
    loadStudentTrajectory(selectedStudent.id);
    loadEdteSearch();
  }

  async function createExamBoard(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/exam-boards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newBoard),
    });
    const d = await res.json();
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setMsg(`Se generaron ${d.count ?? 1} Acta(s) Volante(s) de Mesa Examinadora (${newBoard.period}).`);
      loadBoards();
    }
  }

  async function saveBoardGrades(board: any) {
    if (!canGradeBoard) return;
    const entries = board.students.map((st: any) => {
      const edit = boardGrades[st.id];
      return {
        id: st.id,
        initialPendingSaberes: edit ? edit.initialPendingSaberes : st.initialPendingSaberes,
        agostoGrade: edit ? edit.agostoGrade : st.agostoGrade,
        diciembreGrade: edit ? edit.diciembreGrade : st.diciembreGrade,
        febreroGrade: edit ? edit.febreroGrade : st.febreroGrade,
        finalGrade: edit ? edit.finalGrade : st.finalGrade,
        finalPendingSaberes: edit ? edit.finalPendingSaberes : st.finalPendingSaberes,
        condition: edit ? edit.condition : st.condition,
      };
    });
    const res = await fetch("/api/exam-boards", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ boardId: board.id, entries }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg(`Error: ${d.error}`);
      return;
    }
    setMsg("Calificaciones y saberes del Acta Volante guardados correctamente.");
    loadBoards();
  }

  // Modal de doble confirmación para Cierre de Ciclo Lectivo (Correcciones 10 Punto 5)
  const [showCloseCycleModal, setShowCloseCycleModal] = useState(false);
  const [closeConfirmText, setCloseConfirmText] = useState("");
  const [closeConfirmPwd, setCloseConfirmPwd] = useState("");

  async function handleCloseCycle(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!cyclePreview?.active) return;
    if (closeConfirmText.trim().toUpperCase() !== "CERRAR CICLO") {
      setMsg('Debe escribir exactamente "CERRAR CICLO" para confirmar el cierre.');
      return;
    }
    if (closeConfirmPwd.trim().length < 4) {
      setMsg("Debe ingresar su contraseña directiva para confirmar el cierre.");
      return;
    }
    setClosingBusy(true);
    const res = await fetch("/api/cycles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromYear: cyclePreview.active.year,
        toYear: cyclePreview.nextYear,
        confirmationText: closeConfirmText.trim().toUpperCase(),
        confirmationPassword: closeConfirmPwd.trim(),
        overrides,
      }),
    });
    const out = await res.json();
    setClosingBusy(false);
    if (!res.ok) setMsg(`Error: ${out.error}`);
    else {
      setShowCloseCycleModal(false);
      setCloseConfirmText("");
      setCloseConfirmPwd("");
      setMsg(
        `Ciclo ${out.fromYear} cerrado y respaldado automáticamente → Ciclo ${out.toYear} activo (Promovidos: ${out.summary?.promoted ?? 0}, Permanecen: ${out.summary?.stayed ?? 0}, Egresados: ${out.summary?.graduated ?? 0}, Completa Carrera: ${out.summary?.completaCarrera ?? 0}).`,
      );
      loadCyclePreview();
    }
  }

  const edteValidation = useMemo(
    () =>
      validateEdteTrajectory({
        rows: trajRows,
        studentCurrentYearLevel: selectedEnrollment?.yearLevel ?? 6,
        isCompletaCarrera: selectedStudent?.status === "completa_carrera",
      }),
    [trajRows, selectedEnrollment?.yearLevel, selectedStudent?.status],
  );
  const owedCount = edteValidation.owedTotal;
  const intensifyCount = edteValidation.mesaTotal;
  const recurseCount = trajRows.filter((r) => r.edteState === "A_RECURSAR").length;
  const totalCursadaActiva = edteValidation.cursadaTotal;

  function deriveConditionFromValue(val: string): string {
    if (!val) return "PENDIENTE";
    if (val === "AUS") return "AUSENTE";
    const n = Number(val);
    if (Number.isNaN(n)) return "PENDIENTE";
    return n >= 4 ? "APROBADO" : "DESAPROBADO";
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-mono text-cyan-300">RES. CONJUNTA 1650/24 — ANEXO 5</span>
          <h1 className="text-2xl font-bold">Consola EDTE — Definición de Trayectorias</h1>
          <p className="text-sm text-slate-400">
            {canManageEdte || role === "eoe"
              ? "Agrupación por curso, definición de trayectorias educativas y sincronización automática hacia Actas Volantes (Todos los períodos)."
              : "Consulte sus mesas examinadoras asignadas desde la sección independiente Actas Volantes."}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {role !== "eoe" && (
            <a
              href="/actas-volantes"
              className="min-h-[40px] px-4 rounded-xl text-xs font-bold border bg-cyan-500/15 border-cyan-400/50 text-cyan-200 flex items-center gap-1.5 hover:bg-cyan-500/25"
            >
              <span className="material-symbols-outlined text-[18px]">description</span>
              <span>Ir a Actas Volantes</span>
            </a>
          )}
          {isConduccion && (
            <a
              href="/cierre-ciclo"
              className="min-h-[40px] px-4 rounded-xl text-xs font-bold border bg-rose-500/15 border-rose-400/50 text-rose-200 flex items-center gap-1.5 hover:bg-rose-500/25"
            >
              <span className="material-symbols-outlined text-[18px]">event_repeat</span>
              <span>Cierre de Ciclo Lectivo (Conducción)</span>
            </a>
          )}
        </div>
      </div>

      {msg && (
        <div className="rounded-xl bg-cyan-950/60 border border-cyan-400/40 px-4 py-3 text-sm text-cyan-100 flex items-center justify-between gap-2">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-xs underline cursor-pointer shrink-0">
            Cerrar
          </button>
        </div>
      )}

      {/* ─────────── VISTA ÚNICA: TRAYECTORIAS Y EDTE AGRUPADAS POR CURSO (EOE también accede solo a Trayectorias) ─────────── */}
      {(canManageEdte || role === "eoe") && (
        <div className="space-y-5">
          {isConduccion && (
            <div className="glass-panel rounded-2xl p-4 space-y-3 border-cyan-400/30">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-cyan-300">
                    Docentes Habilitados para Definir Trayectorias EDTE 5+ (Conducción)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Nota: Todos los docentes ya tienen acceso automático por defecto a sus Actas de Mesas Examinadoras sin requerir esta habilitación.
                  </p>
                </div>
                <div className="flex gap-2">
                  <select
                    value={teacherToAuthorize}
                    onChange={(e) => setTeacherToAuthorize(e.target.value)}
                    className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs min-w-[230px]"
                  >
                    <option value="">Seleccionar docente para consola EDTE...</option>
                    {allTeachers
                      .filter((t) => !authorizedStaffIds.includes(t.id))
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.lastName}, {t.firstName} ({t.position ?? "DOCENTE"})
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    disabled={!teacherToAuthorize}
                    onClick={() => teacherToAuthorize && toggleAuthorizedTeacher(teacherToAuthorize, true)}
                    className="min-h-[38px] px-3.5 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-40"
                  >
                    Habilitar
                  </button>
                </div>
              </div>

              {authorizedStaffIds.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {authorizedStaffIds.map((sid) => {
                    const t = allTeachers.find((x) => x.id === sid);
                    return (
                      <span
                        key={sid}
                        className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/40 text-xs text-cyan-200"
                      >
                        <span>{t ? `${t.lastName}, ${t.firstName}` : sid}</span>
                        <button
                          type="button"
                          onClick={() => toggleAuthorizedTeacher(sid, false)}
                          className="text-rose-300 hover:text-rose-200 font-bold cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase text-slate-300 mr-1">Filtrar por Curso:</span>
              <button
                type="button"
                onClick={() => setSelectedSectionFilter("")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  selectedSectionFilter === ""
                    ? "bg-cyan-400 text-slate-950 border-cyan-300"
                    : "bg-slate-900 border-slate-700 text-slate-300"
                }`}
              >
                Todos los Cursos
              </button>
              {edteSections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    setSelectedStudent(null);
                    setSelectedSectionFilter(sec.id);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    selectedSectionFilter === sec.id
                      ? "bg-cyan-400 text-slate-950 border-cyan-300"
                      : "bg-slate-900 border-slate-700 text-slate-300 hover:border-cyan-400/50"
                  }`}
                >
                  {sec.yearLevel}° {sec.divisionLetter}{" "}
                  <span className="font-normal opacity-80">({sec.shift === "MAÑANA" ? "TM" : "TT"})</span>
                </button>
              ))}
            </div>

            {/* Fase 6 Módulo 4: Relevamiento de Materias Adeudadas por Curso (PDF y Excel con N.° de Acta y Calificación) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
              <p className="text-xs text-slate-400">
                Relevamiento de estudiantes con materias adeudadas de años anteriores (incluye{" "}
                <strong className="text-slate-200">N.° de acta</strong> y{" "}
                <strong className="text-slate-200">calificación registrada</strong>):
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={`/api/edte?relevamiento=pdf&year=${year}${selectedSectionFilter ? `&sectionId=${selectedSectionFilter}` : ""}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-2 rounded-xl bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-bold hover:bg-cyan-500/30"
                >
                  Descargar Relevamiento PDF {selectedSectionFilter ? "(Curso)" : "(Todos)"}
                </a>
                <a
                  href={`/api/edte?relevamiento=xlsx&year=${year}${selectedSectionFilter ? `&sectionId=${selectedSectionFilter}` : ""}`}
                  className="px-3.5 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-xs font-bold hover:bg-emerald-500/30"
                >
                  Descargar Relevamiento Excel
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end pt-1">
              <div>
                <label className="text-xs text-slate-400">Ciclo Lectivo</label>
                <select
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                >
                  {cycles.map((c) => (
                    <option key={c.id} value={c.year}>
                      {c.year}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-400">Documento</label>
                <input
                  value={dniFilter}
                  onChange={(e) => setDniFilter(e.target.value)}
                  placeholder="DNI del estudiante..."
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="text-xs text-slate-400">Apellido y Nombre</label>
                <input
                  value={nameFilter}
                  onChange={(e) => setNameFilter(e.target.value)}
                  placeholder="Buscar estudiante..."
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => loadEdteSearch()}
                  className="flex-1 min-h-[40px] rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Buscar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDniFilter("");
                    setNameFilter("");
                    setSelectedSectionFilter("");
                    setSelectedStudent(null);
                    loadEdteSearch("", "", "");
                  }}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-800 border border-slate-700 text-xs cursor-pointer"
                >
                  Limpiar
                </button>
              </div>
            </div>
          </div>

          {!selectedStudent ? (
            <div className="space-y-4">
              {groupedStudentsByCourse.length === 0 ? (
                <div className="glass-panel rounded-2xl p-8 text-center text-sm text-slate-400">
                  No se encontraron estudiantes para los filtros aplicados.
                </div>
              ) : (
                groupedStudentsByCourse.map((grp) => (
                  <div key={grp.sectionId} className="glass-panel rounded-2xl overflow-hidden">
                    <div className="px-4 py-3 bg-slate-900/85 border-b border-slate-800 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span className="px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-bold text-sm">
                          Curso {grp.label}
                        </span>
                        <span className="text-xs text-slate-400 font-mono">Turno {grp.shift}</span>
                      </div>
                      <span className="text-xs font-mono text-slate-300">{grp.items.length} estudiantes</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-900/50 text-xs uppercase text-slate-400">
                          <tr>
                            <th className="text-left px-4 py-2.5">Legajo</th>
                            <th className="text-left px-4 py-2.5">Estudiante</th>
                            <th className="text-left px-4 py-2.5">DNI</th>
                            <th className="text-left px-4 py-2.5">Situación de Pendientes</th>
                            <th className="text-right px-4 py-2.5">Acción</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {grp.items.map((s) => (
                            <tr key={s.id} className="hover:bg-slate-800/40">
                              <td className="px-4 py-2 font-mono text-xs text-cyan-300">{s.legajo}</td>
                              <td className="px-4 py-2 font-semibold">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span>
                                    {s.lastName}, {s.firstName}
                                  </span>
                                  <PpiBadge
                                    studentId={s.id}
                                    studentName={`${s.lastName}, ${s.firstName}`}
                                    hasPpi={s.hasInclusionProject}
                                    role={role}
                                  />
                                </div>
                              </td>
                              <td className="px-4 py-2 font-mono text-xs">{s.dni}</td>
                              <td className="px-4 py-2">
                                <span
                                  className={`px-2.5 py-0.5 rounded-full text-xs font-mono border ${
                                    s.owedCount >= 5
                                      ? "bg-rose-500/20 border-rose-400/50 text-rose-200 font-bold"
                                      : s.owedCount > 0
                                        ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-200"
                                        : "bg-slate-800 border-slate-700 text-slate-400"
                                  }`}
                                >
                                  {s.owedCount === 0
                                    ? "Sin pendientes de años anteriores"
                                    : s.owedCount <= 4
                                      ? `${s.owedCount} pendiente(s) · Definida automáticamente (Mesa examinadora)`
                                      : `${s.owedCount} pendientes · Requiere definición manual EDTE (Recursa: ${s.recurseCount})`}
                                </span>
                              </td>
                              <td className="px-4 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => loadStudentTrajectory(s.id)}
                                  className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                                    s.owedCount >= 5
                                      ? "bg-rose-500/20 border-rose-400/50 text-rose-200"
                                      : "bg-cyan-500/20 border-cyan-400/50 text-cyan-200"
                                  }`}
                                >
                                  {s.owedCount >= 5 ? "Definir Trayectoria (5+)" : "Ver / Editar Trayectoria"}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="glass-panel rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 border-cyan-400/40">
                <div>
                  <button
                    type="button"
                    onClick={() => setSelectedStudent(null)}
                    className="text-xs text-cyan-300 hover:underline mb-1 inline-flex items-center gap-1 cursor-pointer"
                  >
                    ← Volver al listado agrupado por curso
                  </button>
                  <h2 className="text-lg font-bold flex items-center gap-2 flex-wrap">
                    <span>
                      Estudiante: {selectedStudent.lastName}, {selectedStudent.firstName} — DNI: {selectedStudent.dni}
                    </span>
                    <PpiBadge
                      studentId={selectedStudent.id}
                      studentName={`${selectedStudent.lastName}, ${selectedStudent.firstName}`}
                      hasPpi={selectedStudent.hasInclusionProject}
                      role={role}
                    />
                  </h2>
                  <p className="text-xs text-slate-400">
                    Curso actual:{" "}
                    {selectedEnrollment
                      ? `${selectedEnrollment.yearLevel}° ${selectedEnrollment.divisionLetter} (${selectedEnrollment.shift})`
                      : "-"}{" "}
                    · Al guardar se sincroniza automáticamente con Actas Volantes y Planillas de Calificaciones.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/api/edte?studentId=${selectedStudent.id}&format=pdf${selectedCycle ? `&year=${selectedCycle.year}` : ""}`}
                    className="min-h-[40px] px-4 rounded-xl bg-slate-900 border border-cyan-400/50 text-cyan-200 text-xs font-bold flex items-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-[18px]">download</span>
                    <span>Descargar Trayectoria PDF</span>
                  </a>
                  {canManageEdte && role !== "docente" ? (
                    <>
                      <button
                        type="button"
                        onClick={resetTrajectory}
                        className="min-h-[40px] px-4 rounded-xl bg-slate-800 border border-rose-400/40 text-rose-200 text-xs font-bold cursor-pointer"
                      >
                        Rehacer
                      </button>
                      <button
                        type="button"
                        disabled={savingTraj || !edteValidation.valid}
                        onClick={saveTrajectory}
                        title={
                          !edteValidation.valid
                            ? "Corregí las reglas de trayectoria resaltadas en rojo para habilitar Guardar"
                            : undefined
                        }
                        className={`min-h-[40px] px-5 rounded-xl font-bold text-xs flex items-center gap-1.5 ${
                          !edteValidation.valid
                            ? "bg-slate-700/80 border border-slate-600 text-slate-300 cursor-not-allowed opacity-70"
                            : "bg-gradient-to-r from-cyan-400 to-blue-600 text-slate-950 cursor-pointer"
                        }`}
                      >
                        <span className="material-symbols-outlined text-[16px]">
                          {!edteValidation.valid ? "block" : "save"}
                        </span>
                        <span>
                          {savingTraj ? "Sincronizando..." : "Guardar y Sincronizar Actas/Planillas"}
                        </span>
                      </button>
                    </>
                  ) : (
                    <span className="px-3 py-2 rounded-xl bg-slate-800/80 border border-slate-700 text-xs text-slate-300 font-semibold">
                      Modo Solo Lectura ({role === "docente" ? "Docente" : "Consulta"})
                    </span>
                  )}
                </div>
              </div>

              {/* Fase 19 Módulo 5: Contadores en vivo durante la edición + resaltado rojo ante incumplimiento */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div
                  className={`glass-panel rounded-xl p-3.5 border transition ${
                    totalCursadaActiva > 12
                      ? "border-rose-500 bg-rose-950/55 shadow-[0_0_16px_rgba(244,63,94,0.28)]"
                      : "border-emerald-400/35"
                  }`}
                >
                  <p className={totalCursadaActiva > 12 ? "text-rose-200 font-bold" : "text-slate-400"}>
                    Cursadas / Recursadas
                  </p>
                  <p
                    className={`text-2xl font-bold tabular-nums mt-0.5 ${
                      totalCursadaActiva > 12 ? "text-rose-300" : "text-emerald-300"
                    }`}
                  >
                    {totalCursadaActiva} / 12
                  </p>
                  <p className={`text-[11px] mt-0.5 ${totalCursadaActiva > 12 ? "text-rose-200 font-semibold" : "text-slate-400"}`}>
                    {totalCursadaActiva > 12
                      ? `Excedido por ${totalCursadaActiva - 12} materia(s): reasigná al menos ${totalCursadaActiva - 12}.`
                      : `Incluye ${recurseCount} recursada(s) · Dentro del tope anual.`}
                  </p>
                </div>

                <div
                  className={`glass-panel rounded-xl p-3.5 border transition ${
                    intensifyCount > 4
                      ? "border-rose-500 bg-rose-950/55 shadow-[0_0_16px_rgba(244,63,94,0.28)]"
                      : "border-cyan-400/35"
                  }`}
                >
                  <p className={intensifyCount > 4 ? "text-rose-200 font-bold" : "text-slate-400"}>
                    Mesas examinadoras
                  </p>
                  <p
                    className={`text-2xl font-bold tabular-nums mt-0.5 ${
                      intensifyCount > 4 ? "text-rose-300" : "text-cyan-300"
                    }`}
                  >
                    {intensifyCount} / 4
                  </p>
                  <p className={`text-[11px] mt-0.5 ${intensifyCount > 4 ? "text-rose-200 font-semibold" : "text-slate-400"}`}>
                    {intensifyCount > 4
                      ? `Excedido por ${intensifyCount - 4} materia(s): reasigná al menos ${intensifyCount - 4}.`
                      : "Dentro del límite reglamentario de 4 mesas."}
                  </p>
                </div>

                <div
                  className={`glass-panel rounded-xl p-3.5 border transition ${
                    !edteValidation.sinCursarAllowed && trajRows.some((r) => r.edteState === "SIN_CURSAR")
                      ? "border-rose-500 bg-rose-950/55 shadow-[0_0_16px_rgba(244,63,94,0.28)]"
                      : owedCount >= 5
                        ? "border-amber-400/55"
                        : "border-slate-700"
                  }`}
                >
                  <p className="text-slate-400">Materias adeudadas totales</p>
                  <p className="text-2xl font-bold tabular-nums text-amber-300 mt-0.5">{owedCount}</p>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    {owedCount > 16
                      ? `Habilita "Sin cursar" (${owedCount} > 16 adeudadas)`
                      : `No habilita "Sin cursar" (requiere > 16; faltan ${17 - owedCount})`}
                  </p>
                </div>
              </div>

              {/* Validación humana específica: qué tope se superó y cuántas materias reasignar */}
              {!edteValidation.valid && (
                <div className="rounded-2xl bg-rose-950/80 border-2 border-rose-500/80 p-4 space-y-2 text-xs text-rose-100">
                  <p className="font-bold text-rose-200 uppercase tracking-wider flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[18px]">error</span>
                    <span>No se puede guardar — Corregí los siguientes topes antes de continuar:</span>
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    {totalCursadaActiva > 12 && (
                      <li>
                        <strong>Tope de Cursadas / Recursadas superado ({totalCursadaActiva} / 12):</strong> debés
                        reasignar al menos <strong>{totalCursadaActiva - 12}</strong> materia(s) fuera de cursada o
                        recursada.
                      </li>
                    )}
                    {intensifyCount > 4 && (
                      <li>
                        <strong>Tope de Mesas examinadoras superado ({intensifyCount} / 4):</strong> debés reasignar al
                        menos <strong>{intensifyCount - 4}</strong> materia(s) fuera de &ldquo;Mesa examinadora&rdquo;.
                      </li>
                    )}
                    {!edteValidation.sinCursarAllowed && trajRows.some((r) => r.edteState === "SIN_CURSAR") && (
                      <li>
                        <strong>Estado &ldquo;Sin cursar&rdquo; no habilitado:</strong> el estudiante registra{" "}
                        <strong>{owedCount}</strong> materias adeudadas (se requieren más de 16). Debés reasignar las{" "}
                        <strong>{trajRows.filter((r) => r.edteState === "SIN_CURSAR").length}</strong> materia(s)
                        marcadas como &ldquo;Sin cursar&rdquo;.
                      </li>
                    )}
                    {edteValidation.warnings
                      .filter(
                        (w) =>
                          !w.includes("12") &&
                          !w.includes("4 materias") &&
                          !w.includes("16"),
                      )
                      .map((w, wi) => (
                        <li key={wi}>{w}</li>
                      ))}
                  </ul>
                </div>
              )}

              <div className="glass-panel rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-900/80 text-xs uppercase text-slate-400">
                      <tr>
                        <th className="text-left px-4 py-3">Año</th>
                        <th className="text-left px-4 py-3">Materia</th>
                        <th className="text-center px-4 py-3">¿Adeuda?</th>
                        <th className="text-left px-4 py-3">Definición Trayectoria</th>
                        <th className="text-left px-4 py-3">Curso Recursada / Saberes Pendientes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {trajRows.map((row, idx) => (
                        <tr key={row.subjectId} className="hover:bg-slate-800/40">
                          <td className="px-4 py-2.5 font-mono text-xs text-slate-300">{row.yearWord}</td>
                          <td className="px-4 py-2.5 font-semibold">{row.subjectName}</td>
                          <td className="px-4 py-2.5 text-center">
                            <input
                              type="checkbox"
                              disabled={
                                !canManageEdte ||
                                role === "docente" ||
                                (selectedStudent?.status !== "completa_carrera" &&
                                  row.yearLevel === selectedEnrollment?.yearLevel)
                              }
                              checked={Boolean(row.owedFromPrevious)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                const isPrior =
                                  selectedStudent?.status === "completa_carrera" ||
                                  row.yearLevel < (selectedEnrollment?.yearLevel ?? 6);
                                setTrajRows((prev) =>
                                  prev.map((r, i) => {
                                    if (i !== idx) return r;
                                    const nextState = checked
                                      ? intensifyCount < 4
                                        ? "A_INTENSIFICAR"
                                        : "A_RECURSAR"
                                      : isPrior
                                        ? "APROBADA"
                                        : "CURSA";
                                    return { ...r, owedFromPrevious: checked, edteState: nextState };
                                  }),
                                );
                              }}
                              className="w-4 h-4 accent-rose-500 cursor-pointer"
                            />
                          </td>
                          <td className="px-4 py-2.5">
                            <select
                              disabled={!canManageEdte || role === "docente"}
                              value={row.edteState}
                              onChange={(e) => {
                                const val = e.target.value;
                                setTrajRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx
                                      ? {
                                          ...r,
                                          edteState: val,
                                          owedFromPrevious:
                                            val === "A_INTENSIFICAR" || val === "A_RECURSAR" ? true : r.owedFromPrevious,
                                        }
                                      : r,
                                  ),
                                );
                              }}
                              className={`min-h-[36px] rounded-full px-3 text-xs font-bold border ${
                                STATE_STYLES[row.edteState] ?? "bg-slate-900 border-slate-700"
                              }`}
                            >
                              <option value="CURSA" className="bg-slate-900 text-white">CURSA (Predeterminado)</option>
                              <option value="PENDIENTE_DEFINICION" className="bg-slate-900 text-white">
                                PENDIENTE DE DEFINICIÓN
                              </option>
                              <option value="APROBADA" className="bg-slate-900 text-white">APROBADA</option>
                              <option
                                value="A_INTENSIFICAR"
                                disabled={
                                  selectedStudent?.status !== "completa_carrera" &&
                                  row.yearLevel === selectedEnrollment?.yearLevel
                                }
                                className="bg-slate-900 text-white disabled:text-slate-500"
                              >
                                MESA EXAMINADORA
                              </option>
                              <option value="A_RECURSAR" className="bg-slate-900 text-white">
                                A RECURSAR (Planilla Calificaciones)
                              </option>
                              <option value="A_CURSAR_PRIMERA_VEZ" className="bg-slate-900 text-white">
                                A CURSAR POR PRIMERA VEZ
                              </option>
                              <option
                                value="SIN_CURSAR"
                                disabled={!edteValidation.sinCursarAllowed && row.edteState !== "SIN_CURSAR"}
                                className="bg-slate-900 text-white disabled:text-slate-500"
                              >
                                SIN CURSAR {edteValidation.sinCursarAllowed ? "" : "(Requiere > 16 adeudadas)"}
                              </option>
                            </select>
                          </td>
                          <td className="px-4 py-2.5 space-y-1.5">
                            {row.edteState === "A_RECURSAR" && (
                              <select
                                disabled={!canManageEdte || role === "docente"}
                                value={row.recurseCourseSubjectId ?? ""}
                                onChange={(e) =>
                                  setTrajRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, recurseCourseSubjectId: e.target.value || null } : r,
                                    ),
                                  )
                                }
                                className="w-full min-h-[34px] rounded-lg bg-slate-900 border border-amber-400/50 px-2.5 text-xs text-amber-200"
                              >
                                {(row.recurseOptions ?? []).map((opt: any) => (
                                  <option key={opt.courseSubjectId} value={opt.courseSubjectId}>
                                    Recursa en {opt.label}
                                  </option>
                                ))}
                              </select>
                            )}
                            {(row.owedFromPrevious || row.edteState === "A_INTENSIFICAR") && (
                              <input
                                disabled={!canManageEdte || role === "docente"}
                                value={row.notes ?? ""}
                                onChange={(e) =>
                                  setTrajRows((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, notes: e.target.value } : r)),
                                  )
                                }
                                placeholder="Saberes pendientes al inicio del ciclo..."
                                className="w-full min-h-[32px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 text-xs"
                              />
                            )}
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
      )}

      {/* ─────────── PESTAÑA 2: ACTAS VOLANTES DE MESAS EXAMINADORAS ─────────── */}
      {tab === "actas" && (
        <div className="space-y-5">
          {role === "preceptor" && (
            <div className="rounded-xl bg-amber-950/45 border border-amber-400/40 px-4 py-3 text-xs text-amber-200 flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px]">visibility</span>
              <span>
                Modo Preceptoría: puede generar y descargar Actas Volantes, pero la carga de calificaciones en mesas examinadoras está reservada exclusivamente a Docentes y Conducción.
              </span>
            </div>
          )}

          {canCreateBoard && (
            <form onSubmit={createExamBoard} className="glass-panel rounded-2xl p-5 space-y-4 border-cyan-400/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold">
                    Generar Actas Volantes de Mesa Examinadora (Formato Oficial E.E.S. N° 45)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Seleccione &ldquo;Todos los períodos&rdquo; para generar las actas de Agosto, Diciembre y Febrero de una sola vez.
                  </p>
                </div>
                {canDownloadBoardPdf && boards.length > 0 && (
                  <a
                    href={`/api/exam-boards?pdfAll=true${periodFilter && periodFilter !== "TODOS" ? `&period=${periodFilter}` : ""}`}
                    className="min-h-[40px] px-4 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-[18px]">print</span>
                    <span>Descargar Todas las Actas en PDF ({boards.length})</span>
                  </a>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
                <div>
                  <label className="text-xs text-slate-400">Período de Examen</label>
                  <select
                    value={newBoard.period}
                    onChange={(e) => setNewBoard({ ...newBoard, period: e.target.value })}
                    className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-cyan-400/50 px-3 font-semibold text-cyan-200"
                  >
                    <option value="TODOS">Todos los períodos (Ago / Dic / Feb)</option>
                    <option value="AGOSTO">AGOSTO</option>
                    <option value="DICIEMBRE">DICIEMBRE</option>
                    <option value="FEBRERO">FEBRERO</option>
                  </select>
                </div>
                <div className="lg:col-span-2">
                  <label className="text-xs text-slate-400">Materia Pendiente</label>
                  <select
                    value={newBoard.subjectId}
                    onChange={(e) => setNewBoard({ ...newBoard, subjectId: e.target.value })}
                    className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  >
                    <option value="TODAS">★ TODAS LAS MATERIAS CON ESTUDIANTES PENDIENTES (Lote)</option>
                    {subjectsList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.yearLevel}° Año — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs text-slate-400">Fecha</label>
                    <input
                      type="date"
                      required
                      value={newBoard.examDate}
                      onChange={(e) => setNewBoard({ ...newBoard, examDate: e.target.value })}
                      className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400">Hora</label>
                    <input
                      value={newBoard.examTime}
                      onChange={(e) => setNewBoard({ ...newBoard, examTime: e.target.value })}
                      className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-2.5 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs text-slate-400">Profesor/a / Presidente de Mesa</label>
                  <select
                    value={newBoard.presidentStaffId}
                    onChange={(e) => setNewBoard({ ...newBoard, presidentStaffId: e.target.value })}
                    className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
                  >
                    <option value="">Automático según POFA / Sin asignar</option>
                    {boardStaff.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.lastName}, {st.firstName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-400">Vocal 1</label>
                  <select
                    value={newBoard.vocal1StaffId}
                    onChange={(e) => setNewBoard({ ...newBoard, vocal1StaffId: e.target.value })}
                    className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
                  >
                    <option value="">Seleccionar docente...</option>
                    {boardStaff.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.lastName}, {st.firstName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-400">Vocal 2</label>
                  <select
                    value={newBoard.vocal2StaffId}
                    onChange={(e) => setNewBoard({ ...newBoard, vocal2StaffId: e.target.value })}
                    className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
                  >
                    <option value="">Seleccionar docente...</option>
                    {boardStaff.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.lastName}, {st.firstName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs text-slate-400">Libro</label>
                    <input
                      value={newBoard.bookNumber}
                      onChange={(e) => setNewBoard({ ...newBoard, bookNumber: e.target.value })}
                      className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400">Folio</label>
                    <input
                      value={newBoard.folioNumber}
                      onChange={(e) => setNewBoard({ ...newBoard, folioNumber: e.target.value })}
                      className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-2.5 text-xs"
                    />
                  </div>
                </div>
              </div>

              {newBoard.subjectId !== "TODAS" && (
                <div className="space-y-2 border-t border-slate-800 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase text-slate-300">
                      Estudiantes incluidos automáticamente en el Acta ({newBoard.studentIds.length})
                    </span>
                    <div className="flex gap-2">
                      <select
                        value={extraStudentId}
                        onChange={(e) => setExtraStudentId(e.target.value)}
                        className="min-h-[36px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 text-xs max-w-xs"
                      >
                        <option value="">+ Agregar otro estudiante al acta...</option>
                        {allStudentsForBoard
                          .filter((s) => !newBoard.studentIds.includes(s.id))
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.lastName}, {s.firstName} (DNI {s.dni})
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        disabled={!extraStudentId}
                        onClick={() => {
                          if (extraStudentId) {
                            setNewBoard((p) => ({ ...p, studentIds: [...p.studentIds, extraStudentId] }));
                            setExtraStudentId("");
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 border border-cyan-400/40 text-cyan-300 text-xs font-semibold cursor-pointer disabled:opacity-40"
                      >
                        Incluir
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {newBoard.studentIds.length === 0 ? (
                      <span className="text-xs text-slate-500">
                        Sin alumnos pendientes registrados en esta materia (se generará la planilla oficial de 28 renglones o puede agregar alumnos).
                      </span>
                    ) : (
                      newBoard.studentIds.map((sid) => {
                        const st = allStudentsForBoard.find((x) => x.id === sid);
                        return (
                          <span
                            key={sid}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-700 text-xs"
                          >
                            <span>{st ? `${st.lastName}, ${st.firstName}` : sid}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setNewBoard((p) => ({
                                  ...p,
                                  studentIds: p.studentIds.filter((x) => x !== sid),
                                }))
                              }
                              className="text-rose-400 font-bold cursor-pointer"
                            >
                              ×
                            </button>
                          </span>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-600 text-slate-950 font-bold text-sm cursor-pointer"
              >
                {newBoard.period === "TODOS"
                  ? "Generar Todas las Actas Volantes (Ago / Dic / Feb)"
                  : `Generar Acta Volante (${newBoard.period})`}
              </button>
            </form>
          )}

          {/* Filtro por período + Descarga unificada */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {[
                { key: "TODOS", label: "Todos los Períodos" },
                { key: "AGOSTO", label: "AGOSTO" },
                { key: "DICIEMBRE", label: "DICIEMBRE" },
                { key: "FEBRERO", label: "FEBRERO" },
              ].map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setPeriodFilter(p.key)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    periodFilter === p.key
                      ? "bg-cyan-500/20 border-cyan-400 text-cyan-200"
                      : "bg-slate-900/60 border-slate-700 text-slate-400"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {!canCreateBoard && canDownloadBoardPdf && boards.length > 0 && (
              <a
                href={`/api/exam-boards?pdfAll=true${periodFilter && periodFilter !== "TODOS" ? `&period=${periodFilter}` : ""}`}
                className="min-h-[38px] px-3.5 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[17px]">print</span>
                <span>Descargar Mis Actas en PDF ({boards.length})</span>
              </a>
            )}
          </div>

          {/* Lista de Actas Volantes */}
          <div className="space-y-3">
            {boards.length === 0 ? (
              <div className="glass-panel rounded-2xl p-8 text-center text-sm text-slate-400">
                No registra materias o mesas examinadoras asignadas en el período seleccionado.
              </div>
            ) : (
              boards.map((b) => {
                const open = expandedBoardId === b.id;
                return (
                  <div key={b.id} className="glass-panel rounded-2xl p-4 space-y-3">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[11px] font-bold">
                            {b.period}
                          </span>
                          {b.actaCode && (
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[11px] font-mono font-bold">
                              ACTA {b.actaCode}
                            </span>
                          )}
                          <span className="text-xs font-mono text-slate-400">
                            {b.examDate} {b.examTime ?? ""} · Libro {b.bookNumber ?? "-"} Folio {b.folioNumber ?? "-"}
                          </span>
                        </div>
                        <h3 className="font-bold text-base mt-1">
                          {b.yearLevel}° Año — {b.subjectName}
                        </h3>
                        <p className="text-xs text-slate-400">
                          Profesor/a: <strong className="text-slate-200">{b.presidentName}</strong> · Vocal 1:{" "}
                          {b.vocal1Name} · Vocal 2: {b.vocal2Name}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedBoardId(open ? null : b.id)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-slate-800 border border-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          {open
                            ? "Ocultar Estudiantes"
                            : `${canGradeBoard ? "Calificar" : "Ver"} Estudiantes (${b.students.length})`}
                        </button>
                        {canDownloadBoardPdf ? (
                          <a
                            href={`/api/exam-boards?pdfBoardId=${b.id}`}
                            className="min-h-[38px] px-3.5 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs flex items-center gap-1.5"
                          >
                            <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
                            <span>Descargar Acta PDF</span>
                          </a>
                        ) : (
                          <span className="min-h-[38px] px-3 rounded-xl bg-slate-900/70 border border-slate-700/80 text-slate-400 text-[11px] flex items-center gap-1">
                            <span className="material-symbols-outlined text-[15px]">lock</span>
                            <span>PDF solo Conducción / Preceptoría</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {open && (
                      <div className="border-t border-slate-800 pt-3 space-y-3 overflow-x-auto">
                        {b.students.length === 0 ? (
                          <p className="text-xs text-slate-400 py-3 text-center">
                            No hay estudiantes pendientes de acreditación en esta materia en este momento.
                          </p>
                        ) : (
                          <>
                            <table className="w-full text-xs">
                              <thead className="bg-slate-900/70 uppercase text-slate-400">
                                <tr>
                                  <th className="text-left px-2 py-2">Estudiante</th>
                                  <th className="text-left px-2 py-2">Saberes al Inicio</th>
                                  <th className="text-center px-2 py-2">Agosto</th>
                                  <th className="text-center px-2 py-2">Diciembre</th>
                                  <th className="text-center px-2 py-2">Febrero</th>
                                  <th className="text-center px-2 py-2">Calificación Final</th>
                                  <th className="text-left px-2 py-2">Saberes al Finalizar</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/60">
                                {b.students.map((st: any) => {
                                  const defaultFin =
                                    st.condition === "AUSENTE" && st.finalGrade == null
                                      ? "AUS"
                                      : st.finalGrade != null
                                        ? String(Math.round(Number(st.finalGrade)))
                                        : "";
                                  const cur = boardGrades[st.id] ?? {
                                    initialPendingSaberes: st.initialPendingSaberes ?? "",
                                    agostoGrade: st.agostoGrade ?? "",
                                    diciembreGrade: st.diciembreGrade ?? "",
                                    febreroGrade: st.febreroGrade ?? "",
                                    finalGrade: defaultFin,
                                    finalPendingSaberes: st.finalPendingSaberes ?? "",
                                    condition: st.condition ?? "PENDIENTE",
                                  };

                                  const handlePeriodSelect = (
                                    field: "agostoGrade" | "diciembreGrade" | "febreroGrade",
                                    val: string,
                                  ) => {
                                    const nextFinal =
                                      val && val !== "AUS" && Number(val) >= 4 ? val : cur.finalGrade;
                                    setBoardGrades((p) => ({
                                      ...p,
                                      [st.id]: {
                                        ...cur,
                                        [field]: val,
                                        finalGrade: nextFinal,
                                        condition: deriveConditionFromValue(nextFinal || val),
                                      },
                                    }));
                                  };

                                  return (
                                    <tr key={st.id} className="hover:bg-slate-800/35">
                                      <td className="px-2 py-2 font-semibold">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <span>
                                            {st.lastName}, {st.firstName}
                                          </span>
                                          <PpiBadge
                                            studentId={st.studentId}
                                            studentName={`${st.lastName}, ${st.firstName}`}
                                            hasPpi={st.hasInclusionProject}
                                            role={role}
                                          />
                                        </div>
                                        <div className="font-mono text-[10px] text-slate-400">DNI {st.dni}</div>
                                      </td>
                                      <td className="px-2 py-2">
                                        <input
                                          disabled={!canGradeBoard}
                                          value={cur.initialPendingSaberes}
                                          onChange={(e) =>
                                            setBoardGrades((p) => ({
                                              ...p,
                                              [st.id]: { ...cur, initialPendingSaberes: e.target.value },
                                            }))
                                          }
                                          placeholder="Saberes..."
                                          className="w-full min-w-[120px] min-h-[32px] rounded-lg bg-slate-900 border border-slate-700 px-2 disabled:opacity-50"
                                        />
                                      </td>

                                      {/* Desplegable Agosto */}
                                      <td className="px-2 py-2 text-center">
                                        <select
                                          disabled={!canGradeBoard}
                                          value={cur.agostoGrade}
                                          onChange={(e) => handlePeriodSelect("agostoGrade", e.target.value)}
                                          className="min-w-[66px] min-h-[32px] rounded-lg bg-slate-900 border border-slate-700 px-1.5 text-center font-mono disabled:opacity-50"
                                        >
                                          <option value="">—</option>
                                          {EXAM_GRADE_OPTIONS.map((opt) => (
                                            <option key={opt} value={opt}>
                                              {opt === "AUS" ? "Ausente" : opt}
                                            </option>
                                          ))}
                                        </select>
                                      </td>

                                      {/* Desplegable Diciembre */}
                                      <td className="px-2 py-2 text-center">
                                        <select
                                          disabled={!canGradeBoard}
                                          value={cur.diciembreGrade}
                                          onChange={(e) => handlePeriodSelect("diciembreGrade", e.target.value)}
                                          className="min-w-[66px] min-h-[32px] rounded-lg bg-slate-900 border border-slate-700 px-1.5 text-center font-mono disabled:opacity-50"
                                        >
                                          <option value="">—</option>
                                          {EXAM_GRADE_OPTIONS.map((opt) => (
                                            <option key={opt} value={opt}>
                                              {opt === "AUS" ? "Ausente" : opt}
                                            </option>
                                          ))}
                                        </select>
                                      </td>

                                      {/* Desplegable Febrero */}
                                      <td className="px-2 py-2 text-center">
                                        <select
                                          disabled={!canGradeBoard}
                                          value={cur.febreroGrade}
                                          onChange={(e) => handlePeriodSelect("febreroGrade", e.target.value)}
                                          className="min-w-[66px] min-h-[32px] rounded-lg bg-slate-900 border border-slate-700 px-1.5 text-center font-mono disabled:opacity-50"
                                        >
                                          <option value="">—</option>
                                          {EXAM_GRADE_OPTIONS.map((opt) => (
                                            <option key={opt} value={opt}>
                                              {opt === "AUS" ? "Ausente" : opt}
                                            </option>
                                          ))}
                                        </select>
                                      </td>

                                      {/* Desplegable Calificación Final */}
                                      <td className="px-2 py-2 text-center">
                                        <select
                                          disabled={!canGradeBoard}
                                          value={cur.finalGrade}
                                          onChange={(e) => {
                                            const v = e.target.value;
                                            setBoardGrades((p) => ({
                                              ...p,
                                              [st.id]: {
                                                ...cur,
                                                finalGrade: v,
                                                condition: deriveConditionFromValue(v),
                                              },
                                            }));
                                          }}
                                          className="min-w-[74px] min-h-[32px] rounded-lg bg-slate-900 border border-emerald-400/50 px-1.5 text-center font-mono font-bold text-emerald-300 disabled:opacity-50"
                                        >
                                          <option value="">—</option>
                                          {EXAM_GRADE_OPTIONS.map((opt) => (
                                            <option key={opt} value={opt}>
                                              {opt === "AUS" ? "Ausente" : opt}
                                            </option>
                                          ))}
                                        </select>
                                      </td>

                                      <td className="px-2 py-2">
                                        <input
                                          disabled={!canGradeBoard}
                                          value={cur.finalPendingSaberes}
                                          onChange={(e) =>
                                            setBoardGrades((p) => ({
                                              ...p,
                                              [st.id]: { ...cur, finalPendingSaberes: e.target.value },
                                            }))
                                          }
                                          placeholder="Al cierre..."
                                          className="w-full min-w-[120px] min-h-[32px] rounded-lg bg-slate-900 border border-slate-700 px-2 disabled:opacity-50"
                                        />
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>

                            {canGradeBoard && (
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => saveBoardGrades(b)}
                                  className="px-4 py-2 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                                >
                                  Guardar Calificaciones del Acta
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ─────────── PESTAÑA 3: CIERRE DE CICLO LECTIVO (CONDUCCIÓN) ─────────── */}
      {tab === "cierre" && isConduccion && cyclePreview && (
        <div className="space-y-4">
          <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">
                Cierre del Ciclo {cyclePreview.active?.year} y Promoción a {cyclePreview.nextYear}
              </h2>
              <p className="text-xs text-slate-400">
                Activos: {cyclePreview.preview?.total ?? 0} · Promocionan: {cyclePreview.preview?.promocionan ?? 0} ·
                Permanecen: {cyclePreview.preview?.permanecen ?? 0} · Egresan: {cyclePreview.preview?.egresan ?? 0} ·
                Completa Carrera: {cyclePreview.preview?.completaCarrera ?? 0}
              </p>
            </div>
            <button
              type="button"
              disabled={closingBusy || cyclePreview.active?.status === "cerrado"}
              onClick={() => setShowCloseCycleModal(true)}
              className="min-h-[42px] px-5 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-40"
            >
              {closingBusy
                ? "Procesando..."
                : `Cerrar Ciclo Lectivo ${cyclePreview.active?.year} → ${cyclePreview.nextYear}`}
            </button>
          </div>

          {showCloseCycleModal && (
            <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
              <form
                onSubmit={handleCloseCycle}
                className="glass-panel rounded-2xl border-2 border-rose-500/60 max-w-lg w-full p-6 space-y-4 shadow-2xl"
              >
                <div className="space-y-1">
                  <span className="text-[11px] font-mono text-rose-300 font-bold">
                    DOBLE CONFIRMACIÓN DE SEGURIDAD + RESPALDO AUTOMÁTICO
                  </span>
                  <h3 className="text-lg font-bold text-white">
                    Confirmar Cierre del Ciclo Lectivo {cyclePreview.active?.year}
                  </h3>
                  <p className="text-xs text-slate-300">
                    Antes de ejecutar el cierre se generará un respaldo automático inmutable, se consolidará el Libro
                    Matriz, se cerrarán todos los períodos de evaluación y se clonará la planta docente al Ciclo{" "}
                    <strong>{cyclePreview.nextYear}</strong>.
                  </p>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="text-slate-300 font-semibold">
                      1. Escriba manualmente <span className="font-mono text-rose-300">CERRAR CICLO</span> *
                    </label>
                    <input
                      required
                      value={closeConfirmText}
                      onChange={(e) => setCloseConfirmText(e.target.value)}
                      placeholder="CERRAR CICLO"
                      className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-rose-400/50 px-3 font-mono font-bold uppercase"
                    />
                  </div>
                  <div>
                    <label className="text-slate-300 font-semibold">2. Ingrese su contraseña directiva *</label>
                    <input
                      required
                      type="password"
                      value={closeConfirmPwd}
                      onChange={(e) => setCloseConfirmPwd(e.target.value)}
                      placeholder="Contraseña de confirmación"
                      className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCloseCycleModal(false);
                      setCloseConfirmText("");
                      setCloseConfirmPwd("");
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={closingBusy || closeConfirmText.trim().toUpperCase() !== "CERRAR CICLO"}
                    className="px-4 py-2 rounded-xl bg-rose-500 text-white font-bold text-xs cursor-pointer disabled:opacity-40"
                  >
                    {closingBusy ? "Cerrando y respaldando..." : "Ejecutar Cierre de Ciclo"}
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="glass-panel rounded-2xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-900/70 text-xs uppercase text-slate-400">
                <tr>
                  <th className="text-left px-4 py-2.5">Legajo</th>
                  <th className="text-left px-4 py-2.5">Estudiante</th>
                  <th className="text-left px-4 py-2.5">Curso</th>
                  <th className="text-left px-4 py-2.5">Pendientes</th>
                  <th className="text-left px-4 py-2.5">Decisión</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(cyclePreview.preview?.items ?? []).map((item: any) => {
                  const dec = overrides[item.studentId]?.decision ?? item.defaultDecision;
                  return (
                    <tr key={item.studentId}>
                      <td className="px-4 py-2 font-mono text-cyan-300">{item.legajo}</td>
                      <td className="px-4 py-2">
                        {item.lastName}, {item.firstName}
                      </td>
                      <td className="px-4 py-2">
                        {item.yearLevel}° {item.divisionLetter}
                      </td>
                      <td className="px-4 py-2 font-mono">{item.pendingCount}</td>
                      <td className="px-4 py-2">
                        <select
                          value={dec}
                          onChange={(e) =>
                            setOverrides((p) => ({
                              ...p,
                              [item.studentId]: { decision: e.target.value as any },
                            }))
                          }
                          className="min-h-[34px] rounded-lg bg-slate-900 border border-slate-700 px-2 text-xs"
                        >
                          {item.yearLevel < 6 && <option value="promociona">Promociona</option>}
                          <option value="permanece">Permanece</option>
                          {item.yearLevel === 6 && <option value="egresa">Egresa</option>}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
