import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { and, desc, eq, ilike, isNull, or } from "drizzle-orm";

export async function GET(req: Request) {
  try {
    // Punto 2 y 11: Solo Conducción, Preceptores y EOE acceden a búsqueda de legajos y archivo histórico
    await requireUser(["conduccion", "preceptor", "eoe"]);
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get("q") ?? "").trim();
    if (q.length < 2) return NextResponse.json({ students: [] });

    const db = await getDb();
    const pattern = `%${q}%`;

    // Incluye siempre estudiantes activos y archivados (egresados, pases, desvinculados) para búsqueda en años futuros
    const rows = await db
      .select({
        id: schema.students.id,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
        status: schema.students.status,
      })
      .from(schema.students)
      .where(
        and(
          isNull(schema.students.deletedAt),
          or(
            ilike(schema.students.lastName, pattern),
            ilike(schema.students.firstName, pattern),
            ilike(schema.students.dni, pattern),
            ilike(schema.students.legajo, pattern),
          ),
        ),
      )
      .limit(25);

    const out = [];
    for (const r of rows) {
      const [lastEnr] = await db
        .select({
          year: schema.schoolYears.year,
          enrStatus: schema.enrollments.status,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          shift: schema.sections.shift,
        })
        .from(schema.enrollments)
        .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.enrollments.schoolYearId))
        .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
        .where(eq(schema.enrollments.studentId, r.id))
        .orderBy(desc(schema.schoolYears.year))
        .limit(1);

      const label =
        r.status === "regular" && lastEnr?.enrStatus === "activa"
          ? `${lastEnr.yearLevel}° ${lastEnr.divisionLetter} (${lastEnr.year})`
          : r.status === "egresado"
            ? `ARCHIVADO · EGRESO (${lastEnr?.year ?? ""})`
            : r.status === "pase"
              ? `ARCHIVADO · PASE (${lastEnr?.year ?? ""})`
              : `ARCHIVADO · DESVINCULACIÓN`;

      out.push({
        id: r.id,
        legajo: r.legajo,
        lastName: r.lastName,
        firstName: r.firstName,
        dni: r.dni,
        status: r.status,
        sectionLabel: label,
      });
    }

    return NextResponse.json({ students: out });
  } catch (err) {
    return handleApiError(err);
  }
}
