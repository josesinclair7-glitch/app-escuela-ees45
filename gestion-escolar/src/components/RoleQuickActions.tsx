"use client";

import Link from "next/link";

interface QuickAction {
  label: string;
  subtitle: string;
  href: string;
  icon: string;
  accent: string;
}

const ROLE_ACTIONS: Record<string, QuickAction[]> = {
  docente: [
    {
      label: "Asistencia de hoy",
      subtitle: "Tomar lista en tus cursos",
      href: "/asistencia",
      icon: "fact_check",
      accent: "from-sky-500/25 to-cyan-500/10 border-sky-400/50 text-sky-200",
    },
    {
      label: "Mis Calificaciones",
      subtitle: "Cursada regular e intensificación",
      href: "/calificaciones",
      icon: "grading",
      accent: "from-blue-500/25 to-indigo-500/10 border-blue-400/50 text-blue-200",
    },
    {
      label: "Aula Virtual",
      subtitle: "Actividades, PDFs y avisos por materia",
      href: "/aula-virtual",
      icon: "co_present",
      accent: "from-teal-500/25 to-emerald-500/10 border-teal-400/50 text-teal-200",
    },
    {
      label: "Actas Volantes",
      subtitle: "Mesas examinadoras asignadas",
      href: "/actas-volantes",
      icon: "assignment_turned_in",
      accent: "from-violet-500/25 to-amber-500/10 border-violet-400/50 text-violet-200",
    },
    {
      label: "Horarios",
      subtitle: "Grilla semanal institucional",
      href: "/horarios",
      icon: "schedule",
      accent: "from-emerald-500/25 to-teal-500/10 border-emerald-400/50 text-emerald-200",
    },
  ],
  preceptor: [
    {
      label: "Asistencia del curso",
      subtitle: "Toma diaria y eventos de jornada",
      href: "/asistencia",
      icon: "fact_check",
      accent: "from-cyan-500/25 to-sky-500/10 border-cyan-400/50 text-cyan-200",
    },
    {
      label: "Inasistencias docentes",
      subtitle: "Registro por bloque horario",
      href: "/asistencia",
      icon: "person_off",
      accent: "from-amber-500/25 to-orange-500/10 border-amber-400/50 text-amber-200",
    },
    {
      label: "Matriculación y Pases",
      subtitle: "Legajos, ingresos y salidas",
      href: "/matriculacion",
      icon: "badge",
      accent: "from-emerald-500/25 to-teal-500/10 border-emerald-400/50 text-emerald-200",
    },
    {
      label: "Horarios",
      subtitle: "Semáforo semanal por curso",
      href: "/horarios",
      icon: "schedule",
      accent: "from-violet-500/25 to-indigo-500/10 border-violet-400/50 text-violet-200",
    },
  ],
  auxiliar: [
    {
      label: "Reportar desperfecto",
      subtitle: "Aviso a Conducción / Mantenimiento",
      href: "/comunicados",
      icon: "build_circle",
      accent: "from-amber-500/25 to-orange-500/10 border-amber-400/50 text-amber-200",
    },
    {
      label: "Stock de insumos",
      subtitle: "Registro y control institucional",
      href: "/biblioteca",
      icon: "inventory_2",
      accent: "from-cyan-500/25 to-sky-500/10 border-cyan-400/50 text-cyan-200",
    },
    {
      label: "Pase de turno",
      subtitle: "Novedades diarias de la escuela",
      href: "/asistente",
      icon: "swap_horiz",
      accent: "from-emerald-500/25 to-teal-500/10 border-emerald-400/50 text-emerald-200",
    },
    {
      label: "Calendario escolar",
      subtitle: "Feriados, actos y jornadas",
      href: "/calendario",
      icon: "calendar_month",
      accent: "from-violet-500/25 to-indigo-500/10 border-violet-400/50 text-violet-200",
    },
  ],
  conduccion: [
    {
      label: "Tablero institucional",
      subtitle: "KPIs, cursos y movimientos",
      href: "/dashboard",
      icon: "dashboard",
      accent: "from-cyan-500/25 to-blue-500/10 border-cyan-400/50 text-cyan-200",
    },
    {
      label: "Carteles diarios",
      subtitle: "Mensajes y avisos de inicio",
      href: "/carteles-diarios",
      icon: "campaign",
      accent: "from-amber-500/25 to-orange-500/10 border-amber-400/50 text-amber-200",
    },
    {
      label: "POFA y Correos",
      subtitle: "Personal, cargos y @abc.gob.ar",
      href: "/admin",
      icon: "manage_accounts",
      accent: "from-emerald-500/25 to-teal-500/10 border-emerald-400/50 text-emerald-200",
    },
    {
      label: "Actas y Cierre",
      subtitle: "Mesas examinadoras y ciclo lectivo",
      href: "/actas-volantes",
      icon: "assignment_turned_in",
      accent: "from-violet-500/25 to-fuchsia-500/10 border-violet-400/50 text-violet-200",
    },
  ],
  eoe: [
    {
      label: "Seguimiento de inasistencias",
      subtitle: "Alertas acumuladas y desvinculados",
      href: "/eoe",
      icon: "crisis_alert",
      accent: "from-rose-500/25 to-amber-500/10 border-rose-400/50 text-rose-200",
    },
    {
      label: "Estudiantes PPI",
      subtitle: "Fichas, integradoras y proyectos",
      href: "/estudiantes-ppi",
      icon: "diversity_3",
      accent: "from-violet-500/25 to-indigo-500/10 border-violet-400/50 text-violet-200",
    },
    {
      label: "Calendario escolar",
      subtitle: "Períodos, mesas y jornadas",
      href: "/calendario",
      icon: "calendar_month",
      accent: "from-cyan-500/25 to-sky-500/10 border-cyan-400/50 text-cyan-200",
    },
  ],
  familia: [
    {
      label: "Mi Boletín / Calificaciones",
      subtitle: "Cursadas, recursadas y mesas",
      href: "/calificaciones",
      icon: "school",
      accent: "from-blue-500/25 to-sky-500/10 border-blue-400/50 text-blue-200",
    },
    {
      label: "Mi Asistencia",
      subtitle: "Resumen anual y tope de 28 faltas",
      href: "/asistencia-familias",
      icon: "fact_check",
      accent: "from-emerald-500/25 to-teal-500/10 border-emerald-400/50 text-emerald-200",
    },
    {
      label: "Horarios",
      subtitle: "Materias y docentes del curso",
      href: "/horarios",
      icon: "schedule",
      accent: "from-amber-500/25 to-orange-500/10 border-amber-400/50 text-amber-200",
    },
    {
      label: "Calendario escolar",
      subtitle: "Fechas importantes del ciclo",
      href: "/calendario",
      icon: "calendar_month",
      accent: "from-violet-500/25 to-indigo-500/10 border-violet-400/50 text-violet-200",
    },
  ],
  estudiante: [
    {
      label: "Mi Boletín / Calificaciones",
      subtitle: "Cursadas, recursadas y mesas",
      href: "/calificaciones",
      icon: "school",
      accent: "from-blue-500/25 to-sky-500/10 border-blue-400/50 text-blue-200",
    },
    {
      label: "Mi Asistencia",
      subtitle: "Resumen anual de inasistencias",
      href: "/asistencia-familias",
      icon: "fact_check",
      accent: "from-emerald-500/25 to-teal-500/10 border-emerald-400/50 text-emerald-200",
    },
    {
      label: "Aula Virtual",
      subtitle: "Actividades y materiales de tus materias",
      href: "/aula-virtual",
      icon: "co_present",
      accent: "from-teal-500/25 to-emerald-500/10 border-teal-400/50 text-teal-200",
    },
    {
      label: "Horarios",
      subtitle: "Materias y docentes del curso",
      href: "/horarios",
      icon: "schedule",
      accent: "from-amber-500/25 to-orange-500/10 border-amber-400/50 text-amber-200",
    },
    {
      label: "Calendario escolar",
      subtitle: "Fechas importantes del ciclo",
      href: "/calendario",
      icon: "calendar_month",
      accent: "from-violet-500/25 to-indigo-500/10 border-violet-400/50 text-violet-200",
    },
  ],
};

export default function RoleQuickActions({ role }: { role: string }) {
  const actions = ROLE_ACTIONS[role] ?? [];
  if (actions.length === 0) return null;

  return (
    <section className="space-y-2" aria-label="Accesos rápidos">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <span className="material-symbols-outlined text-[15px] text-cyan-400">bolt</span>
          <span>Accesos rápidos</span>
        </p>
      </div>
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          actions.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4"
        } gap-3`}
      >
        {actions.map((item) => (
          <Link
            key={`${item.href}-${item.label}`}
            href={item.href}
            className={`group rounded-2xl p-4 bg-gradient-to-br ${item.accent} border transition hover:scale-[1.01] active:scale-[0.99] flex items-center gap-3.5 min-h-[76px]`}
          >
            <div className="w-11 h-11 rounded-xl bg-slate-950/50 border border-white/10 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[24px]">{item.icon}</span>
            </div>
            <div className="min-w-0">
              <p className="font-bold text-sm text-white leading-tight truncate">{item.label}</p>
              <p className="text-[11px] text-slate-300/90 mt-0.5 line-clamp-1">{item.subtitle}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
