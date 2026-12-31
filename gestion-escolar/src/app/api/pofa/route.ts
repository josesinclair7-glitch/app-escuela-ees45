import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { parsePofaBuffer, type ParsedStaffRow } from "@/lib/pofa-parser";
import { recordAudit } from "@/lib/audit";
import { and, asc, desc, eq } from "drizzle-orm";

export async function GET() {
  try {
    await requireUser(["conduccion", "preceptor"]);
    const db = await getDb();

    const staffList = await db.select().from(schema.staff).orderBy(asc(schema.staff.lastName));
    const assignments = await db
      .select({
        id: schema.teachingAssignments.id,
        staffId: schema.teachingAssignments.staffId,
        courseSubjectId: schema.teachingAssignments.courseSubjectId,
        revista: schema.teachingAssignments.revista,
        modules: schema.teachingAssignments.modules,
        schedule: schema.teachingAssignments.schedule,
        cupof: schema.teachingAssignments.cupof,
        subjectName: schema.subjects.name,
        subjectCode: schema.subjects.code,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        divisionNumber: schema.sections.divisionNumber,
        shift: schema.sections.shift,
      })
      .from(schema.teachingAssignments)
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teachingAssignments.courseSubjectId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
      .where(eq(schema.teachingAssignments.active, true));

    const gradesLegacy = await db.select({ csId: schema.grades.courseSubjectId }).from(schema.grades);
    const gradesAnnual = await db.select({ csId: schema.annualGrades.courseSubjectId }).from(schema.annualGrades);
    const gradesAll = [...gradesLegacy, ...gradesAnnual];
    const classesAll = await db.select({ csId: schema.subjectClasses.courseSubjectId }).from(schema.subjectClasses);
    const imports = await db.select().from(schema.pofaImports).orderBy(desc(schema.pofaImports.createdAt)).limit(10);

    const gradesByCs = new Map<string, number>();
    for (const g of gradesAll) gradesByCs.set(g.csId, (gradesByCs.get(g.csId) ?? 0) + 1);
    const classesByCs = new Map<string, number>();
    for (const c of classesAll) classesByCs.set(c.csId, (classesByCs.get(c.csId) ?? 0) + 1);

    const teachersWithAnalytics = staffList.map((st) => {
      const myAsg = assignments.filter((a) => a.staffId === st.id);
      const courses = new Set(myAsg.map((a) => `${a.yearLevel}° ${a.divisionLetter}`));
      const totalModules = myAsg.reduce((acc, a) => acc + (a.modules ?? 0), 0);
      const gradesCount = myAsg.reduce((acc, a) => acc + (gradesByCs.get(a.courseSubjectId) ?? 0), 0);
      const classesCount = myAsg.reduce((acc, a) => acc + (classesByCs.get(a.courseSubjectId) ?? 0), 0);
      return {
        ...st,
        assignments: myAsg,
        analytics: {
          subjectsCount: myAsg.length,
          coursesCount: courses.size,
          totalModules,
          gradesRecorded: gradesCount,
          classesAttendanceRecorded: classesCount,
        },
      };
    });

    return NextResponse.json({ staff: teachersWithAnalytics, imports });
  } catch (err) {
    return handleApiError(err);
  }
}

/** Subir archivo POFA (Excel/CSV) y crear borrador de revisión antes de confirmar. */
export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) return NextResponse.json({ error: "Archivo POFA requerido (.xlsx o .csv)" }, { status: 400 });

    const buf = Buffer.from(await file.arrayBuffer());
    const parsed = await parsePofaBuffer(buf, file.name);

    const db = await getDb();
    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);
    if (!activeCycle) return NextResponse.json({ error: "No hay ciclo lectivo activo" }, { status: 400 });

    const [draft] = await db
      .insert(schema.pofaImports)
      .values({
        filename: file.name,
        schoolYearId: activeCycle.id,
        status: "borrador",
        rows: [...parsed.cargos, ...parsed.docentes],
        summary: {
          cargosCount: parsed.cargos.length,
          docentesCount: parsed.docentes.length,
          warnings: parsed.warnings,
        },
        uploadedBy: user.id,
      })
      .returning();

    return NextResponse.json({ importDraft: draft }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

/** Confirmar un borrador de importación POFA ya revisado por Conducción. */
export async function PUT(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const { importId, rows } = body as { importId: string; rows?: ParsedStaffRow[] };
    if (!importId) return NextResponse.json({ error: "importId requerido" }, { status: 400 });

    const db = await getDb();
    const [draft] = await db.select().from(schema.pofaImports).where(eq(schema.pofaImports.id, importId)).limit(1);
    if (!draft) return NextResponse.json({ error: "Borrador POFA no encontrado" }, { status: 404 });

    const finalRows: ParsedStaffRow[] = rows ?? (draft.rows as ParsedStaffRow[]);
    const sections = await db
      .select()
      .from(schema.sections)
      .where(eq(schema.sections.schoolYearId, draft.schoolYearId));
    const secMap = new Map(sections.map((s) => [`${s.yearLevel}-${s.divisionLetter}`, s.id]));

    let [plan] = await db.select().from(schema.studyPlans).limit(1);
    if (!plan) {
      [plan] = await db
        .insert(schema.studyPlans)
        .values({ name: "Plan Ciencias Sociales", orientation: "Ciencias Sociales", status: "vigente" })
        .returning();
    }

    let applied = 0;
    for (const r of finalRows) {
      if (!r.lastName) continue;
      // Upsert staff by CUIL or Name
      const existing = r.cuil
        ? await db.select().from(schema.staff).where(eq(schema.staff.cuil, r.cuil)).limit(1)
        : [];
      let staffId: string;
      if (existing.length) {
        staffId = existing[0].id;
      } else {
        const [ins] = await db
          .insert(schema.staff)
          .values({
            lastName: r.lastName,
            firstName: r.firstName ?? "",
            cuil: r.cuil ?? null,
            dni: r.dni ?? null,
            position: r.position ?? "DOCENTE",
            revista: r.revista ?? null,
            source: "POFA",
          })
          .returning();
        staffId = ins.id;
      }

      if (r.kind === "docente" && r.yearLevel && r.divisionLetter && r.subjectName) {
        const secId = secMap.get(`${r.yearLevel}-${r.divisionLetter}`);
        if (!secId) continue;

        const subEx = await db
          .select()
          .from(schema.subjects)
          .where(
            and(
              eq(schema.subjects.planId, plan.id),
              eq(schema.subjects.yearLevel, r.yearLevel),
              eq(schema.subjects.name, r.subjectName),
            ),
          )
          .limit(1);
        const subjectId = subEx.length
          ? subEx[0].id
          : (
              await db
                .insert(schema.subjects)
                .values({
                  planId: plan.id,
                  name: r.subjectName,
                  code: r.subjectCode ?? null,
                  yearLevel: r.yearLevel,
                  weeklyModules: r.modules ?? null,
                  status: "confirmada",
                  source: "POFA",
                })
                .returning()
            )[0].id;

        const csEx = await db
          .select()
          .from(schema.courseSubjects)
          .where(and(eq(schema.courseSubjects.sectionId, secId), eq(schema.courseSubjects.subjectId, subjectId)))
          .limit(1);
        const csId = csEx.length
          ? csEx[0].id
          : (
              await db
                .insert(schema.courseSubjects)
                .values({
                  schoolYearId: draft.schoolYearId,
                  sectionId: secId,
                  subjectId,
                  weeklyModules: r.modules ?? null,
                  enabled: true,
                })
                .returning()
            )[0].id;

        await db.insert(schema.teachingAssignments).values({
          courseSubjectId: csId,
          staffId,
          revista: r.revista ?? null,
          modules: r.modules ?? null,
          schedule: r.schedule ?? [],
          cupof: r.cupof ?? null,
          source: "POFA",
          pofaImportId: draft.id,
          active: true,
        });
        applied++;
      }
    }

    await db
      .update(schema.pofaImports)
      .set({ status: "confirmado", rows: finalRows, confirmedBy: user.id, confirmedAt: new Date() })
      .where(eq(schema.pofaImports.id, draft.id));

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "pofa.confirm",
      entity: "pofa_imports",
      entityId: draft.id,
      after: { filename: draft.filename, applied },
    });

    return NextResponse.json({ ok: true, applied });
  } catch (err) {
    return handleApiError(err);
  }
}
