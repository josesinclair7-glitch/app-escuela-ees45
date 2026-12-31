import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { and, eq, isNull } from "drizzle-orm";

const UPLOADS_DIR = path.join(process.cwd(), "uploads");

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const db = await getDb();
    const [doc] = await db
      .select()
      .from(schema.documents)
      .where(and(eq(schema.documents.id, id), isNull(schema.documents.deletedAt)))
      .limit(1);

    if (!doc) return NextResponse.json({ error: "Documento no encontrado" }, { status: 404 });

    if (doc.area === "normativa" && !["conduccion", "docente", "preceptor"].includes(user.role)) {
      return NextResponse.json(
        { error: "Acceso denegado a documentación interna de Normativa" },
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
        "Content-Disposition": `inline; filename="${doc.filename}"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
