import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getDb, schema } from "@/db";
import {
  requireUser,
  handleApiError,
  getLinkedStudentIds,
  getTeacherCourseSubjectIds,
} from "@/lib/rbac";
import { and, eq, isNull } from "drizzle-orm";

const UPLOADS_BASE = path.join(process.cwd(), "uploads");

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(["conduccion", "docente", "preceptor", "familia", "estudiante"]);
    const { id } = await params;
    const db = await getDb();

    const [post] = await db
      .select()
      .from(schema.virtualClassroomPosts)
      .where(and(eq(schema.virtualClassroomPosts.id, id), isNull(schema.virtualClassroomPosts.deletedAt)))
      .limit(1);

    if (!post || !post.pdfStoragePath) {
      return NextResponse.json({ error: "Archivo PDF no encontrado." }, { status: 404 });
    }

    if (user.role === "docente") {
      const myIds = await getTeacherCourseSubjectIds(user);
      if (!myIds.includes(post.courseSubjectId)) {
        return NextResponse.json({ error: "No autorizado para descargar este archivo." }, { status: 403 });
      }
    } else if (user.role === "familia" || user.role === "estudiante") {
      if (post.targetType !== "curso") {
        const linked = await getLinkedStudentIds(user.id);
        const targets = Array.isArray(post.targetStudentIds) ? (post.targetStudentIds as string[]) : [];
        if (!linked.some((sid) => targets.includes(sid))) {
          return NextResponse.json({ error: "No autorizado para descargar este archivo." }, { status: 403 });
        }
      }
    }

    const absPath = path.join(UPLOADS_BASE, post.pdfStoragePath);
    if (!fs.existsSync(absPath)) {
      return NextResponse.json({ error: "El archivo PDF no está disponible en el servidor." }, { status: 404 });
    }

    const buf = fs.readFileSync(absPath);
    const safeDownloadName = (post.pdfFilename || "actividad.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
    return new NextResponse(buf, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeDownloadName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
