import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, canAccessStudent } from "@/lib/rbac";
import { and, eq, isNull } from "drizzle-orm";

const UPLOADS_DIR = path.join(process.cwd(), "uploads");

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(["conduccion", "eoe", "docente", "preceptor"]);
    const { id } = await params;
    const db = await getDb();

    const [doc] = await db
      .select()
      .from(schema.studentInclusionDocuments)
      .where(and(eq(schema.studentInclusionDocuments.id, id), isNull(schema.studentInclusionDocuments.deletedAt)))
      .limit(1);

    if (!doc) return NextResponse.json({ error: "Documento de inclusión no encontrado" }, { status: 404 });

    if (!(await canAccessStudent(user, doc.studentId))) {
      return NextResponse.json(
        { error: "No tiene permisos para descargar documentación de estudiantes fuera de sus cursos" },
        { status: 403 },
      );
    }

    const fullPath = path.resolve(UPLOADS_DIR, doc.storagePath);
    if (!fullPath.startsWith(path.resolve(UPLOADS_DIR)) || !fs.existsSync(fullPath)) {
      return NextResponse.json({ error: "Archivo no disponible en almacenamiento" }, { status: 404 });
    }

    const buf = fs.readFileSync(fullPath);
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": doc.mime || "application/pdf",
        "Content-Disposition": `attachment; filename="${doc.filename}"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
