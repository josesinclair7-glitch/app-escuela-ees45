import { NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, getLinkedStudentIds } from "@/lib/rbac";
import { computeSubjectAttendance75Rule, isEducacionFisicaSubject } from "@/lib/attendance-closure";
import { sortByOfficialSubjectOrder } from "@/lib/subject-order";
import {
  buildInstitutionalPdfHeader,
  addInstitutionalPdfPagination,
  PRINT_HEAD_STYLES,
  PRINT_TABLE_STYLES,
} from "@/lib/pdf-brand";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";

function mapInstitutionalLabel(status: string, justified: boolean): { label: string; weight: number; code: string } {
  if (status === "SUSP") return { label: "Suspensión de clases (S/C)", weight: 0, code: "SUSP" };
  if (status === "presente") return { label: "Presente", weight: 0, code: "PRESENTE" };
  if (status === "ausente") {
    return justified
      ? { label: "Justificada (JUST)", weight: 1, code: "JUST" }
      : { label: "Ausente Injustificada", weight: 1, code: "AUSENTE" };
  }
  if (status === "tarde") return { label: "Llegada Tarde (1/4)", weight: 0.25, code: "TARDE" };
  if (status === "retiro_anticipado") {
    return justified
      ? { label: "Retiro Anticipado Justificado (1/2)", weight: 0.5, code: "JUST" }
      : { label: "Retiro Anticipado (1/2)", weight: 0.5, code: "RETIRO" };
  }
  return { label: status, weight: 0, code: status.toUpperCase() };
}

/**
 * GET /api/families/attendance(&studentId=...&pdf=true)
 * Correcciones 10 Punto 2: Sección exclusiva "Asistencia e Inasistencias" para Familias.
 */
export async function GET(req: Request) {
  try {
    const user = await requireUser(["familia", "estudiante"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const requestedStudentId = searchParams.get("studentId");
    const wantPdf = searchParams.get("pdf") === "true";

    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);

    const [dbUser] = await db
      .select({ preferences: schema.users.preferences })
      .from(schema.users)
      .where(eq(schema.users.id, user.id))
      .limit(1);
    const prefs =
      dbUser && typeof dbUser.preferences === "object" && dbUser.preferences !== null
        ? (dbUser.preferences as Record<string, unknown>)
        : {};
    const aicAccepted = user.role === "estudiante" ? true : typeof prefs.aicAcceptedAt === "string";

    const linkedStudentIds = await getLinkedStudentIds(user.id);
    const linked = linkedStudentIds.length
      ? await db
          .select({
            studentId: schema.students.id,
            legajo: schema.students.legajo,
            lastName: schema.students.lastName,
            firstName: schema.students.firstName,
            dni: schema.students.dni,
            sectionId: schema.enrollments.sectionId,
            yearLevel: schema.sections.yearLevel,
            divisionLetter: schema.sections.divisionLetter,
            shift: schema.sections.shift,
          })
          .from(schema.students)
          .leftJoin(
            schema.enrollments,
            and(
              eq(schema.enrollments.studentId, schema.students.id),
              activeCycle ? eq(schema.enrollments.schoolYearId, activeCycle.id) : eq(schema.enrollments.status, "activa"),
            ),
          )
          .leftJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
          .where(and(inArray(schema.students.id, linkedStudentIds), isNull(schema.students.deletedAt)))
      : [];

    if (requestedStudentId && !linked.some((l) => l.studentId === requestedStudentId)) {
      return NextResponse.json({ error: "No autorizado para consultar este estudiante" }, { status: 403 });
    }

    const targetStudents = requestedStudentId ? linked.filter((l) => l.studentId === requestedStudentId) : linked;
    const stuIds = targetStudents.map((s) => s.studentId);

    const instRows =
      stuIds.length && activeCycle
        ? await db
            .select()
            .from(schema.attendanceInstitutional)
            .where(
              and(
                eq(schema.attendanceInstitutional.schoolYearId, activeCycle.id),
                inArray(schema.attendanceInstitutional.studentId, stuIds),
              ),
            )
            .orderBy(desc(schema.attendanceInstitutional.date))
        : [];

    const subjRows =
      stuIds.length && activeCycle
        ? await db
            .select({
              studentId: schema.attendanceSubject.studentId,
              date: schema.subjectClasses.date,
              status: schema.attendanceSubject.status,
              observations: schema.attendanceSubject.observations,
              courseSubjectId: schema.courseSubjects.id,
              subjectName: schema.subjects.name,
              subjectCode: schema.subjects.code,
              subjectYearLevel: schema.subjects.yearLevel,
            })
            .from(schema.attendanceSubject)
            .innerJoin(schema.subjectClasses, eq(schema.subjectClasses.id, schema.attendanceSubject.classId))
            .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.subjectClasses.courseSubjectId))
            .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
            .where(
              and(
                eq(schema.courseSubjects.schoolYearId, activeCycle.id),
                inArray(schema.attendanceSubject.studentId, stuIds),
              ),
            )
            .orderBy(desc(schema.subjectClasses.date))
        : [];

    const reports = targetStudents.map((stu) => {
      const myInst = instRows.filter((r) => r.studentId === stu.studentId);
      const mySubj = subjRows.filter((r) => r.studentId === stu.studentId);

      let accumulated = 0;
      let justifiedAbsences = 0;
      let unjustifiedAbsences = 0;
      const justDates = new Set<string>();

      const chronological: {
        date: string;
        label: string;
        code: string;
        weight: number;
        observations: string | null;
      }[] = [];

      for (const r of myInst) {
        const mapped = mapInstitutionalLabel(r.status, Boolean(r.justified));
        if (r.status === "ausente") {
          accumulated += 1;
          if (r.justified) {
            justifiedAbsences += 1;
            justDates.add(r.date);
          } else {
            unjustifiedAbsences += 1;
          }
        } else if (r.status === "retiro_anticipado") {
          accumulated += 0.5;
          if (r.justified) justifiedAbsences += 0.5;
          else unjustifiedAbsences += 0.5;
        }
        chronological.push({
          date: r.date,
          label: mapped.label,
          code: mapped.code,
          weight: mapped.weight,
          observations: r.observations ?? null,
        });
      }

      // Agregar ausencias de contraturno Educación Física (1/2 falta = 0,5)
      for (const sr of mySubj) {
        if (sr.status === "ausente" && isEducacionFisicaSubject(sr.subjectName, sr.subjectCode)) {
          accumulated += 0.5;
          unjustifiedAbsences += 0.5;
          chronological.push({
            date: sr.date,
            label: "Contraturno Educación Física (1/2)",
            code: "CONTRATURNO_EF",
            weight: 0.5,
            observations: sr.observations ?? "Ausencia en contraturno de Educación Física",
          });
        }
      }

      chronological.sort((a, b) => b.date.localeCompare(a.date));
      accumulated = Math.round(accumulated * 100) / 100;
      const exceeded28 = accumulated > 28;

      // Agrupar asistencia por asignatura para el control del 75% (Res. 1650/24)
      const bySubjMap = new Map<
        string,
        {
          courseSubjectId: string;
          subjectName: string;
          subjectCode: string | null;
          yearLevel: number;
          records: { date: string; status: string }[];
        }
      >();
      for (const sr of mySubj) {
        const entry = bySubjMap.get(sr.courseSubjectId) ?? {
          courseSubjectId: sr.courseSubjectId,
          subjectName: sr.subjectName,
          subjectCode: sr.subjectCode,
          yearLevel: sr.subjectYearLevel,
          records: [],
        };
        entry.records.push({ date: sr.date, status: sr.status });
        bySubjMap.set(sr.courseSubjectId, entry);
      }

      const subjectAttendance75 = sortByOfficialSubjectOrder(
        [...bySubjMap.values()].map((item) => {
          const calc = computeSubjectAttendance75Rule({
            institutionalAbsences: accumulated,
            subjectRecords: item.records,
            institutionalJustifiedDates: justDates,
          });
          return {
            courseSubjectId: item.courseSubjectId,
            subjectName: item.subjectName,
            subjectCode: item.subjectCode,
            yearLevel: item.yearLevel,
            ...calc,
          };
        }),
        (x) => x.subjectName,
        (x) => x.yearLevel,
        (x) => x.subjectCode,
      );

      return {
        student: {
          ...stu,
          courseLabel: stu.yearLevel ? `${stu.yearLevel}° ${stu.divisionLetter ?? ""}`.trim() : "Sin curso",
        },
        accumulatedAbsences: accumulated,
        justifiedAbsences: Math.round(justifiedAbsences * 100) / 100,
        unjustifiedAbsences: Math.round(unjustifiedAbsences * 100) / 100,
        limitAnnual: 28,
        pctOfLimit: Math.min(100, Math.round((accumulated / 28) * 100)),
        exceeded28,
        chronological,
        subjectAttendance75,
      };
    });

    if (wantPdf) {
      const rep = reports[0];
      if (!rep) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      buildInstitutionalPdfHeader(
        doc,
        `RESUMEN DE ASISTENCIA E INASISTENCIAS — ${rep.student.lastName.toUpperCase()}, ${rep.student.firstName}`,
        `Ciclo Lectivo ${activeCycle?.year ?? 2026} · Curso: ${rep.student.courseLabel} · DNI ${rep.student.dni} · Legajo ${rep.student.legajo}`,
      );

      autoTable(doc, {
        startY: 34,
        head: [["Inasistencias Acumuladas", "Justificadas (JUST)", "Injustificadas", "Tope Anual Institucional", "Control 75% por Materia"]],
        body: [
          [
            String(rep.accumulatedAbsences).replace(".", ","),
            String(rep.justifiedAbsences).replace(".", ","),
            String(rep.unjustifiedAbsences).replace(".", ","),
            "28 inasistencias",
            rep.exceeded28 ? "ACTIVADO (> 28 faltas)" : "No requerido (≤ 28)",
          ],
        ],
        headStyles: PRINT_HEAD_STYLES,
        styles: { ...PRINT_TABLE_STYLES, fontSize: 8.5, halign: "center" },
      });

      let curY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 55) + 7;

      if (rep.exceeded28 && rep.subjectAttendance75.length > 0) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.setTextColor(15, 23, 42);
        doc.text("CONTROL DEL 75% DE ASISTENCIA POR ASIGNATURA (RES. 1650/24 — JUST NO PERJUDICA)", 14, curY);
        autoTable(doc, {
          startY: curY + 2,
          pageBreak: "avoid",
          head: [["Asignatura", "Clases Dictadas", "Presentes", "JUST Válidas", "% Asistencia", "Estado (≥75%)"]],
          body: rep.subjectAttendance75.map((s) => [
            s.subjectName,
            String(s.totalClassesTaught),
            String(s.presentCount),
            String(s.justifiedCount),
            `${s.subjectAttendancePct.toFixed(2).replace(".", ",")}%`,
            s.meets75Rule ? "CUMPLE (≥75%)" : "EN RIESGO (<75%)",
          ]),
          headStyles: PRINT_HEAD_STYLES,
          styles: { ...PRINT_TABLE_STYLES, fontSize: 8 },
        });
        curY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? curY + 30) + 7;
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text("DESGLOSE CRONOLÓGICO DE ASISTENCIA", 14, curY);

      autoTable(doc, {
        startY: curY + 2,
        head: [["Fecha", "Estado Registrado", "Cómputo", "Observaciones"]],
        body:
          rep.chronological.length > 0
            ? rep.chronological.map((c) => [
                c.date,
                c.label,
                c.weight > 0 ? String(c.weight).replace(".", ",") : "0",
                c.observations ?? "—",
              ])
            : [["—", "Sin registros de asistencia cargados en el ciclo lectivo.", "—", "—"]],
        headStyles: PRINT_HEAD_STYLES,
        styles: { ...PRINT_TABLE_STYLES, fontSize: 8 },
      });

      addInstitutionalPdfPagination(doc);
      const pdfBytes = Buffer.from(doc.output("arraybuffer"));
      return new NextResponse(pdfBytes, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="Asistencia_${rep.student.dni}_${activeCycle?.year ?? 2026}.pdf"`,
        },
      });
    }

    return NextResponse.json({
      activeCycleYear: activeCycle?.year ?? 2026,
      aicAccepted,
      reports,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
