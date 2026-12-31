import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, getAccessibleSectionIds } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { desc, eq } from "drizzle-orm";
import { parseDivision } from "@/lib/pofa-parser";

const CreateSectionSchema = z.object({
  schoolYearId: z.string().uuid().optional(),
  yearLevel: z.number().int().min(1).max(6),
  division: z.string().min(1).max(4),
  shift: z.enum(["MAÑANA", "TARDE", "VESPERTINO"]),
  orientation: z.string().default("Ciencias Sociales"),
});

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const yearParam = searchParams.get("year");

    const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const targetCycle =
      (yearParam ? cycles.find((c) => c.year === Number(yearParam)) : cycles.find((c) => c.status === "activo")) ??
      cycles[0];
    if (!targetCycle) return NextResponse.json({ sections: [], cycles });

    const all = await db
      .select()
      .from(schema.sections)
      .where(eq(schema.sections.schoolYearId, targetCycle.id));

    const allowed = await getAccessibleSectionIds(user);
    const filtered = allowed === null ? all : all.filter((s) => allowed.includes(s.id));

    filtered.sort((a, b) => a.yearLevel - b.yearLevel || a.divisionNumber - b.divisionNumber);
    return NextResponse.json({ sections: filtered, activeCycle: targetCycle, cycles });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = CreateSectionSchema.parse(await req.json());
    const db = await getDb();

    let schoolYearId = body.schoolYearId;
    if (!schoolYearId) {
      const [active] = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.status, "activo")).limit(1);
      if (!active) return NextResponse.json({ error: "No hay ciclo lectivo activo" }, { status: 400 });
      schoolYearId = active.id;
    }

    const { letter, number } = parseDivision(body.division);
    const [created] = await db
      .insert(schema.sections)
      .values({
        schoolYearId,
        yearLevel: body.yearLevel,
        divisionLetter: letter,
        divisionNumber: number,
        shift: body.shift,
        orientation: body.yearLevel <= 3 ? "Ciclo Básico" : body.orientation,
      })
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "section.create",
      entity: "sections",
      entityId: created.id,
      after: created,
    });

    return NextResponse.json({ section: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const { id, shift, orientation, status } = body;
    if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });

    const db = await getDb();
    const [before] = await db.select().from(schema.sections).where(eq(schema.sections.id, id)).limit(1);
    if (!before) return NextResponse.json({ error: "Sección no encontrada" }, { status: 404 });

    const [after] = await db
      .update(schema.sections)
      .set({
        shift: shift ?? before.shift,
        orientation: orientation ?? before.orientation,
        status: status ?? before.status,
      })
      .where(eq(schema.sections.id, id))
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "section.update",
      entity: "sections",
      entityId: id,
      before,
      after,
    });

    return NextResponse.json({ section: after });
  } catch (err) {
    return handleApiError(err);
  }
}
