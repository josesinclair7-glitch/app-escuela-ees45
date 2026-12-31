export type RoleKey = "conduccion" | "docente" | "preceptor" | "eoe" | "familia" | "estudiante";

export interface RoleTheme {
  key: RoleKey;
  label: string;
  shortLabel: string;
  primary: string;
  secondary: string;
  gradientFrom: string;
  gradientTo: string;
  containerBg: string;
  borderGlow: string;
  badgeText: string;
  description: string;
}

export const ROLE_THEMES: Record<RoleKey, RoleTheme> = {
  conduccion: {
    key: "conduccion",
    label: "Conducción",
    shortLabel: "Conducción",
    primary: "#00F0FF",
    secondary: "#1E40AF",
    gradientFrom: "#00F0FF",
    gradientTo: "#1D4ED8",
    containerBg: "rgba(11, 59, 73, 0.55)",
    borderGlow: "rgba(0, 240, 255, 0.35)",
    badgeText: "#8CF6FF",
    description: "Administración integral, cierre de ciclo, POFA, normativa y auditoría",
  },
  docente: {
    key: "docente",
    label: "Docentes",
    shortLabel: "Docente",
    primary: "#A78BFA",
    secondary: "#7C3AED",
    gradientFrom: "#C4B5FD",
    gradientTo: "#7C3AED",
    containerBg: "rgba(76, 29, 149, 0.45)",
    borderGlow: "rgba(167, 139, 250, 0.38)",
    badgeText: "#DDD6FE",
    description: "Cursos asignados, asistencia por materia y calificaciones Res. 1650/24",
  },
  preceptor: {
    key: "preceptor",
    label: "Preceptores",
    shortLabel: "Preceptor",
    primary: "#2DD4BF",
    secondary: "#10B981",
    gradientFrom: "#2DD4BF",
    gradientTo: "#059669",
    containerBg: "rgba(6, 78, 59, 0.48)",
    borderGlow: "rgba(45, 212, 191, 0.36)",
    badgeText: "#99F6E4",
    description: "Asistencia institucional, parte diario, asistencia docente y biblioteca",
  },
  eoe: {
    key: "eoe",
    label: "Equipo de Orientación Escolar (EOE)",
    shortLabel: "EOE",
    primary: "#FB7185",
    secondary: "#F97316",
    gradientFrom: "#FB7185",
    gradientTo: "#EA580C",
    containerBg: "rgba(124, 45, 18, 0.45)",
    borderGlow: "rgba(251, 113, 133, 0.38)",
    badgeText: "#FECDD3",
    description: "Seguimiento de trayectorias, derivaciones e intervenciones confidenciales",
  },
  familia: {
    key: "familia",
    label: "Portal de Familias",
    shortLabel: "Familia",
    primary: "#38BDF8",
    secondary: "#0284C7",
    gradientFrom: "#7DD3FC",
    gradientTo: "#0284C7",
    containerBg: "rgba(12, 74, 110, 0.50)",
    borderGlow: "rgba(56, 189, 248, 0.36)",
    badgeText: "#BAE6FD",
    description: "Asistencia, boletines, horarios y docentes, comunicados, biblioteca y calendario",
  },
  estudiante: {
    key: "estudiante",
    label: "Portal de Estudiantes",
    shortLabel: "Estudiante",
    primary: "#34D399",
    secondary: "#0284C7",
    gradientFrom: "#6EE7B7",
    gradientTo: "#0284C7",
    containerBg: "rgba(6, 95, 70, 0.48)",
    borderGlow: "rgba(52, 211, 153, 0.36)",
    badgeText: "#A7F3D0",
    description: "Boletín, asistencia, horarios, calendario, AIC y Mesas Completa Carrera",
  },
};

export interface NavItem {
  id: string;
  label: string;
  href: string;
  icon: string;
  roles: RoleKey[];
  mobileQuick?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Tablero Institucional", href: "/dashboard", icon: "dashboard", roles: ["conduccion", "docente", "preceptor", "eoe"], mobileQuick: true },
  { id: "portal-familia", label: "Inicio Familias", href: "/familias", icon: "family_restroom", roles: ["familia"], mobileQuick: true },
  { id: "portal-estudiante", label: "Inicio Estudiante", href: "/estudiante", icon: "school", roles: ["estudiante"], mobileQuick: true },
  { id: "asistencia-familias", label: "Asistencia e Inasistencias", href: "/asistencia-familias", icon: "fact_check", roles: ["familia", "estudiante"], mobileQuick: true },
  { id: "comunicados-familia", label: "Comunicados", href: "/comunicados", icon: "mail", roles: ["familia", "estudiante"], mobileQuick: true },
  { id: "matriculacion", label: "Matriculación y Legajos", href: "/matriculacion", icon: "badge", roles: ["conduccion", "preceptor", "eoe"] },
  { id: "asistencia", label: "Asistencia", href: "/asistencia", icon: "fact_check", roles: ["conduccion", "preceptor", "docente"], mobileQuick: true },
  { id: "cierre-registros", label: "Cierre de Registros", href: "/cierre-registros", icon: "event_available", roles: ["conduccion", "preceptor"] },
  { id: "calificaciones", label: "Calificaciones y Boletines", href: "/calificaciones", icon: "grading", roles: ["conduccion", "docente", "preceptor", "eoe", "familia", "estudiante"], mobileQuick: true },
  { id: "aula-virtual", label: "Aula Virtual", href: "/aula-virtual", icon: "co_present", roles: ["conduccion", "docente", "preceptor", "familia", "estudiante"], mobileQuick: true },
  { id: "edte", label: "Consola EDTE (Trayectorias)", href: "/edte", icon: "account_tree", roles: ["conduccion", "preceptor", "eoe", "docente"] },
  { id: "estudiantes-ppi", label: "Estudiantes PPI", href: "/estudiantes-ppi", icon: "diversity_3", roles: ["conduccion", "preceptor", "docente", "eoe"] },
  { id: "actas-volantes", label: "Actas Volantes", href: "/actas-volantes", icon: "description", roles: ["conduccion", "preceptor", "docente"] },
  { id: "mesas-completa-carrera", label: "Mesas Completa Carrera", href: "/mesas-completa-carrera", icon: "workspace_premium", roles: ["conduccion"] },
  { id: "libro-matriz", label: "Libro Matriz", href: "/libro-matriz", icon: "menu_book", roles: ["conduccion", "preceptor"] },
  { id: "cierre-ciclo", label: "Cierre de Ciclo Lectivo", href: "/cierre-ciclo", icon: "event_repeat", roles: ["conduccion"] },
  { id: "archivo-historico", label: "Ciclo Lectivo Histórico", href: "/archivo-historico", icon: "inventory_2", roles: ["conduccion", "docente", "preceptor", "eoe"] },
  { id: "horarios", label: "Horarios por Curso", href: "/horarios", icon: "schedule", roles: ["conduccion", "docente", "preceptor", "eoe", "familia", "estudiante"] },
  { id: "docentes", label: "Docentes, Legajos y POFA", href: "/docentes", icon: "groups", roles: ["conduccion", "preceptor"] },
  { id: "asistencia-docente", label: "Asistencia Docente", href: "/asistencia-docente", icon: "how_to_reg", roles: ["conduccion"] },
  { id: "eoe", label: "Panel EOE", href: "/eoe", icon: "psychology", roles: ["conduccion", "eoe", "preceptor"] },
  { id: "familias", label: "Familias y Comunicados", href: "/familias", icon: "forum", roles: ["conduccion", "preceptor", "eoe", "docente"], mobileQuick: true },
  { id: "normativa", label: "Normativa (1650/24)", href: "/normativa", icon: "gavel", roles: ["conduccion", "docente", "preceptor"] },
  { id: "biblioteca", label: "Biblioteca", href: "/biblioteca", icon: "local_library", roles: ["conduccion", "docente", "preceptor", "eoe", "familia", "estudiante"], mobileQuick: true },
  { id: "calendario", label: "Calendario Escolar", href: "/calendario", icon: "calendar_month", roles: ["conduccion", "docente", "preceptor", "eoe", "familia", "estudiante"], mobileQuick: true },
  { id: "informes", label: "Informes y PDF", href: "/informes", icon: "picture_as_pdf", roles: ["conduccion"] },
  { id: "carteles-diarios", label: "Carteles Diarios", href: "/carteles-diarios", icon: "campaign", roles: ["conduccion"] },
  { id: "asistente", label: "Asistente de Consultas", href: "/asistente", icon: "auto_awesome", roles: ["conduccion", "docente", "preceptor", "eoe", "familia", "estudiante"] },
  { id: "admin", label: "Administración Integral", href: "/admin", icon: "admin_panel_settings", roles: ["conduccion"] },
];

export const INSTITUTIONAL_WHATSAPP = {
  display: "11 7620-4464",
  raw: "1176204464",
  url: "https://wa.me/5491176204464",
};
