"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { INSTITUTIONAL_WHATSAPP } from "@/lib/themes";

interface FamilyAnnouncement {
  recipientId: string | null;
  announcementId: string;
  title: string;
  body: string;
  kind: string;
  targetType: string;
  scopeCategory: "privado" | "curso" | "institucional";
  scopeLabel: string;
  targetStudentName: string | null;
  senderName: string;
  senderRole: string;
  createdAt: string;
  readAt: string | null;
}

const ROLE_LABELS: Record<string, string> = {
  conduccion: "Conducción",
  preceptor: "Preceptoría",
  eoe: "Equipo de Orientación Escolar (EOE)",
  docente: "Docente",
};

export default function ComunicadosFamiliasPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"todos" | "privado" | "curso" | "institucional">("todos");
  const [search, setSearch] = useState("");
  const [markingId, setMarkingId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/families", { cache: "no-store" });
      if (res.ok) {
        setData(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function markRead(ann: FamilyAnnouncement) {
    if (!ann.recipientId) return;
    setMarkingId(ann.announcementId);
    try {
      await fetch("/api/families", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipientId: ann.recipientId, markRead: true }),
      });
      await load();
    } finally {
      setMarkingId(null);
    }
  }

  const announcements: FamilyAnnouncement[] = data?.announcements ?? [];

  const counts = useMemo(() => {
    let privado = 0;
    let curso = 0;
    let institucional = 0;
    for (const a of announcements) {
      if (a.scopeCategory === "privado") privado++;
      else if (a.scopeCategory === "curso") curso++;
      else institucional++;
    }
    return { total: announcements.length, privado, curso, institucional };
  }, [announcements]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return announcements.filter((a) => {
      if (filter !== "todos" && a.scopeCategory !== filter) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.body.toLowerCase().includes(q) ||
        a.scopeLabel.toLowerCase().includes(q) ||
        a.senderName.toLowerCase().includes(q)
      );
    });
  }, [announcements, filter, search]);

  if (loading) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">
        Cargando bandeja de comunicados...
      </div>
    );
  }

  if (!data || data.role !== "familia") {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center space-y-3">
        <h1 className="text-xl font-bold">Bandeja de Comunicados para Familias</h1>
        <p className="text-sm text-slate-300">
          Para emitir o gestionar comunicados institucionales ingresá a{" "}
          <Link href="/familias" className="text-cyan-300 underline font-semibold">
            Familias y Comunicados
          </Link>
          .
        </p>
      </div>
    );
  }

  if (!data.aicAccepted) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center space-y-4 border-sky-400/40">
        <span className="material-symbols-outlined text-sky-400 text-4xl">gavel</span>
        <h1 className="text-xl font-bold text-sky-200">Aceptación previa de los AIC</h1>
        <p className="text-sm text-slate-300 max-w-lg mx-auto">
          Antes de consultar los comunicados institucionales, debés descargar y aceptar los Acuerdos Institucionales de
          Convivencia (AIC) en el inicio del portal familiar.
        </p>
        <Link
          href="/familias"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 text-slate-950 font-bold text-sm"
        >
          Ir a Inicio Familias
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <span className="text-xs font-mono text-sky-300">PORTAL DE FAMILIAS — E.E.S. N° 45</span>
          <h1 className="text-2xl font-bold">Comunicados</h1>
          <p className="text-sm text-slate-400">
            Mensajes privados de sus estudiantes vinculados, avisos del curso y comunicados generales de la escuela.
          </p>
        </div>
        <a
          href={INSTITUTIONAL_WHATSAPP.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-xs font-bold hover:bg-emerald-500/30 w-fit"
        >
          <span className="material-symbols-outlined text-base">chat</span>
          WhatsApp Escuela: {INSTITUTIONAL_WHATSAPP.display}
        </a>
      </div>

      {/* Filtros y buscador */}
      <div className="glass-panel rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setFilter("todos")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
              filter === "todos"
                ? "bg-sky-400 text-slate-950 border-sky-300"
                : "bg-slate-900 border-slate-700 text-slate-300"
            }`}
          >
            Todos ({counts.total})
          </button>
          <button
            type="button"
            onClick={() => setFilter("privado")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
              filter === "privado"
                ? "bg-violet-400 text-slate-950 border-violet-300"
                : "bg-slate-900 border-slate-700 text-slate-300"
            }`}
          >
            Privados ({counts.privado})
          </button>
          <button
            type="button"
            onClick={() => setFilter("curso")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
              filter === "curso"
                ? "bg-cyan-400 text-slate-950 border-cyan-300"
                : "bg-slate-900 border-slate-700 text-slate-300"
            }`}
          >
            Del Curso ({counts.curso})
          </button>
          <button
            type="button"
            onClick={() => setFilter("institucional")}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
              filter === "institucional"
                ? "bg-amber-400 text-slate-950 border-amber-300"
                : "bg-slate-900 border-slate-700 text-slate-300"
            }`}
          >
            Institucionales ({counts.institucional})
          </button>
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por asunto, mensaje o remitente..."
          className="min-h-[38px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-xs w-full lg:w-72"
        />
      </div>

      {/* Lista de comunicados */}
      {filtered.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center text-slate-400 space-y-2">
          <span className="material-symbols-outlined text-4xl text-slate-600">mark_email_read</span>
          <p className="text-sm">No hay comunicados para mostrar con el filtro actual.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((a) => {
            const badgeCls =
              a.scopeCategory === "privado"
                ? "bg-violet-500/20 border-violet-400/50 text-violet-200"
                : a.scopeCategory === "curso"
                  ? "bg-cyan-500/20 border-cyan-400/50 text-cyan-200"
                  : "bg-amber-500/20 border-amber-400/50 text-amber-200";
            return (
              <article
                key={a.announcementId}
                className={`glass-panel rounded-2xl p-5 border transition ${
                  a.readAt ? "border-slate-800/80" : "border-sky-400/45 shadow-[0_0_20px_rgba(56,189,248,0.08)]"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full border bg-cyan-500/20 border-cyan-400/60 text-cyan-100">
                        Enviado por: {ROLE_LABELS[a.senderRole] ?? a.senderRole}
                      </span>
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${badgeCls}`}>
                        {a.scopeLabel}
                      </span>
                      {!a.readAt && a.recipientId && (
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-sky-500/25 text-sky-200 border border-sky-400/40">
                          Nuevo
                        </span>
                      )}
                    </div>
                    <h2 className="text-base font-bold text-white">{a.title}</h2>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[11px] font-mono text-slate-400">
                      {new Date(a.createdAt).toLocaleString("es-AR")}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Enviado por <span className="text-slate-200 font-semibold">{a.senderName}</span> (
                      {ROLE_LABELS[a.senderRole] ?? a.senderRole})
                    </div>
                  </div>
                </div>

                <p className="text-sm text-slate-200 mt-3 whitespace-pre-wrap leading-relaxed">{a.body}</p>

                {a.recipientId && (
                  <div className="mt-4 pt-3 border-t border-slate-800/70 flex items-center justify-between text-xs">
                    {a.readAt ? (
                      <span className="text-emerald-300 flex items-center gap-1">
                        <span className="material-symbols-outlined text-sm">done_all</span>
                        Leído el {new Date(a.readAt).toLocaleString("es-AR")}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={markingId === a.announcementId}
                        onClick={() => markRead(a)}
                        className="px-3 py-1.5 rounded-lg bg-sky-500/20 border border-sky-400/40 text-sky-200 font-semibold cursor-pointer hover:bg-sky-500/30 disabled:opacity-50"
                      >
                        {markingId === a.announcementId ? "Registrando..." : "Marcar como leído"}
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
