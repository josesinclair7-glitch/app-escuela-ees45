"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import RoleQuickActions from "@/components/RoleQuickActions";
import { INSTITUTIONAL_WHATSAPP } from "@/lib/themes";

export default function FamiliasPage() {
  const [data, setData] = useState<any>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sections, setSections] = useState<any[]>([]);

  // Rol Familia — aceptación obligatoria por única vez de los AIC EES45
  const [aicDownloaded, setAicDownloaded] = useState(false);
  const [acceptingAic, setAcceptingAic] = useState(false);

  // Administración de Familias (Conducción, Preceptores y EOE) — Tabla organizada por curso
  const [selectedCourseFilter, setSelectedCourseFilter] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({ responsibleName: "", email: "" });
  const [savingRow, setSavingRow] = useState(false);

  const [annForm, setAnnForm] = useState({
    title: "",
    body: "",
    targetType: "estudiante",
    sectionId: "",
    studentId: "",
    shift: "MAÑANA",
  });
  // Fase 6 Módulo 7: Filtro obligatorio Curso -> Estudiante para comunicados individuales
  const [annCourseFilter, setAnnCourseFilter] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    setLoadError(null);
    try {
      const res = await fetch("/api/families", { cache: "no-store" });
      if (res.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        setLoadError(errJson?.error || `No tiene acceso o ocurrió un error (${res.status}).`);
        return;
      }
      const d = await res.json();
      setData(d);
      if (d.role === "docente") {
        setAnnForm((p) => ({
          ...p,
          targetType: "estudiante",
        }));
      } else if (d.role !== "familia") {
        const secRes = await fetch("/api/sections", { cache: "no-store" });
        if (secRes.ok) {
          const secd = await secRes.json();
          setSections(secd.sections ?? []);
          if (secd.sections?.[0]?.id) {
            setAnnForm((p) => ({
              ...p,
              sectionId: p.sectionId || secd.sections[0].id,
              targetType: d.role === "conduccion" ? p.targetType : "estudiante",
            }));
          }
        }
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Error de conexión al cargar el módulo de familias.");
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleAcceptAic() {
    if (!aicDownloaded) return;
    setAcceptingAic(true);
    const res = await fetch("/api/families", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ acceptAic: true }),
    });
    setAcceptingAic(false);
    if (res.ok) {
      await load();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("gei:aic-accepted"));
      }
    }
  }

  async function handleSaveFamilyRow(studentId: string) {
    if (!editDraft.responsibleName.trim()) {
      setMsg("Ingrese el nombre y apellido del adulto responsable.");
      return;
    }
    setSavingRow(true);
    setMsg(null);
    const res = await fetch("/api/families", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "upsert_student_family",
        studentId,
        responsibleName: editDraft.responsibleName.trim(),
        email: editDraft.email.trim(),
      }),
    });
    const d = await res.json();
    setSavingRow(false);
    if (!res.ok) {
      setMsg(`Error: ${d.error}`);
      return;
    }
    setEditingStudentId(null);
    setMsg("Responsable y correo electrónico familiar actualizados correctamente.");
    load();
  }

  async function handleSendAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    const targetRef =
      annForm.targetType === "estudiante"
        ? { studentId: annForm.studentId }
        : annForm.targetType === "seccion"
          ? { sectionId: annForm.sectionId }
          : annForm.targetType === "turno"
            ? { shift: annForm.shift }
            : null;
    if (annForm.targetType === "estudiante" && !annForm.studentId) {
      setMsg("Seleccione el estudiante cuya familia recibirá el comunicado.");
      return;
    }
    const res = await fetch("/api/families", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "announcement",
        title: annForm.title,
        body: annForm.body,
        targetType: annForm.targetType,
        targetRef,
      }),
    });
    const d = await res.json();
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setMsg(
        annForm.targetType === "estudiante"
          ? `Comunicado individual registrado y enviado a la familia del estudiante (${d.recipientsCount} cuenta/s notificada/s).`
          : `Comunicado enviado a ${d.recipientsCount} cuenta(s) familiar(es) vinculada(s).`,
      );
      setAnnForm((p) => ({ ...p, title: "", body: "" }));
      load();
    }
  }

  async function markRead(recipientId: string) {
    await fetch("/api/families", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipientId }),
    });
    load();
  }

  const groupedTableByCourse = useMemo(() => {
    const rows: any[] = data?.tableRows ?? [];
    const groups = new Map<string, { courseLabel: string; shift: string; items: any[] }>();
    for (const r of rows) {
      if (selectedCourseFilter && r.courseLabel !== selectedCourseFilter) continue;
      if (searchQ) {
        const hay = `${r.studentName} ${r.dni} ${r.legajo} ${r.responsibleName} ${r.email}`.toLowerCase();
        if (!hay.includes(searchQ.toLowerCase())) continue;
      }
      if (!groups.has(r.courseLabel)) {
        groups.set(r.courseLabel, { courseLabel: r.courseLabel, shift: r.shift, items: [] });
      }
      groups.get(r.courseLabel)!.items.push(r);
    }
    return [...groups.values()];
  }, [data?.tableRows, selectedCourseFilter, searchQ]);

  const courseOptions = useMemo(() => {
    const set = new Set<string>((data?.tableRows ?? []).map((r: any) => r.courseLabel));
    return [...set];
  }, [data?.tableRows]);

  if (loadError) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center space-y-4">
        <p className="text-sm text-rose-300 font-semibold">{loadError}</p>
        <button
          type="button"
          onClick={() => load()}
          className="min-h-[40px] px-4 rounded-xl bg-sky-400 text-slate-950 font-bold text-sm cursor-pointer"
        >
          Reintentar
        </button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">
        Cargando módulo de familias...
      </div>
    );
  }

  /* ─────────────────── ROL FAMILIAS (FASE 2 PUNTO 9) ─────────────────── */
  if (data.role === "familia") {
    // Punto 9a: Pantalla obligatoria por única vez de Acuerdos Institucionales de Convivencia (AIC)
    if (!data.aicAccepted) {
      return (
        <div className="max-w-2xl mx-auto py-6">
          <div className="glass-panel rounded-3xl p-6 md:p-8 space-y-6 border border-sky-400/50 shadow-2xl">
            <div className="flex items-center gap-4">
              <img
                src="/escudo-ees45.jpeg"
                alt="Escudo E.E.S. N° 45"
                className="w-16 h-20 object-contain rounded-xl bg-slate-950 p-1 border border-sky-400/40 shrink-0"
              />
              <div>
                <span className="text-xs font-mono uppercase text-sky-300">PASO OBLIGATORIO DE BIENVENIDA</span>
                <h1 className="text-xl md:text-2xl font-bold text-white">
                  Acuerdos Institucionales de Convivencia (AIC)
                </h1>
                <p className="text-xs md:text-sm text-slate-300">
                  Escuela de Educación Secundaria N° 45 — Almirante Brown
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-900/80 border border-slate-700 p-4 space-y-2 text-sm text-slate-200 leading-relaxed">
              <p>
                Antes de ingresar por primera vez al <strong>Portal de Familias</strong>, es requisito obligatorio descargar,
                leer y prestar conformidad con los <strong>Acuerdos Institucionales de Convivencia (AIC)</strong> vigentes
                de la E.E.S. N° 45.
              </p>
              <p className="text-xs text-slate-400">
                Esta confirmación se solicita por única vez y quedará registrada en su cuenta familiar.
              </p>
            </div>

            <div className="space-y-3">
              <a
                href="/AIC_EES45.pdf"
                download="AIC EES45.pdf"
                onClick={() => setAicDownloaded(true)}
                className="w-full min-h-[48px] px-5 rounded-2xl bg-sky-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-[0_0_18px_rgba(56,189,248,0.35)]"
              >
                <span className="material-symbols-outlined text-[20px]">download</span>
                <span>1. Descargar archivo PDF &ldquo;AIC EES45&rdquo;</span>
              </a>

              <button
                type="button"
                disabled={!aicDownloaded || acceptingAic}
                onClick={handleAcceptAic}
                className="w-full min-h-[50px] px-5 rounded-2xl bg-emerald-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition"
              >
                <span className="material-symbols-outlined text-[20px]">verified</span>
                <span>
                  {acceptingAic
                    ? "Registrando aceptación..."
                    : "2. Estoy de acuerdo con los AIC de la EES 45"}
                </span>
              </button>

              {!aicDownloaded && (
                <p className="text-center text-xs text-amber-300">
                  Primero descargue el documento PDF <strong>AIC EES45</strong> para habilitar el botón de confirmación.
                </p>
              )}
            </div>
          </div>
        </div>
      );
    }

    const attAll: any[] = data.recentAttendance ?? [];
    const boletinesMap: Record<string, any> = data.boletinesByStudent ?? {};
    const teachersAll: any[] = data.courseTeachers ?? [];
    const activitiesAll: any[] = data.teacherActivities ?? [];

    return (
      <div className="space-y-6">
        <div className="glass-panel rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-sky-400/30">
          <div className="flex items-center gap-3.5">
            <img
              src="/escudo-ees45.jpeg"
              alt="Escudo E.E.S. N° 45"
              className="w-14 h-16 object-contain rounded-xl bg-slate-950/80 p-1 border border-sky-400/40 shrink-0"
            />
            <div>
              <h1 className="text-xl md:text-2xl font-bold">Portal de Familias — E.E.S. N° 45</h1>
              <p className="text-xs md:text-sm text-slate-400">
                Asistencia, boletines, actividades, comunicados, horarios, biblioteca y calendario escolar.
              </p>
            </div>
          </div>
          <a
            href={INSTITUTIONAL_WHATSAPP.url}
            target="_blank"
            rel="noreferrer"
            className="min-h-[44px] px-4 rounded-xl bg-emerald-500 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-[0_0_18px_rgba(16,185,129,0.35)] shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]">chat</span>
            <span>WhatsApp Escuela: {INSTITUTIONAL_WHATSAPP.display}</span>
          </a>
        </div>

        <RoleQuickActions role="familia" />

        <div className="space-y-5">
          {(data.students ?? []).map((s: any) => {
            const stuAttCycle = attAll.filter((a) => a.studentId === s.studentId);
            const countPresentes = stuAttCycle.filter((a) => a.status === "presente").length;
            const countTardes = stuAttCycle.filter((a) => a.status === "tarde").length;
            const countAusentes = stuAttCycle.filter((a) => a.status === "ausente").length;
            const stuBoletin = boletinesMap[s.studentId] ?? null;
            const boletinRows: any[] = stuBoletin?.rows ?? [];
            const examRows: any[] = stuBoletin?.examRows ?? [];
            const subjects = teachersAll.filter((t) => t.sectionId === s.sectionId);
            const stuActivities = activitiesAll.filter(
              (act) =>
                (act.targetType === "curso" && act.sectionId === s.sectionId) ||
                (act.targetType === "estudiante" && act.studentId === s.studentId),
            );

            return (
              <div key={s.studentId} className="glass-panel rounded-2xl p-5 space-y-4 border-sky-400/30">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-lg">
                      {s.lastName}, {s.firstName}
                    </p>
                    <p className="text-xs font-mono text-sky-300">
                      {s.yearLevel ? `${s.yearLevel}° ${s.divisionLetter} (Turno ${s.shift})` : "Curso sin asignar"} · DNI{" "}
                      {s.dni}
                    </p>
                  </div>
                  <a
                    href={`/api/reports?type=boletin&studentId=${s.studentId}`}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-sky-400 text-slate-950 font-bold text-xs"
                  >
                    <span className="material-symbols-outlined text-[18px]">download</span>
                    <span>Descargar Boletín Integral PDF</span>
                  </a>
                </div>

                {/* Fase 4 Punto 1b: Historial completo en Asistencia Registrada de todo el ciclo lectivo */}
                <details open className="rounded-xl bg-slate-900/70 border border-slate-800 p-3.5 group">
                  <summary className="flex flex-wrap items-center justify-between gap-2 cursor-pointer list-none">
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-[18px] text-sky-300">event_available</span>
                      <h3 className="text-xs font-bold uppercase text-slate-200">
                        Asistencia Registrada — Ciclo Lectivo {data.activeCycleYear ?? 2026} Completo
                      </h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                      <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                        Total: {stuAttCycle.length} registros
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                        Presentes: {countPresentes}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300">
                        Tardes: {countTardes}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300">
                        Ausentes: {countAusentes}
                      </span>
                    </div>
                  </summary>

                  <div className="mt-3">
                    {stuAttCycle.length > 0 ? (
                      <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                        {stuAttCycle.map((a: any) => (
                          <div
                            key={a.id}
                            className="flex items-center justify-between rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-2 text-xs"
                          >
                            <span className="font-mono text-slate-200">{a.date}</span>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase border ${
                                a.status === "ausente"
                                  ? "bg-rose-500/15 border-rose-500/40 text-rose-200"
                                  : a.status === "tarde"
                                    ? "bg-amber-500/15 border-amber-500/40 text-amber-200"
                                    : "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
                              }`}
                            >
                              {a.status.replace("_", " ")}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400">Sin registros de asistencia cargados en el ciclo lectivo.</p>
                    )}
                  </div>
                </details>

                {/* Fase 4 Punto 1c: Boletín Integral en un solo lugar (materias que cursa, recursa y mesas examinadoras) */}
                {stuBoletin && (
                  <details open className="rounded-xl bg-slate-900/70 border border-sky-500/30 p-3.5 space-y-3">
                    <summary className="flex flex-wrap items-center justify-between gap-2 cursor-pointer list-none">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-[18px] text-sky-300">grading</span>
                        <h3 className="text-xs font-bold uppercase text-sky-200">
                          Boletín Integral de Calificaciones (Cursada Regular, Recursadas y Mesas Examinadoras)
                        </h3>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400">
                        {boletinRows.length} materias en cursada/recursada · {examRows.length} en mesas
                      </span>
                    </summary>

                    <div className="mt-3 space-y-3">
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs border-collapse">
                          <thead className="bg-slate-950/90 text-slate-300">
                            <tr>
                              <th className="border border-slate-800 px-2.5 py-2 text-left">Materia</th>
                              <th className="border border-slate-800 px-2 py-2 text-center">Condición</th>
                              <th className="border border-slate-800 px-2 py-2 text-center">1°C Val.</th>
                              <th className="border border-slate-800 px-2 py-2 text-center">1°C Cierre</th>
                              <th className="border border-slate-800 px-2 py-2 text-center">2°C Val.</th>
                              <th className="border border-slate-800 px-2 py-2 text-center">2°C Cierre</th>
                              <th className="border border-slate-800 px-2 py-2 text-center">Int. Dic</th>
                              <th className="border border-slate-800 px-2 py-2 text-center">Int. Feb</th>
                              <th className="border border-slate-800 px-2 py-2 text-center">Final</th>
                            </tr>
                          </thead>
                          <tbody>
                            {boletinRows.map((r: any) => (
                              <tr key={r.courseSubjectId} className="hover:bg-slate-800/40">
                                <td className="border border-slate-800 px-2.5 py-1.5 font-semibold text-white">
                                  {r.subjectName}
                                </td>
                                <td className="border border-slate-800 px-2 py-1.5 text-center">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                                      r.cursadaCondition === "RECURSA"
                                        ? "bg-amber-500/20 text-amber-300 border-amber-400/50"
                                        : r.cursadaCondition === "CURSA POR 1RA VEZ"
                                          ? "bg-violet-500/20 text-violet-200 border-violet-400/50"
                                          : "bg-emerald-500/15 text-emerald-300 border-emerald-400/40"
                                    }`}
                                  >
                                    {r.cursadaCondition ?? "CURSA"}
                                  </span>
                                </td>
                                <td className="border border-slate-800 px-2 py-1.5 text-center text-cyan-300 font-semibold">
                                  {r.c1Prelim ?? "—"}
                                </td>
                                <td className="border border-slate-800 px-2 py-1.5 text-center font-mono font-bold">
                                  {r.c1Close ?? "—"}
                                </td>
                                <td className="border border-slate-800 px-2 py-1.5 text-center text-cyan-300 font-semibold">
                                  {r.c2Prelim ?? "—"}
                                </td>
                                <td className="border border-slate-800 px-2 py-1.5 text-center font-mono font-bold">
                                  {r.c2Close ?? "—"}
                                </td>
                                <td className="border border-slate-800 px-2 py-1.5 text-center font-mono">
                                  {r.intensifDic ?? "—"}
                                </td>
                                <td className="border border-slate-800 px-2 py-1.5 text-center font-mono">
                                  {r.intensifFeb ?? "—"}
                                </td>
                                <td className="border border-slate-800 px-2 py-1.5 text-center font-mono font-bold text-emerald-300">
                                  {r.finalGrade ?? "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="space-y-1.5 pt-1 border-t border-slate-800">
                        <p className="text-[11px] font-bold uppercase text-amber-300">
                          Mesas Examinadoras y Materias Pendientes de Acreditación
                        </p>
                        {examRows.length === 0 ? (
                          <p className="text-xs text-slate-400">
                            No registra inscripciones en mesas examinadoras ni materias pendientes de ciclos previos.
                          </p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs border-collapse">
                              <thead className="bg-slate-950/90 text-slate-300">
                                <tr>
                                  <th className="border border-slate-800 px-2.5 py-1.5 text-left">Materia</th>
                                  <th className="border border-slate-800 px-2 py-1.5 text-center">Año</th>
                                  <th className="border border-slate-800 px-2 py-1.5 text-center">Período / Mesa</th>
                                  <th className="border border-slate-800 px-2 py-1.5 text-center">Agosto</th>
                                  <th className="border border-slate-800 px-2 py-1.5 text-center">Diciembre</th>
                                  <th className="border border-slate-800 px-2 py-1.5 text-center">Febrero</th>
                                  <th className="border border-slate-800 px-2 py-1.5 text-center">Final</th>
                                  <th className="border border-slate-800 px-2 py-1.5 text-center">Estado</th>
                                </tr>
                              </thead>
                              <tbody>
                                {examRows.map((er: any) => (
                                  <tr key={er.id} className="hover:bg-slate-800/40">
                                    <td className="border border-slate-800 px-2.5 py-1.5 font-semibold text-white">
                                      {er.subjectName}
                                    </td>
                                    <td className="border border-slate-800 px-2 py-1.5 text-center font-mono">
                                      {er.yearLevel}°
                                    </td>
                                    <td className="border border-slate-800 px-2 py-1.5 text-center font-mono text-[11px] text-amber-200">
                                      {Array.isArray(er.periods) ? er.periods.join(" / ") : "MESA"}
                                    </td>
                                    <td className="border border-slate-800 px-2 py-1.5 text-center font-mono font-bold">
                                      {er.agostoGrade ?? "—"}
                                    </td>
                                    <td className="border border-slate-800 px-2 py-1.5 text-center font-mono font-bold">
                                      {er.diciembreGrade ?? "—"}
                                    </td>
                                    <td className="border border-slate-800 px-2 py-1.5 text-center font-mono font-bold">
                                      {er.febreroGrade ?? "—"}
                                    </td>
                                    <td className="border border-slate-800 px-2 py-1.5 text-center font-mono font-bold text-emerald-300">
                                      {er.finalGrade ?? "—"}
                                    </td>
                                    <td className="border border-slate-800 px-2 py-1.5 text-center text-[11px] font-bold">
                                      {er.condition}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  </details>
                )}

                {/* Actividades enviadas por docentes */}
                {stuActivities.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase text-violet-300">
                      Actividades y Materiales Enviados por Docentes
                    </h3>
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                      {stuActivities.map((act: any) => (
                        <div
                          key={act.id}
                          className="rounded-xl bg-slate-900/70 border border-violet-500/30 px-3.5 py-2.5 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-violet-200">{act.subjectName}</span>
                            <span className="text-[10px] font-mono text-slate-400">
                              {new Date(act.createdAt).toLocaleDateString("es-AR")}
                            </span>
                          </div>
                          <p className="font-semibold text-white">{act.title}</p>
                          {act.description && <p className="text-slate-300">{act.description}</p>}
                          {act.filename && (
                            <a
                              href={`/api/teacher-activities/${act.id}/download`}
                              className="inline-flex items-center gap-1 text-sky-300 underline font-medium"
                            >
                              <span className="material-symbols-outlined text-[15px]">download</span>
                              <span>Descargar {act.filename}</span>
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Horarios y Docentes */}
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase text-slate-300">
                    Materias, Docentes y Horarios del Curso ({s.yearLevel}° {s.divisionLetter})
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {subjects.map((sub: any) => {
                      const sched =
                        Array.isArray(sub.schedule) && sub.schedule.length > 0
                          ? sub.schedule
                              .map((h: any) => `${h.dia} ${h.horario ?? `${h.desde ?? ""}-${h.hasta ?? ""}`}`)
                              .join(" · ")
                          : sub.weeklyModules
                            ? `${sub.weeklyModules} módulos semanales`
                            : "Horario institucional";
                      return (
                        <div
                          key={`${sub.courseSubjectId}-${sub.teacherLastName ?? ""}`}
                          className="rounded-xl bg-slate-900/65 border border-slate-800 px-3 py-2 text-xs"
                        >
                          <p className="font-bold text-slate-100">{sub.subjectName}</p>
                          <p className="text-sky-300">
                            Docente:{" "}
                            {sub.teacherLastName
                              ? `${sub.teacherLastName}, ${sub.teacherFirstName ?? ""}`
                              : "Sin designar"}
                          </p>
                          <p className="text-slate-400 font-mono text-[11px] mt-0.5">{sched}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Comunicados */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <h2 className="text-base font-bold">Comunicados Institucionales</h2>
          {(data.announcements ?? []).length === 0 ? (
            <p className="text-sm text-slate-400">No hay comunicados recientes.</p>
          ) : (
            data.announcements.map((a: any) => (
              <div key={a.recipientId} className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-sm">{a.title}</p>
                  {a.readAt ? (
                    <span className="text-[11px] text-emerald-300 font-mono">Leído</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => markRead(a.recipientId)}
                      className="text-xs px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-300 cursor-pointer"
                    >
                      Marcar leído
                    </button>
                  )}
                </div>
                <p className="text-sm text-slate-300">{a.body}</p>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  /* ───── ADMINISTRACIÓN DE FAMILIAS Y COMUNICACIONES (CONDUCCIÓN, PRECEPTORES Y EOE) ───── */
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Administración de Familias y Comunicaciones</h1>
        <p className="text-sm text-slate-400">
          Vinculación y edición de cuentas familiares organizada por curso (habilitado para Conducción, Preceptoría y EOE).
        </p>
      </div>

      {msg && (
        <div className="rounded-xl bg-cyan-950/60 border border-cyan-400/40 px-4 py-3 text-sm text-cyan-100 flex items-center justify-between">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-xs underline cursor-pointer">
            Cerrar
          </button>
        </div>
      )}

      {/* Emitir Comunicado Institucional (todos los roles institucionales pueden enviar a la familia de un estudiante puntual) */}
      <form onSubmit={handleSendAnnouncement} className="glass-panel rounded-2xl p-5 space-y-3">
        <h2 className="text-base font-bold">
          {data.role === "docente"
            ? "Enviar Comunicado Individual a la Familia de un Estudiante"
            : "Emitir Comunicado Institucional o Individual a Familias"}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            required
            placeholder="Asunto / Título del comunicado *"
            value={annForm.title}
            onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
            className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
          />
          <select
            value={annForm.targetType}
            disabled={data.role === "docente"}
            onChange={(e) => setAnnForm({ ...annForm, targetType: e.target.value })}
            className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm disabled:opacity-80"
          >
            <option value="estudiante">Familia de un estudiante puntual</option>
            {data.role !== "docente" && <option value="seccion">Por sección / curso</option>}
            {data.role !== "docente" && <option value="turno">Por turno</option>}
            {data.role === "conduccion" && <option value="todas">Todas las familias</option>}
          </select>
          {annForm.targetType === "estudiante" && (
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                required
                value={annCourseFilter}
                onChange={(e) => {
                  setAnnCourseFilter(e.target.value);
                  setAnnForm((p) => ({ ...p, studentId: "" }));
                }}
                className="min-h-[40px] rounded-xl bg-slate-900 border border-cyan-400/50 px-3 text-sm sm:w-44"
              >
                <option value="">1. Elegir Curso *</option>
                {courseOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                required
                disabled={!annCourseFilter}
                value={annForm.studentId}
                onChange={(e) => setAnnForm({ ...annForm, studentId: e.target.value })}
                className="flex-1 min-h-[40px] rounded-xl bg-slate-900 border border-sky-400/50 px-3 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <option value="">
                  {annCourseFilter ? "2. Seleccionar estudiante..." : "Primero seleccione un curso"}
                </option>
                {annCourseFilter &&
                  (data.tableRows ?? [])
                    .filter((st: any) => st.courseLabel === annCourseFilter)
                    .map((st: any) => (
                      <option key={st.studentId} value={st.studentId}>
                        {st.studentName} ({st.legajo})
                      </option>
                    ))}
              </select>
            </div>
          )}
          {annForm.targetType === "seccion" && (
            <select
              value={annForm.sectionId}
              onChange={(e) => setAnnForm({ ...annForm, sectionId: e.target.value })}
              className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
            >
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.yearLevel}° {s.divisionLetter} ({s.shift})
                </option>
              ))}
            </select>
          )}
          {annForm.targetType === "turno" && (
            <select
              value={annForm.shift}
              onChange={(e) => setAnnForm({ ...annForm, shift: e.target.value })}
              className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
            >
              <option value="MAÑANA">Turno Mañana</option>
              <option value="TARDE">Turno Tarde</option>
            </select>
          )}
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <textarea
            required
            rows={2}
            placeholder="Contenido del comunicado..."
            value={annForm.body}
            onChange={(e) => setAnnForm({ ...annForm, body: e.target.value })}
            className="flex-1 rounded-xl bg-slate-900 border border-slate-700 p-3 text-sm"
          />
          <button
            type="submit"
            className="min-h-[42px] px-5 rounded-xl bg-sky-400 text-slate-950 font-bold text-sm cursor-pointer self-end"
          >
            Enviar Comunicado
          </button>
        </div>
      </form>

      {/* Fase 2 Punto 8a: Tabla administrativa de vinculación familiar (oculta para Docentes por privacidad) */}
      {data.role !== "docente" && (
      <div className="space-y-4">
        <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase text-slate-300 mr-1">Vincular Cuenta Familiar por Curso:</span>
            <button
              type="button"
              onClick={() => setSelectedCourseFilter("")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                selectedCourseFilter === ""
                  ? "bg-cyan-400 text-slate-950 border-cyan-300"
                  : "bg-slate-900 border-slate-700 text-slate-300"
              }`}
            >
              Todos los Cursos
            </button>
            {courseOptions.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setSelectedCourseFilter(c)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  selectedCourseFilter === c
                    ? "bg-cyan-400 text-slate-950 border-cyan-300"
                    : "bg-slate-900 border-slate-700 text-slate-300 hover:border-cyan-400/50"
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <input
            type="search"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Buscar estudiante, responsable o correo..."
            className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs min-w-[230px]"
          />
        </div>

        {groupedTableByCourse.map((grp) => (
          <div key={grp.courseLabel} className="glass-panel rounded-2xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-900/85 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-bold text-sm">
                  Curso {grp.courseLabel}
                </span>
                <span className="text-xs font-mono text-slate-400">Turno {grp.shift}</span>
              </div>
              <span className="text-xs font-mono text-slate-300">{grp.items.length} estudiantes</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-900/60 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="text-left px-4 py-3">Estudiante</th>
                    <th className="text-left px-4 py-3">Nombre y Apellido del Responsable</th>
                    <th className="text-left px-4 py-3">Correo Electrónico</th>
                    <th className="text-right px-4 py-3">Acción (Corregir / Editar)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {grp.items.map((row: any) => {
                    const isEditing = editingStudentId === row.studentId;
                    return (
                      <tr key={row.studentId} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-white">{row.studentName}</div>
                          <div className="text-xs font-mono text-slate-400">
                            {row.legajo} · DNI {row.dni}
                          </div>
                        </td>

                        <td className="px-4 py-2.5">
                          {isEditing ? (
                            <input
                              value={editDraft.responsibleName}
                              onChange={(e) => setEditDraft((p) => ({ ...p, responsibleName: e.target.value }))}
                              placeholder="Nombre y apellido del responsable *"
                              className="w-full min-h-[36px] rounded-lg bg-slate-950 border border-cyan-400/60 px-2.5 text-xs"
                            />
                          ) : (
                            <span className={row.responsibleName ? "text-slate-100" : "text-slate-500 italic"}>
                              {row.responsibleName || "Sin responsable cargado"}
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-2.5">
                          {isEditing ? (
                            <input
                              type="email"
                              value={editDraft.email}
                              onChange={(e) => setEditDraft((p) => ({ ...p, email: e.target.value }))}
                              placeholder="correo.familiar@gmail.com"
                              className="w-full min-h-[36px] rounded-lg bg-slate-950 border border-cyan-400/60 px-2.5 text-xs font-mono"
                            />
                          ) : row.email ? (
                            <span className="font-mono text-xs text-cyan-300">{row.email}</span>
                          ) : (
                            <span className="text-xs text-slate-500 italic">Sin correo vinculado</span>
                          )}
                        </td>

                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={savingRow}
                                onClick={() => handleSaveFamilyRow(row.studentId)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                              >
                                Guardar
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingStudentId(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStudentId(row.studentId);
                                setEditDraft({
                                  responsibleName: row.responsibleName ?? "",
                                  email: row.email ?? "",
                                });
                              }}
                              className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-xs font-semibold cursor-pointer hover:bg-cyan-500/30"
                            >
                              Corregir / Editar
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
      )}

      {data.role === "docente" && (
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <h2 className="text-base font-bold">Comunicados Individuales Enviados ({(data.announcements ?? []).length})</h2>
          {(data.announcements ?? []).length === 0 ? (
            <p className="text-xs text-slate-400">
              Todavía no enviaste comunicados individuales a familias de tus estudiantes.
            </p>
          ) : (
            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {(data.announcements ?? []).map((a: any) => (
                <div key={a.id} className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm">{a.title}</span>
                    <span className="text-[11px] font-mono text-slate-400">
                      {new Date(a.createdAt).toLocaleString("es-AR")}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 mt-1 whitespace-pre-wrap">{a.body}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
