import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, getAccessibleSectionIds, canAccessStudent, getLinkedStudentIds } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { notifyUser } from "@/lib/notifications";
import { getStudentAnnualBoletin } from "@/lib/annual-grades";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";

export async function GET() {
  try {
    // Fase 5 Módulo 7: Todos los roles institucionales (incluyendo Docentes para comunicados individuales) + Familias
    const user = await requireUser(["conduccion", "preceptor", "eoe", "docente", "familia", "estudiante"]);
    const db = await getDb();

    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);

    if (user.role === "familia" || user.role === "estudiante") {
      const [dbUser] = await db
        .select({ preferences: schema.users.preferences })
        .from(schema.users)
        .where(eq(schema.users.id, user.id))
        .limit(1);

      const prefs =
        dbUser && typeof dbUser.preferences === "object" && dbUser.preferences !== null
          ? (dbUser.preferences as Record<string, unknown>)
          : {};
      const aicAcceptedAt =
        user.role === "estudiante"
          ? "student-exempt"
          : typeof prefs.aicAcceptedAt === "string"
            ? prefs.aicAcceptedAt
            : null;

      const linkedIds = await getLinkedStudentIds(user.id);
      const myLinks = linkedIds.length
        ? await db
            .select({
              linkId: schema.students.id,
              studentId: schema.students.id,
              legajo: schema.students.legajo,
              lastName: schema.students.lastName,
              firstName: schema.students.firstName,
              dni: schema.students.dni,
              status: schema.students.status,
              sectionId: schema.enrollments.sectionId,
              yearLevel: schema.sections.yearLevel,
              divisionLetter: schema.sections.divisionLetter,
              shift: schema.sections.shift,
            })
            .from(schema.students)
            .leftJoin(
              schema.enrollments,
              and(
                eq(schema.enrollments.studentId, schema.students.id),
                activeCycle ? eq(schema.enrollments.schoolYearId, activeCycle.id) : eq(schema.enrollments.status, "activa"),
              ),
            )
            .leftJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
            .where(and(inArray(schema.students.id, linkedIds), isNull(schema.students.deletedAt)))
        : [];

      const sectionIds = [...new Set(myLinks.map((l) => l.sectionId).filter((v): v is string => Boolean(v)))];
      const shifts = [...new Set(myLinks.map((l) => l.shift).filter((v): v is string => Boolean(v)))];
      const studentIds = myLinks.map((l) => l.studentId);
      const studentMap = new Map(myLinks.map((l) => [l.studentId, l]));
      const sectionLabelMap = new Map(
        myLinks
          .filter((l) => l.sectionId)
          .map((l) => [l.sectionId as string, `${l.yearLevel ?? ""}° ${l.divisionLetter ?? ""}`.trim()]),
      );

      const courseTeachers = sectionIds.length
        ? await db
            .select({
              sectionId: schema.courseSubjects.sectionId,
              courseSubjectId: schema.courseSubjects.id,
              subjectName: schema.subjects.name,
              weeklyModules: schema.courseSubjects.weeklyModules,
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
            .where(inArray(schema.courseSubjects.sectionId, sectionIds))
        : [];

      // Fase 6 Módulo 1: Bandeja unificada de Comunicados (privados al estudiante/familia + curso + turno + institucionales)
      const annRecipWhere =
        studentIds.length > 0
          ? or(
              eq(schema.announcementRecipients.userId, user.id),
              inArray(schema.announcementRecipients.studentId, studentIds),
            )
          : eq(schema.announcementRecipients.userId, user.id);

      const myRecipientRows = await db
        .select({
          recipientId: schema.announcementRecipients.id,
          announcementId: schema.announcementRecipients.announcementId,
          studentId: schema.announcementRecipients.studentId,
          readAt: schema.announcementRecipients.readAt,
        })
        .from(schema.announcementRecipients)
        .where(annRecipWhere);

      const recipientByAnnId = new Map<string, (typeof myRecipientRows)[number]>();
      for (const r of myRecipientRows) {
        if (!recipientByAnnId.has(r.announcementId) || r.readAt) {
          recipientByAnnId.set(r.announcementId, r);
        }
      }

      const allRecentAnns = await db
        .select({
          announcementId: schema.announcements.id,
          title: schema.announcements.title,
          body: schema.announcements.body,
          kind: schema.announcements.kind,
          targetType: schema.announcements.targetType,
          targetRef: schema.announcements.targetRef,
          createdAt: schema.announcements.createdAt,
          senderName: schema.users.name,
          senderRole: schema.users.role,
        })
        .from(schema.announcements)
        .leftJoin(schema.users, eq(schema.users.id, schema.announcements.senderId))
        .orderBy(desc(schema.announcements.createdAt))
        .limit(150);

      const announcements = allRecentAnns
        .filter((a) => {
          if (recipientByAnnId.has(a.announcementId)) return true;
          const ref = (a.targetRef ?? {}) as Record<string, string | undefined>;
          if (a.targetType === "todas") return true;
          if (a.targetType === "seccion" && ref.sectionId && sectionIds.includes(ref.sectionId)) return true;
          if (a.targetType === "turno" && ref.shift && shifts.includes(ref.shift)) return true;
          if (a.targetType === "estudiante" && ref.studentId && studentIds.includes(ref.studentId)) return true;
          if (a.targetType === "familia" && ref.userId === user.id) return true;
          return false;
        })
        .map((a) => {
          const rec = recipientByAnnId.get(a.announcementId);
          const ref = (a.targetRef ?? {}) as Record<string, string | undefined>;
          let scopeCategory: "privado" | "curso" | "institucional" = "institucional";
          let scopeLabel = "Comunicado Institucional";
          let targetStudentName: string | null = null;

          if (a.targetType === "estudiante" || a.targetType === "familia") {
            scopeCategory = "privado";
            const stuId = ref.studentId ?? rec?.studentId ?? null;
            const stu = stuId ? studentMap.get(stuId) : null;
            targetStudentName = stu ? `${stu.lastName}, ${stu.firstName}` : null;
            scopeLabel = targetStudentName ? `Mensaje privado · ${targetStudentName}` : "Mensaje privado";
          } else if (a.targetType === "seccion") {
            scopeCategory = "curso";
            const secLbl = ref.sectionId ? sectionLabelMap.get(ref.sectionId) : null;
            scopeLabel = secLbl ? `Comunicado de Curso ${secLbl}` : "Comunicado de Curso";
          } else if (a.targetType === "turno") {
            scopeCategory = "curso";
            scopeLabel = ref.shift ? `Comunicado Turno ${ref.shift}` : "Comunicado de Turno";
          }

          return {
            recipientId: rec?.recipientId ?? null,
            announcementId: a.announcementId,
            title: a.title,
            body: a.body,
            kind: a.kind,
            targetType: a.targetType,
            scopeCategory,
            scopeLabel,
            targetStudentName,
            senderName: a.senderName ?? "E.E.S. N° 45",
            senderRole: a.senderRole ?? "conduccion",
            createdAt: a.createdAt,
            readAt: rec?.readAt ?? null,
          };
        });

      // Fase 4 Punto 1b: Historial completo de asistencia del ciclo lectivo completo (sin límite de 10 registros)
      const recentAttendance = studentIds.length
        ? await db
            .select()
            .from(schema.attendanceInstitutional)
            .where(
              and(
                inArray(schema.attendanceInstitutional.studentId, studentIds),
                activeCycle ? eq(schema.attendanceInstitutional.schoolYearId, activeCycle.id) : undefined,
              ),
            )
            .orderBy(desc(schema.attendanceInstitutional.date))
        : [];

      // Fase 4 Punto 1c: Boletín integral (materias que cursa, recursa y mesas examinadoras) por estudiante vinculado
      const boletinesByStudent: Record<string, any> = {};
      for (const sid of studentIds) {
        const b = await getStudentAnnualBoletin(sid);
        if (b) boletinesByStudent[sid] = b;
      }

      // Actividades y archivos enviados por los docentes al curso o al estudiante vinculado
      const actCond =
        sectionIds.length > 0 && studentIds.length > 0
          ? or(
              and(eq(schema.teacherActivities.targetType, "curso"), inArray(schema.teacherActivities.sectionId, sectionIds)),
              inArray(schema.teacherActivities.studentId, studentIds),
            )
          : studentIds.length > 0
            ? inArray(schema.teacherActivities.studentId, studentIds)
            : undefined;

      const teacherActivities = actCond
        ? await db
            .select({
              id: schema.teacherActivities.id,
              sectionId: schema.teacherActivities.sectionId,
              studentId: schema.teacherActivities.studentId,
              targetType: schema.teacherActivities.targetType,
              title: schema.teacherActivities.title,
              description: schema.teacherActivities.description,
              filename: schema.teacherActivities.filename,
              createdAt: schema.teacherActivities.createdAt,
              subjectName: schema.subjects.name,
              yearLevel: schema.sections.yearLevel,
              divisionLetter: schema.sections.divisionLetter,
            })
            .from(schema.teacherActivities)
            .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teacherActivities.courseSubjectId))
            .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
            .innerJoin(schema.sections, eq(schema.sections.id, schema.teacherActivities.sectionId))
            .where(actCond)
            .orderBy(desc(schema.teacherActivities.createdAt))
            .limit(40)
        : [];

      return NextResponse.json({
        role: "familia",
        activeCycleYear: activeCycle?.year ?? 2026,
        aicAccepted: Boolean(aicAcceptedAt),
        aicAcceptedAt,
        students: myLinks,
        boletinesByStudent,
        courseTeachers,
        announcements,
        recentAttendance,
        teacherActivities,
      });
    }

    // Fase 5 Módulo 7: Perfil DOCENTE — solo listado acotado de sus cursos para envío de comunicados individuales a familias (sin exponer correos privados familiares)
    if (user.role === "docente") {
      const allowedSecs = await getAccessibleSectionIds(user);
      const myStudents =
        activeCycle && allowedSecs && allowedSecs.length > 0
          ? await db
              .select({
                studentId: schema.students.id,
                legajo: schema.students.legajo,
                lastName: schema.students.lastName,
                firstName: schema.students.firstName,
                sectionId: schema.sections.id,
                yearLevel: schema.sections.yearLevel,
                divisionLetter: schema.sections.divisionLetter,
                shift: schema.sections.shift,
              })
              .from(schema.enrollments)
              .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
              .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
              .where(
                and(
                  eq(schema.enrollments.schoolYearId, activeCycle.id),
                  eq(schema.enrollments.status, "activa"),
                  inArray(schema.enrollments.sectionId, allowedSecs),
                  isNull(schema.students.deletedAt),
                ),
              )
              .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber), asc(schema.students.lastName))
          : [];

      const myAnnouncements = await db
        .select()
        .from(schema.announcements)
        .where(eq(schema.announcements.senderId, user.id))
        .orderBy(desc(schema.announcements.createdAt))
        .limit(40);

      return NextResponse.json({
        role: "docente",
        tableRows: myStudents.map((s) => ({
          studentId: s.studentId,
          legajo: s.legajo,
          studentName: `${s.lastName}, ${s.firstName}`,
          sectionId: s.sectionId,
          courseLabel: `${s.yearLevel}° ${s.divisionLetter}`,
          shift: s.shift,
        })),
        announcements: myAnnouncements,
      });
    }

    // Fase 2 Punto 8a: Nómina completa organizada por curso con Estudiante | Responsable | Correo | Acción (Corregir/Editar)
    const activeRoster = activeCycle
      ? await db
          .select({
            studentId: schema.students.id,
            legajo: schema.students.legajo,
            dni: schema.students.dni,
            lastName: schema.students.lastName,
            firstName: schema.students.firstName,
            sectionId: schema.sections.id,
            yearLevel: schema.sections.yearLevel,
            divisionLetter: schema.sections.divisionLetter,
            divisionNumber: schema.sections.divisionNumber,
            shift: schema.sections.shift,
          })
          .from(schema.enrollments)
          .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
          .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
          .where(
            and(
              eq(schema.enrollments.schoolYearId, activeCycle.id),
              eq(schema.enrollments.status, "activa"),
              isNull(schema.students.deletedAt),
            ),
          )
          .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber), asc(schema.students.lastName))
      : [];

    const allGuardianLinks = await db
      .select({
        studentId: schema.studentGuardians.studentId,
        isPrimary: schema.studentGuardians.isPrimary,
        guardianId: schema.guardians.id,
        lastName: schema.guardians.lastName,
        firstName: schema.guardians.firstName,
        email: schema.guardians.email,
      })
      .from(schema.studentGuardians)
      .innerJoin(schema.guardians, eq(schema.guardians.id, schema.studentGuardians.guardianId));

    const links = await db
      .select({
        id: schema.familyLinks.id,
        userId: schema.familyLinks.userId,
        studentId: schema.familyLinks.studentId,
        status: schema.familyLinks.status,
        userEmail: schema.users.email,
        userName: schema.users.name,
        studentLastName: schema.students.lastName,
        studentFirstName: schema.students.firstName,
        legajo: schema.students.legajo,
      })
      .from(schema.familyLinks)
      .innerJoin(schema.users, eq(schema.users.id, schema.familyLinks.userId))
      .innerJoin(schema.students, eq(schema.students.id, schema.familyLinks.studentId))
      .orderBy(desc(schema.familyLinks.createdAt));

    const guardianByStudent = new Map<string, (typeof allGuardianLinks)[number]>();
    for (const g of allGuardianLinks) {
      const prev = guardianByStudent.get(g.studentId);
      if (!prev || g.isPrimary) guardianByStudent.set(g.studentId, g);
    }

    const activeLinkByStudent = new Map<string, (typeof links)[number]>();
    for (const l of links) {
      if (l.status === "revocado") continue;
      if (!activeLinkByStudent.has(l.studentId) || l.status === "aprobado") {
        activeLinkByStudent.set(l.studentId, l);
      }
    }

    const tableRows = activeRoster.map((st) => {
      const g = guardianByStudent.get(st.studentId);
      const fl = activeLinkByStudent.get(st.studentId);
      const gFullName = g ? `${g.lastName}${g.firstName ? `, ${g.firstName}` : ""}`.trim() : "";
      return {
        studentId: st.studentId,
        legajo: st.legajo,
        dni: st.dni,
        studentName: `${st.lastName}, ${st.firstName}`,
        sectionId: st.sectionId,
        courseLabel: `${st.yearLevel}° ${st.divisionLetter}`,
        shift: st.shift,
        responsibleName: fl?.userName || gFullName || "",
        email: fl?.userEmail || g?.email || "",
        linkId: fl?.id ?? null,
        linkStatus: fl?.status ?? null,
      };
    });

    const announcements = await db
      .select()
      .from(schema.announcements)
      .orderBy(desc(schema.announcements.createdAt))
      .limit(50);

    return NextResponse.json({
      role: user.role,
      tableRows,
      links,
      announcements,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "eoe", "docente"]);
    const body = await req.json();
    const db = await getDb();

    // 1. Vincular o corregir responsable y correo electrónico desde la tabla organizada por curso
    if (body.kind === "upsert_student_family" || body.kind === "link_family") {
      if (user.role === "docente") {
        return NextResponse.json(
          { error: "Los docentes no tienen permiso para administrar cuentas familiares" },
          { status: 403 },
        );
      }
      const studentIds: string[] = Array.isArray(body.studentIds)
        ? body.studentIds
        : body.studentId
          ? [body.studentId]
          : [];
      const email = String(body.email ?? "").trim().toLowerCase();
      const responsibleName = String(body.responsibleName ?? body.name ?? "").trim();

      if (!studentIds.length || !responsibleName) {
        return NextResponse.json(
          { error: "Estudiante y nombre y apellido del responsable son requeridos" },
          { status: 400 },
        );
      }

      // Actualizar o crear registro de responsable en guardians para el/los estudiantes
      for (const sid of studentIds) {
        const existingG = await db
          .select({ guardianId: schema.studentGuardians.guardianId })
          .from(schema.studentGuardians)
          .where(eq(schema.studentGuardians.studentId, sid))
          .limit(1);

        if (existingG.length > 0) {
          await db
            .update(schema.guardians)
            .set({
              lastName: responsibleName,
              firstName: "",
              email: email || null,
              emailValidated: Boolean(email),
              emailValidatedBy: email ? user.id : null,
            })
            .where(eq(schema.guardians.id, existingG[0].guardianId));
        } else {
          const [createdG] = await db
            .insert(schema.guardians)
            .values({
              lastName: responsibleName,
              firstName: "",
              email: email || null,
              emailValidated: Boolean(email),
              emailValidatedBy: email ? user.id : null,
            })
            .returning();
          await db
            .insert(schema.studentGuardians)
            .values({
              studentId: sid,
              guardianId: createdG.id,
              relationship: "Responsable",
              isPrimary: true,
            })
            .onConflictDoNothing();
        }
      }

      let linkStatus: string | null = null;
      if (email) {
        let [famUser] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
        if (!famUser) {
          [famUser] = await db
            .insert(schema.users)
            .values({
              email,
              name: responsibleName,
              role: "familia",
              status: "activo",
              createdBy: user.id,
            })
            .returning();
        } else {
          await db
            .update(schema.users)
            .set({ name: responsibleName, status: "activo" })
            .where(eq(schema.users.id, famUser.id));
        }

        linkStatus = "aprobado";
        for (const sid of studentIds) {
          // Revocar vínculos anteriores con otro correo para este estudiante si se corrigió el mail
          const prevLinks = await db
            .select()
            .from(schema.familyLinks)
            .where(eq(schema.familyLinks.studentId, sid));
          for (const pl of prevLinks) {
            if (pl.userId !== famUser.id && pl.status !== "revocado") {
              await db
                .update(schema.familyLinks)
                .set({ status: "revocado" })
                .where(eq(schema.familyLinks.id, pl.id));
            }
          }

          await db
            .insert(schema.familyLinks)
            .values({
              userId: famUser.id,
              studentId: sid,
              status: "aprobado",
              requestedBy: user.id,
              approvedBy: user.id,
              approvedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: [schema.familyLinks.userId, schema.familyLinks.studentId],
              set: {
                status: "aprobado",
                approvedBy: user.id,
                approvedAt: new Date(),
              },
            });
        }
      }

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "family.upsert_responsible",
        entity: "family_links",
        entityId: studentIds[0],
        after: { studentIds, responsibleName, email, linkStatus },
      });

      return NextResponse.json({ ok: true, status: linkStatus ?? "datos_guardados" }, { status: 201 });
    }

    // 2. Enviar comunicado
    if (body.kind === "announcement") {
      const { title, body: msgBody, targetType, targetRef } = body;
      if (!title || !msgBody || !targetType) {
        return NextResponse.json({ error: "title, body y targetType requeridos" }, { status: 400 });
      }
      if (user.role !== "conduccion" && targetType === "todas") {
        return NextResponse.json(
          { error: "Sólo Conducción puede enviar comunicados globales a todas las familias" },
          { status: 403 },
        );
      }
      if (user.role === "docente") {
        if (targetType !== "estudiante" || !targetRef?.studentId) {
          return NextResponse.json(
            { error: "Los docentes pueden enviar comunicados únicamente a la familia de un estudiante puntual." },
            { status: 403 },
          );
        }
        if (!(await canAccessStudent(user, String(targetRef.studentId)))) {
          return NextResponse.json(
            { error: "No puede enviar mensajes a familias de estudiantes que no pertenecen a sus cursos." },
            { status: 403 },
          );
        }
      }

      const [ann] = await db
        .insert(schema.announcements)
        .values({
          senderId: user.id,
          title,
          body: msgBody,
          targetType,
          targetRef: targetRef ?? null,
          kind: body.announcementKind ?? "comunicado",
        })
        .returning();

      let recipientLinks = await db
        .select({
          userId: schema.familyLinks.userId,
          studentId: schema.familyLinks.studentId,
          email: schema.users.email,
        })
        .from(schema.familyLinks)
        .innerJoin(schema.users, eq(schema.users.id, schema.familyLinks.userId))
        .where(eq(schema.familyLinks.status, "aprobado"));

      if (targetType === "familia" && targetRef?.userId) {
        recipientLinks = recipientLinks.filter((r) => r.userId === targetRef.userId);
      } else if (targetType === "estudiante" && targetRef?.studentId) {
        recipientLinks = recipientLinks.filter((r) => r.studentId === targetRef.studentId);
      } else if (targetType === "seccion" && targetRef?.sectionId) {
        const enr = await db
          .select({ studentId: schema.enrollments.studentId })
          .from(schema.enrollments)
          .where(and(eq(schema.enrollments.sectionId, targetRef.sectionId), eq(schema.enrollments.status, "activa")));
        const set = new Set(enr.map((e) => e.studentId));
        recipientLinks = recipientLinks.filter((r) => set.has(r.studentId));
      } else if (targetType === "turno" && targetRef?.shift) {
        const enr = await db
          .select({ studentId: schema.enrollments.studentId })
          .from(schema.enrollments)
          .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
          .where(and(eq(schema.sections.shift, targetRef.shift), eq(schema.enrollments.status, "activa")));
        const set = new Set(enr.map((e) => e.studentId));
        recipientLinks = recipientLinks.filter((r) => set.has(r.studentId));
      }

      const seenUsers = new Set<string>();
      for (const rec of recipientLinks) {
        if (seenUsers.has(rec.userId)) continue;
        seenUsers.add(rec.userId);
        const delivery = await notifyUser({
          userId: rec.userId,
          type: "comunicado",
          title,
          body: msgBody,
          link: "/comunicados",
          sendEmail: true,
          sendPush: true,
        });
        await db.insert(schema.announcementRecipients).values({
          announcementId: ann.id,
          userId: rec.userId,
          studentId: rec.studentId,
          email: rec.email,
          deliveryStatus: "entregado",
          emailStatus: delivery.emailStatus ?? null,
          pushStatus: delivery.pushStatus ?? null,
        });
      }

      // Si se envió a un estudiante puntual y su familia aún no completó la vinculación, conservar el registro por studentId
      if (targetType === "estudiante" && targetRef?.studentId && seenUsers.size === 0) {
        await db.insert(schema.announcementRecipients).values({
          announcementId: ann.id,
          userId: null,
          studentId: String(targetRef.studentId),
          deliveryStatus: "pendiente",
        });
      }

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "announcement.send",
        entity: "announcements",
        entityId: ann.id,
        after: { title, targetType, recipientsCount: seenUsers.size },
      });

      return NextResponse.json({ announcement: ann, recipientsCount: seenUsers.size }, { status: 201 });
    }

    return NextResponse.json({ error: "Operación no reconocida" }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "eoe", "familia"]);
    const body = await req.json();
    const db = await getDb();

    // Fase 2 Punto 9a: Confirmación obligatoria por única vez de los AIC de la E.E.S. N° 45
    if (user.role === "familia" && body.acceptAic === true) {
      const [dbUser] = await db
        .select({ preferences: schema.users.preferences })
        .from(schema.users)
        .where(eq(schema.users.id, user.id))
        .limit(1);

      const currentPrefs =
        dbUser && typeof dbUser.preferences === "object" && dbUser.preferences !== null
          ? (dbUser.preferences as Record<string, unknown>)
          : {};
      const acceptedAt = new Date().toISOString();
      const updatedPrefs = { ...currentPrefs, aicAcceptedAt: acceptedAt };

      await db
        .update(schema.users)
        .set({ preferences: updatedPrefs })
        .where(eq(schema.users.id, user.id));

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "family.accept_aic",
        entity: "users",
        entityId: user.id,
        after: { aicAcceptedAt: acceptedAt },
      });

      return NextResponse.json({ ok: true, aicAcceptedAt: acceptedAt });
    }

    if (user.role === "familia" && body.recipientId) {
      await db
        .update(schema.announcementRecipients)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(schema.announcementRecipients.id, body.recipientId),
            eq(schema.announcementRecipients.userId, user.id),
          ),
        );
      return NextResponse.json({ ok: true });
    }

    if (["conduccion", "preceptor", "eoe"].includes(user.role) && body.linkId) {
      const status = body.status as "aprobado" | "revocado";
      const [updated] = await db
        .update(schema.familyLinks)
        .set({ status, approvedBy: user.id, approvedAt: new Date() })
        .where(eq(schema.familyLinks.id, body.linkId))
        .returning();

      if (updated && status === "aprobado") {
        await db.update(schema.users).set({ status: "activo" }).where(eq(schema.users.id, updated.userId));
      }

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: `family.link.${status}`,
        entity: "family_links",
        entityId: body.linkId,
      });

      return NextResponse.json({ link: updated });
    }

    return NextResponse.json({ error: "Solicitud inválida" }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}
