import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getDb, schema } from "@/db";
import {
  requireUser,
  handleApiError,
  getAccessibleSectionIds,
  getTeacherCourseSubjectIds,
  getLinkedStudentIds,
} from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

export const dynamic = "force-dynamic";

const MAX_PDF_BYTES = 5 * 1024 * 1024; // 5 MB estricto
const UPLOADS_DIR = path.join(process.cwd(), "uploads", "aula-virtual");

function validateDriveUrl(raw: string | null | undefined): string | null {
  const clean = String(raw ?? "").trim();
  if (!clean) return null;
  if (!/^https?:\/\//i.test(clean)) {
    throw new Error("El enlace de Google Drive debe comenzar con https://");
  }
  return clean;
}

function buildScopeLabel(
  targetType: string,
  targetStudentIds: string[],
  studentMap: Map<string, { lastName: string; firstName: string }>,
): string {
  if (targetType === "individual" && targetStudentIds.length > 0) {
    const stu = studentMap.get(targetStudentIds[0]);
    return stu ? `Individual: ${stu.lastName}` : "Individual: 1 estudiante";
  }
  if (targetType === "grupo" && targetStudentIds.length > 0) {
    return `Grupo: ${targetStudentIds.length} estudiante${targetStudentIds.length === 1 ? "" : "s"}`;
  }
  return "Todo el curso";
}

async function getAccessibleCourseSubjectIdsForUser(user: Awaited<ReturnType<typeof requireUser>>) {
  const db = await getDb();
  const [activeCycle] = await db
    .select()
    .from(schema.schoolYears)
    .where(eq(schema.schoolYears.status, "activo"))
    .limit(1);
  if (!activeCycle) return { activeCycle: null, csIds: [] as string[], linkedStudentIds: [] as string[] };

  if (user.role === "conduccion") {
    const rows = await db
      .select({ id: schema.courseSubjects.id })
      .from(schema.courseSubjects)
      .where(eq(schema.courseSubjects.schoolYearId, activeCycle.id));
    return { activeCycle, csIds: rows.map((r) => r.id), linkedStudentIds: [] };
  }

  if (user.role === "docente") {
    const ids = await getTeacherCourseSubjectIds(user);
    return { activeCycle, csIds: ids, linkedStudentIds: [] };
  }

  if (user.role === "preceptor") {
    const secIds = await getAccessibleSectionIds(user);
    if (secIds !== null && secIds.length === 0) {
      return { activeCycle, csIds: [], linkedStudentIds: [] };
    }
    const rows = await db
      .select({ id: schema.courseSubjects.id })
      .from(schema.courseSubjects)
      .where(
        secIds === null
          ? eq(schema.courseSubjects.schoolYearId, activeCycle.id)
          : and(
              eq(schema.courseSubjects.schoolYearId, activeCycle.id),
              inArray(schema.courseSubjects.sectionId, secIds),
            ),
      );
    return { activeCycle, csIds: rows.map((r) => r.id), linkedStudentIds: [] };
  }

  // Estudiante o Familia
  const linkedIds = await getLinkedStudentIds(user.id);
  if (linkedIds.length === 0) return { activeCycle, csIds: [], linkedStudentIds: [] };

  const enrs = await db
    .select({ sectionId: schema.enrollments.sectionId })
    .from(schema.enrollments)
    .where(
      and(
        eq(schema.enrollments.schoolYearId, activeCycle.id),
        eq(schema.enrollments.status, "activa"),
        inArray(schema.enrollments.studentId, linkedIds),
      ),
    );
  const secIds = [...new Set(enrs.map((e) => e.sectionId))];
  if (secIds.length === 0) return { activeCycle, csIds: [], linkedStudentIds: linkedIds };

  const rows = await db
    .select({ id: schema.courseSubjects.id })
    .from(schema.courseSubjects)
    .where(
      and(
        eq(schema.courseSubjects.schoolYearId, activeCycle.id),
        inArray(schema.courseSubjects.sectionId, secIds),
      ),
    );
  return { activeCycle, csIds: rows.map((r) => r.id), linkedStudentIds: linkedIds };
}

export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "docente", "preceptor", "familia", "estudiante"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const courseSubjectId = searchParams.get("courseSubjectId");

    const { activeCycle, csIds, linkedStudentIds } = await getAccessibleCourseSubjectIdsForUser(user);
    const canEditAny = user.role === "docente" || user.role === "conduccion";

    if (!activeCycle || csIds.length === 0) {
      return NextResponse.json({
        role: user.role,
        canEdit: canEditAny,
        classrooms: [],
        posts: [],
        roster: [],
        selectedClassroom: null,
      });
    }

    const csMetaRows = await db
      .select({
        id: schema.courseSubjects.id,
        sectionId: schema.sections.id,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        shift: schema.sections.shift,
        subjectName: schema.subjects.name,
        subjectCode: schema.subjects.code,
        teacherLastName: schema.staff.lastName,
        teacherFirstName: schema.staff.firstName,
      })
      .from(schema.courseSubjects)
      .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .leftJoin(
        schema.teachingAssignments,
        and(
          eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id),
          eq(schema.teachingAssignments.active, true),
        ),
      )
      .leftJoin(schema.staff, eq(schema.staff.id, schema.teachingAssignments.staffId))
      .where(inArray(schema.courseSubjects.id, csIds))
      .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionLetter), asc(schema.subjects.name));

    // Deduplicar por courseSubjectId (en caso de múltiples asignaciones docentes)
    const classroomMap = new Map<
      string,
      {
        courseSubjectId: string;
        sectionId: string;
        courseLabel: string;
        shift: string;
        yearLevel: number;
        subjectName: string;
        subjectCode: string | null;
        teacherName: string;
      }
    >();
    for (const r of csMetaRows) {
      const teacher = r.teacherLastName ? `${r.teacherLastName}, ${r.teacherFirstName ?? ""}`.trim() : "A designar";
      if (!classroomMap.has(r.id)) {
        classroomMap.set(r.id, {
          courseSubjectId: r.id,
          sectionId: r.sectionId,
          courseLabel: `${r.yearLevel}° ${r.divisionLetter}`,
          shift: r.shift,
          yearLevel: r.yearLevel,
          subjectName: r.subjectName,
          subjectCode: r.subjectCode,
          teacherName: teacher,
        });
      }
    }

    const allPosts = await db
      .select()
      .from(schema.virtualClassroomPosts)
      .where(
        and(
          inArray(schema.virtualClassroomPosts.courseSubjectId, csIds),
          isNull(schema.virtualClassroomPosts.deletedAt),
        ),
      )
      .orderBy(desc(schema.virtualClassroomPosts.createdAt));

    const readRows = await db
      .select({ postId: schema.virtualClassroomReads.postId })
      .from(schema.virtualClassroomReads)
      .where(eq(schema.virtualClassroomReads.userId, user.id));
    const readSet = new Set(readRows.map((r) => r.postId));

    const isStudentOrFamily = user.role === "estudiante" || user.role === "familia";

    const isPostVisible = (p: typeof allPosts[number]) => {
      if (!isStudentOrFamily) return true;
      if (p.targetType === "curso") return true;
      const targets = Array.isArray(p.targetStudentIds) ? (p.targetStudentIds as string[]) : [];
      return linkedStudentIds.some((sid) => targets.includes(sid));
    };

    const visiblePostsAll = allPosts.filter(isPostVisible);

    const classrooms = [...classroomMap.values()].map((c) => {
      const cPosts = visiblePostsAll.filter((p) => p.courseSubjectId === c.courseSubjectId);
      const unreadCount = isStudentOrFamily ? cPosts.filter((p) => !readSet.has(p.id)).length : 0;
      return {
        ...c,
        totalPosts: cPosts.length,
        unreadCount,
        hasNewActivity: unreadCount > 0,
        lastPostAt: cPosts[0]?.createdAt ?? null,
      };
    });

    if (!courseSubjectId) {
      return NextResponse.json({
        role: user.role,
        canEdit: canEditAny,
        classrooms,
        posts: [],
        roster: [],
        selectedClassroom: null,
      });
    }

    const selectedClassroom = classrooms.find((c) => c.courseSubjectId === courseSubjectId);
    if (!selectedClassroom) {
      return NextResponse.json({ error: "No tenés acceso a esta Aula Virtual." }, { status: 403 });
    }

    // Matrícula del curso para selector de destinatarios y etiquetas de alcance
    const rosterRows = await db
      .select({
        id: schema.students.id,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
      })
      .from(schema.enrollments)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .where(
        and(
          eq(schema.enrollments.schoolYearId, activeCycle.id),
          eq(schema.enrollments.sectionId, selectedClassroom.sectionId),
          eq(schema.enrollments.status, "activa"),
          isNull(schema.students.deletedAt),
        ),
      )
      .orderBy(asc(schema.students.lastName), asc(schema.students.firstName));

    const studentMap = new Map(rosterRows.map((s) => [s.id, { lastName: s.lastName, firstName: s.firstName }]));

    const authorIds = [...new Set(visiblePostsAll.map((p) => p.authorUserId))];
    const authors = authorIds.length
      ? await db
          .select({ id: schema.users.id, name: schema.users.name })
          .from(schema.users)
          .where(inArray(schema.users.id, authorIds))
      : [];
    const authorMap = new Map(authors.map((a) => [a.id, a.name]));

    const posts = visiblePostsAll
      .filter((p) => p.courseSubjectId === courseSubjectId)
      .map((p) => {
        const targets = Array.isArray(p.targetStudentIds) ? (p.targetStudentIds as string[]) : [];
        return {
          id: p.id,
          title: p.title,
          body: p.body,
          targetType: p.targetType,
          targetStudentIds: targets,
          scopeLabel: buildScopeLabel(p.targetType, targets, studentMap),
          driveUrl: p.driveUrl,
          pdfFilename: p.pdfFilename,
          pdfSize: p.pdfSize,
          authorName: authorMap.get(p.authorUserId) ?? "Docente",
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
          isUnread: isStudentOrFamily && !readSet.has(p.id),
        };
      });

    return NextResponse.json({
      role: user.role,
      canEdit: canEditAny,
      classrooms,
      selectedClassroom,
      posts,
      roster: canEditAny ? rosterRows : [],
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion", "docente"]);
    const formData = await req.formData();

    const courseSubjectId = String(formData.get("courseSubjectId") ?? "").trim();
    const title = String(formData.get("title") ?? "").trim();
    const body = String(formData.get("body") ?? "").trim();
    const targetTypeRaw = String(formData.get("targetType") ?? "curso");
    const targetType =
      targetTypeRaw === "individual" || targetTypeRaw === "grupo" ? targetTypeRaw : "curso";
    const targetIdsRaw = String(formData.get("targetStudentIds") ?? "[]");
    const driveUrlRaw = String(formData.get("driveUrl") ?? "").trim();
    const file = formData.get("file") as File | null;

    if (!courseSubjectId || !title || !body) {
      return NextResponse.json(
        { error: "Título, consigna/contenido y Aula Virtual son obligatorios." },
        { status: 400 },
      );
    }

    if (user.role === "docente") {
      const myIds = await getTeacherCourseSubjectIds(user);
      if (!myIds.includes(courseSubjectId)) {
        return NextResponse.json(
          { error: "Solo podés publicar en tus aulas/materias asignadas." },
          { status: 403 },
        );
      }
    }

    let targetStudentIds: string[] = [];
    if (targetType !== "curso") {
      try {
        const parsed = JSON.parse(targetIdsRaw);
        targetStudentIds = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
      } catch {
        targetStudentIds = [];
      }
      if (targetStudentIds.length === 0) {
        return NextResponse.json(
          { error: "Seleccioná al menos un estudiante destinatario." },
          { status: 400 },
        );
      }
    }

    let driveUrl: string | null = null;
    try {
      driveUrl = validateDriveUrl(driveUrlRaw);
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }

    let pdfFilename: string | null = null;
    let pdfMime: string | null = null;
    let pdfSize: number | null = null;
    let pdfStoragePath: string | null = null;

    if (file && file.size > 0) {
      const lowerName = file.name.toLowerCase();
      if (!lowerName.endsWith(".pdf") && file.type !== "application/pdf") {
        return NextResponse.json({ error: "Solo se permiten archivos adjuntos en formato PDF." }, { status: 400 });
      }
      if (file.size > MAX_PDF_BYTES) {
        return NextResponse.json(
          {
            error: `El archivo PDF supera el límite máximo permitido de 5 MB (${(file.size / (1024 * 1024)).toFixed(2)} MB). Podés subirlo a Google Drive y pegar el enlace en el campo correspondiente.`,
          },
          { status: 400 },
        );
      }
      const buf = Buffer.from(await file.arrayBuffer());
      const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      fs.writeFileSync(path.join(UPLOADS_DIR, safeName), buf);
      pdfFilename = file.name;
      pdfMime = "application/pdf";
      pdfSize = buf.length;
      pdfStoragePath = `aula-virtual/${safeName}`;
    }

    const db = await getDb();
    const [cs] = await db
      .select()
      .from(schema.courseSubjects)
      .where(eq(schema.courseSubjects.id, courseSubjectId))
      .limit(1);
    if (!cs) return NextResponse.json({ error: "Aula Virtual no encontrada." }, { status: 404 });

    const [created] = await db
      .insert(schema.virtualClassroomPosts)
      .values({
        schoolYearId: cs.schoolYearId,
        sectionId: cs.sectionId,
        courseSubjectId,
        authorUserId: user.id,
        title,
        body,
        targetType,
        targetStudentIds,
        driveUrl,
        pdfFilename,
        pdfMime,
        pdfSize,
        pdfStoragePath,
      })
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "aula_virtual.post.create",
      entity: "virtual_classroom_posts",
      entityId: created.id,
      after: { title, targetType, count: targetStudentIds.length, hasPdf: Boolean(pdfFilename), hasDrive: Boolean(driveUrl) },
    });

    return NextResponse.json({ post: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion", "docente", "preceptor", "familia", "estudiante"]);
    const contentType = req.headers.get("content-type") ?? "";
    const db = await getDb();

    // Marcar publicaciones como leídas (JSON)
    if (contentType.includes("application/json")) {
      const json = await req.json();
      if (json.kind === "mark_read") {
        const postIds: string[] = Array.isArray(json.postIds) ? json.postIds : [];
        for (const pid of postIds) {
          await db
            .insert(schema.virtualClassroomReads)
            .values({ postId: pid, userId: user.id })
            .onConflictDoNothing();
        }
        return NextResponse.json({ ok: true });
      }
      return NextResponse.json({ error: "Operación no reconocida." }, { status: 400 });
    }

    // Edición de publicación (solo Docente asignado o Conducción)
    if (user.role !== "docente" && user.role !== "conduccion") {
      return NextResponse.json({ error: "Sin permisos para editar publicaciones." }, { status: 403 });
    }

    const formData = await req.formData();
    const id = String(formData.get("id") ?? "").trim();
    if (!id) return NextResponse.json({ error: "ID de publicación requerido." }, { status: 400 });

    const [existing] = await db
      .select()
      .from(schema.virtualClassroomPosts)
      .where(and(eq(schema.virtualClassroomPosts.id, id), isNull(schema.virtualClassroomPosts.deletedAt)))
      .limit(1);
    if (!existing) return NextResponse.json({ error: "Publicación no encontrada." }, { status: 404 });

    if (user.role === "docente") {
      const myIds = await getTeacherCourseSubjectIds(user);
      if (!myIds.includes(existing.courseSubjectId)) {
        return NextResponse.json({ error: "No podés editar publicaciones de otra materia." }, { status: 403 });
      }
    }

    const title = String(formData.get("title") ?? existing.title).trim();
    const body = String(formData.get("body") ?? existing.body).trim();
    const targetTypeRaw = String(formData.get("targetType") ?? existing.targetType);
    const targetType =
      targetTypeRaw === "individual" || targetTypeRaw === "grupo" ? targetTypeRaw : "curso";
    const targetIdsRaw = String(formData.get("targetStudentIds") ?? JSON.stringify(existing.targetStudentIds ?? []));
    const removePdf = String(formData.get("removePdf") ?? "") === "true";
    const driveUrlRaw = formData.has("driveUrl")
      ? String(formData.get("driveUrl") ?? "")
      : existing.driveUrl ?? "";
    const file = formData.get("file") as File | null;

    let targetStudentIds: string[] = [];
    if (targetType !== "curso") {
      try {
        const parsed = JSON.parse(targetIdsRaw);
        targetStudentIds = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
      } catch {
        targetStudentIds = [];
      }
      if (targetStudentIds.length === 0) {
        return NextResponse.json({ error: "Seleccioná al menos un estudiante destinatario." }, { status: 400 });
      }
    }

    let driveUrl: string | null = null;
    try {
      driveUrl = validateDriveUrl(driveUrlRaw);
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }

    let pdfFilename = removePdf ? null : existing.pdfFilename;
    let pdfMime = removePdf ? null : existing.pdfMime;
    let pdfSize = removePdf ? null : existing.pdfSize;
    let pdfStoragePath = removePdf ? null : existing.pdfStoragePath;

    if (file && file.size > 0) {
      const lowerName = file.name.toLowerCase();
      if (!lowerName.endsWith(".pdf") && file.type !== "application/pdf") {
        return NextResponse.json({ error: "Solo se permiten archivos PDF." }, { status: 400 });
      }
      if (file.size > MAX_PDF_BYTES) {
        return NextResponse.json(
          {
            error: `El archivo PDF supera el límite máximo permitido de 5 MB (${(file.size / (1024 * 1024)).toFixed(2)} MB).`,
          },
          { status: 400 },
        );
      }
      const buf = Buffer.from(await file.arrayBuffer());
      const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      fs.writeFileSync(path.join(UPLOADS_DIR, safeName), buf);
      pdfFilename = file.name;
      pdfMime = "application/pdf";
      pdfSize = buf.length;
      pdfStoragePath = `aula-virtual/${safeName}`;
    }

    const [updated] = await db
      .update(schema.virtualClassroomPosts)
      .set({
        title,
        body,
        targetType,
        targetStudentIds,
        driveUrl,
        pdfFilename,
        pdfMime,
        pdfSize,
        pdfStoragePath,
        updatedAt: new Date(),
      })
      .where(eq(schema.virtualClassroomPosts.id, id))
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "aula_virtual.post.update",
      entity: "virtual_classroom_posts",
      entityId: id,
    });

    return NextResponse.json({ post: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireUser(["conduccion", "docente"]);
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });

    const db = await getDb();
    const [existing] = await db
      .select()
      .from(schema.virtualClassroomPosts)
      .where(and(eq(schema.virtualClassroomPosts.id, id), isNull(schema.virtualClassroomPosts.deletedAt)))
      .limit(1);
    if (!existing) return NextResponse.json({ error: "Publicación no encontrada." }, { status: 404 });

    if (user.role === "docente") {
      const myIds = await getTeacherCourseSubjectIds(user);
      if (!myIds.includes(existing.courseSubjectId)) {
        return NextResponse.json({ error: "No podés eliminar publicaciones de otra materia." }, { status: 403 });
      }
    }

    await db
      .update(schema.virtualClassroomPosts)
      .set({ deletedAt: new Date() })
      .where(eq(schema.virtualClassroomPosts.id, id));

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "aula_virtual.post.delete",
      entity: "virtual_classroom_posts",
      entityId: id,
      before: { title: existing.title },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
