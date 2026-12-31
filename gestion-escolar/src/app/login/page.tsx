"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { ROLE_THEMES, type RoleKey } from "@/lib/themes";

const TEST_ACCOUNTS: { email: string; role: RoleKey; label: string; detail: string }[] = [
  { email: "conduccion.ees45@abc.gob.ar", role: "conduccion", label: "Conducción (Dirección)", detail: "Acceso total · Cierre de ciclo · POFA · Auditoría" },
  { email: "docente.ees45@abc.gob.ar", role: "docente", label: "Docente (GRANELLA, Silvina)", detail: "Solo materias/cursos asignados · Calificaciones · Asistencia clase" },
  { email: "preceptor.ees45@abc.gob.ar", role: "preceptor", label: "Preceptora (WALTER, Fernanda)", detail: "1°A, 1°B, 2°A, 2°B TM · Asistencia institucional · Parte diario" },
  { email: "eoe.ees45@abc.gob.ar", role: "eoe", label: "Equipo de Orientación (EOE)", detail: "Trayectorias · Derivaciones · Intervenciones confidenciales" },
  { email: "familia.prueba@gmail.com", role: "familia", label: "Familia (Cuenta Vinculada)", detail: "Solo estudiantes vinculados · Boletines PDF · Comunicados" },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleLocalLogin(targetEmail: string) {
    setError(null);
    setLoading(targetEmail);
    try {
      const res = await signIn("dev-credentials", {
        email: targetEmail.trim().toLowerCase(),
        redirect: false,
      });
      if (!res || res.error) {
        setError("Acceso denegado: el correo no figura en la lista de usuarios autorizados o no cumple el dominio institucional @abc.gob.ar.");
        setLoading(null);
      } else {
        window.location.assign("/dashboard");
      }
    } catch {
      setError("No se pudo conectar con el servidor de autenticación. Verifique que la aplicación esté iniciada e intente nuevamente.");
      setLoading(null);
    }
  }

  return (
    <div className="min-h-screen aero-canvas-glow flex items-center justify-center p-4 md:p-8">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Panel institucional */}
        <div className="lg:col-span-2 glass-panel rounded-2xl p-6 flex flex-col justify-between gap-6 aero-glow">
          <div className="space-y-4">
            <div className="flex items-center gap-3.5">
              <img
                src="/escudo-ees45.jpeg"
                alt="Escudo Oficial E.E.S. N° 45"
                className="w-16 h-20 object-contain rounded-xl bg-slate-950/80 p-1 border border-cyan-400/40 shadow-[0_0_20px_rgba(0,240,255,0.28)] shrink-0"
              />
              <div>
                <h1 className="font-bold text-lg tracking-tight">GESTIÓN ESCOLAR INTEGRAL</h1>
                <p className="text-xs text-cyan-300 font-mono">E.E.S. N° 45 · 0004MS0045</p>
                <p className="text-[11px] text-slate-400">Orientación Ciencias Sociales</p>
              </div>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              Plataforma institucional para Educación Secundaria Orientada en{" "}
              <strong className="text-white">Ciencias Sociales</strong> (Longchamps, Almirante Brown, PBA).
            </p>
            <div className="space-y-2 text-xs text-slate-400 border-t border-slate-700/60 pt-4">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-cyan-400 text-[16px]">verified</span>
                <span>Resolución Conjunta 1650/24 (DGCyE PBA)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-emerald-400 text-[16px]">shield_lock</span>
                <span>Protección de Datos Personales — Ley 25.326</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-sky-400 text-[16px]">domain_verification</span>
                <span>Dominio @abc.gob.ar + lista autorizada</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-slate-900/70 border border-slate-700/60 p-3 text-xs text-slate-400">
            El acceso institucional requiere cuenta <span className="text-cyan-300 font-mono">@abc.gob.ar</span> habilitada por Conducción. Las familias ingresan con correo personal previamente validado.
          </div>
        </div>

        {/* Panel de autenticación */}
        <div className="lg:col-span-3 glass-panel rounded-2xl p-6 space-y-6">
          <div>
            <h2 className="text-xl font-bold">Iniciar Sesión</h2>
            <p className="text-sm text-slate-400 mt-1">
              Autenticación segura con verificación de permisos en servidor.
            </p>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-4 py-3 text-sm text-rose-200 flex items-start gap-2">
              <span className="material-symbols-outlined text-rose-400 text-[18px] mt-0.5">error</span>
              <span>{error}</span>
            </div>
          )}

          {/* Google OAuth */}
          <button
            type="button"
            onClick={() => signIn("google", { callbackUrl: "/dashboard" })}
            className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-cyan-400 to-blue-600 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 hover:brightness-110 transition cursor-pointer shadow-[0_0_18px_rgba(0,240,255,0.28)]"
          >
            <span className="material-symbols-outlined text-[20px]">login</span>
            <span>Continuar con Google (@abc.gob.ar / Familias validadas)</span>
          </button>

          {/* Ingreso con correo autorizado (entorno local) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (email.trim()) handleLocalLogin(email);
            }}
            className="space-y-3 border-t border-slate-700/60 pt-5"
          >
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Acceso Local por Correo Autorizado
              </label>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                ENTORNO DE PRUEBA
              </span>
            </div>
            <div className="flex gap-2">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="usuario@abc.gob.ar o correo familiar validado"
                className="flex-1 min-h-[44px] rounded-xl bg-slate-900/80 border border-slate-700 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                disabled={Boolean(loading)}
                className="min-h-[44px] px-4 rounded-xl bg-slate-800 border border-cyan-400/40 text-cyan-300 text-sm font-semibold hover:bg-cyan-400/15 transition cursor-pointer disabled:opacity-50"
              >
                {loading === email ? "..." : "Ingresar"}
              </button>
            </div>
          </form>

          {/* Accesos rápidos claramente identificados como datos de prueba */}
          <div className="space-y-2.5 border-t border-slate-700/60 pt-4">
            <p className="text-xs font-semibold text-slate-400">
              Perfiles de demostración y pruebas funcionales (cuentas marcadas como <span className="font-mono text-amber-300">isTest: true</span>):
            </p>
            <div className="grid grid-cols-1 gap-2">
              {TEST_ACCOUNTS.map((acc) => {
                const theme = ROLE_THEMES[acc.role];
                return (
                  <button
                    key={acc.email}
                    type="button"
                    disabled={Boolean(loading)}
                    onClick={() => handleLocalLogin(acc.email)}
                    className="w-full text-left min-h-[48px] px-3.5 py-2.5 rounded-xl bg-slate-900/65 border border-slate-700/70 hover:border-cyan-400/50 transition flex items-center justify-between gap-3 cursor-pointer disabled:opacity-50"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: theme.primary, boxShadow: `0 0 10px ${theme.primary}` }}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{acc.label}</div>
                        <div className="text-xs text-slate-400 truncate">{acc.detail}</div>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 shrink-0 hidden sm:inline">
                      {loading === acc.email ? "Ingresando..." : acc.email}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
