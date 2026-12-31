/**
 * Motor puro del Cartel de Bienvenida Diario (Modal Dinámico — Fase 16) — E.E.S. N° 45.
 * Sin "server-only" para funcionar tanto en el servidor (/api/daily-welcome),
 * como en modo Offline en el cliente y en los tests unitarios.
 */

export type WelcomeRole = "conduccion" | "docente" | "preceptor" | "eoe" | "familia" | "estudiante";

export type WelcomeCategory =
  | "conduccion_urgente"
  | "conduccion_personalizado"
  | "cumpleanos"
  | "cumpleanos_estudiante"
  | "ultimo_dia_habil"
  | "alerta"
  | "calendario"
  | "efemeride"
  | "tip"
  | "frase_docente";

export type RepeatMode = "unica_vez" | "diario" | "semanal" | "dias_especificos";
export type TargetType = "todos" | "roles" | "usuario";

export interface CustomDailyWelcomeMessage {
  id: string;
  title: string;
  message: string;
  targetType: TargetType | string;
  targetRoles?: string[] | null;
  targetUserId?: string | null;
  isGlobalPriority: boolean;
  startDate: string; // YYYY-MM-DD
  endDate?: string | null; // YYYY-MM-DD
  repeatMode: RepeatMode | string;
  repeatWeekdays?: number[] | null; // 0=Dom..6=Sáb
  active: boolean;
}

export interface StudentBirthdayItem {
  fullName: string; // Nombre y Apellido
  courseLabel: string; // ej. "3° A"
}

export interface UpcomingCalendarItem {
  title: string;
  startDate: string;
  endDate?: string | null;
  type?: string | null;
}

export interface DailyWelcomeContext {
  userId?: string;
  role: WelcomeRole;
  todayStr: string; // YYYY-MM-DD
  firstName: string;
  birthDate?: string | null; // YYYY-MM-DD
  studentBirthdaysToday?: StudentBirthdayItem[]; // Solo poblado para Docentes y Preceptores de esos cursos
  customMessages?: CustomDailyWelcomeMessage[];
  holidayDates?: string[]; // YYYY-MM-DD (feriados/asuetos para cálculo de último día hábil)
  openCursadaPeriods?: string[];
  openMesaPeriods?: string[];
  eoePendingReferrals?: number;
  eoeConsecutiveAlertsCount?: number;
  familyUnreadAnnouncements?: number;
  upcomingEvent?: UpcomingCalendarItem | null;
  randomFn?: () => number; // inyectable para tests determinísticos
}

export interface DailyWelcomeCardData {
  greeting: string;
  badge: string;
  category: WelcomeCategory;
  priority: 1 | 2 | 3 | 4;
  title: string;
  message: string;
  ctaLabel: string;
  customMessageId?: string;
  actionHref?: string;
  actionText?: string;
}

/**
 * Extrae y formatea en Title Case el nombre de pila del usuario.
 * Soporta formatos "María López" y "LÓPEZ, MARÍA ELENA".
 */
export function extractFirstName(
  fullName?: string | null,
  explicitFirstName?: string | null,
): string {
  const toTitle = (word: string) => {
    const clean = word.trim();
    if (!clean) return "";
    return clean.charAt(0).toLocaleUpperCase("es-AR") + clean.slice(1).toLocaleLowerCase("es-AR");
  };

  if (explicitFirstName && explicitFirstName.trim()) {
    const firstToken = explicitFirstName.trim().split(/\s+/)[0] ?? "";
    if (firstToken) return toTitle(firstToken);
  }

  const raw = String(fullName ?? "").trim();
  if (!raw) return "Bienvenida/o";

  if (raw.includes(",")) {
    const afterComma = raw.split(",")[1]?.trim() ?? "";
    const token = afterComma.split(/\s+/)[0] ?? "";
    if (token) return toTitle(token);
  }

  const firstToken = raw.split(/\s+/)[0] ?? "";
  return toTitle(firstToken) || "Bienvenida/o";
}

/**
 * Verifica si `todayStr` (YYYY-MM-DD) coincide en mes y día con `birthDate` (YYYY-MM-DD).
 */
export function isBirthdayToday(todayStr: string, birthDate?: string | null): boolean {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(todayStr)) return false;
  const cleanBirth = birthDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanBirth)) return false;
  return todayStr.slice(5, 10) === cleanBirth.slice(5, 10);
}

/**
 * Verifica si un cartel configurado por Conducción está vigente y corresponde mostrarse en `todayStr`
 * según sus fechas de vigencia y su modo de repetición (`unica_vez`, `diario`, `semanal`, `dias_especificos`).
 */
export function matchesDailyMessageSchedule(
  msg: Pick<
    CustomDailyWelcomeMessage,
    "active" | "startDate" | "endDate" | "repeatMode" | "repeatWeekdays"
  >,
  todayStr: string,
): boolean {
  if (!msg.active) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayStr) || !/^\d{4}-\d{2}-\d{2}$/.test(msg.startDate)) {
    return false;
  }

  if (msg.repeatMode === "unica_vez") {
    return todayStr === msg.startDate;
  }

  if (todayStr < msg.startDate) return false;
  if (msg.endDate && /^\d{4}-\d{2}-\d{2}$/.test(msg.endDate) && todayStr > msg.endDate) {
    return false;
  }

  if (msg.repeatMode === "diario") {
    return true;
  }

  const todayDow = new Date(`${todayStr}T12:00:00Z`).getUTCDay(); // 0=Dom..6=Sáb

  if (msg.repeatMode === "semanal") {
    const startDow = new Date(`${msg.startDate}T12:00:00Z`).getUTCDay();
    return todayDow === startDow;
  }

  if (msg.repeatMode === "dias_especificos") {
    const days = Array.isArray(msg.repeatWeekdays) ? msg.repeatWeekdays.map(Number) : [];
    return days.includes(todayDow);
  }

  return true;
}

/**
 * Verifica si el usuario actual es destinatario del cartel personalizado de Conducción.
 */
export function matchesDailyMessageRecipient(
  msg: Pick<CustomDailyWelcomeMessage, "targetType" | "targetRoles" | "targetUserId">,
  role: WelcomeRole,
  userId?: string,
): boolean {
  if (msg.targetType === "todos") return true;
  if (msg.targetType === "usuario") {
    return Boolean(userId && msg.targetUserId && msg.targetUserId === userId);
  }
  if (msg.targetType === "roles") {
    const roles = Array.isArray(msg.targetRoles) ? msg.targetRoles : [];
    return roles.includes(role);
  }
  return false;
}

/**
 * Determina si `todayStr` (YYYY-MM-DD) es el último día hábil (lunes a viernes,
 * descontando feriados/asuetos conocidos) de ese mes calendario.
 */
export function isLastBusinessDayOfMonth(todayStr: string, holidayDates: string[] = []): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayStr)) return false;
  const [yStr, mStr] = todayStr.split("-");
  const year = Number(yStr);
  const month = Number(mStr); // 1..12
  if (!year || !month) return false;

  const holidays = new Set(holidayDates);
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  for (let d = lastDayOfMonth; d >= 1; d--) {
    const dt = new Date(Date.UTC(year, month - 1, d));
    const dow = dt.getUTCDay(); // 0=Dom, 6=Sáb
    const candidate = `${yStr}-${mStr}-${String(d).padStart(2, "0")}`;
    if (dow !== 0 && dow !== 6 && !holidays.has(candidate)) {
      return todayStr === candidate;
    }
  }
  return false;
}

const EFEMERIDES_EXACTAS: Record<string, { title: string; text: string }> = {
  "01-25": {
    title: "Nacimiento de José Luis Cabezas",
    text: "Recordamos el valor de la memoria, la verdad y la libertad de expresión en nuestra democracia.",
  },
  "02-27": {
    title: "Creación de la Bandera Argentina (1812)",
    text: "Un día como hoy Manuel Belgrano enarboló por primera vez nuestra bandera a orillas del río Paraná.",
  },
  "03-08": {
    title: "Día Internacional de la Mujer",
    text: "Jornada de reflexión educativa sobre igualdad de derechos, participación e historia de las mujeres.",
  },
  "03-24": {
    title: "Día Nacional de la Memoria por la Verdad y la Justicia",
    text: "La escuela pública bonaerense construye memoria colectiva, democracia y derechos humanos cada día.",
  },
  "04-02": {
    title: "Día del Veterano y de los Caídos en la Guerra de Malvinas",
    text: "Homenaje permanente de nuestra comunidad educativa a los héroes de Malvinas.",
  },
  "05-11": {
    title: "Día del Himno Nacional Argentino",
    text: "En 1813 la Asamblea del Año XIII aprobó nuestra canción patria escrita por Vicente López y Planes.",
  },
  "05-25": {
    title: "Revolución de Mayo (1810)",
    text: "Celebramos el nacimiento del primer gobierno patrio y el compromiso con lo público.",
  },
  "06-20": {
    title: "Paso a la Inmortalidad del Gral. Manuel Belgrano",
    text: "Impulsor incansable de las escuelas públicas, gratuitas e inclusivas en nuestro territorio.",
  },
  "07-09": {
    title: "Día de la Independencia Argentina (1816)",
    text: "Aquel Congreso de Tucumán declaró la soberanía política de las Provincias Unidas.",
  },
  "08-17": {
    title: "Paso a la Inmortalidad del Gral. José de San Martín",
    text: "Recordamos su legado emancipador y su impulso a las bibliotecas y la educación pública.",
  },
  "09-11": {
    title: "Día del Maestro y la Maestra",
    text: "Reconocimiento a quienes sostienen con vocación el derecho social a la educación.",
  },
  "09-16": {
    title: "Día de los Derechos de los Estudiantes Secundarios",
    text: "Memoria activa de La Noche de los Lápices y protagonismo estudiantil en la escuela secundaria.",
  },
  "09-17": {
    title: "Día del Profesor y la Profesora",
    text: "Homenaje a José Manuel Estrada y a cada docente de nivel secundario de la Provincia de Buenos Aires.",
  },
  "09-30": {
    title: "Fundación del Partido de Almirante Brown (1873)",
    text: "Celebramos la identidad histórica, cultural y educativa de nuestro distrito y de Longchamps.",
  },
  "10-12": {
    title: "Día del Respeto a la Diversidad Cultural",
    text: "Promovemos el diálogo intercultural, el reconocimiento de los pueblos originarios y los derechos humanos.",
  },
  "11-10": {
    title: "Día de la Tradición",
    text: "En homenaje al natalicio de José Hernández, autor del Martín Fierro y referente cultural bonaerense.",
  },
  "11-20": {
    title: "Día de la Soberanía Nacional",
    text: "Conmemoramos la Vuelta de Obligado (1845) y la defensa de nuestra soberanía.",
  },
  "12-10": {
    title: "Día de los Derechos Humanos y la Restauración Democrática",
    text: "En 1983 la Argentina recuperó la democracia; la escuela secundaria es su espacio vivo de ciudadanía.",
  },
};

const EFEMERIDES_CULTURALES_FALLBACK: { title: string; text: string }[] = [
  {
    title: "Efeméride Educativa Bonaerense",
    text: "La Ley Provincial de Educación N.° 13.688 consagra la educación secundaria obligatoria como un derecho social fundamental en la Provincia de Buenos Aires.",
  },
  {
    title: "Historia Local — Longchamps y la Aviación",
    text: "El 6 de febrero de 1910, en Longchamps (Almirante Brown), Henri Brégi realizó el primer vuelo mecanizado homologado de Sudamérica.",
  },
  {
    title: "Cultura e Identidad Bonaerense",
    text: "La orientación en Ciencias Sociales promueve el pensamiento crítico, la memoria histórica y la participación ciudadana de nuestras y nuestros jóvenes.",
  },
  {
    title: "Lectura y Escuela Pública",
    text: "Las bibliotecas escolares de la Provincia de Buenos Aires acercan literatura, ciencia y ciudadanía digital a cada estudiante secundario.",
  },
];

const TIPS_BY_ROLE: Record<WelcomeRole, { title: string; text: string; href: string; action: string }[]> = {
  conduccion: [
    {
      title: "Tip rápido para Conducción",
      text: "Desde Carteles Diarios podés programar mensajes de bienvenida personalizados por rol, por usuario o globales urgentes con fechas y repeticiones.",
      href: "/carteles-diarios",
      action: "Configurar Carteles",
    },
    {
      title: "Tip rápido para Conducción",
      text: "Haciendo clic sobre cualquier curso en el Tablero Institucional podés abrir su ventana de estadísticas completas (matrícula, PPI, asistencia y cumplimiento de planillas).",
      href: "/dashboard",
      action: "Ir al Tablero",
    },
  ],
  docente: [
    {
      title: "Tip rápido para Docentes",
      text: "En la sección Estudiantes PPI podés consultar orientaciones pedagógicas, datos de la Maestra Integradora y subir actividades específicas adaptadas.",
      href: "/estudiantes-ppi",
      action: "Ver Estudiantes PPI",
    },
    {
      title: "Tip rápido para Docentes",
      text: "La plataforma cuenta con Modo Offline: si perdés conexión en el aula, tus cargas quedan guardadas y se sincronizan solas al volver internet.",
      href: "/calificaciones",
      action: "Ir a Calificaciones",
    },
  ],
  preceptor: [
    {
      title: "Tip rápido para Preceptoría",
      text: "En Cierre de Registros contás con el resumen acumulado por cierre de período (Días hábiles, Presentes, Ausentes y Justificados) filtrable por sección.",
      href: "/cierre-registros",
      action: "Ir a Cierre de Registros",
    },
    {
      title: "Tip rápido para Preceptoría",
      text: "Desde Calificaciones podés descargar en un clic la Planilla Sábana de doble entrada (Excel o PDF) con notas e inasistencias actualizadas a la fecha.",
      href: "/calificaciones",
      action: "Ver Planillas",
    },
  ],
  eoe: [
    {
      title: "Tip rápido para EOE",
      text: "En el Panel EOE tenés 3 cuadros desplegables: Inasistencias acumuladas (mayor a menor), 3 o más faltas consecutivas y Topes superados (10, 20 y 28).",
      href: "/eoe",
      action: "Abrir Panel EOE",
    },
    {
      title: "Tip rápido para EOE",
      text: "Desde cualquier fila de alerta en el Panel EOE podés abrir con un clic el resumen rápido de Legajo y teléfono familiar de contacto.",
      href: "/estudiantes-ppi",
      action: "Ver Estudiantes PPI",
    },
  ],
  familia: [
    {
      title: "Tip rápido para Familias",
      text: "En la bandeja de Comunicados encontrás reunidos los avisos individuales, del curso y generales de la escuela, indicando siempre qué área los envió.",
      href: "/comunicados",
      action: "Ver Comunicados",
    },
    {
      title: "Tip rápido para Familias",
      text: "Desde Asistencia e Inasistencias podés seguir el detalle diario de tu hijo/a y descargar el Resumen en PDF cuando lo necesites.",
      href: "/asistencia-familias",
      action: "Ver Asistencia",
    },
  ],
  estudiante: [
    {
      title: "Tip rápido para Estudiantes",
      text: "Desde tu portal podés consultar tu Boletín, el detalle de Asistencia, Horarios, Calendario Escolar y los Acuerdos Institucionales de Convivencia (AIC EES 45).",
      href: "/estudiante",
      action: "Ir a mi Portal",
    },
  ],
};

/** Frases alentadoras EXCLUSIVAS para roles institucionales (jamás se muestran al rol Familias). */
const TEACHER_ENCOURAGING_QUOTES: string[] = [
  "«Enseñar es dejar una huella que el tiempo no borra. ¡Gracias por tu compromiso cotidiano en la EES 45!»",
  "«Cada día en la escuela pública abre oportunidades reales para nuestras y nuestros estudiantes. ¡Que tengas una gran jornada!»",
  "«Educar es acompañar trayectorias con paciencia, mirada humana y convicción. ¡Gracias por ser parte del equipo!»",
  "«Detrás de cada logro estudiantil hay docentes, preceptores y equipos que nunca dejaron de confiar. ¡Buen comienzo de jornada!»",
];

function getEfemerideForDate(todayStr: string): { title: string; text: string } {
  const mmdd = todayStr.slice(5, 10);
  if (EFEMERIDES_EXACTAS[mmdd]) return EFEMERIDES_EXACTAS[mmdd];
  const dayNum = Number(todayStr.slice(8, 10)) || 1;
  return EFEMERIDES_CULTURALES_FALLBACK[dayNum % EFEMERIDES_CULTURALES_FALLBACK.length];
}

function buildRoleAlertCard(ctx: DailyWelcomeContext): {
  title: string;
  message: string;
  href?: string;
  actionText?: string;
} {
  if (ctx.role === "docente") {
    const openAll = [...(ctx.openCursadaPeriods ?? []), ...(ctx.openMesaPeriods ?? []).map((m) => `Mesa ${m}`)];
    if (openAll.length > 0) {
      return {
        title: "Períodos de calificación abiertos",
        message: `Actualmente están habilitados para carga: ${openAll.join(", ")}. Recordá registrar y guardar las calificaciones a tiempo en tus cursos o actas asignadas.`,
        href: "/calificaciones",
        actionText: "Ir a Calificaciones",
      };
    }
    return {
      title: "Recordatorio académico para tus cursos",
      message: "Recordá registrar la asistencia por materia en tus días y horarios de clase y acompañar el seguimiento de trayectorias.",
      href: "/asistencia",
      actionText: "Ir a Asistencia",
    };
  }

  if (ctx.role === "preceptor") {
    return {
      title: "Seguimiento diario de asistencia",
      message: "Recordá verificar la toma de lista diaria de tus cursos y monitorear las alertas tempranas de 3 inasistencias consecutivas y topes de 10, 20 y 28 faltas.",
      href: "/asistencia",
      actionText: "Tomar Asistencia",
    };
  }

  if (ctx.role === "eoe") {
    const consec = ctx.eoeConsecutiveAlertsCount ?? 0;
    const refs = ctx.eoePendingReferrals ?? 0;
    if (consec > 0 || refs > 0) {
      return {
        title: "Alertas activas de Trayectorias y EOE",
        message: `Hay ${consec} estudiante(s) con 3 o más inasistencias consecutivas y ${refs} derivación(es) pendiente(s) de atención.`,
        href: "/eoe",
        actionText: "Abrir Panel EOE",
      };
    }
    return {
      title: "Monitoreo preventivo de ausentismo",
      message: "Recordá revisar los 3 cuadros desplegables de inasistencias acumuladas, consecutivas y topes superados en el Panel EOE.",
      href: "/eoe",
      actionText: "Ir al Panel EOE",
    };
  }

  if (ctx.role === "conduccion") {
    const openAll = [...(ctx.openCursadaPeriods ?? []), ...(ctx.openMesaPeriods ?? []).map((m) => `Mesa ${m}`)];
    return {
      title: "Estado institucional del día",
      message:
        openAll.length > 0
          ? `Ventanas de calificación abiertas hoy: ${openAll.join(", ")}. Recordá supervisar el avance de carga docente y las alertas de asistencia en el Tablero.`
          : "Actualmente todas las ventanas de calificación están cerradas. Recordá monitorear la toma de lista del día y los movimientos de matrícula en el Tablero.",
      href: "/dashboard",
      actionText: "Ver Tablero",
    };
  }

  // Rol Familia: estrictamente sin datos internos ni de otros estudiantes
  const unread = ctx.familyUnreadAnnouncements ?? 0;
  return {
    title: "Seguimiento escolar en familia",
    message:
      unread > 0
        ? `Tenés ${unread} comunicado(s) sin leer en tu bandeja. Recordá revisar también la asistencia y el boletín actualizado de tu hijo/a.`
        : "Recordá consultar periódicamente la asistencia registrada, los comunicados de la escuela y el boletín de calificaciones.",
    href: unread > 0 ? "/comunicados" : "/asistencia-familias",
    actionText: unread > 0 ? "Leer Comunicados" : "Ver Asistencia",
  };
}

/**
 * Fase 16 — Módulo 8:
 * Construye el Cartel de Bienvenida Diario respetando la nueva jerarquía de prioridad:
 *  - Prioridad 1: Mensaje global o urgente configurado por Conducción activo para la fecha.
 *  - Prioridad 2: Cumpleaños del usuario logueado.
 *  - Prioridad 3: Cumpleaños de estudiantes del curso (SOLO para Docentes y Preceptores de ese curso).
 *  - Prioridad 4: Mensaje personalizado no urgente de Conducción / Último día hábil / Calendario / Alertas / Tips / Efemérides / Frases.
 */
export function buildDailyWelcomeCard(ctx: DailyWelcomeContext): DailyWelcomeCardData {
  const name = ctx.firstName || "Bienvenida/o";
  const greeting = `¡Buen día, ${name}!`;
  const rnd = ctx.randomFn ?? Math.random;

  const matchingCustom = (ctx.customMessages ?? []).filter(
    (m) =>
      matchesDailyMessageSchedule(m, ctx.todayStr) &&
      matchesDailyMessageRecipient(m, ctx.role, ctx.userId),
  );

  // PRIORIDAD 1 — Mensaje global o urgente configurado por Conducción
  const urgentCustom = matchingCustom.find((m) => m.isGlobalPriority);
  if (urgentCustom) {
    return {
      greeting,
      badge:
        urgentCustom.targetType === "todos"
          ? "Comunicado Global · Conducción EES 45"
          : "Aviso Destacado · Conducción EES 45",
      category: "conduccion_urgente",
      priority: 1,
      title: urgentCustom.title,
      message: urgentCustom.message,
      ctaLabel: "Entendido",
      customMessageId: urgentCustom.id,
    };
  }

  // PRIORIDAD 2 — Cumpleaños del usuario logueado
  if (isBirthdayToday(ctx.todayStr, ctx.birthDate)) {
    return {
      greeting: `¡Feliz cumpleaños, ${name}!`,
      badge: "Saludo Especial · E.E.S. N° 45",
      category: "cumpleanos",
      priority: 2,
      title: "¡Celebramos tu día en nuestra comunidad educativa!",
      message: `¡Feliz cumpleaños, ${name}! Que tengas un gran día en la EES 45 🎉`,
      ctaLabel: "¡Muchas gracias!",
    };
  }

  // PRIORIDAD 3 — Cumpleaños de estudiantes del curso (SOLO para Docentes y Preceptores de ese curso)
  if (
    (ctx.role === "docente" || ctx.role === "preceptor") &&
    Array.isArray(ctx.studentBirthdaysToday) &&
    ctx.studentBirthdaysToday.length > 0
  ) {
    const bdays = ctx.studentBirthdaysToday;
    const msgText =
      bdays.length === 1
        ? `🎂 Hoy cumple años ${bdays[0].fullName} de ${bdays[0].courseLabel}. ¡Recordá saludarlo/a en el curso!`
        : `🎂 Hoy cumplen años en tus cursos: ${bdays
            .map((b) => `${b.fullName} (${b.courseLabel})`)
            .join(", ")}.`;
    return {
      greeting,
      badge: "Cumpleaños en tus Cursos",
      category: "cumpleanos_estudiante",
      priority: 3,
      title:
        bdays.length === 1
          ? `Cumpleaños en ${bdays[0].courseLabel}`
          : `${bdays.length} cumpleaños hoy en tus cursos`,
      message: msgText,
      ctaLabel: "¡Empezar!",
    };
  }

  // PRIORIDAD 4 — Mensajes personalizados por rol/usuario (no urgentes), Último día hábil, Calendario, Tips, Efemérides y Frases
  const regularCustom = matchingCustom.find((m) => !m.isGlobalPriority);
  if (regularCustom) {
    return {
      greeting,
      badge: "Mensaje Institucional · Conducción",
      category: "conduccion_personalizado",
      priority: 4,
      title: regularCustom.title,
      message: regularCustom.message,
      ctaLabel: "Continuar",
      customMessageId: regularCustom.id,
    };
  }

  if (
    (ctx.role === "docente" || ctx.role === "preceptor" || ctx.role === "conduccion") &&
    isLastBusinessDayOfMonth(ctx.todayStr, ctx.holidayDates ?? [])
  ) {
    return {
      greeting,
      badge: "Recordatorio Mensual Importante",
      category: "ultimo_dia_habil",
      priority: 4,
      title: "Cierre administrativo y académico del mes",
      message:
        "📅 Hoy es el último día hábil del mes: recordá completar y cerrar el registro de calificaciones / asistencia mensual.",
      ctaLabel: "¡Empezar!",
      actionHref: ctx.role === "preceptor" ? "/cierre-registros" : "/calificaciones",
      actionText: ctx.role === "preceptor" ? "Ir a Cierre de Registros" : "Ir a Calificaciones",
    };
  }

  const pool: WelcomeCategory[] = ["alerta", "calendario", "efemeride", "tip"];
  if (ctx.role !== "familia") {
    pool.push("frase_docente");
  }

  const chosen = pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];

  if (chosen === "alerta") {
    const al = buildRoleAlertCard(ctx);
    return {
      greeting,
      badge: "Recordatorio del Día",
      category: "alerta",
      priority: 4,
      title: al.title,
      message: al.message,
      ctaLabel: "Continuar",
      actionHref: al.href,
      actionText: al.actionText,
    };
  }

  if (chosen === "calendario") {
    if (ctx.upcomingEvent) {
      const range =
        ctx.upcomingEvent.endDate && ctx.upcomingEvent.endDate !== ctx.upcomingEvent.startDate
          ? `${ctx.upcomingEvent.startDate} al ${ctx.upcomingEvent.endDate}`
          : ctx.upcomingEvent.startDate;
      return {
        greeting,
        badge: "Próxima Fecha · Calendario Escolar",
        category: "calendario",
        priority: 4,
        title: ctx.upcomingEvent.title,
        message: `Agendá esta próxima fecha institucional del Calendario Escolar: ${range}.`,
        ctaLabel: "¡Empezar!",
        actionHref: "/calendario",
        actionText: "Ver Calendario",
      };
    }
    return {
      greeting,
      badge: "Agenda Institucional",
      category: "calendario",
      priority: 4,
      title: "Calendario Escolar E.E.S. N° 45",
      message: "Consultá las fechas de evaluaciones, intensificaciones, jornadas y actos escolares en el Calendario Escolar.",
      ctaLabel: "¡Empezar!",
      actionHref: "/calendario",
      actionText: "Ver Calendario",
    };
  }

  if (chosen === "efemeride") {
    const ef = getEfemerideForDate(ctx.todayStr);
    return {
      greeting,
      badge: "Efeméride y Memoria",
      category: "efemeride",
      priority: 4,
      title: ef.title,
      message: ef.text,
      ctaLabel: "Continuar",
    };
  }

  if (chosen === "frase_docente" && ctx.role !== "familia" && ctx.role !== "estudiante") {
    const idx = Math.min(
      TEACHER_ENCOURAGING_QUOTES.length - 1,
      Math.floor(rnd() * TEACHER_ENCOURAGING_QUOTES.length),
    );
    return {
      greeting,
      badge: "Vocación y Escuela Pública",
      category: "frase_docente",
      priority: 4,
      title: "Un mensaje para tu jornada de hoy",
      message: TEACHER_ENCOURAGING_QUOTES[idx],
      ctaLabel: "¡Empezar!",
    };
  }

  // Tip corto de la app adaptado al rol
  const tips = TIPS_BY_ROLE[ctx.role] ?? TIPS_BY_ROLE.familia;
  const tip = tips[Math.min(tips.length - 1, Math.floor(rnd() * tips.length))];
  return {
    greeting,
    badge: "Tip de Uso · E.E.S. N° 45",
    category: "tip",
    priority: 4,
    title: tip.title,
    message: tip.text,
    ctaLabel: "¡Empezar!",
    actionHref: tip.href,
    actionText: tip.action,
  };
}
