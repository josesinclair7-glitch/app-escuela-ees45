"use client";

import { useEffect, useMemo, useState } from "react";
import {
  exactAverageNoRounding,
  formatLibroMatrizGrade,
  formatLibroMatrizFecha,
} from "@/lib/grade-math";
import { getOfficialSubjectsForYear, normalizeSubjectKey } from "@/lib/subject-order";

const MONTHS = ["DIC", "FEB", "AGO", "MAR", "ABR", "MAY", "JUN", "JUL", "SEP", "OCT", "NOV"];
const YEAR_LABELS: Record<number, string> = {
  1: "PRIMER AÑO",
  2: "SEGUNDO AÑO",
  3: "TERCER AÑO",
  4: "CUARTO AÑO",
  5: "QUINTO AÑO",
  6: "SEXTO AÑO",
};

interface PendingConfirmAction {
  title: string;
  description: string;
  onConfirm: () => Promise<void>;
}

export default function LibroMatrizPage() {
  const [forbidden, setForbidden] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [canEditFolio, setCanEditFolio] = useState(false);
  const [canEditHistorical, setCanEditHistorical] = useState(false);
  const [canDownloadPdf, setCanDownloadPdf] = useState(false);
  const [role, setRole] = useState("");

  const [students, setStudents] = useState<any[]>([]);
  const [sections, setSections] = useState<any[]>([]);
  const [sectionFilter, setSectionFilter] = useState("");
  const [q, setQ] = useState("");

  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [detail, setDetail] = useState<{
    student: any;
    folio: any;
    entries: any[];
    planCountsByYear: Record<number, number>;
    currentYearLevel?: number;
    owedPriorSubjects?: Array<{ subjectId: string; yearLevel: number; subjectName: string }>;
  } | null>(null);
  const [folioDraft, setFolioDraft] = useState<any>({});
  const [studentEmailDraft, setStudentEmailDraft] = useState("");
  const [savingEmail, setSavingEmail] = useState(false);

  // Alta / edición de materia en Libro Matriz
  const [entryForm, setEntryForm] = useState({
    id: "",
    yearLevel: 1,
    subjectName: "",
    finalGrade: "7",
    condition: "Regular",
    actaCode: "",
    approvalMonth: "DIC",
    approvalYear: new Date().getFullYear(),
    establishment: "EN ESTE ESTABLECIMIENTO",
  });
  const [showEntryModal, setShowEntryModal] = useState(false);

  // Modal obligatorio de confirmación de seguridad (Conducción)
  const [confirmModal, setConfirmModal] = useState<PendingConfirmAction | null>(null);
  const [busyConfirm, setBusyConfirm] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function loadList() {
    const params = new URLSearchParams();
    if (sectionFilter) params.set("sectionId", sectionFilter);
    if (q) params.set("q", q);
    const res = await fetch(`/api/libro-matriz?${params.toString()}`, { cache: "no-store" });
    if (res.status === 403) {
      setForbidden(true);
      return;
    }
    if (!res.ok) return;
    const d = await res.json();
    setStudents(d.students ?? []);
    setSections(d.sections ?? []);
    setRole(d.role ?? "");
    setCanEdit(Boolean(d.canEdit));
    setCanEditFolio(Boolean(d.canEditFolio ?? d.canEdit));
    setCanEditHistorical(Boolean(d.canEditHistorical ?? d.canEdit));
    setCanDownloadPdf(Boolean(d.canDownloadPdf));
  }

  async function loadStudentFolio(studentId: string) {
    setSelectedStudentId(studentId);
    const res = await fetch(`/api/libro-matriz?studentId=${studentId}`, { cache: "no-store" });
    if (!res.ok) return;
    const d = await res.json();
    setDetail({
      student: d.student,
      folio: d.folio,
      entries: d.entries ?? [],
      planCountsByYear: d.planCountsByYear ?? {},
      currentYearLevel: d.currentYearLevel ?? 6,
      owedPriorSubjects: d.owedPriorSubjects ?? [],
    });
    setStudentEmailDraft(d.student?.email ?? "");
    setFolioDraft({
      bookNumber: d.folio?.bookNumber ?? "I",
      folioNumber: d.folio?.folioNumber ?? "",
      birthPlace: d.folio?.birthPlace ?? "Longchamps",
      birthProvince: d.folio?.birthProvince ?? "Provincia de Bs. As.",
      titleName: d.folio?.titleName ?? "Bachiller en Ciencias Sociales.",
      jurisdictionalNorm: d.folio?.jurisdictionalNorm ?? "Resolución Conjunta 1650/24",
      observations: d.folio?.observations ?? "",
      issueCity: d.folio?.issueCity ?? "Longchamps",
      issueDate: d.folio?.issueDate ?? new Date().toISOString().slice(0, 10),
    });
  }

  useEffect(() => {
    loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionFilter, q]);

  const entriesByYear = useMemo(() => {
    const map: Record<number, any[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
    for (const e of detail?.entries ?? []) {
      map[e.yearLevel] = map[e.yearLevel] ?? [];
      map[e.yearLevel].push(e);
    }
    return map;
  }, [detail?.entries]);

  async function handleTogglePriorOwed(yearLevel: number, subjectName: string, owed: boolean) {
    if (!canEditHistorical || !selectedStudentId) return;
    const res = await fetch("/api/libro-matriz", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "toggle_owed",
        confirmed: true,
        studentId: selectedStudentId,
        yearLevel,
        subjectName,
        owed,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo actualizar el estado de la materia." });
      return;
    }
    setMsg({
      type: "ok",
      text: owed
        ? `"${subjectName}" (${yearLevel}° Año) marcada como ADEUDA.`
        : `"${subjectName}" (${yearLevel}° Año) restablecida como APROBADA por defecto.`,
    });
    await loadStudentFolio(selectedStudentId);
  }

  function askSaveFolio(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || !selectedStudentId) return;
    setConfirmModal({
      title: "Confirmación de Seguridad — Encabezado de Libro Matriz",
      description: `¿Confirma modificar los datos oficiales (Libro Matriz N° "${folioDraft.bookNumber}", Folio N° "${folioDraft.folioNumber}") de ${detail?.student?.lastName}, ${detail?.student?.firstName}? Estos registros se utilizan para analíticos parciales y títulos.`,
      onConfirm: async () => {
        const res = await fetch("/api/libro-matriz", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "folio",
            confirmed: true,
            studentId: selectedStudentId,
            ...folioDraft,
          }),
        });
        const d = await res.json();
        if (!res.ok) {
          setMsg({ type: "err", text: d.error || "No se pudo guardar el folio." });
          return;
        }
        setMsg({ type: "ok", text: "Datos del Libro y Folio actualizados y registrados en auditoría." });
        await loadStudentFolio(selectedStudentId);
        await loadList();
      },
    });
  }

  function askSaveEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || !selectedStudentId) return;
    setConfirmModal({
      title: "Confirmación de Seguridad — Calificación en Libro Matriz",
      description: `¿Confirma guardar "${entryForm.subjectName.toUpperCase()}" (${entryForm.yearLevel}° Año) con calificación ${formatLibroMatrizGrade(entryForm.finalGrade)}, condición "${entryForm.condition}" y fecha "${formatLibroMatrizFecha(entryForm.approvalMonth, entryForm.approvalYear)}" en el Folio N° ${folioDraft.folioNumber}?`,
      onConfirm: async () => {
        const res = await fetch("/api/libro-matriz", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "entry",
            confirmed: true,
            studentId: selectedStudentId,
            ...entryForm,
          }),
        });
        const d = await res.json();
        if (!res.ok) {
          setMsg({ type: "err", text: d.error || "No se pudo guardar la materia." });
          return;
        }
        setShowEntryModal(false);
        setMsg({ type: "ok", text: "Materia registrada en el Libro Matriz oficial." });
        await loadStudentFolio(selectedStudentId);
        await loadList();
      },
    });
  }

  function askDeleteEntry(entry: any) {
    if (!canEdit) return;
    setConfirmModal({
      title: "Confirmación de Seguridad — Eliminar Materia del Folio",
      description: `¿Confirma quitar "${entry.subjectName}" (${entry.yearLevel}° Año) del Libro Matriz de ${detail?.student?.lastName}, ${detail?.student?.firstName}? Esta acción quedará auditada.`,
      onConfirm: async () => {
        const res = await fetch(`/api/libro-matriz?id=${entry.id}&confirmed=true`, { method: "DELETE" });
        if (!res.ok) {
          const d = await res.json();
          setMsg({ type: "err", text: d.error || "Error al eliminar entrada." });
          return;
        }
        setMsg({ type: "ok", text: "Entrada eliminada del folio (auditado)." });
        await loadStudentFolio(selectedStudentId);
        await loadList();
      },
    });
  }

  if (forbidden) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center border-rose-500/40 space-y-2">
        <span className="material-symbols-outlined text-rose-400 text-4xl">lock</span>
        <h1 className="text-xl font-bold text-rose-300">Acceso Restringido — Libro Matriz</h1>
        <p className="text-sm text-slate-300">
          El módulo de Libro Matriz está habilitado únicamente para Conducción (edición y PDF) y Preceptoría (solo lectura).
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <span className="text-xs font-mono text-cyan-300">DOCUMENTACIÓN OFICIAL — ANALÍTICOS Y TÍTULOS</span>
          <h1 className="text-2xl font-bold">Libro Matriz (E.E.S. N° 45)</h1>
          <p className="text-sm text-slate-400">
            Registro anual automático de materias aprobadas (cursada, intensificaciones y actas de mesas examinadoras) con volcado directo al folio del estudiante.
          </p>
        </div>
        {!canEdit && role && (
          <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs font-bold self-start">
            <span className="material-symbols-outlined text-[18px]">edit_note</span>
            PRECEPTORÍA: LECTURA Y EDICIÓN DE LIBRO / FOLIO
          </span>
        )}
      </div>

      {msg && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border flex items-center justify-between ${
            msg.type === "err"
              ? "bg-rose-950/60 border-rose-400/50 text-rose-100"
              : "bg-emerald-950/60 border-emerald-400/40 text-emerald-100"
          }`}
        >
          <span>{msg.text}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-xs underline cursor-pointer">
            Cerrar
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Buscador obligatorio por Apellido y Nombre o DNI (Fase 6 Módulo 6) */}
        <div className="lg:col-span-4 space-y-3">
          <div className="glass-panel rounded-2xl p-4 space-y-2.5 border border-cyan-400/35">
            <label className="block text-xs font-bold text-cyan-200">
              Buscador de Estudiantes (Apellido y Nombre o DNI)
            </label>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Escriba al menos 2 caracteres (ej. Apellido o DNI)..."
              className="w-full min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs"
            />
            <p className="text-[11px] text-slate-400">
              Por privacidad y rendimiento, el Libro Matriz solo muestra coincidencias cuando realiza una búsqueda.
            </p>
          </div>

          <div className="glass-panel rounded-2xl overflow-hidden max-h-[600px] overflow-y-auto divide-y divide-slate-800/70">
            {q.trim().length < 2 ? (
              <div className="p-6 text-center text-xs text-slate-400 space-y-1">
                <span className="material-symbols-outlined text-3xl text-slate-600">search</span>
                <p>Ingrese Apellido y Nombre o DNI en el buscador superior para localizar un folio.</p>
              </div>
            ) : students.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No se encontraron estudiantes para &quot;{q.trim()}&quot;.
              </div>
            ) : (
              students.map((s) => {
                const active = s.id === selectedStudentId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => loadStudentFolio(s.id)}
                    className={`w-full text-left px-4 py-3 transition cursor-pointer ${
                      active ? "bg-cyan-500/20 border-l-4 border-cyan-400" : "hover:bg-slate-800/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-white truncate">
                        {s.lastName}, {s.firstName}
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-cyan-300 shrink-0">
                        L:{s.bookNumber} · F:{s.folioNumber}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 mt-1">
                      <span>
                        DNI {s.dni} · {s.yearLevel ? `${s.yearLevel}°${s.divisionLetter}` : s.status}
                      </span>
                      <span className="text-emerald-300">{s.entriesCount} mat.</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Vista detallada del folio */}
        <div className="lg:col-span-8 space-y-4">
          {!detail ? (
            <div className="glass-panel rounded-2xl p-10 text-center text-slate-400 text-sm">
              Seleccione un estudiante en el listado izquierdo para consultar su Folio del Libro Matriz (con sincronización automática de materias aprobadas y actas).
            </div>
          ) : (
            <>
              {/* Cabecera del Folio + PDF */}
              <div className="glass-panel rounded-2xl p-5 space-y-4 border border-cyan-400/35">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-white">
                      {detail.student.lastName}, {detail.student.firstName}
                    </h2>
                    <p className="text-xs font-mono text-cyan-300 mt-0.5">
                      DNI {detail.student.dni} · Legajo {detail.student.legajo} · Libro Matriz N°{" "}
                      <strong>{detail.folio.bookNumber}</strong> · Folio N° <strong>{detail.folio.folioNumber}</strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canEditHistorical && (
                      <button
                        type="button"
                        onClick={() => {
                          setEntryForm({
                            id: "",
                            yearLevel: 1,
                            subjectName: "",
                            finalGrade: "7",
                            condition: "Regular",
                            actaCode: "",
                            approvalMonth: "DIC",
                            approvalYear: new Date().getFullYear() - 1,
                            establishment: "EN ESTE ESTABLECIMIENTO",
                          });
                          setShowEntryModal(true);
                        }}
                        className="min-h-[40px] px-3.5 rounded-xl bg-slate-800 border border-cyan-400/40 text-cyan-200 text-xs font-bold cursor-pointer"
                      >
                        + Cargar Materia Histórica / Equivalencia
                      </button>
                    )}
                    {canDownloadPdf && (
                      <a
                        href={`/api/libro-matriz?studentId=${detail.student.id}&pdf=true`}
                        className="min-h-[40px] px-4 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs flex items-center gap-1.5"
                      >
                        <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
                        <span>Descargar Folio PDF (Frente y Reverso)</span>
                      </a>
                    )}
                  </div>
                </div>

                {/* Datos editables de Libro y Folio (Conducción y Preceptores) + Certificado (solo Conducción) */}
                <form onSubmit={askSaveFolio} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-800">
                  <div>
                    <label className="text-[11px] text-slate-400">N.° de Libro Matriz</label>
                    <input
                      disabled={!canEditFolio}
                      required
                      value={folioDraft.bookNumber ?? ""}
                      onChange={(e) => setFolioDraft({ ...folioDraft, bookNumber: e.target.value })}
                      className="mt-0.5 w-full min-h-[36px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 text-xs font-mono font-bold disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400">N.° de Folio</label>
                    <input
                      disabled={!canEditFolio}
                      required
                      value={folioDraft.folioNumber ?? ""}
                      onChange={(e) => setFolioDraft({ ...folioDraft, folioNumber: e.target.value })}
                      className="mt-0.5 w-full min-h-[36px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 text-xs font-mono font-bold disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400">Lugar de nacimiento</label>
                    <input
                      disabled={!canEdit}
                      value={folioDraft.birthPlace ?? ""}
                      onChange={(e) => setFolioDraft({ ...folioDraft, birthPlace: e.target.value })}
                      className="mt-0.5 w-full min-h-[36px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 text-xs disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400">Fecha de emisión</label>
                    <input
                      type="date"
                      disabled={!canEdit}
                      value={folioDraft.issueDate ?? ""}
                      onChange={(e) => setFolioDraft({ ...folioDraft, issueDate: e.target.value })}
                      className="mt-0.5 w-full min-h-[36px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 text-xs disabled:opacity-60"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[11px] text-slate-400">Título</label>
                    <input
                      disabled={!canEdit}
                      value={folioDraft.titleName ?? ""}
                      onChange={(e) => setFolioDraft({ ...folioDraft, titleName: e.target.value })}
                      className="mt-0.5 w-full min-h-[36px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 text-xs disabled:opacity-60"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[11px] text-slate-400">Norma Jurisdiccional</label>
                    <input
                      disabled={!canEdit}
                      value={folioDraft.jurisdictionalNorm ?? ""}
                      onChange={(e) => setFolioDraft({ ...folioDraft, jurisdictionalNorm: e.target.value })}
                      className="mt-0.5 w-full min-h-[36px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 text-xs disabled:opacity-60"
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="text-[11px] text-slate-400">Observaciones del Folio</label>
                    <input
                      disabled={!canEdit}
                      value={folioDraft.observations ?? ""}
                      onChange={(e) => setFolioDraft({ ...folioDraft, observations: e.target.value })}
                      placeholder="Ej.: Para completar la Educación Secundaria deberá cursar..."
                      className="mt-0.5 w-full min-h-[36px] rounded-lg bg-slate-900 border border-slate-700 px-2.5 text-xs disabled:opacity-60"
                    />
                  </div>
                  {canEditFolio && (
                    <div className="flex items-end">
                      <button
                        type="submit"
                        className="w-full min-h-[36px] px-4 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                      >
                        Guardar Libro / Folio
                      </button>
                    </div>
                  )}
                </form>

                {/* Bloque 2.1: Campo editable Correo electrónico en Libro Matriz */}
                <div className="pt-3 border-t border-slate-800 flex flex-col sm:flex-row sm:items-end gap-2.5">
                  <div className="flex-1">
                    <label className="text-[11px] font-bold text-cyan-200">
                      Correo electrónico del estudiante (credencial Rol Estudiante y avisos de Mesas Completa Carrera)
                    </label>
                    <input
                      type="email"
                      disabled={!canEditFolio}
                      value={studentEmailDraft}
                      onChange={(e) => setStudentEmailDraft(e.target.value)}
                      placeholder="estudiante@correo.com"
                      className="mt-1 w-full min-h-[36px] rounded-lg bg-slate-900 border border-slate-700 px-3 text-xs text-white disabled:opacity-60"
                    />
                  </div>
                  {canEditFolio && (
                    <button
                      type="button"
                      disabled={savingEmail}
                      onClick={async () => {
                        setSavingEmail(true);
                        setMsg(null);
                        const res = await fetch("/api/libro-matriz", {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            kind: "update_email",
                            confirmed: true,
                            studentId: selectedStudentId,
                            email: studentEmailDraft,
                          }),
                        });
                        const d = await res.json();
                        setSavingEmail(false);
                        if (!res.ok) {
                          setMsg({ type: "err", text: d.error || "No se pudo actualizar el correo." });
                        } else {
                          setDetail((prev) =>
                            prev ? { ...prev, student: { ...prev.student, email: d.email } } : prev,
                          );
                          setMsg({
                            type: "ok",
                            text: d.email
                              ? `Correo guardado en Libro Matriz (${d.email}) y sincronizado con el Rol Estudiante.`
                              : "Correo electrónico eliminado del registro.",
                          });
                        }
                      }}
                      className="min-h-[36px] px-4 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      {savingEmail ? "Guardando..." : "Guardar Correo"}
                    </button>
                  )}
                </div>
              </div>

              {/* Tablas por año: 1° a 6° en orden curricular oficial con carga histórica para Conducción y EDTE (Fase 7 Módulo 7) */}
              <div className="space-y-4">
                {[1, 2, 3, 4, 5, 6].map((yr) => {
                  const list = entriesByYear[yr] ?? [];
                  const officialPlan = getOfficialSubjectsForYear(yr);
                  const matchedEntryIds = new Set<string>();
                  const isPriorYear = yr < (detail.currentYearLevel ?? 6);
                  const owedInThisYear = (detail.owedPriorSubjects ?? []).filter((o) => o.yearLevel === yr);

                  const isRowMarkedOwed = (aliases: string[], subjName: string): boolean => {
                    const normRow = normalizeSubjectKey(subjName);
                    return owedInThisYear.some((ow) => {
                      const normOw = normalizeSubjectKey(ow.subjectName);
                      if (normOw === normRow || normOw.includes(normRow) || normRow.includes(normOw)) return true;
                      return aliases.some((al) => normOw === al || normOw.includes(al) || al.includes(normOw));
                    });
                  };

                  const mergedRows: {
                    key: string;
                    subjectName: string;
                    specific?: boolean;
                    entry: any | null;
                    isOwedPrior: boolean;
                  }[] = officialPlan.map((spec) => {
                    const found = list.find((e) => {
                      const normE = normalizeSubjectKey(e.subjectName);
                      return spec.aliases.some(
                        (al) => normE === al || normE.includes(al) || al.includes(normE),
                      );
                    });
                    if (found) matchedEntryIds.add(found.id);
                    const sName = found ? found.subjectName : spec.name;
                    return {
                      key: `${yr}-${spec.order}`,
                      subjectName: sName,
                      specific: spec.specific,
                      entry: found ?? null,
                      isOwedPrior: !found && isPriorYear && isRowMarkedOwed(spec.aliases, sName),
                    };
                  });

                  for (const extra of list) {
                    if (!matchedEntryIds.has(extra.id)) {
                      mergedRows.push({
                        key: extra.id,
                        subjectName: extra.subjectName,
                        entry: extra,
                        isOwedPrior: false,
                      });
                    }
                  }

                  const nums = list.map((x) => Number(x.finalGrade)).filter((n) => Number.isFinite(n));
                  const avg = nums.length ? exactAverageNoRounding(nums) : null;
                  const planTotal = officialPlan.length || (detail.planCountsByYear?.[yr] ?? 0);
                  const owedPriorCount = mergedRows.filter((r) => r.isOwedPrior).length;
                  const completo = isPriorYear
                    ? owedPriorCount === 0
                    : list.length > 0 && planTotal > 0 && list.length >= planTotal;

                  return (
                    <div key={yr} className="glass-panel rounded-2xl overflow-hidden">
                      <div className="px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-sm text-cyan-200">{YEAR_LABELS[yr]}</span>
                        <div className="flex items-center gap-3 text-xs font-mono">
                          <span>
                            CURSO:{" "}
                            <strong>
                              {!isPriorYear && list.length === 0
                                ? "SIN REGISTROS"
                                : completo
                                  ? "COMPLETO"
                                  : "INCOMPLETO"}
                            </strong>
                          </span>
                          <span>
                            PROMEDIO:{" "}
                            <strong className="text-emerald-300">
                              {avg !== null ? formatLibroMatrizGrade(avg) : "—"}
                            </strong>
                          </span>
                        </div>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-900/60 text-slate-400 uppercase text-[10px]">
                            <tr>
                              <th className="text-left px-3 py-2">Materia (Orden Oficial)</th>
                              <th className="text-center px-2 py-2">Calificación (Núm. y Letra)</th>
                              <th className="text-center px-2 py-2">Condición</th>
                              <th className="text-center px-2 py-2">Acta</th>
                              <th className="text-center px-2 py-2">Fecha</th>
                              <th className="text-left px-2 py-2">Establecimiento</th>
                              {canEditHistorical && <th className="text-right px-3 py-2">Acción</th>}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70">
                            {mergedRows.map((row) => {
                              const e = row.entry;
                              return (
                                <tr key={row.key} className="hover:bg-slate-800/35">
                                  <td className="px-3 py-2 font-semibold text-white">
                                    {row.subjectName}
                                    {row.specific && (
                                      <span className="ml-1.5 text-[10px] font-mono text-cyan-300" title="Formación específica de la orientación Ciencias Sociales">
                                        *
                                      </span>
                                    )}
                                  </td>
                                  {e ? (
                                    <>
                                      <td className="px-2 py-2 text-center font-mono text-emerald-300 font-bold">
                                        {formatLibroMatrizGrade(e.finalGrade)}
                                      </td>
                                      <td className="px-2 py-2 text-center">{e.condition}</td>
                                      <td className="px-2 py-2 text-center font-mono text-amber-200">{e.actaCode ?? "—"}</td>
                                      <td className="px-2 py-2 text-center font-mono">
                                        {formatLibroMatrizFecha(e.approvalMonth, e.approvalYear)}
                                      </td>
                                      <td className="px-2 py-2 text-[11px] text-slate-300">{e.establishment}</td>
                                    </>
                                  ) : isPriorYear ? (
                                    <td colSpan={5} className="px-2 py-2 text-center">
                                      <div className="inline-flex flex-wrap items-center justify-center gap-3">
                                        {row.isOwedPrior ? (
                                          <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/50 text-rose-200 font-bold text-[11px]">
                                            ADEUDA MATERIA
                                          </span>
                                        ) : (
                                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-semibold text-[11px]">
                                            Aprobada (por defecto)
                                          </span>
                                        )}
                                        {canEditHistorical && (
                                          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
                                            <input
                                              type="checkbox"
                                              checked={row.isOwedPrior}
                                              onChange={(ev) =>
                                                handleTogglePriorOwed(yr, row.subjectName, ev.target.checked)
                                              }
                                              className="w-3.5 h-3.5 accent-rose-500 cursor-pointer"
                                            />
                                            <span>Adeuda</span>
                                          </label>
                                        )}
                                      </div>
                                    </td>
                                  ) : (
                                    <td colSpan={5} className="px-2 py-2 text-center text-slate-500 italic">
                                      En cursada / Sin calificación final aún
                                    </td>
                                  )}
                                  {canEditHistorical && (
                                    <td className="px-3 py-2 text-right whitespace-nowrap space-x-1.5">
                                      {e ? (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEntryForm({
                                                id: e.id,
                                                yearLevel: e.yearLevel,
                                                subjectName: e.subjectName,
                                                finalGrade: String(Number(e.finalGrade)),
                                                condition: e.condition,
                                                actaCode: e.actaCode ?? "",
                                                approvalMonth: e.approvalMonth,
                                                approvalYear: e.approvalYear,
                                                establishment: e.establishment,
                                              });
                                              setShowEntryModal(true);
                                            }}
                                            className="px-2 py-1 rounded bg-slate-800 text-cyan-300 cursor-pointer"
                                          >
                                            Editar
                                          </button>
                                          {canEdit && (
                                            <button
                                              type="button"
                                              onClick={() => askDeleteEntry(e)}
                                              className="px-2 py-1 rounded bg-rose-950/60 text-rose-300 cursor-pointer"
                                            >
                                              Quitar
                                            </button>
                                          )}
                                        </>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEntryForm({
                                              id: "",
                                              yearLevel: yr,
                                              subjectName: row.subjectName,
                                              finalGrade: "7",
                                              condition: "Regular",
                                              actaCode: "",
                                              approvalMonth: "DIC",
                                              approvalYear: new Date().getFullYear() - 1,
                                              establishment: "EN ESTE ESTABLECIMIENTO",
                                            });
                                            setShowEntryModal(true);
                                          }}
                                          className="px-2.5 py-1 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 font-semibold cursor-pointer hover:bg-cyan-500/30"
                                        >
                                          + Cargar Nota
                                        </button>
                                      )}
                                    </td>
                                  )}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Modal Alta/Edición de Materia */}
      {showEntryModal && canEdit && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={askSaveEntry} className="glass-panel rounded-2xl p-6 max-w-lg w-full space-y-3 border border-cyan-400/40">
            <h3 className="text-lg font-bold">
              {entryForm.id ? "Editar Materia en Libro Matriz" : "Agregar Materia / Equivalencia"}
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-slate-400">Año</label>
                <select
                  value={entryForm.yearLevel}
                  onChange={(e) => setEntryForm({ ...entryForm, yearLevel: Number(e.target.value) })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>{n}° Año</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400">Condición</label>
                <select
                  value={entryForm.condition}
                  onChange={(e) => setEntryForm({ ...entryForm, condition: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  <option value="Regular">Regular</option>
                  <option value="Equivalencia">Equivalencia</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="text-slate-400">Materia *</label>
                <input
                  required
                  value={entryForm.subjectName}
                  onChange={(e) => setEntryForm({ ...entryForm, subjectName: e.target.value })}
                  placeholder="Ej.: MATEMÁTICA"
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
              <div>
                <label className="text-slate-400">Calificación aprobada (4 a 10, exacto)</label>
                <input
                  required
                  value={entryForm.finalGrade}
                  onChange={(e) => setEntryForm({ ...entryForm, finalGrade: e.target.value })}
                  placeholder="Ej.: 7.5 o 8"
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                />
              </div>
              <div>
                <label className="text-slate-400">N.° de Acta (si aplica)</label>
                <input
                  value={entryForm.actaCode}
                  onChange={(e) => setEntryForm({ ...entryForm, actaCode: e.target.value })}
                  placeholder="Ej.: MTM3°2/26"
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                />
              </div>
              <div>
                <label className="text-slate-400">Mes</label>
                <select
                  value={entryForm.approvalMonth}
                  onChange={(e) => setEntryForm({ ...entryForm, approvalMonth: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  {MONTHS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400">Año</label>
                <input
                  type="number"
                  required
                  value={entryForm.approvalYear}
                  onChange={(e) => setEntryForm({ ...entryForm, approvalYear: Number(e.target.value) })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 font-mono"
                />
              </div>
              <div className="col-span-2">
                <label className="text-slate-400">Establecimiento</label>
                <input
                  required
                  value={entryForm.establishment}
                  onChange={(e) => setEntryForm({ ...entryForm, establishment: e.target.value })}
                  className="mt-1 w-full min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowEntryModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Continuar a Confirmación
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal obligatorio de confirmación de seguridad (Conducción) */}
      {confirmModal && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4">
          <div className="glass-panel rounded-2xl p-6 max-w-md w-full space-y-4 border border-amber-400/60 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined text-amber-300 text-3xl">warning</span>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-amber-200">{confirmModal.title}</h3>
                <p className="text-xs text-slate-200 leading-relaxed">{confirmModal.description}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busyConfirm}
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 border border-slate-600 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyConfirm}
                onClick={async () => {
                  setBusyConfirm(true);
                  await confirmModal.onConfirm();
                  setBusyConfirm(false);
                  setConfirmModal(null);
                }}
                className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                {busyConfirm ? "Guardando..." : "Confirmar y Guardar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
