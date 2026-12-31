"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import PpiBadge from "@/components/PpiBadge";
import RoleQuickActions from "@/components/RoleQuickActions";

interface SectionSummary {
  id: string;
  label: string;
  shift: string;
  orientation: string;
  count: number;
  attendanceTakenToday: boolean;
  takenByName?: string | null;
  presentCount: number;
  absentCount: number;
  presentPct: number;
  absentPct: number;
}

interface AbsentTeacherItem {
  id: string;
  teacherName: string;
  courseLabel: string;
  subjectName: string;
  horario: string;
}

interface EnrollmentMovementItem {
  id: string;
  type: string;
  date: string;
  studentId: string;
  studentName: string;
  dni: string;
  legajo: string;
  fromSectionLabel: string | null;
  toSectionLabel: string | null;
  reason: string | null;
  otherSchool: string | null;
  createdAt: string;
}

interface DashboardData {
  role: string;
  today: string;
  weekdayEs: string;
  activeCycle: { id: string; year: number; status: string } | null;
  cycles: { id: string; year: number; status: string }[];
  bySection: SectionSummary[];
  kpis: {
    totalStudents: number;
    totalSections: number;
    sectionsAttendanceTakenToday?: number;
    allSectionsAttendanceTakenToday?: boolean;
    totalStaff?: number;
    totalSubjects?: number;
    presentToday?: number;
    absentToday?: number;
    attendanceRecordedToday?: number;
    openAlerts?: number;
    pendingReferrals?: number;
    openPeriods: number;
  };
  openPeriods: { id: string; name: string; endDate?: string }[];
  absentTeachersToday: {
    manana: AbsentTeacherItem[];
    tarde: AbsentTeacherItem[];
  };
  enrollmentMovements?: EnrollmentMovementItem[];
  roleData: Record<string, any>;
}

const MOVEMENT_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  inscripcion: { label: "INGRESO", cls: "bg-emerald-500/20 border-emerald-400/50 text-emerald-200" },
  reincorporacion: { label: "REINCORPORACIÓN", cls: "bg-emerald-500/20 border-emerald-400/50 text-emerald-200" },
  cambio_seccion: { label: "CAMBIO DE CURSO", cls: "bg-cyan-500/20 border-cyan-400/50 text-cyan-200" },
  pase: { label: "SALIDA (PASE)", cls: "bg-amber-500/20 border-amber-400/50 text-amber-200" },
  baja: { label: "SALIDA (BAJA)", cls: "bg-rose-500/20 border-rose-400/50 text-rose-200" },
  desvinculacion: { label: "DESVINCULACIÓN", cls: "bg-rose-500/20 border-rose-400/50 text-rose-200" },
  egreso: { label: "EGRESO", cls: "bg-violet-500/20 border-violet-400/50 text-violet-200" },
  eliminacion: { label: "BAJA ADMIN.", cls: "bg-rose-500/25 border-rose-400/60 text-rose-200" },
};

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState<string>("");

  // Fase 11 Módulo 7: Modal de estadísticas completas por curso
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [courseModalLoading, setCourseModalLoading] = useState(false);
  const [courseModalData, setCourseModalData] = useState<any | null>(null);

  async function openCourseStats(sectionId: string) {
    setCourseModalOpen(true);
    setCourseModalLoading(true);
    setCourseModalData(null);
    try {
      const r = await fetch(`/api/dashboard/section-stats?sectionId=${sectionId}`, { cache: "no-store" });
      if (r.ok) setCourseModalData(await r.json());
    } finally {
      setCourseModalLoading(false);
    }
  }

  // Espacio Docente: materia seleccionada + envío de actividades + trayectoria en lectura
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");
  const [trajStudentId, setTrajStudentId] = useState<string | null>(null);
  const [trajData, setTrajData] = useState<any>(null);

  const [activities, setActivities] = useState<any[]>([]);
  const [actCourseSubjectId, setActCourseSubjectId] = useState<string>("");
  const [actTargetType, setActTargetType] = useState<"curso" | "estudiante">("curso");
  const [actStudentId, setActStudentId] = useState<string>("");
  const [actTitle, setActTitle] = useState<string>("");
  const [actDesc, setActDesc] = useState<string>("");
  const [actFile, setActFile] = useState<File | null>(null);
  const [actMsg, setActMsg] = useState<string | null>(null);
  const [sendingAct, setSendingAct] = useState(false);

  function loadDashboard(yearParam: string) {
    setLoadError(null);
    const url = yearParam ? `/api/dashboard?year=${yearParam}` : "/api/dashboard";
    fetch(url, { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 401) {
          window.location.replace("/login");
          return null;
        }
        const json = await r.json().catch(() => null);
        if (!r.ok || !json) {
          throw new Error(json?.error || `Error HTTP ${r.status}`);
        }
        return json;
      })
      .then((d) => {
        if (!d) return;
        if (d.redirectTo) {
          window.location.replace(d.redirectTo);
          return;
        }
        setData(d);
        if (d.role === "docente") {
          const subs = d.roleData?.mySubjects ?? [];
          if (subs[0]?.id) {
            setSelectedSubjectId((prev) => prev || subs[0].id);
            setActCourseSubjectId((prev) => prev || subs[0].id);
          }
        }
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : "No se pudo cargar el tablero institucional.");
      });
  }

  useEffect(() => {
    loadDashboard(selectedYear);
  }, [selectedYear]);

  function loadTeacherActivities() {
    fetch("/api/teacher-activities")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.activities) setActivities(d.activities);
      });
  }

  useEffect(() => {
    if (data?.role === "docente") {
      loadTeacherActivities();
    }
  }, [data?.role]);

  useEffect(() => {
    if (!trajStudentId) {
      setTrajData(null);
      return;
    }
    fetch(`/api/trajectory?studentId=${trajStudentId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setTrajData(d));
  }, [trajStudentId]);

  const mySubjects: any[] = data?.role === "docente" ? data.roleData.mySubjects ?? [] : [];
  const myStudents: any[] = data?.role === "docente" ? data.roleData.myStudents ?? [] : [];

  const filteredTeacherStudents = useMemo(() => {
    if (!selectedSubjectId) return myStudents;
    return myStudents.filter((s) => Array.isArray(s.courseSubjectIds) && s.courseSubjectIds.includes(selectedSubjectId));
  }, [myStudents, selectedSubjectId]);

  const studentsForActivityTarget = useMemo(() => {
    if (!actCourseSubjectId) return myStudents;
    return myStudents.filter((s) => Array.isArray(s.courseSubjectIds) && s.courseSubjectIds.includes(actCourseSubjectId));
  }, [myStudents, actCourseSubjectId]);

  async function handleSendActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!actCourseSubjectId || !actTitle) return;
    setSendingAct(true);
    setActMsg(null);
    const fd = new FormData();
    fd.append("courseSubjectId", actCourseSubjectId);
    fd.append("targetType", actTargetType);
    if (actTargetType === "estudiante" && actStudentId) fd.append("studentId", actStudentId);
    fd.append("title", actTitle);
    fd.append("description", actDesc);
    if (actFile) fd.append("file", actFile);

    const res = await fetch("/api/teacher-activities", { method: "POST", body: fd });
    const d = await res.json();
    setSendingAct(false);
    if (!res.ok) {
      setActMsg(`Error: ${d.error}`);
      return;
    }
    setActTitle("");
    setActDesc("");
    setActFile(null);
    setActMsg("Actividad / archivo enviado correctamente y notificado a los destinatarios.");
    loadTeacherActivities();
  }

  if (loadError) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center space-y-4">
        <p className="text-sm text-rose-300 font-semibold">No se pudo cargar el tablero: {loadError}</p>
        <button
          type="button"
          onClick={() => loadDashboard(selectedYear)}
          className="min-h-[40px] px-4 rounded-xl bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer"
        >
          Reintentar
        </button>
      </div>
    );
  }

  if (!data) {
    return <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">Cargando tablero...</div>;
  }

  const { kpis } = data;

  /* ─────────────────── ESPACIO DOCENTE (FASE 2 PUNTOS 6c y 7) ─────────────────── */
  if (data.role === "docente") {
    const activeSubjectObj = mySubjects.find((m) => m.id === selectedSubjectId);

    return (
      <div className="space-y-6">
        <RoleQuickActions role={data.role} />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <span className="text-xs font-mono text-violet-300">
              ESPACIO DOCENTE · {data.weekdayEs} {data.today}
            </span>
            <h1 className="text-2xl font-bold tracking-tight">Mis Cursos, Materias y Actividades</h1>
            <p className="text-sm text-slate-400">
              Seleccione una materia para filtrar su nómina de estudiantes, consultar Proyectos de Inclusión y enviar actividades.
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              href="/asistencia"
              className="min-h-[42px] px-4 rounded-xl bg-violet-500/20 border border-violet-400/50 text-violet-200 font-semibold text-sm flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[18px]">fact_check</span>
              <span>Tomar Lista</span>
            </Link>
            <Link
              href="/calificaciones"
              className="min-h-[42px] px-4 rounded-xl bg-violet-400 text-slate-950 font-bold text-sm flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[18px]">grading</span>
              <span>Calificar</span>
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="glass-panel rounded-2xl p-4">
            <p className="text-xs text-slate-400">Mis Materias Asignadas</p>
            <p className="text-3xl font-bold tabular-nums text-violet-300 mt-1">{kpis.totalSubjects ?? mySubjects.length}</p>
          </div>
          <div className="glass-panel rounded-2xl p-4">
            <p className="text-xs text-slate-400">Cursos a mi Cargo</p>
            <p className="text-3xl font-bold tabular-nums text-cyan-300 mt-1">{kpis.totalSections}</p>
          </div>
          <div className="glass-panel rounded-2xl p-4">
            <p className="text-xs text-slate-400">Instancias de Calificación Abiertas</p>
            <p className="text-3xl font-bold tabular-nums text-emerald-300 mt-1">{kpis.openPeriods}</p>
          </div>
        </div>

        {/* Fase 2 Punto 7a: Mis materias y horarios convertidos en botones seleccionables que filtran la nómina */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold">Mis Materias y Horarios de Clase (clic para ver nómina)</h2>
            <button
              type="button"
              onClick={() => setSelectedSubjectId("")}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                selectedSubjectId === ""
                  ? "bg-violet-400 text-slate-950 border-violet-300 font-bold"
                  : "bg-slate-900 border-slate-700 text-slate-300"
              }`}
            >
              Ver todos mis cursos ({myStudents.length})
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {mySubjects.map((m) => {
              const slots: any[] = Array.isArray(m.schedule) ? m.schedule : [];
              const isSelected = selectedSubjectId === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setSelectedSubjectId(m.id);
                    setActCourseSubjectId(m.id);
                  }}
                  className={`text-left rounded-xl p-3.5 space-y-1.5 border transition cursor-pointer ${
                    isSelected
                      ? "bg-violet-500/25 border-violet-300 ring-2 ring-violet-400/70 shadow-[0_0_18px_rgba(167,139,250,0.3)]"
                      : "bg-slate-900/70 border-violet-500/30 hover:border-violet-400/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-violet-100">{m.subjectName}</span>
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-violet-500/30 text-violet-100 shrink-0">
                      {m.yearLevel}° {m.divisionLetter}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">Turno {m.shift}</p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {slots.length > 0 ? (
                      slots.map((sl, i) => (
                        <span
                          key={i}
                          className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-950 text-cyan-300 border border-slate-800"
                        >
                          {sl.dia} {sl.horario}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] text-slate-500">Horario pendiente</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Nómina de estudiantes vinculada a la materia seleccionada + Proyectos de Inclusión (EOE) */}
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold">
                Estudiantes de Mis Cursos{" "}
                {activeSubjectObj && (
                  <span className="text-violet-300">
                    — {activeSubjectObj.subjectName} ({activeSubjectObj.yearLevel}° {activeSubjectObj.divisionLetter})
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-400">
                Mostrando {filteredTeacherStudents.length} estudiante(s). Incluye indicadores y documentación de Proyectos de Inclusión (EOE).
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-900/70 text-xs uppercase text-slate-400">
                <tr>
                  <th className="text-left px-3 py-2.5">Curso</th>
                  <th className="text-left px-3 py-2.5">Estudiante</th>
                  <th className="text-left px-3 py-2.5">DNI</th>
                  <th className="text-left px-3 py-2.5">Proyecto de Inclusión (EOE)</th>
                  <th className="text-right px-3 py-2.5">Trayectoria Académica</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredTeacherStudents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      No hay estudiantes en la materia seleccionada.
                    </td>
                  </tr>
                ) : (
                  filteredTeacherStudents.map((st) => (
                    <tr key={`${st.sectionId}-${st.id}`} className="hover:bg-slate-800/40">
                      <td className="px-3 py-2.5 font-mono text-xs text-violet-300">
                        {st.yearLevel ? `${st.yearLevel}° ${st.divisionLetter}` : "Recursante"}
                      </td>
                      <td className="px-3 py-2.5 font-medium">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span>
                            {st.lastName}, {st.firstName}
                          </span>
                          <PpiBadge
                            studentId={st.id}
                            studentName={`${st.lastName}, ${st.firstName}`}
                            hasPpi={st.hasInclusionProject}
                            role={data.role}
                          />
                        </div>
                        {st.isRecursanteOnly && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                            RECURSA EN ESTA MATERIA
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-400">{st.dni}</td>
                      <td className="px-3 py-2.5">
                        {st.hasInclusionProject ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-fuchsia-500/20 border border-fuchsia-400/50 text-fuchsia-200">
                              <span className="material-symbols-outlined text-[14px]">diversity_3</span>
                              PROYECTO DE INCLUSIÓN
                            </span>
                            {st.inclusionNotes && (
                              <p className="text-xs text-slate-300">{st.inclusionNotes}</p>
                            )}
                            {Array.isArray(st.inclusionDocuments) && st.inclusionDocuments.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-0.5">
                                {st.inclusionDocuments.map((doc: any) => (
                                  <a
                                    key={doc.id}
                                    href={`/api/inclusion/${doc.id}/download`}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900 border border-fuchsia-400/40 text-fuchsia-200 text-[11px] hover:bg-fuchsia-950/50"
                                  >
                                    <span className="material-symbols-outlined text-[13px]">download</span>
                                    <span>{doc.title}</span>
                                  </a>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setTrajStudentId(st.id)}
                          className="px-3 py-1 rounded-lg bg-violet-500/20 border border-violet-400/40 text-violet-200 text-xs font-semibold cursor-pointer"
                        >
                          Ver Trayectoria
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Fase 2 Punto 7b: Envío de actividades y archivos a un curso completo o a un estudiante en particular */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSendActivity} className="glass-panel rounded-2xl p-5 space-y-3 border border-violet-400/30">
            <h2 className="text-base font-bold flex items-center gap-2">
              <span className="material-symbols-outlined text-violet-300">upload_file</span>
              <span>Enviar Actividad y/o Archivo</span>
            </h2>
            <p className="text-xs text-slate-400">
              Puede destinar el material al curso completo de la materia o a un estudiante en particular.
            </p>

            {actMsg && (
              <div className="rounded-xl bg-violet-950/60 border border-violet-400/40 px-3 py-2 text-xs text-violet-100">
                {actMsg}
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs text-slate-400">Materia y Curso</label>
              <select
                value={actCourseSubjectId}
                onChange={(e) => {
                  setActCourseSubjectId(e.target.value);
                  setActStudentId("");
                }}
                className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
              >
                {mySubjects.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.yearLevel}° {m.divisionLetter} ({m.shift}) — {m.subjectName}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-slate-400">Destinatario</label>
                <select
                  value={actTargetType}
                  onChange={(e) => {
                    const t = e.target.value as "curso" | "estudiante";
                    setActTargetType(t);
                    if (t === "estudiante" && studentsForActivityTarget[0]?.id) {
                      setActStudentId(studentsForActivityTarget[0].id);
                    }
                  }}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                >
                  <option value="curso">Curso completo</option>
                  <option value="estudiante">Un estudiante en particular</option>
                </select>
              </div>

              {actTargetType === "estudiante" && (
                <div>
                  <label className="text-xs text-slate-400">Estudiante</label>
                  <select
                    required
                    value={actStudentId}
                    onChange={(e) => setActStudentId(e.target.value)}
                    className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                  >
                    <option value="">Seleccionar estudiante...</option>
                    {studentsForActivityTarget.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.lastName}, {st.firstName} (DNI {st.dni})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <input
              required
              placeholder="Título de la actividad o material *"
              value={actTitle}
              onChange={(e) => setActTitle(e.target.value)}
              className="w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
            />
            <textarea
              rows={2}
              placeholder="Consignas, indicaciones o fecha de entrega..."
              value={actDesc}
              onChange={(e) => setActDesc(e.target.value)}
              className="w-full rounded-xl bg-slate-900 border border-slate-700 p-3 text-sm"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="file"
                onChange={(e) => setActFile(e.target.files?.[0] ?? null)}
                className="text-xs"
              />
              <button
                type="submit"
                disabled={sendingAct}
                className="min-h-[42px] px-5 rounded-xl bg-violet-400 text-slate-950 font-bold text-sm cursor-pointer disabled:opacity-50"
              >
                {sendingAct ? "Enviando..." : "Enviar Actividad"}
              </button>
            </div>
          </form>

          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h2 className="text-base font-bold">Actividades y Archivos Enviados</h2>
            {activities.length === 0 ? (
              <p className="text-xs text-slate-400">Aún no ha enviado actividades en el ciclo actual.</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {activities.map((a) => (
                  <div key={a.id} className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-violet-200">
                        {a.yearLevel}° {a.divisionLetter} — {a.subjectName}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-800 text-[10px] font-mono text-cyan-300">
                        {a.targetType === "estudiante"
                          ? `Estudiante: ${a.studentLastName ?? ""}, ${a.studentFirstName ?? ""}`
                          : "Curso completo"}
                      </span>
                    </div>
                    <p className="font-semibold text-sm text-white">{a.title}</p>
                    {a.description && <p className="text-slate-300">{a.description}</p>}
                    {a.filename && (
                      <a
                        href={`/api/teacher-activities/${a.id}/download`}
                        className="inline-flex items-center gap-1 text-violet-300 underline pt-1 font-medium"
                      >
                        <span className="material-symbols-outlined text-[15px]">attach_file</span>
                        <span>{a.filename}</span>
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Fase 16 Módulo 4: Movimientos recientes en los cursos del Docente */}
        <div className="glass-panel rounded-2xl p-5 space-y-3 border border-amber-400/30">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-amber-200 flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px]">swap_horiz</span>
                <span>Movimientos de Matrícula en Mis Cursos</span>
              </h2>
              <p className="text-xs text-slate-400">
                Ingresos, pases/salidas y cambios de sección registrados en sus cursos asignados (del más reciente hacia atrás).
              </p>
            </div>
            <span className="text-xs font-mono text-slate-400">
              {(data.enrollmentMovements ?? []).length} movimiento(s)
            </span>
          </div>
          {(data.enrollmentMovements ?? []).length === 0 ? (
            <p className="text-xs text-slate-400">Sin movimientos de matrícula recientes en sus cursos.</p>
          ) : (
            <div className="overflow-x-auto max-h-64">
              <table className="w-full text-xs">
                <thead className="bg-slate-900/90 text-slate-400 uppercase text-[10px] sticky top-0">
                  <tr>
                    <th className="text-left px-3 py-2">Fecha</th>
                    <th className="text-left px-3 py-2">Tipo</th>
                    <th className="text-left px-3 py-2">Estudiante</th>
                    <th className="text-left px-3 py-2">Curso Origen / Destino</th>
                    <th className="text-left px-3 py-2">Motivo / Escuela</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {(data.enrollmentMovements ?? []).map((mv) => {
                    const badge = MOVEMENT_BADGE_MAP[mv.type] ?? {
                      label: mv.type.toUpperCase(),
                      cls: "bg-slate-800 border-slate-700 text-slate-200",
                    };
                    return (
                      <tr key={mv.id} className="hover:bg-slate-800/40">
                        <td className="px-3 py-2 font-mono text-slate-300 whitespace-nowrap">{mv.date}</td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-semibold text-white">
                          {mv.studentName}
                          <div className="text-[10px] font-mono text-slate-400">
                            DNI {mv.dni} · {mv.legajo}
                          </div>
                        </td>
                        <td className="px-3 py-2 font-mono text-cyan-200">
                          {mv.fromSectionLabel && mv.toSectionLabel && mv.fromSectionLabel !== mv.toSectionLabel
                            ? `${mv.fromSectionLabel} → ${mv.toSectionLabel}`
                            : mv.toSectionLabel
                              ? `Destino: ${mv.toSectionLabel}`
                              : mv.fromSectionLabel
                                ? `Origen: ${mv.fromSectionLabel}`
                                : "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-300">
                          {[mv.reason, mv.otherSchool ? `Escuela: ${mv.otherSchool}` : null]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Modal de Trayectoria Académica (Solo lectura) */}
        {trajStudentId && trajData?.student && (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
            <div className="w-full max-w-2xl glass-panel rounded-2xl p-6 space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-xs font-mono text-violet-300">TRAYECTORIA ACADÉMICA · SOLO LECTURA</span>
                  <h3 className="text-lg font-bold">
                    {trajData.student.lastName}, {trajData.student.firstName}
                  </h3>
                  <p className="text-xs text-slate-400 font-mono">DNI {trajData.student.dni}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setTrajStudentId(null)}
                  className="p-1.5 rounded-lg bg-slate-800 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold uppercase text-slate-400">Recorrido de Cursos</p>
                {(trajData.historyCourses ?? []).map((c: any, idx: number) => (
                  <div
                    key={idx}
                    className="rounded-lg bg-slate-900/70 border border-slate-800 px-3 py-2 text-xs flex justify-between"
                  >
                    <span>
                      Ciclo {c.year} — {c.yearLevel}° {c.divisionLetter} ({c.shift})
                    </span>
                    <span className="font-mono text-violet-300">{c.outcome ?? c.status}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto">
                <p className="text-xs font-bold uppercase text-slate-400">Valoraciones y Calificaciones Registradas</p>
                {(trajData.grades ?? []).length === 0 ? (
                  <p className="text-xs text-slate-400">Sin calificaciones cargadas aún.</p>
                ) : (
                  trajData.grades.map((g: any, idx: number) => (
                    <div
                      key={idx}
                      className="rounded-lg bg-slate-900/60 border border-slate-800 px-3 py-2 text-xs flex justify-between gap-2"
                    >
                      <span>
                        <strong>{g.subjectName}</strong> · {g.periodName}
                      </span>
                      <span className="font-mono text-cyan-300">{g.numeric ?? g.conceptual ?? "-"}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  /* ───────────── TABLERO INSTITUCIONAL (FASE 2 PUNTO 5) ───────────── */
  const takenCount = kpis.sectionsAttendanceTakenToday ?? 0;
  const allTaken = Boolean(kpis.allSectionsAttendanceTakenToday);
  const safeBySection = data.bySection ?? [];
  const morningSections = safeBySection.filter((s) => s.shift === "MAÑANA");
  const afternoonSections = safeBySection.filter((s) => s.shift === "TARDE");

  return (
    <div className="space-y-6">
      <RoleQuickActions role={data.role} />

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Tablero Institucional — E.E.S. N° 45</h1>
          <p className="text-sm text-slate-400">
            Ciclo Lectivo {data.activeCycle?.year ?? 2026} · {data.weekdayEs} {data.today}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
              allTaken
                ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                : takenCount > 0
                  ? "bg-cyan-500/15 border-cyan-400/40 text-cyan-200"
                  : "bg-amber-500/15 border-amber-400/40 text-amber-200"
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">
              {allTaken ? "check_circle" : takenCount > 0 ? "fact_check" : "pending"}
            </span>
            <span>
              {allTaken
                ? `Hoy ya se tomó lista (${takenCount}/${kpis.totalSections} cursos)`
                : takenCount > 0
                  ? `Hoy se tomó lista en ${takenCount} de ${kpis.totalSections} cursos`
                  : `Lista de hoy pendiente (0/${kpis.totalSections} cursos)`}
            </span>
          </div>

          <select
            value={selectedYear || String(data.activeCycle?.year ?? "")}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="min-h-[42px] rounded-xl bg-slate-900/80 border border-slate-700 px-3 text-sm"
          >
            {data.cycles.map((c) => (
              <option key={c.id} value={c.year}>
                Ciclo {c.year} ({c.status})
              </option>
            ))}
          </select>
          {data.role === "conduccion" && (
            <Link
              href="/edte"
              className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-600 text-slate-950 font-semibold text-sm flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">account_tree</span>
              <span>Consola EDTE</span>
            </Link>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Link href="/matriculacion" className="glass-panel card-pad rounded-2xl p-4 hover:border-cyan-400/50 transition">
          <p className="text-xs text-slate-400">Matrícula Activa</p>
          <p className="text-3xl font-bold tabular-nums mt-1 text-cyan-300">{kpis.totalStudents}</p>
          <p className="text-xs text-slate-400 mt-1">{kpis.totalSections} secciones activas</p>
        </Link>

        <Link href="/asistencia" className="glass-panel card-pad rounded-2xl p-4 hover:border-emerald-400/50 transition">
          <p className="text-xs text-slate-400">Presentes Hoy (incl. tardes)</p>
          <p className="text-3xl font-bold tabular-nums mt-1 text-emerald-300">{kpis.presentToday ?? 0}</p>
          <p className="text-xs text-slate-400 mt-1">
            <span className="text-rose-400 font-semibold">{kpis.absentToday ?? 0} ausentes</span> · {takenCount}/
            {kpis.totalSections} cursos con lista
          </p>
        </Link>

        <Link href="/calificaciones" className="glass-panel card-pad rounded-2xl p-4 hover:border-violet-400/50 transition">
          <p className="text-xs text-slate-400">Instancias Abiertas</p>
          <p className="text-3xl font-bold tabular-nums mt-1 text-violet-300">{kpis.openPeriods}</p>
          <p className="text-xs text-slate-400 mt-1">{data.openPeriods[0]?.name ?? "Sin instancia abierta"}</p>
        </Link>

        <Link href="/eoe" className="glass-panel card-pad rounded-2xl p-4 hover:border-rose-400/50 transition">
          <p className="text-xs text-slate-400">Alertas y Derivaciones EOE</p>
          <p className="text-3xl font-bold tabular-nums mt-1 text-rose-300">
            {(kpis.openAlerts ?? 0) + (kpis.pendingReferrals ?? 0)}
          </p>
          <p className="text-xs text-slate-400 mt-1">
            {kpis.openAlerts ?? 0} alertas · {kpis.pendingReferrals ?? 0} derivaciones
          </p>
        </Link>
      </div>

      {/* Fase 11 Módulo 7: Cursos seleccionables para abrir la ventana de estadísticas completas */}
      <div className="glass-panel rounded-2xl p-4 space-y-2.5 border border-cyan-400/30">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-cyan-200 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[18px]">insights</span>
            <span>Estadísticas Detalladas por Curso (clic en un curso para abrir resumen completo)</span>
          </h2>
          <span className="text-[11px] text-slate-400">
            Matrícula, PPI, Inasistencias, Rendimiento, Horas, Docentes y Planillas
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          {data.bySection.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => openCourseStats(s.id)}
              className="rounded-xl p-2.5 text-left bg-slate-900/75 border border-slate-700 hover:border-cyan-400 hover:bg-cyan-950/35 transition cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-white">{s.label}</span>
                <span className="text-[10px] font-mono text-cyan-300">{s.count} est.</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5 flex items-center justify-between">
                <span>{s.shift === "MAÑANA" ? "TM" : "TT"}</span>
                <span className={s.attendanceTakenToday ? "text-emerald-300 font-bold" : "text-amber-300"}>
                  {s.attendanceTakenToday ? `${s.presentPct}% P` : "Pend."}
                </span>
              </div>
              {typeof (s as any).approvalPct === "number" && (
                <div className="text-[10px] text-cyan-300/90 mt-1 pt-1 border-t border-slate-800 flex items-center justify-between">
                  <span className="text-slate-400">Aprobación</span>
                  <span className="font-mono font-bold">{(s as any).approvalPct}%</span>
                </div>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Fase 2 Punto 5: Gráficos verticales (Arriba Turno Mañana | Abajo Turno Tarde) sin leyendas de texto + Widget Docentes Ausentes del día */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-5">
          {/* ARRIBA: TURNO MAÑANA */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-cyan-200">Asistencia del Día — Turno Mañana</h2>
              <span className="text-xs font-mono text-slate-400">1° A · 1° B · 2° A · 2° B</span>
            </div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={morningSections}>
                  <XAxis dataKey="label" stroke="#94A3B8" fontSize={12} />
                  <YAxis stroke="#94A3B8" fontSize={12} domain={[0, 100]} unit="%" />
                  <Tooltip
                    formatter={(value: any) => [`${value}%`]}
                    contentStyle={{
                      backgroundColor: "#0F172A",
                      border: "1px solid rgba(0,240,255,0.3)",
                      borderRadius: "12px",
                      color: "#F8FAFC",
                    }}
                  />
                  <Bar dataKey="presentPct" fill="#00F0FF" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="absentPct" fill="#EF4444" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* ABAJO: TURNO TARDE */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-amber-200">Asistencia del Día — Turno Tarde</h2>
              <span className="text-xs font-mono text-slate-400">3° A · 4° A · 5° A · 6° A</span>
            </div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={afternoonSections}>
                  <XAxis dataKey="label" stroke="#94A3B8" fontSize={12} />
                  <YAxis stroke="#94A3B8" fontSize={12} domain={[0, 100]} unit="%" />
                  <Tooltip
                    formatter={(value: any) => [`${value}%`]}
                    contentStyle={{
                      backgroundColor: "#0F172A",
                      border: "1px solid rgba(251,191,36,0.3)",
                      borderRadius: "12px",
                      color: "#F8FAFC",
                    }}
                  />
                  <Bar dataKey="presentPct" fill="#00F0FF" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="absentPct" fill="#EF4444" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {data.bySection.map((s) => (
              <Link
                key={s.id}
                href="/asistencia"
                className="rounded-xl bg-slate-900/65 border border-slate-700/60 p-3 hover:border-cyan-400/50 transition space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">{s.label}</span>
                  <span className="text-xs font-mono text-slate-300 tabular-nums">{s.count} est.</span>
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">{s.shift}</span>
                  {s.attendanceTakenToday ? (
                    <span className="text-emerald-300 font-semibold">✓ Lista tomada</span>
                  ) : (
                    <span className="text-amber-300">Pendiente hoy</span>
                  )}
                </div>
                {s.attendanceTakenToday && s.takenByName && (
                  <p className="text-[10px] text-emerald-200/90 truncate">Por: {s.takenByName}</p>
                )}
              </Link>
            ))}
          </div>
        </div>

        {/* Columna derecha: Docentes Ausentes del día separados por turno (reemplaza Calendario Escolar) */}
        <div className="space-y-4">
          <div className="glass-panel rounded-2xl p-5 space-y-4 border border-rose-500/30">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold flex items-center gap-2">
                <span className="material-symbols-outlined text-rose-400 text-[20px]">person_off</span>
                <span>Docentes Ausentes del Día</span>
              </h2>
              <span className="text-xs font-mono text-slate-400">{data.today}</span>
            </div>

            {/* Turno Mañana */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wide text-cyan-300 border-b border-slate-800 pb-1">
                <span>Turno Mañana</span>
                <span>{data.absentTeachersToday?.manana?.length ?? 0}</span>
              </div>
              {(data.absentTeachersToday?.manana ?? []).length === 0 ? (
                <p className="text-xs text-slate-400">Sin docentes informados ausentes en Turno Mañana.</p>
              ) : (
                data.absentTeachersToday.manana.map((t) => (
                  <div key={t.id} className="rounded-xl bg-rose-950/35 border border-rose-500/30 px-3 py-2 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-rose-200">{t.teacherName}</span>
                      <span className="font-mono text-cyan-300">{t.courseLabel}</span>
                    </div>
                    <p className="text-slate-300">
                      {t.subjectName} · <span className="font-mono text-slate-400">{t.horario}</span>
                    </p>
                  </div>
                ))
              )}
            </div>

            {/* Turno Tarde */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wide text-amber-300 border-b border-slate-800 pb-1">
                <span>Turno Tarde</span>
                <span>{data.absentTeachersToday?.tarde?.length ?? 0}</span>
              </div>
              {(data.absentTeachersToday?.tarde ?? []).length === 0 ? (
                <p className="text-xs text-slate-400">Sin docentes informados ausentes en Turno Tarde.</p>
              ) : (
                data.absentTeachersToday.tarde.map((t) => (
                  <div key={t.id} className="rounded-xl bg-rose-950/35 border border-rose-500/30 px-3 py-2 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-rose-200">{t.teacherName}</span>
                      <span className="font-mono text-amber-300">{t.courseLabel}</span>
                    </div>
                    <p className="text-slate-300">
                      {t.subjectName} · <span className="font-mono text-slate-400">{t.horario}</span>
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>

          {data.role === "conduccion" && data.roleData.recentAudit && (
            <div className="glass-panel rounded-2xl p-5 space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">Actividad Reciente Auditada</h2>
                <Link href="/admin" className="text-xs text-cyan-300 hover:underline">
                  Auditoría
                </Link>
              </div>
              {(data.roleData.recentAudit as any[]).slice(0, 5).map((a) => (
                <div key={a.id} className="text-xs border-b border-slate-800 pb-1.5 last:border-0">
                  <span className="font-mono text-cyan-300">{a.action}</span>
                  <span className="text-slate-400"> · {a.userEmail ?? "sistema"}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Fase 16 Módulo 4: Historial Institucional de Movimientos de Matrícula (Ingresos, Salidas/Pases y Cambios de Curso) */}
      <div className="glass-panel rounded-2xl p-5 space-y-3 border border-amber-400/35">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-amber-200 flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px]">swap_horiz</span>
              <span>Historial de Movimientos de Matrícula (Ingresos, Salidas/Pases y Cambios de Curso)</span>
            </h2>
            <p className="text-xs text-slate-400">
              Ordenado desde el movimiento más reciente hacia atrás, con detalle de estudiante, sección origen/destino y motivo o escuela.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-200 font-mono text-xs font-bold">
              {(data.enrollmentMovements ?? []).length} registro(s)
            </span>
            <Link
              href="/matriculacion"
              className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-xs text-cyan-300 font-semibold hover:border-cyan-400/50"
            >
              Ir a Matriculación →
            </Link>
          </div>
        </div>

        {(data.enrollmentMovements ?? []).length === 0 ? (
          <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-6 text-center text-xs text-slate-400">
            No se registran movimientos de ingresos, pases ni cambios de curso en el período consultado.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-80 border border-slate-800 rounded-xl">
            <table className="w-full text-xs">
              <thead className="bg-slate-900/95 text-slate-400 uppercase text-[10px] sticky top-0">
                <tr>
                  <th className="text-left px-3.5 py-2.5">Fecha</th>
                  <th className="text-left px-3.5 py-2.5">Movimiento</th>
                  <th className="text-left px-3.5 py-2.5">Estudiante</th>
                  <th className="text-left px-3.5 py-2.5">Curso Origen → Destino</th>
                  <th className="text-left px-3.5 py-2.5">Motivo / Escuela</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(data.enrollmentMovements ?? []).map((mv) => {
                  const badge = MOVEMENT_BADGE_MAP[mv.type] ?? {
                    label: mv.type.toUpperCase(),
                    cls: "bg-slate-800 border-slate-700 text-slate-200",
                  };
                  return (
                    <tr key={mv.id} className="hover:bg-slate-800/40">
                      <td className="px-3.5 py-2.5 font-mono text-slate-200 whitespace-nowrap">{mv.date}</td>
                      <td className="px-3.5 py-2.5">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-white">{mv.studentName}</div>
                        <div className="text-[10px] font-mono text-slate-400">
                          DNI {mv.dni} · {mv.legajo}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-cyan-200">
                        {mv.fromSectionLabel && mv.toSectionLabel && mv.fromSectionLabel !== mv.toSectionLabel
                          ? `${mv.fromSectionLabel} → ${mv.toSectionLabel}`
                          : mv.toSectionLabel
                            ? `Alta en ${mv.toSectionLabel}`
                            : mv.fromSectionLabel
                              ? `Salida de ${mv.fromSectionLabel}`
                              : "—"}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-300">
                        {[mv.reason, mv.otherSchool ? `Escuela: ${mv.otherSchool}` : null]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal de Detalle Estadístico Completo por Curso (Fase 11 Módulo 7) */}
      {courseModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setCourseModalOpen(false)}
        >
          <div
            className="glass-panel rounded-2xl border border-cyan-400/50 max-w-5xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3 sticky top-0 bg-slate-950/90 z-10">
              <div>
                <span className="text-[11px] font-mono text-cyan-300">RESUMEN ESTADÍSTICO INTEGRAL DEL CURSO</span>
                <h2 className="text-xl font-bold text-white">
                  {courseModalData
                    ? `Curso ${courseModalData.section.label} — Turno ${courseModalData.section.shift}`
                    : "Cargando estadísticas..."}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCourseModalOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cerrar
              </button>
            </div>

            {courseModalLoading || !courseModalData ? (
              <div className="py-12 text-center text-slate-400 text-sm">Calculando indicadores del curso...</div>
            ) : (
              <>
                {/* 1. Matrícula + 4. Horas de Clase */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3">
                    <div className="text-[10px] uppercase text-slate-400">Total Matrícula</div>
                    <div className="text-2xl font-black font-mono text-white mt-0.5">
                      {courseModalData.enrollment.total}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-900/80 border border-sky-400/35 p-3">
                    <div className="text-[10px] uppercase text-sky-300">Varones</div>
                    <div className="text-2xl font-black font-mono text-sky-300 mt-0.5">
                      {courseModalData.enrollment.varones}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-900/80 border border-pink-400/35 p-3">
                    <div className="text-[10px] uppercase text-pink-300">Mujeres</div>
                    <div className="text-2xl font-black font-mono text-pink-300 mt-0.5">
                      {courseModalData.enrollment.mujeres}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-900/80 border border-fuchsia-400/40 p-3">
                    <div className="text-[10px] uppercase text-fuchsia-300">Con PPI</div>
                    <div className="text-2xl font-black font-mono text-fuchsia-300 mt-0.5">
                      {courseModalData.enrollment.ppiCount}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-900/80 border border-emerald-400/35 p-3">
                    <div className="text-[10px] uppercase text-emerald-300">Horas Dictadas</div>
                    <div className="text-2xl font-black font-mono text-emerald-300 mt-0.5">
                      {courseModalData.classHours.withClass}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-900/80 border border-rose-400/35 p-3">
                    <div className="text-[10px] uppercase text-rose-300">Horas Sin Clase</div>
                    <div className="text-2xl font-black font-mono text-rose-300 mt-0.5">
                      {courseModalData.classHours.withoutClass}
                    </div>
                  </div>
                </div>

                {/* 2. Mayor Ausentismo + 3. Rendimiento Académico */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
                    <div className="px-3.5 py-2.5 bg-slate-900 border-b border-slate-800 text-xs font-bold text-rose-200 uppercase">
                      Estudiantes con Mayor Cantidad de Inasistencias
                    </div>
                    <div className="max-h-60 overflow-y-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-950/60 text-slate-400 text-[10px] uppercase">
                          <tr>
                            <th className="text-left px-3 py-1.5">Estudiante</th>
                            <th className="text-center px-2 py-1.5">Faltas</th>
                            <th className="text-center px-2 py-1.5">JUST</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {courseModalData.topAbsentStudents.map((st: any) => (
                            <tr key={st.studentId}>
                              <td className="px-3 py-1.5 font-semibold text-white">
                                {st.fullName}{" "}
                                {st.hasInclusionProject && (
                                  <span className="ml-1 px-1.5 py-0.5 rounded bg-fuchsia-500/25 text-fuchsia-200 text-[9px] font-bold">
                                    PPI
                                  </span>
                                )}
                              </td>
                              <td className="px-2 py-1.5 text-center font-mono font-bold text-rose-300">
                                {st.absences}
                              </td>
                              <td className="px-2 py-1.5 text-center font-mono text-cyan-300">{st.justified}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
                    <div className="px-3.5 py-2.5 bg-slate-900 border-b border-slate-800 text-xs font-bold text-emerald-200 uppercase flex items-center justify-between gap-2">
                      <span>Rendimiento Académico (Aprobadas / Total Cursadas + Mesas)</span>
                      {typeof courseModalData.section?.approvalPct === "number" && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-mono text-[11px]">
                          {courseModalData.section.approvalPct}% Aprobación
                        </span>
                      )}
                    </div>
                    <div className="max-h-60 overflow-y-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-950/60 text-slate-400 text-[10px] uppercase">
                          <tr>
                            <th className="text-left px-3 py-1.5">Estudiante</th>
                            <th className="text-center px-2 py-1.5">Aprobadas / Total</th>
                            <th className="text-center px-2 py-1.5">Mesas</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {courseModalData.academicPerformance.map((st: any) => (
                            <tr key={st.studentId}>
                              <td className="px-3 py-1.5 font-semibold text-white">{st.fullName}</td>
                              <td className="px-2 py-1.5 text-center font-mono font-bold text-emerald-300">
                                {st.approvedSubjects} / {st.totalSubjects}
                              </td>
                              <td className="px-2 py-1.5 text-center font-mono text-amber-300">
                                {st.pendingExamBoards}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* 5. Asistencia Docente + 6. Cumplimiento de Planillas */}
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-slate-900 border-b border-slate-800 text-xs font-bold text-cyan-200 uppercase">
                    Asistencia Docente del Curso y Cumplimiento de Planillas de Calificaciones
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-950/60 text-slate-400 text-[10px] uppercase">
                        <tr>
                          <th className="text-left px-3 py-2">Materia</th>
                          <th className="text-left px-3 py-2">Docente</th>
                          <th className="text-center px-2 py-2">Clases Dictadas</th>
                          <th className="text-center px-2 py-2">Inasistencias Doc.</th>
                          <th className="text-center px-2 py-2">Planilla Cargada</th>
                          <th className="text-center px-2 py-2">Cumplimiento</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {courseModalData.teachersAndCompliance.map((t: any) => (
                          <tr key={t.courseSubjectId}>
                            <td className="px-3 py-2 font-semibold text-white">{t.subjectName}</td>
                            <td className="px-3 py-2 text-slate-200">{t.teacherName}</td>
                            <td className="px-2 py-2 text-center font-mono text-emerald-300">{t.classesGiven}</td>
                            <td className="px-2 py-2 text-center font-mono text-rose-300">{t.teacherAbsences}</td>
                            <td className="px-2 py-2 text-center font-mono">
                              {t.gradedStudents}/{t.totalStudents} ({t.completionPct}%)
                            </td>
                            <td className="px-2 py-2 text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  t.completedOnTime
                                    ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                                    : "bg-amber-500/20 border-amber-400/50 text-amber-200"
                                }`}
                              >
                                {t.completedOnTime ? "En tiempo y forma" : "Pendiente"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
