import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, getLinkedStudentIds } from "@/lib/rbac";
import { and, eq, inArray } from "drizzle-orm";

const UPLOADS_DIR = path.join(process.cwd(), "uploads");

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const db = await getDb();

    const [act] = await db
      .select()
      .from(schema.teacherActivities)
      .where(eq(schema.teacherActivities.id, id))
      .limit(1);

    if (!act || !act.storagePath) {
      return NextResponse.json({ error: "Archivo de actividad no encontrado" }, { status: 404 });
    }

    if (user.role === "familia") {
      const linked = await getLinkedStudentIds(user.id);
      if (!linked.length) return NextResponse.json({ error: "No autorizado" }, { status: 403 });
      if (act.targetType === "estudiante") {
        if (!act.studentId || !linked.includes(act.studentId)) {
          return NextResponse.json({ error: "No autorizado" }, { status: 403 });
        }
      } else {
        const enrs = await db
          .select({ sectionId: schema.enrollments.sectionId })
          .from(schema.enrollments)
          .where(and(inArray(schema.enrollments.studentId, linked), eq(schema.enrollments.status, "activa")));
        if (!enrs.some((e) => e.sectionId === act.sectionId)) {
          return NextResponse.json({ error: "No autorizado" }, { status: 403 });
        }
      }
    } else if (user.role === "docente" && act.teacherUserId !== user.id) {
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const fullPath = path.resolve(UPLOADS_DIR, act.storagePath);
    if (!fullPath.startsWith(path.resolve(UPLOADS_DIR)) || !fs.existsSync(fullPath)) {
      return NextResponse.json({ error: "Archivo no disponible en almacenamiento" }, { status: 404 });
    }

    const buf = fs.readFileSync(fullPath);
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": act.mime || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${act.filename ?? "actividad"}"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
