import "server-only";
import { and, eq, inArray, or } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { notifyUser } from "@/lib/notifications";

export interface EnrollmentMovementAlertInput {
  movementType: string;
  studentName: string;
  dni?: string | null;
  legajo?: string | null;
  fromSectionId?: string | null;
  toSectionId?: string | null;
  date: string;
  reason?: string | null;
  otherSchool?: string | null;
}

const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  inscripcion: "Ingreso / Alta de Matrícula",
  reincorporacion: "Reincorporación de Estudiante",
  cambio_seccion: "Cambio de Curso / Sección",
  pase: "Salida por Pase a otro Establecimiento",
  baja: "Salida / Baja de Matrícula",
  desvinculacion: "Desvinculación Registrada",
  egreso: "Egreso",
  eliminacion: "Baja Administrativa de Matrícula",
};

/**
 * Fase 16 — Módulo 4:
 * Emite notificación interna y cartel automático de aviso ante cualquier ingreso, salida (pase/baja) o cambio de curso:
 *  - Destinatarios generales: TODOS los roles institucionales EXCEPTO Familias (`conduccion`, `preceptor`, `eoe`).
 *  - Filtro específico para `Docentes`: SOLO reciben el aviso los docentes que dicten clases en el curso
 *    donde ocurrió el movimiento (origen y/o destino), incluyendo suplentes activos.
 */
export async function notifyEnrollmentMovement(input: EnrollmentMovementAlertInput): Promise<number> {
  const db = await getDb();

  const secIds = [input.fromSectionId, input.toSectionId].filter((v): v is string => Boolean(v));
  const secRows = secIds.length
    ? await db
        .select({
          id: schema.sections.id,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          shift: schema.sections.shift,
        })
        .from(schema.sections)
        .where(inArray(schema.sections.id, secIds))
    : [];
  const secMap = new Map(
    secRows.map((s) => [s.id, `${s.yearLevel}° ${s.divisionLetter} (${s.shift === "MAÑANA" ? "TM" : "TT"})`]),
  );

  const fromLabel = input.fromSectionId ? (secMap.get(input.fromSectionId) ?? "—") : null;
  const toLabel = input.toSectionId ? (secMap.get(input.toSectionId) ?? "—") : null;

  // 1. Usuarios generales: Conducción, Preceptor, EOE (todos activos, nunca Familias)
  const generalUsers = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(
      and(
        eq(schema.users.status, "activo"),
        inArray(schema.users.role, ["conduccion", "preceptor", "eoe"]),
      ),
    );

  // 2. Docentes filtrados: SOLO quienes dicten clases en fromSectionId y/o toSectionId
  let teacherUsers: { id: string }[] = [];
  if (secIds.length > 0) {
    const courseAssignments = await db
      .select({
        staffId: schema.teachingAssignments.staffId,
        hasSubstitute: schema.teachingAssignments.hasSubstitute,
        substituteStaffId: schema.teachingAssignments.substituteStaffId,
      })
      .from(schema.courseSubjects)
      .innerJoin(
        schema.teachingAssignments,
        and(
          eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id),
          eq(schema.teachingAssignments.active, true),
        ),
      )
      .where(
        and(
          inArray(schema.courseSubjects.sectionId, secIds),
          eq(schema.courseSubjects.enabled, true),
        ),
      );

    const affectedStaffIds = new Set<string>();
    for (const a of courseAssignments) {
      if (a.hasSubstitute && a.substituteStaffId) {
        affectedStaffIds.add(a.substituteStaffId);
      } else if (a.staffId) {
        affectedStaffIds.add(a.staffId);
      }
    }

    if (affectedStaffIds.size > 0) {
      teacherUsers = await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(
          and(
            eq(schema.users.status, "activo"),
            eq(schema.users.role, "docente"),
            inArray(schema.users.staffId, [...affectedStaffIds]),
          ),
        );
    }
  }

  const recipientIds = [...new Set([...generalUsers.map((u) => u.id), ...teacherUsers.map((u) => u.id)])];
  if (recipientIds.length === 0) return 0;

  const typeLabel = MOVEMENT_TYPE_LABELS[input.movementType] ?? `Movimiento (${input.movementType})`;
  const courseTransition =
    fromLabel && toLabel && fromLabel !== toLabel
      ? `Curso origen: ${fromLabel} → Curso destino: ${toLabel}`
      : toLabel
        ? `Curso destino: ${toLabel}`
        : fromLabel
          ? `Curso origen: ${fromLabel}`
          : "Sin sección especificada";

  const idTag = [input.dni ? `DNI ${input.dni}` : null, input.legajo ? input.legajo : null]
    .filter(Boolean)
    .join(" · ");

  const extraParts = [
    `Fecha: ${input.date}`,
    courseTransition,
    input.reason ? `Motivo: ${input.reason}` : null,
    input.otherSchool ? `Escuela: ${input.otherSchool}` : null,
  ].filter(Boolean);

  const title = `📋 ${typeLabel}: ${input.studentName}`;
  const body = `${input.studentName}${idTag ? ` (${idTag})` : ""}. ${extraParts.join(" · ")}.`;

  for (const uid of recipientIds) {
    await notifyUser({
      userId: uid,
      type: "movimiento_matricula",
      title,
      body,
      link: "/dashboard",
      sendPush: true,
    });
  }

  // Suppress unused import warning if `or` not needed
  void or;
  return recipientIds.length;
}
