import { NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import {
  requireUser,
  handleApiError,
  getAccessibleSectionIds,
  getLinkedStudentIds,
  getTeacherCourseSubjectIds,
} from "@/lib/rbac";
import { and, desc, eq, ilike, inArray, isNull, or } from "drizzle-orm";

const ROLE_LABELS: Record<string, string> = {
  conduccion: "Conducción",
  docente: "Docente",
  preceptor: "Preceptor",
  eoe: "Equipo de Orientación Escolar (EOE)",
  familia: "Familias",
  estudiante: "Estudiante",
};

const SUGGESTIONS_BY_ROLE: Record<string, string[]> = {
  conduccion: [
    "¿Cuántos estudiantes hay por sección en el ciclo lectivo actual?",
    "¿Qué períodos de evaluación están abiertos o cerrados?",
    "¿Cuáles son las reglas de asistencia e intensificación de la Res. 1650/24?",
    "¿Qué fechas importantes hay en el calendario escolar?",
  ],
  docente: [
    "¿Cuáles son mis cursos y materias asignadas?",
    "¿Qué actas de mesas examinadoras tengo asignadas?",
    "¿Qué períodos de calificación están abiertos?",
    "¿Qué fechas importantes hay en el calendario escolar?",
  ],
  preceptor: [
    "¿Cuántos estudiantes hay en mis cursos asignados?",
    "¿Cuáles son las reglas de asistencia de la Res. 1650/24?",
    "¿Qué fechas importantes hay en el calendario escolar?",
    "Buscar estudiante por apellido o DNI",
  ],
  eoe: [
    "¿Qué estudiantes tienen 3 o más inasistencias consecutivas (Desvinculado)?",
    "¿Cuántas derivaciones pendientes hay en el EOE?",
    "¿Cuántos estudiantes hay en Estudiantes PPI?",
    "¿Qué fechas importantes hay en el calendario escolar?",
  ],
  familia: [
    "¿Cómo está la asistencia de mi hijo/a?",
    "¿Cuáles son las calificaciones del boletín?",
    "¿Qué comunicados institucionales tengo?",
    "¿Dónde descargo el AIC EES 45 y qué fechas hay en el calendario?",
  ],
  estudiante: [
    "¿Cuáles son mis calificaciones del boletín?",
    "¿Cómo está mi asistencia e inasistencias?",
    "¿Dónde consulto mis horarios y el AIC EES 45?",
    "¿Qué fechas importantes hay en el calendario escolar?",
  ],
};

function denied(message: string) {
  return NextResponse.json({
    answer: message,
    denied: true,
    results: [],
  });
}

export async function GET() {
  try {
    const user = await requireUser(["conduccion", "docente", "preceptor", "eoe", "familia"]);
    return NextResponse.json({
      role: user.role,
      roleLabel: ROLE_LABELS[user.role] ?? user.role,
      suggestions: SUGGESTIONS_BY_ROLE[user.role] ?? [],
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * Chatbox de Consultas con RBAC estricto por rol (Fase 13).
 * Jamás filtra datos fuera del perfil del usuario logueado.
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion", "docente", "preceptor", "eoe", "familia"]);
    const { question } = (await req.json()) as { question: string };
    const q = (question ?? "").trim();
    if (!q) return NextResponse.json({ error: "Consulta vacía" }, { status: 400 });

    const lower = q.toLowerCase();
    const db = await getDb();

    // 1. Bloqueos estrictos de fuga de datos por rol
    if (
      (lower.includes("intervenci") || lower.includes("entrevista") || lower.includes("confidencial")) &&
      !["eoe", "conduccion"].includes(user.role)
    ) {
      return denied(
        "No contás con permisos para acceder a intervenciones o entrevistas confidenciales del EOE (Res. 1650/24 y Ley 25.326).",
      );
    }

    if (user.role === "familia") {
      const forbiddenForFamily = [
        "pofa",
        "libro matriz",
        "cierre de ciclo",
        "auditor",
        "audit",
        "normativa",
        "acta volante",
        "actas",
        "edte",
        "asistencia docente",
        "legajo docente",
        "suplente",
        "derivacion",
        "ppi",
        "cud",
        "desvinculado",
        "todos los estudiantes",
        "matricul",
      ];
      if (forbiddenForFamily.some((kw) => lower.includes(kw))) {
        return denied(
          "Tu perfil Familias no cuenta con permisos para consultar información interna de la escuela ni datos de otros estudiantes. Podés consultarme sobre tu hijo/a vinculado, su asistencia, boletín de calificaciones, comunicados, AIC EES 45 o calendario escolar.",
        );
      }
    }

    if (user.role === "docente") {
      const forbiddenForTeacher = [
        "libro matriz",
        "cierre de ciclo",
        "auditor",
        "audit",
        "pofa",
        "informes pdf",
        "legajo docente",
        "suplencia preceptor",
        "telefono de familia",
        "teléfono de familia",
        "correo de familia",
      ];
      if (forbiddenForTeacher.some((kw) => lower.includes(kw))) {
        return denied(
          "Tu perfil Docente no cuenta con permisos para acceder a esa información administrativa. Podés consultar tus cursos asignados, tus actas de mesas examinadoras, períodos de calificación, Estudiantes PPI de tus cursos y normativa.",
        );
      }
    }

    if (user.role === "preceptor") {
      const forbiddenForPreceptor = ["cierre de ciclo", "auditor", "audit", "fuente de datos"];
      if (forbiddenForPreceptor.some((kw) => lower.includes(kw))) {
        return denied(
          "Tu perfil Preceptor no cuenta con permisos para esa operación (exclusiva de Conducción).",
        );
      }
    }

    if (user.role === "eoe") {
      const forbiddenForEoe = ["acta volante", "actas", "libro matriz", "cierre de ciclo", "normativa", "pofa"];
      if (forbiddenForEoe.some((kw) => lower.includes(kw))) {
        return denied(
          "Tu perfil EOE no cuenta con permisos para consultar Actas Volantes, Libro Matriz, Normativa o Cierre de Ciclo.",
        );
      }
    }

    const [active] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);

    // 2. Consultas específicas del rol FAMILIA (solo sus hijos/as vinculados, boletín, comunicados, AIC, calendario)
    if (user.role === "familia") {
      const linked = await getLinkedStudentIds(user.id);
      if (lower.includes("aic")) {
        return NextResponse.json({
          answer:
            "Podés descargar los Acuerdos Institucionales de Convivencia (AIC EES45) desde Inicio Familias o desde la Biblioteca digital.",
          results: [
            {
              title: "Acuerdos Institucionales de Convivencia (AIC EES45)",
              subtitle: "Documento oficial E.E.S. N° 45",
              detail: "Disponible para descarga directa en Biblioteca e Inicio Familias.",
              link: "/biblioteca",
            },
          ],
        });
      }

      if (lower.includes("comunicado") || lower.includes("mensaje")) {
        const recs = await db
          .select({
            title: schema.announcements.title,
            body: schema.announcements.body,
            senderRole: schema.users.role,
            createdAt: schema.announcements.createdAt,
          })
          .from(schema.announcementRecipients)
          .innerJoin(
            schema.announcements,
            eq(schema.announcements.id, schema.announcementRecipients.announcementId),
          )
          .leftJoin(schema.users, eq(schema.users.id, schema.announcements.senderId))
          .where(eq(schema.announcementRecipients.userId, user.id))
          .orderBy(desc(schema.announcements.createdAt))
          .limit(6);

        return NextResponse.json({
          answer:
            recs.length > 0
              ? `Tenés ${recs.length} comunicado(s) reciente(s) en tu bandeja:`
              : "No tenés comunicados recibidos por el momento.",
          results: recs.map((c) => ({
            title: c.title,
            subtitle: `Enviado por: ${ROLE_LABELS[c.senderRole ?? ""] ?? "Institución"}`,
            detail: c.body.slice(0, 120),
            link: "/comunicados",
          })),
        });
      }

      if (lower.includes("bolet") || lower.includes("calific") || lower.includes("nota")) {
        if (!linked.length) {
          return NextResponse.json({ answer: "No tenés estudiantes vinculados a tu cuenta.", results: [] });
        }
        const gradesRows = active
          ? await db
              .select({
                studentLast: schema.students.lastName,
                studentFirst: schema.students.firstName,
                subjectName: schema.subjects.name,
                c1Close: schema.annualGrades.c1Close,
                c2Close: schema.annualGrades.c2Close,
                finalGrade: schema.annualGrades.finalGrade,
              })
              .from(schema.annualGrades)
              .innerJoin(schema.students, eq(schema.students.id, schema.annualGrades.studentId))
              .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.annualGrades.courseSubjectId))
              .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
              .where(
                and(
                  eq(schema.annualGrades.schoolYearId, active.id),
                  inArray(schema.annualGrades.studentId, linked),
                ),
              )
              .limit(12)
          : [];

        return NextResponse.json({
          answer:
            gradesRows.length > 0
              ? `Encontré ${gradesRows.length} calificación(es) registrada(s) en el boletín:`
              : "Todavía no hay calificaciones cargadas en el ciclo lectivo actual. Podés revisar el Boletín completo en Calificaciones.",
          results: gradesRows.map((g) => ({
            title: `${g.subjectName} — ${g.studentLast}, ${g.studentFirst}`,
            subtitle: `1°C: ${g.c1Close ?? "-"} · 2°C: ${g.c2Close ?? "-"}`,
            detail: `Final: ${g.finalGrade ?? "En curso"}`,
            link: "/calificaciones",
          })),
        });
      }

      if (lower.includes("asist") || lower.includes("falta") || lower.includes("inasist")) {
        if (!linked.length) {
          return NextResponse.json({ answer: "No tenés estudiantes vinculados a tu cuenta.", results: [] });
        }
        const stuRows = await db
          .select({ id: schema.students.id, lastName: schema.students.lastName, firstName: schema.students.firstName })
          .from(schema.students)
          .where(inArray(schema.students.id, linked));
        const attRows = active
          ? await db
              .select()
              .from(schema.attendanceInstitutional)
              .where(
                and(
                  eq(schema.attendanceInstitutional.schoolYearId, active.id),
                  inArray(schema.attendanceInstitutional.studentId, linked),
                ),
              )
          : [];
        return NextResponse.json({
          answer: "Resumen de asistencia de tus estudiantes vinculados:",
          results: stuRows.map((s) => {
            const mine = attRows.filter((a) => a.studentId === s.id);
            const pres = mine.filter((a) => a.status === "presente" || a.status === "tarde").length;
            const aus = mine.filter((a) => a.status === "ausente").length;
            return {
              title: `${s.lastName}, ${s.firstName}`,
              subtitle: `Presentes/Tarde: ${pres} · Ausentes: ${aus}`,
              detail: "Podés ver el detalle completo y descargar el resumen PDF en Asistencia e Inasistencias.",
              link: "/asistencia-familias",
            };
          }),
        });
      }
    }

    // 3. Consultas específicas de DOCENTE (sus cursos y sus actas asignadas)
    if (user.role === "docente" && (lower.includes("acta") || lower.includes("mesa"))) {
      if (!user.staffId) {
        return NextResponse.json({ answer: "Tu usuario no tiene un legajo docente vinculado.", results: [] });
      }
      const myBoards = await db
        .select({
          id: schema.examBoards.id,
          actaCode: schema.examBoards.actaCode,
          yearLevel: schema.examBoards.yearLevel,
          subjectName: schema.subjects.name,
          examDate: schema.examBoards.examDate,
        })
        .from(schema.examBoards)
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.examBoards.subjectId))
        .where(
          or(
            eq(schema.examBoards.presidentStaffId, user.staffId),
            eq(schema.examBoards.vocal1StaffId, user.staffId),
            eq(schema.examBoards.vocal2StaffId, user.staffId),
          )!,
        )
        .limit(12);
      return NextResponse.json({
        answer:
          myBoards.length > 0
            ? `Tenés ${myBoards.length} acta(s) de mesas examinadoras asignada(s):`
            : "No tenés actas de mesas examinadoras asignadas por el momento.",
        results: myBoards.map((b) => ({
          title: `${b.actaCode ?? "ACTA"} — ${b.subjectName} (${b.yearLevel}°)`,
          subtitle: `Fecha: ${b.examDate}`,
          detail: "Podés calificar estudiantes en Actas Volantes.",
          link: "/actas-volantes",
        })),
      });
    }

    if (user.role === "docente" && (lower.includes("curso") || lower.includes("materia"))) {
      const csIds = await getTeacherCourseSubjectIds(user);
      const rows = csIds.length
        ? await db
            .select({
              subjectName: schema.subjects.name,
              yearLevel: schema.sections.yearLevel,
              divisionLetter: schema.sections.divisionLetter,
              shift: schema.sections.shift,
            })
            .from(schema.courseSubjects)
            .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
            .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
            .where(inArray(schema.courseSubjects.id, csIds))
        : [];
      return NextResponse.json({
        answer: `Tenés ${rows.length} materia(s) asignada(s) en tus cursos:`,
        results: rows.map((r) => ({
          title: `${r.subjectName} — ${r.yearLevel}° ${r.divisionLetter}`,
          subtitle: `Turno ${r.shift}`,
          detail: "Habilitado para asistencia por materia y calificaciones.",
          link: "/docentes",
        })),
      });
    }

    // 4. Períodos de evaluación (Conducción y Docentes)
    if ((lower.includes("período") || lower.includes("periodo")) && active && user.role !== "familia") {
      const periods = await db
        .select()
        .from(schema.evaluationPeriods)
        .where(eq(schema.evaluationPeriods.schoolYearId, active.id));
      return NextResponse.json({
        answer: `Estado actual de los períodos de evaluación (Ciclo ${active.year}):`,
        results: periods.slice(0, 7).map((p) => ({
          title: p.name,
          subtitle: `Estado: ${p.status.toUpperCase()}`,
          detail: `${p.startDate ?? "-"} al ${p.endDate ?? "-"}`,
          link: user.role === "conduccion" ? "/actas-volantes" : "/calificaciones",
        })),
      });
    }

    // 5. Consultas EOE (derivaciones, desvinculados, PPI)
    if (
      ["eoe", "conduccion"].includes(user.role) &&
      (lower.includes("desvincul") || lower.includes("derivaci") || lower.includes("ppi"))
    ) {
      const [ppiCountRows, refCountRows] = await Promise.all([
        db.select().from(schema.studentPpiProfiles),
        db.select().from(schema.referrals).where(eq(schema.referrals.status, "pendiente")),
      ]);
      const desvCount = ppiCountRows.filter((p) => p.classification === "Desvinculado").length;
      const ppiCount = ppiCountRows.filter((p) => p.classification !== "NINGUNO").length;
      return NextResponse.json({
        answer: "Resumen de seguimiento EOE e inclusión:",
        results: [
          {
            title: "Estudiantes en Estudiantes PPI",
            subtitle: `${ppiCount} ficha(s) activa(s) (${desvCount} Desvinculado/s)`,
            detail: "Incluye PPI, CUD y Desvinculados por 3+ inasistencias consecutivas.",
            link: "/estudiantes-ppi",
          },
          {
            title: "Derivaciones pendientes al EOE",
            subtitle: `${refCountRows.length} derivación(es) pendiente(s)`,
            detail: "Gestioná respuestas e intervenciones en el Panel EOE.",
            link: "/eoe",
          },
        ],
      });
    }

    // 6. Consulta de reglas / normativa 1650/24 (roles institucionales, excepto EOE y Familia)
    if (
      ["conduccion", "docente", "preceptor"].includes(user.role) &&
      (lower.includes("1650") || lower.includes("inasist") || lower.includes("faltas") || lower.includes("regla") || lower.includes("intensific"))
    ) {
      const rules = await db.select().from(schema.academicRules).orderBy(desc(schema.academicRules.schoolYear));
      const matched = rules.filter(
        (r) =>
          r.name.toLowerCase().includes("asist") ||
          r.name.toLowerCase().includes("intensif") ||
          r.name.toLowerCase().includes("pendient") ||
          r.description?.toLowerCase().includes("28"),
      );
      return NextResponse.json({
        answer: `Según las reglas vigentes del Motor Normativo (Res. Conjunta 1650/24), encontré ${matched.length} disposiciones aplicables:`,
        results: matched.slice(0, 6).map((r) => ({
          title: `${r.name} (${r.schoolYear})`,
          subtitle: `${r.normReference} — ${r.article}`,
          detail: r.description,
        })),
      });
    }

    // 7. Consulta de matrícula / secciones (no disponible para Familias)
    if (
      user.role !== "familia" &&
      (lower.includes("matricul") || lower.includes("cuantos") || lower.includes("cuántos") || lower.includes("seccion") || lower.includes("curso"))
    ) {
      const secs = active
        ? await db.select().from(schema.sections).where(eq(schema.sections.schoolYearId, active.id))
        : [];
      const enrs = active
        ? await db
            .select()
            .from(schema.enrollments)
            .where(and(eq(schema.enrollments.schoolYearId, active.id), eq(schema.enrollments.status, "activa")))
        : [];
      const allowed = await getAccessibleSectionIds(user);
      const vis = allowed === null ? secs : secs.filter((s) => allowed.includes(s.id));
      const total = vis.reduce((acc, s) => acc + enrs.filter((e) => e.sectionId === s.id).length, 0);
      return NextResponse.json({
        answer: `En el ciclo lectivo ${active?.year ?? 2026} hay ${total} estudiantes activos en ${vis.length} sección(es) visibles para tu perfil:`,
        results: vis
          .sort((a, b) => a.yearLevel - b.yearLevel || a.divisionNumber - b.divisionNumber)
          .map((s) => ({
            title: `${s.yearLevel}° ${s.divisionLetter} (${s.shift})`,
            subtitle: s.orientation,
            detail: `${enrs.filter((e) => e.sectionId === s.id).length} estudiantes activos`,
          })),
      });
    }

    // 8. Consulta de calendario / eventos (todos los roles, filtrado visibleToFamilies para familias)
    if (lower.includes("calendario") || lower.includes("receso") || lower.includes("fecha") || lower.includes("evento")) {
      const events = await db
        .select()
        .from(schema.calendarEvents)
        .where(user.role === "familia" ? eq(schema.calendarEvents.visibleToFamilies, true) : undefined)
        .orderBy(schema.calendarEvents.startDate)
        .limit(10);
      return NextResponse.json({
        answer: `Eventos registrados en el Calendario Escolar (${events.length}):`,
        results: events.map((e) => ({
          title: e.title,
          subtitle: `${e.startDate}${e.endDate ? ` al ${e.endDate}` : ""}`,
          detail: e.sourceReference ?? e.type,
          link: "/calendario",
        })),
      });
    }

    // 9. Búsqueda de estudiante acotada estrictamente al alcance del rol
    const token = q.replace(/[^\w/\-áéíóúñÁÉÍÓÚÑ\s]/g, "").trim();
    const words = token.split(/\s+/).filter((w) => w.length >= 3);
    const searchTerm = words[words.length - 1] ?? token;
    const pattern = `%${searchTerm}%`;

    const conds = [
      isNull(schema.students.deletedAt),
      or(
        ilike(schema.students.lastName, pattern),
        ilike(schema.students.firstName, pattern),
        ilike(schema.students.dni, pattern),
        ilike(schema.students.legajo, pattern),
      ),
    ];

    if (user.role === "familia") {
      const linked = await getLinkedStudentIds(user.id);
      if (!linked.length) {
        return NextResponse.json({ answer: "No hay estudiantes vinculados a tu cuenta.", results: [] });
      }
      conds.push(inArray(schema.students.id, linked));
    } else {
      const allowedSecs = await getAccessibleSectionIds(user);
      if (allowedSecs !== null && active) {
        if (allowedSecs.length === 0) {
          return NextResponse.json({
            answer: "No tenés cursos asignados para consultar estudiantes.",
            results: [],
          });
        }
        const enrRows = await db
          .select({ studentId: schema.enrollments.studentId })
          .from(schema.enrollments)
          .where(
            and(
              eq(schema.enrollments.schoolYearId, active.id),
              inArray(schema.enrollments.sectionId, allowedSecs),
            ),
          );
        const allowedStuIds = enrRows.map((r) => r.studentId);
        if (!allowedStuIds.length) {
          return NextResponse.json({ answer: "No hay estudiantes en tus cursos asignados.", results: [] });
        }
        conds.push(inArray(schema.students.id, allowedStuIds));
      }
    }

    const found = await db
      .select({
        id: schema.students.id,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
        status: schema.students.status,
      })
      .from(schema.students)
      .where(and(...conds))
      .limit(10);

    return NextResponse.json({
      answer: found.length
        ? `Encontré ${found.length} estudiante(s) coincidente(s) dentro de los permisos de tu rol (${ROLE_LABELS[user.role] ?? user.role}):`
        : `No encontré resultados para "${q}" dentro de las funciones habilitadas para tu perfil (${ROLE_LABELS[user.role] ?? user.role}). Probá con las sugerencias rápidas.`,
      results: found.map((s) => ({
        title: `${s.lastName}, ${s.firstName}`,
        subtitle: `Legajo ${s.legajo} · DNI ${s.dni}`,
        detail: `Estado: ${s.status}`,
        link:
          user.role === "familia"
            ? "/familias"
            : user.role === "docente"
              ? "/docentes"
              : `/matriculacion?student=${s.id}`,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
