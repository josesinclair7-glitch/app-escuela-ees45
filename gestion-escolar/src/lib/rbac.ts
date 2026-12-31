import "server-only";
import { NextResponse } from "next/server";
import { auth, type AppRole, type SessionUser } from "./auth";
import { getDb, schema } from "@/db";
import { and, eq, gt, inArray, or } from "drizzle-orm";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const session = await auth();
  if (!session?.user?.id) return null;
  return session.user;
}

export async function requireUser(allowedRoles?: AppRole[]): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "No autenticado");
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    throw new HttpError(403, "Permisos insuficientes para esta operación");
  }
  return user;
}

export function handleApiError(err: unknown) {
  if (err instanceof HttpError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error("[api]", err);
  const msg = err instanceof Error ? err.message : "Error interno del servidor";
  return NextResponse.json({ error: msg }, { status: 500 });
}

/** Secciones accesibles para el usuario según su perfil. null = todas las secciones (8 cursos TM y TT). */
export async function getAccessibleSectionIds(user: SessionUser): Promise<string[] | null> {
  if (user.role === "conduccion" || user.role === "eoe") return null;
  const db = await getDb();

  if (user.role === "preceptor") {
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date();

    // 1. Acceso temporal / invitado activo hoy para tomar asistencia en cursos de otro preceptor
    const tempRows = await db
      .select({
        sectionId: schema.preceptorTempAccess.sectionId,
        validDate: schema.preceptorTempAccess.validDate,
        expiresAt: schema.preceptorTempAccess.expiresAt,
      })
      .from(schema.preceptorTempAccess)
      .where(
        and(
          eq(schema.preceptorTempAccess.userId, user.id),
          eq(schema.preceptorTempAccess.active, true),
          eq(schema.preceptorTempAccess.validDate, today),
          gt(schema.preceptorTempAccess.expiresAt, now),
        ),
      );
    if (tempRows.some((t) => t.sectionId === null)) {
      return null; // Cobertura temporal de todos los cursos del día
    }

    // 2. Cursos propios asignados al preceptor (máx. 2)
    const ownRows = await db
      .select({ sectionId: schema.userSections.sectionId })
      .from(schema.userSections)
      .where(eq(schema.userSections.userId, user.id));

    // 3. Suplencias activas de preceptoría (otorga los cursos del titular mientras dure la licencia)
    const subs = await db
      .select({
        titularUserId: schema.preceptorSubstitutions.titularUserId,
        startDate: schema.preceptorSubstitutions.startDate,
        endDate: schema.preceptorSubstitutions.endDate,
      })
      .from(schema.preceptorSubstitutions)
      .where(
        and(
          eq(schema.preceptorSubstitutions.substituteUserId, user.id),
          eq(schema.preceptorSubstitutions.active, true),
        ),
      );
    const activeTitularIds = subs
      .filter((s) => s.startDate <= today && (!s.endDate || s.endDate >= today))
      .map((s) => s.titularUserId);

    const subRows = activeTitularIds.length
      ? await db
          .select({ sectionId: schema.userSections.sectionId })
          .from(schema.userSections)
          .where(inArray(schema.userSections.userId, activeTitularIds))
      : [];

    const ids = new Set<string>([
      ...ownRows.map((r) => r.sectionId),
      ...subRows.map((r) => r.sectionId),
      ...tempRows.map((t) => t.sectionId).filter((v): v is string => Boolean(v)),
    ]);

    return [...ids];
  }

  if (user.role === "docente") {
    if (!user.staffId) return [];
    const rows = await db
      .select({ sectionId: schema.courseSubjects.sectionId })
      .from(schema.teachingAssignments)
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teachingAssignments.courseSubjectId))
      .where(
        and(
          eq(schema.teachingAssignments.active, true),
          or(
            eq(schema.teachingAssignments.staffId, user.staffId),
            and(
              eq(schema.teachingAssignments.hasSubstitute, true),
              eq(schema.teachingAssignments.substituteStaffId, user.staffId),
            ),
          ),
        ),
      );
    return [...new Set(rows.map((r) => r.sectionId))];
  }

  // Familia: sólo secciones donde cursan sus estudiantes vinculados
  const linked = await getLinkedStudentIds(user.id);
  if (!linked.length) return [];
  const rows = await db
    .select({ sectionId: schema.enrollments.sectionId })
    .from(schema.enrollments)
    .where(and(inArray(schema.enrollments.studentId, linked), eq(schema.enrollments.status, "activa")));
  return [...new Set(rows.map((r) => r.sectionId))];
}

/** CourseSubjectIds asignados a un docente (como titular o como suplente activo). */
export async function getTeacherCourseSubjectIds(user: SessionUser): Promise<string[]> {
  if (!user.staffId) return [];
  const db = await getDb();
  const rows = await db
    .select({ csId: schema.teachingAssignments.courseSubjectId })
    .from(schema.teachingAssignments)
    .where(
      and(
        eq(schema.teachingAssignments.active, true),
        or(
          eq(schema.teachingAssignments.staffId, user.staffId),
          and(
            eq(schema.teachingAssignments.hasSubstitute, true),
            eq(schema.teachingAssignments.substituteStaffId, user.staffId),
          ),
        ),
      ),
    );
  return [...new Set(rows.map((r) => r.csId))];
}

/** Verifica en Legajo Docente (staff.canEditApp) si el docente tiene habilitado editar asistencia/calificaciones. */
export async function canTeacherEditApp(user: SessionUser): Promise<boolean> {
  if (user.role !== "docente") return true;
  if (!user.staffId) return false;
  const db = await getDb();
  const [st] = await db
    .select({ canEditApp: schema.staff.canEditApp })
    .from(schema.staff)
    .where(eq(schema.staff.id, user.staffId))
    .limit(1);
  return st ? st.canEditApp !== false : true;
}

export async function assertTeacherCanEdit(user: SessionUser): Promise<void> {
  if (user.role === "docente" && !(await canTeacherEditApp(user))) {
    throw new HttpError(
      403,
      "Su permiso de edición de asistencia y calificaciones se encuentra deshabilitado en su Legajo Docente (licencia / restricción administrativa).",
    );
  }
}

export async function getLinkedStudentIds(userId: string): Promise<string[]> {
  const db = await getDb();
  const [u] = await db
    .select({ id: schema.users.id, role: schema.users.role, studentId: schema.users.studentId, email: schema.users.email })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);

  if (u?.role === "estudiante") {
    if (u.studentId) return [u.studentId];
    const [byMail] = await db
      .select({ id: schema.students.id })
      .from(schema.students)
      .where(eq(schema.students.email, u.email))
      .limit(1);
    return byMail ? [byMail.id] : [];
  }

  const rows = await db
    .select({ studentId: schema.familyLinks.studentId })
    .from(schema.familyLinks)
    .where(and(eq(schema.familyLinks.userId, userId), eq(schema.familyLinks.status, "aprobado")));
  return rows.map((r) => r.studentId);
}

/** Verifica si un usuario puede consultar un estudiante específico. */
export async function canAccessStudent(user: SessionUser, studentId: string): Promise<boolean> {
  if (user.role === "conduccion" || user.role === "eoe") return true;
  if (user.role === "familia" || user.role === "estudiante") {
    const ids = await getLinkedStudentIds(user.id);
    return ids.includes(studentId);
  }
  const secIds = await getAccessibleSectionIds(user);
  if (secIds === null) return true;
  if (!secIds.length) return false;
  const db = await getDb();
  const enr = await db
    .select({ id: schema.enrollments.id })
    .from(schema.enrollments)
    .where(and(eq(schema.enrollments.studentId, studentId), inArray(schema.enrollments.sectionId, secIds)))
    .limit(1);
  return enr.length > 0;
}

/** Verifica si un usuario puede cargar/modificar una calificación en (periodId, courseSubjectId). */
export async function assertCanEditGrade(
  user: SessionUser,
  periodId: string,
  courseSubjectId: string,
): Promise<{ exceptional: boolean }> {
  if (user.role === "preceptor" || user.role === "eoe" || user.role === "familia" || user.role === "estudiante") {
    throw new HttpError(403, "Su perfil no tiene permiso para modificar calificaciones");
  }

  const db = await getDb();
  const [period] = await db
    .select()
    .from(schema.evaluationPeriods)
    .where(eq(schema.evaluationPeriods.id, periodId))
    .limit(1);
  if (!period) throw new HttpError(404, "Período de evaluación inexistente");

  if (user.role === "conduccion") {
    return { exceptional: period.status !== "abierto" };
  }

  // Docente: debe estar asignado a la materia
  const assigned = await getTeacherCourseSubjectIds(user);
  if (!assigned.includes(courseSubjectId)) {
    throw new HttpError(403, "No puede modificar calificaciones de materias que no tiene asignadas");
  }

  // Si el período restringe materias, validar habilitación
  if (!period.allSubjects) {
    const ps = await db
      .select()
      .from(schema.periodSubjects)
      .where(and(eq(schema.periodSubjects.periodId, periodId), eq(schema.periodSubjects.courseSubjectId, courseSubjectId)))
      .limit(1);
    if (!ps.length) {
      throw new HttpError(403, "Este período no está habilitado para esta materia");
    }
  }

  if (period.status === "abierto") {
    return { exceptional: false };
  }

  // Período cerrado/programado: sólo con autorización excepcional vigente de Conducción
  const exc = await db
    .select()
    .from(schema.gradeExceptions)
    .where(
      and(
        eq(schema.gradeExceptions.periodId, periodId),
        eq(schema.gradeExceptions.courseSubjectId, courseSubjectId),
        eq(schema.gradeExceptions.userId, user.id),
        gt(schema.gradeExceptions.validUntil, new Date()),
      ),
    )
    .limit(1);

  if (!exc.length) {
    throw new HttpError(
      403,
      `El período "${period.name}" está ${period.status}. Requiere autorización excepcional de Conducción.`,
    );
  }
  return { exceptional: true };
}
