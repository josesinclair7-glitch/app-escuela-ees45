import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { getActiveSchoolYear, getGradeInstancesConfig, GRADE_INSTANCE_DEFS } from "@/lib/annual-grades";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

export async function GET() {
  try {
    const user = await requireUser(["conduccion", "preceptor"]);
    const db = await getDb();
    const activeCycle = await getActiveSchoolYear();

    const staffList = await db
      .select()
      .from(schema.staff)
      .orderBy(asc(schema.staff.lastName), asc(schema.staff.firstName));

    const institutionalUsers = await db
      .select({
        id: schema.users.id,
        email: schema.users.email,
        role: schema.users.role,
        status: schema.users.status,
        staffId: schema.users.staffId,
        lastAccessAt: schema.users.lastAccessAt,
      })
      .from(schema.users)
      .where(inArray(schema.users.role, ["conduccion", "docente", "preceptor", "eoe"]));

    const userByStaffId = new Map<string, (typeof institutionalUsers)[number]>();
    for (const u of institutionalUsers) {
      if (u.staffId) userByStaffId.set(u.staffId, u);
    }

    // Asignaciones activas (tanto titulares como suplencias)
    const rawAssignments = await db
      .select({
        id: schema.teachingAssignments.id,
        courseSubjectId: schema.teachingAssignments.courseSubjectId,
        staffId: schema.teachingAssignments.staffId,
        hasSubstitute: schema.teachingAssignments.hasSubstitute,
        substituteStaffId: schema.teachingAssignments.substituteStaffId,
        revista: schema.teachingAssignments.revista,
        modules: schema.teachingAssignments.modules,
        schedule: schema.teachingAssignments.schedule,
        subjectName: schema.subjects.name,
        sectionId: schema.sections.id,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        shift: schema.sections.shift,
        schoolYearId: schema.courseSubjects.schoolYearId,
      })
      .from(schema.teachingAssignments)
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teachingAssignments.courseSubjectId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
      .where(
        and(
          eq(schema.teachingAssignments.active, true),
          activeCycle ? eq(schema.courseSubjects.schoolYearId, activeCycle.id) : undefined,
        ),
      );

    // 1. Inasistencias docentes registradas por Preceptoría en bloques horarios
    const absencesAll = await db
      .select({
        id: schema.teacherScheduleAttendance.id,
        staffId: schema.teacherScheduleAttendance.staffId,
        date: schema.teacherScheduleAttendance.date,
        shift: schema.teacherScheduleAttendance.shift,
        horario: schema.teacherScheduleAttendance.horario,
        subjectName: schema.subjects.name,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
      })
      .from(schema.teacherScheduleAttendance)
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teacherScheduleAttendance.courseSubjectId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.teacherScheduleAttendance.sectionId))
      .where(eq(schema.teacherScheduleAttendance.status, "ausente"))
      .orderBy(desc(schema.teacherScheduleAttendance.date));

    // 2. Comunicados y actividades emitidos por usuario docente
    const announcementsAll = await db
      .select({
        id: schema.announcements.id,
        senderId: schema.announcements.senderId,
        title: schema.announcements.title,
        createdAt: schema.announcements.createdAt,
      })
      .from(schema.announcements)
      .orderBy(desc(schema.announcements.createdAt));

    const activitiesAll = await db
      .select({
        id: schema.teacherActivities.id,
        teacherUserId: schema.teacherActivities.teacherUserId,
        title: schema.teacherActivities.title,
        createdAt: schema.teacherActivities.createdAt,
      })
      .from(schema.teacherActivities)
      .orderBy(desc(schema.teacherActivities.createdAt));

    // 3. Estado de toma de lista por materia (subject_classes)
    const classesAll = await db
      .select({
        courseSubjectId: schema.subjectClasses.courseSubjectId,
        date: schema.subjectClasses.date,
      })
      .from(schema.subjectClasses)
      .orderBy(desc(schema.subjectClasses.date));

    const classesByCs = new Map<string, { count: number; lastDate: string | null }>();
    for (const c of classesAll) {
      const prev = classesByCs.get(c.courseSubjectId);
      if (!prev) {
        classesByCs.set(c.courseSubjectId, { count: 1, lastDate: c.date });
      } else {
        prev.count += 1;
      }
    }

    // 4. Control de si calificó en tiempo y forma según instancias habilitadas/evaluadas
    const instances = activeCycle ? await getGradeInstancesConfig(activeCycle.id) : null;
    const openKeys = instances
      ? GRADE_INSTANCE_DEFS.filter((d) => d.group !== "Observaciones" && instances[d.key]).map((d) => d.key)
      : ["c1Prelim" as const];
    const checkKeys = openKeys.length > 0 ? openKeys : (["c1Prelim"] as const);

    const activeEnrollments = activeCycle
      ? await db
          .select({
            sectionId: schema.enrollments.sectionId,
            studentId: schema.enrollments.studentId,
          })
          .from(schema.enrollments)
          .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
          .where(
            and(
              eq(schema.enrollments.schoolYearId, activeCycle.id),
              eq(schema.enrollments.status, "activa"),
              isNull(schema.students.deletedAt),
            ),
          )
      : [];

    const studentCountBySection = new Map<string, number>();
    for (const e of activeEnrollments) {
      studentCountBySection.set(e.sectionId, (studentCountBySection.get(e.sectionId) ?? 0) + 1);
    }

    const annualGradesAll = activeCycle
      ? await db
          .select()
          .from(schema.annualGrades)
          .where(eq(schema.annualGrades.schoolYearId, activeCycle.id))
      : [];

    const gradedStudentsByCs = new Map<string, number>();
    for (const ag of annualGradesAll) {
      const hasLoadedRequired = checkKeys.some((k) => {
        const val = (ag as any)[k];
        return val !== null && val !== undefined && String(val).trim() !== "";
      });
      if (hasLoadedRequired) {
        gradedStudentsByCs.set(ag.courseSubjectId, (gradedStudentsByCs.get(ag.courseSubjectId) ?? 0) + 1);
      }
    }

    const staffNameMap = new Map(staffList.map((s) => [s.id, `${s.lastName}, ${s.firstName}`]));

    const legajos = staffList.map((st) => {
      const linkedUser = userByStaffId.get(st.id) ?? null;

      // Materias donde es titular o donde actúa como suplente activo
      const myAssignments = rawAssignments
        .filter((a) => a.staffId === st.id || (a.hasSubstitute && a.substituteStaffId === st.id))
        .map((a) => {
          const isActingSubstitute = a.hasSubstitute && a.substituteStaffId === st.id;
          const isReplacedTitular = a.hasSubstitute && a.staffId === st.id && a.substituteStaffId !== st.id;
          const clsInfo = classesByCs.get(a.courseSubjectId) ?? { count: 0, lastDate: null };
          const expectedStudents = studentCountBySection.get(a.sectionId) ?? 0;
          const gradedCount = gradedStudentsByCs.get(a.courseSubjectId) ?? 0;
          const pct = expectedStudents > 0 ? Math.min(100, Math.round((gradedCount / expectedStudents) * 100)) : 100;

          return {
            assignmentId: a.id,
            courseSubjectId: a.courseSubjectId,
            courseLabel: `${a.yearLevel}° ${a.divisionLetter}`,
            shift: a.shift,
            subjectName: a.subjectName,
            roleInSubject: isActingSubstitute
              ? `SUPLENTE (de ${staffNameMap.get(a.staffId) ?? "Titular"})`
              : isReplacedTitular
                ? `${a.revista ?? "TITULAR"} (Suplido por ${a.substituteStaffId ? staffNameMap.get(a.substituteStaffId) ?? "Suplente" : "Suplente"})`
                : (a.revista ?? "TITULAR"),
            isReplacedTitular,
            schedule: Array.isArray(a.schedule) ? a.schedule : [],
            attendanceClassesTaken: clsInfo.count,
            lastAttendanceDate: clsInfo.lastDate,
            expectedStudents,
            gradedStudents: gradedCount,
            gradingPct: pct,
          };
        });

      const coursesSet = [...new Set(myAssignments.map((a) => `${a.courseLabel} (${a.shift})`))];
      const activeManagedAssignments = myAssignments.filter((a) => !a.isReplacedTitular);

      const myAbsences = absencesAll.filter((ab) => ab.staffId === st.id);

      const myComms = linkedUser
        ? [
            ...announcementsAll
              .filter((an) => an.senderId === linkedUser.id)
              .map((an) => ({ id: an.id, kind: "Comunicado", title: an.title, createdAt: an.createdAt })),
            ...activitiesAll
              .filter((ac) => ac.teacherUserId === linkedUser.id)
              .map((ac) => ({ id: ac.id, kind: "Actividad / Archivo", title: ac.title, createdAt: ac.createdAt })),
          ].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        : [];

      const totalExpectedGrades = activeManagedAssignments.reduce((acc, a) => acc + a.expectedStudents, 0);
      const totalLoadedGrades = activeManagedAssignments.reduce(
        (acc, a) => acc + Math.min(a.gradedStudents, a.expectedStudents),
        0,
      );
      const overallGradingPct =
        totalExpectedGrades > 0 ? Math.round((totalLoadedGrades / totalExpectedGrades) * 100) : null;

      let gradingTimeliness: "en_tiempo_y_forma" | "parcial" | "pendiente" | "sin_cursos" = "sin_cursos";
      if (activeManagedAssignments.length > 0) {
        if (overallGradingPct === null || overallGradingPct >= 100) gradingTimeliness = "en_tiempo_y_forma";
        else if (overallGradingPct > 0) gradingTimeliness = "parcial";
        else gradingTimeliness = "pendiente";
      }

      const totalAttendanceClasses = activeManagedAssignments.reduce((acc, a) => acc + a.attendanceClassesTaken, 0);

      return {
        id: st.id,
        lastName: st.lastName,
        firstName: st.firstName,
        dni: st.dni ?? "",
        cuil: st.cuil ?? "",
        birthDate: st.birthDate ?? "",
        email: st.email || linkedUser?.email || "",
        phone: st.phone ?? "",
        position: st.position ?? "DOCENTE",
        revista: st.revista ?? "",
        canEditApp: st.canEditApp !== false,
        status: st.status,
        notes: st.notes ?? "",
        hasAppAccount: Boolean(linkedUser),
        appAccountStatus: linkedUser?.status ?? null,
        coursesInCharge: coursesSet,
        assignments: myAssignments,
        tracking: {
          absencesCount: myAbsences.length,
          recentAbsences: myAbsences.slice(0, 15),
          communicationsCount: myComms.length,
          recentCommunications: myComms.slice(0, 15),
          totalAttendanceClasses,
          overallGradingPct,
          gradingTimeliness,
          checkedInstanceLabels: GRADE_INSTANCE_DEFS.filter((d) =>
            (checkKeys as readonly string[]).includes(d.key),
          ).map((d) => d.shortLabel),
        },
      };
    });

    return NextResponse.json({
      canEdit: user.role === "conduccion",
      legajos,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

async function syncTeacherUserAccount(params: {
  staffId: string;
  email: string | null;
  fullName: string;
  position?: string | null;
  actorUserId: string;
}) {
  if (!params.email) return null;
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail) return null;

  const posUpper = String(params.position ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  const inferredRole =
    posUpper.includes("CONDUCCION") ||
    posUpper.includes("DIRECTOR") ||
    posUpper.includes("VICEDIRECTOR") ||
    posUpper.includes("SECRETAR")
      ? "conduccion"
      : posUpper.includes("PRECEPT")
        ? "preceptor"
        : posUpper.includes("EOE") || posUpper.includes("ORIENTADOR")
          ? "eoe"
          : "docente";

  const db = await getDb();
  const [existingByEmail] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, cleanEmail))
    .limit(1);

  if (existingByEmail) {
    const keepRole =
      existingByEmail.role === "conduccion"
        ? "conduccion"
        : params.position
          ? inferredRole
          : ["conduccion", "preceptor", "eoe"].includes(existingByEmail.role)
            ? existingByEmail.role
            : "docente";
    const [updatedUser] = await db
      .update(schema.users)
      .set({
        name: params.fullName,
        role: keepRole,
        staffId: params.staffId,
        status: existingByEmail.status === "suspendido" ? "suspendido" : "activo",
      })
      .where(eq(schema.users.id, existingByEmail.id))
      .returning();
    return updatedUser;
  }

  const [createdUser] = await db
    .insert(schema.users)
    .values({
      email: cleanEmail,
      name: params.fullName,
      role: inferredRole,
      status: "activo",
      staffId: params.staffId,
      createdBy: params.actorUserId,
    })
    .returning();
  return createdUser;
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const lastName = String(body.lastName ?? "").trim().toUpperCase();
    const firstName = String(body.firstName ?? "").trim();
    if (!lastName) {
      return NextResponse.json({ error: "El apellido del docente es obligatorio" }, { status: 400 });
    }

    const email = body.email ? String(body.email).trim().toLowerCase() : null;
    if (email && !email.endsWith("@abc.gob.ar")) {
      return NextResponse.json(
        { error: "El correo institucional del docente debe pertenecer al dominio @abc.gob.ar" },
        { status: 400 },
      );
    }

    const db = await getDb();
    const [created] = await db
      .insert(schema.staff)
      .values({
        lastName,
        firstName,
        dni: body.dni ? String(body.dni).trim() : null,
        cuil: body.cuil ? String(body.cuil).trim() : null,
        birthDate: body.birthDate ? String(body.birthDate).trim() : null,
        email,
        phone: body.phone ? String(body.phone).trim() : null,
        position: body.position ? String(body.position).trim().toUpperCase() : "DOCENTE",
        revista: body.revista ? String(body.revista).trim().toUpperCase() : "SUPLENTE",
        canEditApp: body.canEditApp !== false,
        notes: body.notes ? String(body.notes).trim() : null,
        source: "manual",
      })
      .returning();

    const linkedUser = await syncTeacherUserAccount({
      staffId: created.id,
      email,
      fullName: `${lastName}${firstName ? `, ${firstName}` : ""}`,
      position: created.position,
      actorUserId: user.id,
    });

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "teacher_legajo.create",
      entity: "staff",
      entityId: created.id,
      after: { ...created, userAccountCreated: Boolean(linkedUser) },
    });

    return NextResponse.json({ ok: true, staff: created, userAccountCreated: Boolean(linkedUser) }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const id = String(body.id ?? "").trim();
    if (!id) return NextResponse.json({ error: "id de legajo docente requerido" }, { status: 400 });

    const db = await getDb();
    const [before] = await db.select().from(schema.staff).where(eq(schema.staff.id, id)).limit(1);
    if (!before) return NextResponse.json({ error: "Legajo docente no encontrado" }, { status: 404 });

    const email =
      body.email !== undefined
        ? String(body.email ?? "").trim().toLowerCase() || null
        : before.email;

    if (email && !email.endsWith("@abc.gob.ar")) {
      return NextResponse.json(
        { error: "El correo institucional del docente debe pertenecer al dominio @abc.gob.ar" },
        { status: 400 },
      );
    }

    const nextLastName =
      body.lastName !== undefined ? String(body.lastName).trim().toUpperCase() || before.lastName : before.lastName;
    const nextFirstName =
      body.firstName !== undefined ? String(body.firstName).trim() : before.firstName;

    const [after] = await db
      .update(schema.staff)
      .set({
        lastName: nextLastName,
        firstName: nextFirstName,
        dni: body.dni !== undefined ? String(body.dni ?? "").trim() || null : before.dni,
        cuil: body.cuil !== undefined ? String(body.cuil ?? "").trim() || null : before.cuil,
        birthDate: body.birthDate !== undefined ? String(body.birthDate ?? "").trim() || null : before.birthDate,
        email,
        phone: body.phone !== undefined ? String(body.phone ?? "").trim() || null : before.phone,
        position: body.position !== undefined ? String(body.position ?? "").trim().toUpperCase() || null : before.position,
        revista: body.revista !== undefined ? String(body.revista ?? "").trim().toUpperCase() || null : before.revista,
        canEditApp: typeof body.canEditApp === "boolean" ? body.canEditApp : before.canEditApp,
        notes: body.notes !== undefined ? String(body.notes ?? "").trim() || null : before.notes,
      })
      .where(eq(schema.staff.id, id))
      .returning();

    if (email) {
      await syncTeacherUserAccount({
        staffId: after.id,
        email,
        fullName: `${after.lastName}${after.firstName ? `, ${after.firstName}` : ""}`,
        position: after.position,
        actorUserId: user.id,
      });
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "teacher_legajo.update",
      entity: "staff",
      entityId: id,
      before,
      after,
    });

    return NextResponse.json({ ok: true, staff: after });
  } catch (err) {
    return handleApiError(err);
  }
}
