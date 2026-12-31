import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getDb, schema } from "@/db";
import {
  requireUser,
  handleApiError,
  getTeacherCourseSubjectIds,
  getLinkedStudentIds,
  assertTeacherCanEdit,
} from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { notifyUser } from "@/lib/notifications";
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";

const UPLOADS_DIR = path.join(process.cwd(), "uploads");

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const courseSubjectId = searchParams.get("courseSubjectId");

    if (user.role === "familia") {
      const linked = await getLinkedStudentIds(user.id);
      if (!linked.length) return NextResponse.json({ activities: [] });

      const enrs = await db
        .select({ sectionId: schema.enrollments.sectionId, studentId: schema.enrollments.studentId })
        .from(schema.enrollments)
        .where(and(inArray(schema.enrollments.studentId, linked), eq(schema.enrollments.status, "activa")));
      const secIds = [...new Set(enrs.map((e) => e.sectionId))];

      const cond =
        secIds.length > 0
          ? or(
              and(eq(schema.teacherActivities.targetType, "curso"), inArray(schema.teacherActivities.sectionId, secIds)),
              inArray(schema.teacherActivities.studentId, linked),
            )
          : inArray(schema.teacherActivities.studentId, linked);

      const rows = await db
        .select({
          id: schema.teacherActivities.id,
          title: schema.teacherActivities.title,
          description: schema.teacherActivities.description,
          targetType: schema.teacherActivities.targetType,
          studentId: schema.teacherActivities.studentId,
          filename: schema.teacherActivities.filename,
          size: schema.teacherActivities.size,
          createdAt: schema.teacherActivities.createdAt,
          subjectName: schema.subjects.name,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          teacherName: schema.users.name,
        })
        .from(schema.teacherActivities)
        .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teacherActivities.courseSubjectId))
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
        .innerJoin(schema.sections, eq(schema.sections.id, schema.teacherActivities.sectionId))
        .innerJoin(schema.users, eq(schema.users.id, schema.teacherActivities.teacherUserId))
        .where(cond)
        .orderBy(desc(schema.teacherActivities.createdAt))
        .limit(50);

      return NextResponse.json({ activities: rows });
    }

    const conds = [];
    if (user.role === "docente") {
      conds.push(eq(schema.teacherActivities.teacherUserId, user.id));
    }
    if (courseSubjectId) {
      conds.push(eq(schema.teacherActivities.courseSubjectId, courseSubjectId));
    }

    const rows = await db
      .select({
        id: schema.teacherActivities.id,
        courseSubjectId: schema.teacherActivities.courseSubjectId,
        sectionId: schema.teacherActivities.sectionId,
        targetType: schema.teacherActivities.targetType,
        studentId: schema.teacherActivities.studentId,
        title: schema.teacherActivities.title,
        description: schema.teacherActivities.description,
        filename: schema.teacherActivities.filename,
        size: schema.teacherActivities.size,
        createdAt: schema.teacherActivities.createdAt,
        subjectName: schema.subjects.name,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        studentLastName: schema.students.lastName,
        studentFirstName: schema.students.firstName,
      })
      .from(schema.teacherActivities)
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teacherActivities.courseSubjectId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.teacherActivities.sectionId))
      .leftJoin(schema.students, eq(schema.students.id, schema.teacherActivities.studentId))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(schema.teacherActivities.createdAt))
      .limit(60);

    return NextResponse.json({ activities: rows });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["docente", "conduccion"]);
    await assertTeacherCanEdit(user);
    const formData = await req.formData();
    const courseSubjectId = String(formData.get("courseSubjectId") ?? "").trim();
    const targetType = String(formData.get("targetType") ?? "curso") === "estudiante" ? "estudiante" : "curso";
    const studentId = String(formData.get("studentId") ?? "").trim() || null;
    const title = String(formData.get("title") ?? "").trim();
    const description = String(formData.get("description") ?? "").trim();
    const file = formData.get("file") as File | null;

    if (!courseSubjectId || !title) {
      return NextResponse.json({ error: "Materia y título de la actividad son requeridos" }, { status: 400 });
    }
    if (targetType === "estudiante" && !studentId) {
      return NextResponse.json({ error: "Debe seleccionar el estudiante destinatario" }, { status: 400 });
    }

    if (user.role === "docente") {
      const myCs = await getTeacherCourseSubjectIds(user);
      if (!myCs.includes(courseSubjectId)) {
        return NextResponse.json({ error: "No tiene asignada esta materia" }, { status: 403 });
      }
    }

    const db = await getDb();
    const [cs] = await db
      .select({
        id: schema.courseSubjects.id,
        schoolYearId: schema.courseSubjects.schoolYearId,
        sectionId: schema.courseSubjects.sectionId,
        subjectName: schema.subjects.name,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
      })
      .from(schema.courseSubjects)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
      .where(eq(schema.courseSubjects.id, courseSubjectId))
      .limit(1);

    if (!cs) return NextResponse.json({ error: "Materia no encontrada" }, { status: 404 });

    let filename: string | null = null;
    let mime: string | null = null;
    let size: number | null = null;
    let storagePath: string | null = null;

    if (file && file.size > 0) {
      const buf = Buffer.from(await file.arrayBuffer());
      const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      storagePath = `actividades/${safeName}`;
      const absDir = path.join(UPLOADS_DIR, "actividades");
      fs.mkdirSync(absDir, { recursive: true });
      fs.writeFileSync(path.join(absDir, safeName), buf);
      filename = file.name;
      mime = file.type || "application/octet-stream";
      size = buf.length;
    }

    const [created] = await db
      .insert(schema.teacherActivities)
      .values({
        schoolYearId: cs.schoolYearId,
        sectionId: cs.sectionId,
        courseSubjectId: cs.id,
        targetType,
        studentId: targetType === "estudiante" ? studentId : null,
        teacherUserId: user.id,
        title,
        description: description || null,
        filename,
        mime,
        size,
        storagePath,
      })
      .returning();

    // Notificar a cuentas familiares vinculadas de los destinatarios
    let targetStudentIds: string[] = [];
    if (targetType === "estudiante" && studentId) {
      targetStudentIds = [studentId];
    } else {
      const enr = await db
        .select({ studentId: schema.enrollments.studentId })
        .from(schema.enrollments)
        .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
        .where(
          and(
            eq(schema.enrollments.sectionId, cs.sectionId),
            eq(schema.enrollments.status, "activa"),
            isNull(schema.students.deletedAt),
          ),
        );
      targetStudentIds = enr.map((e) => e.studentId);
    }

    if (targetStudentIds.length > 0) {
      const links = await db
        .select({ userId: schema.familyLinks.userId })
        .from(schema.familyLinks)
        .where(and(inArray(schema.familyLinks.studentId, targetStudentIds), eq(schema.familyLinks.status, "aprobado")));

      const uniqueUsers = [...new Set(links.map((l) => l.userId))];
      for (const uid of uniqueUsers) {
        await notifyUser({
          userId: uid,
          type: "actividad_docente",
          title: `Nueva actividad en ${cs.subjectName} (${cs.yearLevel}° ${cs.divisionLetter})`,
          body: title,
          link: "/familias",
        });
      }
    }

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "teacher_activity.send",
      entity: "teacher_activities",
      entityId: created.id,
      after: { courseSubjectId, targetType, studentId, title, filename },
    });

    return NextResponse.json({ activity: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
