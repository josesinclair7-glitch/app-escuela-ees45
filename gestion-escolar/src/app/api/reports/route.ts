import { NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import ExcelJS from "exceljs";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError, canAccessStudent, getAccessibleSectionIds } from "@/lib/rbac";
import {
  buildInstitutionalPdfHeader,
  addInstitutionalPdfPagination,
  getShieldDataUri,
  PRINT_HEAD_STYLES,
  PRINT_TABLE_STYLES,
} from "@/lib/pdf-brand";
import { getStudentAnnualBoletin, getSectionSabanaSummary, formatExactGrade } from "@/lib/annual-grades";
import { and, asc, desc, eq, gte, isNull, lte } from "drizzle-orm";

function getWeekBounds(isoDate: string): { monday: string; friday: string } {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const mon = new Date(dt);
  mon.setUTCDate(dt.getUTCDate() + diffToMonday);
  const fri = new Date(mon);
  fri.setUTCDate(mon.getUTCDate() + 4);
  return {
    monday: mon.toISOString().slice(0, 10),
    friday: fri.toISOString().slice(0, 10),
  };
}

function fmtDateAr(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d} / ${m} / ${y}`;
}

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const type = searchParams.get("type") ?? "matricula";
    const format = searchParams.get("format") ?? "pdf";
    const studentId = searchParams.get("studentId");
    const sectionId = searchParams.get("sectionId");
    const date = searchParams.get("date") ?? new Date().toISOString().slice(0, 10);

    // 1. BOLETÍN ANUAL OFICIAL (permitido a Conducción, Familia vinculada y Estudiante titular)
    if (type === "boletin" && studentId) {
      if (user.role !== "conduccion" && user.role !== "familia" && user.role !== "estudiante") {
        return NextResponse.json(
          { error: "La descarga de informes PDF está restringida a Conducción (y Boletín propio para Familias)" },
          { status: 403 },
        );
      }
      if (!(await canAccessStudent(user, studentId))) {
        return NextResponse.json({ error: "No autorizado para descargar este boletín" }, { status: 403 });
      }
      const boletin = await getStudentAnnualBoletin(studentId);
      if (!boletin) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

      const { student: stu, enrollment: cur, schoolYear, rows, examRows = [], absences } = boletin;
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      buildInstitutionalPdfHeader(
        doc,
        `BOLETÍN INTEGRAL DE CALIFICACIONES — CICLO LECTIVO ${schoolYear}`,
        `Legajo ${stu.legajo} · ${stu.lastName}, ${stu.firstName} · DNI ${stu.dni}`,
      );

      doc.setFontSize(9.5);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(15, 23, 42);
      doc.text(
        `Estudiante: ${stu.lastName}, ${stu.firstName}   |   DNI: ${stu.dni}   |   Legajo: ${stu.legajo}   |   Curso: ${
          cur ? `${cur.yearLevel}° ${cur.divisionLetter} (${cur.shift})` : "Sin sección activa"
        }`,
        14,
        37,
      );

      const tableBody: (string | number)[][] = rows.length
        ? rows.map((r) => [
            r.cursadaCondition === "RECURSA"
              ? `${r.subjectName} [RECURSA]`
              : r.cursadaCondition === "CURSA POR 1RA VEZ"
                ? `${r.subjectName} [1RA VEZ]`
                : r.subjectName,
            r.c1Prelim ?? "",
            r.c1Close != null ? String(r.c1Close) : "",
            r.c2Prelim ?? "",
            r.c2Intensif1c ?? "",
            r.c2Close != null ? String(r.c2Close) : "",
            r.intensifDic ?? "",
            r.intensifFeb ?? "",
            r.finalGrade != null ? formatExactGrade(r.finalGrade, true) : "",
            [r.obsC1, r.obsC2].filter(Boolean).join(" / "),
          ])
        : [["Sin materias asignadas en el ciclo lectivo", "", "", "", "", "", "", "", "", ""]];

      tableBody.push([
        "Inasistencias",
        "",
        absences.c1Formatted,
        "",
        "",
        absences.c2Formatted,
        "",
        "",
        `Total: ${absences.totalFormatted}`,
        `Ausentes: ${absences.ausentes} · Tardes: ${absences.tardes}${absences.retiros > 0 ? ` · Retiros: ${absences.retiros}` : ""}`,
      ]);

      autoTable(doc, {
        startY: 41,
        theme: "grid",
        head: [
          [
            { content: "Materia", rowSpan: 2, styles: { valign: "middle" } },
            { content: "1.° Cuatrimestre", colSpan: 2, styles: { halign: "center" } },
            { content: "2.° Cuatrimestre e Intensif. 1.°C", colSpan: 3, styles: { halign: "center" } },
            { content: "Diciembre", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
            { content: "Febrero", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
            { content: "Calificación Final\n(Sin redondeo)", rowSpan: 2, styles: { halign: "center", valign: "middle" } },
            { content: "Observaciones", rowSpan: 2, styles: { valign: "middle" } },
          ],
          [
            { content: "1.° Preinforme", styles: { halign: "center" } },
            { content: "1.° Cuatrim.", styles: { halign: "center" } },
            { content: "2.° Preinforme", styles: { halign: "center" } },
            { content: "Intensif. 1.°C", styles: { halign: "center" } },
            { content: "2.° Cuatrim.", styles: { halign: "center" } },
          ],
        ],
        body: tableBody,
        styles: { ...PRINT_TABLE_STYLES, fontSize: 7.4, cellPadding: 2 },
        headStyles: PRINT_HEAD_STYLES,
        columnStyles: {
          0: { cellWidth: 52, fontStyle: "bold" },
          1: { cellWidth: 20, halign: "center" },
          2: { cellWidth: 18, halign: "center" },
          3: { cellWidth: 20, halign: "center" },
          4: { cellWidth: 20, halign: "center" },
          5: { cellWidth: 18, halign: "center" },
          6: { cellWidth: 20, halign: "center" },
          7: { cellWidth: 20, halign: "center" },
          8: { cellWidth: 23, halign: "center", fontStyle: "bold" },
          9: { cellWidth: 57 },
        },
        didParseCell(data) {
          if (data.section === "body" && data.row.index === tableBody.length - 1) {
            data.cell.styles.fontStyle = "bold";
            data.cell.styles.lineWidth = 0.35;
          }
        },
      });

      // Fase 4 Punto 1c: Incluir Mesas Examinadoras y Materias Pendientes en el mismo Boletín Integral PDF
      const afterMainY = ((doc as any).lastAutoTable?.finalY ?? 150) + 6;
      const pageHeight = doc.internal.pageSize.getHeight();
      let examStartY = afterMainY;
      if (examStartY + 26 > pageHeight - 14) {
        doc.addPage();
        examStartY = 18;
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.8);
      doc.setTextColor(15, 23, 42);
      doc.text("MESAS EXAMINADORAS Y MATERIAS PENDIENTES DE ACREDITACIÓN", 14, examStartY);

      autoTable(doc, {
        startY: examStartY + 2.5,
        theme: "grid",
        head: [
          [
            "Materia",
            "Año",
            "Instancia / Mesa",
            "Agosto",
            "Diciembre",
            "Febrero",
            "Calif. Final",
            "Estado",
            "Saberes Pendientes / Observaciones",
          ],
        ],
        body: examRows.length
          ? examRows.map((er) => [
              er.subjectName,
              `${er.yearLevel}°`,
              `${Array.isArray(er.periods) ? er.periods.join(" / ") : "MESA"}${er.examDate ? ` (${er.examDate})` : ""}`,
              er.agostoGrade ?? "-",
              er.diciembreGrade ?? "-",
              er.febreroGrade ?? "-",
              er.finalGrade ?? "-",
              er.condition ?? "PENDIENTE",
              er.finalPendingSaberes || er.initialPendingSaberes || "-",
            ])
          : [["No registra materias pendientes ni inscripciones activas en mesas examinadoras", "-", "-", "-", "-", "-", "-", "-", "-"]],
        styles: { ...PRINT_TABLE_STYLES, fontSize: 7.2, cellPadding: 1.8 },
        headStyles: PRINT_HEAD_STYLES,
        columnStyles: {
          0: { cellWidth: 62, fontStyle: "bold" },
          1: { cellWidth: 14, halign: "center" },
          2: { cellWidth: 38, halign: "center" },
          3: { cellWidth: 18, halign: "center" },
          4: { cellWidth: 20, halign: "center" },
          5: { cellWidth: 18, halign: "center" },
          6: { cellWidth: 20, halign: "center", fontStyle: "bold" },
          7: { cellWidth: 28, halign: "center" },
          8: { cellWidth: 50 },
        },
      });

      addInstitutionalPdfPagination(doc);
      return new NextResponse(Buffer.from(doc.output("arraybuffer")), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="boletin_${stu.legajo.replace("/", "-")}.pdf"`,
        },
      });
    }

    // 2. PLANILLA SÁBANA DE DOBLE ENTRADA POR CURSO (Conducción y Preceptoría en Excel; PDF restringido si no es Conducción/Preceptor)
    if (type === "sabana-calificaciones") {
      if (user.role !== "conduccion" && user.role !== "preceptor") {
        return NextResponse.json({ error: "No autorizado" }, { status: 403 });
      }
      if (format === "pdf" && user.role !== "conduccion" && user.role !== "preceptor") {
        return NextResponse.json({ error: "No autorizado" }, { status: 403 });
      }
      if (!sectionId) {
        return NextResponse.json(
          { error: "Debe seleccionar un curso/sección para generar la planilla sábana de calificaciones" },
          { status: 400 },
        );
      }
      const allowedSecs = await getAccessibleSectionIds(user);
      if (allowedSecs !== null && !allowedSecs.includes(sectionId)) {
        return NextResponse.json({ error: "No tiene permisos sobre esta sección" }, { status: 403 });
      }

      const sabana = await getSectionSabanaSummary(sectionId, date);
      if (!sabana) return NextResponse.json({ error: "Sección no encontrada" }, { status: 404 });

      const { section: sec, subjects, rows, upToDate } = sabana;
      const courseLabel = `${sec.yearLevel}° ${sec.divisionLetter} (${sec.shift})`;

      if (format === "xlsx") {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet(`Sábana ${sec.yearLevel}${sec.divisionLetter}`);

        ws.addRow([
          `E.E.S. N° 45 — PLANILLA SÁBANA DE CALIFICACIONES E INASISTENCIAS A LA FECHA (${upToDate})`,
        ]);
        ws.addRow([
          `Curso: ${courseLabel} · Ciclo Lectivo ${sec.year} · Estudiantes: ${rows.length}`,
        ]);
        ws.addRow([]);

        const headerRow = ws.addRow([
          "Legajo",
          "DNI",
          "Estudiante (Apellido y Nombre)",
          ...subjects.map((s) => s.subjectName),
          `Inasistencias al ${upToDate}`,
          "Inasist. 1°C",
          "Inasist. 2°C",
          "Días Ausente",
          "Llegadas Tarde",
        ]);
        headerRow.font = { bold: true };

        for (const r of rows) {
          ws.addRow([
            r.student.legajo,
            r.student.dni,
            `${r.student.lastName}, ${r.student.firstName}`,
            ...subjects.map((s) => r.cells[s.id]?.summary ?? "—"),
            Number(r.absences.total.toFixed(2)),
            Number(r.absences.c1.toFixed(2)),
            Number(r.absences.c2.toFixed(2)),
            r.absences.ausentes,
            r.absences.tardes,
          ]);
        }

        ws.views = [{ state: "frozen", xSplit: 3, ySplit: 4 }];
        ws.columns.forEach((col, idx) => {
          col.width = idx === 2 ? 32 : idx < 2 ? 13 : 18;
        });

        const wsDetail = wb.addWorksheet("Detalle por Instancia");
        const detHead = wsDetail.addRow([
          "Legajo",
          "DNI",
          "Estudiante",
          "Materia",
          "1°C Val. Prelim.",
          "1°C Cierre",
          "2°C Val. Prelim.",
          "Int. 1°C en 2°C",
          "2°C Cierre",
          "Int. Diciembre",
          "Int. Febrero",
          "Calif. Final",
          "Obs. 1°C",
          "Obs. 2°C",
        ]);
        detHead.font = { bold: true };
        for (const r of rows) {
          for (const s of subjects) {
            const d = r.cells[s.id]?.detail;
            wsDetail.addRow([
              r.student.legajo,
              r.student.dni,
              `${r.student.lastName}, ${r.student.firstName}`,
              s.subjectName,
              d?.c1Prelim ?? "",
              d?.c1Close ?? "",
              d?.c2Prelim ?? "",
              d?.c2Intensif1c ?? "",
              d?.c2Close ?? "",
              d?.intensifDic ?? "",
              d?.intensifFeb ?? "",
              d?.finalGrade ?? "",
              d?.obsC1 ?? "",
              d?.obsC2 ?? "",
            ]);
          }
        }

        const buf = Buffer.from(await wb.xlsx.writeBuffer());
        return new NextResponse(buf, {
          headers: {
            "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": `attachment; filename="sabana_${sec.yearLevel}${sec.divisionLetter}_${upToDate}.xlsx"`,
          },
        });
      }

      // PDF apto para impresión (fondo blanco, bordes limpios)
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      buildInstitutionalPdfHeader(
        doc,
        `PLANILLA SÁBANA DE CALIFICACIONES E INASISTENCIAS — ${courseLabel}`,
        `Ciclo ${sec.year} · Corte a la fecha: ${upToDate} · ${rows.length} estudiantes`,
      );

      const shortSubj = (name: string) => (name.length > 16 ? `${name.slice(0, 15)}.` : name);
      autoTable(doc, {
        startY: 35,
        theme: "grid",
        head: [
          [
            "Legajo",
            "Estudiante",
            ...subjects.map((s) => shortSubj(s.subjectName)),
            `Inasist.\nal ${upToDate}`,
          ],
        ],
        body: rows.length
          ? rows.map((r) => [
              r.student.legajo,
              `${r.student.lastName}, ${r.student.firstName}`,
              ...subjects.map((s) => r.cells[s.id]?.summary ?? "—"),
              r.absences.totalFormatted,
            ])
          : [["-", "Sin estudiantes activos en la sección seleccionada", ...subjects.map(() => "-"), "0"]],
        styles: { ...PRINT_TABLE_STYLES, fontSize: 6.5, cellPadding: 1.4, halign: "center", valign: "middle" },
        headStyles: { ...PRINT_HEAD_STYLES, fontSize: 6.3, halign: "center" },
        columnStyles: {
          0: { cellWidth: 15, halign: "left" },
          1: { cellWidth: 38, halign: "left", fontStyle: "bold" },
        },
      });

      addInstitutionalPdfPagination(doc);
      return new NextResponse(Buffer.from(doc.output("arraybuffer")), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="sabana_${sec.yearLevel}${sec.divisionLetter}_${upToDate}.pdf"`,
        },
      });
    }

    // 2b. FASE 17 MÓDULO 4: CONSTANCIA DE PASE OFICIAL (PDF con membrete, condición académica automática, boletín y espacio para sello/firma)
    if (type === "constancia-pase" && studentId) {
      if (user.role !== "conduccion" && user.role !== "preceptor") {
        return NextResponse.json(
          { error: "La generación de Constancia de Pase está habilitada únicamente para Conducción y Preceptoría." },
          { status: 403 },
        );
      }

      const boletin = await getStudentAnnualBoletin(studentId);
      if (!boletin) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

      const { student: stu, enrollment: cur, schoolYear, rows, absences } = boletin;

      // Buscar último movimiento de pase/salida o parámetros explícitos
      const [fullStu] = await db.select().from(schema.students).where(eq(schema.students.id, studentId)).limit(1);
      const stuMovements = await db
        .select()
        .from(schema.enrollmentMovements)
        .where(eq(schema.enrollmentMovements.studentId, studentId))
        .orderBy(desc(schema.enrollmentMovements.date), desc(schema.enrollmentMovements.createdAt));

      const lastPaseMove = stuMovements.find((m) => ["pase", "baja", "egreso", "desvinculacion"].includes(m.type));

      // Última sección si ya fue dado de baja en enrollments
      let courseText = cur ? `${cur.yearLevel}.° Año "${cur.divisionLetter}" (Turno ${cur.shift})` : "";
      let stuYearLevel = cur?.yearLevel ?? 1;
      if (!courseText) {
        const [lastEnr] = await db
          .select({
            yearLevel: schema.sections.yearLevel,
            divisionLetter: schema.sections.divisionLetter,
            shift: schema.sections.shift,
          })
          .from(schema.enrollments)
          .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
          .where(eq(schema.enrollments.studentId, studentId))
          .orderBy(desc(schema.enrollments.createdAt))
          .limit(1);
        if (lastEnr) {
          courseText = `${lastEnr.yearLevel}.° Año "${lastEnr.divisionLetter}" (Turno ${lastEnr.shift})`;
          stuYearLevel = lastEnr.yearLevel;
        } else {
          courseText = "Educación Secundaria";
        }
      }

      const destSchoolParam = (searchParams.get("destinationSchool") ?? "").trim();
      const destSchool =
        destSchoolParam ||
        lastPaseMove?.otherSchool ||
        fullStu?.destinationSchool ||
        "................................................................";
      const paseDateIso =
        (searchParams.get("paseDate") ?? "").trim() ||
        lastPaseMove?.date ||
        fullStu?.exitDate ||
        date;

      // Determinar automáticamente materias pendientes de años anteriores (< stuYearLevel)
      const [allSubjects, stuDefs, stuLm, stuPriorOutcomes] = await Promise.all([
        db.select().from(schema.subjects).orderBy(asc(schema.subjects.yearLevel), asc(schema.subjects.name)),
        db
          .select()
          .from(schema.studentTrajectoryDefinitions)
          .where(eq(schema.studentTrajectoryDefinitions.studentId, studentId)),
        db
          .select()
          .from(schema.libroMatrizEntries)
          .where(eq(schema.libroMatrizEntries.studentId, studentId)),
        db
          .select({
            subjectId: schema.subjectOutcomes.subjectId,
            status: schema.subjectOutcomes.status,
            schoolYearId: schema.subjectOutcomes.schoolYearId,
          })
          .from(schema.subjectOutcomes)
          .where(and(eq(schema.subjectOutcomes.studentId, studentId), eq(schema.subjectOutcomes.status, "pendiente"))),
      ]);

      const [activeCycleRow] = await db
        .select()
        .from(schema.schoolYears)
        .where(eq(schema.schoolYears.status, "activo"))
        .limit(1);

      const approvedLmSubjIds = new Set(
        stuLm.filter((l) => Number(l.finalGrade) >= 4 && l.subjectId).map((l) => l.subjectId as string),
      );
      const approvedLmNames = new Set(
        stuLm
          .filter((l) => Number(l.finalGrade) >= 4)
          .map((l) => `${l.yearLevel}::${l.subjectName.trim().toUpperCase()}`),
      );
      const subjById = new Map(allSubjects.map((s) => [s.id, s]));

      const pendingMap = new Map<string, { name: string; yearLevel: number }>();
      if (stuYearLevel > 1) {
        for (const d of stuDefs) {
          const sb = subjById.get(d.subjectId);
          if (!sb || sb.yearLevel >= stuYearLevel) continue;
          if (d.edteState === "APROBADA") continue;
          if (approvedLmSubjIds.has(sb.id) || approvedLmNames.has(`${sb.yearLevel}::${sb.name.trim().toUpperCase()}`)) {
            continue;
          }
          if (
            d.owedFromPrevious ||
            ["A_INTENSIFICAR", "A_RECURSAR", "PENDIENTE_DEFINICION", "SIN_CURSAR"].includes(d.edteState)
          ) {
            pendingMap.set(sb.id, { name: sb.name, yearLevel: sb.yearLevel });
          }
        }
        for (const po of stuPriorOutcomes) {
          if (activeCycleRow && po.schoolYearId === activeCycleRow.id) continue;
          const sb = subjById.get(po.subjectId);
          if (!sb || sb.yearLevel >= stuYearLevel) continue;
          if (approvedLmSubjIds.has(sb.id) || approvedLmNames.has(`${sb.yearLevel}::${sb.name.trim().toUpperCase()}`)) {
            continue;
          }
          pendingMap.set(sb.id, { name: sb.name, yearLevel: sb.yearLevel });
        }
      }

      const pendingSubjectsList = [...pendingMap.values()].sort(
        (a, b) => a.yearLevel - b.yearLevel || a.name.localeCompare(b.name, "es"),
      );

      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();
      buildInstitutionalPdfHeader(
        doc,
        "CONSTANCIA DE PASE",
        `Legajo ${stu.legajo} · ${stu.firstName} ${stu.lastName} · DNI ${stu.dni} · Fecha: ${fmtDateAr(paseDateIso)}`,
      );

      // Título formal centrado
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13.5);
      doc.text("CONSTANCIA DE PASE", pageWidth / 2, 40, { align: "center" });

      // Leyenda previa oficial
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.8);
      const studentFullDisplay = `${stu.firstName} ${stu.lastName}`.trim();
      const preambleText =
        `La Dirección de la Escuela de Educación Secundaria N° 45 de Longchamps (Distrito Almirante Brown, Provincia de Buenos Aires) ` +
        `hace constar que se concede pase al/la estudiante ${studentFullDisplay} (DNI N° ${stu.dni}, Legajo N° ${stu.legajo}), ` +
        `quien cursaba ${courseText} durante el Ciclo Lectivo ${schoolYear}, con destino a la escuela ${destSchool}, ` +
        `registrándose la salida con fecha ${fmtDateAr(paseDateIso)}.`;
      const wrappedPreamble = doc.splitTextToSize(preambleText, pageWidth - 28);
      doc.text(wrappedPreamble, 14, 48);

      let cursorY = 48 + wrappedPreamble.length * 4.8 + 3;

      // Recuadro de Condición Académica Automática
      const academicConditionText =
        pendingSubjectsList.length === 0
          ? "No adeuda materias de años anteriores."
          : `Adeuda las siguientes materias pendientes: ${pendingSubjectsList
              .map((p) => `${p.name} (${p.yearLevel}.° Año)`)
              .join("; ")}.`;

      const wrappedCond = doc.splitTextToSize(academicConditionText, pageWidth - 34);
      const boxHeight = Math.max(11, wrappedCond.length * 4.6 + 6);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.35);
      doc.rect(14, cursorY, pageWidth - 28, boxHeight);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.2);
      doc.text(wrappedCond, 17, cursorY + 5.5);

      cursorY += boxHeight + 6;

      // Boletín de Calificaciones del Ciclo Lectivo adjunto en el mismo documento
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.text(
        `DETALLE DE CALIFICACIONES E INASISTENCIAS (BOLETÍN CICLO LECTIVO ${schoolYear})`,
        14,
        cursorY,
      );

      const boletinBody: (string | number)[][] = rows.length
        ? rows.map((r) => [
            r.cursadaCondition === "RECURSA" ? `${r.subjectName} (Recursa)` : r.subjectName,
            r.c1Prelim ?? "-",
            r.c1Close != null ? String(r.c1Close) : "-",
            r.c2Prelim ?? "-",
            r.c2Intensif1c ?? "-",
            r.c2Close != null ? String(r.c2Close) : "-",
            r.intensifDic ?? "-",
            r.intensifFeb ?? "-",
            r.finalGrade != null ? formatExactGrade(r.finalGrade, true) : "-",
          ])
        : [["Sin calificaciones registradas en el ciclo lectivo actual", "-", "-", "-", "-", "-", "-", "-", "-"]];

      boletinBody.push([
        "INASISTENCIAS ACUMULADAS A LA FECHA",
        "",
        `1°C: ${absences.c1Formatted}`,
        "",
        "",
        `2°C: ${absences.c2Formatted}`,
        "",
        "",
        `Total: ${absences.totalFormatted}`,
      ]);

      autoTable(doc, {
        startY: cursorY + 2.5,
        theme: "grid",
        head: [
          [
            "Materia",
            "1° Preinf.",
            "1° Cuatr.",
            "2° Preinf.",
            "Int. 1°C",
            "2° Cuatr.",
            "Dic.",
            "Feb.",
            "Final",
          ],
        ],
        body: boletinBody,
        styles: { ...PRINT_TABLE_STYLES, fontSize: 7.4, cellPadding: 1.7, halign: "center" },
        headStyles: { ...PRINT_HEAD_STYLES, fontSize: 7.3, halign: "center" },
        columnStyles: {
          0: { halign: "left", fontStyle: "bold", cellWidth: 62 },
          8: { fontStyle: "bold" },
        },
        didParseCell(data) {
          if (data.section === "body" && data.row.index === boletinBody.length - 1) {
            data.cell.styles.fontStyle = "bold";
          }
        },
      });

      // Espacio al pie para Sello Institucional y Firma/Sello de Secretario/a o Director/a
      let sigBaseY = ((doc as any).lastAutoTable?.finalY ?? 200) + 14;
      const pageHeight = doc.internal.pageSize.getHeight();
      if (sigBaseY + 36 > pageHeight - 14) {
        doc.addPage();
        sigBaseY = 36;
      }

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.8);
      doc.text(
        `Se extiende la presente constancia en Longchamps, Almirante Brown, a los ${fmtDateAr(paseDateIso)}, para ser presentada ante las autoridades de ${destSchool}.`,
        14,
        sigBaseY,
      );

      const boxY = sigBaseY + 8;
      // Cuadro izquierdo: Sello Institucional
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.3);
      doc.rect(20, boxY, 68, 24);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.2);
      doc.text("SELLO INSTITUCIONAL", 54, boxY + 20, { align: "center" });

      // Bloque derecho: Firma y Sello Secretario/a o Director/a
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text("......................................................................", 150, boxY + 15, {
        align: "center",
      });
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.4);
      doc.text("Firma y Sello de Secretario/a o Director/a", 150, boxY + 20, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
      doc.text("E.E.S. N° 45 — Almirante Brown", 150, boxY + 24, { align: "center" });

      addInstitutionalPdfPagination(doc);
      return new NextResponse(Buffer.from(doc.output("arraybuffer")), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="constancia_pase_${stu.legajo.replace("/", "-")}.pdf"`,
        },
      });
    }

    // Fase 2 - Punto 1: Todos los demás informes PDF son EXCLUSIVOS del rol CONDUCCIÓN
    if (user.role !== "conduccion") {
      return NextResponse.json(
        { error: "El acceso y descarga de Informes PDF está restringido exclusivamente al rol Conducción" },
        { status: 403 },
      );
    }

    // 3. PARTE DIARIO GENERAL PDF — FIEL AL MODELO OFICIAL EN REFERENCIA_STITCH (Punto 2c)
    if (type === "parte-diario") {
      const [activeCycle] = await db
        .select()
        .from(schema.schoolYears)
        .where(eq(schema.schoolYears.status, "activo"))
        .limit(1);
      const secs = activeCycle
        ? await db
            .select()
            .from(schema.sections)
            .where(eq(schema.sections.schoolYearId, activeCycle.id))
            .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber))
        : [];
      const enrs = activeCycle
        ? await db
            .select()
            .from(schema.enrollments)
            .where(and(eq(schema.enrollments.schoolYearId, activeCycle.id), eq(schema.enrollments.status, "activa")))
        : [];
      const att = await db
        .select()
        .from(schema.attendanceInstitutional)
        .where(eq(schema.attendanceInstitutional.date, date));

      let totIns = 0;
      let totPre = 0;
      let totAus = 0;

      const rows: (string | number)[][] = secs.map((s) => {
        const ins = enrs.filter((e) => e.sectionId === s.id).length;
        const sa = att.filter((a) => a.sectionId === s.id);
        const pre = sa.filter((a) => a.status === "presente" || a.status === "tarde").length;
        const aus = sa.filter((a) => a.status === "ausente").length;
        totIns += ins;
        totPre += pre;
        totAus += aus;
        return [`${s.yearLevel}°${s.divisionLetter}`, ins, pre, aus];
      });
      rows.push(["TOTALES", totIns, totPre, totAus]);

      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();

      // Escudo oficial E.E.S. N° 45 sobre fondo blanco (sin ningún fondo oscuro)
      const shield = getShieldDataUri();
      if (shield) {
        try {
          doc.addImage(shield, "JPEG", 16, 12, 20, 25);
        } catch {
          // ignore
        }
      }

      doc.setTextColor(0, 0, 0);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10.5);
      doc.text("SUBSECRETARÍA DE EDUCACIÓN", pageWidth / 2, 17, { align: "center" });
      doc.text("DIRECCIÓN PROVINCIAL DE EDUCACIÓN SECUNDARIA", pageWidth / 2, 23, { align: "center" });

      doc.setFontSize(18);
      doc.text("PARTE DIARIO GENERAL", pageWidth / 2, 33, { align: "center" });

      doc.setFontSize(14);
      doc.text("ESCUELA DE EDUCACIÓN SECUNDARIA N° 45", pageWidth / 2, 42, { align: "center" });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(12);
      doc.text("de ALTE. BROWN", pageWidth / 2, 49, { align: "center" });

      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text(`Fecha:  ${fmtDateAr(date)}`, pageWidth / 2, 58, { align: "center" });

      autoTable(doc, {
        startY: 65,
        margin: { left: 22, right: 22 },
        theme: "grid",
        head: [["AÑOS /\nSECCIONES", "MATRICULADAS\n/OS", "PRESENTES", "AUSENTES"]],
        body: rows,
        styles: {
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.45,
          fontSize: 12,
          cellPadding: 3.8,
          halign: "center",
          valign: "middle",
        },
        headStyles: {
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0],
          fontStyle: "bold",
          lineColor: [0, 0, 0],
          lineWidth: 0.55,
          fontSize: 11,
        },
        columnStyles: {
          0: { fontStyle: "bold", cellWidth: 42 },
          1: { cellWidth: 42 },
          2: { cellWidth: 41 },
          3: { cellWidth: 41 },
        },
        didParseCell(data) {
          if (data.section === "body" && data.row.index === rows.length - 1) {
            data.cell.styles.fontStyle = "bold";
            data.cell.styles.lineWidth = 0.6;
          }
        },
      });

      const finalY = (doc as any).lastAutoTable?.finalY ?? 200;
      const sigY = Math.min(finalY + 28, 265);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text("...........................................................", 22, sigY);
      doc.setFont("helvetica", "bold");
      doc.text("Firma de responsable", 32, sigY + 6);
      doc.setFontSize(8.5);
      doc.text("DIRECCIÓN GENERAL DE CULTURA Y EDUCACIÓN", 22, sigY + 12);

      return new NextResponse(Buffer.from(doc.output("arraybuffer")), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="parte_diario_${date}.pdf"`,
        },
      });
    }

    // 4. INFORME SEMANAL DE ASISTENCIA DOCENTE PDF — Fase 3 Punto 5b: INCLUIR ÚNICAMENTE DOCENTES CON AUSENCIAS EN ESA SEMANA
    if (type === "asistencia-docente-semanal" || type === "asistencia-docente") {
      const { monday, friday } = getWeekBounds(date);

      const schedAbsentRows = await db
        .select({
          date: schema.teacherScheduleAttendance.date,
          shift: schema.teacherScheduleAttendance.shift,
          horario: schema.teacherScheduleAttendance.horario,
          status: schema.teacherScheduleAttendance.status,
          observations: schema.teacherScheduleAttendance.observations,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          subjectName: schema.subjects.name,
          lastName: schema.staff.lastName,
          firstName: schema.staff.firstName,
        })
        .from(schema.teacherScheduleAttendance)
        .innerJoin(schema.sections, eq(schema.sections.id, schema.teacherScheduleAttendance.sectionId))
        .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teacherScheduleAttendance.courseSubjectId))
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
        .leftJoin(schema.staff, eq(schema.staff.id, schema.teacherScheduleAttendance.staffId))
        .where(
          and(
            gte(schema.teacherScheduleAttendance.date, monday),
            lte(schema.teacherScheduleAttendance.date, friday),
            eq(schema.teacherScheduleAttendance.status, "ausente"),
          ),
        )
        .orderBy(
          asc(schema.teacherScheduleAttendance.date),
          asc(schema.teacherScheduleAttendance.shift),
          asc(schema.sections.yearLevel),
          asc(schema.teacherScheduleAttendance.horario),
        );

      const manualAbsentRows = await db
        .select({
          date: schema.staffAttendance.date,
          shift: schema.staffAttendance.shift,
          status: schema.staffAttendance.status,
          license: schema.staffAttendance.license,
          observations: schema.staffAttendance.observations,
          lastName: schema.staff.lastName,
          firstName: schema.staff.firstName,
          position: schema.staff.position,
        })
        .from(schema.staffAttendance)
        .innerJoin(schema.staff, eq(schema.staff.id, schema.staffAttendance.staffId))
        .where(
          and(
            gte(schema.staffAttendance.date, monday),
            lte(schema.staffAttendance.date, friday),
            eq(schema.staffAttendance.status, "ausente"),
          ),
        )
        .orderBy(asc(schema.staffAttendance.date), asc(schema.staff.lastName));

      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      buildInstitutionalPdfHeader(
        doc,
        "INFORME SEMANAL DE INASISTENCIAS DEL PERSONAL DOCENTE",
        `Semana del ${fmtDateAr(monday)} al ${fmtDateAr(friday)} · Solo docentes con ausencias registradas`,
      );

      const uniqueTeachers = new Set(
        schedAbsentRows.map((r) => (r.lastName ? `${r.lastName}, ${r.firstName ?? ""}` : "Sin designar")),
      );

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.2);
      doc.text(
        `Docentes con ausencias en la semana: ${uniqueTeachers.size}   |   Bloques horarios ausentes: ${schedAbsentRows.length}   (Se omiten docentes con asistencia perfecta)`,
        14,
        37,
      );

      const bodyRows: string[][] = schedAbsentRows.map((r) => [
        r.date,
        r.shift,
        `${r.yearLevel}° ${r.divisionLetter}`,
        r.horario,
        r.subjectName,
        r.lastName ? `${r.lastName}, ${r.firstName ?? ""}` : "Sin designar",
        "AUSENTE",
        "",
      ]);

      if (bodyRows.length === 0 && manualAbsentRows.length > 0) {
        for (const m of manualAbsentRows) {
          bodyRows.push([
            m.date,
            m.shift,
            "-",
            "-",
            m.position ?? "CARGO",
            `${m.lastName}, ${m.firstName}`,
            "AUSENTE",
            "",
          ]);
        }
      }

      autoTable(doc, {
        startY: 42,
        theme: "grid",
        head: [["Fecha", "Turno", "Curso", "Horario", "Materia / Cargo", "Docente Ausente", "Estado", "Observaciones"]],
        body: bodyRows.length
          ? bodyRows
          : [["-", "-", "-", "-", "No se registraron ausencias docentes durante esta semana", "-", "-", ""]],
        styles: { ...PRINT_TABLE_STYLES, fontSize: 7.5, cellPadding: 2 },
        headStyles: PRINT_HEAD_STYLES,
      });

      addInstitutionalPdfPagination(doc);
      return new NextResponse(Buffer.from(doc.output("arraybuffer")), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="inasistencias_docentes_semana_${monday}_a_${friday}.pdf"`,
        },
      });
    }

    // 4b. LEGAJO INTEGRAL INDIVIDUAL DE DOCENTE (PDF — Fase 4 Punto 3)
    const staffIdParam = searchParams.get("staffId");
    if (type === "legajo-docente" && staffIdParam) {
      const [st] = await db.select().from(schema.staff).where(eq(schema.staff.id, staffIdParam)).limit(1);
      if (!st) return NextResponse.json({ error: "Docente no encontrado" }, { status: 404 });

      const [activeCycle] = await db
        .select()
        .from(schema.schoolYears)
        .where(eq(schema.schoolYears.status, "activo"))
        .limit(1);

      const [linkedUser] = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.staffId, st.id))
        .limit(1);

      const allStaff = await db.select().from(schema.staff);
      const staffNameMap = new Map(allStaff.map((s) => [s.id, `${s.lastName}, ${s.firstName}`]));

      const rawAssignments = await db
        .select({
          id: schema.teachingAssignments.id,
          courseSubjectId: schema.teachingAssignments.courseSubjectId,
          staffId: schema.teachingAssignments.staffId,
          hasSubstitute: schema.teachingAssignments.hasSubstitute,
          substituteStaffId: schema.teachingAssignments.substituteStaffId,
          revista: schema.teachingAssignments.revista,
          schedule: schema.teachingAssignments.schedule,
          subjectName: schema.subjects.name,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          shift: schema.sections.shift,
          schoolYearId: schema.courseSubjects.schoolYearId,
        })
        .from(schema.teachingAssignments)
        .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teachingAssignments.courseSubjectId))
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
        .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
        .where(
          and(
            eq(schema.teachingAssignments.active, true),
            activeCycle ? eq(schema.courseSubjects.schoolYearId, activeCycle.id) : undefined,
          ),
        );

      const myAssignments = rawAssignments.filter(
        (a) => a.staffId === st.id || (a.hasSubstitute && a.substituteStaffId === st.id),
      );

      const absences = await db
        .select({
          date: schema.teacherScheduleAttendance.date,
          shift: schema.teacherScheduleAttendance.shift,
          horario: schema.teacherScheduleAttendance.horario,
          observations: schema.teacherScheduleAttendance.observations,
          subjectName: schema.subjects.name,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
        })
        .from(schema.teacherScheduleAttendance)
        .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teacherScheduleAttendance.courseSubjectId))
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
        .innerJoin(schema.sections, eq(schema.sections.id, schema.teacherScheduleAttendance.sectionId))
        .where(
          and(
            eq(schema.teacherScheduleAttendance.staffId, st.id),
            eq(schema.teacherScheduleAttendance.status, "ausente"),
          ),
        )
        .orderBy(desc(schema.teacherScheduleAttendance.date));

      const classesAll = await db.select().from(schema.subjectClasses);
      const classesByCs = new Map<string, number>();
      for (const c of classesAll) {
        classesByCs.set(c.courseSubjectId, (classesByCs.get(c.courseSubjectId) ?? 0) + 1);
      }

      const commsCount = linkedUser
        ? (
            await db
              .select({ id: schema.teacherActivities.id })
              .from(schema.teacherActivities)
              .where(eq(schema.teacherActivities.teacherUserId, linkedUser.id))
          ).length
        : 0;

      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      buildInstitutionalPdfHeader(
        doc,
        "LEGAJO INTEGRAL DEL PERSONAL DOCENTE",
        `${st.lastName}, ${st.firstName} · DNI ${st.dni ?? "S/D"} · Ciclo ${activeCycle?.year ?? 2026}`,
      );

      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.text("1. Datos Personales, Laborales y Permisos de Aplicación", 14, 38);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.8);
      doc.text(`Apellido y Nombre: ${st.lastName}, ${st.firstName}   |   Cargo: ${st.position ?? "DOCENTE"}`, 14, 44);
      doc.text(
        `DNI: ${st.dni ?? "-"}   |   CUIT/CUIL: ${st.cuil ?? "-"}   |   Fecha de Nacimiento: ${st.birthDate ?? "-"}`,
        14,
        49.5,
      );
      doc.text(
        `Correo Institucional ABC: ${st.email || linkedUser?.email || "-"}   |   Celular: ${st.phone ?? "-"}`,
        14,
        55,
      );
      doc.text(
        `Situación de Revista: ${st.revista ?? "-"}   |   Permiso Edición en App: ${
          st.canEditApp !== false ? "HABILITADO" : "DENEGADO (SOLO LECTURA / LICENCIA)"
        }   |   Inasistencias: ${absences.length}   |   Actividades enviadas: ${commsCount}`,
        14,
        60.5,
      );

      autoTable(doc, {
        startY: 66,
        theme: "grid",
        head: [["Curso", "Turno", "Materia", "Condición / Suplencia", "Horarios", "Clases c/Lista"]],
        body: myAssignments.length
          ? myAssignments.map((a) => {
              const isSub = a.hasSubstitute && a.substituteStaffId === st.id;
              const isReplaced = a.hasSubstitute && a.staffId === st.id && a.substituteStaffId !== st.id;
              const roleTxt = isSub
                ? `SUPLENTE (de ${staffNameMap.get(a.staffId) ?? "Titular"})`
                : isReplaced
                  ? `${a.revista ?? "TITULAR"} (Suplido por ${a.substituteStaffId ? staffNameMap.get(a.substituteStaffId) ?? "Suplente" : "Suplente"})`
                  : (a.revista ?? "TITULAR");
              const sched = Array.isArray(a.schedule)
                ? a.schedule.map((h: any) => `${h.dia} ${h.horario ?? ""}`).join(" · ")
                : "-";
              return [
                `${a.yearLevel}° ${a.divisionLetter}`,
                a.shift,
                a.subjectName,
                roleTxt,
                sched || "-",
                String(classesByCs.get(a.courseSubjectId) ?? 0),
              ];
            })
          : [["-", "-", "Sin materias activas asignadas en el ciclo actual", "-", "-", "0"]],
        styles: { ...PRINT_TABLE_STYLES, fontSize: 7.4, cellPadding: 1.8 },
        headStyles: PRINT_HEAD_STYLES,
      });

      const nextY = ((doc as any).lastAutoTable?.finalY ?? 130) + 7;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.text(`2. Registro Histórico de Inasistencias Docentes (${absences.length})`, 14, nextY);

      autoTable(doc, {
        startY: nextY + 3,
        theme: "grid",
        head: [["Fecha", "Turno", "Curso", "Horario", "Materia", "Observaciones"]],
        body: absences.length
          ? absences.slice(0, 40).map((ab) => [
              ab.date,
              ab.shift,
              `${ab.yearLevel}° ${ab.divisionLetter}`,
              ab.horario,
              ab.subjectName,
              ab.observations ?? "-",
            ])
          : [["-", "-", "-", "-", "Sin inasistencias registradas", "-"]],
        styles: { ...PRINT_TABLE_STYLES, fontSize: 7.4, cellPadding: 1.8 },
        headStyles: PRINT_HEAD_STYLES,
      });

      addInstitutionalPdfPagination(doc);
      return new NextResponse(Buffer.from(doc.output("arraybuffer")), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="legajo_docente_${st.lastName.replace(/\s+/g, "_")}.pdf"`,
        },
      });
    }

    // 4c. PADRÓN GENERAL Y DISTRIBUCIÓN DE MATERIAS / CURSOS DEL PERSONAL DOCENTE (PDF o Excel .xlsx — Fase 4 Punto 3)
    if (type === "padron-docentes") {
      const shiftFilter = (searchParams.get("shift") ?? "").trim();
      const qFilter = (searchParams.get("q") ?? "").trim().toLowerCase();

      const [activeCycle] = await db
        .select()
        .from(schema.schoolYears)
        .where(eq(schema.schoolYears.status, "activo"))
        .limit(1);

      const staffList = await db
        .select()
        .from(schema.staff)
        .orderBy(asc(schema.staff.lastName), asc(schema.staff.firstName));

      const staffMap = new Map(staffList.map((s) => [s.id, s]));

      const assignments = await db
        .select({
          staffId: schema.teachingAssignments.staffId,
          hasSubstitute: schema.teachingAssignments.hasSubstitute,
          substituteStaffId: schema.teachingAssignments.substituteStaffId,
          revista: schema.teachingAssignments.revista,
          schedule: schema.teachingAssignments.schedule,
          subjectName: schema.subjects.name,
          sectionId: schema.sections.id,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          shift: schema.sections.shift,
          schoolYearId: schema.courseSubjects.schoolYearId,
        })
        .from(schema.teachingAssignments)
        .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.teachingAssignments.courseSubjectId))
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
        .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
        .where(
          and(
            eq(schema.teachingAssignments.active, true),
            activeCycle ? eq(schema.courseSubjects.schoolYearId, activeCycle.id) : undefined,
          ),
        )
        .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber), asc(schema.subjects.name));

      const filteredAssignments = assignments.filter((a) => {
        if (sectionId && a.sectionId !== sectionId) return false;
        if (shiftFilter && a.shift !== shiftFilter) return false;
        if (qFilter) {
          const tit = staffMap.get(a.staffId);
          const sub = a.substituteStaffId ? staffMap.get(a.substituteStaffId) : null;
          const hay = [
            tit?.lastName,
            tit?.firstName,
            tit?.dni,
            tit?.cuil,
            tit?.email,
            sub?.lastName,
            sub?.firstName,
            a.subjectName,
            `${a.yearLevel}° ${a.divisionLetter}`,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!hay.includes(qFilter)) return false;
        }
        return true;
      });

      if (format === "xlsx") {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet("Plantel y Materias EES45");
        ws.addRow([
          "Curso",
          "Turno",
          "Materia",
          "Docente Titular / Asignado",
          "DNI",
          "CUIT",
          "Correo @abc.gob.ar",
          "Celular",
          "Revista",
          "Suplente Activo",
          "Horarios",
        ]).font = { bold: true };

        for (const a of filteredAssignments) {
          const tit = staffMap.get(a.staffId);
          const sub = a.hasSubstitute && a.substituteStaffId ? staffMap.get(a.substituteStaffId) : null;
          const sched = Array.isArray(a.schedule)
            ? a.schedule.map((h: any) => `${h.dia} ${h.horario ?? ""}`).join(" · ")
            : "";
          ws.addRow([
            `${a.yearLevel}° ${a.divisionLetter}`,
            a.shift,
            a.subjectName,
            tit ? `${tit.lastName}, ${tit.firstName}` : "Sin designar",
            tit?.dni ?? "",
            tit?.cuil ?? "",
            tit?.email ?? "",
            tit?.phone ?? "",
            a.revista ?? "TITULAR",
            sub ? `${sub.lastName}, ${sub.firstName}` : "No",
            sched,
          ]);
        }
        ws.columns.forEach((c) => {
          c.width = 22;
        });
        const buf = Buffer.from(await wb.xlsx.writeBuffer());
        return new NextResponse(buf, {
          headers: {
            "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": `attachment; filename="padron_docentes_ees45_${activeCycle?.year ?? 2026}.xlsx"`,
          },
        });
      }

      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      buildInstitutionalPdfHeader(
        doc,
        "PADRÓN DOCENTE Y DISTRIBUCIÓN DE MATERIAS / HORARIOS (POFA)",
        `Ciclo ${activeCycle?.year ?? 2026} · Asignaciones listadas: ${filteredAssignments.length}`,
      );

      autoTable(doc, {
        startY: 36,
        theme: "grid",
        head: [
          [
            "Curso",
            "Turno",
            "Materia",
            "Docente Designado",
            "DNI / CUIT",
            "Correo @abc.gob.ar",
            "Suplente Activo",
            "Horarios",
          ],
        ],
        body: filteredAssignments.length
          ? filteredAssignments.map((a) => {
              const tit = staffMap.get(a.staffId);
              const sub = a.hasSubstitute && a.substituteStaffId ? staffMap.get(a.substituteStaffId) : null;
              const sched = Array.isArray(a.schedule)
                ? a.schedule.map((h: any) => `${h.dia} ${h.horario ?? ""}`).join(" · ")
                : "-";
              return [
                `${a.yearLevel}° ${a.divisionLetter}`,
                a.shift,
                a.subjectName,
                tit ? `${tit.lastName}, ${tit.firstName}` : "Sin designar",
                [tit?.dni, tit?.cuil].filter(Boolean).join(" / ") || "-",
                tit?.email || "-",
                sub ? `${sub.lastName}, ${sub.firstName}` : "—",
                sched || "-",
              ];
            })
          : [["-", "-", "Sin asignaciones para los filtros seleccionados", "-", "-", "-", "-", "-"]],
        styles: { ...PRINT_TABLE_STYLES, fontSize: 7.2, cellPadding: 1.7 },
        headStyles: PRINT_HEAD_STYLES,
      });

      addInstitutionalPdfPagination(doc);
      return new NextResponse(Buffer.from(doc.output("arraybuffer")), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="padron_docentes_ees45_${activeCycle?.year ?? 2026}.pdf"`,
        },
      });
    }

    // 5. LEGAJO DIGITAL INDIVIDUAL PDF (Conducción)
    if (type === "legajo" && studentId) {
      const boletin = await getStudentAnnualBoletin(studentId);
      if (!boletin) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

      const { student: stu, enrollment: cur, schoolYear, rows, absences } = boletin;
      const enrs = await db
        .select({
          year: schema.schoolYears.year,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          shift: schema.sections.shift,
          status: schema.enrollments.status,
        })
        .from(schema.enrollments)
        .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.enrollments.schoolYearId))
        .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
        .where(eq(schema.enrollments.studentId, studentId))
        .orderBy(desc(schema.schoolYears.year));

      const doc = new jsPDF();
      buildInstitutionalPdfHeader(
        doc,
        "LEGAJO DIGITAL INDIVIDUAL",
        `Legajo ${stu.legajo} · ${stu.lastName}, ${stu.firstName} · DNI ${stu.dni}`,
      );

      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text("Datos Personales e Institucionales", 14, 38);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(`Apellido y Nombre: ${stu.lastName}, ${stu.firstName}`, 14, 44);
      doc.text(`DNI: ${stu.dni}   |   Legajo: ${stu.legajo}   |   Situación: ${stu.status.toUpperCase()}`, 14, 50);
      doc.text(
        `Curso Actual: ${cur ? `${cur.yearLevel}° ${cur.divisionLetter} (${cur.shift}) — Ciclo ${schoolYear}` : "Sin inscripción activa"}`,
        14,
        56,
      );
      doc.text(
        `Domicilio: ${stu.address ?? "-"}   |   Localidad: ${stu.locality ?? "-"}   |   Tel: ${stu.mobile ?? stu.phone ?? "-"}`,
        14,
        62,
      );
      const [stuExtra] = await db.select().from(schema.students).where(eq(schema.students.id, studentId)).limit(1);
      doc.text(
        `Proyecto de Inclusión (EOE): ${stu.hasInclusionProject ? `SÍ ${stu.inclusionNotes ? `— ${stu.inclusionNotes}` : ""}` : "NO"}   |   Actualización de Datos: ${stuExtra?.dataUpdated ? "COMPLETADA ✓" : "PENDIENTE"}`,
        14,
        68,
      );
      doc.text(
        `Inasistencias Ciclo ${schoolYear}: Total ${absences.totalFormatted} (1°C: ${absences.c1Formatted} · 2°C: ${absences.c2Formatted})`,
        14,
        74,
      );
      if (enrs.length > 0) {
        doc.text(
          `Historial de matriculación: ${enrs.map((e) => `${e.year}: ${e.yearLevel}°${e.divisionLetter} (${e.status})`).join(" · ")}`,
          14,
          80,
        );
      }

      autoTable(doc, {
        startY: 86,
        theme: "grid",
        head: [["Materia", "Condición", "1°C Val", "1°C", "2°C Val", "2°C", "Dic", "Feb", "Final"]],
        body: rows.length
          ? rows.map((r) => [
              r.subjectName,
              r.cursadaCondition,
              r.c1Prelim ?? "-",
              r.c1Close ?? "-",
              r.c2Prelim ?? "-",
              r.c2Close ?? "-",
              r.intensifDic ?? "-",
              r.intensifFeb ?? "-",
              r.finalGrade ?? "-",
            ])
          : [["Sin materias registradas en el ciclo actual", "-", "-", "-", "-", "-", "-", "-", "-"]],
        styles: { ...PRINT_TABLE_STYLES, fontSize: 7.5 },
        headStyles: PRINT_HEAD_STYLES,
      });

      addInstitutionalPdfPagination(doc);
      return new NextResponse(Buffer.from(doc.output("arraybuffer")), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="legajo_${stu.legajo.replace("/", "-")}.pdf"`,
        },
      });
    }

    // 6. LISTADO DE MATRÍCULA (PDF o Excel .xlsx — Conducción)
    const [activeCycle] = await db
      .select()
      .from(schema.schoolYears)
      .where(eq(schema.schoolYears.status, "activo"))
      .limit(1);

    const students = await db
      .select({
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
        status: schema.students.status,
        hasInclusionProject: schema.students.hasInclusionProject,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        shift: schema.sections.shift,
        sectionId: schema.sections.id,
      })
      .from(schema.enrollments)
      .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
      .where(
        and(
          activeCycle ? eq(schema.enrollments.schoolYearId, activeCycle.id) : undefined,
          eq(schema.enrollments.status, "activa"),
          isNull(schema.students.deletedAt),
          sectionId ? eq(schema.enrollments.sectionId, sectionId) : undefined,
        ),
      )
      .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber), asc(schema.students.lastName));

    if (format === "xlsx") {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Matrícula EES45");
      ws.addRow(["Legajo", "Apellido", "Nombre", "DNI", "Curso", "Turno", "Estado", "Proyecto Inclusión"]);
      for (const s of students) {
        ws.addRow([
          s.legajo,
          s.lastName,
          s.firstName,
          s.dni,
          `${s.yearLevel}° ${s.divisionLetter}`,
          s.shift,
          s.status,
          s.hasInclusionProject ? "SÍ" : "NO",
        ]);
      }
      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      return new NextResponse(buf, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="matricula_ees45_${activeCycle?.year ?? 2026}.xlsx"`,
        },
      });
    }

    const doc = new jsPDF();
    buildInstitutionalPdfHeader(
      doc,
      "LISTADO OFICIAL DE MATRÍCULA",
      `Ciclo ${activeCycle?.year ?? 2026} · Total: ${students.length} estudiantes`,
    );
    autoTable(doc, {
      startY: 35,
      theme: "grid",
      head: [["Legajo", "Apellido y Nombre", "DNI", "Curso", "Turno", "Estado"]],
      body: students.map((s) => [
        s.legajo,
        `${s.lastName}, ${s.firstName}`,
        s.dni,
        `${s.yearLevel}° ${s.divisionLetter}`,
        s.shift,
        s.status,
      ]),
      styles: { ...PRINT_TABLE_STYLES, fontSize: 8 },
      headStyles: PRINT_HEAD_STYLES,
    });
    addInstitutionalPdfPagination(doc);
    return new NextResponse(Buffer.from(doc.output("arraybuffer")), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="matricula_ees45_${activeCycle?.year ?? 2026}.pdf"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
