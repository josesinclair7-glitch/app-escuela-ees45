"use client";

import { useEffect, useState } from "react";
import PpiBadge from "@/components/PpiBadge";
import ConfirmModal from "@/components/ConfirmModal";
import { useSearchParams } from "next/navigation";

interface Section {
  id: string;
  yearLevel: number;
  divisionLetter: string;
  divisionNumber: number;
  shift: string;
}

interface StudentRow {
  id: string;
  legajo: string;
  lastName: string;
  firstName: string;
  dni: string;
  status: string;
  hasInclusionProject?: boolean;
  dataUpdated?: boolean;
  dataUpdatedAt?: string | null;
  entryDate?: string | null;
  exitDate?: string | null;
  originSchool?: string | null;
  destinationSchool?: string | null;
  sectionId: string | null;
  yearLevel: number | null;
  divisionLetter: string | null;
  shift: string | null;
  condition: string | null;
  exitStatus:
    | "ACTIVO"
    | "EGRESO"
    | "EGRESADO TITULADO"
    | "EGRESADO COMPLETA CARRERA"
    | "PASE"
    | "DESVINCULACIÓN";
  exitDetail: string;
  lastHistoricalLabel: string | null;
}

const EXIT_BADGES: Record<string, string> = {
  ACTIVO: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
  EGRESO: "bg-cyan-500/15 text-cyan-300 border-cyan-500/35",
  "EGRESADO TITULADO": "bg-cyan-500/15 text-cyan-300 border-cyan-500/35",
  "EGRESADO COMPLETA CARRERA": "bg-violet-500/15 text-violet-300 border-violet-500/35",
  PASE: "bg-amber-500/15 text-amber-300 border-amber-500/35",
  DESVINCULACIÓN: "bg-rose-500/15 text-rose-300 border-rose-500/35",
};

export default function MatriculacionPage() {
  const sp = useSearchParams();
  const [forbidden, setForbidden] = useState(false);
  const [userRole, setUserRole] = useState<string>("");
  const [canEdit, setCanEdit] = useState(false);
  const [canManageMatricula, setCanManageMatricula] = useState(false);
  const [sections, setSections] = useState<Section[]>([]);
  const [cycles, setCycles] = useState<{ id: string; year: number; status: string }[]>([]);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [year, setYear] = useState("");
  const [sectionId, setSectionId] = useState(sp.get("sectionId") ?? "");
  const [shift, setShift] = useState("");
  const [exitFilter, setExitFilter] = useState("");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  // Modal Agregar Estudiante / Registrar Ingreso (con calendario y escuela de origen)
  const todayIso = new Date().toISOString().slice(0, 10);
  const [showAdd, setShowAdd] = useState(false);
  const [ingresoMode, setIngresoMode] = useState<"nuevo" | "existente">("nuevo");
  const [reentryStudentId, setReentryStudentId] = useState("");
  const [newStu, setNewStu] = useState({
    lastName: "",
    firstName: "",
    dni: "",
    birthDate: "",
    sex: "Mujer",
    address: "",
    mobile: "",
    sectionId: "",
    entryDate: todayIso,
    originSchool: "",
    guardianLastName: "",
    guardianFirstName: "",
    guardianRelationship: "Madre",
    guardianPhone: "",
    guardianDni: "",
  });

  // Legajo Drawer
  const [selectedId, setSelectedId] = useState<string | null>(sp.get("student"));
  const [legajo, setLegajo] = useState<any>(null);
  const [legajoEmailDraft, setLegajoEmailDraft] = useState("");
  const [savingLegajoEmail, setSavingLegajoEmail] = useState(false);
  const [moveType, setMoveType] = useState("cambio_seccion");
  const [moveSection, setMoveSection] = useState("");
  const [moveReason, setMoveReason] = useState("");

  // Modal Registrar Salida / Pase (con selector Curso -> Estudiante, calendario, escuela de destino y Generar Pase PDF)
  const [showExitModal, setShowExitModal] = useState(false);
  const [exitTarget, setExitTarget] = useState<StudentRow | null>(null);
  const [exitSectionId, setExitSectionId] = useState<string>("");
  const [exitStudentId, setExitStudentId] = useState<string>("");
  const [exitDate, setExitDate] = useState<string>(todayIso);
  const [exitType, setExitType] = useState<"egreso" | "pase" | "desvinculacion">("pase");
  const [exitOtherSchool, setExitOtherSchool] = useState("");
  const [exitReason, setExitReason] = useState("");
  const [showErrorDelete, setShowErrorDelete] = useState(false);
  // Fase 19 Módulo 6: Confirmaciones previas de alto impacto (Registrar Salida / Desmarcar Actualización de datos)
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [exitSaving, setExitSaving] = useState(false);
  const [pendingUncheckData, setPendingUncheckData] = useState<{ studentId: string; studentName: string } | null>(null);

  // Fase 4 Punto 4: Integración de Matriculador (Google Drive)
  const [driveConfig, setDriveConfig] = useState<any>({
    folderUrl: "https://drive.google.com/drive/folders/1PoaZ92PAzpWRVmfy5TSDoEr0S51dpmDg",
    folderId: "1PoaZ92PAzpWRVmfy5TSDoEr0S51dpmDg",
    directFileUrl: "",
    autoSyncEnabled: true,
    lastSyncAt: null,
    lastFileName: null,
    lastStats: null,
  });
  const [serviceAccountEmail, setServiceAccountEmail] = useState<string | null>(null);
  const [syncingDrive, setSyncingDrive] = useState(false);
  const [showDriveSettings, setShowDriveSettings] = useState(false);
  const [driveFileUpload, setDriveFileUpload] = useState<File | null>(null);

  async function loadDriveSyncInfo(triggerSilentCheck = false) {
    try {
      const r = await fetch("/api/matriculador-sync", { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json();
      if (d.config) setDriveConfig(d.config);
      if (d.serviceAccountEmail) setServiceAccountEmail(d.serviceAccountEmail);

      if (triggerSilentCheck && d.canSync && d.config?.autoSyncEnabled !== false) {
        const sr = await fetch("/api/matriculador-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ silentAutoCheck: true }),
        });
        if (sr.ok) {
          const sd = await sr.json();
          if (sd.ok && !sd.skipped && sd.config) {
            setDriveConfig(sd.config);
            loadAll();
          }
        }
      }
    } catch {
      // ignorar errores silenciosos de consulta inicial
    }
  }

  async function handleSyncFromDrive() {
    setSyncingDrive(true);
    setMessage(null);
    try {
      const res = await fetch("/api/matriculador-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          folderUrl: driveConfig.folderUrl,
          directFileUrl: driveConfig.directFileUrl,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        if (d.config) setDriveConfig(d.config);
        setShowDriveSettings(true);
        setMessage(d.error || "No se pudo sincronizar automáticamente desde Google Drive.");
      } else {
        setDriveConfig(d.config);
        const st = d.stats;
        setMessage(
          `Sincronización completada desde Google Drive (${d.config?.lastFileName ?? "Matriculador"}): ` +
            `${st.totalProcessed} legajos procesados (${st.inserted} altas nuevas, ${st.updated} legajos sincronizados, ${st.sectionChanges} cambios de sección).`,
        );
        loadAll();
      }
    } finally {
      setSyncingDrive(false);
    }
  }

  async function handleSaveDriveSettings(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/matriculador-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "config",
        folderUrl: driveConfig.folderUrl,
        directFileUrl: driveConfig.directFileUrl,
        autoSyncEnabled: driveConfig.autoSyncEnabled,
      }),
    });
    const d = await res.json();
    if (res.ok && d.config) {
      setDriveConfig(d.config);
      setMessage("Configuración de carpeta de referencia Matriculador (Google Drive) guardada.");
    }
  }

  async function handleUploadDriveSnapshot(e: React.FormEvent) {
    e.preventDefault();
    if (!driveFileUpload) return;
    setSyncingDrive(true);
    setMessage(null);
    try {
      const fd = new FormData();
      fd.append("file", driveFileUpload);
      const res = await fetch("/api/matriculador-sync", { method: "POST", body: fd });
      const d = await res.json();
      if (!res.ok) {
        setMessage(`Error al sincronizar archivo: ${d.error}`);
      } else {
        setDriveConfig(d.config);
        setDriveFileUpload(null);
        const st = d.stats;
        setMessage(
          `Legajos sincronizados con archivo Matriculador (${d.config?.lastFileName}): ` +
            `${st.totalProcessed} estudiantes procesados (${st.inserted} nuevos, ${st.updated} actualizados, ${st.sectionChanges} cambios de curso).`,
        );
        loadAll();
      }
    } finally {
      setSyncingDrive(false);
    }
  }

  async function loadAll() {
    setLoading(true);
    const params = new URLSearchParams();
    if (year) params.set("year", year);
    if (sectionId) params.set("sectionId", sectionId);
    if (shift) params.set("shift", shift);
    if (exitFilter) params.set("exitStatus", exitFilter);
    if (q) params.set("q", q);

    const res = await fetch(`/api/students?${params.toString()}`);
    if (res.status === 403) {
      setForbidden(true);
      setLoading(false);
      return;
    }
    const data = await res.json();
    setStudents(data.students ?? []);
    setUserRole(data.role ?? "");
    setCanEdit(Boolean(data.canEdit));
    setCanManageMatricula(Boolean(data.canManageMatricula ?? (data.role === "conduccion" || data.role === "preceptor")));

    const sRes = await fetch(year ? `/api/sections?year=${year}` : "/api/sections");
    if (sRes.ok) {
      const sData = await sRes.json();
      setSections(sData.sections ?? []);
      setCycles(sData.cycles ?? []);
      if (!newStu.sectionId && sData.sections?.[0]?.id) {
        setNewStu((prev) => ({ ...prev, sectionId: sData.sections[0].id }));
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    // Fase 5 Módulo 6 + Fase 11 Módulo 3: Fuente de datos principal EXCLUSIVA de Conducción (oculta y bloqueada para Preceptor y EOE)
    if (userRole === "conduccion") {
      loadDriveSyncInfo(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userRole]);

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, sectionId, shift, exitFilter, q]);

  useEffect(() => {
    if (!selectedId) {
      setLegajo(null);
      return;
    }
    fetch(`/api/students/${selectedId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        setLegajo(d);
        setLegajoEmailDraft(d?.student?.email ?? "");
      });
  }, [selectedId]);

  if (forbidden) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center border-rose-500/40 space-y-2">
        <span className="material-symbols-outlined text-rose-400 text-4xl">lock</span>
        <h1 className="text-xl font-bold text-rose-300">Acceso Restringido</h1>
        <p className="text-sm text-slate-300">
          El módulo de Matriculación y Legajos Digitales está habilitado exclusivamente para Conducción, Preceptoría y EOE.
        </p>
      </div>
    );
  }

  async function executeToggleDataUpdated(studentId: string, nextVal: boolean) {
    if (!canManageMatricula) return;
    // Optimistic update en tabla y legajo abierto
    setStudents((prev) => prev.map((s) => (s.id === studentId ? { ...s, dataUpdated: nextVal } : s)));
    if (legajo?.student?.id === studentId) {
      setLegajo((prev: any) => ({ ...prev, student: { ...prev.student, dataUpdated: nextVal } }));
    }
    const res = await fetch(`/api/students/${studentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "toggle_data_updated", dataUpdated: nextVal }),
    });
    if (!res.ok) {
      loadAll();
    } else {
      setMessage(
        nextVal
          ? 'Se registró "Actualización de datos" completada en el legajo digital del estudiante.'
          : 'Se desmarcó "Actualización de datos" en el legajo digital.',
      );
    }
  }

  async function handleToggleDataUpdated(studentId: string, nextVal: boolean) {
    if (!canManageMatricula) return;
    if (!nextVal) {
      const st =
        students.find((s) => s.id === studentId) ??
        (legajo?.student?.id === studentId ? legajo.student : null);
      setPendingUncheckData({
        studentId,
        studentName: st ? `${st.lastName}, ${st.firstName}` : "el estudiante",
      });
      return;
    }
    await executeToggleDataUpdated(studentId, true);
  }

  function openExitModalForStudent(stu?: StudentRow | null) {
    if (stu) {
      setExitTarget(stu);
      setExitSectionId(stu.sectionId ?? (sections[0]?.id ?? ""));
      setExitStudentId(stu.id);
      setExitOtherSchool(stu.destinationSchool ?? "");
      setExitDate(stu.exitDate ?? todayIso);
    } else {
      const defaultSec = sectionId || sections[0]?.id || "";
      setExitTarget(null);
      setExitSectionId(defaultSec);
      setExitStudentId("");
      setExitOtherSchool("");
      setExitDate(todayIso);
    }
    setExitType("pase");
    setExitReason("");
    setShowErrorDelete(false);
    setShowExitModal(true);
  }

  async function handleCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const payload =
      ingresoMode === "existente"
        ? {
            existingStudentId: reentryStudentId,
            sectionId: newStu.sectionId,
            entryDate: newStu.entryDate || todayIso,
            originSchool: newStu.originSchool || null,
          }
        : {
            lastName: newStu.lastName,
            firstName: newStu.firstName,
            dni: newStu.dni,
            birthDate: newStu.birthDate || null,
            sex: newStu.sex,
            address: newStu.address || null,
            mobile: newStu.mobile || null,
            sectionId: newStu.sectionId,
            entryDate: newStu.entryDate || todayIso,
            originSchool: newStu.originSchool || null,
            guardian: newStu.guardianLastName
              ? {
                  lastName: newStu.guardianLastName,
                  firstName: newStu.guardianFirstName,
                  relationship: newStu.guardianRelationship,
                  phone: newStu.guardianPhone || null,
                  dni: newStu.guardianDni || null,
                }
              : undefined,
          };

    const res = await fetch("/api/students", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const d = await res.json();
    if (!res.ok) {
      setMessage(`Error: ${d.error}`);
      return;
    }
    setMessage(
      `Ingreso registrado con fecha ${newStu.entryDate || todayIso}${
        newStu.originSchool ? ` (Escuela origen: ${newStu.originSchool})` : ""
      }. Legajo: ${d.student.legajo}. Impactado en estadísticas y Tablero Institucional.`,
    );
    setShowAdd(false);
    setReentryStudentId("");
    setNewStu((p) => ({
      ...p,
      lastName: "",
      firstName: "",
      dni: "",
      originSchool: "",
      guardianLastName: "",
      guardianFirstName: "",
    }));
    loadAll();
  }

  async function handleRegisterExit() {
    const targetId = exitTarget?.id || exitStudentId;
    if (!targetId) {
      setMessage("Seleccione el curso y el estudiante para registrar la salida.");
      return;
    }
    const targetObj = exitTarget ?? students.find((s) => s.id === targetId) ?? null;
    const res = await fetch(`/api/students/${targetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        movementType: exitType,
        movementDate: exitDate || todayIso,
        fromSectionId: exitSectionId || targetObj?.sectionId || null,
        otherSchool: exitOtherSchool || null,
        reason: exitReason || `Salida por ${exitType.toUpperCase()} archivada en legajo`,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMessage(`Error al registrar salida: ${d.error}`);
      return;
    }
    setMessage(
      `Salida (${exitType.toUpperCase()}) registrada con fecha ${exitDate || todayIso} para ${
        targetObj ? `${targetObj.lastName}, ${targetObj.firstName}` : "el estudiante"
      }. Impactada automáticamente en matrícula activa, días hábiles y Tablero Institucional.`,
    );
    setShowExitModal(false);
    setExitTarget(null);
    setExitReason("");
    setShowErrorDelete(false);
    loadAll();
  }

  async function handleErrorOfLoadDelete() {
    if (!exitTarget) return;
    const res = await fetch(`/api/students/${exitTarget.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: exitReason || "Eliminación por error de carga administrativa" }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMessage(`Error al eliminar: ${d.error}`);
      return;
    }
    setMessage(`Registro ${exitTarget.legajo} eliminado por error de carga (auditado).`);
    setExitTarget(null);
    setExitReason("");
    setShowErrorDelete(false);
    if (selectedId === exitTarget.id) setSelectedId(null);
    loadAll();
  }

  async function handleMovement() {
    if (!selectedId) return;
    const res = await fetch(`/api/students/${selectedId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        movementType: moveType,
        toSectionId: moveSection || undefined,
        reason: moveReason || undefined,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setMessage(`Error en movimiento: ${d.error}`);
      return;
    }
    setMessage("Movimiento institucional registrado en el legajo.");
    setMoveReason("");
    loadAll();
    const fresh = await fetch(`/api/students/${selectedId}`).then((r) => r.json());
    setLegajo(fresh);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Matriculación, Archivo Histórico y Legajos Digitales</h1>
          <p className="text-sm text-slate-400">
            Acceso exclusivo Conducción, Preceptoría y EOE. Todos los estudiantes quedan archivados permanentemente para consulta en años futuros.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <>
              <a
                href={`/api/reports?type=matricula&format=xlsx${sectionId ? `&sectionId=${sectionId}` : ""}`}
                className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[18px]">table_view</span>
                <span>Excel</span>
              </a>
              <a
                href={`/api/reports?type=matricula&format=pdf${sectionId ? `&sectionId=${sectionId}` : ""}`}
                className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
                <span>Listado PDF</span>
              </a>
            </>
          )}
          {canManageMatricula && (
            <>
              <button
                type="button"
                onClick={() => setShowAdd(true)}
                className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-600 text-slate-950 font-semibold text-sm flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">person_add</span>
                <span>Agregar Estudiante</span>
              </button>
              <button
                type="button"
                onClick={() => openExitModalForStudent(null)}
                className="min-h-[42px] px-4 rounded-xl bg-amber-400 text-slate-950 font-bold text-sm flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">person_remove</span>
                <span>Registrar Salida</span>
              </button>
            </>
          )}
        </div>
      </div>

      {message && (
        <div className="rounded-xl bg-cyan-950/60 border border-cyan-400/40 px-4 py-3 text-sm text-cyan-100 flex items-center justify-between gap-3">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage(null)} className="text-xs underline cursor-pointer shrink-0">
            Cerrar
          </button>
        </div>
      )}

      {/* Fase 4 Punto 4 + Fase 11 Módulo 3: Fuente de datos principal EXCLUSIVA de Conducción (oculta para Preceptor y EOE) */}
      {userRole === "conduccion" && (
      <div className="glass-panel rounded-2xl p-4 border border-emerald-400/35 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="material-symbols-outlined text-emerald-300 text-2xl mt-0.5">cloud_sync</span>
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-white">
                  Fuente de Datos Principal: Matriculador Google Drive (E.E.S. N° 45)
                </h2>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/35">
                  SINCRONIZACIÓN DE LEGAJOS
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Carpeta oficial vinculada:{" "}
                <a
                  href={driveConfig.folderUrl || "https://drive.google.com/drive/folders/1PoaZ92PAzpWRVmfy5TSDoEr0S51dpmDg"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-cyan-300 underline font-mono break-all"
                >
                  {driveConfig.folderUrl || "https://drive.google.com/drive/folders/1PoaZ92PAzpWRVmfy5TSDoEr0S51dpmDg"}
                </a>
              </p>
              <p className="text-[11px] font-mono text-slate-400">
                {driveConfig.lastSyncAt
                  ? `Última sincronización: ${new Date(driveConfig.lastSyncAt).toLocaleString("es-AR")} · Archivo: ${
                      driveConfig.lastFileName ?? "Matriculador"
                    } · Procesados: ${driveConfig.lastStats?.totalProcessed ?? 0} (Nuevos: ${
                      driveConfig.lastStats?.inserted ?? 0
                    }, Actualizados: ${driveConfig.lastStats?.updated ?? 0})`
                  : "Listo para sincronizar legajos y datos base desde el archivo Matriculador alojado en Google Drive."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={driveConfig.folderUrl || "https://drive.google.com/drive/folders/1PoaZ92PAzpWRVmfy5TSDoEr0S51dpmDg"}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-3.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[17px]">folder_open</span>
              <span>Abrir Carpeta Drive</span>
            </a>

            {canEdit && (
              <>
                <button
                  type="button"
                  disabled={syncingDrive}
                  onClick={handleSyncFromDrive}
                  className="min-h-[38px] px-4 rounded-xl bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[18px]">sync</span>
                  <span>{syncingDrive ? "Sincronizando..." : "Sincronizar desde Drive"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowDriveSettings((v) => !v)}
                  className="min-h-[38px] px-3 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[17px]">tune</span>
                  <span>Opciones / Subir Copia</span>
                </button>
              </>
            )}
          </div>
        </div>

        {canEdit && showDriveSettings && (
          <div className="border-t border-slate-800 pt-3 grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form onSubmit={handleSaveDriveSettings} className="space-y-2.5">
              <p className="text-xs font-bold text-emerald-300">
                1. Configuración de Enlace Google Drive / Planilla Actualizable
              </p>
              <div>
                <label className="text-[11px] text-slate-400">Carpeta Google Drive de referencia</label>
                <input
                  value={driveConfig.folderUrl}
                  onChange={(e) => setDriveConfig({ ...driveConfig, folderUrl: e.target.value })}
                  className="mt-0.5 w-full min-h-[36px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400">
                  Enlace directo opcional a la planilla Google Sheets / archivo dentro de la carpeta
                </label>
                <input
                  value={driveConfig.directFileUrl ?? ""}
                  onChange={(e) => setDriveConfig({ ...driveConfig, directFileUrl: e.target.value })}
                  placeholder="https://docs.google.com/spreadsheets/d/... (opcional)"
                  className="mt-0.5 w-full min-h-[36px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs font-mono"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={driveConfig.autoSyncEnabled !== false}
                    onChange={(e) => setDriveConfig({ ...driveConfig, autoSyncEnabled: e.target.checked })}
                  />
                  <span>Sincronización automática periódica</span>
                </label>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-xl bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Guardar Vínculo Drive
                </button>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Tip: Para que el servidor lea automáticamente la carpeta sin intervención manual, configurá en Google Drive
                el acceso como <strong>&ldquo;Cualquier persona con el enlace: Lector&rdquo;</strong>
                {serviceAccountEmail ? (
                  <>
                    {" "}
                    o compartila como Lector con <span className="font-mono text-cyan-300">{serviceAccountEmail}</span>
                  </>
                ) : null}
                .
              </p>
            </form>

            <form onSubmit={handleUploadDriveSnapshot} className="space-y-2.5">
              <p className="text-xs font-bold text-cyan-300">
                2. Sincronizar subiendo el archivo Matriculador (.xlsx o .csv) descargado del Drive
              </p>
              <p className="text-[11px] text-slate-400">
                Actualiza datos base, cursos y responsables e inscribe nuevos ingresos respetando los números de legajo,
                notas, asistencias y proyectos de inclusión existentes.
              </p>
              <input
                type="file"
                accept=".csv,.xlsx,.txt"
                onChange={(e) => setDriveFileUpload(e.target.files?.[0] ?? null)}
                className="block w-full text-xs text-slate-300"
              />
              <button
                type="submit"
                disabled={!driveFileUpload || syncingDrive}
                className="px-4 py-2 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-40"
              >
                Importar y Sincronizar Legajos Ahora
              </button>
            </form>
          </div>
        )}
      </div>
      )}

      {/* Filtros con Archivo Histórico */}
      <div className="glass-panel rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar activo o archivado por apellido, DNI o legajo..."
          className="lg:col-span-2 min-h-[42px] rounded-xl bg-slate-900/80 border border-slate-700 px-3 text-sm"
        />
        <select
          value={year}
          onChange={(e) => setYear(e.target.value)}
          className="min-h-[42px] rounded-xl bg-slate-900/80 border border-slate-700 px-3 text-sm"
        >
          <option value="">Ciclo Activo</option>
          {cycles.map((c) => (
            <option key={c.id} value={c.year}>
              Ciclo {c.year} ({c.status})
            </option>
          ))}
        </select>
        <select
          value={sectionId}
          onChange={(e) => setSectionId(e.target.value)}
          className="min-h-[42px] rounded-xl bg-slate-900/80 border border-slate-700 px-3 text-sm"
        >
          <option value="">Todas las secciones</option>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.yearLevel}° {s.divisionLetter} (Div {s.divisionNumber}) — {s.shift}
            </option>
          ))}
        </select>
        <select
          value={shift}
          onChange={(e) => setShift(e.target.value)}
          className="min-h-[42px] rounded-xl bg-slate-900/80 border border-slate-700 px-3 text-sm"
        >
          <option value="">Todos los turnos</option>
          <option value="MAÑANA">Turno Mañana</option>
          <option value="TARDE">Turno Tarde</option>
        </select>
        <select
          value={exitFilter}
          onChange={(e) => setExitFilter(e.target.value)}
          className="min-h-[42px] rounded-xl bg-slate-900/80 border border-cyan-500/40 px-3 text-sm text-cyan-200"
        >
          <option value="">Todos (Activos + Archivados)</option>
          <option value="ACTIVO">Solo Activos en el Ciclo</option>
          <option value="EGRESO">Archivados — Egreso</option>
          <option value="PASE">Archivados — Pase</option>
          <option value="DESVINCULACIÓN">Archivados — Desvinculación</option>
        </select>
      </div>

      {/* Tabla de estudiantes con columna Situación / Motivo de Salida */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>
            Mostrando <strong className="text-white tabular-nums">{students.length}</strong> registros (activos y archivo histórico)
          </span>
          <span>Equivalencia oficial: A = 1 · B = 2</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-900/70 text-xs uppercase text-slate-400">
              <tr>
                <th className="text-left px-4 py-3">Legajo</th>
                <th className="text-left px-4 py-3">Apellido y Nombre</th>
                <th className="text-left px-4 py-3">DNI</th>
                <th className="text-left px-4 py-3">Curso / Último Registro</th>
                <th className="text-center px-3 py-3">Actualización de Datos</th>
                <th className="text-left px-4 py-3">Situación / Motivo de Salida</th>
                <th className="text-right px-4 py-3">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    Cargando matrícula y archivo histórico...
                  </td>
                </tr>
              ) : (
                students.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono text-cyan-300 tabular-nums">{s.legajo}</td>
                    <td className="px-4 py-2.5 font-medium">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span>
                          {s.lastName}, {s.firstName}
                        </span>
                        <PpiBadge
                          studentId={s.id}
                          studentName={`${s.lastName}, ${s.firstName}`}
                          hasPpi={s.hasInclusionProject}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-300">{s.dni}</td>
                    <td className="px-4 py-2.5 text-xs">
                      {s.yearLevel
                        ? `${s.yearLevel}° ${s.divisionLetter} · ${s.shift}`
                        : s.lastHistoricalLabel ?? "Archivo histórico"}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          disabled={!canManageMatricula}
                          checked={Boolean(s.dataUpdated)}
                          onChange={(e) => handleToggleDataUpdated(s.id, e.target.checked)}
                          className="w-4 h-4 accent-emerald-400 cursor-pointer disabled:cursor-default"
                        />
                        <span
                          className={`text-[11px] font-bold ${
                            s.dataUpdated ? "text-emerald-300" : "text-slate-500"
                          }`}
                        >
                          {s.dataUpdated ? "Actualizado" : "Pendiente"}
                        </span>
                      </label>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-col gap-0.5">
                        <span
                          className={`inline-flex w-fit px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            EXIT_BADGES[s.exitStatus] ?? EXIT_BADGES.ACTIVO
                          }`}
                        >
                          {s.exitStatus}
                        </span>
                        {s.exitDetail && <span className="text-[11px] text-slate-400">{s.exitDetail}</span>}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedId(s.id)}
                        className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 text-xs font-semibold cursor-pointer"
                      >
                        Legajo
                      </button>
                      {canEdit && (
                        <a
                          href={`/api/reports?type=legajo&studentId=${s.id}`}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 text-xs font-semibold inline-block"
                        >
                          PDF
                        </a>
                      )}
                      {canManageMatricula && (
                        <>
                          <a
                            href={`/api/reports?type=constancia-pase&studentId=${s.id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2.5 py-1 rounded-lg bg-teal-500/15 border border-teal-400/40 text-teal-200 text-xs font-bold inline-block"
                            title="Descargar Constancia de Pase oficial con Boletín en PDF"
                          >
                            Generar Pase
                          </a>
                          <button
                            type="button"
                            onClick={() => openExitModalForStudent(s)}
                            className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-semibold cursor-pointer"
                          >
                            Salida
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Registrar Ingreso / Agregar Estudiante (con Calendario, Escuela de Origen y Año/Curso) */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleCreateStudent} className="w-full max-w-2xl glass-panel rounded-2xl p-6 space-y-4 border border-cyan-400/45">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-mono text-cyan-300">INGRESO DE MATRÍCULA / PASE ENTRANTE</span>
                <h2 className="text-lg font-bold">Inscribir / Registrar Ingreso de Estudiante</h2>
              </div>
              <button type="button" onClick={() => setShowAdd(false)} className="text-slate-400 cursor-pointer">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="flex gap-2 text-xs">
              <button
                type="button"
                onClick={() => setIngresoMode("nuevo")}
                className={`flex-1 min-h-[38px] rounded-xl font-bold border cursor-pointer ${
                  ingresoMode === "nuevo"
                    ? "bg-cyan-400 text-slate-950 border-cyan-300"
                    : "bg-slate-900 border-slate-700 text-slate-300"
                }`}
              >
                Nuevo Estudiante (Alta de Legajo)
              </button>
              <button
                type="button"
                onClick={() => setIngresoMode("existente")}
                className={`flex-1 min-h-[38px] rounded-xl font-bold border cursor-pointer ${
                  ingresoMode === "existente"
                    ? "bg-cyan-400 text-slate-950 border-cyan-300"
                    : "bg-slate-900 border-slate-700 text-slate-300"
                }`}
              >
                Reingreso desde Archivo Histórico
              </button>
            </div>

            {/* Datos comunes de Ingreso: Año/Curso, Calendario Fecha Exacta de Ingreso y Escuela de Origen */}
            <div className="rounded-xl bg-slate-950/70 border border-cyan-400/35 p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="text-cyan-200 font-semibold">Año / Curso Destino *</label>
                <select
                  required
                  value={newStu.sectionId}
                  onChange={(e) => setNewStu({ ...newStu, sectionId: e.target.value })}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                >
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.yearLevel}° {s.divisionLetter} — {s.shift}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-cyan-200 font-semibold">Fecha Exacta de Ingreso *</label>
                <input
                  type="date"
                  required
                  value={newStu.entryDate}
                  onChange={(e) => setNewStu({ ...newStu, entryDate: e.target.value })}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
              <div>
                <label className="text-cyan-200 font-semibold">Escuela de Origen</label>
                <input
                  placeholder="Ej. E.E.S. N° 12 Alte. Brown"
                  value={newStu.originSchool}
                  onChange={(e) => setNewStu({ ...newStu, originSchool: e.target.value })}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
            </div>

            {ingresoMode === "existente" ? (
              <div className="space-y-2 text-xs">
                <label className="text-slate-300 font-semibold">Seleccionar Estudiante Archivado *</label>
                <select
                  required
                  value={reentryStudentId}
                  onChange={(e) => setReentryStudentId(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                >
                  <option value="">Seleccionar estudiante del archivo histórico...</option>
                  {students
                    .filter((s) => s.exitStatus !== "ACTIVO")
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.lastName}, {s.firstName} — DNI {s.dni} (Legajo {s.legajo} · {s.exitStatus})
                      </option>
                    ))}
                </select>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <input required placeholder="Apellido *" value={newStu.lastName} onChange={(e) => setNewStu({ ...newStu, lastName: e.target.value })} className="min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3" />
                  <input required placeholder="Nombre *" value={newStu.firstName} onChange={(e) => setNewStu({ ...newStu, firstName: e.target.value })} className="min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3" />
                  <input required placeholder="DNI (sin puntos) *" value={newStu.dni} onChange={(e) => setNewStu({ ...newStu, dni: e.target.value })} className="min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3" />
                  <div>
                    <input type="date" title="Fecha de nacimiento" value={newStu.birthDate} onChange={(e) => setNewStu({ ...newStu, birthDate: e.target.value })} className="w-full min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3" />
                  </div>
                  <input placeholder="Teléfono celular" value={newStu.mobile} onChange={(e) => setNewStu({ ...newStu, mobile: e.target.value })} className="min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3" />
                  <input placeholder="Domicilio completo" value={newStu.address} onChange={(e) => setNewStu({ ...newStu, address: e.target.value })} className="min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3" />
                </div>

                <div className="border-t border-slate-700/70 pt-3 space-y-2">
                  <p className="text-xs font-semibold uppercase text-slate-400">Responsable Familiar Principal</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <input placeholder="Apellido responsable" value={newStu.guardianLastName} onChange={(e) => setNewStu({ ...newStu, guardianLastName: e.target.value })} className="min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3" />
                    <input placeholder="Nombre responsable" value={newStu.guardianFirstName} onChange={(e) => setNewStu({ ...newStu, guardianFirstName: e.target.value })} className="min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3" />
                    <input placeholder="DNI responsable" value={newStu.guardianDni} onChange={(e) => setNewStu({ ...newStu, guardianDni: e.target.value })} className="min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3" />
                    <input placeholder="Teléfono responsable" value={newStu.guardianPhone} onChange={(e) => setNewStu({ ...newStu, guardianPhone: e.target.value })} className="min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3" />
                  </div>
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="min-h-[42px] px-4 rounded-xl bg-slate-800 text-sm cursor-pointer">
                Cancelar
              </button>
              <button type="submit" className="min-h-[42px] px-5 rounded-xl bg-cyan-400 text-slate-950 font-semibold text-sm cursor-pointer">
                Guardar e Inscribir
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Registrar Salida y Generar Constancia de Pase (Fase 17 Módulo 4) */}
      {(showExitModal || exitTarget) && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-xl glass-panel rounded-2xl p-6 space-y-4 border border-amber-500/45">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-mono text-amber-300">GESTIÓN DE SALIDAS Y PASES SALIENTES</span>
                <h2 className="text-lg font-bold text-amber-200">Registrar Salida y Constancia de Pase</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowExitModal(false);
                  setExitTarget(null);
                }}
                className="text-slate-400 cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="space-y-3 text-xs">
              {/* 1. Selector Año/Curso -> Estudiante */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-300 font-semibold">1.° Año / Curso *</label>
                  <select
                    value={exitSectionId}
                    onChange={(e) => {
                      setExitSectionId(e.target.value);
                      setExitTarget(null);
                      setExitStudentId("");
                    }}
                    className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  >
                    <option value="">Seleccionar curso...</option>
                    {sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.yearLevel}° {s.divisionLetter} — {s.shift}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-300 font-semibold">2.° Estudiante *</label>
                  <select
                    value={exitTarget?.id || exitStudentId}
                    onChange={(e) => {
                      const sid = e.target.value;
                      setExitStudentId(sid);
                      const found = students.find((x) => x.id === sid) ?? null;
                      setExitTarget(found);
                    }}
                    disabled={!exitSectionId && !exitTarget}
                    className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 disabled:opacity-50"
                  >
                    <option value="">Seleccionar estudiante...</option>
                    {students
                      .filter((s) => !exitSectionId || s.sectionId === exitSectionId || s.id === exitTarget?.id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.lastName}, {s.firstName} (DNI {s.dni})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* 2. Calendario Fecha Exacta de Salida y Motivo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-300 font-semibold">Fecha Exacta de Salida *</label>
                  <input
                    type="date"
                    value={exitDate}
                    onChange={(e) => setExitDate(e.target.value)}
                    className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-amber-400/50 px-3"
                  />
                </div>
                <div>
                  <label className="text-slate-300 font-semibold">Motivo de Salida *</label>
                  <select
                    value={exitType}
                    onChange={(e) => setExitType(e.target.value as "egreso" | "pase" | "desvinculacion")}
                    className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                  >
                    <option value="pase">Pase a otro establecimiento</option>
                    <option value="egreso">Egreso</option>
                    <option value="desvinculacion">Desvinculación</option>
                  </select>
                </div>
              </div>

              {/* 3. Escuela de Destino */}
              <div>
                <label className="text-slate-300 font-semibold">Escuela de Destino *</label>
                <input
                  placeholder="Ej. E.E.S. N° 18 de Almirante Brown..."
                  value={exitOtherSchool}
                  onChange={(e) => setExitOtherSchool(e.target.value)}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
                />
              </div>

              <div>
                <label className="text-slate-400">Observaciones / N.° de constancia (opcional)</label>
                <input
                  placeholder="Observaciones adicionales para el legajo..."
                  value={exitReason}
                  onChange={(e) => setExitReason(e.target.value)}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => setShowErrorDelete((v) => !v)}
                  className="text-xs text-rose-400 hover:underline cursor-pointer"
                >
                  ¿Fue un error de carga?
                </button>
              ) : (
                <span />
              )}
              <div className="flex flex-wrap items-center gap-2">
                {(exitTarget?.id || exitStudentId) && (
                  <a
                    href={`/api/reports?type=constancia-pase&studentId=${encodeURIComponent(
                      exitTarget?.id || exitStudentId,
                    )}&destinationSchool=${encodeURIComponent(exitOtherSchool)}&paseDate=${encodeURIComponent(
                      exitDate,
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[40px] px-4 rounded-xl bg-teal-400 text-slate-950 font-bold text-xs flex items-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-[17px]">picture_as_pdf</span>
                    <span>Generar Pase (PDF)</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowExitModal(false);
                    setExitTarget(null);
                  }}
                  className="min-h-[40px] px-3.5 rounded-xl bg-slate-800 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetId = exitTarget?.id || exitStudentId;
                    if (!targetId) {
                      setMessage("Seleccione el curso y el estudiante para registrar la salida.");
                      return;
                    }
                    setShowExitConfirm(true);
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Registrar Salida
                </button>
              </div>
            </div>

            {canEdit && showErrorDelete && exitTarget && (
              <div className="rounded-xl bg-rose-950/50 border border-rose-500/40 p-3 space-y-2 text-xs">
                <p className="text-rose-200">
                  Usar únicamente si el registro fue cargado por error administrativo (no para pases, egresos ni bajas reales).
                </p>
                <button
                  type="button"
                  onClick={handleErrorOfLoadDelete}
                  className="px-3 py-1.5 rounded-lg bg-rose-500 text-white font-semibold cursor-pointer"
                >
                  Eliminar por Error de Carga
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Drawer Legajo Digital */}
      {selectedId && legajo?.student && (
        <div className="fixed inset-0 z-50 bg-black/70 flex justify-end">
          <div className="w-full max-w-2xl glass-sidebar h-full overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-xs font-mono text-cyan-300">LEGAJO DIGITAL {legajo.student.legajo}</span>
                <h2 className="text-xl font-bold">
                  {legajo.student.lastName}, {legajo.student.firstName}
                </h2>
                <p className="text-xs text-slate-400">
                  DNI {legajo.student.dni} · Estado: {legajo.student.status.toUpperCase()}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {canManageMatricula && (
                  <a
                    href={`/api/reports?type=constancia-pase&studentId=${legajo.student.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 rounded-xl bg-teal-500/20 border border-teal-400/40 text-teal-200 text-xs font-bold"
                  >
                    Generar Pase PDF
                  </a>
                )}
                {canEdit && (
                  <a
                    href={`/api/reports?type=legajo&studentId=${legajo.student.id}`}
                    className="px-3 py-2 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 text-xs font-semibold"
                  >
                    Exportar PDF
                  </a>
                )}
                <button type="button" onClick={() => setSelectedId(null)} className="p-2 rounded-xl bg-slate-800 cursor-pointer">
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
            </div>

            {/* Fase 17 Módulo 3: Estado permanente de Actualización de Datos en el Legajo Digital */}
            <div
              className={`rounded-xl p-3.5 border flex items-center justify-between gap-3 text-xs ${
                legajo.student.dataUpdated
                  ? "bg-emerald-950/45 border-emerald-400/50 text-emerald-100"
                  : "bg-slate-900/75 border-slate-700 text-slate-300"
              }`}
            >
              <div>
                <div className="font-bold text-sm">
                  Control de Actualización de Datos en Legajo:{" "}
                  <span className={legajo.student.dataUpdated ? "text-emerald-300" : "text-amber-300"}>
                    {legajo.student.dataUpdated ? "COMPLETADA ✓" : "PENDIENTE"}
                  </span>
                </div>
                <p className="text-[11px] opacity-80">
                  Editable por Preceptoría y Conducción · Se conserva de forma permanente en el legajo digital.
                </p>
              </div>
              {canManageMatricula && (
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-950/80 border border-slate-700 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={Boolean(legajo.student.dataUpdated)}
                    onChange={(e) => handleToggleDataUpdated(legajo.student.id, e.target.checked)}
                    className="w-4 h-4 accent-emerald-400"
                  />
                  <span className="font-bold">Actualización de datos</span>
                </label>
              )}
            </div>

            {legajo.student.hasInclusionProject && (
              <div className="rounded-xl bg-fuchsia-950/40 border border-fuchsia-400/50 p-3.5 text-xs space-y-2">
                <div className="flex items-center gap-2 font-bold text-fuchsia-200">
                  <span className="material-symbols-outlined text-[18px]">diversity_3</span>
                  <span>CUENTA CON PROYECTO DE INCLUSIÓN (EOE)</span>
                </div>
                {legajo.student.inclusionNotes && (
                  <p className="text-slate-200">{legajo.student.inclusionNotes}</p>
                )}
                {legajo.inclusionDocuments?.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {legajo.inclusionDocuments.map((doc: any) => (
                      <a
                        key={doc.id}
                        href={`/api/inclusion/${doc.id}/download`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-fuchsia-400/40 text-fuchsia-200 font-medium"
                      >
                        <span className="material-symbols-outlined text-[14px]">download</span>
                        <span>{doc.title}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs glass-panel rounded-xl p-4">
              <div><span className="text-slate-400">Nacimiento:</span> {legajo.student.birthDate ?? "-"}</div>
              <div><span className="text-slate-400">Nacionalidad:</span> {legajo.student.nationality ?? "-"}</div>
              <div className="col-span-2"><span className="text-slate-400">Domicilio:</span> {legajo.student.address ?? "-"}</div>
              <div><span className="text-slate-400">Teléfono:</span> {legajo.student.mobile ?? legajo.student.phone ?? "-"}</div>
              <div><span className="text-slate-400">Ingreso:</span> {legajo.student.entryDate ?? "-"}</div>
              <div className="col-span-2 pt-2 border-t border-slate-800/80 space-y-1.5">
                <label className="block text-[11px] font-bold text-cyan-200">
                  Correo electrónico del estudiante (Acceso Rol Estudiante y Mesas Completa Carrera)
                </label>
                {canManageMatricula ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="email"
                      value={legajoEmailDraft}
                      onChange={(e) => setLegajoEmailDraft(e.target.value)}
                      placeholder="estudiante@correo.com"
                      className="flex-1 min-w-[200px] min-h-[36px] rounded-lg bg-slate-900 border border-slate-700 px-3 text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={savingLegajoEmail}
                      onClick={async () => {
                        setSavingLegajoEmail(true);
                        const res = await fetch(`/api/students/${legajo.student.id}`, {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ kind: "update_student_email", email: legajoEmailDraft }),
                        });
                        const d = await res.json();
                        setSavingLegajoEmail(false);
                        if (!res.ok) {
                          setMessage(`Error al guardar correo: ${d.error}`);
                        } else {
                          setLegajo((prev: any) => ({
                            ...prev,
                            student: { ...prev.student, email: d.email },
                          }));
                          setMessage(
                            d.email
                              ? `Correo del estudiante actualizado (${d.email}) y habilitado para Rol Estudiante.`
                              : "Correo del estudiante limpiado.",
                          );
                        }
                      }}
                      className="min-h-[36px] px-3.5 rounded-lg bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      {savingLegajoEmail ? "Guardando..." : "Guardar correo"}
                    </button>
                  </div>
                ) : (
                  <p className="text-slate-200 font-mono">{legajo.student.email ?? "Sin correo registrado"}</p>
                )}
              </div>
              {legajo.student.originSchool && (
                <div className="col-span-2"><span className="text-slate-400">Escuela de origen:</span> {legajo.student.originSchool}</div>
              )}
              {legajo.student.destinationSchool && (
                <div className="col-span-2"><span className="text-slate-400">Escuela de destino:</span> {legajo.student.destinationSchool} ({legajo.student.exitDate ?? "-"})</div>
              )}
            </div>

            {legajo.guardians?.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-bold">Datos Familiares</h3>
                {legajo.guardians.map((g: any) => (
                  <div key={g.id} className="glass-panel rounded-xl p-3 text-xs flex justify-between">
                    <div>
                      <p className="font-semibold">
                        {g.lastName}, {g.firstName} ({g.relationship})
                      </p>
                      <p className="text-slate-400">DNI: {g.dni ?? "-"} · Tel: {g.phone ?? "-"}</p>
                    </div>
                    {g.isPrimary && <span className="text-cyan-300 font-mono">Principal</span>}
                  </div>
                ))}
              </div>
            )}

            {canEdit && (
              <div className="glass-panel rounded-xl p-4 space-y-3">
                <h3 className="text-sm font-bold">Registrar Movimiento Institucional</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <select value={moveType} onChange={(e) => setMoveType(e.target.value)} className="min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-2.5">
                    <option value="cambio_seccion">Cambio de sección</option>
                    <option value="pase">Pase a otra escuela</option>
                    <option value="desvinculacion">Desvinculación</option>
                    <option value="egreso">Egreso</option>
                    <option value="reincorporacion">Reincorporación al ciclo activo</option>
                  </select>
                  {(moveType === "cambio_seccion" || moveType === "reincorporacion") && (
                    <select value={moveSection} onChange={(e) => setMoveSection(e.target.value)} className="min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-2.5">
                      <option value="">Seleccionar sección destino</option>
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.yearLevel}° {s.divisionLetter} ({s.shift})
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    placeholder="Observación / motivo..."
                    value={moveReason}
                    onChange={(e) => setMoveReason(e.target.value)}
                    className="sm:col-span-2 min-h-[38px] rounded-lg bg-slate-900 border border-slate-700 px-2.5"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleMovement}
                  className="px-4 py-2 rounded-xl bg-cyan-400 text-slate-950 font-semibold text-xs cursor-pointer"
                >
                  Aplicar Movimiento
                </button>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-sm font-bold">Trayectoria Histórica y Movimientos</h3>
              <div className="space-y-1.5 text-xs">
                {(legajo.enrollments ?? []).map((e: any) => (
                  <div key={e.id} className="glass-panel rounded-lg px-3 py-2 flex justify-between">
                    <span>
                      Ciclo {e.year} — {e.yearLevel}° {e.divisionLetter} ({e.shift})
                    </span>
                    <span className="font-mono text-cyan-300">{e.outcome ?? e.status}</span>
                  </div>
                ))}
                {(legajo.movements ?? []).map((m: any) => (
                  <div key={m.id} className="rounded-lg bg-slate-900/60 border border-slate-800 px-3 py-1.5 flex justify-between text-[11px]">
                    <span className="uppercase font-mono text-amber-300">{m.type}</span>
                    <span className="text-slate-400">
                      {m.date} {m.reason ? `· ${m.reason}` : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fase 19 Módulo 6: Confirmación previa antes de Registrar Salida / Pase */}
      <ConfirmModal
        open={showExitConfirm}
        title="Confirmar salida / pase de estudiante"
        tone="warning"
        busy={exitSaving}
        confirmLabel="Confirmar y registrar salida"
        description={(() => {
          const targetObj =
            exitTarget ?? students.find((s) => s.id === exitStudentId) ?? null;
          const fullName = targetObj ? `${targetObj.lastName}, ${targetObj.firstName}` : "el estudiante seleccionado";
          const destino = exitOtherSchool.trim() || "Sin escuela de destino especificada";
          return (
            <p>
              Vas a registrar la salida de <strong className="text-white">{fullName}</strong> el{" "}
              <strong className="text-amber-200">{exitDate || todayIso}</strong> con destino a{" "}
              <strong className="text-white">{destino}</strong>. A partir de esa fecha dejará de aparecer en asistencia
              activa y se conservarán sus datos históricos.
            </p>
          );
        })()}
        onCancel={() => setShowExitConfirm(false)}
        onConfirm={async () => {
          setExitSaving(true);
          try {
            setShowExitConfirm(false);
            await handleRegisterExit();
          } finally {
            setExitSaving(false);
          }
        }}
      />

      {/* Fase 19 Módulo 6: Confirmación breve antes de desmarcar "Actualización de datos" */}
      <ConfirmModal
        open={Boolean(pendingUncheckData)}
        title='¿Desmarcar "Actualización de datos"?'
        tone="info"
        confirmLabel="Sí, quitar marca"
        description={
          <p>
            Vas a quitar la marca de <strong className="text-white">&ldquo;Actualización de datos&rdquo;</strong> del
            legajo digital de <strong className="text-white">{pendingUncheckData?.studentName}</strong>. ¿Confirmás
            esta acción?
          </p>
        }
        onCancel={() => setPendingUncheckData(null)}
        onConfirm={async () => {
          if (!pendingUncheckData) return;
          const sid = pendingUncheckData.studentId;
          setPendingUncheckData(null);
          await executeToggleDataUpdated(sid, false);
        }}
      />
    </div>
  );
}
