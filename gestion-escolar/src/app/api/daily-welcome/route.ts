import { NextResponse } from "next/server";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getAccessibleSectionIds, handleApiError, requireUser } from "@/lib/rbac";
import {
  ensureSevenMandatoryPeriods,
  ensureThreeMesaPeriods,
  getActiveSchoolYear,
} from "@/lib/annual-grades";
import {
  extractFirstName,
  isBirthdayToday,
  matchesDailyMessageRecipient,
  matchesDailyMessageSchedule,
  type CustomDailyWelcomeMessage,
  type StudentBirthdayItem,
  type WelcomeRole,
} from "@/lib/daily-welcome";
import { syncDesvinculadoFromAttendance } from "@/lib/ppi-desvinculado";

/**
 * GET /api/daily-welcome
 * Devuelve únicamente el contexto autorizado para el rol del usuario logueado:
 *  - Carteles personalizados activos de Conducción que apliquen a la fecha y a este destinatario.
 *  - Cumpleaños del propio usuario.
 *  - Cumpleaños de estudiantes de sus cursos (EXCLUSIVAMENTE para Docentes y Preceptores de esos cursos).
 *  - Próximos eventos permitidos e indicadores resumidos propios de su rol.
 */
export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "docente", "preceptor", "eoe", "familia", "estudiante"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const clientDate = searchParams.get("date");
    const todayStr =
      clientDate && /^\d{4}-\d{2}-\d{2}$/.test(clientDate)
        ? clientDate
        : new Intl.DateTimeFormat("en-CA", {
            timeZone: "America/Argentina/Buenos_Aires",
          }).format(new Date());

    const [dbUser] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, user.id))
      .limit(1);

    const prefs =
      dbUser?.preferences && typeof dbUser.preferences === "object"
        ? (dbUser.preferences as Record<string, unknown>)
        : {};

    let explicitFirstName: string | null = null;
    let birthDate: string | null =
      typeof prefs.birthDate === "string" ? prefs.birthDate : null;

    if (dbUser?.staffId) {
      const [st] = await db
        .select({ firstName: schema.staff.firstName, birthDate: schema.staff.birthDate })
        .from(schema.staff)
        .where(eq(schema.staff.id, dbUser.staffId))
        .limit(1);
      if (st) {
        explicitFirstName = st.firstName || null;
        if (st.birthDate) birthDate = st.birthDate;
      }
    } else if (dbUser?.guardianId) {
      const [gd] = await db
        .select({ firstName: schema.guardians.firstName })
        .from(schema.guardians)
        .where(eq(schema.guardians.id, dbUser.guardianId))
        .limit(1);
      if (gd?.firstName) explicitFirstName = gd.firstName;
    } else if (dbUser?.studentId) {
      const [stu] = await db
        .select({ firstName: schema.students.firstName, birthDate: schema.students.birthDate })
        .from(schema.students)
        .where(eq(schema.students.id, dbUser.studentId))
        .limit(1);
      if (stu) {
        explicitFirstName = stu.firstName || null;
        if (stu.birthDate) birthDate = String(stu.birthDate);
      }
    }

    const firstName = extractFirstName(dbUser?.name ?? user.name, explicitFirstName);
    const aicAccepted =
      user.role !== "familia" || Boolean(typeof prefs.aicAcceptedAt === "string" && prefs.aicAcceptedAt);

    const activeCycle = await getActiveSchoolYear();

    // 1. Carteles Diarios configurados por Conducción activos para hoy y este destinatario
    const rawCustomMessages = await db
      .select()
      .from(schema.dailyWelcomeMessages)
      .where(eq(schema.dailyWelcomeMessages.active, true))
      .orderBy(desc(schema.dailyWelcomeMessages.isGlobalPriority), desc(schema.dailyWelcomeMessages.updatedAt));

    const customMessages: CustomDailyWelcomeMessage[] = rawCustomMessages
      .map((m) => ({
        id: m.id,
        title: m.title,
        message: m.message,
        targetType: m.targetType,
        targetRoles: Array.isArray(m.targetRoles) ? (m.targetRoles as string[]) : [],
        targetUserId: m.targetUserId,
        isGlobalPriority: m.isGlobalPriority,
        startDate: m.startDate,
        endDate: m.endDate,
        repeatMode: m.repeatMode,
        repeatWeekdays: Array.isArray(m.repeatWeekdays) ? (m.repeatWeekdays as number[]) : [],
        active: m.active,
      }))
      .filter(
        (m) =>
          matchesDailyMessageSchedule(m, todayStr) &&
          matchesDailyMessageRecipient(m, user.role as WelcomeRole, user.id),
      );

    // 2. Cumpleaños de estudiantes del curso (EXCLUSIVAMENTE para Docentes y Preceptores de ese curso)
    let studentBirthdaysToday: StudentBirthdayItem[] = [];
    if (activeCycle && (user.role === "docente" || user.role === "preceptor")) {
      const accessibleSecIds = await getAccessibleSectionIds(user);
      if (accessibleSecIds === null || accessibleSecIds.length > 0) {
        const stuRows = await db
          .select({
            firstName: schema.students.firstName,
            lastName: schema.students.lastName,
            birthDate: schema.students.birthDate,
            yearLevel: schema.sections.yearLevel,
            divisionLetter: schema.sections.divisionLetter,
          })
          .from(schema.enrollments)
          .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
          .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
          .where(
            and(
              eq(schema.enrollments.schoolYearId, activeCycle.id),
              eq(schema.enrollments.status, "activa"),
              isNull(schema.students.deletedAt),
              isNotNull(schema.students.birthDate),
              accessibleSecIds !== null ? inArray(schema.enrollments.sectionId, accessibleSecIds) : undefined,
            ),
          )
          .orderBy(asc(schema.sections.yearLevel), asc(schema.students.lastName));

        studentBirthdaysToday = stuRows
          .filter((s) => isBirthdayToday(todayStr, s.birthDate))
          .map((s) => ({
            fullName: `${s.firstName} ${s.lastName}`.trim(),
            courseLabel: `${s.yearLevel}° ${s.divisionLetter}`,
          }));
      }
    }

    // 3. Feriados / asuetos globales del ciclo activo para cálculo exacto del último día hábil del mes
    const holidayRows = activeCycle
      ? await db
          .select({
            date: schema.schoolDayEvents.date,
            eventType: schema.schoolDayEvents.eventType,
            sectionId: schema.schoolDayEvents.sectionId,
          })
          .from(schema.schoolDayEvents)
          .where(eq(schema.schoolDayEvents.schoolYearId, activeCycle.id))
      : [];
    const holidayDates = holidayRows
      .filter(
        (h) =>
          h.sectionId === null &&
          (h.eventType === "feriado" || h.eventType === "asueto"),
      )
      .map((h) => h.date);

    // 4. Próximo evento del Calendario Escolar respetando visibilidad para Familias
    const calConds = [gte(schema.calendarEvents.startDate, todayStr)];
    if (activeCycle) calConds.push(eq(schema.calendarEvents.schoolYearId, activeCycle.id));
    if (user.role === "familia") {
      calConds.push(eq(schema.calendarEvents.visibleToFamilies, true));
    }

    const [upcomingEvent] = await db
      .select({
        title: schema.calendarEvents.title,
        startDate: schema.calendarEvents.startDate,
        endDate: schema.calendarEvents.endDate,
        type: schema.calendarEvents.type,
      })
      .from(schema.calendarEvents)
      .where(and(...calConds))
      .orderBy(asc(schema.calendarEvents.startDate))
      .limit(1);

    // 5. Datos resumidos estrictamente acotados al rol
    let openCursadaPeriods: string[] = [];
    let openMesaPeriods: string[] = [];
    let eoePendingReferrals = 0;
    let eoeConsecutiveAlertsCount = 0;
    let familyUnreadAnnouncements = 0;

    if (activeCycle && (user.role === "docente" || user.role === "conduccion")) {
      const [cursadaList, mesaList] = await Promise.all([
        ensureSevenMandatoryPeriods(activeCycle.id),
        ensureThreeMesaPeriods(activeCycle.id),
      ]);
      openCursadaPeriods = cursadaList.filter((p) => p.status === "abierto").map((p) => p.name);
      openMesaPeriods = mesaList.filter((p) => p.status === "abierto").map((p) => p.name);
    }

    if (user.role === "eoe" && activeCycle) {
      const [refs, streakMap] = await Promise.all([
        db
          .select({ id: schema.referrals.id })
          .from(schema.referrals)
          .where(eq(schema.referrals.status, "pendiente")),
        syncDesvinculadoFromAttendance(activeCycle.id),
      ]);
      eoePendingReferrals = refs.length;
      let streak3 = 0;
      for (const st of streakMap.values()) {
        if (st.consecutiveDays >= 3) streak3++;
      }
      eoeConsecutiveAlertsCount = streak3;
    }

    if (user.role === "familia") {
      const unreadRows = await db
        .select({ id: schema.announcementRecipients.id })
        .from(schema.announcementRecipients)
        .where(
          and(
            eq(schema.announcementRecipients.userId, user.id),
            isNull(schema.announcementRecipients.readAt),
          ),
        );
      familyUnreadAnnouncements = unreadRows.length;
    }

    return NextResponse.json({
      userId: user.id,
      role: user.role as WelcomeRole,
      firstName,
      birthDate,
      aicAccepted,
      customMessages,
      studentBirthdaysToday,
      holidayDates,
      openCursadaPeriods,
      openMesaPeriods,
      eoePendingReferrals,
      eoeConsecutiveAlertsCount,
      familyUnreadAnnouncements,
      upcomingEvent: upcomingEvent ?? null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
