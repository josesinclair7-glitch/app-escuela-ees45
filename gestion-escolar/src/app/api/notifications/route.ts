import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { and, desc, eq, isNull } from "drizzle-orm";

export async function GET() {
  try {
    const user = await requireUser();
    const db = await getDb();
    const items = await db
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.userId, user.id))
      .orderBy(desc(schema.notifications.createdAt))
      .limit(40);
    const unreadCount = items.filter((i) => !i.readAt).length;
    return NextResponse.json({ items, unreadCount });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireUser();
    const db = await getDb();
    const body = await req.json().catch(() => ({}));
    if (body.id) {
      await db
        .update(schema.notifications)
        .set({ readAt: new Date() })
        .where(and(eq(schema.notifications.id, body.id), eq(schema.notifications.userId, user.id)));
    } else {
      await db
        .update(schema.notifications)
        .set({ readAt: new Date() })
        .where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt)));
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = await req.json();
    const token = String(body.pushToken ?? "").trim();
    if (!token) return NextResponse.json({ error: "pushToken requerido" }, { status: 400 });

    const db = await getDb();
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, user.id)).limit(1);
    const existing = Array.isArray(u?.pushTokens) ? (u.pushTokens as string[]) : [];
    const updated = [...new Set([...existing, token])];
    await db.update(schema.users).set({ pushTokens: updated }).where(eq(schema.users.id, user.id));
    return NextResponse.json({ ok: true, count: updated.length });
  } catch (err) {
    return handleApiError(err);
  }
}
