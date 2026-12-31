"use client";

import { useEffect, useMemo, useState } from "react";
import PpiBadge from "@/components/PpiBadge";
import ConfirmModal from "@/components/ConfirmModal";
import { computeAnnualClosure, formatExactGrade, getSequentialGradeLocks } from "@/lib/grade-math";

type GradeInstanceKey =
  | "c1Prelim"
  | "c1Close"
  | "c2Prelim"
  | "c2Intensif1c"
  | "c2Close"
  | "intensifDic"
  | "intensifFeb"
  | "finalGrade"
  | "obsC1"
  | "obsC2";

type GradeInstancesConfig = Record<GradeInstanceKey, boolean>;

interface InstanceDef {
  key: GradeInstanceKey;
  label: string;
  shortLabel: string;
  group: string;
}

interface EditableAnnualRow {
  c1Prelim: string;
  c1Close: string;
  c2Prelim: string;
  c2Intensif1c: string;
  c2Close: string;
  intensifDic: string;
  intensifFeb: string;
  finalGrade: string;
  obsC1: string;
  obsC2: string;
}

const EMPTY_ROW: EditableAnnualRow = {
  c1Prelim: "",
  c1Close: "",
  c2Prelim: "",
  c2Intensif1c: "",
  c2Close: "",
  intensifDic: "",
  intensifFeb: "",
  finalGrade: "",
  obsC1: "",
  obsC2: "",
};

const NUMERIC_1_10 = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];
const PRELIM_OPTIONS = ["TEA", "TEP", "TED"];
const INTENSIF_1C_OPTIONS = ["7", "8", "9", "10"];
const INTENSIF_DIC_OPTIONS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "CI"];
const INTENSIF_FEB_OPTIONS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];

const COURSE_TONES = [
  "bg-cyan-500/20 border-cyan-400/60 text-cyan-200",
  "bg-teal-500/20 border-teal-400/60 text-teal-200",
  "bg-violet-500/20 border-violet-400/60 text-violet-200",
  "bg-indigo-500/20 border-indigo-400/60 text-indigo-200",
  "bg-emerald-500/20 border-emerald-400/60 text-emerald-200",
  "bg-amber-500/20 border-amber-400/60 text-amber-200",
  "bg-orange-500/20 border-orange-400/60 text-orange-200",
  "bg-sky-500/20 border-sky-400/60 text-sky-200",
];

function toEditable(g: any): EditableAnnualRow {
  return {
    c1Prelim: g?.c1Prelim ?? "",
    c1Close: g?.c1Close != null ? String(g.c1Close) : "",
    c2Prelim: g?.c2Prelim ?? "",
    c2Intensif1c: g?.c2Intensif1c ?? "",
    c2Close: g?.c2Close != null ? String(g.c2Close) : "",
    intensifDic: g?.intensifDic ?? "",
    intensifFeb: g?.intensifFeb ?? "",
    finalGrade: g?.finalGrade != null ? String(g.finalGrade) : "",
    obsC1: g?.obsC1 ?? "",
    obsC2: g?.obsC2 ?? "",
  };
}

function CursadaBadge({
  condition,
  originCourseLabel,
}: {
  condition: "CURSA" | "CURSA POR 1RA VEZ" | "RECURSA";
  originCourseLabel?: string | null;
}) {
  if (condition === "RECURSA") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-amber-500/20 text-amber-300 border border-amber-400/50">
        RECURSA{originCourseLabel ? ` (${originCourseLabel})` : ""}
      </span>
    );
  }
  if (condition === "CURSA POR 1RA VEZ") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-violet-500/20 text-violet-200 border border-violet-400/50">
        CURSA POR 1RA VEZ
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-emerald-500/15 text-emerald-300 border border-emerald-400/40">
      CURSA
    </span>
  );
}

function BoletinTableView({ boletin }: { boletin: any }) {
  const stu = boletin.student;
  const cur = boletin.enrollment;
  const rows: any[] = boletin.rows ?? [];
  const examRows: any[] = boletin.examRows ?? [];
  const abs = boletin.absences ?? { c1Formatted: "0", c2Formatted: "0", totalFormatted: "0", ausentes: 0, tardes: 0 };

  return (
    <div className="glass-panel rounded-2xl overflow-hidden space-y-0">
      <div className="p-4 bg-slate-900/80 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">
            Boletín Integral — {stu.lastName}, {stu.firstName}
          </h2>
          <p className="text-xs text-slate-400 font-mono">
            Legajo {stu.legajo} · DNI {stu.dni} ·{" "}
            {cur ? `${cur.yearLevel}° ${cur.divisionLetter} (${cur.shift})` : "Sin curso activo"} · Ciclo{" "}
            {boletin.schoolYear} · Incluye Cursada, Recursadas y Mesas Examinadoras
          </p>
        </div>
        <a
          href={`/api/reports?type=boletin&studentId=${stu.id}`}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-400 text-slate-950 font-bold text-xs"
        >
          <span className="material-symbols-outlined text-base">picture_as_pdf</span>
          Descargar Boletín Integral PDF
        </a>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead className="bg-slate-900/95 text-slate-200">
            <tr>
              <th rowSpan={2} className="border border-slate-700/80 px-3 py-2.5 text-left min-w-[230px]">
                Materia (Cursa / Recursa)
              </th>
              <th colSpan={2} className="border border-slate-700/80 px-3 py-2 text-center bg-slate-800/70">
                1.° Cuatrimestre
              </th>
              <th colSpan={3} className="border border-slate-700/80 px-3 py-2 text-center bg-slate-800/70">
                2.° Cuatrimestre e Intensif. 1.°C
              </th>
              <th rowSpan={2} className="border border-slate-700/80 px-2.5 py-2.5 text-center min-w-[95px]">
                Diciembre
              </th>
              <th rowSpan={2} className="border border-slate-700/80 px-2.5 py-2.5 text-center min-w-[95px]">
                Febrero
              </th>
              <th rowSpan={2} className="border border-slate-700/80 px-2.5 py-2.5 text-center min-w-[95px]">
                Calificación Final
              </th>
              <th rowSpan={2} className="border border-slate-700/80 px-3 py-2.5 text-left min-w-[160px]">
                Observaciones
              </th>
            </tr>
            <tr className="bg-slate-900/80 text-[11px] text-slate-300">
              <th className="border border-slate-700/80 px-2.5 py-2 text-center min-w-[95px]">1.° Preinforme</th>
              <th className="border border-slate-700/80 px-2.5 py-2 text-center min-w-[95px]">1.° Cuatrimestre</th>
              <th className="border border-slate-700/80 px-2.5 py-2 text-center min-w-[95px]">2.° Preinforme</th>
              <th className="border border-slate-700/80 px-2.5 py-2 text-center min-w-[105px]">Intensif. 1.°C</th>
              <th className="border border-slate-700/80 px-2.5 py-2 text-center min-w-[95px]">2.° Cuatrimestre</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.courseSubjectId} className="hover:bg-slate-800/40">
                <td className="border border-slate-800 px-3 py-2 font-medium text-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span>{r.subjectName}</span>
                    <CursadaBadge condition={r.cursadaCondition ?? "CURSA"} />
                  </div>
                </td>
                <td className="border border-slate-800 px-2 py-2 text-center font-semibold text-cyan-300">
                  {r.c1Prelim ?? ""}
                </td>
                <td className="border border-slate-800 px-2 py-2 text-center font-mono font-bold">
                  {r.c1Close ?? ""}
                </td>
                <td className="border border-slate-800 px-2 py-2 text-center font-semibold text-cyan-300">
                  {r.c2Prelim ?? ""}
                </td>
                <td className="border border-slate-800 px-2 py-2 text-center font-mono text-amber-200">
                  {r.c2Intensif1c ?? ""}
                </td>
                <td className="border border-slate-800 px-2 py-2 text-center font-mono font-bold">
                  {r.c2Close ?? ""}
                </td>
                <td className="border border-slate-800 px-2 py-2 text-center font-mono">{r.intensifDic ?? ""}</td>
                <td className="border border-slate-800 px-2 py-2 text-center font-mono">{r.intensifFeb ?? ""}</td>
                <td className="border border-slate-800 px-2 py-2 text-center font-mono font-bold text-emerald-300">
                  {r.finalGrade != null ? formatExactGrade(r.finalGrade, true) : ""}
                </td>
                <td className="border border-slate-800 px-2.5 py-2 text-slate-300">
                  {[r.obsC1, r.obsC2].filter(Boolean).join(" / ")}
                </td>
              </tr>
            ))}

            {/* Fila inferior de Inasistencias */}
            <tr className="bg-slate-800/80 font-bold text-slate-100">
              <td className="border border-slate-700 px-3 py-2.5">Inasistencias</td>
              <td className="border border-slate-700 px-2 py-2.5 text-center" />
              <td className="border border-slate-700 px-2 py-2.5 text-center font-mono text-amber-300">
                {abs.c1Formatted}
              </td>
              <td className="border border-slate-700 px-2 py-2.5 text-center" />
              <td className="border border-slate-700 px-2 py-2.5 text-center" />
              <td className="border border-slate-700 px-2 py-2.5 text-center font-mono text-amber-300">
                {abs.c2Formatted}
              </td>
              <td className="border border-slate-700 px-2 py-2.5 text-center" />
              <td className="border border-slate-700 px-2 py-2.5 text-center" />
              <td className="border border-slate-700 px-2 py-2.5 text-center font-mono text-cyan-300">
                Total: {abs.totalFormatted}
              </td>
              <td className="border border-slate-700 px-3 py-2.5 text-xs font-normal text-slate-300">
                Días ausente: {abs.ausentes} · Llegadas tarde: {abs.tardes}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Fase 4 Punto 1c: Materias en Mesas Examinadoras y Pendientes de Acreditación */}
      <div className="border-t border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">assignment_turned_in</span>
            <span>Mesas Examinadoras y Materias Pendientes de Acreditación</span>
          </h3>
          <span className="text-[11px] font-mono text-slate-400">
            {examRows.length > 0
              ? `${examRows.length} materia(s) registrada(s) en mesas examinadoras`
              : "Sin inscripciones en mesas examinadoras"}
          </span>
        </div>

        {examRows.length === 0 ? (
          <p className="text-xs text-slate-400">
            El estudiante no registra materias pendientes ni inscripciones activas en mesas examinadoras.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-slate-900/90 text-slate-200">
                <tr>
                  <th className="border border-slate-700/80 px-3 py-2 text-left">Materia</th>
                  <th className="border border-slate-700/80 px-2.5 py-2 text-center">Año</th>
                  <th className="border border-slate-700/80 px-2.5 py-2 text-center">Instancia / Mesa</th>
                  <th className="border border-slate-700/80 px-2.5 py-2 text-center">Agosto</th>
                  <th className="border border-slate-700/80 px-2.5 py-2 text-center">Diciembre</th>
                  <th className="border border-slate-700/80 px-2.5 py-2 text-center">Febrero</th>
                  <th className="border border-slate-700/80 px-2.5 py-2 text-center">Calif. Final</th>
                  <th className="border border-slate-700/80 px-2.5 py-2 text-center">Estado</th>
                  <th className="border border-slate-700/80 px-3 py-2 text-left">Saberes / Observaciones</th>
                </tr>
              </thead>
              <tbody>
                {examRows.map((er: any) => (
                  <tr key={er.id} className="hover:bg-slate-800/40">
                    <td className="border border-slate-800 px-3 py-2 font-semibold text-white">{er.subjectName}</td>
                    <td className="border border-slate-800 px-2.5 py-2 text-center font-mono">{er.yearLevel}°</td>
                    <td className="border border-slate-800 px-2.5 py-2 text-center font-mono text-[11px] text-amber-200">
                      {Array.isArray(er.periods) ? er.periods.join(" / ") : er.period ?? "MESA"}
                      {er.examDate ? ` (${er.examDate})` : ""}
                    </td>
                    <td className="border border-slate-800 px-2.5 py-2 text-center font-mono font-bold">
                      {er.agostoGrade ?? "—"}
                    </td>
                    <td className="border border-slate-800 px-2.5 py-2 text-center font-mono font-bold">
                      {er.diciembreGrade ?? "—"}
                    </td>
                    <td className="border border-slate-800 px-2.5 py-2 text-center font-mono font-bold">
                      {er.febreroGrade ?? "—"}
                    </td>
                    <td className="border border-slate-800 px-2.5 py-2 text-center font-mono font-bold text-emerald-300">
                      {er.finalGrade ?? "—"}
                    </td>
                    <td className="border border-slate-800 px-2.5 py-2 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                          er.condition === "APROBADO"
                            ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-300"
                            : er.condition === "DESAPROBADO"
                              ? "bg-rose-500/20 border-rose-400/50 text-rose-300"
                              : "bg-amber-500/20 border-amber-400/50 text-amber-200"
                        }`}
                      >
                        {er.condition}
                      </span>
                    </td>
                    <td className="border border-slate-800 px-3 py-2 text-slate-300">
                      {er.finalPendingSaberes || er.initialPendingSaberes || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default function CalificacionesPage() {
  const [role, setRole] = useState<string>("");
  const [canEdit, setCanEdit] = useState(false);
  const [canManageInstances, setCanManageInstances] = useState(false);
  const [canDownloadSabana, setCanDownloadSabana] = useState(false);

  const [familyBoletines, setFamilyBoletines] = useState<any[] | null>(null);
  const [selectedFamilyStuIdx, setSelectedFamilyStuIdx] = useState(0);

  const [sections, setSections] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [selectedSectionId, setSelectedSectionId] = useState("");
  const [courseSubjectId, setCourseSubjectId] = useState("");

  const [instanceDefs, setInstanceDefs] = useState<InstanceDef[]>([]);
  const [instances, setInstances] = useState<GradeInstancesConfig>({
    c1Prelim: true,
    c1Close: false,
    c2Prelim: false,
    c2Intensif1c: false,
    c2Close: false,
    intensifDic: false,
    intensifFeb: false,
    finalGrade: false,
    obsC1: true,
    obsC2: false,
  });
  const [showInstancesPanel, setShowInstancesPanel] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);

  const [courseSubjectInfo, setCourseSubjectInfo] = useState<any>(null);
  const [roster, setRoster] = useState<any[]>([]);
  const [summaryTables, setSummaryTables] = useState<any | null>(null);
  const [initialEdits, setInitialEdits] = useState<Record<string, EditableAnnualRow>>({});
  const [edits, setEdits] = useState<Record<string, EditableAnnualRow>>({});

  const [viewMode, setViewMode] = useState<"planilla" | "boletin">("planilla");
  const [previewStudentId, setPreviewStudentId] = useState("");
  const [previewBoletin, setPreviewBoletin] = useState<any | null>(null);
  // Fase 11 Módulo 2: Selector Curso -> Estudiante exclusivo para EOE (solo Boletín Individual)
  const [eoeStudents, setEoeStudents] = useState<any[]>([]);
  const [eoeSectionId, setEoeSectionId] = useState("");

  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  useEffect(() => {
    fetch("/api/grades")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setRole(d.role ?? "");
        if (d.role === "familia" || d.boletines) {
          setFamilyBoletines(d.boletines ?? []);
          return;
        }
        if (d.role === "eoe") {
          setViewMode("boletin");
          setSections(d.sections ?? []);
          fetch("/api/students", { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((sd) => {
              if (sd?.students) setEoeStudents(sd.students.filter((s: any) => s.exitStatus === "ACTIVO"));
            });
          return;
        }
        setCanEdit(Boolean(d.canEdit));
        setCanManageInstances(Boolean(d.canManageInstances));
        setCanDownloadSabana(Boolean(d.canDownloadSabana));
        setInstanceDefs(d.instanceDefs ?? []);
        if (d.instances) setInstances(d.instances);

        const secs = d.sections ?? [];
        const subs = d.subjects ?? [];
        setSections(secs);
        setSubjects(subs);

        const firstSec = secs[0]?.id ?? "";
        setSelectedSectionId(firstSec);
        const firstSub = subs.find((s: any) => s.sectionId === firstSec) ?? subs[0];
        if (firstSub?.id) setCourseSubjectId(firstSub.id);
      });
  }, []);

  const filteredSubjects = useMemo(
    () => (selectedSectionId ? subjects.filter((s) => s.sectionId === selectedSectionId) : subjects),
    [subjects, selectedSectionId],
  );

  function handleSelectSection(secId: string) {
    setSelectedSectionId(secId);
    const first = subjects.find((s) => s.sectionId === secId);
    if (first?.id) setCourseSubjectId(first.id);
  }

  useEffect(() => {
    if (!courseSubjectId) return;
    setMsg(null);
    fetch(`/api/grades?courseSubjectId=${courseSubjectId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.roster) return;
        setCourseSubjectInfo(d.courseSubject);
        if (d.instances) setInstances(d.instances);
        if (d.instanceDefs?.length) setInstanceDefs(d.instanceDefs);
        setRoster(d.roster);
        setSummaryTables(d.summaryTables ?? null);

        const snap: Record<string, EditableAnnualRow> = {};
        for (const s of d.roster) {
          snap[s.id] = toEditable(s.annualGrade);
        }
        setInitialEdits(snap);
        setEdits(snap);
        if (d.roster[0]?.id) {
          setPreviewStudentId((prev) =>
            d.roster.some((r: any) => r.id === prev) ? prev : d.roster[0].id,
          );
        }
      });
  }, [courseSubjectId]);

  useEffect(() => {
    if (viewMode !== "boletin" || !previewStudentId) return;
    fetch(`/api/grades?boletinStudentId=${previewStudentId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.boletin) setPreviewBoletin(d.boletin);
      });
  }, [viewMode, previewStudentId]);

  const hasChanges = useMemo(() => {
    for (const s of roster) {
      const a = initialEdits[s.id] ?? EMPTY_ROW;
      const b = edits[s.id] ?? EMPTY_ROW;
      for (const k of Object.keys(EMPTY_ROW) as GradeInstanceKey[]) {
        if ((a[k] ?? "") !== (b[k] ?? "")) return true;
      }
    }
    return false;
  }, [roster, initialEdits, edits]);

  const conditionCounts = useMemo(() => {
    let cursa = 0;
    let primeraVez = 0;
    let recursa = 0;
    for (const s of roster) {
      if (s.cursadaCondition === "RECURSA") recursa++;
      else if (s.cursadaCondition === "CURSA POR 1RA VEZ") primeraVez++;
      else cursa++;
    }
    return { cursa, primeraVez, recursa };
  }, [roster]);

  function isColumnEditable(key: GradeInstanceKey): boolean {
    if (!canEdit) return false; // Preceptores, EOE y Familias: estrictamente sólo lectura
    // Fase 14 Módulo 1 — Regla de ventana activa: la carga o modificación solo se habilita mientras el período esté Abierto
    return Boolean(instances[key]);
  }

  function updateCell(studentId: string, key: GradeInstanceKey, value: string) {
    setEdits((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] ?? EMPTY_ROW),
        [key]: value,
      },
    }));
  }

  function handleRevert() {
    setEdits(initialEdits);
    setMsg({ type: "ok", text: "Cambios sin guardar revertidos a los valores registrados." });
  }

  async function handleSave() {
    if (!courseSubjectId) return;
    setSaving(true);
    setMsg(null);

    const entries = roster.map((s) => {
      const row = edits[s.id] ?? EMPTY_ROW;
      return {
        studentId: s.id,
        c1Prelim: row.c1Prelim || null,
        c1Close: row.c1Close ? Number(row.c1Close) : null,
        c2Prelim: row.c2Prelim || null,
        c2Intensif1c: row.c2Intensif1c || null,
        c2Close: row.c2Close ? Number(row.c2Close) : null,
        intensifDic: row.intensifDic || null,
        intensifFeb: row.intensifFeb || null,
        finalGrade: row.finalGrade ? Number(row.finalGrade) : null,
        obsC1: row.obsC1 || null,
        obsC2: row.obsC2 || null,
      };
    });

    const res = await fetch("/api/grades", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseSubjectId, entries }),
    });
    const d = await res.json();
    setSaving(false);

    if (!res.ok) {
      setMsg({ type: "err", text: d.error ?? "No se pudieron guardar las calificaciones." });
      return;
    }

    setInitialEdits(edits);
    setMsg({
      type: "ok",
      text:
        d.saved > 0
          ? `Planilla guardada correctamente (${d.saved} estudiante(s) actualizados con trazabilidad en auditoría).`
          : "No había modificaciones pendientes para guardar.",
    });
  }

  const [pendingCloseAction, setPendingCloseAction] = useState<{
    title: string;
    periodLabel: string;
    run: () => Promise<void>;
  } | null>(null);
  const [closingBusy, setClosingBusy] = useState(false);

  async function executeToggleInstance(def: { key: GradeInstanceKey; periodKey?: string; label?: string }, nextVal: boolean) {
    setTogglingKey(def.key);
    setMsg(null);
    const res = await fetch("/api/grades", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        instances: { [def.key]: nextVal },
        ...(def.periodKey ? { cursadaPeriods: { [def.periodKey]: nextVal } } : {}),
      }),
    });
    const d = await res.json();
    setTogglingKey(null);
    if (!res.ok) {
      setMsg({ type: "err", text: d.error ?? "No se pudo actualizar la instancia." });
      return;
    }
    setInstances(d.instances);
    setMsg({
      type: "ok",
      text: `Período de cursada ${nextVal ? "ABIERTO (notificación enviada a docentes)" : "CERRADO"} para carga de calificaciones.`,
    });
  }

  function handleToggleInstance(def: { key: GradeInstanceKey; periodKey?: string; label?: string }, nextVal: boolean) {
    if (!nextVal) {
      setPendingCloseAction({
        title: "Confirmar cierre de período de cursada",
        periodLabel: def.label ?? def.key,
        run: async () => {
          await executeToggleInstance(def, false);
        },
      });
      return;
    }
    void executeToggleInstance(def, true);
  }

  async function executeSetAllInstances(openAll: boolean) {
    setTogglingKey("ALL");
    const payload: Partial<GradeInstancesConfig> = {};
    const cursadaPeriods: Record<string, boolean> = {};
    for (const def of instanceDefs as any[]) {
      payload[def.key as GradeInstanceKey] = openAll;
      if (def.periodKey) cursadaPeriods[def.periodKey] = openAll;
    }
    const res = await fetch("/api/grades", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instances: payload, cursadaPeriods }),
    });
    const d = await res.json();
    setTogglingKey(null);
    if (res.ok) {
      setInstances(d.instances);
      setMsg({
        type: "ok",
        text: openAll
          ? "Todas las instancias del ciclo fueron habilitadas."
          : "Todas las instancias del ciclo fueron cerradas para carga docente.",
      });
    }
  }

  // ─────────────────────────── VISTA EOE (SOLO BOLETÍN INDIVIDUAL — Fase 11 Módulo 2) ───────────────────────────
  if (role === "eoe") {
    const eoeFilteredStudents = eoeSectionId
      ? eoeStudents.filter((s) => s.sectionId === eoeSectionId)
      : [];
    return (
      <div className="space-y-5">
        <div>
          <span className="text-xs font-mono text-rose-300">PERFIL EOE — CONSULTA EXCLUSIVA DE BOLETÍN INDIVIDUAL</span>
          <h1 className="text-2xl font-bold">Boletín Individual de Calificaciones</h1>
          <p className="text-sm text-slate-400">
            Seleccione primero el curso y luego el estudiante para consultar su Boletín Individual (las planillas
            generales de curso están restringidas para el rol EOE).
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">1. Seleccionar Curso *</label>
            <select
              value={eoeSectionId}
              onChange={(e) => {
                setEoeSectionId(e.target.value);
                setPreviewStudentId("");
                setPreviewBoletin(null);
              }}
              className="w-full min-h-[42px] rounded-xl bg-slate-900 border border-cyan-400/50 px-3 text-sm"
            >
              <option value="">Elegir curso...</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.yearLevel}° {s.divisionLetter} ({s.shift})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">2. Seleccionar Estudiante *</label>
            <select
              disabled={!eoeSectionId}
              value={previewStudentId}
              onChange={(e) => setPreviewStudentId(e.target.value)}
              className="w-full min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm disabled:opacity-50"
            >
              <option value="">
                {eoeSectionId ? "Seleccionar estudiante..." : "Primero seleccione un curso"}
              </option>
              {eoeFilteredStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.lastName}, {s.firstName} ({s.legajo} · DNI {s.dni})
                </option>
              ))}
            </select>
          </div>
        </div>

        {previewBoletin ? (
          <BoletinTableView boletin={previewBoletin} />
        ) : (
          <div className="glass-panel rounded-2xl p-10 text-center text-slate-400 text-sm">
            Seleccione un curso y un estudiante para visualizar su Boletín Individual completo.
          </div>
        )}
      </div>
    );
  }

  // ─────────────────────────── VISTA FAMILIAS (BOLETIN.png) ───────────────────────────
  if (familyBoletines !== null) {
    const activeBoletin = familyBoletines[selectedFamilyStuIdx] ?? null;
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold">Boletines y Valoraciones (Res. 1650/24)</h1>
          <p className="text-sm text-slate-400">
            Consulta anual de valoraciones preliminares, cierres cuatrimestrales, intensificación e inasistencias.
          </p>
        </div>

        {familyBoletines.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {familyBoletines.map((b, idx) => (
              <button
                key={b.student.id}
                type="button"
                onClick={() => setSelectedFamilyStuIdx(idx)}
                className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                  idx === selectedFamilyStuIdx
                    ? "bg-sky-400 text-slate-950 border-sky-300"
                    : "bg-slate-900 text-slate-200 border-slate-700"
                }`}
              >
                {b.student.lastName}, {b.student.firstName} ({b.student.legajo})
              </button>
            ))}
          </div>
        )}

        {activeBoletin ? (
          <BoletinTableView boletin={activeBoletin} />
        ) : (
          <div className="glass-panel rounded-2xl p-8 text-center text-slate-400 text-sm">
            No registra estudiantes vinculados activos en este momento.
          </div>
        )}
      </div>
    );
  }

  // ─────────────────── VISTA PERSONAL INSTITUCIONAL (CALIFICACIONES.png) ───────────────────
  const openCount = instanceDefs.filter((d) => instances[d.key]).length;

  const ColHeaderBadge = ({ k }: { k: GradeInstanceKey }) => {
    const isOpen = Boolean(instances[k]);
    return (
      <span
        title={isOpen ? "Instancia habilitada para carga" : "Instancia cerrada por Conducción"}
        className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-mono uppercase ${
          isOpen
            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
            : "bg-slate-800 text-slate-400 border border-slate-700"
        }`}
      >
        {isOpen ? "ABIERTA" : "CERRADA"}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* Fase 19 Módulo 1: Cabecera fija diferenciada en AZUL para Cursada Regular / Intensificación + Escalas válidas */}
      <div className="sticky top-0 z-20 rounded-2xl bg-blue-950/95 backdrop-blur-md border border-blue-400/50 shadow-[0_8px_28px_rgba(37,99,235,0.22)] p-4 space-y-2.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-500/25 border border-blue-400/70 text-blue-100 text-[11px] font-bold tracking-wide uppercase">
                <span className="material-symbols-outlined text-[14px]">menu_book</span>
                CURSADA REGULAR / INTENSIFICACIÓN
              </span>
              {openCount === 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-600 text-slate-300 text-[11px] font-semibold">
                  <span className="material-symbols-outlined text-[14px]">lock</span>
                  Período cerrado – Solo lectura
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-white">Planilla Anual de Calificaciones y Valoraciones</h1>
            <p className="text-xs text-blue-100/80 mt-0.5">
              Régimen Académico Res. Conj. 1650/24 (Anexo 5) · Valoraciones TEA/TEP/TED · Cierre 1–10 (aprueba ≥ 7).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!canEdit && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs font-semibold">
                <span className="material-symbols-outlined text-base">visibility</span>
                Modo Sólo Lectura ({role.toUpperCase()})
              </span>
            )}

            {canManageInstances && (
              <button
                type="button"
                onClick={() => setShowInstancesPanel((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-500/25 border border-blue-400/60 text-blue-100 text-xs font-bold cursor-pointer hover:bg-blue-500/35"
              >
                <span className="material-symbols-outlined text-base">tune</span>
                Habilitar Instancias ({openCount}/{instanceDefs.length})
              </button>
            )}

            <div className="inline-flex rounded-xl bg-slate-900/90 border border-blue-400/30 p-1">
              <button
                type="button"
                onClick={() => setViewMode("planilla")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  viewMode === "planilla" ? "bg-blue-400 text-slate-950" : "text-slate-300"
                }`}
              >
                Planilla por Materia
              </button>
              <button
                type="button"
                onClick={() => setViewMode("boletin")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  viewMode === "boletin" ? "bg-sky-400 text-slate-950" : "text-slate-300"
                }`}
              >
                Boletín Individual
              </button>
            </div>
          </div>
        </div>

        {/* Leyendas automáticas de escala válida por instancia */}
        <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-blue-400/25 text-[11px]">
          <span className="font-semibold text-blue-200">Escalas válidas:</span>
          <span className="px-2 py-0.5 rounded-md bg-blue-900/70 border border-blue-400/40 text-blue-100">
            <strong>Intensificación 1.° Cuatrimestre:</strong> Escala válida: solo 7 a 10
          </span>
          <span className="px-2 py-0.5 rounded-md bg-blue-900/70 border border-blue-400/40 text-blue-100">
            <strong>Diciembre (Cursada):</strong> Escala válida: 1 a 10 o CI (Sin Ausente)
          </span>
          <span className="px-2 py-0.5 rounded-md bg-blue-900/70 border border-blue-400/40 text-blue-100">
            <strong>Febrero (Cursada):</strong> Escala válida: 1 a 10 (Sin Ausente)
          </span>
        </div>
      </div>

      {/* Panel exclusivo de CONDUCCIÓN para abrir/cerrar instancias de calificación (Punto 8) */}
      {canManageInstances && showInstancesPanel && (
        <div className="glass-panel rounded-2xl p-4 border border-cyan-400/40 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-cyan-200">
                Control de Instancias de Calificación (Exclusivo Conducción)
              </h2>
              <p className="text-xs text-slate-400">
                Los docentes sólo pueden cargar o modificar las columnas que se encuentren habilitadas. Preceptores tienen acceso de sólo lectura.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={togglingKey !== null}
                onClick={() => void executeSetAllInstances(true)}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-bold cursor-pointer"
              >
                Habilitar Todas
              </button>
              <button
                type="button"
                disabled={togglingKey !== null}
                onClick={() =>
                  setPendingCloseAction({
                    title: "Confirmar cierre de todos los períodos de cursada",
                    periodLabel: "todas las instancias de Cursada Regular / Intensificación",
                    run: async () => {
                      await executeSetAllInstances(false);
                    },
                  })
                }
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-bold cursor-pointer"
              >
                Cerrar Todas
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {instanceDefs.map((def: any) => {
              const active = Boolean(instances[def.key as GradeInstanceKey]);
              return (
                <button
                  key={def.key}
                  type="button"
                  disabled={togglingKey !== null}
                  onClick={() => handleToggleInstance(def, !active)}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition cursor-pointer ${
                    active
                      ? "bg-emerald-500/15 border-emerald-400/50 text-emerald-100"
                      : "bg-slate-900/80 border-slate-700 text-slate-400"
                  }`}
                >
                  <div>
                    <span className="font-medium leading-tight block">{def.label}</span>
                    {def.periodKey && (
                      <span className="text-[10px] font-mono text-slate-500">{def.periodKey}</span>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                      active ? "bg-emerald-400 text-slate-950" : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {active ? "ABIERTO" : "CERRADO"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {msg && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border ${
            msg.type === "err"
              ? "bg-rose-950/60 border-rose-400/50 text-rose-100"
              : "bg-cyan-950/60 border-cyan-400/40 text-cyan-100"
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Selector de Curso por botones con tonalidades + Materia + Descarga Sábana Preceptoría */}
      <div className="glass-panel rounded-2xl p-4 space-y-3">
        {sections.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400 font-semibold mr-1">Curso:</span>
            {sections.map((sec, idx) => {
              const tone = COURSE_TONES[idx % COURSE_TONES.length];
              const selected = sec.id === selectedSectionId;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => handleSelectSection(sec.id)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer ${tone} ${
                    selected ? "ring-2 ring-white/80 scale-[1.02]" : "opacity-75 hover:opacity-100"
                  }`}
                >
                  {sec.yearLevel}° {sec.divisionLetter}{" "}
                  <span className="font-normal opacity-80">({sec.shift === "MAÑANA" ? "TM" : "TT"})</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <label className="text-xs text-slate-400 font-semibold">Materia:</label>
            <select
              value={courseSubjectId}
              onChange={(e) => setCourseSubjectId(e.target.value)}
              className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm flex-1 min-w-[240px]"
            >
              {filteredSubjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.yearLevel}° {s.divisionLetter} ({s.shift}) — {s.subjectName}
                </option>
              ))}
            </select>
          </div>

          {/* Punto 9: Descarga directa de Planilla Sábana de Doble Entrada + Inasistencias para Preceptores y Conducción */}
          {canDownloadSabana && selectedSectionId && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-400">Planilla Sábana del Curso (al {todayStr}):</span>
              <a
                href={`/api/reports?type=sabana-calificaciones&format=xlsx&sectionId=${selectedSectionId}&date=${todayStr}`}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs"
              >
                <span className="material-symbols-outlined text-sm">table_view</span>
                Sábana Excel
              </a>
              <a
                href={`/api/reports?type=sabana-calificaciones&format=pdf&sectionId=${selectedSectionId}&date=${todayStr}`}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs"
              >
                <span className="material-symbols-outlined text-sm">picture_as_pdf</span>
                Sábana PDF
              </a>
            </div>
          )}
        </div>
      </div>

      {subjects.length === 0 ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-slate-400 text-sm">
          No tiene materias asignadas o habilitadas para consultar en el ciclo lectivo actual.
        </div>
      ) : viewMode === "boletin" ? (
        <div className="space-y-4">
          <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center gap-3">
            <label className="text-xs text-slate-400 font-semibold">Estudiante del aula:</label>
            <select
              value={previewStudentId}
              onChange={(e) => setPreviewStudentId(e.target.value)}
              className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm flex-1 min-w-[260px]"
            >
              {roster.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.lastName}, {s.firstName} — DNI {s.dni} ({s.cursadaCondition})
                </option>
              ))}
            </select>
          </div>
          {previewBoletin && <BoletinTableView boletin={previewBoletin} />}
        </div>
      ) : (
        <div className="glass-panel rounded-2xl overflow-hidden">
          {/* Barra superior idéntica a CALIFICACIONES.png: Guardar / Revertir + Materia + N estudiantes en el aula */}
          <div className="p-4 bg-slate-900/80 border-b border-slate-800 space-y-2.5">
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={saving || !hasChanges}
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-40"
                >
                  <span className="material-symbols-outlined text-base">check</span>
                  {saving ? "Guardando..." : "Guardar"}
                </button>
                <button
                  type="button"
                  disabled={saving || !hasChanges}
                  onClick={handleRevert}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 border border-slate-600 text-slate-200 font-semibold text-xs cursor-pointer disabled:opacity-40"
                >
                  <span className="material-symbols-outlined text-base">undo</span>
                  Revertir
                </button>
                {hasChanges && (
                  <span className="text-xs text-amber-300 font-medium">
                    Hay cambios sin guardar en la planilla.
                  </span>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-slate-100">
                  Materia:{" "}
                  <span className="text-cyan-300">
                    {courseSubjectInfo
                      ? `${courseSubjectInfo.subjectName} — ${courseSubjectInfo.yearLevel}° ${courseSubjectInfo.divisionLetter} (${courseSubjectInfo.shift})`
                      : "—"}
                  </span>
                </p>
                <p className="text-xs text-slate-400">
                  {roster.length} estudiantes en el aula.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                  Cursan: <strong>{conditionCounts.cursa}</strong>
                </span>
                <span className="px-2.5 py-1 rounded-full bg-violet-500/15 text-violet-200 border border-violet-400/30">
                  1ra Vez: <strong>{conditionCounts.primeraVez}</strong>
                </span>
                <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-400/30">
                  Recursan (EDTE): <strong>{conditionCounts.recursa}</strong>
                </span>
              </div>
            </div>
          </div>

      {/* Leyenda normativa clara sobre reglas de aprobación, intensificación 1.°C y promedio exacto */}
      <div className="rounded-xl bg-slate-900/75 border border-cyan-500/30 px-4 py-2.5 text-xs text-slate-300 leading-relaxed">
        <strong className="text-cyan-300">Regla de cierre y promedio exacto (sin redondeo):</strong>{" "}
        1.° y 2.° Cuatrimestre se aprueban con <strong>7 a 10</strong> (sin compensación).{" "}
        <strong>Intensificación 1.° Cuatrimestre</strong> solo admite notas de <strong>7 a 10</strong>.{" "}
        <strong>Diciembre</strong> admite <strong>1 a 10 o CI</strong> (Continúa Intensificando; aprueba con 4 a 10).{" "}
        <strong>Febrero</strong> admite <strong>1 a 10</strong> y pasa a ser la <strong>Calificación Final</strong> (aprobada o desaprobada). Todos los promedios son exactos, sin redondeo.
      </div>

      {/* Tabla anual completa — 7 períodos oficiales */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-slate-900/95 text-slate-200">
                <tr>
                  <th rowSpan={2} className="border border-slate-700/80 px-2.5 py-2.5 text-left min-w-[92px]">
                    Documento
                  </th>
                  <th rowSpan={2} className="border border-slate-700/80 px-3 py-2.5 text-left min-w-[230px]">
                    Nombre
                  </th>
                  <th colSpan={2} className="border border-slate-700/80 px-3 py-2 text-center bg-slate-800/80">
                    1.° Cuatrimestre
                  </th>
                  <th colSpan={3} className="border border-slate-700/80 px-3 py-2 text-center bg-slate-800/80">
                    2.° Cuatrimestre e Intensif. 1.°C
                  </th>
                  <th rowSpan={2} className="border border-slate-700/80 px-2 py-2 text-center min-w-[118px]">
                    <div>6. Diciembre</div>
                    <ColHeaderBadge k="intensifDic" />
                  </th>
                  <th rowSpan={2} className="border border-slate-700/80 px-2 py-2 text-center min-w-[118px]">
                    <div>7. Febrero</div>
                    <ColHeaderBadge k="intensifFeb" />
                  </th>
                  <th rowSpan={2} className="border border-slate-700/80 px-2 py-2 text-center min-w-[108px]">
                    <div>Calificación Final</div>
                    <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-mono uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                      AUTO EXACTA
                    </span>
                  </th>
                  <th rowSpan={2} className="border border-slate-700/80 px-2.5 py-2 text-left min-w-[175px]">
                    <div>Observación 1.°C</div>
                    <ColHeaderBadge k="obsC1" />
                  </th>
                  <th rowSpan={2} className="border border-slate-700/80 px-2.5 py-2 text-left min-w-[175px]">
                    <div>Observación 2.°C</div>
                    <ColHeaderBadge k="obsC2" />
                  </th>
                </tr>
                <tr className="bg-slate-900/85 text-[11px] text-slate-300">
                  <th className="border border-slate-700/80 px-2 py-2 text-center min-w-[98px]">
                    <div>1. 1.° Preinforme</div>
                    <ColHeaderBadge k="c1Prelim" />
                  </th>
                  <th className="border border-slate-700/80 px-2 py-2 text-center min-w-[98px]">
                    <div>2. 1.° Cuatrimestre</div>
                    <ColHeaderBadge k="c1Close" />
                  </th>
                  <th className="border border-slate-700/80 px-2 py-2 text-center min-w-[98px]">
                    <div>3. 2.° Preinforme</div>
                    <ColHeaderBadge k="c2Prelim" />
                  </th>
                  <th className="border border-slate-700/80 px-2 py-2 text-center min-w-[126px]">
                    <div>4. Intensif. 1.° Cuatrim.</div>
                    <ColHeaderBadge k="c2Intensif1c" />
                  </th>
                  <th className="border border-slate-700/80 px-2 py-2 text-center min-w-[98px]">
                    <div>5. 2.° Cuatrimestre</div>
                    <ColHeaderBadge k="c2Close" />
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-800/70">
                {roster.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-4 py-8 text-center text-slate-400">
                      No hay estudiantes matriculados ni recursantes asignados en esta materia.
                    </td>
                  </tr>
                ) : (
                  roster.map((s) => {
                    const row = edits[s.id] ?? EMPTY_ROW;
                    const seqLocks = getSequentialGradeLocks({
                      c1Prelim: row.c1Prelim || null,
                      c1Close: row.c1Close ? Number(row.c1Close) : null,
                      c2Prelim: row.c2Prelim || null,
                      c2Intensif1c: row.c2Intensif1c || null,
                      c2Close: row.c2Close ? Number(row.c2Close) : null,
                      intensifDic: row.intensifDic || null,
                      intensifFeb: row.intensifFeb || null,
                    });
                    return (
                      <tr
                        key={s.id}
                        className={
                          s.cursadaCondition === "RECURSA"
                            ? "bg-amber-950/15 hover:bg-amber-950/25"
                            : "hover:bg-slate-800/35"
                        }
                      >
                        <td className="border border-slate-800/90 px-2.5 py-2 font-mono text-slate-300">
                          {s.dni}
                        </td>
                        <td className="border border-slate-800/90 px-3 py-2">
                          <div className="font-semibold text-slate-100 flex items-center gap-1.5 flex-wrap">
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
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-mono text-slate-400">{s.legajo}</span>
                            <CursadaBadge
                              condition={s.cursadaCondition}
                              originCourseLabel={s.originCourseLabel}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewStudentId(s.id);
                                setViewMode("boletin");
                              }}
                              className="text-[10px] text-sky-300 underline cursor-pointer ml-auto"
                            >
                              Boletín
                            </button>
                          </div>
                        </td>

                        {/* 1°C Valoración Preliminar */}
                        <td className="border border-slate-800/90 px-1.5 py-1.5 text-center">
                          <select
                            disabled={!isColumnEditable("c1Prelim")}
                            value={row.c1Prelim}
                            onChange={(e) => updateCell(s.id, "c1Prelim", e.target.value)}
                            className="w-full min-h-[34px] rounded-lg bg-slate-900 border border-slate-700 px-1.5 text-xs text-center disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <option value="">—</option>
                            {PRELIM_OPTIONS.map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* 1°C Calificación Cierre */}
                        <td className="border border-slate-800/90 px-1.5 py-1.5 text-center">
                          <select
                            disabled={!isColumnEditable("c1Close") || !seqLocks.c1Close.allowed}
                            title={seqLocks.c1Close.reason ?? undefined}
                            value={row.c1Close}
                            onChange={(e) => updateCell(s.id, "c1Close", e.target.value)}
                            className="w-full min-h-[34px] rounded-lg bg-slate-900 border border-slate-700 px-1.5 text-xs font-mono font-bold text-center disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <option value="">—</option>
                            {NUMERIC_1_10.map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* 2°C Valoración Preliminar */}
                        <td className="border border-slate-800/90 px-1.5 py-1.5 text-center">
                          <select
                            disabled={!isColumnEditable("c2Prelim") || !seqLocks.c2Prelim.allowed}
                            title={seqLocks.c2Prelim.reason ?? undefined}
                            value={row.c2Prelim}
                            onChange={(e) => updateCell(s.id, "c2Prelim", e.target.value)}
                            className="w-full min-h-[34px] rounded-lg bg-slate-900 border border-slate-700 px-1.5 text-xs text-center disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <option value="">—</option>
                            {PRELIM_OPTIONS.map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* 2°C Intensificación 1C durante 2C */}
                        <td className="border border-slate-800/90 px-1.5 py-1.5 text-center">
                          <select
                            disabled={!isColumnEditable("c2Intensif1c") || !seqLocks.c2Intensif1c.allowed}
                            title={seqLocks.c2Intensif1c.reason ?? undefined}
                            value={row.c2Intensif1c}
                            onChange={(e) => updateCell(s.id, "c2Intensif1c", e.target.value)}
                            className="w-full min-h-[34px] rounded-lg bg-slate-900 border border-slate-700 px-1.5 text-xs text-center disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <option value="">—</option>
                            {INTENSIF_1C_OPTIONS.map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* 2°C Calificación Cierre */}
                        <td className="border border-slate-800/90 px-1.5 py-1.5 text-center">
                          <select
                            disabled={!isColumnEditable("c2Close") || !seqLocks.c2Close.allowed}
                            title={seqLocks.c2Close.reason ?? undefined}
                            value={row.c2Close}
                            onChange={(e) => updateCell(s.id, "c2Close", e.target.value)}
                            className="w-full min-h-[34px] rounded-lg bg-slate-900 border border-slate-700 px-1.5 text-xs font-mono font-bold text-center disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <option value="">—</option>
                            {NUMERIC_1_10.map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* Intensificación Diciembre */}
                        <td className="border border-slate-800/90 px-1.5 py-1.5 text-center">
                          <select
                            disabled={!isColumnEditable("intensifDic") || !seqLocks.intensifDic.allowed}
                            title={seqLocks.intensifDic.reason ?? undefined}
                            value={row.intensifDic === "Continúa intensificando" ? "CI" : row.intensifDic}
                            onChange={(e) => updateCell(s.id, "intensifDic", e.target.value)}
                            className="w-full min-h-[34px] rounded-lg bg-slate-900 border border-slate-700 px-1.5 text-xs font-mono text-center disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <option value="">—</option>
                            {INTENSIF_DIC_OPTIONS.map((o) => (
                              <option key={o} value={o}>
                                {o === "CI" ? "CI (Cont. Intensif.)" : o}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* Intensificación Febrero */}
                        <td className="border border-slate-800/90 px-1.5 py-1.5 text-center">
                          <select
                            disabled={!isColumnEditable("intensifFeb") || !seqLocks.intensifFeb.allowed}
                            title={seqLocks.intensifFeb.reason ?? undefined}
                            value={row.intensifFeb}
                            onChange={(e) => updateCell(s.id, "intensifFeb", e.target.value)}
                            className="w-full min-h-[34px] rounded-lg bg-slate-900 border border-slate-700 px-1.5 text-xs font-mono text-center disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <option value="">—</option>
                            {INTENSIF_FEB_OPTIONS.map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* Calificación Final (Automática, promedio exacto SIN redondeo) */}
                        <td className="border border-slate-800/90 px-1.5 py-1.5 text-center">
                          {(() => {
                            const cl = computeAnnualClosure({
                              c1Prelim: row.c1Prelim || null,
                              c1Close: row.c1Close ? Number(row.c1Close) : null,
                              c2Prelim: row.c2Prelim || null,
                              c2Intensif1c: row.c2Intensif1c || null,
                              c2Close: row.c2Close ? Number(row.c2Close) : null,
                              intensifDic: row.intensifDic || null,
                              intensifFeb: row.intensifFeb || null,
                              obsC1: row.obsC1 || null,
                              obsC2: row.obsC2 || null,
                            });
                            if (cl.finalGrade !== null) {
                              const ok = cl.finalGrade >= 4;
                              return (
                                <div className="space-y-0.5">
                                  <span
                                    className={`inline-block font-mono font-bold text-sm ${
                                      ok ? "text-emerald-300" : "text-rose-300"
                                    }`}
                                  >
                                    {formatExactGrade(cl.finalGrade, true)}
                                  </span>
                                  <div className="text-[9px] font-mono uppercase text-slate-400">
                                    {cl.stage === "APROBADA_CURSADA"
                                      ? "Directa"
                                      : cl.stage === "APROBADA_INTENSIF_1C"
                                        ? "Int. 1°C"
                                        : cl.stage === "APROBADA_DICIEMBRE"
                                          ? "Dic."
                                          : cl.stage === "APROBADA_FEBRERO"
                                            ? "Feb. (Aprob.)"
                                            : "Feb. (Desapr.)"}
                                  </div>
                                </div>
                              );
                            }
                            if (row.intensifFeb === "Ausente" || row.intensifFeb === "AUS") {
                              return (
                                <div className="space-y-0.5">
                                  <span className="inline-block font-mono font-bold text-xs text-rose-300">
                                    Ausente
                                  </span>
                                  <div className="text-[9px] font-mono uppercase text-slate-400">Feb. (Aus.)</div>
                                </div>
                              );
                            }
                            return (
                              <span className="text-[10px] font-mono uppercase text-amber-300/90">
                                {cl.stage === "PASE_DICIEMBRE"
                                  ? "→ Diciembre"
                                  : cl.stage === "PASE_FEBRERO"
                                    ? "→ Febrero"
                                    : cl.stage === "PENDIENTE_MESA"
                                      ? "→ Mesa"
                                      : "—"}
                              </span>
                            );
                          })()}
                        </td>

                        {/* Observación Cuatrimestre 1 */}
                        <td className="border border-slate-800/90 px-1.5 py-1.5">
                          <textarea
                            rows={2}
                            disabled={!isColumnEditable("obsC1")}
                            value={row.obsC1}
                            onChange={(e) => updateCell(s.id, "obsC1", e.target.value)}
                            placeholder="Observación 1°C..."
                            className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1 text-xs resize-y disabled:opacity-50 disabled:cursor-not-allowed"
                          />
                        </td>

                        {/* Observación Cuatrimestre 2 */}
                        <td className="border border-slate-800/90 px-1.5 py-1.5">
                          <textarea
                            rows={2}
                            disabled={!isColumnEditable("obsC2")}
                            value={row.obsC2}
                            onChange={(e) => updateCell(s.id, "obsC2", e.target.value)}
                            placeholder="Observación 2°C..."
                            className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1 text-xs resize-y disabled:opacity-50 disabled:cursor-not-allowed"
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Barra inferior de guardado y exportación PDF */}
          {roster.length > 0 && (
            <div className="p-4 bg-slate-900/80 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-400">
                Total en planilla: <strong>{roster.length}</strong> estudiantes.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                {courseSubjectId && (
                  <a
                    href={`/api/grades?courseSubjectId=${courseSubjectId}&pdf=true`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-bold text-xs hover:bg-cyan-500/30"
                  >
                    <span className="material-symbols-outlined text-base">picture_as_pdf</span>
                    Exportar Planilla PDF (c/ Tablas Resumen)
                  </a>
                )}
                {canEdit && (
                  openCount === 0 ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-400 flex items-center gap-1">
                        <span className="material-symbols-outlined text-[15px]">lock</span>
                        Período cerrado – Solo lectura
                      </span>
                      <button
                        type="button"
                        disabled
                        className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-slate-700/80 border border-slate-600 text-slate-300 font-bold text-xs cursor-not-allowed opacity-75"
                      >
                        <span className="material-symbols-outlined text-base">lock</span>
                        Guardar Planilla
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={saving || !hasChanges}
                        onClick={handleRevert}
                        className="px-4 py-2 rounded-lg bg-slate-800 border border-slate-600 text-slate-200 font-semibold text-xs cursor-pointer disabled:opacity-40"
                      >
                        Revertir
                      </button>
                      <button
                        type="button"
                        disabled={saving || !hasChanges}
                        onClick={handleSave}
                        className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-40"
                      >
                        <span className="material-symbols-outlined text-base">save</span>
                        {saving ? "Guardando..." : "Guardar Planilla"}
                      </button>
                    </>
                  )
                )}
              </div>
            </div>
          )}

          {/* Tablas Resumen Automáticas al pie de la Planilla (con page-break-inside: avoid) */}
          {summaryTables && (
            <div className="p-5 bg-slate-950/60 border-t border-slate-800 grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Tabla 1: Resumen de Trayectorias y Calificaciones */}
              <div
                className="xl:col-span-8 rounded-xl border border-slate-700/80 overflow-hidden bg-slate-900/70 break-inside-avoid"
                style={{ pageBreakInside: "avoid", breakInside: "avoid" }}
              >
                <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-200">
                    Tabla 1: Resumen de Trayectorias y Calificaciones
                  </h3>
                  <span className="text-[10px] font-mono text-slate-400">
                    Cierre vertical exacto (Res. 1650/24)
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-slate-900/90 text-slate-300 uppercase text-[10px]">
                      <tr>
                        <th className="border border-slate-800 px-3 py-2 text-left">Indicador</th>
                        <th className="border border-slate-800 px-3 py-2 text-center">1º C</th>
                        <th className="border border-slate-800 px-3 py-2 text-center">2º C</th>
                        <th className="border border-slate-800 px-3 py-2 text-center">DIC</th>
                        <th className="border border-slate-800 px-3 py-2 text-center">FEB-MAR</th>
                        <th className="border border-slate-800 px-3 py-2 text-center bg-cyan-950/50 text-cyan-200">
                          TOTALES
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="font-bold bg-slate-900/50">
                        <td className="border border-slate-800 px-3 py-2 text-white">TOTAL DE ESTUDIANTES</td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono">
                          {summaryTables.trayectorias.c1.totalEstudiantes}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono">
                          {summaryTables.trayectorias.c2.totalEstudiantes}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono">
                          {summaryTables.trayectorias.dic.totalEstudiantes}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono">
                          {summaryTables.trayectorias.febMar.totalEstudiantes}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono bg-cyan-950/40 text-cyan-200">
                          {summaryTables.trayectorias.totales.totalEstudiantes}
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-slate-800 px-3 py-2 text-emerald-300 font-semibold">
                          APROBADAS/OS
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono text-emerald-300">
                          {summaryTables.trayectorias.c1.aprobados}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono text-emerald-300">
                          {summaryTables.trayectorias.c2.aprobados}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono text-emerald-300">
                          {summaryTables.trayectorias.dic.aprobados}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono text-emerald-300">
                          {summaryTables.trayectorias.febMar.aprobados}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono font-bold bg-cyan-950/40 text-emerald-300">
                          {summaryTables.trayectorias.totales.aprobados}
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-slate-800 px-3 py-2 text-rose-300 font-semibold">
                          DESAPROBADAS/OS
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono text-rose-300">
                          {summaryTables.trayectorias.c1.desaprobados}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono text-rose-300">
                          {summaryTables.trayectorias.c2.desaprobados}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono text-rose-300">
                          {summaryTables.trayectorias.dic.desaprobados}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono text-rose-300">
                          {summaryTables.trayectorias.febMar.desaprobados}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono font-bold bg-cyan-950/40 text-rose-300">
                          {summaryTables.trayectorias.totales.desaprobados}
                        </td>
                      </tr>
                      <tr>
                        <td className="border border-slate-800 px-3 py-2 text-amber-200 font-semibold">
                          SIN EVALUAR <span className="text-[10px] font-normal text-slate-400">(0 presentes)</span>
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono text-amber-200">
                          {summaryTables.trayectorias.c1.sinEvaluar}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono text-amber-200">
                          {summaryTables.trayectorias.c2.sinEvaluar}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono text-amber-200">
                          {summaryTables.trayectorias.dic.sinEvaluar}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono text-amber-200">
                          {summaryTables.trayectorias.febMar.sinEvaluar}
                        </td>
                        <td className="border border-slate-800 px-3 py-2 text-center font-mono font-bold bg-cyan-950/40 text-amber-200">
                          {summaryTables.trayectorias.totales.sinEvaluar}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Tabla 2: Resumen de Dictado de Clases */}
              <div
                className="xl:col-span-4 rounded-xl border border-slate-700/80 overflow-hidden bg-slate-900/70 break-inside-avoid h-fit"
                style={{ pageBreakInside: "avoid", breakInside: "avoid" }}
              >
                <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-violet-200">
                    Tabla 2: Resumen de Dictado de Clases
                  </h3>
                </div>
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-slate-900/90 text-slate-300 uppercase text-[10px]">
                    <tr>
                      <th className="border border-slate-800 px-3 py-2 text-left">Indicador de Dictado</th>
                      <th className="border border-slate-800 px-3 py-2 text-center">1º C</th>
                      <th className="border border-slate-800 px-3 py-2 text-center">2º C</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-slate-800 px-3 py-2.5 font-semibold text-white">
                        TOTAL DE CLASES DE LA MATERIA
                      </td>
                      <td className="border border-slate-800 px-3 py-2.5 text-center font-mono font-bold">
                        {summaryTables.dictadoClases.c1.totalClases}
                      </td>
                      <td className="border border-slate-800 px-3 py-2.5 text-center font-mono font-bold">
                        {summaryTables.dictadoClases.c2.totalClases}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-800 px-3 py-2.5 font-semibold text-emerald-300">
                        CLASES EFECTIVAMENTE DADAS
                      </td>
                      <td className="border border-slate-800 px-3 py-2.5 text-center font-mono font-bold text-emerald-300">
                        {summaryTables.dictadoClases.c1.clasesDadas}
                      </td>
                      <td className="border border-slate-800 px-3 py-2.5 text-center font-mono font-bold text-emerald-300">
                        {summaryTables.dictadoClases.c2.clasesDadas}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingCloseAction)}
        title={pendingCloseAction?.title ?? "Confirmar cierre de período"}
        tone="warning"
        busy={closingBusy}
        confirmLabel="Sí, cerrar período"
        description={
          <p>
            Vas a cerrar el período <strong className="text-white">{pendingCloseAction?.periodLabel}</strong>. A partir
            de este momento, los docentes pasarán a <strong className="text-amber-200">modo solo lectura</strong> y no
            podrán cargar ni modificar calificaciones hasta que Conducción vuelva a abrirlo.
          </p>
        }
        onCancel={() => setPendingCloseAction(null)}
        onConfirm={async () => {
          if (!pendingCloseAction) return;
          setClosingBusy(true);
          try {
            await pendingCloseAction.run();
          } finally {
            setClosingBusy(false);
            setPendingCloseAction(null);
          }
        }}
      />
    </div>
  );
}
