"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";

export const INACTIVITY_TIMEOUT_MS = 20 * 60 * 1000; // 20 minutos exactos (1.200.000 ms)
export const INACTIVITY_WARNING_MS = 60 * 1000; // Aviso preventivo 60 segundos antes (a los 19 min)
const STORAGE_KEY = "gei_last_activity_ts";

export default function SessionInactivityGuard() {
  const pathname = usePathname();
  const lastActivityRef = useRef<number>(Date.now());
  const warningOpenRef = useRef<boolean>(false);
  const loggingOutRef = useRef<boolean>(false);

  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const resetActivity = useCallback((forceFromButton = false) => {
    if (loggingOutRef.current) return;
    // Si ya está abierto el cartel de los últimos 60s, requerir clic explícito en "Seguir conectado"
    if (warningOpenRef.current && !forceFromButton) return;

    const now = Date.now();
    lastActivityRef.current = now;
    warningOpenRef.current = false;
    setSecondsLeft(null);
    try {
      localStorage.setItem(STORAGE_KEY, String(now));
    } catch {
      // ignore storage errors
    }
  }, []);

  const performAutoLogout = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    try {
      localStorage.removeItem(STORAGE_KEY);
      sessionStorage.clear();
    } catch {
      // ignore
    }
    try {
      await signOut({ redirect: false });
    } catch {
      // ignore
    }
    window.location.replace("/login?reason=inactivity");
  }, []);

  // Reiniciar al cambiar de ruta dentro del portal
  useEffect(() => {
    resetActivity(false);
  }, [pathname, resetActivity]);

  // Escuchar todos los eventos de interacción del usuario + sincronización entre pestañas
  useEffect(() => {
    const now = Date.now();
    lastActivityRef.current = now;
    try {
      localStorage.setItem(STORAGE_KEY, String(now));
    } catch {
      // ignore
    }

    let lastWrite = 0;
    const onUserActivity = () => {
      if (loggingOutRef.current || warningOpenRef.current) return;
      const ts = Date.now();
      lastActivityRef.current = ts;
      if (ts - lastWrite > 2000) {
        lastWrite = ts;
        try {
          localStorage.setItem(STORAGE_KEY, String(ts));
        } catch {
          // ignore
        }
      }
    };

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === STORAGE_KEY && ev.newValue) {
        const parsed = Number(ev.newValue);
        if (Number.isFinite(parsed) && parsed > lastActivityRef.current) {
          lastActivityRef.current = parsed;
          warningOpenRef.current = false;
          setSecondsLeft(null);
        }
      }
    };

    const events: (keyof WindowEventMap)[] = [
      "mousemove",
      "mousedown",
      "keydown",
      "touchstart",
      "scroll",
      "click",
    ];
    for (const ev of events) {
      window.addEventListener(ev, onUserActivity, { passive: true });
    }
    window.addEventListener("storage", onStorage);

    const interval = window.setInterval(() => {
      if (loggingOutRef.current) return;
      let latest = lastActivityRef.current;
      try {
        const stored = Number(localStorage.getItem(STORAGE_KEY) ?? "0");
        if (Number.isFinite(stored) && stored > latest) {
          latest = stored;
          lastActivityRef.current = stored;
        }
      } catch {
        // ignore
      }

      const elapsed = Date.now() - latest;
      const remainingMs = INACTIVITY_TIMEOUT_MS - elapsed;

      if (remainingMs <= 0) {
        void performAutoLogout();
      } else if (remainingMs <= INACTIVITY_WARNING_MS) {
        warningOpenRef.current = true;
        setSecondsLeft(Math.max(1, Math.ceil(remainingMs / 1000)));
      } else if (warningOpenRef.current) {
        warningOpenRef.current = false;
        setSecondsLeft(null);
      }
    }, 1000);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, onUserActivity);
      }
      window.removeEventListener("storage", onStorage);
      window.clearInterval(interval);
    };
  }, [performAutoLogout]);

  if (secondsLeft === null) return null;

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
    >
      <div className="glass-panel rounded-2xl max-w-md w-full p-6 border-2 border-amber-400/75 shadow-[0_0_32px_rgba(251,191,36,0.28)] space-y-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-500/20 border border-amber-400/60 text-amber-300 flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[24px]">timer</span>
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-white">Aviso de inactividad de sesión</h3>
            <p className="text-sm text-slate-200 leading-relaxed">
              Tu sesión se cerrará en{" "}
              <strong className="text-amber-300 font-mono text-base">{secondsLeft}</strong> segundos por inactividad.
            </p>
            <p className="text-xs text-slate-400">
              Pulsá &ldquo;Seguir conectado&rdquo; para continuar trabajando sin perder ningún dato en pantalla.
            </p>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={() => resetActivity(true)}
            className="w-full sm:w-auto min-h-[44px] px-6 rounded-xl bg-gradient-to-r from-amber-400 to-cyan-400 text-slate-950 font-extrabold text-sm cursor-pointer hover:brightness-110 transition shadow-[0_0_18px_rgba(251,191,36,0.35)]"
          >
            Seguir conectado
          </button>
        </div>
      </div>
    </div>
  );
}
