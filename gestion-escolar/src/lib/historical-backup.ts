import "server-only";
import { getDb, schema } from "@/db";
import { and, asc, desc, eq, inArray } from "drizzle-orm";

export interface HistoricalSnapshotPayload {
  year: number;
  schoolYearId: string;
  generatedAt: string;
  generatedByEmail: string;
  calificaciones: Array<{
    id: string;
    legajo: string;
    dni: string;
    studentName: string;
    studentEmail: string | null;
    course: string;
    shift: string;
    subjectName: string;
    courseSubjectId: string;
    c1Prelim: string | null;
    c1Close: number | null;
    c2Prelim: string | null;
    c2Intensif1c: string | null;
    c2Close: number | null;
    intensifDic: string | null;
    intensifFeb: string | null;
    finalGrade: string | null;
    obsC1: string | null;
    obsC2: string | null;
  }>;
  actasVolantes: Array<{
    entryId: string;
    boardId: string;
    actaCode: string | null;
    boardCategory: string;
    subjectName: string;
    yearLevel: number;
    examDate: string;
    examTime: string | null;
    tribunal: string;
    dni: string;
    studentName: string;
    studentEmail: string | null;
    isHistoricalExternal: boolean;
    agostoGrade: string | null;
    diciembreGrade: string | null;
    febreroGrade: string | null;
    finalGrade: string | null;
    condition: string;
  }>;
  completaCarrera: Array<{
    requestCode: string;
    dni: string;
    fullName: string;
    email: string | null;
    graduationYear: number | null;
    source: string;
    status: string;
    subjectsSummary: string;
    createdAt: string;
  }>;
  asistenciaEstudiantes: Array<{
    studentId: string;
    legajo: string;
    dni: string;
    studentName: string;
    course: string;
    presentes: number;
    tardes: number;
    ausentesInjustificados: number;
    ausentesJustificados: number;
    suspensiones: number;
    clasesMateriaPresentes: number;
    clasesMateriaAusentes: number;
  }>;
  asistenciaDocentes: Array<{
    date: string;
    shift: string;
    course: string;
    subjectName: string;
    teacherName: string;
    horario: string;
    status: string;
    observations: string | null;
  }>;
  eoe: {
    ppi: Array<{
      studentId: string;
      dni: string;
      studentName: string;
      classification: string;
      pedagogicalInfo: string | null;
      integratorTeacherName: string | null;
      integratorSchedule: string | null;
    }>;
    derivaciones: Array<{
      id: string;
      date: string;
      studentName: string;
      dni: string;
      reason: string;
      priority: string;
      status: string;
      eoeResponse: string | null;
    }>;
    intervenciones: Array<{
      id: string;
      date: string;
      studentName: string;
      dni: string;
      type: string;
      description: string;
      agreements: string | null;
      status: string;
    }>;
    comunicadosCount: number;
  };
}

/**
 * Construye y persiste en PostgreSQL (`cycle_historical_snapshots`) el snapshot completo
 * de un ciclo lectivo (Calificaciones, Actas Volantes, Completa Carrera, Asistencia estudiantil/docente y EOE/PPI).
 */
export async function generateAndSaveCycleSnapshot(params: {
  schoolYearId: string;
  year: number;
  actorUserId: string;
  actorEmail: string;
}) {
  const db = await getDb();

  const [
    allStudents,
    enrs,
    secs,
    cSubs,
    subs,
    staffAll,
    annGrades,
    boards,
    boardEntries,
    mccRequests,
    instAtt,
    subjAtt,
    teacherSchedAtt,
    ppiRows,
    referralsRows,
    interventionsRows,
    announcementsRows,
  ] = await Promise.all([
    db.select().from(schema.students),
    db.select().from(schema.enrollments).where(eq(schema.enrollments.schoolYearId, params.schoolYearId)),
    db.select().from(schema.sections).where(eq(schema.sections.schoolYearId, params.schoolYearId)),
    db.select().from(schema.courseSubjects).where(eq(schema.courseSubjects.schoolYearId, params.schoolYearId)),
    db.select().from(schema.subjects),
    db.select().from(schema.staff),
    db.select().from(schema.annualGrades).where(eq(schema.annualGrades.schoolYearId, params.schoolYearId)),
    db.select().from(schema.examBoards).where(eq(schema.examBoards.schoolYearId, params.schoolYearId)),
    db.select().from(schema.examBoardStudents),
    db.select().from(schema.completaCarreraRequests).orderBy(desc(schema.completaCarreraRequests.createdAt)),
    db
      .select()
      .from(schema.attendanceInstitutional)
      .where(eq(schema.attendanceInstitutional.schoolYearId, params.schoolYearId)),
    db
      .select({
        studentId: schema.attendanceSubject.studentId,
        status: schema.attendanceSubject.status,
        courseSubjectId: schema.subjectClasses.courseSubjectId,
      })
      .from(schema.attendanceSubject)
      .innerJoin(schema.subjectClasses, eq(schema.subjectClasses.id, schema.attendanceSubject.classId)),
    db
      .select()
      .from(schema.teacherScheduleAttendance)
      .where(eq(schema.teacherScheduleAttendance.schoolYearId, params.schoolYearId))
      .orderBy(desc(schema.teacherScheduleAttendance.date)),
    db.select().from(schema.studentPpiProfiles),
    db.select().from(schema.referrals).orderBy(desc(schema.referrals.date)),
    db.select().from(schema.interventions).orderBy(desc(schema.interventions.date)),
    db.select({ id: schema.announcements.id }).from(schema.announcements),
  ]);

  const stuMap = new Map(allStudents.map((s) => [s.id, s]));
  const secMap = new Map(secs.map((s) => [s.id, s]));
  const subMap = new Map(subs.map((s) => [s.id, s]));
  const csMap = new Map(cSubs.map((cs) => [cs.id, cs]));
  const csIdSet = new Set(cSubs.map((cs) => cs.id));
  const staffMap = new Map(staffAll.map((s) => [s.id, `${s.lastName}, ${s.firstName}`.trim()]));
  const enrByStu = new Map(enrs.map((e) => [e.studentId, e]));

  const calificaciones = annGrades
    .map((g) => {
      const stu = stuMap.get(g.studentId);
      const cs = csMap.get(g.courseSubjectId);
      const sec = cs ? secMap.get(cs.sectionId) : undefined;
      const sub = cs ? subMap.get(cs.subjectId) : undefined;
      return {
        id: g.id,
        legajo: stu?.legajo ?? "—",
        dni: stu?.dni ?? "—",
        studentName: stu ? `${stu.lastName}, ${stu.firstName}` : "—",
        studentEmail: stu?.email ?? null,
        course: sec ? `${sec.yearLevel}° ${sec.divisionLetter}` : "—",
        shift: sec?.shift ?? "—",
        subjectName: sub?.name ?? "—",
        courseSubjectId: g.courseSubjectId,
        c1Prelim: g.c1Prelim,
        c1Close: g.c1Close,
        c2Prelim: g.c2Prelim,
        c2Intensif1c: g.c2Intensif1c,
        c2Close: g.c2Close,
        intensifDic: g.intensifDic,
        intensifFeb: g.intensifFeb,
        finalGrade: g.finalGrade != null ? String(g.finalGrade) : null,
        obsC1: g.obsC1,
        obsC2: g.obsC2,
      };
    })
    .sort((a, b) => a.course.localeCompare(b.course) || a.subjectName.localeCompare(b.subjectName) || a.studentName.localeCompare(b.studentName));

  const boardMap = new Map(boards.map((b) => [b.id, b]));
  const actasVolantes = boardEntries
    .filter((be) => boardMap.has(be.boardId))
    .map((be) => {
      const b = boardMap.get(be.boardId)!;
      const stu = stuMap.get(be.studentId);
      const sub = subMap.get(b.subjectId);
      const trib = [b.presidentStaffId, b.vocal1StaffId, b.vocal2StaffId]
        .filter((sid): sid is string => Boolean(sid))
        .map((sid) => staffMap.get(sid) ?? "Docente")
        .join(" / ");
      return {
        entryId: be.id,
        boardId: b.id,
        actaCode: b.actaCode,
        boardCategory: b.boardCategory ?? "regular",
        subjectName: b.customSubjectName || sub?.name || "—",
        yearLevel: b.yearLevel,
        examDate: String(b.examDate),
        examTime: b.examTime ?? null,
        tribunal: trib || "Sin asignar",
        dni: stu?.dni ?? "—",
        studentName: stu ? `${stu.lastName}, ${stu.firstName}` : "—",
        studentEmail: stu?.email ?? null,
        isHistoricalExternal: Boolean(stu?.isHistoricalExternal),
        agostoGrade: be.agostoGrade,
        diciembreGrade: be.diciembreGrade,
        febreroGrade: be.febreroGrade,
        finalGrade: be.finalGrade != null ? String(be.finalGrade) : null,
        condition: be.condition,
      };
    });

  const completaCarrera = mccRequests.map((r) => {
    const reqSubs: any[] = Array.isArray(r.requestedSubjects) ? r.requestedSubjects : [];
    return {
      requestCode: r.requestCode,
      dni: r.dni,
      fullName: r.fullName,
      email: r.email ?? null,
      graduationYear: r.graduationYear ?? null,
      source: r.source,
      status: r.status,
      subjectsSummary: reqSubs.map((s) => `${s.subjectName} (${s.yearLevel}°)`).join(", "),
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    };
  });

  // Consolidar asistencia por estudiante del ciclo
  const attAgg = new Map<
    string,
    {
      presentes: number;
      tardes: number;
      ausentesInjustificados: number;
      ausentesJustificados: number;
      suspensiones: number;
      clasesMateriaPresentes: number;
      clasesMateriaAusentes: number;
    }
  >();

  const ensureAgg = (sid: string) => {
    if (!attAgg.has(sid)) {
      attAgg.set(sid, {
        presentes: 0,
        tardes: 0,
        ausentesInjustificados: 0,
        ausentesJustificados: 0,
        suspensiones: 0,
        clasesMateriaPresentes: 0,
        clasesMateriaAusentes: 0,
      });
    }
    return attAgg.get(sid)!;
  };

  for (const r of instAtt) {
    const a = ensureAgg(r.studentId);
    if (r.status === "presente") a.presentes++;
    else if (r.status === "tarde") a.tardes++;
    else if (r.status === "SUSP") a.suspensiones++;
    else if (r.status === "ausente") {
      if (r.justified) a.ausentesJustificados++;
      else a.ausentesInjustificados++;
    }
  }

  for (const sr of subjAtt) {
    if (!csIdSet.has(sr.courseSubjectId)) continue;
    const a = ensureAgg(sr.studentId);
    if (sr.status === "presente" || sr.status === "tarde") a.clasesMateriaPresentes++;
    else if (sr.status === "ausente") a.clasesMateriaAusentes++;
  }

  const asistenciaEstudiantes = enrs
    .map((e) => {
      const stu = stuMap.get(e.studentId);
      const sec = secMap.get(e.sectionId);
      const a = ensureAgg(e.studentId);
      return {
        studentId: e.studentId,
        legajo: stu?.legajo ?? "—",
        dni: stu?.dni ?? "—",
        studentName: stu ? `${stu.lastName}, ${stu.firstName}` : "—",
        course: sec ? `${sec.yearLevel}° ${sec.divisionLetter} (${sec.shift})` : "—",
        ...a,
      };
    })
    .sort((a, b) => a.course.localeCompare(b.course) || a.studentName.localeCompare(b.studentName));

  const asistenciaDocentes = teacherSchedAtt.map((t) => {
    const sec = secMap.get(t.sectionId);
    const cs = csMap.get(t.courseSubjectId);
    const sub = cs ? subMap.get(cs.subjectId) : undefined;
    return {
      date: String(t.date),
      shift: t.shift,
      course: sec ? `${sec.yearLevel}° ${sec.divisionLetter}` : "—",
      subjectName: sub?.name ?? "—",
      teacherName: t.staffId ? staffMap.get(t.staffId) ?? "Docente" : "Sin docente",
      horario: t.horario,
      status: t.status,
      observations: t.observations ?? null,
    };
  });

  const eoe = {
    ppi: ppiRows.map((p) => {
      const stu = stuMap.get(p.studentId);
      return {
        studentId: p.studentId,
        dni: stu?.dni ?? "—",
        studentName: stu ? `${stu.lastName}, ${stu.firstName}` : "—",
        classification: p.classification,
        pedagogicalInfo: p.pedagogicalInfo ?? null,
        integratorTeacherName: p.integratorTeacherName ?? null,
        integratorSchedule: [p.integratorDays, p.integratorSchedule].filter(Boolean).join(" · ") || null,
      };
    }),
    derivaciones: referralsRows.map((r) => {
      const stu = stuMap.get(r.studentId);
      return {
        id: r.id,
        date: String(r.date),
        studentName: stu ? `${stu.lastName}, ${stu.firstName}` : "—",
        dni: stu?.dni ?? "—",
        reason: r.reason,
        priority: r.priority,
        status: r.status,
        eoeResponse: r.eoeResponse ?? null,
      };
    }),
    intervenciones: interventionsRows.map((iv) => {
      const stu = stuMap.get(iv.studentId);
      return {
        id: iv.id,
        date: String(iv.date),
        studentName: stu ? `${stu.lastName}, ${stu.firstName}` : "—",
        dni: stu?.dni ?? "—",
        type: iv.type,
        description: iv.description,
        agreements: iv.agreements ?? null,
        status: iv.status,
      };
    }),
    comunicadosCount: announcementsRows.length,
  };

  const payload: HistoricalSnapshotPayload = {
    year: params.year,
    schoolYearId: params.schoolYearId,
    generatedAt: new Date().toISOString(),
    generatedByEmail: params.actorEmail,
    calificaciones,
    actasVolantes,
    completaCarrera,
    asistenciaEstudiantes,
    asistenciaDocentes,
    eoe,
  };

  const counts = {
    students: enrs.length,
    calificaciones: calificaciones.length,
    actasVolantes: actasVolantes.length,
    completaCarrera: completaCarrera.length,
    asistenciaEstudiantes: asistenciaEstudiantes.length,
    asistenciaDocentes: asistenciaDocentes.length,
    ppi: eoe.ppi.length,
    derivaciones: eoe.derivaciones.length,
    intervenciones: eoe.intervenciones.length,
    comunicados: eoe.comunicadosCount,
  };

  const [saved] = await db
    .insert(schema.cycleHistoricalSnapshots)
    .values({
      schoolYearId: params.schoolYearId,
      year: params.year,
      snapshotData: payload,
      counts,
      createdBy: params.actorUserId,
      createdByEmail: params.actorEmail,
      updatedBy: params.actorUserId,
      updatedByEmail: params.actorEmail,
    })
    .onConflictDoUpdate({
      target: schema.cycleHistoricalSnapshots.year,
      set: {
        snapshotData: payload,
        counts,
        updatedBy: params.actorUserId,
        updatedByEmail: params.actorEmail,
        updatedAt: new Date(),
      },
    })
    .returning();

  return { snapshot: saved, counts, payload };
}
