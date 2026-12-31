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
    case "CredentialsSignin":
      return "No se encontró un estudiante/egresado habilitado con ese DNI y correo registrado. Verificá los datos o completá la solicitud de acceso para exalumnos.";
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
  const [showStudentDniBox, setShowStudentDniBox] = useState(false);
  const [studentDni, setStudentDni] = useState("");
  const [studentEmail, setStudentEmail] = useState("");
  const [studentError, setStudentError] = useState<string | null>(null);
  const [signingStudent, setSigningStudent] = useState(false);

  // Fase 23.3: Formulario de solicitud de acceso para exalumnos (con autorización previa de Conducción)
  const [showAlumniForm, setShowAlumniForm] = useState(false);
  const [alumniDni, setAlumniDni] = useState("");
  const [alumniName, setAlumniName] = useState("");
  const [alumniGradYear, setAlumniGradYear] = useState("");
  const [alumniEmail, setAlumniEmail] = useState("");
  const [alumniBusy, setAlumniBusy] = useState(false);
  const [alumniError, setAlumniError] = useState<string | null>(null);
  const [alumniSuccess, setAlumniSuccess] = useState<string | null>(null);

  const urlError = mapAuthError(searchParams.get("error"));
  const inactivityLogout = searchParams.get("reason") === "inactivity";

  async function handleGoogleLogin() {
    setSigningIn(true);
    await signIn("google", { callbackUrl: "/dashboard" });
  }

  async function handleStudentDniLogin(e: React.FormEvent) {
    e.preventDefault();
    setStudentError(null);
    setSigningStudent(true);
    try {
      const res = await signIn("student-dni", {
        dni: studentDni.trim(),
        email: studentEmail.trim().toLowerCase(),
        redirect: false,
      });
      if (!res || res.error) {
        setStudentError(
          "No se pudo validar tu DNI y correo. Si sos estudiante regular, pedí en Preceptoría que registren tu correo en tu Legajo; si sos exalumno, enviá la solicitud de acceso más abajo.",
        );
        setSigningStudent(false);
      } else {
        window.location.assign("/estudiante");
      }
    } catch {
      setStudentError("Error de conexión al iniciar sesión.");
      setSigningStudent(false);
    }
  }

  async function handleAlumniRequestSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAlumniError(null);
    setAlumniSuccess(null);
    setAlumniBusy(true);
    try {
      const res = await fetch("/api/completa-carrera/access-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dni: alumniDni.trim(),
          fullName: alumniName.trim(),
          graduationYear: Number(alumniGradYear),
          email: alumniEmail.trim().toLowerCase(),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setAlumniError(d.error || "No se pudo enviar la solicitud.");
      } else {
        setAlumniSuccess(
          d.message ||
            "Solicitud enviada. Conducción revisará tus datos y te notificará cuando tu acceso a la plataforma esté habilitado.",
        );
        setAlumniDni("");
        setAlumniName("");
        setAlumniGradYear("");
        setAlumniEmail("");
      }
    } catch {
      setAlumniError("Error de red al enviar la solicitud. Intentá nuevamente.");
    } finally {
      setAlumniBusy(false);
    }
  }

  return (
    <div className="min-h-screen aero-canvas-glow flex flex-col items-center justify-center p-4 md:p-8 gap-6">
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
            habilitada por Conducción. Las familias y estudiantes ingresan con su correo registrado.
          </div>
        </div>

        {/* Panel de autenticación oficial (Producción) */}
        <div className="lg:col-span-3 glass-panel rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-5">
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

            {inactivityLogout && (
              <div className="rounded-xl bg-amber-950/75 border border-amber-400/60 px-4 py-3 text-sm text-amber-100 flex items-start gap-2.5">
                <span className="material-symbols-outlined text-amber-300 text-[20px] mt-0.5 shrink-0">schedule</span>
                <span>
                  Tu sesión se cerró automáticamente tras 20 minutos de inactividad. Vuelve a iniciar sesión para
                  continuar.
                </span>
              </div>
            )}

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
                  : "Continuar con Google (@abc.gob.ar / Familias / Estudiantes)"}
              </span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-900/65 border border-slate-800 p-3.5 space-y-1">
                <p className="text-xs font-bold text-cyan-200 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">badge</span>
                  Personal Institucional
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Conducción, Docentes, Preceptores y EOE ingresan con su cuenta{" "}
                  <span className="font-mono text-slate-200">@abc.gob.ar</span> autorizada.
                </p>
              </div>
              <div className="rounded-xl bg-slate-900/65 border border-slate-800 p-3.5 space-y-1">
                <p className="text-xs font-bold text-emerald-200 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">school</span>
                  Familias y Estudiantes
                </p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Ingresá con tu correo Google registrado en el legajo o Libro Matriz (o con DNI para egresados).
                </p>
              </div>
            </div>

            <div className="border-t border-slate-800 pt-4 space-y-3">
              <button
                type="button"
                onClick={() => setShowStudentDniBox((v) => !v)}
                className="text-xs font-bold text-emerald-300 hover:text-emerald-200 flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">
                  {showStudentDniBox ? "expand_less" : "id_card"}
                </span>
                <span>Acceso Estudiante / Egresado Completa Carrera con DNI</span>
              </button>

              {showStudentDniBox && (
                <form
                  onSubmit={handleStudentDniLogin}
                  className="rounded-xl bg-slate-900/80 border border-emerald-400/35 p-3.5 space-y-2.5 text-xs"
                >
                  {studentError && (
                    <p className="rounded-lg bg-rose-950/60 border border-rose-400/40 px-3 py-2 text-rose-200">
                      {studentError}
                    </p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="text-slate-400">DNI del Estudiante / Egresado *</label>
                      <input
                        required
                        value={studentDni}
                        onChange={(e) => setStudentDni(e.target.value)}
                        placeholder="Ej. 47123456"
                        className="mt-1 w-full min-h-[38px] rounded-lg bg-slate-950 border border-slate-700 px-3 text-white"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400">Correo registrado</label>
                      <input
                        type="email"
                        value={studentEmail}
                        onChange={(e) => setStudentEmail(e.target.value)}
                        placeholder="tucorreo@email.com"
                        className="mt-1 w-full min-h-[38px] rounded-lg bg-slate-950 border border-slate-700 px-3 text-white"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={signingStudent}
                      className="min-h-[38px] px-4 rounded-xl bg-emerald-400 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
                    >
                      {signingStudent ? "Verificando..." : "Ingresar como Estudiante"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>

          <div className="border-t border-slate-800 pt-4 text-xs text-slate-400 flex items-center justify-between gap-2 flex-wrap">
            <span>¿No podés ingresar con tu cuenta?</span>
            <span className="text-slate-300 font-semibold">Solicitá la habilitación a Conducción / Preceptoría.</span>
          </div>
        </div>
      </div>

      {/* Fase 23.3: Bloque ubicado DEBAJO del formulario de inicio de sesión */}
      <div className="w-full max-w-4xl glass-panel rounded-2xl p-5 sm:p-6 border border-amber-400/50 bg-gradient-to-br from-amber-950/35 to-violet-950/30 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-amber-200 flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px]">workspace_premium</span>
              <span>¿Terminaste 6° Año y adeudás materias?</span>
            </h3>
            <p className="text-sm text-slate-200">
              Completa el formulario para darte acceso a la App e inscribirte a las mesas completa carrera.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowAlumniForm((v) => !v);
              setAlumniError(null);
            }}
            className="min-h-[42px] px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs shrink-0 cursor-pointer transition shadow-[0_0_16px_rgba(251,191,36,0.28)]"
          >
            {showAlumniForm ? "Ocultar formulario" : "Completar formulario de acceso"}
          </button>
        </div>

        {alumniSuccess && (
          <div className="rounded-xl bg-emerald-950/75 border border-emerald-400/60 px-4 py-3.5 text-sm text-emerald-100 flex items-start gap-2.5">
            <span className="material-symbols-outlined text-emerald-300 text-[20px] mt-0.5 shrink-0">check_circle</span>
            <span>{alumniSuccess}</span>
          </div>
        )}

        {showAlumniForm && (
          <form
            onSubmit={handleAlumniRequestSubmit}
            className="rounded-xl bg-slate-950/75 border border-amber-400/35 p-4 space-y-3 text-xs"
          >
            {alumniError && (
              <div className="rounded-lg bg-rose-950/60 border border-rose-400/50 px-3 py-2 text-rose-200">
                {alumniError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="text-slate-300 font-semibold">DNI *</label>
                <input
                  required
                  value={alumniDni}
                  onChange={(e) => setAlumniDni(e.target.value)}
                  placeholder="Sin puntos"
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-white font-mono"
                />
              </div>
              <div>
                <label className="text-slate-300 font-semibold">Apellido y Nombre *</label>
                <input
                  required
                  value={alumniName}
                  onChange={(e) => setAlumniName(e.target.value)}
                  placeholder="Ej.: Pérez, Lucía"
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-white"
                />
              </div>
              <div>
                <label className="text-slate-300 font-semibold">Año de egreso *</label>
                <input
                  required
                  type="number"
                  min={1980}
                  max={2035}
                  value={alumniGradYear}
                  onChange={(e) => setAlumniGradYear(e.target.value)}
                  placeholder="Ej.: 2024"
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-white font-mono"
                />
              </div>
              <div>
                <label className="text-slate-300 font-semibold">Correo electrónico *</label>
                <input
                  required
                  type="email"
                  value={alumniEmail}
                  onChange={(e) => setAlumniEmail(e.target.value)}
                  placeholder="tucorreo@gmail.com"
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-white"
                />
              </div>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={alumniBusy}
                className="min-h-[42px] px-6 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-extrabold text-xs cursor-pointer disabled:opacity-50"
              >
                {alumniBusy ? "Enviando solicitud..." : "Enviar solicitud de acceso"}
              </button>
            </div>
          </form>
        )}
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
