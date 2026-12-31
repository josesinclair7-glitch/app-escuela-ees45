import { NextResponse } from "next/server";
import { asc, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { handleApiError, requireUser } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";

const VALID_TARGET_TYPES = ["todos", "roles", "usuario"];
const VALID_ROLES = ["conduccion", "docente", "preceptor", "eoe", "familia"];
const VALID_REPEAT_MODES = ["unica_vez", "diario", "semanal", "dias_especificos"];

/**
 * API exclusiva del rol Conducción para crear, editar, activar/pausar y eliminar
 * Carteles Diarios de Bienvenida (Fase 16 — Módulo 8).
 */
export async function GET() {
  try {
    await requireUser(["conduccion"]);
    const db = await getDb();

    const [messages, users] = await Promise.all([
      db
        .select()
        .from(schema.dailyWelcomeMessages)
        .orderBy(desc(schema.dailyWelcomeMessages.isGlobalPriority), desc(schema.dailyWelcomeMessages.createdAt)),
      db
        .select({
          id: schema.users.id,
          name: schema.users.name,
          email: schema.users.email,
          role: schema.users.role,
        })
        .from(schema.users)
        .where(eq(schema.users.status, "activo"))
        .orderBy(asc(schema.users.role), asc(schema.users.name)),
    ]);

    return NextResponse.json({ messages, users });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const db = await getDb();

    const title = String(body.title ?? "").trim();
    const message = String(body.message ?? "").trim();
    if (!title || !message) {
      return NextResponse.json({ error: "El título y el mensaje del cartel diario son obligatorios." }, { status: 400 });
    }

    const targetType = VALID_TARGET_TYPES.includes(body.targetType) ? body.targetType : "todos";
    const targetRoles: string[] =
      targetType === "roles" && Array.isArray(body.targetRoles)
        ? body.targetRoles.filter((r: unknown) => typeof r === "string" && VALID_ROLES.includes(r))
        : [];
    if (targetType === "roles" && targetRoles.length === 0) {
      return NextResponse.json({ error: "Debe seleccionar al menos un rol destinatario." }, { status: 400 });
    }

    const targetUserId = targetType === "usuario" && body.targetUserId ? String(body.targetUserId) : null;
    if (targetType === "usuario" && !targetUserId) {
      return NextResponse.json({ error: "Debe seleccionar el usuario destinatario." }, { status: 400 });
    }

    const startDate = String(body.startDate ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      return NextResponse.json({ error: "La fecha de inicio de vigencia es obligatoria (YYYY-MM-DD)." }, { status: 400 });
    }

    const endDateRaw = body.endDate ? String(body.endDate).slice(0, 10) : null;
    const endDate = endDateRaw && /^\d{4}-\d{2}-\d{2}$/.test(endDateRaw) ? endDateRaw : null;
    if (endDate && endDate < startDate) {
      return NextResponse.json({ error: "La fecha de fin no puede ser anterior a la fecha de inicio." }, { status: 400 });
    }

    const repeatMode = VALID_REPEAT_MODES.includes(body.repeatMode) ? body.repeatMode : "unica_vez";
    const repeatWeekdays: number[] =
      repeatMode === "dias_especificos" && Array.isArray(body.repeatWeekdays)
        ? body.repeatWeekdays.map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6)
        : [];
    if (repeatMode === "dias_especificos" && repeatWeekdays.length === 0) {
      return NextResponse.json({ error: "Seleccione al menos un día de la semana para la repetición." }, { status: 400 });
    }

    const isGlobalPriority = Boolean(body.isGlobalPriority);

    const [created] = await db
      .insert(schema.dailyWelcomeMessages)
      .values({
        title,
        message,
        targetType,
        targetRoles,
        targetUserId,
        isGlobalPriority,
        startDate,
        endDate: repeatMode === "unica_vez" ? startDate : endDate,
        repeatMode,
        repeatWeekdays,
        active: body.active !== false,
        createdBy: user.id,
      })
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "daily_welcome.create",
      entity: "daily_welcome_messages",
      entityId: created.id,
      after: created,
    });

    return NextResponse.json({ message: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const db = await getDb();

    const id = String(body.id ?? "").trim();
    if (!id) return NextResponse.json({ error: "ID de cartel requerido" }, { status: 400 });

    const [existing] = await db
      .select()
      .from(schema.dailyWelcomeMessages)
      .where(eq(schema.dailyWelcomeMessages.id, id))
      .limit(1);
    if (!existing) return NextResponse.json({ error: "Cartel diario no encontrado" }, { status: 404 });

    const nextTargetType =
      body.targetType && VALID_TARGET_TYPES.includes(body.targetType) ? body.targetType : existing.targetType;
    const nextRepeatMode =
      body.repeatMode && VALID_REPEAT_MODES.includes(body.repeatMode) ? body.repeatMode : existing.repeatMode;
    const nextStartDate =
      body.startDate && /^\d{4}-\d{2}-\d{2}$/.test(String(body.startDate))
        ? String(body.startDate).slice(0, 10)
        : existing.startDate;
    const nextEndDate =
      nextRepeatMode === "unica_vez"
        ? nextStartDate
        : body.endDate !== undefined
          ? body.endDate && /^\d{4}-\d{2}-\d{2}$/.test(String(body.endDate))
            ? String(body.endDate).slice(0, 10)
            : null
          : existing.endDate;

    const [updated] = await db
      .update(schema.dailyWelcomeMessages)
      .set({
        title: body.title !== undefined ? String(body.title).trim() || existing.title : existing.title,
        message: body.message !== undefined ? String(body.message).trim() || existing.message : existing.message,
        targetType: nextTargetType,
        targetRoles:
          body.targetRoles !== undefined
            ? Array.isArray(body.targetRoles)
              ? body.targetRoles.filter((r: unknown) => typeof r === "string" && VALID_ROLES.includes(r))
              : []
            : existing.targetRoles,
        targetUserId:
          nextTargetType === "usuario"
            ? body.targetUserId !== undefined
              ? body.targetUserId || null
              : existing.targetUserId
            : null,
        isGlobalPriority:
          body.isGlobalPriority !== undefined ? Boolean(body.isGlobalPriority) : existing.isGlobalPriority,
        startDate: nextStartDate,
        endDate: nextEndDate,
        repeatMode: nextRepeatMode,
        repeatWeekdays:
          body.repeatWeekdays !== undefined && Array.isArray(body.repeatWeekdays)
            ? body.repeatWeekdays.map(Number).filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6)
            : existing.repeatWeekdays,
        active: body.active !== undefined ? Boolean(body.active) : existing.active,
        updatedAt: new Date(),
      })
      .where(eq(schema.dailyWelcomeMessages.id, id))
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "daily_welcome.update",
      entity: "daily_welcome_messages",
      entityId: id,
      before: existing,
      after: updated,
    });

    return NextResponse.json({ message: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "ID requerido" }, { status: 400 });

    const [existing] = await db
      .select()
      .from(schema.dailyWelcomeMessages)
      .where(eq(schema.dailyWelcomeMessages.id, id))
      .limit(1);
    if (!existing) return NextResponse.json({ error: "Cartel no encontrado" }, { status: 404 });

    await db.delete(schema.dailyWelcomeMessages).where(eq(schema.dailyWelcomeMessages.id, id));

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "daily_welcome.delete",
      entity: "daily_welcome_messages",
      entityId: id,
      before: existing,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
