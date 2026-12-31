import { NextResponse } from "next/server";
import { getDb, schema, sql } from "@/db";
import {
  requireUser,
  handleApiError,
  getAccessibleSectionIds,
  getTeacherCourseSubjectIds,
} from "@/lib/rbac";
import { getArgentinaNow } from "@/lib/schedule-check";
import { computeAnnualClosure } from "@/lib/grade-math";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    if (user.role === "familia") {
      return NextResponse.json({ role: "familia", redirectTo: "/familias" });
    }
    if (user.role === "estudiante") {
      return NextResponse.json({ role: "estudiante", redirectTo: "/estudiante" });
    }
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const yearParam = searchParams.get("year");

    const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const activeCycle =
      (yearParam ? cycles.find((c) => c.year === Number(yearParam)) : cycles.find((c) => c.status === "activo")) ??
      cycles[0];

    if (!activeCycle) {
      const arNowEmpty = getArgentinaNow();
      return NextResponse.json({
        role: user.role,
        today: arNowEmpty.todayIso,
        weekdayEs: arNowEmpty.weekdayEs,
        activeCycle: null,
        cycles: [],
        bySection: [],
        kpis: {
          totalStudents: 0,
          totalSections: 0,
          sectionsAttendanceTakenToday: 0,
          allSectionsAttendanceTakenToday: false,
          totalStaff: 0,
          totalSubjects: 0,
          presentToday: 0,
          absentToday: 0,
          attendanceRecordedToday: 0,
          openAlerts: 0,
          pendingReferrals: 0,
          openPeriods: 0,
        },
        openPeriods: [],
        absentTeachersToday: { manana: [], tarde: [] },
        enrollmentMovements: [],
        roleData: {},
      });
    }

    const allSections = await db
      .select()
      .from(schema.sections)
      .where(eq(schema.sections.schoolYearId, activeCycle.id));

    const secIds = await getAccessibleSectionIds(user);
    const visibleSections = secIds === null ? allSections : allSections.filter((s) => secIds.includes(s.id));

    const arNow = getArgentinaNow();
    const today = arNow.todayIso;

    const enrollments = await db
      .select({
        enrollmentId: schema.enrollments.id,
        sectionId: schema.enrollments.sectionId,
        studentId: schema.enrollments.studentId,
        status: schema.enrollments.status,
      })
      .from(schema.enrollments)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .where(
        and(
          eq(schema.enrollments.schoolYearId, activeCycle.id),
          eq(schema.enrollments.status, "activa"),
          isNull(schema.students.deletedAt),
        ),
      );

    const [attToday, cycleCs, cycleAnnual] = await Promise.all([
      db.select().from(schema.attendanceInstitutional).where(eq(schema.attendanceInstitutional.date, today)),
      db
        .select({
          id: schema.courseSubjects.id,
          sectionId: schema.courseSubjects.sectionId,
        })
        .from(schema.courseSubjects)
        .where(and(eq(schema.courseSubjects.schoolYearId, activeCycle.id), eq(schema.courseSubjects.enabled, true))),
      db
        .select({
          studentId: schema.annualGrades.studentId,
          courseSubjectId: schema.annualGrades.courseSubjectId,
          c1Prelim: schema.annualGrades.c1Prelim,
          c1Close: schema.annualGrades.c1Close,
          c2Prelim: schema.annualGrades.c2Prelim,
          c2Intensif1c: schema.annualGrades.c2Intensif1c,
          c2Close: schema.annualGrades.c2Close,
          intensifDic: schema.annualGrades.intensifDic,
          intensifFeb: schema.annualGrades.intensifFeb,
          finalGrade: schema.annualGrades.finalGrade,
        })
        .from(schema.annualGrades)
        .where(eq(schema.annualGrades.schoolYearId, activeCycle.id)),
    ]);

    const csSectionMap = new Map(cycleCs.map((c) => [c.id, c.sectionId]));
    const csCountBySec = new Map<string, number>();
    for (const c of cycleCs) {
      csCountBySec.set(c.sectionId, (csCountBySec.get(c.sectionId) ?? 0) + 1);
    }
    const activeStuSet = new Set(enrollments.map((e) => e.studentId));
    const approvedBySec = new Map<string, number>();
    for (const g of cycleAnnual) {
      if (!activeStuSet.has(g.studentId)) continue;
      const secId = csSectionMap.get(g.courseSubjectId);
      if (!secId) continue;
      const cl = computeAnnualClosure({
        c1Prelim: g.c1Prelim,
        c1Close: g.c1Close,
        c2Prelim: g.c2Prelim,
        c2Intensif1c: g.c2Intensif1c,
        c2Close: g.c2Close,
        intensifDic: g.intensifDic,
        intensifFeb: g.intensifFeb,
        obsC1: null,
        obsC2: null,
      });
      const fg = g.finalGrade != null ? Number(g.finalGrade) : null;
      if (cl.status === "acreditada" || (fg !== null && fg >= 4)) {
        approvedBySec.set(secId, (approvedBySec.get(secId) ?? 0) + 1);
      }
    }

    const attActorIds = [
      ...new Set(
        attToday
          .flatMap((a) => [a.updatedBy, a.recordedBy])
          .filter((v): v is string => Boolean(v)),
      ),
    ];
    const attActorUsers = attActorIds.length
      ? await db
          .select({ id: schema.users.id, name: schema.users.name })
          .from(schema.users)
          .where(inArray(schema.users.id, attActorIds))
      : [];
    const attActorMap = new Map(attActorUsers.map((u) => [u.id, u.name]));

    const bySection = visibleSections
      .sort((a, b) => a.yearLevel - b.yearLevel || a.divisionNumber - b.divisionNumber)
      .map((sec) => {
        const count = enrollments.filter((e) => e.sectionId === sec.id).length;
        const secAtt = attToday.filter((a) => a.sectionId === sec.id);
        const attendanceTakenToday = secAtt.length > 0;
        const latestRec = secAtt[secAtt.length - 1];
        const takenByName = latestRec
          ? (attActorMap.get(latestRec.updatedBy ?? latestRec.recordedBy) ?? "Preceptoría")
          : null;
        const presentCount = secAtt.filter((a) => a.status === "presente" || a.status === "tarde").length;
        const absentCount = secAtt.filter((a) => a.status === "ausente").length;
        const presentPct = attendanceTakenToday && count > 0 ? Math.round((presentCount / count) * 1000) / 10 : 0;
        const absentPct = attendanceTakenToday && count > 0 ? Math.round((absentCount / count) * 1000) / 10 : 0;
        const totalSubjectSlots = count * (csCountBySec.get(sec.id) ?? 0);
        const approvedSlots = approvedBySec.get(sec.id) ?? 0;
        const approvalPct =
          totalSubjectSlots > 0 ? Math.round((approvedSlots / totalSubjectSlots) * 1000) / 10 : 0;
        return {
          id: sec.id,
          label: `${sec.yearLevel}° ${sec.divisionLetter}`,
          yearLevel: sec.yearLevel,
          divisionLetter: sec.divisionLetter,
          divisionNumber: sec.divisionNumber,
          shift: sec.shift,
          orientation: sec.orientation,
          count,
          attendanceTakenToday,
          takenByName,
          presentCount,
          absentCount,
          presentPct,
          absentPct,
          approvedSlots,
          totalSubjectSlots,
          approvalPct,
        };
      });

    const totalStudents = bySection.reduce((acc, s) => acc + s.count, 0);
    const totalSubjSlotsAll = bySection.reduce((acc, s) => acc + s.totalSubjectSlots, 0);
    const totalApprovedSlotsAll = bySection.reduce((acc, s) => acc + s.approvedSlots, 0);
    const overallApprovalPct =
      totalSubjSlotsAll > 0 ? Math.round((totalApprovedSlotsAll / totalSubjSlotsAll) * 1000) / 10 : 0;
    const sectionsAttendanceTakenToday = bySection.filter((s) => s.attendanceTakenToday).length;

    const visibleSecSet = new Set(visibleSections.map((s) => s.id));
    const attVisibleToday = attToday.filter((a) => visibleSecSet.has(a.sectionId));
    const presentToday = attVisibleToday.filter((a) => a.status === "presente" || a.status === "tarde").length;
    const absentToday = attVisibleToday.filter((a) => a.status === "ausente").length;

    const rawOpenPeriods = await db
      .select()
      .from(schema.evaluationPeriods)
      .where(and(eq(schema.evaluationPeriods.schoolYearId, activeCycle.id), eq(schema.evaluationPeriods.status, "abierto")));

    const [instSetting] = await db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, `grade_instances_${activeCycle.id}`))
      .limit(1);
    const instObj =
      instSetting && typeof instSetting.value === "object" && instSetting.value !== null
        ? (instSetting.value as Record<string, boolean>)
        : { c1Prelim: true, obsC1: true };
    const instanceLabels: Record<string, string> = {
      c1Prelim: "1°C · Valoración Preliminar",
      c1Close: "1°C · Calificación Cierre",
      c2Prelim: "2°C · Valoración Preliminar",
      c2Intensif1c: "2°C · Intensificación 1C en 2C",
      c2Close: "2°C · Calificación Cierre",
      intensifDic: "Intensificación Diciembre",
      intensifFeb: "Intensificación Febrero",
      finalGrade: "Calificación Final",
      obsC1: "Observación 1°C",
      obsC2: "Observación 2°C",
    };
    const openInstancesAsPeriods = Object.entries(instanceLabels)
      .filter(([k]) => Boolean(instObj[k]))
      .map(([k, name]) => ({ id: `inst-${k}`, name, status: "abierto" }));
    const openPeriods = openInstancesAsPeriods.length > 0 ? openInstancesAsPeriods : rawOpenPeriods;

    // Fase 16 Módulo 4: Historial de movimientos de matrícula (ingresos, salidas/pases y cambios de curso)
    // ordenados de la fecha más reciente hacia atrás.
    const sectionLabelById = new Map(
      allSections.map((s) => [s.id, `${s.yearLevel}° ${s.divisionLetter} (${s.shift === "MAÑANA" ? "TM" : "TT"})`]),
    );
    const rawMovements = await db
      .select({
        id: schema.enrollmentMovements.id,
        schoolYearId: schema.enrollmentMovements.schoolYearId,
        type: schema.enrollmentMovements.type,
        fromSectionId: schema.enrollmentMovements.fromSectionId,
        toSectionId: schema.enrollmentMovements.toSectionId,
        date: schema.enrollmentMovements.date,
        reason: schema.enrollmentMovements.reason,
        otherSchool: schema.enrollmentMovements.otherSchool,
        createdAt: schema.enrollmentMovements.createdAt,
        studentId: schema.students.id,
        legajo: schema.students.legajo,
        dni: schema.students.dni,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
      })
      .from(schema.enrollmentMovements)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollmentMovements.studentId))
      .where(
        or(
          eq(schema.enrollmentMovements.schoolYearId, activeCycle.id),
          isNull(schema.enrollmentMovements.schoolYearId),
        ),
      )
      .orderBy(desc(schema.enrollmentMovements.date), desc(schema.enrollmentMovements.createdAt))
      .limit(100);

    const filteredMovements = rawMovements
      .filter((mv) => {
        if (user.role === "conduccion" || user.role === "eoe") return true;
        // Para Docente y Preceptor con cursos acotados: solo movimientos de sus cursos (origen o destino)
        if (secIds === null) return true;
        return (
          (mv.fromSectionId != null && visibleSecSet.has(mv.fromSectionId)) ||
          (mv.toSectionId != null && visibleSecSet.has(mv.toSectionId))
        );
      })
      .map((mv) => ({
        id: mv.id,
        type: mv.type,
        date: mv.date,
        studentId: mv.studentId,
        studentName: `${mv.lastName}, ${mv.firstName}`,
        dni: mv.dni,
        legajo: mv.legajo,
        fromSectionLabel: mv.fromSectionId ? (sectionLabelById.get(mv.fromSectionId) ?? "Otro curso") : null,
        toSectionLabel: mv.toSectionId ? (sectionLabelById.get(mv.toSectionId) ?? "Otro curso") : null,
        reason: mv.reason,
        otherSchool: mv.otherSchool,
        createdAt: mv.createdAt,
      }));

    // ─────────────── ESPACIO DOCENTE (Fase 2 Puntos 6c y 7) ───────────────
    if (user.role === "docente") {
      const csIds = await getTeacherCourseSubjectIds(user);
      const mySubjects = csIds.length
        ? await db
            .select({
              id: schema.courseSubjects.id,
              sectionId: schema.sections.id,
              subjectId: schema.subjects.id,
              subjectName: schema.subjects.name,
              yearLevel: schema.sections.yearLevel,
              divisionLetter: schema.sections.divisionLetter,
              shift: schema.sections.shift,
              schedule: schema.teachingAssignments.schedule,
            })
            .from(schema.courseSubjects)
            .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
            .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
            .leftJoin(
              schema.teachingAssignments,
              and(
                eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id),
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
            .where(inArray(schema.courseSubjects.id, csIds))
            .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber), asc(schema.subjects.name))
        : [];

      const mySecIds = visibleSections.map((s) => s.id);
      const regularStudents = mySecIds.length
        ? await db
            .select({
              id: schema.students.id,
              legajo: schema.students.legajo,
              lastName: schema.students.lastName,
              firstName: schema.students.firstName,
              dni: schema.students.dni,
              hasInclusionProject: schema.students.hasInclusionProject,
              inclusionNotes: schema.students.inclusionNotes,
              sectionId: schema.enrollments.sectionId,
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
                inArray(schema.enrollments.sectionId, mySecIds),
                isNull(schema.students.deletedAt),
              ),
            )
            .orderBy(asc(schema.sections.yearLevel), asc(schema.students.lastName))
        : [];

      // También considerar estudiantes que recursan en alguna de las materias asignadas al docente
      const recurseDefs = csIds.length
        ? await db
            .select({
              studentId: schema.studentTrajectoryDefinitions.studentId,
              recurseCourseSubjectId: schema.studentTrajectoryDefinitions.recurseCourseSubjectId,
            })
            .from(schema.studentTrajectoryDefinitions)
            .where(
              and(
                eq(schema.studentTrajectoryDefinitions.schoolYearId, activeCycle.id),
                eq(schema.studentTrajectoryDefinitions.edteState, "A_RECURSAR"),
                inArray(schema.studentTrajectoryDefinitions.recurseCourseSubjectId, csIds),
              ),
            )
        : [];

      const extraRecurseStuIds = recurseDefs
        .map((r) => r.studentId)
        .filter((sid) => !regularStudents.some((s) => s.id === sid));

      const extraRecurseStudents = extraRecurseStuIds.length
        ? await db
            .select({
              id: schema.students.id,
              legajo: schema.students.legajo,
              lastName: schema.students.lastName,
              firstName: schema.students.firstName,
              dni: schema.students.dni,
              hasInclusionProject: schema.students.hasInclusionProject,
              inclusionNotes: schema.students.inclusionNotes,
              sectionId: schema.enrollments.sectionId,
              yearLevel: schema.sections.yearLevel,
              divisionLetter: schema.sections.divisionLetter,
            })
            .from(schema.students)
            .leftJoin(
              schema.enrollments,
              and(
                eq(schema.enrollments.studentId, schema.students.id),
                eq(schema.enrollments.schoolYearId, activeCycle.id),
                eq(schema.enrollments.status, "activa"),
              ),
            )
            .leftJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
            .where(and(inArray(schema.students.id, extraRecurseStuIds), isNull(schema.students.deletedAt)))
        : [];

      const allMyStuIds = [...new Set([...regularStudents.map((s) => s.id), ...extraRecurseStudents.map((s) => s.id)])];

      // Documentos de Proyecto de Inclusión subidos por el EOE para estudiantes del docente
      const inclusionDocs = allMyStuIds.length
        ? await db
            .select({
              id: schema.studentInclusionDocuments.id,
              studentId: schema.studentInclusionDocuments.studentId,
              title: schema.studentInclusionDocuments.title,
              filename: schema.studentInclusionDocuments.filename,
            })
            .from(schema.studentInclusionDocuments)
            .where(
              and(
                inArray(schema.studentInclusionDocuments.studentId, allMyStuIds),
                isNull(schema.studentInclusionDocuments.deletedAt),
              ),
            )
        : [];

      const docsByStu = new Map<string, { id: string; title: string; filename: string }[]>();
      for (const doc of inclusionDocs) {
        const arr = docsByStu.get(doc.studentId) ?? [];
        arr.push({ id: doc.id, title: doc.title, filename: doc.filename });
        docsByStu.set(doc.studentId, arr);
      }

      // Mapear qué courseSubjectIds cursa o recursa cada estudiante
      const csIdsByStudent = new Map<string, Set<string>>();
      for (const st of regularStudents) {
        const set = csIdsByStudent.get(st.id) ?? new Set<string>();
        for (const m of mySubjects) {
          if (m.sectionId === st.sectionId) set.add(m.id);
        }
        csIdsByStudent.set(st.id, set);
      }
      for (const rec of recurseDefs) {
        if (!rec.recurseCourseSubjectId) continue;
        const set = csIdsByStudent.get(rec.studentId) ?? new Set<string>();
        set.add(rec.recurseCourseSubjectId);
        csIdsByStudent.set(rec.studentId, set);
      }

      const combinedStudents = [...regularStudents, ...extraRecurseStudents]
        .sort((a, b) => (a.yearLevel ?? 9) - (b.yearLevel ?? 9) || a.lastName.localeCompare(b.lastName, "es"))
        .map((st) => ({
          ...st,
          courseSubjectIds: [...(csIdsByStudent.get(st.id) ?? new Set())],
          isRecursanteOnly: !regularStudents.some((r) => r.id === st.id),
          inclusionDocuments: docsByStu.get(st.id) ?? [],
        }));

      return NextResponse.json({
        role: "docente",
        today,
        weekdayEs: arNow.weekdayEs,
        activeCycle,
        cycles,
        bySection,
        kpis: {
          totalStudents,
          totalSections: visibleSections.length,
          totalSubjects: mySubjects.length,
          openPeriods: openPeriods.length,
        },
        openPeriods,
        absentTeachersToday: { manana: [], tarde: [] },
        enrollmentMovements: filteredMovements,
        roleData: { mySubjects, myStudents: combinedStudents },
      });
    }

    // Fase 2 - Punto 5: Docentes Ausentes del día separados por turno (Turno Mañana y Turno Tarde)
    const absentSlotsToday = await db
      .select({
        id: schema.teacherScheduleAttendance.id,
        shift: schema.teacherScheduleAttendance.shift,
        horario: schema.teacherScheduleAttendance.horario,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        subjectName: schema.subjects.name,
        lastName: schema.staff.lastName,
        firstName: schema.staff.firstName,
      })
      .from(schema.teacherScheduleAttendance)
      .innerJoin(schema.sections, eq(schema.sections.id, schema.teacherScheduleAttendance.sectionId))
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teacherScheduleAttendance.courseSubjectId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .leftJoin(schema.staff, eq(schema.staff.id, schema.teacherScheduleAttendance.staffId))
      .where(
        and(
          eq(schema.teacherScheduleAttendance.date, today),
          eq(schema.teacherScheduleAttendance.status, "ausente"),
        ),
      )
      .orderBy(asc(schema.sections.yearLevel), asc(schema.teacherScheduleAttendance.horario));

    const absentTeachersToday = {
      manana: absentSlotsToday
        .filter((r) => r.shift === "MAÑANA")
        .map((r) => ({
          id: r.id,
          teacherName: r.lastName ? `${r.lastName}, ${r.firstName ?? ""}` : "Sin designar",
          courseLabel: `${r.yearLevel}° ${r.divisionLetter}`,
          subjectName: r.subjectName,
          horario: r.horario,
        })),
      tarde: absentSlotsToday
        .filter((r) => r.shift === "TARDE")
        .map((r) => ({
          id: r.id,
          teacherName: r.lastName ? `${r.lastName}, ${r.firstName ?? ""}` : "Sin designar",
          courseLabel: `${r.yearLevel}° ${r.divisionLetter}`,
          subjectName: r.subjectName,
          horario: r.horario,
        })),
    };

    const openAlerts = await db.select().from(schema.alerts).where(eq(schema.alerts.status, "abierta"));
    const pendingReferrals = await db.select().from(schema.referrals).where(eq(schema.referrals.status, "pendiente"));
    const totalStaffRows = await db.select({ c: sql<number>`count(*)::int` }).from(schema.staff);
    const totalStaff = totalStaffRows[0]?.c ?? 0;

    let roleData: Record<string, unknown> = {};
    if (user.role === "preceptor") {
      const pendingLinks = await db
        .select({ c: sql<number>`count(*)::int` })
        .from(schema.familyLinks)
        .where(eq(schema.familyLinks.status, "pendiente"));
      roleData = {
        pendingFamilyLinks: pendingLinks[0]?.c ?? 0,
        staffAttendanceRecordedToday: absentSlotsToday.length,
      };
    } else if (user.role === "eoe") {
      const activeInterventions = await db
        .select({ c: sql<number>`count(*)::int` })
        .from(schema.interventions)
        .where(eq(schema.interventions.status, "en_seguimiento"));
      roleData = {
        activeInterventions: activeInterventions[0]?.c ?? 0,
        openAlertsCount: openAlerts.length,
        pendingReferralsCount: pendingReferrals.length,
      };
    } else if (user.role === "conduccion") {
      const recentAudit = await db
        .select()
        .from(schema.auditLog)
        .orderBy(desc(schema.auditLog.createdAt))
        .limit(8);
      roleData = { recentAudit };
    }

    return NextResponse.json({
      role: user.role,
      today,
      weekdayEs: arNow.weekdayEs,
      activeCycle,
      cycles,
      bySection,
      kpis: {
        totalStudents,
        totalSections: visibleSections.length,
        sectionsAttendanceTakenToday,
        allSectionsAttendanceTakenToday:
          visibleSections.length > 0 && sectionsAttendanceTakenToday === visibleSections.length,
        totalStaff,
        presentToday,
        absentToday,
        attendanceRecordedToday: attVisibleToday.length,
        openAlerts: openAlerts.length,
        pendingReferrals: pendingReferrals.length,
        openPeriods: openPeriods.length,
        overallApprovalPct,
      },
      openPeriods,
      absentTeachersToday,
      enrollmentMovements: filteredMovements,
      roleData,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
