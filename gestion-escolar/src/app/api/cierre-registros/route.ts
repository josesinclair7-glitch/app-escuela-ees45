import { NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, getAccessibleSectionIds } from "@/lib/rbac";
import {
  computeMonthlyCierreRegistros,
  computePeriodAttendanceClosure,
  isEducacionFisicaSubject,
  SCHOOL_DAY_EVENT_TYPES,
} from "@/lib/attendance-closure";
import {
  buildInstitutionalPdfHeader,
  addInstitutionalPdfPagination,
  PRINT_HEAD_STYLES,
  PRINT_TABLE_STYLES,
} from "@/lib/pdf-brand";
import { and, asc, desc, eq, gte, inArray, lte, or } from "drizzle-orm";

const MONTH_NAMES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

/**
 * GET /api/cierre-registros?year=2026&month=5&sectionId=...(&pdf=true)
 * Fase 7 Módulo 5: Cierre de Registros mensual para Preceptores y Conducción.
 */
export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);

    const now = new Date();
    const year = Number(searchParams.get("year") ?? now.getFullYear()) || now.getFullYear();
    const month = Math.min(12, Math.max(1, Number(searchParams.get("month") ?? now.getMonth() + 1) || 1));
    const requestedSectionId = searchParams.get("sectionId");
    const wantPdf = searchParams.get("pdf") === "true";

    const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const activeCycle =
      cycles.find((c) => c.year === year) ?? cycles.find((c) => c.status === "activo") ?? cycles[0];

    if (!activeCycle) {
      return NextResponse.json({ sections: [], result: null, movements: { altas: [], bajas: [] } });
    }

    const allowedSections = await getAccessibleSectionIds(user);
    const allSections = await db
      .select()
      .from(schema.sections)
      .where(eq(schema.sections.schoolYearId, activeCycle.id))
      .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber));

    const visibleSections =
      allowedSections === null ? allSections : allSections.filter((s) => allowedSections.includes(s.id));

    const targetSection =
      (requestedSectionId ? visibleSections.find((s) => s.id === requestedSectionId) : visibleSections[0]) ??
      null;

    if (!targetSection) {
      return NextResponse.json({ sections: visibleSections, result: null });
    }

    const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;
    const lastDay = new Date(year, month, 0).getDate();
    const monthEnd = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;

    // 1. Fechas excluidas (feriados, asuetos, lluvia, suspensión edilicia, ausencia docente, otras causas)
    const excludedMap = new Map<string, string>();
    const labelByType = new Map<string, string>(SCHOOL_DAY_EVENT_TYPES.map((t) => [t.key, t.label]));

    const dayEvents = await db
      .select()
      .from(schema.schoolDayEvents)
      .where(
        and(
          eq(schema.schoolDayEvents.schoolYearId, activeCycle.id),
          gte(schema.schoolDayEvents.date, monthStart),
          lte(schema.schoolDayEvents.date, monthEnd),
        ),
      );
    for (const ev of dayEvents) {
      if (ev.sectionId && ev.sectionId !== targetSection.id) continue;
      if (ev.shift !== "TODOS" && ev.shift !== targetSection.shift) continue;
      const baseLabel = labelByType.get(ev.eventType) ?? ev.eventType;
      excludedMap.set(ev.date, ev.reason ? `${baseLabel}: ${ev.reason}` : baseLabel);
    }

    // También considerar feriados / recesos / jornadas del calendario escolar oficial
    const calEvents = await db
      .select()
      .from(schema.calendarEvents)
      .where(
        and(
          eq(schema.calendarEvents.schoolYearId, activeCycle.id),
          gte(schema.calendarEvents.startDate, monthStart),
          lte(schema.calendarEvents.startDate, monthEnd),
        ),
      );
    for (const ce of calEvents) {
      if (["feriado", "receso", "jornada", "asueto"].includes(ce.type)) {
        const end = ce.endDate && ce.endDate >= ce.startDate ? ce.endDate : ce.startDate;
        const cur = new Date(`${ce.startDate}T12:00:00`);
        const endDt = new Date(`${end}T12:00:00`);
        while (cur <= endDt) {
          const iso = cur.toISOString().slice(0, 10);
          if (iso >= monthStart && iso <= monthEnd && !excludedMap.has(iso)) {
            excludedMap.set(iso, `${ce.type.toUpperCase()}: ${ce.title}`);
          }
          cur.setDate(cur.getDate() + 1);
        }
      }
    }

    // 2. Estudiantes matriculados en la sección (incluyendo altas y bajas/pases dentro del mes para Escenario B)
    const enrolled = await db
      .select({
        studentId: schema.students.id,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        legajo: schema.students.legajo,
        dni: schema.students.dni,
        enrollmentStatus: schema.enrollments.status,
        enrollmentStartDate: schema.enrollments.startDate,
        enrollmentEndDate: schema.enrollments.endDate,
        enrollmentCreatedAt: schema.enrollments.createdAt,
        entryDate: schema.students.entryDate,
        exitDate: schema.students.exitDate,
        deletedAt: schema.students.deletedAt,
      })
      .from(schema.enrollments)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .where(
        and(
          eq(schema.enrollments.schoolYearId, activeCycle.id),
          eq(schema.enrollments.sectionId, targetSection.id),
        ),
      )
      .orderBy(asc(schema.students.lastName), asc(schema.students.firstName));

    // Filtrar estudiantes que hayan pertenecido al curso al menos 1 día dentro del mes (respeta fechas exactas de ingreso/salida)
    const monthlyStudents = enrolled
      .map((e) => {
        const rawEntry = e.enrollmentStartDate ?? e.entryDate;
        const entryIso = rawEntry ? String(rawEntry).slice(0, 10) : null;
        const enrolledFrom =
          entryIso && entryIso >= monthStart && entryIso <= monthEnd ? entryIso : null;
        const excludedByFutureEntry = entryIso !== null && entryIso > monthEnd;

        const deletedIso = e.deletedAt ? new Date(e.deletedAt).toISOString().slice(0, 10) : null;
        const rawExit = e.enrollmentEndDate ?? e.exitDate ?? deletedIso;
        const exitIso = rawExit ? String(rawExit).slice(0, 10) : null;
        const enrolledUntil =
          exitIso && exitIso >= monthStart && exitIso <= monthEnd ? exitIso : null;
        const excludedByOldExit = exitIso !== null && exitIso < monthStart;

        return {
          studentId: e.studentId,
          fullName: `${e.lastName}, ${e.firstName}`,
          legajo: e.legajo,
          enrolledFrom,
          enrolledUntil,
          activeInMonth:
            !excludedByFutureEntry &&
            !excludedByOldExit &&
            (!enrolledFrom || enrolledFrom <= monthEnd) &&
            (!enrolledUntil || enrolledUntil >= monthStart),
        };
      })
      .filter((s) => s.activeInMonth);

    const stuIds = monthlyStudents.map((s) => s.studentId);

    // 3. Asistencia institucional del mes para el curso (incluye bandera `justified` para desglose JUST y `SUSP`)
    const instAttendance = stuIds.length
      ? await db
          .select({
            studentId: schema.attendanceInstitutional.studentId,
            date: schema.attendanceInstitutional.date,
            status: schema.attendanceInstitutional.status,
            justified: schema.attendanceInstitutional.justified,
          })
          .from(schema.attendanceInstitutional)
          .where(
            and(
              eq(schema.attendanceInstitutional.schoolYearId, activeCycle.id),
              eq(schema.attendanceInstitutional.sectionId, targetSection.id),
              gte(schema.attendanceInstitutional.date, monthStart),
              lte(schema.attendanceInstitutional.date, monthEnd),
            ),
          )
      : [];

    // 4. Ausencias en contraturno Educación Física del mes (0,5 inasistencia y 0,5 asistencia)
    const efSubjectAttendance = stuIds.length
      ? await db
          .select({
            studentId: schema.attendanceSubject.studentId,
            date: schema.subjectClasses.date,
            subjectName: schema.subjects.name,
            subjectCode: schema.subjects.code,
          })
          .from(schema.attendanceSubject)
          .innerJoin(schema.subjectClasses, eq(schema.subjectClasses.id, schema.attendanceSubject.classId))
          .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.subjectClasses.courseSubjectId))
          .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
          .where(
            and(
              eq(schema.courseSubjects.sectionId, targetSection.id),
              eq(schema.attendanceSubject.status, "ausente"),
              gte(schema.subjectClasses.date, monthStart),
              lte(schema.subjectClasses.date, monthEnd),
            ),
          )
      : [];

    const efAbsences = efSubjectAttendance
      .filter((r) => isEducacionFisicaSubject(r.subjectName, r.subjectCode))
      .map((r) => ({ studentId: r.studentId, date: r.date }));

    const result = computeMonthlyCierreRegistros({
      year,
      month,
      excludedDatesMap: excludedMap,
      students: monthlyStudents,
      institutionalAttendance: instAttendance,
      efAbsences,
    });

    // Correcciones 10 Punto 1: Detalle de Movimiento de Matrícula del mes (Altas / Ingresados y Bajas / Salidos)
    const rawMovements = await db
      .select({
        id: schema.enrollmentMovements.id,
        studentId: schema.enrollmentMovements.studentId,
        type: schema.enrollmentMovements.type,
        fromSectionId: schema.enrollmentMovements.fromSectionId,
        toSectionId: schema.enrollmentMovements.toSectionId,
        date: schema.enrollmentMovements.date,
        reason: schema.enrollmentMovements.reason,
        otherSchool: schema.enrollmentMovements.otherSchool,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
      })
      .from(schema.enrollmentMovements)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollmentMovements.studentId))
      .where(
        and(
          gte(schema.enrollmentMovements.date, monthStart),
          lte(schema.enrollmentMovements.date, monthEnd),
          or(
            eq(schema.enrollmentMovements.toSectionId, targetSection.id),
            eq(schema.enrollmentMovements.fromSectionId, targetSection.id),
          ),
        ),
      )
      .orderBy(asc(schema.enrollmentMovements.date), asc(schema.students.lastName));

    const altas: {
      studentId: string;
      fullName: string;
      dni: string;
      date: string;
      reason: string;
      otherSchool: string;
    }[] = [];
    const bajas: {
      studentId: string;
      fullName: string;
      dni: string;
      date: string;
      reason: string;
      otherSchool: string;
    }[] = [];

    for (const m of rawMovements) {
      const fullName = `${m.lastName}, ${m.firstName}`;
      const isAlta =
        m.toSectionId === targetSection.id &&
        ["inscripcion", "reinscripcion", "cambio_seccion", "reincorporacion", "promocion", "permanencia"].includes(
          m.type,
        );
      const isBaja =
        m.fromSectionId === targetSection.id &&
        ["pase", "baja", "egreso", "cambio_seccion", "eliminacion"].includes(m.type);

      if (isAlta) {
        altas.push({
          studentId: m.studentId,
          fullName,
          dni: m.dni,
          date: m.date,
          reason: m.reason || m.type.replace("_", " "),
          otherSchool: m.otherSchool || "—",
        });
      }
      if (isBaja) {
        bajas.push({
          studentId: m.studentId,
          fullName,
          dni: m.dni,
          date: m.date,
          reason: m.reason || m.type.replace("_", " "),
          otherSchool: m.otherSchool || "—",
        });
      }
    }

    const movements = { altas, bajas };

    // Fase 16 Módulo 7: Resumen de asistencia acumulado al cierre de cada período para cada estudiante de la sección
    const yearStart = `${activeCycle.year}-03-02`;
    const yearEnd = `${activeCycle.year}-12-18`;

    const yearExcludedMap = new Map<string, string>();
    const [allYearDayEvents, allYearCalEvents, cycleEvalPeriods, allYearInstAtt, allYearEfSubjAtt] =
      await Promise.all([
        db
          .select()
          .from(schema.schoolDayEvents)
          .where(eq(schema.schoolDayEvents.schoolYearId, activeCycle.id)),
        db
          .select()
          .from(schema.calendarEvents)
          .where(eq(schema.calendarEvents.schoolYearId, activeCycle.id)),
        db
          .select()
          .from(schema.evaluationPeriods)
          .where(eq(schema.evaluationPeriods.schoolYearId, activeCycle.id))
          .orderBy(asc(schema.evaluationPeriods.startDate)),
        db
          .select({
            studentId: schema.attendanceInstitutional.studentId,
            date: schema.attendanceInstitutional.date,
            status: schema.attendanceInstitutional.status,
            justified: schema.attendanceInstitutional.justified,
          })
          .from(schema.attendanceInstitutional)
          .where(
            and(
              eq(schema.attendanceInstitutional.schoolYearId, activeCycle.id),
              eq(schema.attendanceInstitutional.sectionId, targetSection.id),
            ),
          ),
        db
          .select({
            studentId: schema.attendanceSubject.studentId,
            date: schema.subjectClasses.date,
            subjectName: schema.subjects.name,
            subjectCode: schema.subjects.code,
          })
          .from(schema.attendanceSubject)
          .innerJoin(schema.subjectClasses, eq(schema.subjectClasses.id, schema.attendanceSubject.classId))
          .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.subjectClasses.courseSubjectId))
          .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
          .where(
            and(
              eq(schema.courseSubjects.sectionId, targetSection.id),
              eq(schema.attendanceSubject.status, "ausente"),
            ),
          ),
      ]);

    for (const ev of allYearDayEvents) {
      if (ev.sectionId && ev.sectionId !== targetSection.id) continue;
      if (ev.shift !== "TODOS" && ev.shift !== targetSection.shift) continue;
      const baseLabel = labelByType.get(ev.eventType) ?? ev.eventType;
      yearExcludedMap.set(ev.date, ev.reason ? `${baseLabel}: ${ev.reason}` : baseLabel);
    }

    for (const ce of allYearCalEvents) {
      if (["feriado", "receso", "jornada", "asueto"].includes(ce.type)) {
        const end = ce.endDate && ce.endDate >= ce.startDate ? ce.endDate : ce.startDate;
        const cur = new Date(`${ce.startDate}T12:00:00Z`);
        const endDt = new Date(`${end}T12:00:00Z`);
        while (cur <= endDt) {
          const iso = cur.toISOString().slice(0, 10);
          if (!yearExcludedMap.has(iso)) {
            yearExcludedMap.set(iso, `${ce.type.toUpperCase()}: ${ce.title}`);
          }
          cur.setUTCDate(cur.getUTCDate() + 1);
        }
      }
    }

    const allYearEfAbsences = allYearEfSubjAtt
      .filter((r) => isEducacionFisicaSubject(r.subjectName, r.subjectCode))
      .map((r) => ({ studentId: r.studentId, date: r.date }));

    const cycleStudentsForPeriods = enrolled
      .filter((e) => {
        const deletedIso = e.deletedAt ? new Date(e.deletedAt).toISOString().slice(0, 10) : null;
        const rawExit = e.enrollmentEndDate ?? e.exitDate ?? deletedIso;
        return !rawExit || String(rawExit).slice(0, 10) >= yearStart;
      })
      .map((e) => {
        const rawEntry = e.enrollmentStartDate ?? e.entryDate;
        const deletedIso = e.deletedAt ? new Date(e.deletedAt).toISOString().slice(0, 10) : null;
        const rawExit = e.enrollmentEndDate ?? e.exitDate ?? deletedIso;
        return {
          studentId: e.studentId,
          fullName: `${e.lastName}, ${e.firstName}`,
          legajo: e.legajo,
          dni: e.dni,
          enrolledFrom: rawEntry && String(rawEntry).slice(0, 10) > yearStart ? String(rawEntry).slice(0, 10) : null,
          enrolledUntil: rawExit ? String(rawExit).slice(0, 10) : null,
        };
      });

    const findPeriodEnd = (ruleCode: string, fallbackEnd: string) => {
      const found = cycleEvalPeriods.find((p) => p.ruleCode === ruleCode);
      return found?.endDate && found.endDate >= yearStart ? found.endDate : fallbackEnd;
    };

    const p1End = findPeriodEnd("cursada_preinforme_1", `${activeCycle.year}-05-15`);
    const c1End = findPeriodEnd("cursada_cuatrimestre_1", `${activeCycle.year}-07-17`);
    const p2End = findPeriodEnd("cursada_preinforme_2", `${activeCycle.year}-10-16`);
    const c2End = findPeriodEnd("cursada_cuatrimestre_2", yearEnd);

    const periodWindows = [
      {
        key: "cierre_preinforme_1",
        label: "Acumulado al Cierre 1.° Preinforme",
        startDate: yearStart,
        endDate: p1End,
      },
      {
        key: "cierre_cuatrimestre_1",
        label: "Acumulado al Cierre 1.° Cuatrimestre",
        startDate: yearStart,
        endDate: c1End,
      },
      {
        key: "cierre_preinforme_2",
        label: "Acumulado al Cierre 2.° Preinforme",
        startDate: yearStart,
        endDate: p2End,
      },
      {
        key: "cierre_cuatrimestre_2",
        label: "Acumulado al Cierre 2.° Cuatrimestre (Anual)",
        startDate: yearStart,
        endDate: c2End,
      },
      {
        key: "tramo_cuatrimestre_2",
        label: "Solo Tramo 2.° Cuatrimestre",
        startDate: `${activeCycle.year}-08-03`,
        endDate: c2End,
      },
    ];

    const periodClosures = periodWindows.map((pw) =>
      computePeriodAttendanceClosure({
        key: pw.key,
        label: pw.label,
        startDate: pw.startDate,
        endDate: pw.endDate,
        excludedDatesMap: yearExcludedMap,
        students: cycleStudentsForPeriods,
        institutionalAttendance: allYearInstAtt,
        efAbsences: allYearEfAbsences,
      }),
    );

    if (wantPdf) {
      const courseTitle = `${targetSection.yearLevel}° ${targetSection.divisionLetter} (Turno ${targetSection.shift})`;
      const monthName = MONTH_NAMES[month - 1] ?? String(month);
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      buildInstitutionalPdfHeader(
        doc,
        `CIERRE DE REGISTROS MENSUAL — ${courseTitle.toUpperCase()}`,
        `${monthName} ${year} · Días hábiles: ${result.diasHabilesMes} · Matrícula: ${result.studentsCount}`,
      );

      autoTable(doc, {
        startY: 34,
        head: [["Indicador Oficial del Mes", "Valor Calculado", "Fórmula / Criterio Aplicado"]],
        body: [
          [
            "A. Asistencia Perfecta (Posibles)",
            String(result.asistenciaPerfecta),
            result.hasEnrollmentMovements
              ? "Escenario B: suma de días hábiles reales por alumno (con altas/bajas)"
              : `Escenario A: ${result.studentsCount} alumnos × ${result.diasHabilesMes} días hábiles`,
          ],
          [
            "B.1 Total de Asistencias",
            String(result.totalAsistencias),
            "Llegadas tarde = Presente (1); 1/2 falta = 0,5 asist.; 1/4 falta = 0,75 asist.",
          ],
          [
            "B.2 Total de Inasistencias",
            `${result.totalInasistencias} (JUST: ${result.totalInasistenciasJustificadas} · Injust.: ${result.totalInasistenciasInjustificadas})`,
            `Control: ${result.totalAsistencias} + ${result.totalInasistencias} = ${result.asistenciaPerfecta} (JUST suma al tope anual de 28)`,
          ],
          [
            "C. Asistencia Media",
            `${result.asistenciaMediaRedondeada} (exacta: ${result.asistenciaMediaExacta.toFixed(2).replace(".", ",")})`,
            "Total Asistencias ÷ Días hábiles (redondeo administrativo ≥5 arriba / ≤4 abajo)",
          ],
          [
            "D.1 Porcentaje de Asistencia",
            `${result.pctAsistencia.toFixed(2).replace(".", ",")}%`,
            "(Total Asistencias × 100) ÷ Asistencia Perfecta",
          ],
          [
            "D.2 Porcentaje de Inasistencia",
            `${result.pctInasistencia.toFixed(2).replace(".", ",")}%`,
            `Cierre exacto: ${(result.pctAsistencia + result.pctInasistencia).toFixed(2).replace(".", ",")}%`,
          ],
        ],
        headStyles: PRINT_HEAD_STYLES,
        styles: { ...PRINT_TABLE_STYLES, fontSize: 8.5 },
      });

      const afterSummaryY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 100;

      autoTable(doc, {
        startY: afterSummaryY + 6,
        head: [["N°", "Legajo", "Estudiante", "Días Háb.", "Asist.", "Inasist. Total", "Inasist. JUST", "Injust."]],
        body: result.perStudent.map((s, idx) => [
          String(idx + 1),
          s.legajo,
          s.fullName,
          String(s.diasHabilesAlumno),
          String(s.asistencias),
          String(s.inasistencias),
          String(s.inasistenciasJustificadas),
          String(s.inasistenciasInjustificadas),
        ]),
        headStyles: PRINT_HEAD_STYLES,
        styles: { ...PRINT_TABLE_STYLES, fontSize: 8 },
      });

      // Correcciones 10 Punto 1: Tablas de Movimiento de Matrícula (Altas y Bajas del mes)
      const afterRosterY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 180) + 7;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(`ESTUDIANTES INGRESADOS (ALTAS DEL MES: ${movements.altas.length})`, 14, afterRosterY);
      autoTable(doc, {
        startY: afterRosterY + 2,
        pageBreak: "avoid",
        head: [["Apellido y Nombre", "DNI", "Fecha Ingreso", "Motivo / Observación", "Escuela de Procedencia"]],
        body:
          movements.altas.length > 0
            ? movements.altas.map((a) => [a.fullName, a.dni, a.date, a.reason, a.otherSchool])
            : [["Sin ingresos registrados en este mes.", "—", "—", "—", "—"]],
        headStyles: PRINT_HEAD_STYLES,
        styles: { ...PRINT_TABLE_STYLES, fontSize: 7.8 },
      });

      const afterAltasY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? afterRosterY + 25) + 7;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.text(`ESTUDIANTES SALIDOS (BAJAS DEL MES: ${movements.bajas.length})`, 14, afterAltasY);
      autoTable(doc, {
        startY: afterAltasY + 2,
        pageBreak: "avoid",
        head: [["Apellido y Nombre", "DNI", "Fecha Egreso/Baja", "Motivo / Observación", "Escuela de Destino"]],
        body:
          movements.bajas.length > 0
            ? movements.bajas.map((b) => [b.fullName, b.dni, b.date, b.reason, b.otherSchool])
            : [["Sin egresos ni bajas registrados en este mes.", "—", "—", "—", "—"]],
        headStyles: PRINT_HEAD_STYLES,
        styles: { ...PRINT_TABLE_STYLES, fontSize: 7.8 },
      });

      addInstitutionalPdfPagination(doc);
      const pdfBytes = Buffer.from(doc.output("arraybuffer"));
      return new NextResponse(pdfBytes, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="Cierre_Registros_${targetSection.yearLevel}${targetSection.divisionLetter}_${year}_${String(month).padStart(2, "0")}.pdf"`,
        },
      });
    }

    return NextResponse.json({
      sections: visibleSections,
      selectedSection: targetSection,
      activeCycleYear: activeCycle.year,
      availableCycles: cycles.map((c) => ({ year: c.year, status: c.status })),
      result,
      movements,
      periodClosures,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
