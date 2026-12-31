import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { notifyUser } from "@/lib/notifications";
import { syncDesvinculadoFromAttendance } from "@/lib/ppi-desvinculado";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "eoe", "preceptor"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const yearParam = searchParams.get("year");

    const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const activeCycle =
      (yearParam ? cycles.find((c) => c.year === Number(yearParam)) : cycles.find((c) => c.status === "activo")) ??
      cycles[0];
    const isHistoricalReadOnly = activeCycle?.status === "cerrado";

    // Fase 2 Punto 6a + Fase 6 Módulo 3: Base de datos de Alertas de Ausentismo + teléfonos de contacto familiar
    const activeStudents = activeCycle
      ? await db
          .select({
            studentId: schema.students.id,
            legajo: schema.students.legajo,
            dni: schema.students.dni,
            lastName: schema.students.lastName,
            firstName: schema.students.firstName,
            phone: schema.students.phone,
            address: schema.students.address,
            locality: schema.students.locality,
            birthDate: schema.students.birthDate,
            hasInclusionProject: schema.students.hasInclusionProject,
            inclusionNotes: schema.students.inclusionNotes,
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
              isNull(schema.students.deletedAt),
            ),
          )
      : [];

    const activeStudentIds = activeStudents.map((s) => s.studentId);
    const guardianLinks = activeStudentIds.length
      ? await db
          .select({
            studentId: schema.studentGuardians.studentId,
            relationship: schema.studentGuardians.relationship,
            isPrimary: schema.studentGuardians.isPrimary,
            lastName: schema.guardians.lastName,
            firstName: schema.guardians.firstName,
            phone: schema.guardians.phone,
            email: schema.guardians.email,
          })
          .from(schema.studentGuardians)
          .innerJoin(schema.guardians, eq(schema.guardians.id, schema.studentGuardians.guardianId))
          .where(inArray(schema.studentGuardians.studentId, activeStudentIds))
      : [];

    const guardiansByStu = new Map<
      string,
      { name: string; relationship: string; phone: string | null; email: string | null; isPrimary: boolean }[]
    >();
    for (const g of guardianLinks) {
      const list = guardiansByStu.get(g.studentId) ?? [];
      list.push({
        name: [g.lastName, g.firstName].filter(Boolean).join(", "),
        relationship: g.relationship ?? "Responsable",
        phone: g.phone ?? null,
        email: g.email ?? null,
        isPrimary: Boolean(g.isPrimary),
      });
      guardiansByStu.set(g.studentId, list);
    }

    const todayIso = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Argentina/Buenos_Aires",
    }).format(new Date());

    const [allAtt, efSubjectRows] = activeCycle
      ? await Promise.all([
          db
            .select({
              studentId: schema.attendanceInstitutional.studentId,
              date: schema.attendanceInstitutional.date,
              status: schema.attendanceInstitutional.status,
              justified: schema.attendanceInstitutional.justified,
              observations: schema.attendanceInstitutional.observations,
            })
            .from(schema.attendanceInstitutional)
            .where(eq(schema.attendanceInstitutional.schoolYearId, activeCycle.id))
            .orderBy(asc(schema.attendanceInstitutional.date)),
          db
            .select({
              studentId: schema.attendanceSubject.studentId,
              date: schema.subjectClasses.date,
              subjectName: schema.subjects.name,
              subjectCode: schema.subjects.code,
            })
            .from(schema.attendanceSubject)
            .innerJoin(schema.subjectClasses, eq(schema.subjectClasses.id, schema.attendanceSubject.classId))
            .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.subjectClasses.courseSubjectId))
            .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
            .where(
              and(
                eq(schema.courseSubjects.schoolYearId, activeCycle.id),
                eq(schema.attendanceSubject.status, "ausente"),
              ),
            ),
        ])
      : [[], []];

    const efCountByStu = new Map<string, number>();
    for (const ef of efSubjectRows) {
      const normName = String(ef.subjectName ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase();
      if (!normName.includes("EDUCACION FISICA") && String(ef.subjectCode ?? "").toUpperCase() !== "EFC") {
        continue;
      }
      if (!isHistoricalReadOnly && ef.date > todayIso) continue;
      efCountByStu.set(ef.studentId, (efCountByStu.get(ef.studentId) ?? 0) + 0.5);
    }

    const attByStu = new Map<
      string,
      { date: string; status: string; justified: boolean; observations: string | null }[]
    >();
    for (const r of allAtt) {
      if (!isHistoricalReadOnly && r.date > todayIso) continue;
      const arr = attByStu.get(r.studentId) ?? [];
      arr.push(r);
      attByStu.set(r.studentId, arr);
    }

    const desvinculadoMap =
      activeCycle && !isHistoricalReadOnly
        ? await syncDesvinculadoFromAttendance(activeCycle.id)
        : new Map();

    const absenteeismDatabase = activeStudents.map((st) => {
      const recs = attByStu.get(st.studentId) ?? [];
      let accumulated = efCountByStu.get(st.studentId) ?? 0;
      let absentDays = 0;
      let currentConsecutive = 0;
      let maxConsecutive = 0;
      let lastAbsentDate: string | null = null;

      for (const r of recs) {
        if (r.status === "suspension") {
          continue;
        }
        if (r.status === "ausente") {
          accumulated += 1;
          absentDays += 1;
          currentConsecutive += 1;
          if (currentConsecutive > maxConsecutive) maxConsecutive = currentConsecutive;
          lastAbsentDate = r.date;
        } else if (r.status === "contraturno") {
          accumulated += 0.5;
        } else {
          if (r.status === "retiro_anticipado") accumulated += 0.5;
          else if (r.status === "tarde") accumulated += 0.25;
          currentConsecutive = 0;
        }
      }

      const gList = guardiansByStu.get(st.studentId) ?? [];
      const primaryGuardian = gList.find((g) => g.isPrimary) ?? gList[0] ?? null;
      const contactPhone = primaryGuardian?.phone || st.phone || null;

      const desv = desvinculadoMap.get(st.studentId);
      const effConsecutive = desv ? desv.consecutiveDays : currentConsecutive;
      const effMaxConsecutive = desv ? desv.maxConsecutiveDays : maxConsecutive;

      return {
        studentId: st.studentId,
        legajo: st.legajo,
        dni: st.dni,
        lastName: st.lastName,
        firstName: st.firstName,
        phone: st.phone,
        address: st.address,
        locality: st.locality,
        birthDate: st.birthDate,
        contactPhone,
        guardians: gList,
        sectionId: st.sectionId,
        courseLabel: `${st.yearLevel}° ${st.divisionLetter}`,
        shift: st.shift,
        accumulatedAbsences: Number(accumulated.toFixed(2)),
        absentDays,
        consecutiveDays: effConsecutive,
        maxConsecutiveDays: effMaxConsecutive,
        lastAbsentDate,
        hasInclusionProject: st.hasInclusionProject,
        inclusionNotes: st.inclusionNotes,
        ppiClassification: desv?.classification ?? "NINGUNO",
        isDesvinculado: desv?.classification === "Desvinculado",
      };
    });

    const alertsList = await db
      .select({
        id: schema.alerts.id,
        studentId: schema.alerts.studentId,
        type: schema.alerts.type,
        severity: schema.alerts.severity,
        status: schema.alerts.status,
        details: schema.alerts.details,
        createdAt: schema.alerts.createdAt,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
      })
      .from(schema.alerts)
      .innerJoin(schema.students, eq(schema.students.id, schema.alerts.studentId))
      .orderBy(desc(schema.alerts.createdAt))
      .limit(100);

    const referralsList = await db
      .select({
        id: schema.referrals.id,
        studentId: schema.referrals.studentId,
        date: schema.referrals.date,
        reason: schema.referrals.reason,
        description: schema.referrals.description,
        priority: schema.referrals.priority,
        status: schema.referrals.status,
        eoeResponse: schema.referrals.eoeResponse,
        respondedAt: schema.referrals.respondedAt,
        createdBy: schema.referrals.createdBy,
        createdByName: schema.users.name,
        assignedTo: schema.referrals.assignedTo,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
      })
      .from(schema.referrals)
      .innerJoin(schema.students, eq(schema.students.id, schema.referrals.studentId))
      .leftJoin(schema.users, eq(schema.users.id, schema.referrals.createdBy))
      .orderBy(desc(schema.referrals.createdAt))
      .limit(100);

    // Documentos de Proyectos de Inclusión
    const inclusionDocuments = await db
      .select({
        id: schema.studentInclusionDocuments.id,
        studentId: schema.studentInclusionDocuments.studentId,
        title: schema.studentInclusionDocuments.title,
        description: schema.studentInclusionDocuments.description,
        filename: schema.studentInclusionDocuments.filename,
        size: schema.studentInclusionDocuments.size,
        createdAt: schema.studentInclusionDocuments.createdAt,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        legajo: schema.students.legajo,
      })
      .from(schema.studentInclusionDocuments)
      .innerJoin(schema.students, eq(schema.students.id, schema.studentInclusionDocuments.studentId))
      .where(isNull(schema.studentInclusionDocuments.deletedAt))
      .orderBy(desc(schema.studentInclusionDocuments.createdAt));

    // Intervenciones confidenciales: ESTRICTAMENTE sólo EOE y Conducción
    let interventionsList: unknown[] = [];
    if (user.role === "eoe" || user.role === "conduccion") {
      interventionsList = await db
        .select({
          id: schema.interventions.id,
          studentId: schema.interventions.studentId,
          referralId: schema.interventions.referralId,
          date: schema.interventions.date,
          type: schema.interventions.type,
          description: schema.interventions.description,
          agreements: schema.interventions.agreements,
          strategies: schema.interventions.strategies,
          followUp: schema.interventions.followUp,
          result: schema.interventions.result,
          status: schema.interventions.status,
          legajo: schema.students.legajo,
          lastName: schema.students.lastName,
          firstName: schema.students.firstName,
        })
        .from(schema.interventions)
        .innerJoin(schema.students, eq(schema.students.id, schema.interventions.studentId))
        .orderBy(desc(schema.interventions.date))
        .limit(100);

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "eoe.panel_read_interventions",
        entity: "interventions",
        sensitive: true,
      });
    }

    return NextResponse.json({
      role: user.role,
      selectedYear: activeCycle?.year ?? 2026,
      isHistoricalReadOnly,
      availableCycles: cycles.map((c) => ({ year: c.year, status: c.status })),
      absenteeismDatabase,
      attendanceByStudent: Object.fromEntries(attByStu),
      alerts: alertsList,
      referrals: referralsList,
      inclusionDocuments,
      interventions: interventionsList,
      canReadConfidential: user.role === "eoe" || user.role === "conduccion",
      canClearDesvinculado: user.role === "eoe",
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion", "eoe", "preceptor"]);
    const body = await req.json();
    const db = await getDb();

    if (body.kind === "clear_desvinculado") {
      if (user.role !== "eoe") {
        return NextResponse.json(
          { error: "Únicamente el rol EOE puede quitar manualmente el estado Desvinculado." },
          { status: 403 },
        );
      }
      const studentId = String(body.studentId ?? "").trim();
      if (!studentId) return NextResponse.json({ error: "studentId requerido" }, { status: 400 });

      const now = new Date();
      const [existing] = await db
        .select()
        .from(schema.studentPpiProfiles)
        .where(eq(schema.studentPpiProfiles.studentId, studentId))
        .limit(1);

      if (existing) {
        await db
          .update(schema.studentPpiProfiles)
          .set({
            classification: "NINGUNO",
            autoDesvinculado: false,
            desvinculadoClearedAt: now,
            desvinculadoClearedBy: user.id,
            updatedBy: user.id,
            updatedAt: now,
          })
          .where(eq(schema.studentPpiProfiles.id, existing.id));
      } else {
        await db.insert(schema.studentPpiProfiles).values({
          studentId,
          classification: "NINGUNO",
          autoDesvinculado: false,
          desvinculadoClearedAt: now,
          desvinculadoClearedBy: user.id,
          updatedBy: user.id,
        });
      }

      await db
        .update(schema.students)
        .set({ hasInclusionProject: false, updatedAt: now })
        .where(eq(schema.students.id, studentId));

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "ppi_desvinculado.clear",
        entity: "student_ppi_profiles",
        entityId: studentId,
        after: { classification: "NINGUNO", desvinculadoClearedAt: now.toISOString() },
      });

      return NextResponse.json({ ok: true });
    }

    if (body.kind === "intervention") {
      if (user.role !== "eoe" && user.role !== "conduccion") {
        return NextResponse.json(
          { error: "Sólo el EOE o Conducción pueden registrar intervenciones confidenciales" },
          { status: 403 },
        );
      }
      const [created] = await db
        .insert(schema.interventions)
        .values({
          studentId: body.studentId,
          referralId: body.referralId || null,
          date: body.date ?? new Date().toISOString().slice(0, 10),
          professionalId: user.id,
          type: body.type ?? "entrevista",
          description: body.description,
          agreements: body.agreements ?? null,
          strategies: body.strategies ?? null,
          followUp: body.followUp ?? null,
          result: body.result ?? null,
          status: body.status ?? "en_seguimiento",
        })
        .returning();

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "eoe.intervention.create",
        entity: "interventions",
        entityId: created.id,
        sensitive: true,
        after: { studentId: created.studentId, type: created.type },
      });

      return NextResponse.json({ intervention: created }, { status: 201 });
    }

    // Crear derivación (Preceptores envían al EOE)
    const [created] = await db
      .insert(schema.referrals)
      .values({
        studentId: body.studentId,
        sectionId: body.sectionId || null,
        date: body.date ?? new Date().toISOString().slice(0, 10),
        reason: body.reason,
        description: body.description ?? null,
        priority: body.priority ?? "media",
        status: "pendiente",
        createdBy: user.id,
      })
      .returning();

    await db.insert(schema.referralEvents).values({
      referralId: created.id,
      toStatus: "pendiente",
      note: body.reason,
      userId: user.id,
    });

    const eoeUsers = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(and(inArray(schema.users.role, ["eoe", "conduccion"]), eq(schema.users.status, "activo")));
    for (const eu of eoeUsers) {
      await notifyUser({
        userId: eu.id,
        type: "derivacion_eoe",
        title: `Nueva derivación EOE (Prioridad ${created.priority.toUpperCase()})`,
        body: created.reason,
        link: "/eoe",
      });
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "eoe.referral.create",
      entity: "referrals",
      entityId: created.id,
      after: created,
    });

    return NextResponse.json({ referral: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion", "eoe"]);
    const body = await req.json();
    const db = await getDb();

    if (body.kind === "alert" && body.id) {
      const [updated] = await db
        .update(schema.alerts)
        .set({ status: body.status ?? "cerrada", closedBy: user.id })
        .where(eq(schema.alerts.id, body.id))
        .returning();
      return NextResponse.json({ alert: updated });
    }

    if (body.kind === "referral" && body.id) {
      const [before] = await db.select().from(schema.referrals).where(eq(schema.referrals.id, body.id)).limit(1);
      if (!before) return NextResponse.json({ error: "Derivación no encontrada" }, { status: 404 });

      const nextResponseText =
        body.eoeResponse !== undefined ? String(body.eoeResponse).trim() || null : before.eoeResponse;

      const [after] = await db
        .update(schema.referrals)
        .set({
          status: body.status ?? before.status,
          eoeResponse: nextResponseText,
          respondedBy: body.eoeResponse !== undefined ? user.id : before.respondedBy,
          respondedAt: body.eoeResponse !== undefined ? new Date() : before.respondedAt,
          assignedTo: body.assignedTo ?? user.id,
          updatedAt: new Date(),
        })
        .where(eq(schema.referrals.id, body.id))
        .returning();

      await db.insert(schema.referralEvents).values({
        referralId: before.id,
        fromStatus: before.status,
        toStatus: after.status,
        note: nextResponseText ?? body.note ?? null,
        userId: user.id,
      });

      if (before.createdBy && before.createdBy !== user.id) {
        await notifyUser({
          userId: before.createdBy,
          type: "respuesta_eoe",
          title: `Actualización EOE en derivación (${after.status.replace("_", " ").toUpperCase()})`,
          body: nextResponseText || before.reason,
          link: "/eoe",
        });
      }

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "eoe.referral.update",
        entity: "referrals",
        entityId: before.id,
        before: { status: before.status, eoeResponse: before.eoeResponse },
        after: { status: after.status, eoeResponse: after.eoeResponse },
      });

      return NextResponse.json({ referral: after });
    }

    return NextResponse.json({ error: "Operación no reconocida" }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}
