"use client";

import { Suspense, useState } from "react";
import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";

function mapAuthError(code: string | null): string | null {
  if (!code) return null;
  switch (code) {
    case "AccessDenied":
      return "Acceso denegado: tu correo no figura en la lista de usuarios autorizados por Conducción o no pertenece al dominio institucional @abc.gob.ar.";
    case "Configuration":
      return "Falta configurar las credenciales de Google OAuth (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) en las variables de entorno del servidor.";
    case "OAuthSignin":
    case "OAuthCallback":
    case "OAuthCallbackError":
      return "No se pudo completar la autenticación con Google. Verificá tu conexión e intentá nuevamente.";
    default:
      return "No se pudo iniciar sesión. Si el problema persiste, comunicate con Conducción de la E.E.S. N° 45.";
  }
}

function LoginFormContent() {
  const searchParams = useSearchParams();
  const [signingIn, setSigningIn] = useState(false);
  const urlError = mapAuthError(searchParams.get("error"));

  async function handleGoogleLogin() {
    setSigningIn(true);
    await signIn("google", { callbackUrl: "/dashboard" });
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
              Plataforma institucional oficial para Educación Secundaria Orientada en{" "}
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
            El acceso institucional requiere cuenta <span className="text-cyan-300 font-mono">@abc.gob.ar</span>{" "}
            habilitada por Conducción. Las familias ingresan con su cuenta Google previamente validada.
          </div>
        </div>

        {/* Panel de autenticación oficial (Producción) */}
        <div className="lg:col-span-3 glass-panel rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-6">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[11px] font-bold uppercase tracking-wider mb-2">
                <span className="material-symbols-outlined text-[14px]">lock</span>
                Acceso Seguro Institucional
              </span>
              <h2 className="text-2xl font-bold text-white">Iniciar Sesión</h2>
              <p className="text-sm text-slate-400 mt-1">
                Autenticación verificada con Google OAuth 2.0 y control de permisos por rol en servidor.
              </p>
            </div>

            {urlError && (
              <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-4 py-3 text-sm text-rose-200 flex items-start gap-2.5">
                <span className="material-symbols-outlined text-rose-400 text-[20px] mt-0.5 shrink-0">error</span>
                <span>{urlError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={signingIn}
              onClick={handleGoogleLogin}
              className="w-full min-h-[52px] rounded-xl bg-gradient-to-r from-cyan-400 to-blue-600 text-slate-950 font-bold text-sm flex items-center justify-center gap-2.5 hover:brightness-110 transition cursor-pointer shadow-[0_0_20px_rgba(0,240,255,0.28)] disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[22px]">login</span>
              <span>
                {signingIn
                  ? "Redirigiendo a Google..."
                  : "Continuar con Google (@abc.gob.ar / Familias validadas)"}
              </span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="rounded-xl bg-slate-900/65 border border-slate-800 p-3.5 space-y-1">
                <p className="text-xs font-bold text-cyan-200 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">badge</span>
                  Personal Institucional
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Conducción, Docentes, Preceptores y EOE deben ingresar con su cuenta{" "}
                  <span className="font-mono text-slate-200">@abc.gob.ar</span> autorizada.
                </p>
              </div>
              <div className="rounded-xl bg-slate-900/65 border border-slate-800 p-3.5 space-y-1">
                <p className="text-xs font-bold text-sky-200 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">family_restroom</span>
                  Familias y Responsables
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Ingresá con tu cuenta Google personal previamente vinculada por la escuela al legajo del estudiante.
                </p>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-800 pt-4 text-xs text-slate-400 flex items-center justify-between gap-2 flex-wrap">
            <span>¿No podés ingresar con tu cuenta?</span>
            <span className="text-slate-300 font-semibold">Solicitá la habilitación a Conducción / Preceptoría.</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen aero-canvas-glow flex items-center justify-center p-4 text-slate-300 text-sm">
          Cargando acceso institucional...
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
