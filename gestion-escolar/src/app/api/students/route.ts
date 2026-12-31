import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, getAccessibleSectionIds } from "@/lib/rbac";
import { generateLegajo, inferLegajoYear } from "@/lib/legajo";
import { notifyEnrollmentMovement } from "@/lib/movement-notifications";
import { syncStudentEmailAndAccount } from "@/lib/student-account";
import { recordAudit } from "@/lib/audit";
import { and, asc, desc, eq, ilike, isNull, or } from "drizzle-orm";

const CreateStudentSchema = z.object({
  lastName: z.string().min(1),
  firstName: z.string().min(1),
  dni: z.string().min(6).max(15),
  sex: z.string().optional().nullable(),
  birthDate: z.string().optional().nullable(),
  nationality: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  locality: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  mobile: z.string().optional().nullable(),
  email: z.string().email().optional().or(z.literal("")).nullable(),
  sectionId: z.string().uuid(),
  condition: z.string().optional().nullable(),
  entryDate: z.string().optional().nullable(),
  originSchool: z.string().optional().nullable(),
  existingStudentId: z.string().uuid().optional().nullable(),
  legajoYear: z.number().int().min(2015).max(2035).optional(),
  guardian: z
    .object({
      lastName: z.string().min(1),
      firstName: z.string().default(""),
      dni: z.string().optional().nullable(),
      relationship: z.string().default("Responsable"),
      phone: z.string().optional().nullable(),
      email: z.string().optional().nullable(),
    })
    .optional(),
});

export type ExitStatusLabel =
  | "ACTIVO"
  | "EGRESO"
  | "EGRESADO TITULADO"
  | "EGRESADO COMPLETA CARRERA"
  | "PASE"
  | "DESVINCULACIÓN";

function resolveExitStatus(params: {
  studentStatus: string;
  cycleEnrollmentStatus: string | null;
  cycleOutcome: string | null;
}): ExitStatusLabel {
  if (params.studentStatus === "completa_carrera" || params.cycleOutcome === "completa_carrera") {
    return "EGRESADO COMPLETA CARRERA";
  }
  if (params.studentStatus === "egresado" || params.cycleOutcome === "egresa") {
    return "EGRESADO TITULADO";
  }
  if (params.cycleEnrollmentStatus === "activa" && params.studentStatus === "regular") {
    return "ACTIVO";
  }
  if (params.studentStatus === "egresado" || params.cycleOutcome === "egresa") {
    return "EGRESO";
  }
  if (params.studentStatus === "pase" || params.cycleEnrollmentStatus === "pase") {
    return "PASE";
  }
  if (
    params.studentStatus === "desvinculacion" ||
    params.studentStatus === "baja" ||
    params.cycleEnrollmentStatus === "baja" ||
    params.cycleEnrollmentStatus === "desvinculacion"
  ) {
    return "DESVINCULACIÓN";
  }
  return params.cycleEnrollmentStatus ? "ACTIVO" : "EGRESO";
}

export async function GET(req: Request) {
  try {
    // Punto 2: Solo Preceptores, EOE y Conducción acceden al padrón de Matriculación y Legajos
    const user = await requireUser(["conduccion", "preceptor", "eoe"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const yearParam = searchParams.get("year");
    const sectionId = searchParams.get("sectionId");
    const shift = searchParams.get("shift");
    const yearLevel = searchParams.get("yearLevel");
    const exitFilter = searchParams.get("exitStatus") ?? ""; // "" = todos (activos + archivados)
    const q = (searchParams.get("q") ?? "").trim();

    const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const targetCycle =
      (yearParam ? cycles.find((c) => c.year === Number(yearParam)) : cycles.find((c) => c.status === "activo")) ??
      cycles[0];

    // Fase 11 Módulo 3: Búsqueda robusta insensible a acentos, puntos en DNI y orden Apellido/Nombre (Matriculación + Archivo Histórico)
    const normalizeSearch = (raw: string) =>
      String(raw ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[.,]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const searchTokens = q ? normalizeSearch(q).split(" ").filter(Boolean) : [];

    // Todos los estudiantes quedan archivados permanentemente (leftJoin con el ciclo seleccionado)
    const rows = await db
      .select({
        id: schema.students.id,
        legajo: schema.students.legajo,
        legajoYear: schema.students.legajoYear,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
        sex: schema.students.sex,
        birthDate: schema.students.birthDate,
        nationality: schema.students.nationality,
        address: schema.students.address,
        locality: schema.students.locality,
        phone: schema.students.phone,
        mobile: schema.students.mobile,
        email: schema.students.email,
        entryDate: schema.students.entryDate,
        exitDate: schema.students.exitDate,
        originSchool: schema.students.originSchool,
        destinationSchool: schema.students.destinationSchool,
        dataUpdated: schema.students.dataUpdated,
        dataUpdatedAt: schema.students.dataUpdatedAt,
        status: schema.students.status,
        hasInclusionProject: schema.students.hasInclusionProject,
        source: schema.students.source,
        enrollmentId: schema.enrollments.id,
        enrollmentStatus: schema.enrollments.status,
        sectionId: schema.enrollments.sectionId,
        condition: schema.enrollments.condition,
        outcome: schema.enrollments.outcome,
        endDate: schema.enrollments.endDate,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        divisionNumber: schema.sections.divisionNumber,
        shift: schema.sections.shift,
      })
      .from(schema.students)
      .leftJoin(
        schema.enrollments,
        targetCycle
          ? and(
              eq(schema.enrollments.studentId, schema.students.id),
              eq(schema.enrollments.schoolYearId, targetCycle.id),
            )
          : eq(schema.enrollments.studentId, schema.students.id),
      )
      .leftJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
      .where(and(isNull(schema.students.deletedAt), eq(schema.students.isHistoricalExternal, false)))
      .orderBy(asc(schema.students.lastName), asc(schema.students.firstName));

    // Último movimiento de salida para detallar motivo/fecha/escuela en archivados
    const movements = await db
      .select()
      .from(schema.enrollmentMovements)
      .orderBy(desc(schema.enrollmentMovements.createdAt));

    const exitMoveMap = new Map<string, { type: string; date: string; reason: string | null; otherSchool: string | null }>();
    for (const m of movements) {
      if (["egreso", "pase", "baja", "desvinculacion"].includes(m.type) && !exitMoveMap.has(m.studentId)) {
        exitMoveMap.set(m.studentId, {
          type: m.type,
          date: m.date,
          reason: m.reason,
          otherSchool: m.otherSchool,
        });
      }
    }

    // Último curso histórico para quienes no tienen inscripción en el ciclo futuro consultado
    const allHistoricalEnrollments = await db
      .select({
        studentId: schema.enrollments.studentId,
        sectionId: schema.enrollments.sectionId,
        year: schema.schoolYears.year,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        shift: schema.sections.shift,
      })
      .from(schema.enrollments)
      .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.enrollments.schoolYearId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
      .orderBy(desc(schema.schoolYears.year));

    const lastHistCourse = new Map<string, (typeof allHistoricalEnrollments)[number]>();
    for (const he of allHistoricalEnrollments) {
      if (!lastHistCourse.has(he.studentId)) lastHistCourse.set(he.studentId, he);
    }

    const allowedSections = await getAccessibleSectionIds(user);

    const enriched = rows
      .map((r) => {
        const hist = lastHistCourse.get(r.id);
        const exitMove = exitMoveMap.get(r.id);
        const exitStatus = resolveExitStatus({
          studentStatus: r.status,
          cycleEnrollmentStatus: r.enrollmentStatus,
          cycleOutcome: r.outcome,
        });
        const exitDetail =
          exitStatus === "ACTIVO"
            ? r.yearLevel
              ? `Cursando ${r.yearLevel}° ${r.divisionLetter}`
              : "Matriculado"
            : [
                exitMove?.otherSchool ? `Destino: ${exitMove.otherSchool}` : null,
                exitMove?.reason ?? null,
                exitMove?.date ? `(${exitMove.date})` : hist ? `(Último ciclo: ${hist.year})` : null,
              ]
                .filter(Boolean)
                .join(" · ");

        return {
          ...r,
          exitStatus,
          exitDetail,
          lastHistoricalLabel: hist ? `${hist.yearLevel}° ${hist.divisionLetter} (Ciclo ${hist.year})` : null,
        };
      })
      .filter((r) => {
        if (searchTokens.length > 0) {
          const hay = normalizeSearch(`${r.lastName} ${r.firstName} ${r.dni} ${r.legajo}`);
          const dniDigits = String(r.dni ?? "").replace(/\D/g, "");
          const ok = searchTokens.every((tk) => hay.includes(tk) || (tk.length >= 4 && dniDigits.includes(tk)));
          if (!ok) return false;
        }
        // Si es preceptor y no está buscando en archivo histórico por texto/motivo, filtrar por sus secciones activas;
        // si busca por DNI/apellido o consulta archivados, permitir encontrar legajos archivados.
        if (
          allowedSections !== null &&
          !q &&
          exitFilter !== "EGRESO" &&
          exitFilter !== "EGRESADO TITULADO" &&
          exitFilter !== "EGRESADO COMPLETA CARRERA" &&
          exitFilter !== "PASE" &&
          exitFilter !== "DESVINCULACIÓN"
        ) {
          if (r.sectionId && !allowedSections.includes(r.sectionId)) return false;
        }
        if (sectionId && r.sectionId !== sectionId) return false;
        if (shift && r.shift !== shift) return false;
        if (yearLevel && r.yearLevel !== Number(yearLevel)) return false;
        if (exitFilter) {
          if (exitFilter === "EGRESO") {
            if (!["EGRESO", "EGRESADO TITULADO", "EGRESADO COMPLETA CARRERA"].includes(r.exitStatus)) return false;
          } else if (r.exitStatus !== exitFilter) {
            return false;
          }
        }
        return true;
      });

    enriched.sort((a, b) => {
      if (a.exitStatus === "ACTIVO" && b.exitStatus !== "ACTIVO") return -1;
      if (a.exitStatus !== "ACTIVO" && b.exitStatus === "ACTIVO") return 1;
      return (a.yearLevel ?? 99) - (b.yearLevel ?? 99) || (a.divisionNumber ?? 99) - (b.divisionNumber ?? 99) || a.lastName.localeCompare(b.lastName);
    });

    return NextResponse.json({
      students: enriched,
      total: enriched.length,
      cycleYear: targetCycle?.year ?? null,
      role: user.role,
      canEdit: user.role === "conduccion",
      canManageMatricula: user.role === "conduccion" || user.role === "preceptor",
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor"]);
    const rawBody = await req.json();
    const db = await getDb();

    // Fase 17 Módulo 4: Reingreso de un estudiante ya existente en el archivo histórico con fecha exacta y escuela de origen
    if (rawBody?.existingStudentId) {
      const existingId = String(rawBody.existingStudentId);
      const targetSecId = String(rawBody.sectionId ?? "");
      const entryDate =
        rawBody.entryDate && /^\d{4}-\d{2}-\d{2}$/.test(String(rawBody.entryDate))
          ? String(rawBody.entryDate)
          : new Date().toISOString().slice(0, 10);
      const originSchool = rawBody.originSchool ? String(rawBody.originSchool).trim() : null;

      const [stu] = await db.select().from(schema.students).where(eq(schema.students.id, existingId)).limit(1);
      if (!stu) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });
      const [sec] = await db.select().from(schema.sections).where(eq(schema.sections.id, targetSecId)).limit(1);
      if (!sec) return NextResponse.json({ error: "Sección inexistente" }, { status: 404 });

      await db
        .update(schema.students)
        .set({
          status: "regular",
          entryDate,
          originSchool: originSchool ?? stu.originSchool,
          exitDate: null,
          deletedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(schema.students.id, stu.id));

      await db
        .insert(schema.enrollments)
        .values({
          studentId: stu.id,
          schoolYearId: sec.schoolYearId,
          sectionId: sec.id,
          status: "activa",
          condition: "INGRESO / PASE ENTRANTE",
          startDate: entryDate,
          endDate: null,
        })
        .onConflictDoUpdate({
          target: [schema.enrollments.studentId, schema.enrollments.schoolYearId],
          set: {
            sectionId: sec.id,
            status: "activa",
            startDate: entryDate,
            endDate: null,
          },
        });

      await db.insert(schema.enrollmentMovements).values({
        studentId: stu.id,
        schoolYearId: sec.schoolYearId,
        type: "inscripcion",
        toSectionId: sec.id,
        date: entryDate,
        reason: originSchool ? `Ingreso por pase desde ${originSchool}` : "Reingreso de estudiante al ciclo activo",
        otherSchool: originSchool,
        userId: user.id,
      });

      await notifyEnrollmentMovement({
        movementType: "inscripcion",
        studentName: `${stu.lastName}, ${stu.firstName}`,
        dni: stu.dni,
        legajo: stu.legajo,
        toSectionId: sec.id,
        date: entryDate,
        reason: "Ingreso / Pase entrante",
        otherSchool: originSchool,
      });

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "student.reentry",
        entity: "students",
        entityId: stu.id,
        after: { sectionId: sec.id, entryDate, originSchool },
      });

      return NextResponse.json({ student: stu }, { status: 201 });
    }

    const body = CreateStudentSchema.parse(rawBody);

    const cleanDni = body.dni.replace(/\D/g, "");
    const existingDni = await db
      .select({ id: schema.students.id, legajo: schema.students.legajo })
      .from(schema.students)
      .where(eq(schema.students.dni, cleanDni))
      .limit(1);
    if (existingDni.length) {
      return NextResponse.json(
        { error: `Ya existe un estudiante registrado/archivado con DNI ${cleanDni} (Legajo ${existingDni[0].legajo})` },
        { status: 409 },
      );
    }

    const [sec] = await db.select().from(schema.sections).where(eq(schema.sections.id, body.sectionId)).limit(1);
    if (!sec) return NextResponse.json({ error: "Sección inexistente" }, { status: 404 });

    const [cycle] = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, sec.schoolYearId)).limit(1);
    const enrollmentYear = body.legajoYear ?? inferLegajoYear(sec.yearLevel, cycle?.year ?? 2026);
    const { legajo, legajoYear, legajoNumber } = await generateLegajo(body.lastName, enrollmentYear);

    const exactEntryDate =
      body.entryDate && /^\d{4}-\d{2}-\d{2}$/.test(body.entryDate)
        ? body.entryDate
        : new Date().toISOString().slice(0, 10);
    const cleanOriginSchool = body.originSchool?.trim() || null;

    const [student] = await db
      .insert(schema.students)
      .values({
        legajo,
        legajoYear,
        legajoNumber,
        lastName: body.lastName.trim().toUpperCase(),
        firstName: body.firstName.trim().toUpperCase(),
        dni: cleanDni,
        sex: body.sex ?? null,
        birthDate: body.birthDate || null,
        nationality: body.nationality ?? "ARGENTINA",
        address: body.address ?? null,
        locality: body.locality ?? null,
        phone: body.phone ?? null,
        mobile: body.mobile ?? null,
        email: body.email || null,
        entryDate: exactEntryDate,
        originSchool: cleanOriginSchool,
        status: "regular",
        source: "manual",
      })
      .returning();

    await db.insert(schema.enrollments).values({
      studentId: student.id,
      schoolYearId: sec.schoolYearId,
      sectionId: sec.id,
      status: "activa",
      condition: body.condition ?? (cleanOriginSchool ? "PASE ENTRANTE" : "INGRESANTE"),
      startDate: exactEntryDate,
    });

    const movementDate = exactEntryDate;
    await db.insert(schema.enrollmentMovements).values({
      studentId: student.id,
      schoolYearId: sec.schoolYearId,
      type: "inscripcion",
      toSectionId: sec.id,
      date: movementDate,
      reason: body.condition ?? (cleanOriginSchool ? `Ingreso desde ${cleanOriginSchool}` : "Alta de estudiante en Matriculación"),
      otherSchool: cleanOriginSchool,
      userId: user.id,
    });

    await notifyEnrollmentMovement({
      movementType: "inscripcion",
      studentName: `${student.lastName}, ${student.firstName}`,
      dni: student.dni,
      legajo: student.legajo,
      toSectionId: sec.id,
      date: movementDate,
      reason: body.condition ?? "Ingreso de estudiante en Matriculación",
      otherSchool: cleanOriginSchool,
    });

    if (body.guardian?.lastName) {
      const [g] = await db
        .insert(schema.guardians)
        .values({
          lastName: body.guardian.lastName.trim().toUpperCase(),
          firstName: body.guardian.firstName.trim().toUpperCase(),
          dni: body.guardian.dni?.replace(/\D/g, "") || null,
          phone: body.guardian.phone ?? null,
          email: body.guardian.email?.trim().toLowerCase() || null,
          address: body.address ?? null,
        })
        .returning();
      await db.insert(schema.studentGuardians).values({
        studentId: student.id,
        guardianId: g.id,
        relationship: body.guardian.relationship,
        isPrimary: true,
        authorizedPickup: true,
        emergencyContact: true,
      });
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "student.create",
      entity: "students",
      entityId: student.id,
      after: { legajo: student.legajo, dni: student.dni, sectionId: sec.id },
    });

    return NextResponse.json({ student }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
