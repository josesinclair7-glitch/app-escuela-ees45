import { NextResponse } from "next/server";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import fs from "node:fs";
import path from "node:path";
import { getDb, schema } from "@/db";
import {
  canAccessStudent,
  getAccessibleSectionIds,
  handleApiError,
  requireUser,
} from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { syncDesvinculadoFromAttendance } from "@/lib/ppi-desvinculado";

const VALID_CLASSIFICATIONS = ["PPI", "CUD"] as const;
type PpiClassification = (typeof VALID_CLASSIFICATIONS)[number];

const PPI_ACTIVITIES_DIR = path.join(process.cwd(), "uploads", "ppi-activities");

export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "docente", "eoe"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);

    // Descarga segura de actividad específica subida para estudiante PPI
    const downloadActivityId = searchParams.get("downloadActivityId");
    if (downloadActivityId) {
      const [act] = await db
        .select()
        .from(schema.ppiStudentActivities)
        .where(eq(schema.ppiStudentActivities.id, downloadActivityId))
        .limit(1);
      if (!act || !act.storagePath) {
        return NextResponse.json({ error: "Archivo de actividad no encontrado" }, { status: 404 });
      }
      const allowed = await canAccessStudent(user, act.studentId);
      if (!allowed) {
        return NextResponse.json({ error: "Sin acceso a este estudiante" }, { status: 403 });
      }
      if (!fs.existsSync(act.storagePath)) {
        return NextResponse.json({ error: "El archivo no existe en disco" }, { status: 404 });
      }
      const buf = fs.readFileSync(act.storagePath);
      return new NextResponse(buf, {
        headers: {
          "Content-Type": act.mime || "application/octet-stream",
          "Content-Disposition": `attachment; filename="${act.filename || "actividad"}"`,
        },
      });
    }

    const [activeYear] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);

    if (activeYear) {
      await syncDesvinculadoFromAttendance(activeYear.id);
    }

    const accessibleSectionIds = await getAccessibleSectionIds(user);

    const allSections = activeYear
      ? await db
          .select()
          .from(schema.sections)
          .where(
            and(
              eq(schema.sections.schoolYearId, activeYear.id),
              eq(schema.sections.status, "activa")
            )
          )
      : await db.select().from(schema.sections).where(eq(schema.sections.status, "activa"));

    const visibleSections =
      accessibleSectionIds === null
        ? allSections
        : allSections.filter((s) => accessibleSectionIds.includes(s.id));

    const sectionMap = new Map(allSections.map((s) => [s.id, s]));

    const enrollmentRows = activeYear
      ? await db
          .select({
            studentId: schema.students.id,
            legajo: schema.students.legajo,
            lastName: schema.students.lastName,
            firstName: schema.students.firstName,
            dni: schema.students.dni,
            birthDate: schema.students.birthDate,
            address: schema.students.address,
            locality: schema.students.locality,
            phone: schema.students.phone,
            mobile: schema.students.mobile,
            email: schema.students.email,
            entryDate: schema.students.entryDate,
            status: schema.students.status,
            hasInclusionProject: schema.students.hasInclusionProject,
            inclusionNotes: schema.students.inclusionNotes,
            sectionId: schema.enrollments.sectionId,
          })
          .from(schema.enrollments)
          .innerJoin(schema.students, eq(schema.enrollments.studentId, schema.students.id))
          .where(
            and(
              eq(schema.enrollments.schoolYearId, activeYear.id),
              isNull(schema.students.deletedAt)
            )
          )
      : [];

    const accessibleEnrollments =
      accessibleSectionIds === null
        ? enrollmentRows
        : enrollmentRows.filter((r) => accessibleSectionIds.includes(r.sectionId));

    const ppiProfiles = await db.select().from(schema.studentPpiProfiles);
    const ppiMap = new Map(ppiProfiles.map((p) => [p.studentId, p]));

    // Fase 15 Módulo 5: Incluir únicamente estudiantes con ficha PPI o CUD O marcados con hasInclusionProject (sin leyenda Desvinculado)
    const targetRows = accessibleEnrollments.filter((r) => {
      const ppi = ppiMap.get(r.studentId);
      if (ppi) return ppi.classification === "PPI" || ppi.classification === "CUD";
      return r.hasInclusionProject;
    });
    const targetStudentIds = targetRows.map((r) => r.studentId);

    // Datos sincronizados automáticamente para los estudiantes PPI
    const attendanceMap = new Map<
      string,
      {
        total: number;
        presentes: number;
        tardes: number;
        ausentesInjustificadas: number;
        ausentesJustificadas: number;
        retiros: number;
        lastDate: string | null;
      }
    >();
    const trajectoryMap = new Map<
      string,
      Array<{
        subjectName: string;
        yearLevel: number;
        edteState: string;
        owedFromPrevious: boolean;
        notes: string | null;
      }>
    >();
    const gradesMap = new Map<
      string,
      Array<{
        subjectName: string;
        c1Prelim: string | null;
        c1Close: number | null;
        c2Prelim: string | null;
        c2Intensif1c: string | null;
        c2Close: number | null;
        intensifDic: string | null;
        intensifFeb: string | null;
        finalGrade: string | null;
      }>
    >();
    const inclusionDocsMap = new Map<
      string,
      Array<{
        id: string;
        title: string;
        description: string | null;
        filename: string;
        size: number;
        createdAt: Date;
      }>
    >();
    const activitiesMap = new Map<
      string,
      Array<{
        id: string;
        subjectName: string | null;
        title: string;
        description: string | null;
        filename: string | null;
        size: number | null;
        teacherName: string;
        createdAt: Date;
      }>
    >();

    if (targetStudentIds.length > 0 && activeYear) {
      const attRows = await db
        .select()
        .from(schema.attendanceInstitutional)
        .where(
          and(
            eq(schema.attendanceInstitutional.schoolYearId, activeYear.id),
            inArray(schema.attendanceInstitutional.studentId, targetStudentIds)
          )
        );
      for (const row of attRows) {
        const cur = attendanceMap.get(row.studentId) ?? {
          total: 0,
          presentes: 0,
          tardes: 0,
          ausentesInjustificadas: 0,
          ausentesJustificadas: 0,
          retiros: 0,
          lastDate: null,
        };
        cur.total += 1;
        if (row.status === "presente") cur.presentes += 1;
        else if (row.status === "tarde") cur.tardes += 1;
        else if (row.status === "retiro_anticipado") cur.retiros += 1;
        else if (row.status === "ausente") {
          if (row.justified) cur.ausentesJustificadas += 1;
          else cur.ausentesInjustificadas += 1;
        }
        if (!cur.lastDate || row.date > cur.lastDate) cur.lastDate = row.date;
        attendanceMap.set(row.studentId, cur);
      }

      const trajRows = await db
        .select({
          studentId: schema.studentTrajectoryDefinitions.studentId,
          subjectName: schema.subjects.name,
          yearLevel: schema.studentTrajectoryDefinitions.yearLevel,
          edteState: schema.studentTrajectoryDefinitions.edteState,
          owedFromPrevious: schema.studentTrajectoryDefinitions.owedFromPrevious,
          notes: schema.studentTrajectoryDefinitions.notes,
        })
        .from(schema.studentTrajectoryDefinitions)
        .innerJoin(schema.subjects, eq(schema.studentTrajectoryDefinitions.subjectId, schema.subjects.id))
        .where(
          and(
            eq(schema.studentTrajectoryDefinitions.schoolYearId, activeYear.id),
            inArray(schema.studentTrajectoryDefinitions.studentId, targetStudentIds)
          )
        );
      for (const t of trajRows) {
        const list = trajectoryMap.get(t.studentId) ?? [];
        list.push({
          subjectName: t.subjectName,
          yearLevel: t.yearLevel,
          edteState: t.edteState,
          owedFromPrevious: t.owedFromPrevious,
          notes: t.notes,
        });
        trajectoryMap.set(t.studentId, list);
      }

      const gradeRows = await db
        .select({
          studentId: schema.annualGrades.studentId,
          subjectName: schema.subjects.name,
          c1Prelim: schema.annualGrades.c1Prelim,
          c1Close: schema.annualGrades.c1Close,
          c2Prelim: schema.annualGrades.c2Prelim,
          c2Intensif1c: schema.annualGrades.c2Intensif1c,
          c2Close: schema.annualGrades.c2Close,
          intensifDic: schema.annualGrades.intensifDic,
          intensifFeb: schema.annualGrades.intensifFeb,
          finalGrade: schema.annualGrades.finalGrade,
        })
        .from(schema.annualGrades)
        .innerJoin(schema.courseSubjects, eq(schema.annualGrades.courseSubjectId, schema.courseSubjects.id))
        .innerJoin(schema.subjects, eq(schema.courseSubjects.subjectId, schema.subjects.id))
        .where(
          and(
            eq(schema.annualGrades.schoolYearId, activeYear.id),
            inArray(schema.annualGrades.studentId, targetStudentIds)
          )
        );
      for (const g of gradeRows) {
        const list = gradesMap.get(g.studentId) ?? [];
        list.push({
          subjectName: g.subjectName,
          c1Prelim: g.c1Prelim,
          c1Close: g.c1Close,
          c2Prelim: g.c2Prelim,
          c2Intensif1c: g.c2Intensif1c,
          c2Close: g.c2Close,
          intensifDic: g.intensifDic,
          intensifFeb: g.intensifFeb,
          finalGrade: g.finalGrade,
        });
        gradesMap.set(g.studentId, list);
      }

      const docRows = await db
        .select()
        .from(schema.studentInclusionDocuments)
        .where(
          and(
            inArray(schema.studentInclusionDocuments.studentId, targetStudentIds),
            isNull(schema.studentInclusionDocuments.deletedAt)
          )
        )
        .orderBy(desc(schema.studentInclusionDocuments.createdAt));
      for (const d of docRows) {
        const list = inclusionDocsMap.get(d.studentId) ?? [];
        list.push({
          id: d.id,
          title: d.title,
          description: d.description,
          filename: d.filename,
          size: d.size,
          createdAt: d.createdAt,
        });
        inclusionDocsMap.set(d.studentId, list);
      }

      const actRows = await db
        .select({
          id: schema.ppiStudentActivities.id,
          studentId: schema.ppiStudentActivities.studentId,
          subjectName: schema.ppiStudentActivities.subjectName,
          title: schema.ppiStudentActivities.title,
          description: schema.ppiStudentActivities.description,
          filename: schema.ppiStudentActivities.filename,
          size: schema.ppiStudentActivities.size,
          teacherName: schema.users.name,
          createdAt: schema.ppiStudentActivities.createdAt,
        })
        .from(schema.ppiStudentActivities)
        .innerJoin(schema.users, eq(schema.ppiStudentActivities.teacherUserId, schema.users.id))
        .where(inArray(schema.ppiStudentActivities.studentId, targetStudentIds))
        .orderBy(desc(schema.ppiStudentActivities.createdAt));
      for (const a of actRows) {
        const list = activitiesMap.get(a.studentId) ?? [];
        list.push({
          id: a.id,
          subjectName: a.subjectName,
          title: a.title,
          description: a.description,
          filename: a.filename,
          size: a.size,
          teacherName: a.teacherName,
          createdAt: a.createdAt,
        });
        activitiesMap.set(a.studentId, list);
      }
    }

    const profiles = targetRows
      .map((r) => {
        const sec = sectionMap.get(r.sectionId);
        const ppi = ppiMap.get(r.studentId);
        return {
          studentId: r.studentId,
          legajo: r.legajo,
          fullName: `${r.lastName}, ${r.firstName}`,
          lastName: r.lastName,
          firstName: r.firstName,
          dni: r.dni,
          birthDate: r.birthDate,
          address: r.address,
          locality: r.locality,
          phone: r.phone,
          mobile: r.mobile,
          email: r.email,
          entryDate: r.entryDate,
          enrollmentStatus: r.status,
          sectionId: r.sectionId,
          sectionLabel: sec ? `${sec.yearLevel}° ${sec.divisionLetter}` : "-",
          shift: sec?.shift ?? "-",
          classification: (ppi?.classification as PpiClassification) ?? "PPI",
          autoDesvinculado: Boolean(ppi?.autoDesvinculado),
          pedagogicalInfo: ppi?.pedagogicalInfo ?? r.inclusionNotes ?? "",
          integratorTeacherName: ppi?.integratorTeacherName ?? "",
          integratorTeacherContact: ppi?.integratorTeacherContact ?? "",
          integratorDays: ppi?.integratorDays ?? "",
          integratorSchedule: ppi?.integratorSchedule ?? "",
          updatedAt: ppi?.updatedAt ?? null,
          attendanceSummary: attendanceMap.get(r.studentId) ?? {
            total: 0,
            presentes: 0,
            tardes: 0,
            ausentesInjustificadas: 0,
            ausentesJustificadas: 0,
            retiros: 0,
            lastDate: null,
          },
          trajectories: trajectoryMap.get(r.studentId) ?? [],
          annualGrades: gradesMap.get(r.studentId) ?? [],
          inclusionDocuments: inclusionDocsMap.get(r.studentId) ?? [],
          teacherActivities: activitiesMap.get(r.studentId) ?? [],
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    // Para EOE y Conducción: catálogo agrupado por curso (para filtro Curso -> Estudiante)
    const canEditProfile = user.role === "eoe" || user.role === "conduccion";
    const sectionStudents = canEditProfile
      ? accessibleEnrollments
          .map((r) => ({
            studentId: r.studentId,
            sectionId: r.sectionId,
            fullName: `${r.lastName}, ${r.firstName}`,
            dni: r.dni,
            legajo: r.legajo,
          }))
          .sort((a, b) => a.fullName.localeCompare(b.fullName))
      : [];

    return NextResponse.json({
      role: user.role,
      schoolYear: activeYear?.year ?? 2026,
      canEditProfile,
      canClearDesvinculado: user.role === "eoe",
      canUploadActivity: user.role === "docente" || user.role === "eoe" || user.role === "conduccion",
      isReadOnly: user.role === "preceptor",
      sections: visibleSections
        .map((s) => ({
          id: s.id,
          label: `${s.yearLevel}° ${s.divisionLetter}`,
          yearLevel: s.yearLevel,
          shift: s.shift,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      sectionStudents,
      profiles,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    // Edición de ficha PPI exclusiva para EOE y Conducción; quitar Desvinculado exclusivo EOE
    const user = await requireUser(["eoe", "conduccion"]);
    const body = await req.json();

    if (body.action === "clear_desvinculado") {
      if (user.role !== "eoe") {
        return NextResponse.json(
          { error: "Únicamente el rol EOE puede quitar manualmente a un estudiante del estado Desvinculado." },
          { status: 403 },
        );
      }
      const studentId = String(body.studentId ?? "").trim();
      if (!studentId) {
        return NextResponse.json({ error: "studentId es obligatorio" }, { status: 400 });
      }
      const nextCls =
        body.nextClassification === "PPI" || body.nextClassification === "CUD"
          ? body.nextClassification
          : "NINGUNO";

      const db = await getDb();
      const [existing] = await db
        .select()
        .from(schema.studentPpiProfiles)
        .where(eq(schema.studentPpiProfiles.studentId, studentId))
        .limit(1);

      const now = new Date();
      if (existing) {
        await db
          .update(schema.studentPpiProfiles)
          .set({
            classification: nextCls,
            autoDesvinculado: false,
            desvinculadoClearedAt: now,
            desvinculadoClearedBy: user.id,
            updatedBy: user.id,
            updatedAt: now,
          })
          .where(eq(schema.studentPpiProfiles.id, existing.id));
      } else {
        await db.insert(schema.studentPpiProfiles).values({
          studentId,
          classification: nextCls,
          autoDesvinculado: false,
          desvinculadoClearedAt: now,
          desvinculadoClearedBy: user.id,
          updatedBy: user.id,
        });
      }

      await db
        .update(schema.students)
        .set({
          hasInclusionProject: nextCls === "PPI" || nextCls === "CUD",
          updatedAt: now,
        })
        .where(eq(schema.students.id, studentId));

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "ppi_desvinculado.clear",
        entity: "student_ppi_profiles",
        entityId: studentId,
        before: existing ?? undefined,
        after: { classification: nextCls, desvinculadoClearedAt: now.toISOString() },
      });

      return NextResponse.json({ ok: true, classification: nextCls });
    }

    const {
      studentId,
      classification,
      pedagogicalInfo,
      integratorTeacherName,
      integratorTeacherContact,
      integratorDays,
      integratorSchedule,
    } = body as {
      studentId?: string;
      classification?: string;
      pedagogicalInfo?: string;
      integratorTeacherName?: string;
      integratorTeacherContact?: string;
      integratorDays?: string;
      integratorSchedule?: string;
    };

    if (!studentId) {
      return NextResponse.json({ error: "studentId es obligatorio" }, { status: 400 });
    }
    const cls = (classification ?? "PPI") as PpiClassification;
    if (!VALID_CLASSIFICATIONS.includes(cls)) {
      return NextResponse.json(
        { error: "Clasificación inválida. Debe ser PPI o CUD." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const [stu] = await db
      .select()
      .from(schema.students)
      .where(and(eq(schema.students.id, studentId), isNull(schema.students.deletedAt)))
      .limit(1);
    if (!stu) {
      return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });
    }

    const [existing] = await db
      .select()
      .from(schema.studentPpiProfiles)
      .where(eq(schema.studentPpiProfiles.studentId, studentId))
      .limit(1);

    const payload = {
      classification: cls,
      pedagogicalInfo: pedagogicalInfo?.trim() || null,
      integratorTeacherName: integratorTeacherName?.trim() || null,
      integratorTeacherContact: integratorTeacherContact?.trim() || null,
      integratorDays: integratorDays?.trim() || null,
      integratorSchedule: integratorSchedule?.trim() || null,
      updatedBy: user.id,
      updatedAt: new Date(),
    };

    if (existing) {
      await db
        .update(schema.studentPpiProfiles)
        .set(payload)
        .where(eq(schema.studentPpiProfiles.id, existing.id));
    } else {
      await db.insert(schema.studentPpiProfiles).values({
        studentId,
        ...payload,
      });
    }

    await db
      .update(schema.students)
      .set({
        hasInclusionProject: true,
        inclusionNotes: payload.pedagogicalInfo,
        updatedAt: new Date(),
      })
      .where(eq(schema.students.id, studentId));

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "ppi_profile.upsert",
      entity: "student_ppi_profiles",
      entityId: studentId,
      before: existing ?? undefined,
      after: payload,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    // Docentes (solo carga de actividades), EOE y Conducción; Preceptor y Familia bloqueados (403)
    const user = await requireUser(["docente", "conduccion", "eoe"]);
    const contentType = req.headers.get("content-type") ?? "";

    let studentId = "";
    let subjectName = "";
    let title = "";
    let description = "";
    let file: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      studentId = String(form.get("studentId") ?? "").trim();
      subjectName = String(form.get("subjectName") ?? "").trim();
      title = String(form.get("title") ?? "").trim();
      description = String(form.get("description") ?? "").trim();
      const maybeFile = form.get("file");
      if (maybeFile instanceof File && maybeFile.size > 0) {
        file = maybeFile;
      }
    } else {
      const body = await req.json();
      studentId = String(body.studentId ?? "").trim();
      subjectName = String(body.subjectName ?? "").trim();
      title = String(body.title ?? "").trim();
      description = String(body.description ?? "").trim();
    }

    if (!studentId || !title) {
      return NextResponse.json(
        { error: "studentId y title son obligatorios" },
        { status: 400 }
      );
    }

    const allowed = await canAccessStudent(user, studentId);
    if (!allowed) {
      return NextResponse.json(
        { error: "No tenés asignado el curso de este estudiante" },
        { status: 403 }
      );
    }

    let filename: string | null = null;
    let mime: string | null = null;
    let size: number | null = null;
    let storagePath: string | null = null;

    if (file) {
      fs.mkdirSync(PPI_ACTIVITIES_DIR, { recursive: true });
      const safeName = file.name.replace(/[^\w.\-() ]+/g, "_");
      const targetPath = path.join(PPI_ACTIVITIES_DIR, `${Date.now()}_${safeName}`);
      const buffer = Buffer.from(await file.arrayBuffer());
      fs.writeFileSync(targetPath, buffer);
      filename = file.name;
      mime = file.type || "application/octet-stream";
      size = file.size;
      storagePath = targetPath;
    }

    const db = await getDb();
    const [created] = await db
      .insert(schema.ppiStudentActivities)
      .values({
        studentId,
        teacherUserId: user.id,
        subjectName: subjectName || null,
        title,
        description: description || null,
        filename,
        mime,
        size,
        storagePath,
      })
      .returning();

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "ppi_activity.create",
      entity: "ppi_student_activities",
      entityId: created.id,
      after: { studentId, subjectName, title, filename },
    });

    return NextResponse.json({ activity: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
