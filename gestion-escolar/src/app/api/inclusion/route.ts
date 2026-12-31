import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, canAccessStudent } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { and, desc, eq, isNull } from "drizzle-orm";

const UPLOADS_DIR = path.join(process.cwd(), "uploads");

export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "eoe", "preceptor", "docente"]);
    const { searchParams } = new URL(req.url);
    const studentId = searchParams.get("studentId");
    const db = await getDb();

    if (studentId) {
      if (!(await canAccessStudent(user, studentId))) {
        return NextResponse.json({ error: "No autorizado para consultar este estudiante" }, { status: 403 });
      }
      const [stu] = await db
        .select({
          id: schema.students.id,
          hasInclusionProject: schema.students.hasInclusionProject,
          inclusionNotes: schema.students.inclusionNotes,
        })
        .from(schema.students)
        .where(eq(schema.students.id, studentId))
        .limit(1);
      if (!stu) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

      const docs = await db
        .select()
        .from(schema.studentInclusionDocuments)
        .where(
          and(
            eq(schema.studentInclusionDocuments.studentId, studentId),
            isNull(schema.studentInclusionDocuments.deletedAt),
          ),
        )
        .orderBy(desc(schema.studentInclusionDocuments.createdAt));

      return NextResponse.json({
        studentId,
        hasInclusionProject: stu.hasInclusionProject,
        inclusionNotes: stu.inclusionNotes,
        documents: docs,
      });
    }

    // Listado general de estudiantes con Proyecto de Inclusión (para panel EOE / Conducción)
    await requireUser(["conduccion", "eoe", "preceptor"]);
    const inclusionStudents = await db
      .select({
        id: schema.students.id,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
        hasInclusionProject: schema.students.hasInclusionProject,
        inclusionNotes: schema.students.inclusionNotes,
      })
      .from(schema.students)
      .where(and(eq(schema.students.hasInclusionProject, true), isNull(schema.students.deletedAt)));

    const allDocs = await db
      .select()
      .from(schema.studentInclusionDocuments)
      .where(isNull(schema.studentInclusionDocuments.deletedAt))
      .orderBy(desc(schema.studentInclusionDocuments.createdAt));

    return NextResponse.json({
      students: inclusionStudents,
      documents: allDocs,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["eoe", "conduccion"]);
    const body = (await req.json()) as {
      studentId: string;
      hasInclusionProject: boolean;
      inclusionNotes?: string | null;
    };
    if (!body.studentId || typeof body.hasInclusionProject !== "boolean") {
      return NextResponse.json({ error: "studentId y hasInclusionProject son requeridos" }, { status: 400 });
    }

    const db = await getDb();
    const [before] = await db
      .select({
        hasInclusionProject: schema.students.hasInclusionProject,
        inclusionNotes: schema.students.inclusionNotes,
      })
      .from(schema.students)
      .where(eq(schema.students.id, body.studentId))
      .limit(1);
    if (!before) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

    const [updated] = await db
      .update(schema.students)
      .set({
        hasInclusionProject: body.hasInclusionProject,
        inclusionNotes: body.inclusionNotes !== undefined ? body.inclusionNotes : before.inclusionNotes,
        updatedAt: new Date(),
      })
      .where(eq(schema.students.id, body.studentId))
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "eoe.inclusion_project.update",
      entity: "students",
      entityId: body.studentId,
      before,
      after: {
        hasInclusionProject: updated.hasInclusionProject,
        inclusionNotes: updated.inclusionNotes,
      },
    });

    return NextResponse.json({
      ok: true,
      hasInclusionProject: updated.hasInclusionProject,
      inclusionNotes: updated.inclusionNotes,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["eoe", "conduccion"]);
    const formData = await req.formData();
    const studentId = String(formData.get("studentId") ?? "").trim();
    const title = String(formData.get("title") ?? "").trim();
    const description = String(formData.get("description") ?? "").trim();
    const file = formData.get("file") as File | null;

    if (!studentId || !title || !file) {
      return NextResponse.json({ error: "Estudiante, título y archivo son requeridos" }, { status: 400 });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const relPath = `inclusion/${safeName}`;
    const absDir = path.join(UPLOADS_DIR, "inclusion");
    fs.mkdirSync(absDir, { recursive: true });
    fs.writeFileSync(path.join(absDir, safeName), buf);

    const db = await getDb();
    // Asegurar que el estudiante quede marcado con Proyecto de Inclusión activo al subirle documentación
    await db
      .update(schema.students)
      .set({ hasInclusionProject: true, updatedAt: new Date() })
      .where(eq(schema.students.id, studentId));

    const [doc] = await db
      .insert(schema.studentInclusionDocuments)
      .values({
        studentId,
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
      action: "eoe.inclusion_document.upload",
      entity: "student_inclusion_documents",
      entityId: doc.id,
      after: { studentId, title, filename: file.name },
    });

    return NextResponse.json({ document: doc }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireUser(["eoe", "conduccion"]);
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });

    const db = await getDb();
    await db
      .update(schema.studentInclusionDocuments)
      .set({ deletedAt: new Date() })
      .where(eq(schema.studentInclusionDocuments.id, id));

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "eoe.inclusion_document.delete",
      entity: "student_inclusion_documents",
      entityId: id,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
