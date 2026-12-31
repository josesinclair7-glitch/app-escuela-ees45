"use client";

import { useEffect, useState } from "react";

interface MovementNotif {
  id: string;
  type: string;
  title: string;
  body: string | null;
  readAt: string | null;
  createdAt: string;
}

/**
 * Fase 16 — Módulo 4:
 * Cartel automático de aviso ante movimientos de matrícula (ingresos, salidas/pases o cambios de curso).
 * Se muestra a todos los roles institucionales EXCEPTO Familias (y para Docentes, ya viene filtrado en el backend
 * únicamente a quienes dictan clases en el curso origen y/o destino).
 */
export default function EnrollmentMovementModal({ role }: { role: string }) {
  const [unreadMovements, setUnreadMovements] = useState<MovementNotif[]>([]);
  const [dismissing, setDismissing] = useState(false);

  useEffect(() => {
    if (!role || role === "familia" || role === "estudiante") return;
    let cancelled = false;

    async function checkMovementAlerts() {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      try {
        const res = await fetch("/api/notifications", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        const items: MovementNotif[] = Array.isArray(data?.items) ? data.items : [];
        const unread = items.filter((n) => n.type === "movimiento_matricula" && !n.readAt);
        if (!cancelled) {
          setUnreadMovements(unread);
        }
      } catch {
        // Ignorar en caso de desconexión momentánea
      }
    }

    checkMovementAlerts();
    const timer = window.setInterval(checkMovementAlerts, 45_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [role]);

  if (role === "familia" || unreadMovements.length === 0) return null;

  async function handleAcknowledgeAll() {
    setDismissing(true);
    try {
      await Promise.all(
        unreadMovements.map((m) =>
          fetch("/api/notifications", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: m.id }),
          }).catch(() => null),
        ),
      );
    } finally {
      setUnreadMovements([]);
      setDismissing(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="movement-alert-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-amber-400/55 bg-slate-900/95 shadow-2xl overflow-hidden">
        <div className="h-1.5 w-full bg-gradient-to-r from-amber-400 via-cyan-400 to-emerald-400" />
        <div className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-300 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]">swap_horiz</span>
              </span>
              <div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300">
                  Aviso Institucional de Movimiento de Matrícula
                </span>
                <h2 id="movement-alert-title" className="text-base font-bold text-white">
                  Se registraron {unreadMovements.length} novedad(es) en cursos
                </h2>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {unreadMovements.map((m) => (
              <div
                key={m.id}
                className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5 text-xs space-y-1"
              >
                <p className="font-bold text-amber-200">{m.title}</p>
                {m.body && <p className="text-slate-300 leading-relaxed">{m.body}</p>}
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              disabled={dismissing}
              onClick={handleAcknowledgeAll}
              className="min-h-[40px] px-5 rounded-xl bg-gradient-to-r from-amber-400 to-cyan-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
            >
              {dismissing ? "Confirmando..." : "Entendido · Cerrar aviso"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
