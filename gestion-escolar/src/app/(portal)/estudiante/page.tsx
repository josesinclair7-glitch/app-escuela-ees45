"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import RoleQuickActions from "@/components/RoleQuickActions";
import { INSTITUTIONAL_WHATSAPP } from "@/lib/themes";

export default function EstudiantePortalPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/estudiante", { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 401) {
          window.location.replace("/login");
          return null;
        }
        const json = await r.json().catch(() => null);
        if (!r.ok) throw new Error(json?.error || "No se pudo cargar tu panel de estudiante.");
        return json;
      })
      .then((d) => {
        if (d) setData(d);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Error de conexión"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center text-slate-400">
        Cargando tu Portal de Estudiante...
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center text-rose-300 text-sm">
        {error}
      </div>
    );
  }

  const overview = data?.overview;
  const student = overview?.student;
  const isHistoricalExternal = Boolean(student?.isHistoricalExternal);
  const isCompletaCarreraEligible = Boolean(overview?.isCompletaCarreraEligible);
  const assignedBoards: any[] = overview?.assignedBoards ?? [];
  const owedSubjects: any[] = overview?.owedSubjects ?? [];
  const requests: any[] = overview?.requests ?? [];
  const boletin = data?.boletin;

  // Bloque 2.2c: Vista simplificada y segura "Mis Mesas Completa Carrera" para Egresados Históricos (externos)
  if (isHistoricalExternal) {
    return (
      <div className="space-y-6">
        <div className="glass-panel rounded-2xl p-5 border border-emerald-400/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src="/escudo-ees45.jpeg"
              alt="Escudo E.E.S. N° 45"
              className="w-14 h-16 object-contain rounded-xl bg-slate-950/80 p-1 border border-emerald-400/40 shrink-0"
            />
            <div>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-[11px] font-bold uppercase">
                Egresado Histórico · Completa Carrera
              </span>
              <h1 className="text-xl md:text-2xl font-bold text-white mt-0.5">Mis Mesas Completa Carrera</h1>
              <p className="text-xs text-slate-300 font-mono">
                {student?.fullName} · DNI {student?.dni}
                {student?.graduationYear ? ` · Año de egreso: ${student.graduationYear}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/AIC_EES45.pdf"
              target="_blank"
              rel="noreferrer"
              className="min-h-[42px] px-4 rounded-xl bg-sky-500/20 border border-sky-400/50 text-sky-200 font-bold text-xs flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
              <span>AIC EES 45 (PDF)</span>
            </a>
            <a
              href={INSTITUTIONAL_WHATSAPP.url}
              target="_blank"
              rel="noreferrer"
              className="min-h-[42px] px-4 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[18px]">chat</span>
              <span>WhatsApp: {INSTITUTIONAL_WHATSAPP.display}</span>
            </a>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-white">Mesas Examinadoras Asignadas</h2>
              <p className="text-xs text-slate-400">
                Detalle de tus mesas confirmadas por Conducción, fecha, horario, tribunal docente y resultado al cierre del acta.
              </p>
            </div>
          </div>

          {assignedBoards.length === 0 ? (
            <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-6 text-center text-sm text-slate-400">
              Aún no tenés mesas examinadoras confirmadas en el sistema. Ante cualquier duda, comunicate con Conducción.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {assignedBoards.map((b) => (
                <div
                  key={b.entryId}
                  className="rounded-2xl bg-slate-900/80 border border-violet-400/40 p-4 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-mono text-violet-300">
                        {b.yearLevel}° Año {b.actaCode ? `· Acta ${b.actaCode}` : ""}
                      </span>
                      <h3 className="text-sm font-bold text-white">{b.subjectName}</h3>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                        b.condition === "APROBADO"
                          ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                          : b.condition === "DESAPROBADO"
                            ? "bg-rose-500/20 border-rose-400/50 text-rose-200"
                            : "bg-cyan-500/20 border-cyan-400/50 text-cyan-200"
                      }`}
                    >
                      {b.displayStatus}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1 text-slate-300">
                    <div>
                      <span className="text-slate-400">Día:</span>{" "}
                      <strong className="text-white">{b.examDate}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400">Horario:</span>{" "}
                      <strong className="text-white">{b.examTime || "A confirmar"}</strong>
                    </div>
                    <div className="col-span-2">
                      <span className="text-slate-400">Tribunal designado:</span>{" "}
                      <span className="text-slate-200">
                        {b.tribunalNames?.length ? b.tribunalNames.join(" / ") : "Docente a designar"}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Encabezado Portal de Estudiantes */}
      <div className="glass-panel rounded-2xl p-4 sm:p-5 border border-emerald-400/35 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <img
            src="/escudo-ees45.jpeg"
            alt="Escudo E.E.S. N° 45"
            className="w-14 h-16 object-contain rounded-xl bg-slate-950/80 p-1 border border-emerald-400/40 shrink-0"
          />
          <div>
            <h1 className="text-xl md:text-2xl font-bold text-white">
              Portal de Estudiante — E.E.S. N° 45
            </h1>
            {student ? (
              <p className="text-xs md:text-sm text-slate-300 font-mono">
                {student.fullName} · DNI {student.dni} · Legajo {student.legajo}
                {boletin?.enrollment
                  ? ` · ${boletin.enrollment.yearLevel}° ${boletin.enrollment.divisionLetter} (${boletin.enrollment.shift})`
                  : student.graduationYear
                    ? ` · Egreso ${student.graduationYear}`
                    : ""}
              </p>
            ) : (
              <p className="text-xs text-slate-400">Consulta de boletín, asistencia, horarios, calendario y AIC.</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/AIC_EES45.pdf"
            target="_blank"
            rel="noreferrer"
            className="min-h-[42px] px-4 rounded-xl bg-sky-500/20 border border-sky-400/50 text-sky-200 font-bold text-xs flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
            <span>AIC EES 45 (PDF)</span>
          </a>
          <a
            href={INSTITUTIONAL_WHATSAPP.url}
            target="_blank"
            rel="noreferrer"
            className="min-h-[42px] px-4 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[18px]">chat</span>
            <span>WhatsApp: {INSTITUTIONAL_WHATSAPP.display}</span>
          </a>
        </div>
      </div>

      {/* Accesos rápidos base (iguales a Familias) */}
      <RoleQuickActions role="estudiante" />

      {/* Bloque 2.2b: Acceso diferenciado para Egresados no titulados (Completa Carrera) */}
      {isCompletaCarreraEligible && (
        <div className="glass-panel rounded-2xl p-5 border-2 border-amber-400/60 bg-gradient-to-br from-amber-950/35 to-violet-950/35 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/60 text-amber-200 text-[11px] font-bold uppercase">
                <span className="material-symbols-outlined text-[14px]">workspace_premium</span>
                Programa Completa Carrera (6.° Año finalizado con materias pendientes)
              </span>
              <h2 className="text-lg font-bold text-white mt-1">
                Inscripción y Seguimiento de Mesas Completa Carrera
              </h2>
              <p className="text-xs text-slate-300">
                Registrás <strong>{owedSubjects.length}</strong> materia(s) pendiente(s) de acreditación para obtener tu título secundario.
              </p>
            </div>
            <Link
              href={`/inscripcion-completa-carrera${student?.dni ? `?dni=${encodeURIComponent(student.dni)}` : ""}`}
              className="min-h-[44px] px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 shrink-0 shadow-[0_0_18px_rgba(251,191,36,0.3)]"
            >
              <span className="material-symbols-outlined text-[18px]">edit_document</span>
              <span>Inscripción a Mesas Completa Carrera</span>
            </Link>
          </div>

          {assignedBoards.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-amber-400/25">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-200">
                Mis Mesas Completa Carrera Asignadas
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {assignedBoards.map((b) => (
                  <div
                    key={b.entryId}
                    className="rounded-xl bg-slate-950/75 border border-violet-400/40 p-3.5 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white">
                        {b.subjectName} ({b.yearLevel}° Año)
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-[10px] font-bold">
                        {b.displayStatus}
                      </span>
                    </div>
                    <p className="text-slate-300">
                      Día: <strong>{b.examDate}</strong> · Horario: <strong>{b.examTime || "A confirmar"}</strong>
                      {b.actaCode ? ` · Acta ${b.actaCode}` : ""}
                    </p>
                    <p className="text-slate-400">
                      Tribunal: {b.tribunalNames?.length ? b.tribunalNames.join(" / ") : "A designar"}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {requests.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-amber-400/20 text-xs">
              <p className="font-bold text-slate-300">Solicitudes enviadas:</p>
              {requests.map((req: any) => (
                <div
                  key={req.id}
                  className="rounded-lg bg-slate-900/75 border border-slate-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    <strong className="font-mono text-amber-200">{req.requestCode}</strong> ·{" "}
                    {Array.isArray(req.requestedSubjects)
                      ? req.requestedSubjects.map((s: any) => `${s.subjectName} (${s.yearLevel}°)`).join(", ")
                      : ""}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 text-[10px] font-bold uppercase">
                    {req.status === "mesa_asignada" ? "Mesa asignada" : "Pendiente"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
