import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, canAccessStudent } from "@/lib/rbac";
import { notifyEnrollmentMovement } from "@/lib/movement-notifications";
import { syncStudentEmailAndAccount, normalizeStudentEmail } from "@/lib/student-account";
import { recordAudit } from "@/lib/audit";
import { and, desc, eq, isNull } from "drizzle-orm";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Punto 2 y 11: Solo Conducción, Preceptores y EOE pueden abrir legajos digitales completos
    const user = await requireUser(["conduccion", "preceptor", "eoe"]);
    const { id } = await params;

    const db = await getDb();
    const [student] = await db.select().from(schema.students).where(eq(schema.students.id, id)).limit(1);
    if (!student) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

    // Si el estudiante está activo, validar alcance del preceptor; si está archivado (egresado/pase/desvinculación), permitir consulta histórica
    if (user.role === "preceptor" && student.status === "regular") {
      if (!(await canAccessStudent(user, id))) {
        return NextResponse.json({ error: "No tiene permiso para consultar este legajo activo de otra sección" }, { status: 403 });
      }
    }

    const enrollments = await db
      .select({
        id: schema.enrollments.id,
        status: schema.enrollments.status,
        condition: schema.enrollments.condition,
        outcome: schema.enrollments.outcome,
        year: schema.schoolYears.year,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        shift: schema.sections.shift,
        sectionId: schema.sections.id,
      })
      .from(schema.enrollments)
      .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.enrollments.schoolYearId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
      .where(eq(schema.enrollments.studentId, id))
      .orderBy(desc(schema.schoolYears.year));

    const movements = await db
      .select()
      .from(schema.enrollmentMovements)
      .where(eq(schema.enrollmentMovements.studentId, id))
      .orderBy(desc(schema.enrollmentMovements.date));

    const guardians = await db
      .select({
        id: schema.guardians.id,
        lastName: schema.guardians.lastName,
        firstName: schema.guardians.firstName,
        dni: schema.guardians.dni,
        phone: schema.guardians.phone,
        email: schema.guardians.email,
        emailValidated: schema.guardians.emailValidated,
        address: schema.guardians.address,
        relationship: schema.studentGuardians.relationship,
        isPrimary: schema.studentGuardians.isPrimary,
        authorizedPickup: schema.studentGuardians.authorizedPickup,
        emergencyContact: schema.studentGuardians.emergencyContact,
      })
      .from(schema.studentGuardians)
      .innerJoin(schema.guardians, eq(schema.guardians.id, schema.studentGuardians.guardianId))
      .where(eq(schema.studentGuardians.studentId, id));

    const legacyGrades = await db
      .select({
        id: schema.grades.id,
        numeric: schema.grades.numeric,
        conceptual: schema.grades.conceptual,
        assessment: schema.grades.assessment,
        observations: schema.grades.observations,
        periodName: schema.evaluationPeriods.name,
        periodKind: schema.evaluationPeriods.kind,
        subjectName: schema.subjects.name,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
      })
      .from(schema.grades)
      .innerJoin(schema.evaluationPeriods, eq(schema.evaluationPeriods.id, schema.grades.periodId))
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.grades.courseSubjectId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
      .where(eq(schema.grades.studentId, id))
      .orderBy(schema.evaluationPeriods.sortOrder);

    const annualRows = await db
      .select({
        id: schema.annualGrades.id,
        c1Prelim: schema.annualGrades.c1Prelim,
        c1Close: schema.annualGrades.c1Close,
        c2Prelim: schema.annualGrades.c2Prelim,
        c2Intensif1c: schema.annualGrades.c2Intensif1c,
        c2Close: schema.annualGrades.c2Close,
        intensifDic: schema.annualGrades.intensifDic,
        intensifFeb: schema.annualGrades.intensifFeb,
        finalGrade: schema.annualGrades.finalGrade,
        obsC1: schema.annualGrades.obsC1,
        obsC2: schema.annualGrades.obsC2,
        subjectName: schema.subjects.name,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
      })
      .from(schema.annualGrades)
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.annualGrades.courseSubjectId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
      .where(eq(schema.annualGrades.studentId, id));

    const expandedAnnualGrades = annualRows.flatMap((r) => {
      const items: {
        id: string;
        numeric: string | null;
        conceptual: string | null;
        assessment: string | null;
        observations: string | null;
        periodName: string;
        periodKind: string;
        subjectName: string;
        yearLevel: number;
        divisionLetter: string;
      }[] = [];
      if (r.c1Prelim || r.c1Close != null || r.obsC1) {
        items.push({
          id: `${r.id}-c1`,
          numeric: r.c1Close != null ? String(r.c1Close) : null,
          conceptual: r.c1Prelim,
          assessment: r.c1Prelim,
          observations: r.obsC1,
          periodName: "1° Cuatrimestre",
          periodKind: "cuatrimestre",
          subjectName: r.subjectName,
          yearLevel: r.yearLevel,
          divisionLetter: r.divisionLetter,
        });
      }
      if (r.c2Prelim || r.c2Close != null || r.c2Intensif1c || r.obsC2) {
        items.push({
          id: `${r.id}-c2`,
          numeric: r.c2Close != null ? String(r.c2Close) : null,
          conceptual: r.c2Prelim ?? r.c2Intensif1c,
          assessment: r.c2Intensif1c ? `Int. 1°C: ${r.c2Intensif1c}` : r.c2Prelim,
          observations: r.obsC2,
          periodName: "2° Cuatrimestre",
          periodKind: "cuatrimestre",
          subjectName: r.subjectName,
          yearLevel: r.yearLevel,
          divisionLetter: r.divisionLetter,
        });
      }
      if (r.intensifDic || r.intensifFeb || r.finalGrade != null) {
        items.push({
          id: `${r.id}-final`,
          numeric: r.finalGrade != null ? String(r.finalGrade) : null,
          conceptual: r.intensifFeb ? `Feb: ${r.intensifFeb}` : r.intensifDic ? `Dic: ${r.intensifDic}` : null,
          assessment: null,
          observations: [r.intensifDic ? `Dic: ${r.intensifDic}` : null, r.intensifFeb ? `Feb: ${r.intensifFeb}` : null]
            .filter(Boolean)
            .join(" · ") || null,
          periodName: "Cierre Anual / Intensificación",
          periodKind: "final",
          subjectName: r.subjectName,
          yearLevel: r.yearLevel,
          divisionLetter: r.divisionLetter,
        });
      }
      return items;
    });

    const grades = [...expandedAnnualGrades, ...legacyGrades];

    const outcomes = await db
      .select({
        id: schema.subjectOutcomes.id,
        subjectName: schema.subjects.name,
        yearLevel: schema.subjects.yearLevel,
        status: schema.subjectOutcomes.status,
        finalGrade: schema.subjectOutcomes.finalGrade,
        accreditedAt: schema.subjectOutcomes.accreditedAt,
        schoolYear: schema.schoolYears.year,
      })
      .from(schema.subjectOutcomes)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.subjectOutcomes.subjectId))
      .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.subjectOutcomes.schoolYearId))
      .where(eq(schema.subjectOutcomes.studentId, id));

    const attendance = await db
      .select()
      .from(schema.attendanceInstitutional)
      .where(eq(schema.attendanceInstitutional.studentId, id))
      .orderBy(desc(schema.attendanceInstitutional.date))
      .limit(90);

    // Intervenciones EOE: CONFIDENCIAL — sólo EOE y Conducción, con auditoría de lectura
    let interventions: unknown[] = [];
    if (user.role === "eoe" || user.role === "conduccion") {
      interventions = await db
        .select()
        .from(schema.interventions)
        .where(eq(schema.interventions.studentId, id))
        .orderBy(desc(schema.interventions.date));
      if (interventions.length > 0) {
        await recordAudit({
          userId: user.id,
          userEmail: user.email,
          role: user.role,
          action: "eoe.read_interventions",
          entity: "interventions",
          entityId: id,
          sensitive: true,
        });
      }
    }

    const inclusionDocuments = await db
      .select({
        id: schema.studentInclusionDocuments.id,
        title: schema.studentInclusionDocuments.title,
        filename: schema.studentInclusionDocuments.filename,
        createdAt: schema.studentInclusionDocuments.createdAt,
      })
      .from(schema.studentInclusionDocuments)
      .where(
        and(
          eq(schema.studentInclusionDocuments.studentId, id),
          isNull(schema.studentInclusionDocuments.deletedAt),
        ),
      )
      .orderBy(desc(schema.studentInclusionDocuments.createdAt));

    return NextResponse.json({
      student,
      enrollments,
      movements,
      guardians,
      inclusionDocuments,
      grades,
      outcomes,
      attendance,
      interventions,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(["conduccion", "preceptor"]);
    const { id } = await params;
    const body = await req.json();
    const db = await getDb();

    const [before] = await db.select().from(schema.students).where(eq(schema.students.id, id)).limit(1);
    if (!before) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

    // Fase 17 Módulo 3: Control de "Actualización de datos" editable por Preceptor y Conducción (permanente en el legajo)
    if (body.kind === "update_student_email") {
      if (user.role !== "conduccion" && user.role !== "preceptor") {
        return NextResponse.json({ error: "Solo Conducción y Preceptoría pueden editar el correo del legajo." }, { status: 403 });
      }
      const rawMail = String(body.email ?? "").trim();
      if (rawMail && !normalizeStudentEmail(rawMail)) {
        return NextResponse.json({ error: "Formato de correo electrónico inválido." }, { status: 400 });
      }
      const synced = await syncStudentEmailAndAccount({
        studentId: id,
        email: rawMail || null,
        fullName: `${before.lastName}, ${before.firstName}`,
        dni: before.dni,
      });

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "student.email_update",
        entity: "students",
        entityId: id,
        before: { email: before.email },
        after: { email: synced.email },
      });

      return NextResponse.json({ ok: true, email: synced.email });
    }

    if (body.kind === "toggle_data_updated" || (typeof body.dataUpdated === "boolean" && !body.movementType && body.lastName === undefined)) {
      const nextVal = Boolean(body.dataUpdated);
      const [updatedStu] = await db
        .update(schema.students)
        .set({
          dataUpdated: nextVal,
          dataUpdatedAt: nextVal ? new Date() : null,
          dataUpdatedBy: nextVal ? user.id : null,
          updatedAt: new Date(),
        })
        .where(eq(schema.students.id, id))
        .returning();

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "student.data_updated_toggle",
        entity: "students",
        entityId: id,
        before: { dataUpdated: before.dataUpdated },
        after: { dataUpdated: nextVal },
      });

      return NextResponse.json({ ok: true, student: updatedStu });
    }

    // Movimiento institucional (cambio de sección, pase, baja, egreso, reincorporación) con calendario exacto y escuela origen/destino
    if (body.movementType) {
      const movementDate =
        body.movementDate && /^\d{4}-\d{2}-\d{2}$/.test(String(body.movementDate))
          ? String(body.movementDate)
          : new Date().toISOString().slice(0, 10);
      const today = movementDate;
      const cleanOtherSchool = body.otherSchool ? String(body.otherSchool).trim() : null;
      const [activeCycle] = await db
        .select()
        .from(schema.schoolYears)
        .where(eq(schema.schoolYears.status, "activo"))
        .limit(1);

      const [curEnr] = activeCycle
        ? await db
            .select()
            .from(schema.enrollments)
            .where(and(eq(schema.enrollments.studentId, id), eq(schema.enrollments.schoolYearId, activeCycle.id)))
            .limit(1)
        : [];

      const effectiveFromSectionId = body.fromSectionId ?? curEnr?.sectionId ?? null;

      if (body.movementType === "cambio_seccion" && body.toSectionId && curEnr) {
        await db
          .update(schema.enrollments)
          .set({ sectionId: body.toSectionId })
          .where(eq(schema.enrollments.id, curEnr.id));
      } else if (
        body.movementType === "pase" ||
        body.movementType === "baja" ||
        body.movementType === "desvinculacion" ||
        body.movementType === "egreso"
      ) {
        const newStatus =
          body.movementType === "egreso"
            ? "egresado"
            : body.movementType === "pase"
              ? "pase"
              : "desvinculacion";
        await db
          .update(schema.students)
          .set({
            status: newStatus,
            exitDate: movementDate,
            destinationSchool: cleanOtherSchool ?? before.destinationSchool,
            updatedAt: new Date(),
          })
          .where(eq(schema.students.id, id));
        if (curEnr) {
          await db
            .update(schema.enrollments)
            .set({
              status:
                body.movementType === "egreso"
                  ? "finalizada"
                  : body.movementType === "pase"
                    ? "pase"
                    : "baja",
              outcome: body.movementType === "egreso" ? "egresa" : curEnr.outcome,
              endDate: movementDate,
            })
            .where(eq(schema.enrollments.id, curEnr.id));
        }
      } else if (body.movementType === "reincorporacion") {
        await db
          .update(schema.students)
          .set({
            status: "regular",
            entryDate: movementDate,
            originSchool: cleanOtherSchool ?? before.originSchool,
            exitDate: null,
            deletedAt: null,
            deletedBy: null,
            deleteReason: null,
            updatedAt: new Date(),
          })
          .where(eq(schema.students.id, id));
        if (curEnr) {
          await db
            .update(schema.enrollments)
            .set({
              status: "activa",
              sectionId: body.toSectionId ?? curEnr.sectionId,
              startDate: movementDate,
              endDate: null,
            })
            .where(eq(schema.enrollments.id, curEnr.id));
        } else if (activeCycle && body.toSectionId) {
          await db.insert(schema.enrollments).values({
            studentId: id,
            schoolYearId: activeCycle.id,
            sectionId: body.toSectionId,
            status: "activa",
            startDate: movementDate,
          });
        }
      }

      await db.insert(schema.enrollmentMovements).values({
        studentId: id,
        schoolYearId: activeCycle?.id ?? null,
        type: body.movementType,
        fromSectionId: effectiveFromSectionId,
        toSectionId: body.toSectionId ?? null,
        date: today,
        reason: body.reason ?? null,
        otherSchool: cleanOtherSchool,
        userId: user.id,
      });

      await notifyEnrollmentMovement({
        movementType: body.movementType,
        studentName: `${before.lastName}, ${before.firstName}`,
        dni: before.dni,
        legajo: before.legajo,
        fromSectionId: effectiveFromSectionId,
        toSectionId: body.toSectionId ?? null,
        date: today,
        reason: body.reason ?? null,
        otherSchool: cleanOtherSchool,
      });

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: `student.movement.${body.movementType}`,
        entity: "students",
        entityId: id,
        before: { status: before.status, sectionId: curEnr?.sectionId },
        after: body,
      });

      return NextResponse.json({ ok: true });
    }

    if (user.role !== "conduccion") {
      return NextResponse.json(
        { error: "La edición de datos base del legajo está reservada a Conducción." },
        { status: 403 },
      );
    }

    // Edición de datos personales
    const [after] = await db
      .update(schema.students)
      .set({
        lastName: body.lastName ? String(body.lastName).trim().toUpperCase() : before.lastName,
        firstName: body.firstName ? String(body.firstName).trim().toUpperCase() : before.firstName,
        birthDate: body.birthDate !== undefined ? body.birthDate || null : before.birthDate,
        nationality: body.nationality !== undefined ? body.nationality : before.nationality,
        address: body.address !== undefined ? body.address : before.address,
        locality: body.locality !== undefined ? body.locality : before.locality,
        phone: body.phone !== undefined ? body.phone : before.phone,
        mobile: body.mobile !== undefined ? body.mobile : before.mobile,
        email: body.email !== undefined ? body.email || null : before.email,
        academicNotes: body.academicNotes !== undefined ? body.academicNotes : before.academicNotes,
        updatedAt: new Date(),
      })
      .where(eq(schema.students.id, id))
      .returning();

    if (body.email !== undefined) {
      await syncStudentEmailAndAccount({
        studentId: id,
        email: body.email || null,
        fullName: `${after.lastName}, ${after.firstName}`,
        dni: after.dni,
      });
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "student.update",
      entity: "students",
      entityId: id,
      before,
      after,
    });

    return NextResponse.json({ student: after });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * Eliminación controlada de estudiante (conserva trazabilidad histórica y auditoría,
 * marca deletedAt + estado 'eliminado' y cierra inscripción activa).
 */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(["conduccion"]);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const reason = String(body.reason ?? "Baja / eliminación solicitada por Conducción").trim();

    const db = await getDb();
    const [before] = await db.select().from(schema.students).where(eq(schema.students.id, id)).limit(1);
    if (!before) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

    const today = new Date().toISOString().slice(0, 10);
    const [activeEnrBeforeDelete] = await db
      .select()
      .from(schema.enrollments)
      .where(and(eq(schema.enrollments.studentId, id), eq(schema.enrollments.status, "activa")))
      .limit(1);

    await db
      .update(schema.students)
      .set({
        status: "eliminado",
        deletedAt: new Date(),
        deletedBy: user.id,
        deleteReason: reason,
        updatedAt: new Date(),
      })
      .where(eq(schema.students.id, id));

    await db
      .update(schema.enrollments)
      .set({ status: "baja", endDate: today })
      .where(and(eq(schema.enrollments.studentId, id), eq(schema.enrollments.status, "activa")));

    await db.insert(schema.enrollmentMovements).values({
      studentId: id,
      schoolYearId: activeEnrBeforeDelete?.schoolYearId ?? null,
      fromSectionId: activeEnrBeforeDelete?.sectionId ?? null,
      type: "eliminacion",
      date: today,
      reason,
      userId: user.id,
    });

    await notifyEnrollmentMovement({
      movementType: "eliminacion",
      studentName: `${before.lastName}, ${before.firstName}`,
      dni: before.dni,
      legajo: before.legajo,
      fromSectionId: activeEnrBeforeDelete?.sectionId ?? null,
      date: today,
      reason,
    });

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "student.delete",
      entity: "students",
      entityId: id,
      before: { legajo: before.legajo, dni: before.dni, status: before.status },
      after: { status: "eliminado", reason },
    });

    return NextResponse.json({ ok: true, id, status: "eliminado" });
  } catch (err) {
    return handleApiError(err);
  }
}
