import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, getTeacherCourseSubjectIds, assertTeacherCanEdit } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import {
  checkTeacherScheduleWindow,
  getArgentinaNow,
  getValidPastClassDatesForSubject,
} from "@/lib/schedule-check";
import { isEducacionFisicaSubject, computeSubjectAttendance75Rule } from "@/lib/attendance-closure";
import { checkAndTriggerAbsenceThresholds } from "@/lib/absence-alerts";
import { sortSubjectRosterWithRecursantesLast } from "@/lib/grade-math";
import { and, eq, inArray, isNull, or } from "drizzle-orm";

async function buildExcludedSchoolDatesForSection(params: {
  schoolYearId: string;
  sectionId: string;
  shift: string;
}): Promise<{ cycleStartIso: string; cycleEndIso: string | null; excludedDates: Set<string> }> {
  const db = await getDb();
  const [[cycle], calEvents, dayEvents] = await Promise.all([
    db.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, params.schoolYearId)).limit(1),
    db
      .select()
      .from(schema.calendarEvents)
      .where(eq(schema.calendarEvents.schoolYearId, params.schoolYearId)),
    db
      .select()
      .from(schema.schoolDayEvents)
      .where(eq(schema.schoolDayEvents.schoolYearId, params.schoolYearId)),
  ]);

  const cycleYear = cycle?.year ?? 2026;
  const cycleStartIso = cycle?.startDate ? String(cycle.startDate).slice(0, 10) : `${cycleYear}-03-02`;
  const cycleEndIso = cycle?.endDate ? String(cycle.endDate).slice(0, 10) : `${cycleYear}-12-18`;
  const excludedDates = new Set<string>();

  for (const ev of dayEvents) {
    if (ev.sectionId && ev.sectionId !== params.sectionId) continue;
    if (ev.shift !== "TODOS" && ev.shift !== params.shift) continue;
    excludedDates.add(ev.date);
  }

  for (const ce of calEvents) {
    if (["feriado", "receso", "jornada", "asueto"].includes(ce.type)) {
      const end = ce.endDate && ce.endDate >= ce.startDate ? ce.endDate : ce.startDate;
      const cur = new Date(`${ce.startDate}T12:00:00Z`);
      const endDt = new Date(`${end}T12:00:00Z`);
      while (cur <= endDt) {
        excludedDates.add(cur.toISOString().slice(0, 10));
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }
  }

  return { cycleStartIso, cycleEndIso, excludedDates };
}

export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "docente", "preceptor"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const courseSubjectId = searchParams.get("courseSubjectId");
    const arNow = getArgentinaNow();
    const date = searchParams.get("date") ?? arNow.todayIso;

    if (!courseSubjectId) {
      const myIds = user.role === "docente" ? await getTeacherCourseSubjectIds(user) : null;
      if (myIds && myIds.length === 0) return NextResponse.json({ subjects: [], todayIso: arNow.todayIso });

      const rows = await db
        .select({
          id: schema.courseSubjects.id,
          subjectName: schema.subjects.name,
          sectionId: schema.sections.id,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          shift: schema.sections.shift,
          schedule: schema.teachingAssignments.schedule,
          staffId: schema.teachingAssignments.staffId,
        })
        .from(schema.courseSubjects)
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
        .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
        .leftJoin(
          schema.teachingAssignments,
          and(
            eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id),
            eq(schema.teachingAssignments.active, true),
            user.role === "docente" && user.staffId
              ? or(
                  eq(schema.teachingAssignments.staffId, user.staffId),
                  and(
                    eq(schema.teachingAssignments.hasSubstitute, true),
                    eq(schema.teachingAssignments.substituteStaffId, user.staffId),
                  ),
                )
              : undefined,
          ),
        )
        .where(myIds ? inArray(schema.courseSubjects.id, myIds) : eq(schema.courseSubjects.enabled, true));

      const enriched = rows.map((r) => ({
        ...r,
        windowCheck:
          user.role === "docente"
            ? checkTeacherScheduleWindow({
                schedule: (r.schedule as any[]) ?? [],
                fallbackShift: r.shift,
                targetDateIso: date,
              })
            : { allowed: true, matchedSlots: [] },
      }));

      return NextResponse.json({ subjects: enriched, todayIso: arNow.todayIso });
    }

    if (user.role === "docente") {
      const myIds = await getTeacherCourseSubjectIds(user);
      if (!myIds.includes(courseSubjectId)) {
        return NextResponse.json({ error: "No tiene asignada esta materia" }, { status: 403 });
      }
    }

    const [cs] = await db
      .select({
        id: schema.courseSubjects.id,
        subjectId: schema.courseSubjects.subjectId,
        schoolYearId: schema.courseSubjects.schoolYearId,
        sectionId: schema.courseSubjects.sectionId,
        yearLevel: schema.sections.yearLevel,
        shift: schema.sections.shift,
        schedule: schema.teachingAssignments.schedule,
      })
      .from(schema.courseSubjects)
      .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
      .leftJoin(
        schema.teachingAssignments,
        and(
          eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id),
          eq(schema.teachingAssignments.active, true),
          user.role === "docente" && user.staffId
            ? or(
                eq(schema.teachingAssignments.staffId, user.staffId),
                and(
                  eq(schema.teachingAssignments.hasSubstitute, true),
                  eq(schema.teachingAssignments.substituteStaffId, user.staffId),
                ),
              )
            : undefined,
        ),
      )
      .where(eq(schema.courseSubjects.id, courseSubjectId))
      .limit(1);
    if (!cs) return NextResponse.json({ error: "Materia no encontrada" }, { status: 404 });

    const pastClassMode = searchParams.get("pastClassMode") === "true";
    const { cycleStartIso, cycleEndIso, excludedDates } = await buildExcludedSchoolDatesForSection({
      schoolYearId: cs.schoolYearId,
      sectionId: cs.sectionId,
      shift: cs.shift,
    });

    const validPastRaw = getValidPastClassDatesForSubject({
      schedule: (cs.schedule as any[]) ?? [],
      todayIso: arNow.todayIso,
      cycleStartIso,
      cycleEndIso,
      excludedDates,
    });

    const existingClassesForSubj = await db
      .select({ date: schema.subjectClasses.date })
      .from(schema.subjectClasses)
      .where(eq(schema.subjectClasses.courseSubjectId, courseSubjectId));
    const recordedDatesSet = new Set(existingClassesForSubj.map((c) => c.date));

    const validPastClassDates = validPastRaw.map((vp) => ({
      ...vp,
      alreadyRecorded: recordedDatesSet.has(vp.date),
    }));

    const isSelectedValidPastDate = validPastClassDates.some((vp) => vp.date === date);

    const windowCheck =
      user.role === "docente"
        ? pastClassMode
          ? isSelectedValidPastDate
            ? {
                allowed: true,
                matchedSlots: [],
                isPastClassMode: true,
              }
            : {
                allowed: false,
                reason:
                  validPastClassDates.length === 0
                    ? "Esta materia no registra días anteriores hábiles de cursada en el ciclo actual."
                    : "Seleccione un día anterior válido en que se haya dictado esta materia (se bloquean fechas futuras, fines de semana y días sin clases).",
                matchedSlots: [],
              }
          : checkTeacherScheduleWindow({
              schedule: (cs.schedule as any[]) ?? [],
              fallbackShift: cs.shift,
              targetDateIso: date,
            })
        : { allowed: true, matchedSlots: [] };

    // Fase 20: Armar nómina específica de esta materia incluyendo recursantes (EDTE) y ubicándolos al final ordenados alfabéticamente
    const sameYearSections = await db
      .select({ id: schema.sections.id })
      .from(schema.sections)
      .where(and(eq(schema.sections.schoolYearId, cs.schoolYearId), eq(schema.sections.yearLevel, cs.yearLevel)));
    const isSingleDivisionYear = sameYearSections.length === 1;

    const regularStudents = await db
      .select({
        id: schema.students.id,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
        hasInclusionProject: schema.students.hasInclusionProject,
        enrollmentCondition: schema.enrollments.condition,
      })
      .from(schema.enrollments)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .where(
        and(
          eq(schema.enrollments.sectionId, cs.sectionId),
          eq(schema.enrollments.status, "activa"),
          isNull(schema.students.deletedAt),
        ),
      );

    const allEdteForCycle = await db
      .select({
        studentId: schema.studentTrajectoryDefinitions.studentId,
        subjectId: schema.studentTrajectoryDefinitions.subjectId,
        edteState: schema.studentTrajectoryDefinitions.edteState,
        recurseCourseSubjectId: schema.studentTrajectoryDefinitions.recurseCourseSubjectId,
      })
      .from(schema.studentTrajectoryDefinitions)
      .where(eq(schema.studentTrajectoryDefinitions.schoolYearId, cs.schoolYearId));

    const studentsWithAnyEdte = new Set(allEdteForCycle.map((d) => d.studentId));
    const edteForThisSubject = new Map(
      allEdteForCycle.filter((d) => d.subjectId === cs.subjectId).map((d) => [d.studentId, d]),
    );

    const externalRecurseIds = allEdteForCycle
      .filter(
        (d) =>
          d.subjectId === cs.subjectId &&
          d.edteState === "A_RECURSAR" &&
          (d.recurseCourseSubjectId === courseSubjectId || (!d.recurseCourseSubjectId && isSingleDivisionYear)),
      )
      .map((d) => d.studentId)
      .filter((sid) => !regularStudents.some((r) => r.id === sid));

    const externalRecursantes = externalRecurseIds.length
      ? await db
          .select({
            id: schema.students.id,
            legajo: schema.students.legajo,
            lastName: schema.students.lastName,
            firstName: schema.students.firstName,
            dni: schema.students.dni,
            hasInclusionProject: schema.students.hasInclusionProject,
            originYearLevel: schema.sections.yearLevel,
            originDivisionLetter: schema.sections.divisionLetter,
          })
          .from(schema.students)
          .leftJoin(
            schema.enrollments,
            and(
              eq(schema.enrollments.studentId, schema.students.id),
              eq(schema.enrollments.schoolYearId, cs.schoolYearId),
              eq(schema.enrollments.status, "activa"),
            ),
          )
          .leftJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
          .where(and(inArray(schema.students.id, externalRecurseIds), isNull(schema.students.deletedAt)))
      : [];

    const allCandidateIds = [...regularStudents.map((s) => s.id), ...externalRecursantes.map((s) => s.id)];
    const priorOutcomes = allCandidateIds.length
      ? await db
          .select({
            studentId: schema.subjectOutcomes.studentId,
            schoolYearId: schema.subjectOutcomes.schoolYearId,
            status: schema.subjectOutcomes.status,
          })
          .from(schema.subjectOutcomes)
          .where(and(eq(schema.subjectOutcomes.subjectId, cs.subjectId), inArray(schema.subjectOutcomes.studentId, allCandidateIds)))
      : [];
    const hasPriorPendingOutcome = new Set(
      priorOutcomes
        .filter((o) => o.schoolYearId !== cs.schoolYearId && o.status === "pendiente")
        .map((o) => o.studentId),
    );

    const studentsCombined: {
      id: string;
      legajo: string;
      lastName: string;
      firstName: string;
      dni: string;
      hasInclusionProject: boolean;
      cursadaCondition: "CURSA" | "CURSA POR 1RA VEZ" | "RECURSA";
      originCourseLabel: string | null;
    }[] = [];

    for (const s of regularStudents) {
      const edteDef = edteForThisSubject.get(s.id);
      if (edteDef && (edteDef.edteState === "SIN_CURSAR" || edteDef.edteState === "APROBADA")) {
        continue;
      }
      const condRaw = (s.enrollmentCondition ?? "").toLowerCase();
      let cond: "CURSA" | "CURSA POR 1RA VEZ" | "RECURSA" = "CURSA";
      if (
        edteDef?.edteState === "A_RECURSAR" ||
        hasPriorPendingOutcome.has(s.id) ||
        /recurs|permanenc|repit/.test(condRaw)
      ) {
        cond = "RECURSA";
      } else if (
        edteDef?.edteState === "A_CURSAR_PRIMERA_VEZ" ||
        studentsWithAnyEdte.has(s.id) ||
        /1ra|primera/.test(condRaw)
      ) {
        cond = "CURSA POR 1RA VEZ";
      }
      studentsCombined.push({
        id: s.id,
        legajo: s.legajo,
        lastName: s.lastName,
        firstName: s.firstName,
        dni: s.dni,
        hasInclusionProject: Boolean(s.hasInclusionProject),
        cursadaCondition: cond,
        originCourseLabel: null,
      });
    }

    for (const s of externalRecursantes) {
      studentsCombined.push({
        id: s.id,
        legajo: s.legajo,
        lastName: s.lastName,
        firstName: s.firstName,
        dni: s.dni,
        hasInclusionProject: Boolean(s.hasInclusionProject),
        cursadaCondition: "RECURSA",
        originCourseLabel:
          s.originYearLevel && s.originDivisionLetter ? `${s.originYearLevel}° ${s.originDivisionLetter}` : null,
      });
    }

    const students = sortSubjectRosterWithRecursantesLast(studentsCombined);

    const [cls] = await db
      .select()
      .from(schema.subjectClasses)
      .where(and(eq(schema.subjectClasses.courseSubjectId, courseSubjectId), eq(schema.subjectClasses.date, date)))
      .limit(1);

    const records = cls
      ? await db.select().from(schema.attendanceSubject).where(eq(schema.attendanceSubject.classId, cls.id))
      : [];
    const recMap = new Map(records.map((r) => [r.studentId, r]));

    // Res. 1650/24 PBA: Calcular control del 75% por materia cuando un estudiante supera 28 inasistencias institucionales
    // (las faltas marcadas como JUST no perjudican su porcentaje de asistencia en la asignatura)
    const stuIds = students.map((s) => s.id);
    const [csCycle] = await db
      .select({ schoolYearId: schema.courseSubjects.schoolYearId })
      .from(schema.courseSubjects)
      .where(eq(schema.courseSubjects.id, courseSubjectId))
      .limit(1);

    const allInstStu =
      stuIds.length && csCycle
        ? await db
            .select({
              studentId: schema.attendanceInstitutional.studentId,
              date: schema.attendanceInstitutional.date,
              status: schema.attendanceInstitutional.status,
              justified: schema.attendanceInstitutional.justified,
            })
            .from(schema.attendanceInstitutional)
            .where(
              and(
                eq(schema.attendanceInstitutional.schoolYearId, csCycle.schoolYearId),
                inArray(schema.attendanceInstitutional.studentId, stuIds),
              ),
            )
        : [];

    const allSubjRecs = stuIds.length
      ? await db
          .select({
            studentId: schema.attendanceSubject.studentId,
            date: schema.subjectClasses.date,
            status: schema.attendanceSubject.status,
          })
          .from(schema.attendanceSubject)
          .innerJoin(schema.subjectClasses, eq(schema.subjectClasses.id, schema.attendanceSubject.classId))
          .where(
            and(
              eq(schema.subjectClasses.courseSubjectId, courseSubjectId),
              inArray(schema.attendanceSubject.studentId, stuIds),
            ),
          )
      : [];

    const instAbsCountByStu = new Map<string, number>();
    const justDatesByStu = new Map<string, Set<string>>();
    for (const r of allInstStu) {
      if (r.status === "ausente") {
        instAbsCountByStu.set(r.studentId, (instAbsCountByStu.get(r.studentId) ?? 0) + 1);
      } else if (r.status === "retiro_anticipado") {
        instAbsCountByStu.set(r.studentId, (instAbsCountByStu.get(r.studentId) ?? 0) + 0.5);
      }
      if (r.justified && r.status === "ausente") {
        const set = justDatesByStu.get(r.studentId) ?? new Set<string>();
        set.add(r.date);
        justDatesByStu.set(r.studentId, set);
      }
    }

    const subjRecsByStu = new Map<string, { date: string; status: string }[]>();
    for (const sr of allSubjRecs) {
      const arr = subjRecsByStu.get(sr.studentId) ?? [];
      arr.push({ date: sr.date, status: sr.status });
      subjRecsByStu.set(sr.studentId, arr);
    }

    return NextResponse.json({
      date,
      todayIso: arNow.todayIso,
      courseSubjectId,
      topic: cls?.topic ?? "",
      windowCheck,
      validPastClassDates,
      schedule: cs.schedule ?? [],
      roster: students.map((s) => ({
        ...s,
        attendance: recMap.get(s.id) ?? null,
        subject75Info: computeSubjectAttendance75Rule({
          institutionalAbsences: instAbsCountByStu.get(s.id) ?? 0,
          subjectRecords: subjRecsByStu.get(s.id) ?? [],
          institutionalJustifiedDates: justDatesByStu.get(s.id) ?? new Set<string>(),
        }),
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion", "docente"]);
    await assertTeacherCanEdit(user);
    const body = await req.json();
    const { courseSubjectId, date, topic, entries, pastClassMode } = body as {
      courseSubjectId: string;
      date: string;
      topic?: string;
      pastClassMode?: boolean;
      entries: { studentId: string; status: "presente" | "ausente" | "tarde"; observations?: string }[];
    };

    if (!courseSubjectId || !date || !Array.isArray(entries)) {
      return NextResponse.json({ error: "Datos incompletos" }, { status: 400 });
    }

    const db = await getDb();

    if (user.role === "docente") {
      const myIds = await getTeacherCourseSubjectIds(user);
      if (!myIds.includes(courseSubjectId)) {
        return NextResponse.json({ error: "No puede tomar asistencia en una materia no asignada" }, { status: 403 });
      }
      // Punto 12 + Fase 17 Módulo 6: Validar horario habitual O modo explícito "Registrar asistencia de clases pasadas"
      const [asg] = await db
        .select({
          schedule: schema.teachingAssignments.schedule,
          shift: schema.sections.shift,
          sectionId: schema.courseSubjects.sectionId,
          schoolYearId: schema.courseSubjects.schoolYearId,
        })
        .from(schema.teachingAssignments)
        .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teachingAssignments.courseSubjectId))
        .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
        .where(
          and(
            eq(schema.teachingAssignments.courseSubjectId, courseSubjectId),
            eq(schema.teachingAssignments.active, true),
            user.staffId
              ? or(
                  eq(schema.teachingAssignments.staffId, user.staffId),
                  and(
                    eq(schema.teachingAssignments.hasSubstitute, true),
                    eq(schema.teachingAssignments.substituteStaffId, user.staffId),
                  ),
                )
              : undefined,
          ),
        )
        .limit(1);

      if (pastClassMode) {
        const arNow = getArgentinaNow();
        if (!asg) {
          return NextResponse.json({ error: "Asignación docente no encontrada" }, { status: 404 });
        }
        const { cycleStartIso, cycleEndIso, excludedDates } = await buildExcludedSchoolDatesForSection({
          schoolYearId: asg.schoolYearId,
          sectionId: asg.sectionId,
          shift: asg.shift,
        });
        const validPast = getValidPastClassDatesForSubject({
          schedule: (asg.schedule as any[]) ?? [],
          todayIso: arNow.todayIso,
          cycleStartIso,
          cycleEndIso,
          excludedDates,
        });
        const isAllowedPastDate = validPast.some((vp) => vp.date === date);
        if (!isAllowedPastDate) {
          return NextResponse.json(
            {
              error:
                "La fecha seleccionada no corresponde a un día anterior hábil con clase de esta materia (están bloqueadas las fechas futuras, el día actual fuera de turno, los fines de semana y los días sin clases del calendario escolar).",
            },
            { status: 403 },
          );
        }
      } else {
        const check = checkTeacherScheduleWindow({
          schedule: (asg?.schedule as any[]) ?? [],
          fallbackShift: asg?.shift ?? "MAÑANA",
          targetDateIso: date,
        });
        if (!check.allowed) {
          return NextResponse.json(
            { error: check.reason ?? "Fuera del día o turno habilitado para tomar asistencia en esta materia" },
            { status: 403 },
          );
        }
      }
    }

    const [cls] = await db
      .insert(schema.subjectClasses)
      .values({ courseSubjectId, date, topic: topic ?? null, recordedBy: user.id })
      .onConflictDoUpdate({
        target: [schema.subjectClasses.courseSubjectId, schema.subjectClasses.date],
        set: { topic: topic ?? null },
      })
      .returning();

    for (const e of entries) {
      await db
        .insert(schema.attendanceSubject)
        .values({
          classId: cls.id,
          studentId: e.studentId,
          status: e.status,
          observations: e.observations ?? null,
          recordedBy: user.id,
        })
        .onConflictDoUpdate({
          target: [schema.attendanceSubject.classId, schema.attendanceSubject.studentId],
          set: { status: e.status, observations: e.observations ?? null },
        });
    }

    // Fase 7 Módulo 3 y 4: Si la materia es Educación Física (contraturno), cada ausencia computa 0,5 inasistencia y verifica umbrales 10/20/28
    const [csMeta] = await db
      .select({
        schoolYearId: schema.courseSubjects.schoolYearId,
        subjectName: schema.subjects.name,
        subjectCode: schema.subjects.code,
      })
      .from(schema.courseSubjects)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .where(eq(schema.courseSubjects.id, courseSubjectId))
      .limit(1);

    const isEf = csMeta ? isEducacionFisicaSubject(csMeta.subjectName, csMeta.subjectCode) : false;
    let thresholdTriggered = 0;
    if (isEf && csMeta) {
      const absentIds = entries.filter((e) => e.status === "ausente").map((e) => e.studentId);
      if (absentIds.length > 0) {
        const res = await checkAndTriggerAbsenceThresholds({
          schoolYearId: csMeta.schoolYearId,
          studentIds: absentIds,
          triggeredByUserId: user.id,
        });
        thresholdTriggered = res.triggeredCount;
      }
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "attendance.subject.save",
      entity: "attendance_subject",
      entityId: cls.id,
      after: {
        courseSubjectId,
        date,
        count: entries.length,
        isEducacionFisicaContraturno: isEf,
        absenceWeightPerStudent: isEf ? 0.5 : 0,
        thresholdTriggered,
      },
    });

    return NextResponse.json({
      ok: true,
      classId: cls.id,
      saved: entries.length,
      isEducacionFisica: isEf,
      absenceWeight: isEf ? 0.5 : 0,
      thresholdTriggered,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
