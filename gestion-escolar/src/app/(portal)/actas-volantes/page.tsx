"use client";

import { useEffect, useState } from "react";
import PpiBadge from "@/components/PpiBadge";
import ConfirmModal from "@/components/ConfirmModal";
import { computeExamBoardClosure } from "@/lib/grade-math";

const EXAM_GRADE_OPTIONS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "AUS"];

export default function ActasVolantesPage() {
  const [role, setRole] = useState<string>("");
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [boards, setBoards] = useState<any[]>([]);
  const [subjectsList, setSubjectsList] = useState<any[]>([]);
  const [boardStaff, setBoardStaff] = useState<any[]>([]);
  const [sectionsList, setSectionsList] = useState<any[]>([]);
  const [allStudentsList, setAllStudentsList] = useState<any[]>([]);
  const [manualSectionByBoard, setManualSectionByBoard] = useState<Record<string, string>>({});
  const [manualStudentByBoard, setManualStudentByBoard] = useState<Record<string, string>>({});
  const [canCreateBoards, setCanCreateBoards] = useState(false);
  const [canGradeBoard, setCanGradeBoard] = useState(false);
  const [canDownloadBoardPdf, setCanDownloadBoardPdf] = useState(false);
  const [periods, setPeriods] = useState<any[]>([]);
  const [mesaConfig, setMesaConfig] = useState<{
    mesa_agosto: boolean;
    mesa_diciembre: boolean;
    mesa_febrero: boolean;
  }>({ mesa_agosto: false, mesa_diciembre: false, mesa_febrero: false });
  const [reassignTribunal, setReassignTribunal] = useState<
    Record<string, { presidentStaffId: string; vocal1StaffId: string; vocal2StaffId: string }>
  >({});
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

  const [newBoard, setNewBoard] = useState({
    subjectId: "",
    examDate: new Date().toISOString().slice(0, 10),
    presidentStaffId: "",
    vocal1StaffId: "",
    vocal2StaffId: "",
  });
  const [searchQ, setSearchQ] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pendingClosePeriod, setPendingClosePeriod] = useState<{ id: string; name: string; ruleCode?: string } | null>(
    null,
  );
  const [closingPeriodBusy, setClosingPeriodBusy] = useState(false);

  async function loadBoards() {
    setLoading(true);
    try {
      // Fase 11 Módulo 4: Se unifica en "Todos los períodos" (sin discriminación individual de Agosto/Diciembre/Febrero)
      const res = await fetch("/api/exam-boards", { cache: "no-store" });
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) return;
      const d = await res.json();
      setRole(d.role ?? "");
      if (d.role === "eoe" || d.role === "familia" || d.role === "estudiante") {
        setForbidden(true);
        return;
      }
      setBoards(d.boards ?? []);
      setSubjectsList(d.subjects ?? []);
      setBoardStaff(d.staff ?? []);
      setSectionsList(d.sections ?? []);
      setAllStudentsList(d.allStudents ?? []);
      setCanCreateBoards(Boolean(d.canCreateBoards ?? d.canCreate));
      setCanGradeBoard(Boolean(d.canGradeBoard ?? d.canGrade));
      setCanDownloadBoardPdf(Boolean(d.canDownloadBoardPdf ?? d.canDownloadPdf));
      setPeriods(d.mesaPeriods ?? []);
      if (d.mesaConfig) setMesaConfig(d.mesaConfig);

      const initReassign: Record<
        string,
        { presidentStaffId: string; vocal1StaffId: string; vocal2StaffId: string }
      > = {};
      for (const b of d.boards ?? []) {
        initReassign[b.id] = {
          presidentStaffId: b.presidentStaffId ?? "",
          vocal1StaffId: b.vocal1StaffId ?? "",
          vocal2StaffId: b.vocal2StaffId ?? "",
        };
      }
      setReassignTribunal(initReassign);

      if (!newBoard.subjectId && d.subjects?.[0]?.id) {
        setNewBoard((p) => ({ ...p, subjectId: d.subjects[0].id }));
      }
      if (!expandedBoardId && d.boards?.[0]?.id) {
        setExpandedBoardId(d.boards[0].id);
      }

      const initGrades: typeof boardGrades = {};
      for (const b of d.boards ?? []) {
        for (const st of b.students ?? []) {
          const cls = computeExamBoardClosure({
            agostoGrade: st.agostoGrade,
            diciembreGrade: st.diciembreGrade,
            febreroGrade: st.febreroGrade,
          });
          initGrades[st.id] = {
            initialPendingSaberes: st.initialPendingSaberes ?? "",
            agostoGrade: cls.agostoNorm ?? "",
            diciembreGrade: cls.diciembreNorm ?? "",
            febreroGrade: cls.febreroNorm ?? "",
            finalGrade: cls.finalDisplay,
            finalPendingSaberes: st.finalPendingSaberes ?? "",
            condition: cls.condition,
          };
        }
      }
      setBoardGrades(initGrades);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBoards();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleGenerateBoard(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/exam-boards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        period: "TODOS",
        subjectId: newBoard.subjectId,
        examDate: newBoard.examDate,
        presidentStaffId: newBoard.presidentStaffId || null,
        vocal1StaffId: newBoard.vocal1StaffId || null,
        vocal2StaffId: newBoard.vocal2StaffId || null,
      }),
    });
    const d = await res.json();
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setMsg(`Actas Volantes generadas para Todos los períodos (${d.count ?? 1} acta/s actualizada/s desde EDTE).`);
      loadBoards();
    }
  }

  async function executeTogglePeriod(periodId: string, nextStatus: "abierto" | "cerrado") {
    setMsg(null);
    const res = await fetch("/api/periods", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: periodId, status: nextStatus }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg(`Error: ${d.error}`);
    } else {
      setMsg(
        `Período de Mesa Examinadora "${d.period?.name ?? ""}" (${d.period?.ruleCode ?? ""}) ${
          nextStatus === "abierto" ? "ABIERTO (notificación enviada a docentes)" : "CERRADO"
        } correctamente.`,
      );
      loadBoards();
    }
  }

  function handleTogglePeriod(period: { id: string; name: string; ruleCode?: string; status: string }) {
    if (period.status === "abierto") {
      setPendingClosePeriod({ id: period.id, name: period.name, ruleCode: period.ruleCode });
      return;
    }
    void executeTogglePeriod(period.id, "abierto");
  }

  async function handleReassignBoardTeacher(boardId: string) {
    setMsg(null);
    const trib = reassignTribunal[boardId] ?? {
      presidentStaffId: "",
      vocal1StaffId: "",
      vocal2StaffId: "",
    };
    const res = await fetch("/api/exam-boards", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        boardId,
        presidentStaffId: trib.presidentStaffId || null,
        vocal1StaffId: trib.vocal1StaffId || null,
        vocal2StaffId: trib.vocal2StaffId || null,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg(`Error: ${d.error}`);
    } else {
      setMsg(
        "Tribunal examinador actualizado (hasta 3 docentes con visualización y edición compartida mientras el período esté Abierto).",
      );
      loadBoards();
    }
  }

  async function handleAddManualStudent(boardId: string) {
    const studentId = manualStudentByBoard[boardId];
    if (!studentId) {
      setMsg("Seleccione primero un Curso superior al año del acta y luego el Estudiante a agregar.");
      return;
    }
    setMsg(null);
    const res = await fetch("/api/exam-boards", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "add_manual_student", boardId, studentId }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg(`Error: ${d.error}`);
    } else {
      setMsg(`Estudiante ${d.studentName ?? ""} agregado manualmente al acta volante.`);
      setManualStudentByBoard((prev) => ({ ...prev, [boardId]: "" }));
      loadBoards();
    }
  }

  function deriveConditionFromValue(val: string): string {
    if (!val) return "PENDIENTE";
    if (val === "AUS") return "AUSENTE";
    const n = Number(val);
    if (Number.isNaN(n)) return "PENDIENTE";
    return n >= 4 ? "APROBADO" : "DESAPROBADO";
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
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setMsg("Calificaciones del Acta Volante guardadas y consolidadas en Libro Matriz.");
      loadBoards();
    }
  }

  if (forbidden) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center border-rose-500/40 space-y-2">
        <span className="material-symbols-outlined text-rose-400 text-4xl">lock</span>
        <h1 className="text-xl font-bold text-rose-300">Acceso Restringido</h1>
        <p className="text-sm text-slate-300">
          La sección de Actas Volantes de Mesas Examinadoras está habilitada únicamente para Conducción, Preceptoría y
          Docentes asignados a las materias adeudadas.
        </p>
      </div>
    );
  }

  const filteredBoards = boards.filter((b) => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return true;
    return (
      String(b.subjectName ?? "").toLowerCase().includes(q) ||
      String(b.actaCode ?? "").toLowerCase().includes(q) ||
      `${b.yearLevel}°`.includes(q)
    );
  });

  const anyMesaPeriodOpen = Boolean(
    mesaConfig.mesa_agosto || mesaConfig.mesa_diciembre || mesaConfig.mesa_febrero,
  );

  return (
    <div className="space-y-5">
      {/* Fase 19 Módulo 1: Cabecera fija diferenciada en VIOLETA/ÁMBAR para Actas Volantes + Escala válida */}
      <div className="sticky top-0 z-20 rounded-2xl bg-violet-950/95 backdrop-blur-md border border-violet-400/55 shadow-[0_8px_28px_rgba(139,92,246,0.25)] p-4 space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/70 text-amber-200 text-[11px] font-bold tracking-wide uppercase">
                <span className="material-symbols-outlined text-[14px]">gavel</span>
                ACTA VOLANTE – MESA EXAMINADORA (Tribunal)
              </span>
              {!anyMesaPeriodOpen && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-600 text-slate-300 text-[11px] font-semibold">
                  <span className="material-symbols-outlined text-[14px]">lock</span>
                  Período cerrado – Solo lectura
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-white">
              {role === "docente" ? "Mis Actas Volantes de Mesas Examinadoras" : "Actas Volantes de Mesas Examinadoras"}
            </h1>
            <p className="text-xs text-violet-100/80 mt-0.5">
              Generadas automáticamente desde Trayectorias (EDTE) con materias desaprobadas de ciclos lectivos anteriores
              y asignadas al tribunal docente del año adeudado.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1.5 rounded-xl bg-violet-500/20 border border-violet-400/50 text-violet-100 text-xs font-bold">
              Período: Todos los períodos
            </span>
            {canDownloadBoardPdf && (
              <a
                href="/api/exam-boards?pdfAll=true"
                target="_blank"
                rel="noreferrer"
                className="min-h-[38px] px-4 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
                <span>Descargar Todas las Actas (PDF)</span>
              </a>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-violet-400/25 text-[11px]">
          <span className="px-2.5 py-0.5 rounded-md bg-violet-900/75 border border-amber-400/50 text-amber-100 font-semibold">
            Mesas Examinadoras (Agosto / Diciembre / Febrero) — Escala válida: 1 a 10 o Ausente
          </span>
          <span className="text-violet-200/80">
            Aprueba con 4 a 10 (se vuelca automáticamente al Libro Matriz).
          </span>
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

      {/* Control de Períodos de Mesas Examinadoras (exclusivo Conducción — claves mesa_*) */}
      {role === "conduccion" && periods.length > 0 && (
        <div className="glass-panel rounded-2xl p-4 border border-cyan-400/30 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                Control de Períodos de Mesas Examinadoras (Independiente de Cursada)
              </h2>
              <p className="text-[11px] text-slate-400">
                Claves exclusivas <span className="font-mono text-cyan-200">mesa_agosto</span>,{" "}
                <span className="font-mono text-cyan-200">mesa_diciembre</span> y{" "}
                <span className="font-mono text-cyan-200">mesa_febrero</span>. Solo se puede calificar mientras el período esté Abierto.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {periods.map((p) => {
              const isOpen = p.status === "abierto";
              return (
                <div
                  key={p.id}
                  className="rounded-xl bg-slate-900/70 border border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-white">{p.name}</p>
                    <p className="text-[10px] font-mono text-slate-500">{p.ruleCode}</p>
                    <p className={`text-[10px] font-bold ${isOpen ? "text-emerald-300" : "text-slate-400"}`}>
                      {isOpen ? "ABIERTO" : "CERRADO"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTogglePeriod(p)}
                    className={`min-h-[32px] px-3 rounded-lg text-[11px] font-bold cursor-pointer ${
                      isOpen
                        ? "bg-rose-500/20 border border-rose-400/40 text-rose-200"
                        : "bg-emerald-500/20 border border-emerald-400/40 text-emerald-200"
                    }`}
                  >
                    {isOpen ? "Cerrar" : "Abrir"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Generación manual de Actas Volantes (Conducción / Preceptor) con tribunal de 1 a 3 docentes */}
      {canCreateBoards && (
        <form
          onSubmit={handleGenerateBoard}
          className="glass-panel rounded-2xl p-4 space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div className="md:col-span-2">
              <label className="text-slate-400">Materia y Año Adeudado *</label>
              <select
                required
                value={newBoard.subjectId}
                onChange={(e) => setNewBoard({ ...newBoard, subjectId: e.target.value })}
                className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
              >
                {subjectsList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.yearLevel}° Año — {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-slate-400">Fecha de Mesa</label>
              <input
                type="date"
                value={newBoard.examDate}
                onChange={(e) => setNewBoard({ ...newBoard, examDate: e.target.value })}
                className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div>
              <label className="text-slate-400">Docente 1 / Presidente</label>
              <select
                value={newBoard.presidentStaffId}
                onChange={(e) => setNewBoard({ ...newBoard, presidentStaffId: e.target.value })}
                className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
              >
                <option value="">Asignar automáticamente docente del año</option>
                {boardStaff.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.lastName}, {st.firstName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-slate-400">Docente 2 / Vocal 1 (opcional)</label>
              <select
                value={newBoard.vocal1StaffId}
                onChange={(e) => setNewBoard({ ...newBoard, vocal1StaffId: e.target.value })}
                className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
              >
                <option value="">Sin 2.° docente</option>
                {boardStaff
                  .filter((st) => st.id !== newBoard.presidentStaffId)
                  .map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.lastName}, {st.firstName}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="text-slate-400">Docente 3 / Vocal 2 (opcional)</label>
              <select
                value={newBoard.vocal2StaffId}
                onChange={(e) => setNewBoard({ ...newBoard, vocal2StaffId: e.target.value })}
                className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
              >
                <option value="">Sin 3.° docente</option>
                {boardStaff
                  .filter((st) => st.id !== newBoard.presidentStaffId && st.id !== newBoard.vocal1StaffId)
                  .map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.lastName}, {st.firstName}
                    </option>
                  ))}
              </select>
            </div>
            <button
              type="submit"
              className="min-h-[38px] px-4 rounded-xl bg-emerald-400 text-slate-950 font-bold cursor-pointer"
            >
              Generar Actas (Todos los períodos)
            </button>
          </div>
        </form>
      )}

      {/* Buscador de actas */}
      <div className="glass-panel rounded-2xl p-3 flex items-center justify-between gap-3">
        <input
          type="search"
          value={searchQ}
          onChange={(e) => setSearchQ(e.target.value)}
          placeholder="Buscar acta por código (ej. MTM3°), materia o año..."
          className="flex-1 min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
        />
        <span className="text-xs font-mono text-slate-400">{filteredBoards.length} acta(s)</span>
      </div>

      {loading ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">Cargando actas volantes...</div>
      ) : filteredBoards.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center text-slate-400 text-sm">
          No hay actas volantes generadas para los criterios actuales.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredBoards.map((b) => {
            const expanded = expandedBoardId === b.id;
            return (
              <div key={b.id} className="glass-panel rounded-2xl overflow-hidden border border-slate-800">
                <div
                  onClick={() => setExpandedBoardId(expanded ? null : b.id)}
                  className="px-4 py-3.5 bg-slate-900/80 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-slate-800/50"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-mono text-xs font-bold">
                      ACTA {b.actaCode || `${b.yearLevel}°`}
                    </span>
                    {b.boardCategory === "completa_carrera" && (
                      <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-200 text-[10px] font-bold uppercase">
                        Completa Carrera
                      </span>
                    )}
                    <span className="font-bold text-sm text-white">
                      {b.subjectName} — {b.yearLevel}° Año
                    </span>
                    <span className="text-xs text-slate-400">
                      · {b.students?.length ?? 0} estudiante(s)
                      {(b.tribunalMembers ?? []).length > 0
                        ? ` · Tribunal: ${(b.tribunalMembers as any[]).map((tm) => tm.name).join(" / ")}`
                        : b.presidentName
                          ? ` · Prof.: ${b.presidentName}`
                          : ""}
                    </span>
                    <span className="text-[11px] text-amber-200/90 flex items-center gap-1">
                      <span className="material-symbols-outlined text-[13px]">history</span>
                      {b.lastModifiedByName && b.lastModifiedAt
                        ? `Última modificación por ${b.lastModifiedByName} – ${new Date(b.lastModifiedAt).toLocaleString("es-AR", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}`
                        : "Sin modificaciones registradas aún"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {canDownloadBoardPdf && (
                      <a
                        href={`/api/exam-boards?pdfBoardId=${b.id}`}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-xs font-bold"
                      >
                        PDF Acta
                      </a>
                    )}
                    <span className="text-xs text-slate-400">{expanded ? "▲ Ocultar" : "▼ Ver / Calificar"}</span>
                  </div>
                </div>

                {expanded && (
                  <div className="p-4 space-y-3 overflow-x-auto">
                    {/* Fase 17 Módulo 5: Visualización clara del Tribunal Examinador compartido (1 a 3 docentes) */}
                    <div className="rounded-xl bg-cyan-950/35 border border-cyan-400/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-cyan-200 flex items-center gap-1">
                          <span className="material-symbols-outlined text-[16px]">groups</span>
                          <span>Tribunal Examinador Asignado (Edición compartida):</span>
                        </span>
                        {(b.tribunalMembers ?? []).length === 0 ? (
                          <span className="text-slate-400">Sin docentes designados aún</span>
                        ) : (
                          (b.tribunalMembers as any[]).map((tm) => (
                            <span
                              key={`${tm.slot}-${tm.staffId}`}
                              className={`px-2.5 py-1 rounded-full font-semibold border ${
                                tm.isCurrentUser
                                  ? "bg-emerald-500/25 border-emerald-400 text-emerald-100"
                                  : "bg-slate-900 border-slate-700 text-slate-200"
                              }`}
                            >
                              {tm.name}
                              {tm.isCurrentUser ? " (Vos)" : ""}
                            </span>
                          ))
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400">
                        Los docentes integrantes del tribunal comparten vista y carga de notas.
                      </span>
                    </div>

                    {role === "conduccion" && (
                      <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-slate-200 font-bold">
                            Asignar Tribunal Examinador (de 1 a 3 docentes):
                          </span>
                          <button
                            type="button"
                            onClick={() => handleReassignBoardTeacher(b.id)}
                            className="min-h-[32px] px-3.5 rounded-lg bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                          >
                            Guardar Tribunal (hasta 3 docentes)
                          </button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                          <div>
                            <label className="text-[11px] text-slate-400">1.° Docente (Presidente)</label>
                            <select
                              value={reassignTribunal[b.id]?.presidentStaffId ?? ""}
                              onChange={(e) =>
                                setReassignTribunal((prev) => ({
                                  ...prev,
                                  [b.id]: {
                                    ...(prev[b.id] ?? { presidentStaffId: "", vocal1StaffId: "", vocal2StaffId: "" }),
                                    presidentStaffId: e.target.value,
                                  },
                                }))
                              }
                              className="mt-0.5 w-full min-h-[34px] rounded-lg bg-slate-950 border border-slate-700 px-2.5 text-xs"
                            >
                              <option value="">Sin asignar</option>
                              {boardStaff.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.lastName}, {st.firstName}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="text-[11px] text-slate-400">2.° Docente (Vocal 1 · opcional)</label>
                            <select
                              value={reassignTribunal[b.id]?.vocal1StaffId ?? ""}
                              onChange={(e) =>
                                setReassignTribunal((prev) => ({
                                  ...prev,
                                  [b.id]: {
                                    ...(prev[b.id] ?? { presidentStaffId: "", vocal1StaffId: "", vocal2StaffId: "" }),
                                    vocal1StaffId: e.target.value,
                                  },
                                }))
                              }
                              className="mt-0.5 w-full min-h-[34px] rounded-lg bg-slate-950 border border-slate-700 px-2.5 text-xs"
                            >
                              <option value="">Sin 2.° docente</option>
                              {boardStaff.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.lastName}, {st.firstName}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="text-[11px] text-slate-400">3.° Docente (Vocal 2 · opcional)</label>
                            <select
                              value={reassignTribunal[b.id]?.vocal2StaffId ?? ""}
                              onChange={(e) =>
                                setReassignTribunal((prev) => ({
                                  ...prev,
                                  [b.id]: {
                                    ...(prev[b.id] ?? { presidentStaffId: "", vocal1StaffId: "", vocal2StaffId: "" }),
                                    vocal2StaffId: e.target.value,
                                  },
                                }))
                              }
                              className="mt-0.5 w-full min-h-[34px] rounded-lg bg-slate-950 border border-slate-700 px-2.5 text-xs"
                            >
                              <option value="">Sin 3.° docente</option>
                              {boardStaff.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.lastName}, {st.firstName}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    )}
                    {canCreateBoards && (
                      <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-cyan-300 font-semibold">
                            Agregar estudiante manual (cursos superiores a {b.yearLevel}° Año):
                          </span>
                          <select
                            value={manualSectionByBoard[b.id] ?? ""}
                            onChange={(e) => {
                              const secVal = e.target.value;
                              setManualSectionByBoard((p) => ({ ...p, [b.id]: secVal }));
                              setManualStudentByBoard((p) => ({ ...p, [b.id]: "" }));
                            }}
                            className="min-h-[32px] rounded-lg bg-slate-950 border border-slate-700 px-2.5 text-xs"
                          >
                            <option value="">1.° Seleccionar curso...</option>
                            {sectionsList
                              .filter((sec: any) => Number(sec.yearLevel) > Number(b.yearLevel))
                              .map((sec: any) => (
                                <option key={sec.id} value={sec.id}>
                                  {sec.yearLevel}° {sec.divisionLetter} ({sec.shift === "MAÑANA" ? "TM" : "TT"})
                                </option>
                              ))}
                            <option value="COMPLETA_CARRERA">Egresados — Completa Carrera</option>
                          </select>
                          {manualSectionByBoard[b.id] && (
                            <select
                              value={manualStudentByBoard[b.id] ?? ""}
                              onChange={(e) =>
                                setManualStudentByBoard((p) => ({ ...p, [b.id]: e.target.value }))
                              }
                              className="min-h-[32px] rounded-lg bg-slate-950 border border-slate-700 px-2.5 text-xs min-w-[210px]"
                            >
                              <option value="">2.° Seleccionar estudiante...</option>
                              {allStudentsList
                                .filter((stu: any) => {
                                  const alreadyInBoard = (b.students ?? []).some(
                                    (inb: any) => inb.studentId === stu.id,
                                  );
                                  if (alreadyInBoard) return false;
                                  if (manualSectionByBoard[b.id] === "COMPLETA_CARRERA") {
                                    return stu.status === "completa_carrera";
                                  }
                                  return stu.sectionId === manualSectionByBoard[b.id];
                                })
                                .map((stu: any) => (
                                  <option key={stu.id} value={stu.id}>
                                    {stu.lastName}, {stu.firstName} (DNI {stu.dni})
                                  </option>
                                ))}
                            </select>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={!manualStudentByBoard[b.id]}
                          onClick={() => handleAddManualStudent(b.id)}
                          className="min-h-[32px] px-3 rounded-lg bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-40"
                        >
                          + Agregar al Acta
                        </button>
                      </div>
                    )}
                    {(b.students ?? []).length === 0 ? (
                      <p className="text-xs text-slate-400">Sin estudiantes inscriptos en esta acta volante.</p>
                    ) : (
                      <>
                        <table className="w-full text-xs">
                          <thead className="bg-slate-900/70 text-slate-400 uppercase text-[10px]">
                            <tr>
                              <th className="text-left px-2 py-2">Estudiante</th>
                              <th className="text-center px-2 py-2">
                                <div>Agosto</div>
                                <span
                                  className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono ${
                                    mesaConfig.mesa_agosto
                                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
                                      : "bg-slate-800 text-slate-400 border border-slate-700"
                                  }`}
                                >
                                  {mesaConfig.mesa_agosto ? "ABIERTO" : "CERRADO"}
                                </span>
                              </th>
                              <th className="text-center px-2 py-2">
                                <div>Diciembre</div>
                                <span
                                  className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono ${
                                    mesaConfig.mesa_diciembre
                                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
                                      : "bg-slate-800 text-slate-400 border border-slate-700"
                                  }`}
                                >
                                  {mesaConfig.mesa_diciembre ? "ABIERTO" : "CERRADO"}
                                </span>
                              </th>
                              <th className="text-center px-2 py-2">
                                <div>Febrero</div>
                                <span
                                  className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono ${
                                    mesaConfig.mesa_febrero
                                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
                                      : "bg-slate-800 text-slate-400 border border-slate-700"
                                  }`}
                                >
                                  {mesaConfig.mesa_febrero ? "ABIERTO" : "CERRADO"}
                                </span>
                              </th>
                              <th className="text-center px-2 py-2">
                                <div>Final</div>
                                <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-mono bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                                  AUTO
                                </span>
                              </th>
                              <th className="text-center px-2 py-2">Condición</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70">
                            {b.students.map((st: any) => {
                              const cur = boardGrades[st.id] ?? {
                                initialPendingSaberes: "",
                                agostoGrade: "",
                                diciembreGrade: "",
                                febreroGrade: "",
                                finalGrade: "",
                                finalPendingSaberes: "",
                                condition: "PENDIENTE",
                              };
                              return (
                                <tr key={st.id}>
                                  <td className="px-2 py-2 font-semibold text-white">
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
                                      {st.isHistoricalExternal ? (
                                        <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[9px] font-bold uppercase">
                                          Egresado histórico / Carga manual
                                        </span>
                                      ) : st.isManual ? (
                                        <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/40 text-violet-200 text-[9px] font-mono">
                                          MANUAL
                                        </span>
                                      ) : null}
                                    </div>
                                    <div className="text-[10px] font-mono text-slate-400">
                                      DNI {st.dni} · {st.legajo}
                                    </div>
                                  </td>
                                  {(
                                    [
                                      {
                                        field: "agostoGrade",
                                        lockKey: "agostoLocked",
                                        periodOpen: mesaConfig.mesa_agosto,
                                        periodLabel: "Agosto",
                                      },
                                      {
                                        field: "diciembreGrade",
                                        lockKey: "diciembreLocked",
                                        periodOpen: mesaConfig.mesa_diciembre,
                                        periodLabel: "Diciembre",
                                      },
                                      {
                                        field: "febreroGrade",
                                        lockKey: "febreroLocked",
                                        periodOpen: mesaConfig.mesa_febrero,
                                        periodLabel: "Febrero",
                                      },
                                    ] as const
                                  ).map(({ field, lockKey, periodOpen, periodLabel }) => {
                                    const rowClosure = computeExamBoardClosure({
                                      agostoGrade: cur.agostoGrade,
                                      diciembreGrade: cur.diciembreGrade,
                                      febreroGrade: cur.febreroGrade,
                                    });
                                    const isTeacherLocked = Boolean(st[lockKey]);
                                    const seqAllowed =
                                      field === "agostoGrade"
                                        ? rowClosure.agostoAllowed
                                        : field === "diciembreGrade"
                                          ? rowClosure.diciembreAllowed
                                          : rowClosure.febreroAllowed;
                                    const seqReason =
                                      field === "diciembreGrade"
                                        ? rowClosure.diciembreBlockReason
                                        : field === "febreroGrade"
                                          ? rowClosure.febreroBlockReason
                                          : null;
                                    const isDisabled = !canGradeBoard || isTeacherLocked || !periodOpen || !seqAllowed;
                                    const titleMsg = isTeacherLocked
                                      ? "Nota cargada por otro docente (bloqueada — solo Conducción puede editarla)"
                                      : !periodOpen
                                        ? `Período ${periodLabel} cerrado`
                                        : !seqAllowed
                                          ? seqReason ?? "Instancia bloqueada"
                                          : undefined;

                                    return (
                                      <td key={field} className="px-2 py-2 text-center">
                                        <div className="inline-flex flex-col items-center gap-0.5">
                                          <select
                                            disabled={isDisabled}
                                            title={titleMsg}
                                            value={cur[field]}
                                            onChange={(e) => {
                                              const val = e.target.value;
                                              const nextDraft = {
                                                ...cur,
                                                [field]: val,
                                              };
                                              const nextCls = computeExamBoardClosure({
                                                agostoGrade: nextDraft.agostoGrade,
                                                diciembreGrade: nextDraft.diciembreGrade,
                                                febreroGrade: nextDraft.febreroGrade,
                                              });
                                              setBoardGrades((p) => ({
                                                ...p,
                                                [st.id]: {
                                                  ...cur,
                                                  agostoGrade: nextCls.agostoNorm ?? "",
                                                  diciembreGrade: nextCls.diciembreNorm ?? "",
                                                  febreroGrade: nextCls.febreroNorm ?? "",
                                                  finalGrade: nextCls.finalDisplay,
                                                  condition: nextCls.condition,
                                                },
                                              }));
                                            }}
                                            className="min-h-[32px] rounded-lg bg-slate-900 border border-slate-700 px-2 font-mono disabled:opacity-50"
                                          >
                                            <option value="">—</option>
                                            {EXAM_GRADE_OPTIONS.map((opt) => (
                                              <option key={opt} value={opt}>
                                                {opt === "AUS" ? "Ausente" : opt}
                                              </option>
                                            ))}
                                          </select>
                                          {isTeacherLocked && (
                                            <span className="text-[9px] text-amber-300 font-semibold">
                                              Bloqueada
                                            </span>
                                          )}
                                        </div>
                                      </td>
                                    );
                                  })}
                                  {(() => {
                                    const rowClosure = computeExamBoardClosure({
                                      agostoGrade: cur.agostoGrade,
                                      diciembreGrade: cur.diciembreGrade,
                                      febreroGrade: cur.febreroGrade,
                                    });
                                    return (
                                      <>
                                        <td className="px-2 py-2 text-center">
                                          <span
                                            className={`inline-block min-w-[54px] px-2 py-1 rounded-lg font-mono font-bold text-xs border ${
                                              rowClosure.condition === "APROBADO"
                                                ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                                                : rowClosure.condition === "AUSENTE"
                                                  ? "bg-amber-500/20 border-amber-400/50 text-amber-200"
                                                  : rowClosure.condition === "DESAPROBADO"
                                                    ? "bg-rose-500/20 border-rose-400/50 text-rose-200"
                                                    : "bg-slate-900 border-slate-800 text-slate-400"
                                            }`}
                                          >
                                            {rowClosure.finalDisplay === "AUS"
                                              ? "Ausente"
                                              : rowClosure.finalDisplay || "—"}
                                          </span>
                                        </td>
                                        <td className="px-2 py-2 text-center font-mono font-bold text-cyan-300">
                                          {rowClosure.condition}
                                        </td>
                                      </>
                                    );
                                  })()}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>

                        {canGradeBoard && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                            <span className="text-[11px] text-slate-400">
                              {b.lastModifiedByName && b.lastModifiedAt
                                ? `Última modificación por ${b.lastModifiedByName} – ${new Date(b.lastModifiedAt).toLocaleString("es-AR", {
                                    day: "2-digit",
                                    month: "2-digit",
                                    year: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}`
                                : "Sin modificaciones previas en esta acta."}
                            </span>
                            {anyMesaPeriodOpen ? (
                              <button
                                type="button"
                                onClick={() => saveBoardGrades(b)}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[16px]">save</span>
                                Guardar Calificaciones del Acta
                              </button>
                            ) : (
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-slate-400 flex items-center gap-1">
                                  <span className="material-symbols-outlined text-[15px]">lock</span>
                                  Período cerrado – Solo lectura
                                </span>
                                <button
                                  type="button"
                                  disabled
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-700/80 border border-slate-600 text-slate-300 font-bold text-xs cursor-not-allowed opacity-75"
                                >
                                  <span className="material-symbols-outlined text-[16px]">lock</span>
                                  Guardar Calificaciones del Acta
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingClosePeriod)}
        title="Confirmar cierre de período de Mesa Examinadora"
        tone="warning"
        busy={closingPeriodBusy}
        confirmLabel="Sí, cerrar período"
        description={
          <p>
            Vas a cerrar el período <strong className="text-white">{pendingClosePeriod?.name}</strong>{" "}
            {pendingClosePeriod?.ruleCode ? (
              <span className="font-mono text-amber-200">({pendingClosePeriod.ruleCode})</span>
            ) : null}
            . A partir de este momento, los docentes pasarán a{" "}
            <strong className="text-amber-200">modo solo lectura</strong> en las Actas Volantes para esta instancia.
          </p>
        }
        onCancel={() => setPendingClosePeriod(null)}
        onConfirm={async () => {
          if (!pendingClosePeriod) return;
          setClosingPeriodBusy(true);
          try {
            await executeTogglePeriod(pendingClosePeriod.id, "cerrado");
          } finally {
            setClosingPeriodBusy(false);
            setPendingClosePeriod(null);
          }
        }}
      />
    </div>
  );
}
