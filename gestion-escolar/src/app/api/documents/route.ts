import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { and, desc, eq, isNull } from "drizzle-orm";

const UPLOADS_DIR = path.join(process.cwd(), "uploads");

const INSTRUCTIVO_BY_ROLE: Record<string, { title: string; filename: string; roleLabel: string }> = {
  conduccion: {
    title: "Instructivo Oficial de Uso — Perfil Conducción (EES N° 45)",
    filename: "Instructivo_Conduccion_EES45.pdf",
    roleLabel: "Conducción",
  },
  docente: {
    title: "Instructivo Oficial de Uso — Perfil Docente (EES N° 45)",
    filename: "Instructivo_Docente_EES45.pdf",
    roleLabel: "Docente",
  },
  preceptor: {
    title: "Instructivo Oficial de Uso — Perfil Preceptor (EES N° 45)",
    filename: "Instructivo_Preceptor_EES45.pdf",
    roleLabel: "Preceptor",
  },
  eoe: {
    title: "Instructivo Oficial de Uso — Perfil EOE (EES N° 45)",
    filename: "Instructivo_EOE_EES45.pdf",
    roleLabel: "EOE",
  },
  familia: {
    title: "Instructivo Oficial de Uso — Perfil Familias (EES N° 45)",
    filename: "Instructivo_Familias_EES45.pdf",
    roleLabel: "Familias",
  },
};

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(req.url);
    const instructivoRole = searchParams.get("instructivoRole");
    if (instructivoRole !== null) {
      const meta = INSTRUCTIVO_BY_ROLE[instructivoRole];
      if (!meta || instructivoRole !== user.role) {
        return NextResponse.json(
          { error: "Acceso denegado: solo podés descargar el instructivo correspondiente a tu propio rol." },
          { status: 403 }
        );
      }
      const instructivoPath = path.join(UPLOADS_DIR, "instructivos", meta.filename);
      if (!fs.existsSync(instructivoPath)) {
        return NextResponse.json({ error: "Instructivo no encontrado en el servidor" }, { status: 404 });
      }
      const buf = fs.readFileSync(instructivoPath);
      return new NextResponse(buf, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${meta.filename}"`,
          "Cache-Control": "private, no-store",
        },
      });
    }

    const area = searchParams.get("area") ?? "biblioteca";

    // Restricción real en servidor: NORMATIVA sólo Conducción, Docentes y Preceptores
    if (area === "normativa" && !["conduccion", "docente", "preceptor"].includes(user.role)) {
      return NextResponse.json(
        { error: "Acceso denegado: la sección Normativa es exclusiva para Conducción, Docentes y Preceptores" },
        { status: 403 },
      );
    }

    const db = await getDb();

    // Fase 3 Punto 2: Asegurar que el documento oficial "AIC EES45" esté disponible en Normativa para visualización y descarga
    if (area === "normativa") {
      const existingNorms = await db
        .select()
        .from(schema.documents)
        .where(and(eq(schema.documents.area, "normativa"), isNull(schema.documents.deletedAt)));
      const hasAic = existingNorms.some(
        (d) =>
          d.filename.toUpperCase().includes("AIC") ||
          d.title.toUpperCase().includes("AIC EES45") ||
          d.storagePath.includes("AIC_EES45"),
      );
      if (!hasAic) {
        const publicAic = path.join(process.cwd(), "public", "AIC_EES45.pdf");
        const normDir = path.join(UPLOADS_DIR, "normativa");
        const destAic = path.join(normDir, "AIC_EES45.pdf");
        if (fs.existsSync(publicAic)) {
          fs.mkdirSync(normDir, { recursive: true });
          if (!fs.existsSync(destAic)) {
            fs.copyFileSync(publicAic, destAic);
          }
          const stat = fs.statSync(destAic);
          await db.insert(schema.documents).values({
            area: "normativa",
            category: "Normativa institucional",
            title: "AIC EES45 — Acuerdos Institucionales de Convivencia",
            description: "Acuerdos Institucionales de Convivencia vigentes de la E.E.S. N° 45 (Almirante Brown).",
            filename: "AIC EES45.pdf",
            mime: "application/pdf",
            size: stat.size,
            storagePath: "normativa/AIC_EES45.pdf",
            uploadedBy: user.id,
          });
        }
      }
    }

    const items = await db
      .select()
      .from(schema.documents)
      .where(and(eq(schema.documents.area, area), isNull(schema.documents.deletedAt)))
      .orderBy(desc(schema.documents.createdAt));

    const ownMeta = INSTRUCTIVO_BY_ROLE[user.role];
    const filteredDocs = items.filter((doc) => {
      const fn = (doc.filename ?? "").toLowerCase();
      if (!fn.includes("instructivo_")) return true;
      return ownMeta ? fn === ownMeta.filename.toLowerCase() : false;
    });

    const myInstructivo =
      area === "biblioteca" && ownMeta
        ? {
            role: user.role,
            roleLabel: ownMeta.roleLabel,
            title: ownMeta.title,
            filename: ownMeta.filename,
            url: `/api/documents?instructivoRole=${encodeURIComponent(user.role)}`,
          }
        : null;

    return NextResponse.json({
      area,
      canUpload:
        user.role !== "familia" &&
        user.role !== "estudiante" &&
        (area !== "normativa" || user.role === "conduccion"),
      role: user.role,
      myInstructivo,
      documents: filteredDocs,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "docente", "eoe"]);
    const formData = await req.formData();
    const area = String(formData.get("area") ?? "biblioteca");
    const category = String(formData.get("category") ?? "Otros");
    const title = String(formData.get("title") ?? "").trim();
    const description = String(formData.get("description") ?? "").trim();
    const file = formData.get("file") as File | null;

    if (area === "normativa" && user.role !== "conduccion") {
      return NextResponse.json({ error: "Sólo Conducción puede cargar documentos en Normativa" }, { status: 403 });
    }
    if (!file || !title) {
      return NextResponse.json({ error: "Título y archivo PDF son requeridos" }, { status: 400 });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const relPath = `${area}/${safeName}`;
    const absDir = path.join(UPLOADS_DIR, area);
    fs.mkdirSync(absDir, { recursive: true });
    fs.writeFileSync(path.join(absDir, safeName), buf);

    const db = await getDb();
    const [doc] = await db
      .insert(schema.documents)
      .values({
        area,
        category,
        title,
        description: description || null,
        filename: file.name,
        mime: file.type || "application/pdf",
        size: buf.length,
        storagePath: relPath,
        uploadedBy: user.id,
      })
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "document.upload",
      entity: "documents",
      entityId: doc.id,
      after: { area, category, title, filename: file.name },
    });

    return NextResponse.json({ document: doc }, { status: 201 });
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
    const [doc] = await db.select().from(schema.documents).where(eq(schema.documents.id, id)).limit(1);
    if (!doc) return NextResponse.json({ error: "Documento no encontrado" }, { status: 404 });

    await db.update(schema.documents).set({ deletedAt: new Date() }).where(eq(schema.documents.id, id));
    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "document.delete",
      entity: "documents",
      entityId: id,
      before: { title: doc.title, area: doc.area },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
