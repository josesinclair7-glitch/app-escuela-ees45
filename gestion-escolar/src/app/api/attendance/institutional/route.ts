import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, getAccessibleSectionIds } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { notifyUser } from "@/lib/notifications";
import { getWeekdayEs, normalizeDayName } from "@/lib/schedule-check";
import { checkAndTriggerAbsenceThresholds } from "@/lib/absence-alerts";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "eoe"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const sectionId = searchParams.get("sectionId");
    const date = searchParams.get("date") ?? new Date().toISOString().slice(0, 10);

    const allowed = await getAccessibleSectionIds(user);
    if (sectionId && allowed !== null && !allowed.includes(sectionId)) {
      return NextResponse.json({ error: "No tiene permiso sobre esta sección" }, { status: 403 });
    }

    const recordsAllDate = await db
      .select({
        sectionId: schema.attendanceInstitutional.sectionId,
        recordedBy: schema.attendanceInstitutional.recordedBy,
        updatedBy: schema.attendanceInstitutional.updatedBy,
        recordedAt: schema.attendanceInstitutional.recordedAt,
        updatedAt: schema.attendanceInstitutional.updatedAt,
      })
      .from(schema.attendanceInstitutional)
      .where(eq(schema.attendanceInstitutional.date, date));

    const takenSectionIds = [...new Set(recordsAllDate.map((r) => r.sectionId))];

    // Fase 3 Punto 5a: Identificar qué Preceptor (o usuario autorizado) realizó la toma de lista de cada sección
    const actorIds = [
      ...new Set(
        recordsAllDate
          .flatMap((r) => [r.updatedBy, r.recordedBy])
          .filter((v): v is string => Boolean(v)),
      ),
    ];
    const actorUsers = actorIds.length
      ? await db
          .select({ id: schema.users.id, name: schema.users.name, role: schema.users.role })
          .from(schema.users)
          .where(inArray(schema.users.id, actorIds))
      : [];
    const actorMap = new Map(actorUsers.map((u) => [u.id, u.name]));

    const takenInfoBySection: Record<string, { preceptorName: string; recordedAt: string }> = {};
    for (const r of recordsAllDate) {
      const uid = r.updatedBy ?? r.recordedBy;
      const ts = (r.updatedAt ?? r.recordedAt)?.toISOString?.() ?? new Date().toISOString();
      const prev = takenInfoBySection[r.sectionId];
      if (!prev || ts >= prev.recordedAt) {
        takenInfoBySection[r.sectionId] = {
          preceptorName: actorMap.get(uid) ?? "Preceptoría",
          recordedAt: ts,
        };
      }
    }

    const weekdayName = getWeekdayEs(date);

    if (!sectionId) {
      const rows = await db
        .select()
        .from(schema.attendanceInstitutional)
        .where(eq(schema.attendanceInstitutional.date, date));
      const filtered = allowed === null ? rows : rows.filter((r) => allowed.includes(r.sectionId));
      return NextResponse.json({ date, weekdayName, takenSectionIds, takenInfoBySection, records: filtered });
    }

    const [section] = await db.select().from(schema.sections).where(eq(schema.sections.id, sectionId)).limit(1);
    if (!section) return NextResponse.json({ error: "Sección no encontrada" }, { status: 404 });

    const students = await db
      .select({
        id: schema.students.id,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
        hasInclusionProject: schema.students.hasInclusionProject,
      })
      .from(schema.enrollments)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .where(
        and(
          eq(schema.enrollments.sectionId, sectionId),
          eq(schema.enrollments.status, "activa"),
          isNull(schema.students.deletedAt),
        ),
      );

    const records = await db
      .select()
      .from(schema.attendanceInstitutional)
      .where(
        and(
          eq(schema.attendanceInstitutional.sectionId, sectionId),
          eq(schema.attendanceInstitutional.date, date),
        ),
      );

    // Materias que cursa la sección en el día de la fecha + estado de asistencia docente registrado por Preceptoría
    const sectionSubjects = await db
      .select({
        courseSubjectId: schema.courseSubjects.id,
        subjectName: schema.subjects.name,
        staffId: schema.staff.id,
        hasSubstitute: schema.teachingAssignments.hasSubstitute,
        substituteStaffId: schema.teachingAssignments.substituteStaffId,
        teacherLastName: schema.staff.lastName,
        teacherFirstName: schema.staff.firstName,
        schedule: schema.teachingAssignments.schedule,
      })
      .from(schema.courseSubjects)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .leftJoin(
        schema.teachingAssignments,
        and(
          eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id),
          eq(schema.teachingAssignments.active, true),
        ),
      )
      .leftJoin(schema.staff, eq(schema.staff.id, schema.teachingAssignments.staffId))
      .where(eq(schema.courseSubjects.sectionId, sectionId))
      .orderBy(asc(schema.subjects.name));

    const subIds = sectionSubjects
      .map((s) => (s.hasSubstitute && s.substituteStaffId ? s.substituteStaffId : null))
      .filter((v): v is string => Boolean(v));
    const subStaffRows = subIds.length
      ? await db
          .select({ id: schema.staff.id, lastName: schema.staff.lastName, firstName: schema.staff.firstName })
          .from(schema.staff)
          .where(inArray(schema.staff.id, subIds))
      : [];
    const subStaffMap = new Map(subStaffRows.map((s) => [s.id, `${s.lastName}, ${s.firstName}`]));

    const teacherSlotRecords = await db
      .select()
      .from(schema.teacherScheduleAttendance)
      .where(
        and(
          eq(schema.teacherScheduleAttendance.sectionId, sectionId),
          eq(schema.teacherScheduleAttendance.date, date),
        ),
      );
    const slotStatusMap = new Map(
      teacherSlotRecords.map((r) => [`${r.courseSubjectId}::${r.horario}`, r.status]),
    );

    const normDay = normalizeDayName(weekdayName);
    const daySubjects: {
      courseSubjectId: string;
      staffId: string | null;
      subjectName: string;
      teacherName: string;
      horario: string;
      turno: string;
      teacherStatus: string | null;
    }[] = [];

    for (const sub of sectionSubjects) {
      const slots = Array.isArray(sub.schedule) ? (sub.schedule as any[]) : [];
      const activeSubName =
        sub.hasSubstitute && sub.substituteStaffId ? subStaffMap.get(sub.substituteStaffId) : null;
      const effectiveStaffId =
        sub.hasSubstitute && sub.substituteStaffId ? sub.substituteStaffId : (sub.staffId ?? null);
      const displayTeacher = activeSubName
        ? `${activeSubName} (Suplente)`
        : sub.teacherLastName
          ? `${sub.teacherLastName}, ${sub.teacherFirstName ?? ""}`
          : "Sin designar";

      for (const sl of slots) {
        if (normalizeDayName(sl.dia ?? "") === normDay) {
          const horario = sl.horario ?? "-";
          daySubjects.push({
            courseSubjectId: sub.courseSubjectId,
            staffId: effectiveStaffId,
            subjectName: sub.subjectName,
            teacherName: displayTeacher,
            horario,
            turno: sl.turno ?? section.shift,
            teacherStatus: slotStatusMap.get(`${sub.courseSubjectId}::${horario}`) ?? null,
          });
        }
      }
    }
    daySubjects.sort((a, b) => a.horario.localeCompare(b.horario));

    const recMap = new Map(records.map((r) => [r.studentId, r]));

    return NextResponse.json({
      date,
      weekdayName,
      sectionId,
      takenSectionIds,
      takenInfoBySection,
      daySubjects,
      roster: students
        .sort((a, b) => a.lastName.localeCompare(b.lastName))
        .map((s) => ({
          ...s,
          attendance: recMap.get(s.id) ?? null,
        })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PATCH /api/attendance/institutional — Fase 2 Punto 2b y 3a:
 * Permite al Preceptor (o Conducción) marcar Presente / Ausente al docente de cada materia en el bloque horario,
 * alimentando automáticamente el historial de Asistencia Docente y el widget de Docentes Ausentes del Tablero.
 */
export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor"]);
    const body = (await req.json()) as {
      sectionId: string;
      courseSubjectId: string;
      staffId?: string | null;
      date: string;
      horario: string;
      turno?: string;
      status: "presente" | "ausente";
      observations?: string;
    };

    if (!body.sectionId || !body.courseSubjectId || !body.date || !body.horario || !["presente", "ausente"].includes(body.status)) {
      return NextResponse.json({ error: "Datos incompletos para registrar asistencia docente por horario" }, { status: 400 });
    }

    const db = await getDb();
    const [sec] = await db.select().from(schema.sections).where(eq(schema.sections.id, body.sectionId)).limit(1);
    if (!sec) return NextResponse.json({ error: "Sección no encontrada" }, { status: 404 });

    const shift = body.turno === "MAÑANA" || body.turno === "TARDE" ? body.turno : sec.shift;

    await db
      .insert(schema.teacherScheduleAttendance)
      .values({
        schoolYearId: sec.schoolYearId,
        sectionId: sec.id,
        courseSubjectId: body.courseSubjectId,
        staffId: body.staffId || null,
        date: body.date,
        shift,
        horario: body.horario,
        status: body.status,
        observations: body.observations ?? null,
        recordedBy: user.id,
      })
      .onConflictDoUpdate({
        target: [
          schema.teacherScheduleAttendance.courseSubjectId,
          schema.teacherScheduleAttendance.date,
          schema.teacherScheduleAttendance.horario,
        ],
        set: {
          staffId: body.staffId || null,
          shift,
          status: body.status,
          observations: body.observations ?? null,
          recordedBy: user.id,
          updatedAt: new Date(),
        },
      });

    // Sincronizar resumen diario en staff_attendance si el bloque tiene docente designado
    if (body.staffId) {
      const allDayForStaff = await db
        .select({
          status: schema.teacherScheduleAttendance.status,
          horario: schema.teacherScheduleAttendance.horario,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          subjectName: schema.subjects.name,
        })
        .from(schema.teacherScheduleAttendance)
        .innerJoin(schema.sections, eq(schema.sections.id, schema.teacherScheduleAttendance.sectionId))
        .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teacherScheduleAttendance.courseSubjectId))
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
        .where(
          and(
            eq(schema.teacherScheduleAttendance.staffId, body.staffId),
            eq(schema.teacherScheduleAttendance.date, body.date),
            eq(schema.teacherScheduleAttendance.shift, shift),
          ),
        );

      const hasAusente = allDayForStaff.some((x) => x.status === "ausente");
      const summaryObs = allDayForStaff
        .map((x) => `${x.yearLevel}°${x.divisionLetter} ${x.subjectName} (${x.horario}): ${x.status.toUpperCase()}`)
        .join(" · ");

      await db
        .insert(schema.staffAttendance)
        .values({
          staffId: body.staffId,
          date: body.date,
          shift,
          status: hasAusente ? "ausente" : "presente",
          observations: summaryObs,
          recordedBy: user.id,
        })
        .onConflictDoUpdate({
          target: [schema.staffAttendance.staffId, schema.staffAttendance.date, schema.staffAttendance.shift],
          set: {
            status: hasAusente ? "ausente" : "presente",
            observations: summaryObs,
            recordedBy: user.id,
          },
        });
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "attendance.teacher_schedule.save",
      entity: "teacher_schedule_attendance",
      entityId: `${body.courseSubjectId}:${body.date}:${body.horario}`,
      after: body,
    });

    return NextResponse.json({ ok: true, status: body.status });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor"]);
    const body = await req.json();
    const { sectionId, date, entries } = body as {
      sectionId: string;
      date: string;
      entries: {
        studentId: string;
        status: "presente" | "ausente" | "tarde" | "retiro_anticipado";
        justified?: boolean;
        justification?: string;
        observations?: string;
      }[];
    };

    if (!sectionId || !date || !Array.isArray(entries)) {
      return NextResponse.json({ error: "sectionId, date y entries son requeridos" }, { status: 400 });
    }

    const allowed = await getAccessibleSectionIds(user);
    if (allowed !== null && !allowed.includes(sectionId)) {
      return NextResponse.json({ error: "No puede tomar asistencia en una sección no asignada" }, { status: 403 });
    }

    const db = await getDb();
    const [section] = await db.select().from(schema.sections).where(eq(schema.sections.id, sectionId)).limit(1);
    if (!section) return NextResponse.json({ error: "Sección no encontrada" }, { status: 404 });

    const [cycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.id, section.schoolYearId))
      .limit(1);

    const rules = await db
      .select()
      .from(schema.academicRules)
      .where(eq(schema.academicRules.schoolYear, cycle?.year ?? 2026));
    const consecRule = rules.find((r) => r.code === "ASIST_ALERTA_CONSECUTIVAS")?.value as
      | { consecutiveAbsencesThreshold?: number }
      | undefined;
    const accumRule = rules.find((r) => r.code === "ASIST_UMBRALES_CITACION")?.value as
      | { firstWarningAt?: number; secondWarningAt?: number; criticalLimitAt?: number }
      | undefined;

    const consecutiveThreshold = consecRule?.consecutiveAbsencesThreshold ?? 3;
    const firstWarn = accumRule?.firstWarningAt ?? 10;
    const secondWarn = accumRule?.secondWarningAt ?? 20;
    const criticalLimit = accumRule?.criticalLimitAt ?? 28;

    const eoeUsers = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(and(inArray(schema.users.role, ["eoe", "conduccion"]), eq(schema.users.status, "activo")));

    let saved = 0;
    const triggeredAlerts: { studentId: string; type: string; count: number }[] = [];

    for (const item of entries) {
      await db
        .insert(schema.attendanceInstitutional)
        .values({
          studentId: item.studentId,
          sectionId,
          schoolYearId: section.schoolYearId,
          date,
          shift: section.shift,
          status: item.status,
          justified: Boolean(item.justified),
          justification: item.justification ?? null,
          observations: item.observations ?? null,
          recordedBy: user.id,
        })
        .onConflictDoUpdate({
          target: [schema.attendanceInstitutional.studentId, schema.attendanceInstitutional.date],
          set: {
            status: item.status,
            justified: Boolean(item.justified),
            justification: item.justification ?? null,
            observations: item.observations ?? null,
            updatedBy: user.id,
            updatedAt: new Date(),
          },
        });
      saved++;

      const links = await db
        .select({ userId: schema.familyLinks.userId })
        .from(schema.familyLinks)
        .where(and(eq(schema.familyLinks.studentId, item.studentId), eq(schema.familyLinks.status, "aprobado")));

      for (const fl of links) {
        await notifyUser({
          userId: fl.userId,
          type: "asistencia_diaria",
          title: `Asistencia del ${date}: ${item.status.toUpperCase()}`,
          body: item.observations || `Registro institucional en ${section.yearLevel}° ${section.divisionLetter} (${section.shift}).`,
          link: "/familias",
        });
      }

      if (item.status === "ausente") {
        const hist = await db
          .select()
          .from(schema.attendanceInstitutional)
          .where(
            and(
              eq(schema.attendanceInstitutional.studentId, item.studentId),
              eq(schema.attendanceInstitutional.schoolYearId, section.schoolYearId),
            ),
          )
          .orderBy(desc(schema.attendanceInstitutional.date));

        let consec = 0;
        for (const h of hist) {
          if (h.status === "ausente") consec++;
          else break;
        }
        const totalAbsences = hist.filter((h) => h.status === "ausente").length;

        if (consec >= consecutiveThreshold) {
          const dedupeKey = `consec:${item.studentId}:${date}`;
          await db
            .insert(schema.alerts)
            .values({
              studentId: item.studentId,
              type: "consecutivas",
              ruleCode: "ASIST_ALERTA_CONSECUTIVAS",
              severity: consec >= 5 ? "alta" : "media",
              details: { consecutiveAbsences: consec, lastDate: date, section: `${section.yearLevel}° ${section.divisionLetter}` },
              dedupeKey,
            })
            .onConflictDoNothing();
          triggeredAlerts.push({ studentId: item.studentId, type: "consecutivas", count: consec });
          for (const eu of eoeUsers) {
            await notifyUser({
              userId: eu.id,
              type: "alerta_asistencia",
              title: `Alerta EOE: ${consec} inasistencias consecutivas`,
              body: `Sección ${section.yearLevel}° ${section.divisionLetter} — Anexo 4, Inc. 23 (Res. 1650/24).`,
              link: "/eoe",
            });
          }
        }

        if (totalAbsences === firstWarn || totalAbsences === secondWarn || totalAbsences >= criticalLimit) {
          const dedupeKey = `accum:${item.studentId}:${cycle?.year}:${totalAbsences}`;
          await db
            .insert(schema.alerts)
            .values({
              studentId: item.studentId,
              type: "acumuladas",
              ruleCode: "ASIST_UMBRALES_CITACION",
              severity: totalAbsences >= criticalLimit ? "alta" : "media",
              details: { totalAbsences, thresholdReached: totalAbsences, date },
              dedupeKey,
            })
            .onConflictDoNothing();
          triggeredAlerts.push({ studentId: item.studentId, type: "acumuladas", count: totalAbsences });
        }
      }
    }

    // Fase 7 Módulo 4: Disparar alertas automáticas (10, 20, 28 inasistencias) a Conducción/Preceptores/EOE/EDTE y comunicado exacto a Familias
    const thresholdResult = await checkAndTriggerAbsenceThresholds({
      schoolYearId: section.schoolYearId,
      studentIds: entries.map((e) => e.studentId),
      triggeredByUserId: user.id,
    });

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "attendance.institutional.save",
      entity: "attendance_institutional",
      entityId: sectionId,
      after: {
        date,
        saved,
        alertsTriggered: triggeredAlerts.length,
        thresholdAlerts: thresholdResult.triggeredCount,
      },
    });

    return NextResponse.json({
      ok: true,
      saved,
      triggeredAlerts,
      thresholdAlerts: thresholdResult.details,
      takenBy: user.name,
      recordedAt: new Date().toISOString(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
