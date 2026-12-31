"use client";

import { useEffect, useMemo, useState } from "react";
import ConfirmModal from "@/components/ConfirmModal";

const MAX_PDF_BYTES = 5 * 1024 * 1024; // 5 MB

interface ClassroomSummary {
  courseSubjectId: string;
  sectionId: string;
  courseLabel: string;
  shift: string;
  yearLevel: number;
  subjectName: string;
  subjectCode: string | null;
  teacherName: string;
  totalPosts: number;
  unreadCount: number;
  hasNewActivity: boolean;
  lastPostAt: string | null;
}

interface ClassroomPost {
  id: string;
  title: string;
  body: string;
  targetType: "curso" | "individual" | "grupo";
  targetStudentIds: string[];
  scopeLabel: string;
  driveUrl: string | null;
  pdfFilename: string | null;
  pdfSize: number | null;
  authorName: string;
  createdAt: string;
  updatedAt: string;
  isUnread: boolean;
}

interface RosterStudent {
  id: string;
  lastName: string;
  firstName: string;
  dni: string;
}

function formatFileSize(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AulaVirtualPage() {
  const [role, setRole] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const [classrooms, setClassrooms] = useState<ClassroomSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [selectedClassroom, setSelectedClassroom] = useState<ClassroomSummary | null>(null);
  const [posts, setPosts] = useState<ClassroomPost[]>([]);
  const [roster, setRoster] = useState<RosterStudent[]>([]);
  const [courseFilter, setCourseFilter] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingPosts, setLoadingPosts] = useState(false);

  // Editor de publicaciones (Docente / Conducción)
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [driveUrl, setDriveUrl] = useState("");
  const [targetType, setTargetType] = useState<"curso" | "individual" | "grupo">("curso");
  const [selectedStudents, setSelectedStudents] = useState<string[]>([]);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [removeExistingPdf, setRemoveExistingPdf] = useState(false);
  const [existingPdfName, setExistingPdfName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [deletingPost, setDeletingPost] = useState<ClassroomPost | null>(null);

  async function loadClassrooms() {
    setLoading(true);
    try {
      const res = await fetch("/api/aula-virtual", { cache: "no-store" });
      if (!res.ok) return;
      const d = await res.json();
      setRole(d.role ?? "");
      setCanEdit(Boolean(d.canEdit));
      setClassrooms(d.classrooms ?? []);
    } finally {
      setLoading(false);
    }
  }

  async function openClassroom(csId: string) {
    setSelectedId(csId);
    setLoadingPosts(true);
    setMsg(null);
    setShowEditor(false);
    try {
      const res = await fetch(`/api/aula-virtual?courseSubjectId=${encodeURIComponent(csId)}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const d = await res.json();
      setClassrooms(d.classrooms ?? []);
      setSelectedClassroom(d.selectedClassroom ?? null);
      const loadedPosts: ClassroomPost[] = d.posts ?? [];
      setPosts(loadedPosts);
      setRoster(d.roster ?? []);

      // Si es Estudiante o Familia, marcar publicaciones no leídas como vistas al abrir el aula
      const unreadIds = loadedPosts.filter((p) => p.isUnread).map((p) => p.id);
      if ((d.role === "estudiante" || d.role === "familia") && unreadIds.length > 0) {
        void fetch("/api/aula-virtual", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "mark_read", postIds: unreadIds }),
        }).then(() => {
          setClassrooms((prev) =>
            prev.map((c) =>
              c.courseSubjectId === csId ? { ...c, unreadCount: 0, hasNewActivity: false } : c,
            ),
          );
        });
      }
    } finally {
      setLoadingPosts(false);
    }
  }

  useEffect(() => {
    void loadClassrooms();
  }, []);

  function resetEditor() {
    setEditingId(null);
    setTitle("");
    setBody("");
    setDriveUrl("");
    setTargetType("curso");
    setSelectedStudents([]);
    setPdfFile(null);
    setRemoveExistingPdf(false);
    setExistingPdfName(null);
    setFileError(null);
  }

  function startNewPost() {
    resetEditor();
    setShowEditor(true);
    setMsg(null);
  }

  function startEditPost(p: ClassroomPost) {
    setEditingId(p.id);
    setTitle(p.title);
    setBody(p.body);
    setDriveUrl(p.driveUrl ?? "");
    setTargetType(p.targetType);
    setSelectedStudents(p.targetStudentIds ?? []);
    setPdfFile(null);
    setRemoveExistingPdf(false);
    setExistingPdfName(p.pdfFilename);
    setFileError(null);
    setShowEditor(true);
    setMsg(null);
  }

  function handleFileChange(f: File | null) {
    setFileError(null);
    if (!f) {
      setPdfFile(null);
      return;
    }
    if (!f.name.toLowerCase().endsWith(".pdf") && f.type !== "application/pdf") {
      setFileError("Solo se permiten archivos en formato PDF (.pdf).");
      setPdfFile(null);
      return;
    }
    if (f.size > MAX_PDF_BYTES) {
      setFileError(
        `El archivo pesa ${(f.size / (1024 * 1024)).toFixed(2)} MB y supera el límite máximo de 5 MB. Podés subirlo a Google Drive y pegar el enlace abajo.`,
      );
      setPdfFile(null);
      return;
    }
    setPdfFile(f);
    setRemoveExistingPdf(false);
  }

  async function handleSubmitPost(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    if (fileError) return;
    if (targetType !== "curso" && selectedStudents.length === 0) {
      setMsg({ type: "err", text: "Seleccioná al menos un estudiante destinatario." });
      return;
    }

    setSaving(true);
    setMsg(null);
    const fd = new FormData();
    if (editingId) fd.append("id", editingId);
    fd.append("courseSubjectId", selectedId);
    fd.append("title", title.trim());
    fd.append("body", body.trim());
    fd.append("driveUrl", driveUrl.trim());
    fd.append("targetType", targetType);
    fd.append("targetStudentIds", JSON.stringify(targetType === "curso" ? [] : selectedStudents));
    if (removeExistingPdf) fd.append("removePdf", "true");
    if (pdfFile) fd.append("file", pdfFile);

    const res = await fetch("/api/aula-virtual", {
      method: editingId ? "PATCH" : "POST",
      body: fd,
    });
    const d = await res.json();
    setSaving(false);

    if (!res.ok) {
      setMsg({ type: "err", text: d.error || "No se pudo guardar la publicación." });
      return;
    }

    setShowEditor(false);
    resetEditor();
    setMsg({
      type: "ok",
      text: editingId
        ? "Publicación actualizada en el Aula Virtual."
        : "Actividad publicada correctamente en el Aula Virtual.",
    });
    await openClassroom(selectedId);
  }

  async function handleConfirmDelete() {
    if (!deletingPost) return;
    const res = await fetch(`/api/aula-virtual?id=${encodeURIComponent(deletingPost.id)}`, {
      method: "DELETE",
    });
    setDeletingPost(null);
    if (res.ok) {
      setMsg({ type: "ok", text: "Publicación eliminada del Aula Virtual." });
      await openClassroom(selectedId);
    }
  }

  const courseOptions = useMemo(
    () => [...new Set(classrooms.map((c) => c.courseLabel))],
    [classrooms],
  );

  const filteredClassrooms = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return classrooms.filter((c) => {
      if (courseFilter && c.courseLabel !== courseFilter) return false;
      if (!q) return true;
      return (
        c.subjectName.toLowerCase().includes(q) ||
        c.courseLabel.toLowerCase().includes(q) ||
        c.teacherName.toLowerCase().includes(q)
      );
    });
  }, [classrooms, courseFilter, searchQ]);

  const isStudentOrFamily = role === "estudiante" || role === "familia";

  return (
    /* Identidad visual diferenciada: tonos verde salvia / azul petróleo / pizarra suave (misma tipografía) */
    <div className="space-y-5">
      {/* Cabecera pedagógica */}
      <div className="rounded-2xl p-5 bg-gradient-to-br from-[#13333d] via-[#1c4047] to-[#264642] border border-[#6ea89c]/45 shadow-[0_8px_28px_rgba(19,51,61,0.35)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#7db5a5]/20 border border-[#8cc5b5]/50 text-[#c9ebe0] text-[11px] font-bold uppercase tracking-wider">
              <span className="material-symbols-outlined text-[14px]">co_present</span>
              Espacio Pedagógico · Aula Virtual
            </span>
            {isStudentOrFamily && (
              <span className="px-2.5 py-0.5 rounded-full bg-slate-900/50 border border-[#8cc5b5]/30 text-[#d4eae4] text-[11px] font-semibold">
                {role === "familia" ? "Solo lectura (Familias)" : "Vista Estudiante"}
              </span>
            )}
          </div>
          <h1 className="text-2xl font-bold text-[#f2faf7]">
            {selectedClassroom
              ? `${selectedClassroom.subjectName} — ${selectedClassroom.courseLabel}`
              : "Aula Virtual por Materia y Año"}
          </h1>
          <p className="text-xs sm:text-sm text-[#c4dbd5]">
            {selectedClassroom
              ? `Turno ${selectedClassroom.shift} · Docente: ${selectedClassroom.teacherName}`
              : canEdit
                ? "Publicá consignas, actividades en PDF (máx. 5 MB) o enlaces de Google Drive, segmentadas por curso, grupo o estudiante."
                : "Accedé a las actividades, materiales PDF y enlaces de Google Drive de las materias de tu curso."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedClassroom && (
            <button
              type="button"
              onClick={() => {
                setSelectedId("");
                setSelectedClassroom(null);
                setShowEditor(false);
                void loadClassrooms();
              }}
              className="min-h-[40px] px-4 rounded-xl bg-[#0e262e]/80 hover:bg-[#0e262e] border border-[#7db5a5]/45 text-[#d7efe8] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[17px]">arrow_back</span>
              <span>Todas las Aulas</span>
            </button>
          )}
          {selectedClassroom && canEdit && (
            <button
              type="button"
              onClick={startNewPost}
              className="min-h-[40px] px-4 rounded-xl bg-[#8ec6b4] hover:bg-[#a2d5c4] text-[#0c2329] text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">add_circle</span>
              <span>Nueva Publicación / Actividad</span>
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border flex items-center justify-between gap-2 ${
            msg.type === "err"
              ? "bg-rose-950/60 border-rose-400/50 text-rose-100"
              : "bg-[#163a35]/90 border-[#7fc4b0]/55 text-[#d8f3ea]"
          }`}
        >
          <span>{msg.text}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-xs underline cursor-pointer">
            Cerrar
          </button>
        </div>
      )}

      {/* Vista 1: Listado de Aulas Virtuales (tarjetas por materia y curso) */}
      {!selectedClassroom && (
        <div className="space-y-4">
          {classrooms.length > 0 && (
            <div className="rounded-2xl p-4 bg-[#142c33]/80 border border-[#5f968b]/35 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setCourseFilter("")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    !courseFilter
                      ? "bg-[#8ec6b4] text-[#0c2329] border-[#a5d7c7]"
                      : "bg-[#0e2127] border-[#4b736f]/50 text-[#c9e1dc]"
                  }`}
                >
                  Todos ({classrooms.length})
                </button>
                {courseOptions.map((cl) => (
                  <button
                    key={cl}
                    type="button"
                    onClick={() => setCourseFilter(cl)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                      courseFilter === cl
                        ? "bg-[#8ec6b4] text-[#0c2329] border-[#a5d7c7]"
                        : "bg-[#0e2127] border-[#4b736f]/50 text-[#c9e1dc]"
                    }`}
                  >
                    {cl}
                  </button>
                ))}
              </div>
              <input
                type="search"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Buscar materia, curso o docente..."
                className="min-h-[38px] rounded-xl bg-[#0e2127] border border-[#5f968b]/45 px-3 text-xs text-[#e8f5f1] placeholder:text-[#89aba5] w-64"
              />
            </div>
          )}

          {loading ? (
            <div className="rounded-2xl p-8 text-center bg-[#142c33]/70 border border-[#5f968b]/30 text-[#bcd7d1] text-sm">
              Cargando Aulas Virtuales...
            </div>
          ) : filteredClassrooms.length === 0 ? (
            <div className="rounded-2xl p-10 text-center bg-[#142c33]/70 border border-[#5f968b]/30 text-[#bcd7d1] text-sm">
              No hay Aulas Virtuales disponibles para tu perfil en el ciclo lectivo actual.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredClassrooms.map((c) => (
                <button
                  key={c.courseSubjectId}
                  type="button"
                  onClick={() => void openClassroom(c.courseSubjectId)}
                  className="text-left rounded-2xl p-4 bg-gradient-to-br from-[#16343c] to-[#1e3d3a] hover:from-[#1b3f49] hover:to-[#244945] border border-[#6ea89c]/40 hover:border-[#9ed1c2] transition flex flex-col justify-between gap-3 cursor-pointer shadow-[0_6px_20px_rgba(12,35,41,0.3)]"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#0e242a] border border-[#7db5a5]/45 text-[#a7d8c9] font-mono text-[11px] font-bold">
                        {c.courseLabel} · {c.shift === "MAÑANA" ? "TM" : "TT"}
                      </span>
                      {c.hasNewActivity && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold uppercase animate-pulse">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-950" />
                          Nueva actividad ({c.unreadCount})
                        </span>
                      )}
                    </div>
                    <h2 className="text-base font-bold text-[#f2faf7] leading-snug">{c.subjectName}</h2>
                    <p className="text-xs text-[#b5d2cb]">{c.teacherName}</p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[#5f968b]/30 text-[11px] text-[#cfe5df]">
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-[15px] text-[#8ec6b4]">article</span>
                      {c.totalPosts} publicación{c.totalPosts === 1 ? "" : "es"}
                    </span>
                    <span className="font-bold text-[#9ed1c2]">Ingresar →</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Vista 2: Interior de un Aula Virtual (Editor Docente + Muro de Actividades) */}
      {selectedClassroom && (
        <div className="space-y-4">
          {showEditor && canEdit && (
            <form
              onSubmit={handleSubmitPost}
              className="rounded-2xl p-5 bg-[#122b32] border-2 border-[#7db5a5]/60 space-y-4 text-xs shadow-xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#eef9f5]">
                  {editingId ? "Editar publicación" : "Nueva actividad o aviso"}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setShowEditor(false);
                    resetEditor();
                  }}
                  className="text-xs text-[#b5d2cb] underline cursor-pointer"
                >
                  Cancelar
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-[#c4dbd5] font-semibold">Título de la actividad o aviso *</label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ej.: Trabajo Práctico N° 3 — Funciones Lineales"
                    className="mt-1 w-full min-h-[40px] rounded-xl bg-[#0c1f25] border border-[#5f968b]/50 px-3 text-sm text-white"
                  />
                </div>

                <div>
                  <label className="text-[#c4dbd5] font-semibold">Consigna / Contenido *</label>
                  <textarea
                    required
                    rows={5}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Escribí aquí las instrucciones, consignas, fecha de entrega u observaciones pedagógicas..."
                    className="mt-1 w-full rounded-xl bg-[#0c1f25] border border-[#5f968b]/50 p-3 text-sm text-white resize-y"
                  />
                </div>

                {/* Adjuntos: PDF (máx. 5 MB) + Google Drive */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <div className="rounded-xl bg-[#0c1f25]/80 border border-[#5f968b]/35 p-3 space-y-2">
                    <label className="text-[#c4dbd5] font-semibold flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[16px] text-[#8ec6b4]">picture_as_pdf</span>
                      Adjuntar archivo PDF (límite máximo: 5 MB)
                    </label>
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                      className="w-full text-xs text-[#d4eae4]"
                    />
                    {pdfFile && (
                      <p className="text-[11px] text-[#9ed1c2]">
                        Seleccionado: <strong>{pdfFile.name}</strong> ({formatFileSize(pdfFile.size)})
                      </p>
                    )}
                    {existingPdfName && !removeExistingPdf && !pdfFile && (
                      <div className="flex items-center justify-between text-[11px] text-[#d4eae4]">
                        <span>PDF actual: {existingPdfName}</span>
                        <button
                          type="button"
                          onClick={() => setRemoveExistingPdf(true)}
                          className="text-rose-300 underline cursor-pointer"
                        >
                          Quitar PDF
                        </button>
                      </div>
                    )}
                    {fileError && (
                      <p className="text-[11px] font-semibold text-rose-300 bg-rose-950/60 border border-rose-400/40 rounded-lg px-2.5 py-1.5">
                        {fileError}
                      </p>
                    )}
                  </div>

                  <div className="rounded-xl bg-[#0c1f25]/80 border border-[#5f968b]/35 p-3 space-y-2">
                    <label className="text-[#c4dbd5] font-semibold flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[16px] text-[#8ec6b4]">add_to_drive</span>
                      Enlace de Google Drive (opcional)
                    </label>
                    <input
                      type="url"
                      value={driveUrl}
                      onChange={(e) => setDriveUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                      className="w-full min-h-[38px] rounded-lg bg-[#112830] border border-[#5f968b]/45 px-3 text-xs text-white"
                    />
                    <p className="text-[11px] text-[#96b8b2]">
                      Ideal para cuadernillos, guías extensas o archivos que superen los 5 MB.
                    </p>
                  </div>
                </div>

                {/* Segmentación de destinatarios */}
                <div className="rounded-xl bg-[#0c1f25]/80 border border-[#5f968b]/35 p-3.5 space-y-3">
                  <label className="text-[#c4dbd5] font-semibold block">
                    Destinatarios de esta publicación
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        ["curso", "Todo el curso"],
                        ["individual", "Un estudiante específico"],
                        ["grupo", "Un grupo de estudiantes"],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          setTargetType(k);
                          if (k === "curso") setSelectedStudents([]);
                          if (k === "individual" && selectedStudents.length > 1) {
                            setSelectedStudents([selectedStudents[0]]);
                          }
                        }}
                        className={`px-3 py-1.5 rounded-xl font-bold border cursor-pointer ${
                          targetType === k
                            ? "bg-[#8ec6b4] text-[#0c2329] border-[#a5d7c7]"
                            : "bg-[#112830] border-[#4b736f]/50 text-[#c9e1dc]"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  {targetType === "individual" && (
                    <select
                      required
                      value={selectedStudents[0] ?? ""}
                      onChange={(e) => setSelectedStudents(e.target.value ? [e.target.value] : [])}
                      className="w-full sm:max-w-md min-h-[38px] rounded-xl bg-[#112830] border border-[#5f968b]/50 px-3 text-xs text-white"
                    >
                      <option value="">Seleccionar estudiante del curso...</option>
                      {roster.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.lastName}, {st.firstName} (DNI {st.dni})
                        </option>
                      ))}
                    </select>
                  )}

                  {targetType === "grupo" && (
                    <div className="space-y-2">
                      <p className="text-[11px] text-[#9ec4bc]">
                        Seleccionados: <strong>{selectedStudents.length}</strong> estudiante(s)
                      </p>
                      <div className="max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 p-2 rounded-lg bg-[#112830]/70 border border-[#4b736f]/40">
                        {roster.map((st) => {
                          const checked = selectedStudents.includes(st.id);
                          return (
                            <label
                              key={st.id}
                              className="flex items-center gap-2 px-2 py-1 rounded hover:bg-[#193840] cursor-pointer text-[11px]"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedStudents((prev) =>
                                    e.target.checked
                                      ? [...new Set([...prev, st.id])]
                                      : prev.filter((x) => x !== st.id),
                                  )
                                }
                                className="accent-[#8ec6b4]"
                              />
                              <span className="truncate text-[#e6f4f0]">
                                {st.lastName}, {st.firstName}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#5f968b]/30">
                <button
                  type="button"
                  onClick={() => {
                    setShowEditor(false);
                    resetEditor();
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-slate-800 text-slate-200 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || Boolean(fileError)}
                  className="min-h-[40px] px-6 rounded-xl bg-[#8ec6b4] hover:bg-[#a2d5c4] text-[#0c2329] font-extrabold cursor-pointer disabled:opacity-50"
                >
                  {saving ? "Publicando..." : editingId ? "Guardar cambios" : "Publicar en Aula Virtual"}
                </button>
              </div>
            </form>
          )}

          {loadingPosts ? (
            <div className="rounded-2xl p-8 text-center bg-[#142c33]/70 border border-[#5f968b]/30 text-[#bcd7d1] text-sm">
              Cargando publicaciones del aula...
            </div>
          ) : posts.length === 0 ? (
            <div className="rounded-2xl p-10 text-center bg-[#142c33]/70 border border-[#5f968b]/30 text-[#bcd7d1] text-sm space-y-2">
              <p>Todavía no hay publicaciones cargadas en esta Aula Virtual.</p>
              {canEdit && (
                <button
                  type="button"
                  onClick={startNewPost}
                  className="mt-2 min-h-[38px] px-4 rounded-xl bg-[#8ec6b4] text-[#0c2329] font-bold text-xs cursor-pointer"
                >
                  Crear la primera actividad
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              {posts.map((p) => (
                <article
                  key={p.id}
                  className={`rounded-2xl p-5 bg-[#153038]/90 border space-y-3 ${
                    p.isUnread ? "border-amber-400/75" : "border-[#6ea89c]/35"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            p.targetType === "curso"
                              ? "bg-[#7db5a5]/20 border-[#8cc5b5]/50 text-[#c9ebe0]"
                              : p.targetType === "individual"
                                ? "bg-amber-500/20 border-amber-400/50 text-amber-200"
                                : "bg-sky-500/20 border-sky-400/50 text-sky-200"
                          }`}
                        >
                          {p.scopeLabel}
                        </span>
                        {p.isUnread && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold uppercase">
                            Nueva actividad
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-[#f2faf7]">{p.title}</h3>
                      <p className="text-[11px] text-[#a6c7c0]">
                        Publicado por <strong>{p.authorName}</strong> ·{" "}
                        {new Date(p.createdAt).toLocaleString("es-AR", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>

                    {canEdit && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEditPost(p)}
                          className="px-3 py-1.5 rounded-lg bg-[#0e242a] border border-[#7db5a5]/45 text-[#c9ebe0] text-xs font-semibold cursor-pointer hover:bg-[#193b44]"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingPost(p)}
                          className="px-3 py-1.5 rounded-lg bg-rose-950/60 border border-rose-400/40 text-rose-200 text-xs font-semibold cursor-pointer hover:bg-rose-950"
                        >
                          Eliminar
                        </button>
                      </div>
                    )}
                  </div>

                  <p className="text-sm text-[#e1f2ed] whitespace-pre-line leading-relaxed">{p.body}</p>

                  {(p.pdfFilename || p.driveUrl) && (
                    <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#5f968b]/25">
                      {p.pdfFilename && (
                        <a
                          href={`/api/aula-virtual/${encodeURIComponent(p.id)}/download`}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[38px] px-4 rounded-xl bg-[#8ec6b4] hover:bg-[#a2d5c4] text-[#0c2329] font-bold text-xs flex items-center gap-1.5"
                        >
                          <span className="material-symbols-outlined text-[17px]">picture_as_pdf</span>
                          <span>
                            {p.pdfFilename} {p.pdfSize ? `(${formatFileSize(p.pdfSize)})` : ""}
                          </span>
                        </a>
                      )}
                      {p.driveUrl && (
                        <a
                          href={p.driveUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[38px] px-4 rounded-xl bg-[#0e242a] hover:bg-[#163842] border border-[#7db5a5]/50 text-[#d4efe7] font-bold text-xs flex items-center gap-1.5"
                        >
                          <span className="material-symbols-outlined text-[17px]">open_in_new</span>
                          <span>Abrir en Google Drive</span>
                        </a>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deletingPost)}
        title="¿Eliminar publicación del Aula Virtual?"
        tone="danger"
        confirmLabel="Sí, eliminar"
        description={
          <p>
            Vas a eliminar la publicación <strong className="text-white">&ldquo;{deletingPost?.title}&rdquo;</strong>.
            Dejará de estar visible para los estudiantes del curso.
          </p>
        }
        onCancel={() => setDeletingPost(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
