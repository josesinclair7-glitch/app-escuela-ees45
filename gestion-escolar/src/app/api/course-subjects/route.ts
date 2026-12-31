import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, getAccessibleSectionIds } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { and, asc, desc, eq } from "drizzle-orm";

export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "docente", "eoe"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const sectionId = searchParams.get("sectionId");
    const yearParam = searchParams.get("year");

    const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const targetCycle =
      (yearParam ? cycles.find((c) => c.year === Number(yearParam)) : cycles.find((c) => c.status === "activo")) ??
      cycles[0];
    if (!targetCycle) return NextResponse.json({ items: [], staff: [], sections: [] });

    const allSections = await db
      .select()
      .from(schema.sections)
      .where(eq(schema.sections.schoolYearId, targetCycle.id))
      .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber));

    const allowedSec = await getAccessibleSectionIds(user);
    const visibleSections =
      allowedSec === null ? allSections : allSections.filter((s) => allowedSec.includes(s.id));

    const rows = await db
      .select({
        courseSubjectId: schema.courseSubjects.id,
        sectionId: schema.courseSubjects.sectionId,
        subjectId: schema.subjects.id,
        subjectName: schema.subjects.name,
        subjectCode: schema.subjects.code,
        weeklyModules: schema.courseSubjects.weeklyModules,
        enabled: schema.courseSubjects.enabled,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        shift: schema.sections.shift,
        assignmentId: schema.teachingAssignments.id,
        staffId: schema.teachingAssignments.staffId,
        hasSubstitute: schema.teachingAssignments.hasSubstitute,
        substituteStaffId: schema.teachingAssignments.substituteStaffId,
        revista: schema.teachingAssignments.revista,
        schedule: schema.teachingAssignments.schedule,
        teacherLastName: schema.staff.lastName,
        teacherFirstName: schema.staff.firstName,
      })
      .from(schema.courseSubjects)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
      .leftJoin(
        schema.teachingAssignments,
        and(
          eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id),
          eq(schema.teachingAssignments.active, true),
        ),
      )
      .leftJoin(schema.staff, eq(schema.staff.id, schema.teachingAssignments.staffId))
      .where(
        and(
          eq(schema.courseSubjects.schoolYearId, targetCycle.id),
          sectionId ? eq(schema.courseSubjects.sectionId, sectionId) : undefined,
        ),
      )
      .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber), asc(schema.subjects.name));

    const allStaffRows = await db
      .select()
      .from(schema.staff)
      .orderBy(asc(schema.staff.lastName), asc(schema.staff.firstName));
    const staffById = new Map(allStaffRows.map((s) => [s.id, s]));

    const visibleSet = new Set(visibleSections.map((s) => s.id));
    const filteredRows = rows
      .filter((r) => visibleSet.has(r.sectionId))
      .map((r) => {
        const sub = r.hasSubstitute && r.substituteStaffId ? staffById.get(r.substituteStaffId) : null;
        return {
          ...r,
          substituteLastName: sub?.lastName ?? null,
          substituteFirstName: sub?.firstName ?? null,
          substituteEmail: sub?.email ?? null,
        };
      });

    const staffList = user.role === "conduccion" || user.role === "preceptor" ? allStaffRows : [];

    return NextResponse.json({
      activeCycle: targetCycle,
      sections: visibleSections,
      items: filteredRows,
      staff: staffList,
      canEdit: user.role === "conduccion",
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PATCH /api/course-subjects — Solo Conducción:
 *  - Cambiar qué docente titular corresponde a cada materia y/o actualizar sus días y horarios.
 *  - Fase 3 Punto 4b: Indicar si el docente titular tiene suplente, registrar los datos del docente suplente,
 *    generar automáticamente su nuevo Legajo Docente y habilitarle el acceso a la app.
 */
export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const {
      courseSubjectId,
      assignmentId,
      staffId,
      newStaffLastName,
      newStaffFirstName,
      revista,
      schedule,
      hasSubstitute,
      substituteStaffId,
      newSubstitute,
      disableTitularEdit,
    } = body as {
      courseSubjectId: string;
      assignmentId?: string | null;
      staffId?: string | null;
      newStaffLastName?: string;
      newStaffFirstName?: string;
      revista?: string | null;
      schedule?: { dia: string; horario: string; turno?: string }[];
      hasSubstitute?: boolean;
      substituteStaffId?: string | null;
      disableTitularEdit?: boolean;
      newSubstitute?: {
        lastName?: string;
        firstName?: string;
        dni?: string;
        cuil?: string;
        birthDate?: string;
        email?: string;
        phone?: string;
      } | null;
    };

    if (!courseSubjectId) {
      return NextResponse.json({ error: "courseSubjectId requerido" }, { status: 400 });
    }

    const db = await getDb();
    let finalStaffId = staffId || null;

    if (!finalStaffId && newStaffLastName?.trim()) {
      const [createdStaff] = await db
        .insert(schema.staff)
        .values({
          lastName: newStaffLastName.trim().toUpperCase(),
          firstName: (newStaffFirstName ?? "").trim(),
          position: "DOCENTE",
          revista: revista ?? "TITULAR",
          source: "manual",
        })
        .returning();
      finalStaffId = createdStaff.id;
    }

    if (!finalStaffId) {
      return NextResponse.json({ error: "Debe seleccionar o crear un docente titular" }, { status: 400 });
    }

    // Gestión de Suplente: creación automática de Legajo Docente + habilitación de cuenta @abc.gob.ar en la app
    let finalHasSubstitute = Boolean(hasSubstitute);
    let finalSubstituteStaffId: string | null = finalHasSubstitute ? (substituteStaffId || null) : null;
    let createdSubstituteAccount = false;

    if (finalHasSubstitute && !finalSubstituteStaffId && newSubstitute?.lastName?.trim()) {
      const subEmail = newSubstitute.email ? newSubstitute.email.trim().toLowerCase() : null;
      if (subEmail && !subEmail.endsWith("@abc.gob.ar")) {
        return NextResponse.json(
          { error: "El correo del docente suplente debe pertenecer al dominio @abc.gob.ar" },
          { status: 400 },
        );
      }

      const subLast = newSubstitute.lastName.trim().toUpperCase();
      const subFirst = (newSubstitute.firstName ?? "").trim();

      const [createdSub] = await db
        .insert(schema.staff)
        .values({
          lastName: subLast,
          firstName: subFirst,
          dni: newSubstitute.dni?.trim() || null,
          cuil: newSubstitute.cuil?.trim() || null,
          birthDate: newSubstitute.birthDate?.trim() || null,
          email: subEmail,
          phone: newSubstitute.phone?.trim() || null,
          position: "DOCENTE",
          revista: "SUPLENTE",
          canEditApp: true,
          source: "manual",
        })
        .returning();

      finalSubstituteStaffId = createdSub.id;

      if (subEmail) {
        const [exUser] = await db
          .select()
          .from(schema.users)
          .where(eq(schema.users.email, subEmail))
          .limit(1);

        if (exUser) {
          await db
            .update(schema.users)
            .set({
              name: `${subLast}${subFirst ? `, ${subFirst}` : ""}`,
              staffId: createdSub.id,
              status: "activo",
            })
            .where(eq(schema.users.id, exUser.id));
        } else {
          await db.insert(schema.users).values({
            email: subEmail,
            name: `${subLast}${subFirst ? `, ${subFirst}` : ""}`,
            role: "docente",
            status: "activo",
            staffId: createdSub.id,
            createdBy: user.id,
          });
        }
        createdSubstituteAccount = true;
      }

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "teacher_legajo.create_substitute_auto",
        entity: "staff",
        entityId: createdSub.id,
        after: { ...createdSub, createdSubstituteAccount },
      });
    }

    if (finalHasSubstitute && !finalSubstituteStaffId) {
      return NextResponse.json(
        { error: "Indique el docente suplente del padrón o complete el apellido del nuevo suplente" },
        { status: 400 },
      );
    }

    // Si Conducción indicó pausar la edición del titular por licencia al asignar suplente
    if (finalHasSubstitute && disableTitularEdit === true && finalStaffId !== finalSubstituteStaffId) {
      await db
        .update(schema.staff)
        .set({ canEditApp: false })
        .where(eq(schema.staff.id, finalStaffId));
    }

    if (assignmentId) {
      const [before] = await db
        .select()
        .from(schema.teachingAssignments)
        .where(eq(schema.teachingAssignments.id, assignmentId))
        .limit(1);

      const [after] = await db
        .update(schema.teachingAssignments)
        .set({
          staffId: finalStaffId,
          hasSubstitute: finalHasSubstitute,
          substituteStaffId: finalSubstituteStaffId,
          revista: revista !== undefined ? revista : before?.revista ?? null,
          schedule: schedule !== undefined ? schedule : (before?.schedule as any) ?? [],
        })
        .where(eq(schema.teachingAssignments.id, assignmentId))
        .returning();

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "course_subject.assign_teacher_or_substitute",
        entity: "teaching_assignments",
        entityId: assignmentId,
        before,
        after,
      });

      return NextResponse.json({
        ok: true,
        assignment: after,
        substituteStaffId: finalSubstituteStaffId,
        createdSubstituteAccount,
      });
    }

    await db
      .update(schema.teachingAssignments)
      .set({ active: false })
      .where(eq(schema.teachingAssignments.courseSubjectId, courseSubjectId));

    const [created] = await db
      .insert(schema.teachingAssignments)
      .values({
        courseSubjectId,
        staffId: finalStaffId,
        hasSubstitute: finalHasSubstitute,
        substituteStaffId: finalSubstituteStaffId,
        revista: revista ?? "PROVISIONAL",
        schedule: schedule ?? [],
        source: "manual",
        active: true,
      })
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "course_subject.create_assignment",
      entity: "teaching_assignments",
      entityId: created.id,
      after: created,
    });

    return NextResponse.json({
      ok: true,
      assignment: created,
      substituteStaffId: finalSubstituteStaffId,
      createdSubstituteAccount,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
