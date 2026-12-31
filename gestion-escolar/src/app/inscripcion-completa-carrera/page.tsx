"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

function AutogestionCompletaCarreraContent() {
  const sp = useSearchParams();
  const initialDni = sp.get("dni") ?? "";

  const [dni, setDni] = useState(initialDni);
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupData, setLookupData] = useState<any>(null);

  const [email, setEmail] = useState("");
  const [selectedKeys, setSelectedKeys] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<any>(null);

  async function runLookup(targetDni: string) {
    const clean = targetDni.replace(/\D/g, "").trim();
    if (!clean) return;
    setSearching(true);
    setLookupError(null);
    setSubmitError(null);
    setReceipt(null);
    try {
      const res = await fetch(`/api/completa-carrera/autogestion?dni=${encodeURIComponent(clean)}`, {
        cache: "no-store",
      });
      const d = await res.json();
      if (!res.ok || !d.found) {
        setLookupData(null);
        setLookupError(d.error || "No se encontró información para el DNI ingresado.");
      } else {
        setLookupData(d);
        setEmail(d.student?.email ?? "");
        const defaults: Record<string, boolean> = {};
        for (const ow of d.owedSubjects ?? []) {
          defaults[ow.key] = true;
        }
        setSelectedKeys(defaults);
      }
    } catch {
      setLookupError("Error de conexión al consultar el Libro Matriz.");
    } finally {
      setSearching(false);
    }
  }

  useEffect(() => {
    if (initialDni) {
      void runLookup(initialDni);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDni]);

  async function handleConfirmRegistration(e: React.FormEvent) {
    e.preventDefault();
    if (!lookupData?.student) return;
    setSubmitError(null);

    const chosen = (lookupData.owedSubjects ?? []).filter((s: any) => selectedKeys[s.key]);
    if (chosen.length === 0) {
      setSubmitError("Seleccioná con tilde al menos una materia adeudada.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/completa-carrera/autogestion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dni: lookupData.student.dni,
          email: email.trim().toLowerCase(),
          selectedSubjects: chosen,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setSubmitError(d.error || "No se pudo confirmar la inscripción.");
      } else {
        setReceipt(d.receipt);
      }
    } catch {
      setSubmitError("Error de red al enviar la solicitud.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen aero-canvas-glow py-8 px-4">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Encabezado */}
        <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 border border-amber-400/40">
          <div className="flex items-center gap-3.5">
            <img
              src="/escudo-ees45.jpeg"
              alt="Escudo E.E.S. N° 45"
              className="w-14 h-16 object-contain rounded-xl bg-slate-950/80 p-1 border border-amber-400/40 shrink-0"
            />
            <div>
              <span className="text-[11px] font-mono font-bold uppercase text-amber-300">
                E.E.S. N° 45 · PROGRAMA COMPLETA CARRERA
              </span>
              <h1 className="text-xl sm:text-2xl font-bold text-white">
                Inscripción a Mesas Completa Carrera
              </h1>
              <p className="text-xs text-slate-400">
                Autogestión por DNI vinculada con Libro Matriz digital y comprobante inmediato.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="min-h-[40px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px]">arrow_back</span>
              <span>Volver al Inicio</span>
            </Link>
          </div>
        </div>

        {/* Paso 1: Buscador por DNI */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runLookup(dni);
          }}
          className="glass-panel rounded-2xl p-5 space-y-3"
        >
          <label className="block text-xs font-bold uppercase tracking-wider text-cyan-200">
            1. Ingresá tu número de DNI (sin puntos)
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              required
              value={dni}
              onChange={(e) => setDni(e.target.value)}
              placeholder="Ej.: 47123456"
              className="flex-1 min-h-[44px] rounded-xl bg-slate-900 border border-slate-700 px-4 text-sm text-white font-mono"
            />
            <button
              type="submit"
              disabled={searching}
              className="min-h-[44px] px-6 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-extrabold text-sm cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">search</span>
              <span>{searching ? "Consultando Libro Matriz..." : "Consultar Materias Adeudadas"}</span>
            </button>
          </div>
          {lookupError && (
            <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-4 py-3 text-xs text-rose-200">
              {lookupError}
            </div>
          )}
        </form>

        {/* Comprobante inmediato al confirmar */}
        {receipt && (
          <div className="glass-panel rounded-2xl p-6 border-2 border-emerald-400/70 bg-emerald-950/25 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/60 text-emerald-200 text-[11px] font-bold uppercase">
                  <span className="material-symbols-outlined text-[14px]">check_circle</span>
                  Inscripción Registrada Correctamente
                </span>
                <h2 className="text-lg font-bold text-white">
                  Solicitud N° <span className="font-mono text-emerald-300">{receipt.requestCode}</span>
                </h2>
                <p className="text-xs text-slate-300">
                  Fecha y hora:{" "}
                  <strong>{new Date(receipt.createdAt).toLocaleString("es-AR")}</strong>
                </p>
              </div>

              <a
                href={`/api/completa-carrera/autogestion?receiptId=${encodeURIComponent(receipt.id)}&pdf=true`}
                target="_blank"
                rel="noreferrer"
                className="min-h-[42px] px-4 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold text-xs flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
                <span>Descargar Comprobante PDF</span>
              </a>
            </div>

            <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 text-xs space-y-2">
              <p>
                <span className="text-slate-400">Estudiante / Egresado:</span>{" "}
                <strong className="text-white">{receipt.fullName}</strong> (DNI {receipt.dni})
              </p>
              <p>
                <span className="text-slate-400">Correo electrónico de notificación:</span>{" "}
                <strong className="text-cyan-200 font-mono">{receipt.email}</strong>
              </p>
              <div className="pt-1">
                <p className="text-slate-400 mb-1">Materias solicitadas:</p>
                <ul className="list-disc pl-5 space-y-0.5 text-white font-semibold">
                  {(receipt.requestedSubjects ?? []).map((s: any, idx: number) => (
                    <li key={idx}>
                      {s.subjectName} ({s.yearLevel}° Año)
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <p className="text-xs text-slate-300">
              Conducción asignará fecha, horario y tribunal examinador. Recibirás un correo electrónico de confirmación
              y también podrás consultarlo ingresando al <strong>Portal Estudiante</strong>.
            </p>
          </div>
        )}

        {/* Paso 2 y 3: Datos personales del Libro Matriz, Correo y Selección de materias adeudadas */}
        {lookupData && !receipt && (
          <form onSubmit={handleConfirmRegistration} className="glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-slate-400 block">Apellido y Nombre</span>
                <strong className="text-sm text-white">{lookupData.student.fullName}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">DNI / Legajo</span>
                <strong className="text-sm text-cyan-200 font-mono">
                  {lookupData.student.dni} · {lookupData.student.legajo}
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block">Año de egreso / Estado</span>
                <strong className="text-sm text-amber-200">
                  {lookupData.student.graduationYear
                    ? `Egreso ${lookupData.student.graduationYear}`
                    : lookupData.student.status.toUpperCase()}
                </strong>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold uppercase tracking-wider text-cyan-200">
                2. Validá o ingresá tu Correo Electrónico *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tucorreo@gmail.com"
                className="w-full min-h-[42px] rounded-xl bg-slate-900 border border-slate-700 px-3.5 text-sm text-white"
              />
              <p className="text-[11px] text-slate-400">
                A este correo te enviaremos la confirmación oficial con día, horario y docentes cuando se conforme tu
                mesa examinadora.
              </p>
            </div>

            <div className="space-y-2.5">
              <label className="block text-xs font-bold uppercase tracking-wider text-amber-200">
                3. Seleccioná con tilde las materias adeudadas que deseás rendir
              </label>

              {(lookupData.owedSubjects ?? []).length === 0 ? (
                <div className="rounded-xl bg-emerald-950/40 border border-emerald-400/40 p-4 text-xs text-emerald-200">
                  No registrás materias adeudadas pendientes en el Libro Matriz digital.
                </div>
              ) : (
                <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
                  {lookupData.owedSubjects.map((subj: any) => {
                    const checked = Boolean(selectedKeys[subj.key]);
                    return (
                      <label
                        key={subj.key}
                        className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer hover:bg-slate-800/50 text-xs"
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedKeys((prev) => ({ ...prev, [subj.key]: e.target.checked }))
                            }
                            className="w-4 h-4 accent-amber-400"
                          />
                          <span className="font-bold text-white text-sm">{subj.subjectName}</span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-200 font-mono text-[11px]">
                          {subj.yearLevel}° Año
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {submitError && (
              <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-4 py-3 text-xs text-rose-200">
                {submitError}
              </div>
            )}

            {(lookupData.owedSubjects ?? []).length > 0 && (
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto min-h-[46px] px-7 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 font-extrabold text-sm cursor-pointer disabled:opacity-50 shadow-[0_0_20px_rgba(251,191,36,0.3)]"
                >
                  {submitting ? "Confirmando inscripción..." : "Confirmar inscripción"}
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

export default function InscripcionCompletaCarreraPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen aero-canvas-glow flex items-center justify-center p-6 text-slate-300 text-sm">
          Cargando autogestión de Mesas Completa Carrera...
        </div>
      }
    >
      <AutogestionCompletaCarreraContent />
    </Suspense>
  );
}
