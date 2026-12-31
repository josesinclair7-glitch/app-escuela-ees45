"use client";

import { useEffect, useState } from "react";

const CATEGORIES = [
  "Régimen Académico",
  "Resoluciones",
  "Disposiciones",
  "Comunicaciones oficiales",
  "Calendario Escolar",
  "Normativa institucional",
  "Otros documentos",
];

export default function NormativaPage() {
  const [docs, setDocs] = useState<any[]>([]);
  const [canUpload, setCanUpload] = useState(false);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/documents?area=normativa");
    if (res.status === 403) {
      setError(
        "Acceso restringido en servidor: la sección Normativa es exclusiva para Conducción, Docentes y Preceptores.",
      );
      return;
    }
    if (res.ok) {
      const d = await res.json();
      setDocs(d.documents ?? []);
      setCanUpload(Boolean(d.canUpload));
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !title || !canUpload) return;
    const fd = new FormData();
    fd.append("area", "normativa");
    fd.append("category", category);
    fd.append("title", title);
    fd.append("file", file);
    const res = await fetch("/api/documents", { method: "POST", body: fd });
    const d = await res.json();
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setMsg("Documento normativo PDF cargado correctamente.");
      setTitle("");
      setFile(null);
      load();
    }
  }

  if (error) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center border-rose-500/40 space-y-2">
        <span className="material-symbols-outlined text-rose-400 text-4xl">lock</span>
        <h1 className="text-xl font-bold text-rose-300">Acceso Restringido</h1>
        <p className="text-sm text-slate-300">{error}</p>
      </div>
    );
  }

  const filtered = docs.filter(
    (d) => (!cat || d.category === cat) && `${d.title} ${d.description ?? ""}`.toLowerCase().includes(q.toLowerCase()),
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Normativa Oficial (Resolución Conjunta 1650/24, Anexos y AIC EES45)</h1>
        <p className="text-sm text-slate-400">
          Acceso exclusivo para Conducción, Docentes y Preceptores. Incluye los Acuerdos Institucionales de Convivencia (AIC EES45).
        </p>
      </div>

      {msg && (
        <div className="rounded-xl bg-cyan-950/60 border border-cyan-400/40 px-4 py-3 text-sm text-cyan-100">
          {msg}
        </div>
      )}

      {canUpload && (
        <form
          onSubmit={handleUpload}
          className="glass-panel rounded-2xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-center"
        >
          <input
            required
            placeholder="Título del documento PDF *"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            required
            type="file"
            accept="application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-xs"
          />
          <button
            type="submit"
            className="min-h-[40px] px-4 rounded-xl bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer"
          >
            Subir PDF (Conducción)
          </button>
        </form>
      )}

      <div className="flex flex-wrap gap-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar normativa (ej: AIC EES45, Anexo 5, Asistencia)..."
          className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm flex-1 min-w-[200px]"
        />
        <select
          value={cat}
          onChange={(e) => setCat(e.target.value)}
          className="min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-sm"
        >
          <option value="">Todas las categorías</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((d) => {
          const isAic = d.title.toUpperCase().includes("AIC") || d.filename.toUpperCase().includes("AIC");
          return (
            <div
              key={d.id}
              className={`glass-panel rounded-2xl p-4 flex items-center justify-between gap-3 ${
                isAic ? "border border-emerald-400/50 bg-emerald-950/20" : ""
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className={`text-[11px] font-mono ${isAic ? "text-emerald-300 font-bold" : "text-cyan-300"}`}>
                    {d.category}
                  </span>
                  {isAic && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/40">
                      DOCUMENTO OFICIAL EES 45
                    </span>
                  )}
                </div>
                <h3 className="font-bold text-sm truncate mt-0.5">{d.title}</h3>
                <p className="text-xs text-slate-400 truncate">
                  {d.filename} · {(d.size / 1024).toFixed(0)} KB
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={`/api/documents/${d.id}/download`}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[38px] px-3 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex items-center gap-1"
                >
                  <span className="material-symbols-outlined text-[17px]">visibility</span>
                  <span>Ver / Descargar</span>
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
