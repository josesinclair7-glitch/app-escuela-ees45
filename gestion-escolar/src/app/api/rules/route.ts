import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { asc, desc, eq } from "drizzle-orm";

export async function GET(req: Request) {
  try {
    await requireUser();
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const yearParam = searchParams.get("year");

    const rules = yearParam
      ? await db
          .select()
          .from(schema.academicRules)
          .where(eq(schema.academicRules.schoolYear, Number(yearParam)))
          .orderBy(asc(schema.academicRules.category), asc(schema.academicRules.code))
      : await db
          .select()
          .from(schema.academicRules)
          .orderBy(desc(schema.academicRules.schoolYear), asc(schema.academicRules.category));

    const versions = await db
      .select()
      .from(schema.academicRuleVersions)
      .orderBy(desc(schema.academicRuleVersions.changedAt))
      .limit(50);

    return NextResponse.json({ rules, versions });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const { id, name, normReference, article, validFrom, status, value, reason } = body;
    if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });

    const db = await getDb();
    const [before] = await db.select().from(schema.academicRules).where(eq(schema.academicRules.id, id)).limit(1);
    if (!before) return NextResponse.json({ error: "Regla no encontrada" }, { status: 404 });

    // Proteger ciclos lectivos cerrados contra modificaciones retroactivas
    const [cycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.year, before.schoolYear))
      .limit(1);
    if (cycle?.status === "cerrado") {
      return NextResponse.json(
        { error: `No se pueden alterar retroactivamente las reglas del ciclo cerrado ${before.schoolYear}` },
        { status: 409 },
      );
    }

    // Guardar snapshot histórico antes de modificar
    await db.insert(schema.academicRuleVersions).values({
      ruleId: before.id,
      version: before.version,
      snapshot: before,
      reason: reason ?? "Actualización normativa desde Conducción",
      changedBy: user.id,
    });

    const [after] = await db
      .update(schema.academicRules)
      .set({
        name: name ?? before.name,
        normReference: normReference ?? before.normReference,
        article: article ?? before.article,
        validFrom: validFrom ?? before.validFrom,
        status: status ?? before.status,
        value: value ?? before.value,
        version: before.version + 1,
        updatedBy: user.id,
        updatedAt: new Date(),
      })
      .where(eq(schema.academicRules.id, id))
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "rule.update",
      entity: "academic_rules",
      entityId: id,
      before,
      after,
    });

    return NextResponse.json({ rule: after });
  } catch (err) {
    return handleApiError(err);
  }
}
