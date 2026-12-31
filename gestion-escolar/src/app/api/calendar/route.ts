import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { ensureSevenMandatoryPeriods } from "@/lib/annual-grades";
import { and, asc, desc, eq } from "drizzle-orm";

/**
 * Correcciones 10 Punto 3: Secuencia cronológica obligatoria de los 6 períodos evaluativos del Calendario Escolar.
 */
const CALENDAR_SIX_PERIODS = [
  {
    order: 1,
    ruleCode: "cursada_preinforme_1",
    displayName: "1° Período de Evaluación Preliminar (1° Informe de avance)",
    category: "evaluacion_preliminar",
  },
  {
    order: 2,
    ruleCode: "cursada_cuatrimestre_1",
    displayName: "Cierre de 1° Cuatrimestre",
    category: "cierre_cuatrimestre",
  },
  {
    order: 3,
    ruleCode: "cursada_preinforme_2",
    displayName: "2° Período de Evaluación Preliminar (2° Informe de avance)",
    category: "evaluacion_preliminar",
  },
  {
    order: 4,
    ruleCode: "cursada_cuatrimestre_2",
    displayName: "Cierre de 2° Cuatrimestre",
    category: "cierre_cuatrimestre",
  },
  {
    order: 5,
    ruleCode: "cursada_diciembre",
    displayName: "Período de Intensificación de Diciembre",
    category: "intensificacion",
  },
  {
    order: 6,
    ruleCode: "cursada_febrero",
    displayName: "Período de Intensificación de Febrero (Febrero-Marzo)",
    category: "intensificacion",
  },
] as const;

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const yearParam = searchParams.get("year");

    const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const target =
      (yearParam ? cycles.find((c) => c.year === Number(yearParam)) : cycles.find((c) => c.status === "activo")) ??
      cycles[0];
    if (!target) {
      return NextResponse.json({
        events: [],
        evaluationPeriods: [],
        currentPeriod: null,
        cycles,
        role: user.role,
        canManageCalendar: user.role === "conduccion",
      });
    }

    const conds = [eq(schema.calendarEvents.schoolYearId, target.id)];
    if (user.role === "familia") {
      conds.push(eq(schema.calendarEvents.visibleToFamilies, true));
    }

    const events = await db
      .select()
      .from(schema.calendarEvents)
      .where(and(...conds))
      .orderBy(asc(schema.calendarEvents.startDate));

    // Asegurar los períodos evaluativos en `evaluation_periods` y ordenarlos en la secuencia obligatoria de 6 instancias
    const dbPeriods = await ensureSevenMandatoryPeriods(target.id);
    const byRule = new Map(dbPeriods.map((p) => [p.ruleCode, p]));

    const evaluationPeriods = CALENDAR_SIX_PERIODS.map((spec) => {
      const found = byRule.get(spec.ruleCode);
      return {
        id: found?.id ?? spec.ruleCode,
        order: spec.order,
        ruleCode: spec.ruleCode,
        displayName: spec.displayName,
        category: spec.category,
        startDate: found?.startDate ?? `${target.year}-03-01`,
        endDate: found?.endDate ?? `${target.year}-03-15`,
        status: found?.status ?? "cerrado",
      };
    });

    // Determinar "Período Vigente Actual" según fecha del sistema
    const todayIso = new Date().toISOString().slice(0, 10);
    const activePeriodMatch =
      evaluationPeriods.find((p) => todayIso >= p.startDate && todayIso <= p.endDate) ?? null;

    const currentPeriod = activePeriodMatch
      ? {
          title: activePeriodMatch.displayName,
          category: activePeriodMatch.category,
          startDate: activePeriodMatch.startDate,
          endDate: activePeriodMatch.endDate,
          status: activePeriodMatch.status,
          todayIso,
        }
      : {
          title:
            target.startDate && target.endDate && todayIso >= target.startDate && todayIso <= target.endDate
              ? `Cursada Regular — Ciclo Lectivo ${target.year}`
              : `Ciclo Lectivo ${target.year} (${target.status.toUpperCase()})`,
          category: "cursada_regular",
          startDate: target.startDate ?? `${target.year}-03-01`,
          endDate: target.endDate ?? `${target.year}-12-18`,
          status: target.status,
          todayIso,
        };

    return NextResponse.json({
      events,
      evaluationPeriods,
      currentPeriod,
      activeCycle: target,
      cycles,
      role: user.role,
      canManageCalendar: user.role === "conduccion",
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const db = await getDb();

    let schoolYearId = body.schoolYearId;
    if (!schoolYearId) {
      const [active] = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.status, "activo")).limit(1);
      schoolYearId = active?.id;
    }

    const [created] = await db
      .insert(schema.calendarEvents)
      .values({
        schoolYearId,
        title: body.title,
        description: body.description ?? null,
        type: body.type ?? "institucional",
        startDate: body.startDate,
        endDate: body.endDate || null,
        shift: body.shift || null,
        sectionId: body.sectionId || null,
        visibleToFamilies: body.visibleToFamilies !== false,
        reminderDays: body.reminderDays ? Number(body.reminderDays) : null,
        source: body.source ?? "institucional",
        sourceReference: body.sourceReference ?? null,
        createdBy: user.id,
      })
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "calendar.create",
      entity: "calendar_events",
      entityId: created.id,
      after: created,
    });

    return NextResponse.json({ event: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PATCH /api/calendar — Correcciones 10 Punto 3:
 * Permite a Conducción editar las fechas de inicio y fin de cualquier período evaluativo o evento del calendario escolar.
 */
export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const db = await getDb();

    if (body.kind === "period") {
      const { id, startDate, endDate } = body as { id: string; startDate: string; endDate: string };
      if (!id || !startDate || !endDate) {
        return NextResponse.json({ error: "id, startDate y endDate son obligatorios" }, { status: 400 });
      }
      if (endDate < startDate) {
        return NextResponse.json({ error: "La fecha de fin no puede ser anterior a la fecha de inicio" }, { status: 400 });
      }
      const [before] = await db
        .select()
        .from(schema.evaluationPeriods)
        .where(eq(schema.evaluationPeriods.id, id))
        .limit(1);
      if (!before) return NextResponse.json({ error: "Período no encontrado" }, { status: 404 });

      const [after] = await db
        .update(schema.evaluationPeriods)
        .set({ startDate, endDate })
        .where(eq(schema.evaluationPeriods.id, id))
        .returning();

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "calendar.period.dates_update",
        entity: "evaluation_periods",
        entityId: id,
        before: { startDate: before.startDate, endDate: before.endDate },
        after: { startDate, endDate },
      });

      return NextResponse.json({ ok: true, period: after });
    }

    // Edición de evento del calendario escolar
    const { id, title, description, type, startDate, endDate, visibleToFamilies, sourceReference } = body;
    if (!id || !startDate) {
      return NextResponse.json({ error: "id y startDate son obligatorios" }, { status: 400 });
    }
    if (endDate && endDate < startDate) {
      return NextResponse.json({ error: "La fecha de fin no puede ser anterior a la fecha de inicio" }, { status: 400 });
    }
    const [before] = await db.select().from(schema.calendarEvents).where(eq(schema.calendarEvents.id, id)).limit(1);
    if (!before) return NextResponse.json({ error: "Evento no encontrado" }, { status: 404 });

    const [after] = await db
      .update(schema.calendarEvents)
      .set({
        title: title ?? before.title,
        description: description !== undefined ? description : before.description,
        type: type ?? before.type,
        startDate,
        endDate: endDate || null,
        visibleToFamilies: visibleToFamilies !== undefined ? Boolean(visibleToFamilies) : before.visibleToFamilies,
        sourceReference: sourceReference !== undefined ? sourceReference : before.sourceReference,
      })
      .where(eq(schema.calendarEvents.id, id))
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "calendar.update",
      entity: "calendar_events",
      entityId: id,
      before,
      after,
    });

    return NextResponse.json({ ok: true, event: after });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });

    const db = await getDb();
    await db.delete(schema.calendarEvents).where(eq(schema.calendarEvents.id, id));
    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "calendar.delete",
      entity: "calendar_events",
      entityId: id,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
