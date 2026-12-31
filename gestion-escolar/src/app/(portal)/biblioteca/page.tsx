"use client";

import { useEffect, useState } from "react";

const CATEGORIES = [
  "Material de estudio",
  "Libros",
  "Apuntes",
  "Material pedagógico",
  "Documentación de consulta",
  "Otros",
];

const VIRTUAL_RESOURCES = [
  {
    title: "Portal Educ.ar — Nivel Secundario",
    url: "https://www.educ.ar/buscador?levels=3&presentacion=lista",
    badge: "Ministerio de Educación",
    description:
      "Repositorio oficial educativo con recursos digitales, secuencias didácticas, videos, actividades interactivas y materiales descargables organizados para Nivel Secundario.",
  },
  {
    title: "Biblioteca Virtual EES 5",
    url: "https://sites.google.com/view/bibliovirtual-ees5",
    badge: "Bibliografía Secundaria",
    description:
      "Espacio bibliotecario digital con literatura, textos escolares, antologías y materiales de lectura orientados a estudiantes y docentes de Educación Secundaria.",
  },
  {
    title: "Hacemos Escuela — Nivel Secundario",
    url: "https://hacemosescuela.cba.gov.ar/buscador/?key=&nivel=165",
    badge: "Recursos Curriculares",
    description:
      "Plataforma educativa con propuestas pedagógicas, cuadernillos de trabajo y recursos clasificados por área curricular para acompañar las trayectorias en secundaria.",
  },
];

export default function BibliotecaPage() {
  const [docs, setDocs] = useState<any[]>([]);
  const [canUpload, setCanUpload] = useState(false);
  const [myInstructivo, setMyInstructivo] = useState<{
    role: string;
    roleLabel: string;
    title: string;
    filename: string;
    url: string;
  } | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/documents?area=biblioteca");
    if (res.ok) {
      const d = await res.json();
      setDocs(d.documents ?? []);
      setCanUpload(Boolean(d.canUpload));
      setMyInstructivo(d.myInstructivo ?? null);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !title || !canUpload) return;
    const fd = new FormData();
    fd.append("area", "biblioteca");
    fd.append("category", category);
    fd.append("title", title);
    fd.append("file", file);
    const res = await fetch("/api/documents", { method: "POST", body: fd });
    const d = await res.json();
    if (!res.ok) setMsg(`Error: ${d.error}`);
    else {
      setMsg("Material cargado en Biblioteca Digital.");
      setTitle("");
      setFile(null);
      load();
    }
  }

  const filtered = docs.filter(
    (d) => (!cat || d.category === cat) && `${d.title} ${d.description ?? ""}`.toLowerCase().includes(q.toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Biblioteca Digital Institucional</h1>
        <p className="text-sm text-slate-400">
          {canUpload
            ? "Repositorio institucional de materiales pedagógicos y accesos directos a bibliotecas virtuales de Nivel Secundario."
            : "Consulta de materiales pedagógicos y enlaces directos a bibliotecas virtuales educativas."}
        </p>
      </div>

      {/* Fase 4 Punto 2: Acceso directo visible para descargar el archivo PDF AIC EES45 */}
      <div className="glass-panel rounded-2xl p-4 sm:p-5 border border-sky-400/50 bg-sky-950/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="material-symbols-outlined text-sky-300 text-3xl mt-0.5">policy</span>
          <div className="space-y-1">
            <span className="text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-400/40">
              Documento Institucional Destacado
            </span>
            <h2 className="text-base font-bold text-white">
              Acuerdos Institucionales de Convivencia — AIC EES45 (PDF)
            </h2>
            <p className="text-xs text-slate-300">
              Normas, pautas de convivencia escolar y derechos y responsabilidades vigentes de la E.E.S. N° 45.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href="/AIC_EES45.pdf"
            target="_blank"
            rel="noreferrer"
            className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 border border-sky-400/40 text-sky-200 text-xs font-semibold flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[18px]">visibility</span>
            <span>Ver PDF</span>
          </a>
          <a
            href="/AIC_EES45.pdf"
            download="AIC EES45.pdf"
            className="min-h-[40px] px-4 rounded-xl bg-sky-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-[0_0_15px_rgba(56,189,248,0.3)]"
          >
            <span className="material-symbols-outlined text-[18px]">download</span>
            <span>Descargar AIC EES45</span>
          </a>
        </div>
      </div>

      {/* Instructivo exclusivo por rol (Fase 12) */}
      {myInstructivo && (
        <div className="glass-panel rounded-2xl p-4 border border-emerald-400/40 bg-emerald-950/20 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
              <span className="material-symbols-outlined">menu_book</span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-white">{myInstructivo.title}</p>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  Exclusivo {myInstructivo.roleLabel}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Guía práctica de uso de la plataforma adaptada exclusivamente a tu perfil ({myInstructivo.roleLabel}).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={myInstructivo.url}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-3 rounded-xl border border-emerald-400/40 text-emerald-200 text-xs font-semibold flex items-center gap-1.5 hover:bg-emerald-500/10"
            >
              <span className="material-symbols-outlined text-[16px]">visibility</span>
              <span>Ver</span>
            </a>
            <a
              href={myInstructivo.url}
              download={myInstructivo.filename}
              className="min-h-[40px] px-4 rounded-xl bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-[0_0_15px_rgba(52,211,153,0.3)]"
            >
              <span className="material-symbols-outlined text-[18px]">download</span>
              <span>Descargar Instructivo</span>
            </a>
          </div>
        </div>
      )}

      {/* Accesos directos a recursos virtuales con reseña descriptiva (Punto 10) */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-teal-300 flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px]">language</span>
          <span>Accesos Directos a Recursos y Bibliotecas Virtuales</span>
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {VIRTUAL_RESOURCES.map((res) => (
            <a
              key={res.url}
              href={res.url}
              target="_blank"
              rel="noopener noreferrer"
              className="glass-panel rounded-2xl p-4 border border-teal-400/30 hover:border-teal-300 transition flex flex-col justify-between gap-3 group"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-300 border border-teal-400/30">
                    {res.badge}
                  </span>
                  <span className="material-symbols-outlined text-[18px] text-teal-300 group-hover:translate-x-0.5 transition">
                    open_in_new
                  </span>
                </div>
                <h3 className="font-bold text-base text-white group-hover:text-teal-200 transition">
                  {res.title}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">{res.description}</p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-300">
                <span>Ingresar al portal</span>
                <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
              </span>
            </a>
          ))}
        </div>
      </div>

      {msg && (
        <div className="rounded-xl bg-teal-950/60 border border-teal-400/40 px-4 py-3 text-sm text-teal-100">
          {msg}
        </div>
      )}

      {/* Formulario de subida: oculto y bloqueado en servidor para el rol Familias */}
      {canUpload && (
        <form
          onSubmit={handleUpload}
          className="glass-panel rounded-2xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-center"
        >
          <input
            required
            placeholder="Título del material *"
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
            className="min-h-[40px] px-4 rounded-xl bg-teal-400 text-slate-950 font-bold text-sm cursor-pointer"
          >
            Cargar PDF
          </button>
        </form>
      )}

      <div className="flex flex-wrap gap-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar material institucional..."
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

      {filtered.length === 0 ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-sm text-slate-400">
          No hay archivos PDF institucionales cargados para el filtro actual. Podés utilizar los accesos directos superiores.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((d) => (
            <div key={d.id} className="glass-panel rounded-2xl p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-mono text-teal-300">{d.category}</span>
                <h3 className="font-bold text-sm truncate">{d.title}</h3>
                <p className="text-xs text-slate-400 truncate">
                  {d.filename} · {(d.size / 1024).toFixed(0)} KB
                </p>
              </div>
              <a
                href={`/api/documents/${d.id}/download`}
                target="_blank"
                rel="noreferrer"
                className="min-h-[38px] px-3.5 rounded-xl bg-teal-500/20 border border-teal-400/40 text-teal-300 text-xs font-semibold flex items-center gap-1 shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]">visibility</span>
                <span>Ver / Descargar</span>
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
