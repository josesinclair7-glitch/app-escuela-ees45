import "server-only";
import { getDb, schema } from "@/db";
import { notifyUser } from "@/lib/notifications";
import { getEdteAuthorizedStaffIds } from "@/lib/edte-auth";
import {
  ABSENCE_THRESHOLDS,
  formatAbsenceThresholdMessage,
  isEducacionFisicaSubject,
} from "@/lib/attendance-closure";
import { and, eq, inArray } from "drizzle-orm";

/**
 * Fase 7 Módulos 3 y 4:
 * Calcula el acumulado anual de inasistencias (institucional + 0,5 por ausencias de contraturno Educación Física;
 * llegadas tarde = 0 inasistencia) y dispara automáticamente:
 *  - Notificación interna a Conducción, Preceptores, EOE y EDTE (EXCLUYENDO docentes comunes).
 *  - Comunicado automático a la bandeja de Comunicados de la familia con el texto exacto requerido.
 */
export async function checkAndTriggerAbsenceThresholds(params: {
  schoolYearId: string;
  studentIds: string[];
  triggeredByUserId: string;
}): Promise<{ triggeredCount: number; details: { studentId: string; threshold: number; accumulated: number }[] }> {
  const uniqueIds = [...new Set(params.studentIds.filter(Boolean))];
  if (uniqueIds.length === 0) return { triggeredCount: 0, details: [] };

  const db = await getDb();

  // 1. Asistencia institucional del ciclo
  const instRows = await db
    .select({
      studentId: schema.attendanceInstitutional.studentId,
      status: schema.attendanceInstitutional.status,
    })
    .from(schema.attendanceInstitutional)
    .where(
      and(
        eq(schema.attendanceInstitutional.schoolYearId, params.schoolYearId),
        inArray(schema.attendanceInstitutional.studentId, uniqueIds),
      ),
    );

  // 2. Ausencias en contraturno Educación Física del ciclo (cada ausencia = 0,5 inasistencia)
  const efRows = await db
    .select({
      studentId: schema.attendanceSubject.studentId,
      status: schema.attendanceSubject.status,
      subjectName: schema.subjects.name,
      subjectCode: schema.subjects.code,
    })
    .from(schema.attendanceSubject)
    .innerJoin(schema.subjectClasses, eq(schema.subjectClasses.id, schema.attendanceSubject.classId))
    .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.subjectClasses.courseSubjectId))
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
    .where(
      and(
        eq(schema.courseSubjects.schoolYearId, params.schoolYearId),
        inArray(schema.attendanceSubject.studentId, uniqueIds),
        eq(schema.attendanceSubject.status, "ausente"),
      ),
    );

  const accMap = new Map<string, number>();
  for (const r of instRows) {
    let add = 0;
    if (r.status === "ausente") add = 1;
    else if (r.status === "retiro_anticipado") add = 0.5;
    // Llegadas tarde = 0 inasistencia (Fase 7)
    if (add > 0) {
      accMap.set(r.studentId, Math.round(((accMap.get(r.studentId) ?? 0) + add) * 100) / 100);
    }
  }
  for (const ef of efRows) {
    if (isEducacionFisicaSubject(ef.subjectName, ef.subjectCode)) {
      accMap.set(ef.studentId, Math.round(((accMap.get(ef.studentId) ?? 0) + 0.5) * 100) / 100);
    }
  }

  // Filtrar estudiantes que hayan alcanzado al menos el primer umbral (10)
  const candidates = uniqueIds.filter((sid) => (accMap.get(sid) ?? 0) >= ABSENCE_THRESHOLDS[0]);
  if (candidates.length === 0) return { triggeredCount: 0, details: [] };

  const existingTriggers = await db
    .select({
      studentId: schema.absenceThresholdAlerts.studentId,
      threshold: schema.absenceThresholdAlerts.threshold,
    })
    .from(schema.absenceThresholdAlerts)
    .where(
      and(
        eq(schema.absenceThresholdAlerts.schoolYearId, params.schoolYearId),
        inArray(schema.absenceThresholdAlerts.studentId, candidates),
      ),
    );
  const alreadySent = new Set(existingTriggers.map((t) => `${t.studentId}::${t.threshold}`));

  // Estudiantes candidatos
  const studentRows = await db
    .select({
      id: schema.students.id,
      lastName: schema.students.lastName,
      firstName: schema.students.firstName,
      legajo: schema.students.legajo,
    })
    .from(schema.students)
    .where(inArray(schema.students.id, candidates));
  const stuMap = new Map(studentRows.map((s) => [s.id, s]));

  // Destinatarios internos: TODOS los roles institucionales EXCEPTO Docentes comunes (Conducción, Preceptores, EOE y EDTE)
  const edteStaffIds = new Set(await getEdteAuthorizedStaffIds());
  const allActiveUsers = await db
    .select({
      id: schema.users.id,
      role: schema.users.role,
      staffId: schema.users.staffId,
    })
    .from(schema.users)
    .where(eq(schema.users.status, "activo"));

  const internalRecipientIds = allActiveUsers
    .filter(
      (u) =>
        u.role === "conduccion" ||
        u.role === "preceptor" ||
        u.role === "eoe" ||
        (u.role === "docente" && u.staffId && edteStaffIds.has(u.staffId)),
    )
    .map((u) => u.id);

  // Familias vinculadas
  const famLinks = await db
    .select({
      studentId: schema.familyLinks.studentId,
      userId: schema.familyLinks.userId,
      email: schema.users.email,
    })
    .from(schema.familyLinks)
    .innerJoin(schema.users, eq(schema.users.id, schema.familyLinks.userId))
    .where(
      and(
        inArray(schema.familyLinks.studentId, candidates),
        eq(schema.familyLinks.status, "aprobado"),
      ),
    );
  const famByStu = new Map<string, { userId: string; email: string }[]>();
  for (const fl of famLinks) {
    const arr = famByStu.get(fl.studentId) ?? [];
    arr.push({ userId: fl.userId, email: fl.email });
    famByStu.set(fl.studentId, arr);
  }

  const triggeredDetails: { studentId: string; threshold: number; accumulated: number }[] = [];

  for (const sid of candidates) {
    const acc = accMap.get(sid) ?? 0;
    const stu = stuMap.get(sid);
    if (!stu) continue;
    const fullName = `${stu.lastName}, ${stu.firstName}`;

    for (const threshold of ABSENCE_THRESHOLDS) {
      if (acc < threshold) continue;
      if (alreadySent.has(`${sid}::${threshold}`)) continue;

      const exactMessage = formatAbsenceThresholdMessage(fullName, threshold);
      const title = `Alerta de Inasistencias (${threshold} faltas) — ${fullName}`;

      // 1. Comunicado automático a la familia (visible en /comunicados aunque vincule después)
      const [ann] = await db
        .insert(schema.announcements)
        .values({
          senderId: params.triggeredByUserId,
          title,
          body: exactMessage,
          targetType: "estudiante",
          targetRef: { studentId: sid },
          kind: "inasistencias_umbral",
        })
        .returning();

      const fams = famByStu.get(sid) ?? [];
      if (fams.length > 0) {
        for (const f of fams) {
          await notifyUser({
            userId: f.userId,
            type: "comunicado",
            title,
            body: exactMessage,
            link: "/comunicados",
            sendEmail: true,
            sendPush: true,
          });
          await db.insert(schema.announcementRecipients).values({
            announcementId: ann.id,
            userId: f.userId,
            studentId: sid,
            email: f.email,
            deliveryStatus: "entregado",
          });
        }
      } else {
        await db.insert(schema.announcementRecipients).values({
          announcementId: ann.id,
          userId: null,
          studentId: sid,
          deliveryStatus: "pendiente",
        });
      }

      // 2. Registro en absence_threshold_alerts (idempotente por ciclo/estudiante/umbral)
      await db
        .insert(schema.absenceThresholdAlerts)
        .values({
          schoolYearId: params.schoolYearId,
          studentId: sid,
          threshold,
          accumulatedAtTrigger: String(acc),
          announcementId: ann.id,
          triggeredBy: params.triggeredByUserId,
        })
        .onConflictDoNothing();

      // 3. Alerta en tabla `alerts` para tableros EOE y Conducción
      await db.insert(schema.alerts).values({
        studentId: sid,
        type: `inasistencias_${threshold}`,
        severity: threshold >= 28 ? "critica" : threshold >= 20 ? "alta" : "media",
        status: "abierta",
        details: { threshold, accumulated: acc, message: exactMessage },
      });

      // 4. Notificación interna a Conducción, Preceptores, EOE y EDTE (NO a docentes comunes)
      for (const uid of internalRecipientIds) {
        await notifyUser({
          userId: uid,
          type: "alerta_inasistencias",
          title,
          body: `${exactMessage} (Acumulado actual: ${acc})`,
          link: "/eoe",
          sendEmail: false,
          sendPush: true,
        });
      }

      alreadySent.add(`${sid}::${threshold}`);
      triggeredDetails.push({ studentId: sid, threshold, accumulated: acc });
    }
  }

  return { triggeredCount: triggeredDetails.length, details: triggeredDetails };
}
