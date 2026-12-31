"use client";

import { useState } from "react";

interface PpiDoc {
  id: string;
  title: string;
  description?: string | null;
  filename: string;
  createdAt?: string;
}

/**
 * Fase 3 - Punto 3:
 * Etiqueta clicable "PPI" junto al nombre de todo estudiante con Proyecto de Inclusión.
 * Permite a Docentes (y personal autorizado: Conducción, EOE, Preceptoría) abrir directamente
 * las orientaciones pedagógicas y descargar la documentación subida por el EOE.
 * Estrictamente invisible e inaccesible para el rol Familias.
 */
export default function PpiBadge({
  studentId,
  studentName,
  hasPpi,
  role,
}: {
  studentId: string;
  studentName: string;
  hasPpi?: boolean | null;
  role?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notes, setNotes] = useState<string | null>(null);
  const [docs, setDocs] = useState<PpiDoc[]>([]);
  const [err, setErr] = useState<string | null>(null);

  // Jamás visible para el rol Familias / Estudiante ni si el estudiante no posee PPI
  if (!hasPpi || role === "familia" || role === "estudiante") return null;

  async function handleOpen(e: React.MouseEvent) {
    e.stopPropagation();
    setOpen(true);
    setLoading(true);
    setErr(null);
    try {
      const res = await fetch(`/api/inclusion?studentId=${encodeURIComponent(studentId)}`);
      const d = await res.json();
      if (!res.ok) {
        setErr(d.error ?? "No se pudo cargar el Proyecto de Inclusión.");
      } else {
        setNotes(d.inclusionNotes ?? null);
        setDocs(d.documents ?? []);
      }
    } catch {
      setErr("Error de conexión al consultar el Proyecto de Inclusión.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        title="Ver Proyecto Pedagógico de Inclusión (PPI) y documentación EOE"
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-fuchsia-500/25 hover:bg-fuchsia-500/40 text-fuchsia-200 border border-fuchsia-400/60 shadow-[0_0_10px_rgba(217,70,239,0.25)] cursor-pointer transition shrink-0"
      >
        <span className="material-symbols-outlined text-[12px]">diversity_3</span>
        <span>PPI</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg glass-panel rounded-2xl p-6 space-y-4 border border-fuchsia-400/50 shadow-2xl text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1 text-[11px] font-mono uppercase text-fuchsia-300 font-bold">
                  <span className="material-symbols-outlined text-[15px]">diversity_3</span>
                  PROYECTO PEDAGÓGICO DE INCLUSIÓN (EOE)
                </span>
                <h3 className="text-lg font-bold text-white mt-0.5">{studentName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {loading ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                Cargando orientaciones y documentación del EOE...
              </p>
            ) : err ? (
              <div className="rounded-xl bg-rose-950/60 border border-rose-400/40 p-3 text-xs text-rose-200">
                {err}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3.5 space-y-1">
                  <p className="text-[11px] font-bold uppercase text-fuchsia-200">
                    Orientaciones Pedagógicas / Configuraciones de Apoyo
                  </p>
                  <p className="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {notes || "Estudiante con Proyecto de Inclusión registrado por el EOE."}
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase text-slate-300">
                    Documentación cargada por el EOE ({docs.length})
                  </p>
                  {docs.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Aún no hay archivos adjuntos cargados por el EOE para este estudiante.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {docs.map((doc) => (
                        <div
                          key={doc.id}
                          className="rounded-xl bg-slate-900/75 border border-fuchsia-500/30 px-3.5 py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{doc.title}</p>
                            <p className="text-[11px] text-slate-400 truncate">{doc.filename}</p>
                          </div>
                          <a
                            href={`/api/inclusion/${doc.id}/download`}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-fuchsia-400 text-slate-950 font-bold text-xs shrink-0"
                          >
                            <span className="material-symbols-outlined text-[15px]">download</span>
                            <span>Descargar</span>
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
