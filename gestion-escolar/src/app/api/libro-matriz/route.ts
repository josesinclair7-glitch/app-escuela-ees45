import { NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { getDb, schema } from "@/db";
import { requireUser, handleApiError } from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import { canUserManageEdte } from "@/lib/edte-auth";
import { sortByOfficialSubjectOrder, getOfficialSubjectsForYear, normalizeSubjectKey } from "@/lib/subject-order";
import {
  ensureStudentFolio,
  getStudentLibroMatrizData,
  exactAverageNoRounding,
  formatLibroMatrizGrade,
  formatLibroMatrizFecha,
} from "@/lib/libro-matriz";
import { syncStudentEmailAndAccount, normalizeStudentEmail } from "@/lib/student-account";
import { and, asc, desc, eq, isNull } from "drizzle-orm";

const YEAR_TITLES: Record<number, string> = {
  1: "PRIMER AÑO",
  2: "SEGUNDO AÑO",
  3: "TERCER AÑO",
  4: "CUARTO AÑO",
  5: "QUINTO AÑO",
  6: "SEXTO AÑO",
};

const SPANISH_MONTHS = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

function formatDniDots(dni: string): string {
  const digits = dni.replace(/\D/g, "");
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function formatBirthDateText(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "...... de ........................ de ........";
  const [y, m, d] = iso.split("-").map(Number);
  const yearDot = String(y).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${d} de ${SPANISH_MONTHS[(m || 1) - 1] ?? ""} de ${yearDot}`;
}

function drawYearTable(
  doc: jsPDF,
  opts: {
    startY: number;
    yearLevel: number;
    entries: {
      subjectName: string;
      finalGrade: string;
      condition: string;
      actaCode: string | null;
      approvalMonth: string;
      approvalYear: number;
      establishment: string;
    }[];
    planCount: number;
  },
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  // Fase 11 Módulo 6: Siempre imprimir los nombres oficiales de todas las materias del año (sin líneas diagonales)
  // y garantizar altura compacta exacta para que Frente (1°-3°) y Reverso (4°-6° + firmas) entren en exactamente 2 hojas A4.
  const officialSpecs = getOfficialSubjectsForYear(opts.yearLevel);
  const matchedIds = new Set<number>();
  const rowsData: string[][] = [];

  for (const spec of officialSpecs) {
    const idx = opts.entries.findIndex((e, i) => {
      if (matchedIds.has(i)) return false;
      const normE = normalizeSubjectKey(e.subjectName);
      return spec.aliases.some((al) => normE === al || normE.includes(al) || al.includes(normE));
    });
    if (idx >= 0) {
      matchedIds.add(idx);
      const e = opts.entries[idx];
      rowsData.push([
        e.subjectName,
        formatLibroMatrizGrade(e.finalGrade),
        e.condition || "Regular",
        e.actaCode ?? "",
        formatLibroMatrizFecha(e.approvalMonth, e.approvalYear),
        e.establishment || "EN ESTE ESTABLECIMIENTO",
      ]);
    } else {
      rowsData.push([spec.name, "", "", "", "", ""]);
    }
  }

  for (let i = 0; i < opts.entries.length; i++) {
    if (matchedIds.has(i)) continue;
    const e = opts.entries[i];
    rowsData.push([
      e.subjectName,
      formatLibroMatrizGrade(e.finalGrade),
      e.condition || "Regular",
      e.actaCode ?? "",
      formatLibroMatrizFecha(e.approvalMonth, e.approvalYear),
      e.establishment || "EN ESTE ESTABLECIMIENTO",
    ]);
  }

  const isEmptyYear = opts.entries.length === 0;
  const numericGrades = opts.entries
    .map((e) => Number(e.finalGrade))
    .filter((n) => Number.isFinite(n));
  const avg = numericGrades.length > 0 ? exactAverageNoRounding(numericGrades) : null;
  const expectedCount = officialSpecs.length || opts.planCount || 8;
  const isComplete = opts.entries.length >= expectedCount;
  const cursoStatus = isEmptyYear ? "" : isComplete ? "COMPLETO" : "INCOMPLETO";
  const promedioText = avg !== null ? formatLibroMatrizGrade(avg) : "";

  const leftM = 10;
  const rightM = 10;
  const tableWidth = pageWidth - leftM - rightM;

  // Título superior del bloque anual (compacto para entrar exactamente en 2 hojas A4)
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.rect(leftM, opts.startY, tableWidth, 4.8);
  doc.setFont("times", "bold");
  doc.setFontSize(8.8);
  doc.setTextColor(0, 0, 0);
  doc.text(YEAR_TITLES[opts.yearLevel] ?? `${opts.yearLevel}° AÑO`, pageWidth / 2, opts.startY + 3.5, {
    align: "center",
  });

  autoTable(doc, {
    startY: opts.startY + 4.8,
    margin: { left: leftM, right: rightM },
    theme: "grid",
    pageBreak: "avoid",
    head: [["MATERIA", "CALIFICACIÓN", "CONDICIÓN", "ACTA", "FECHA", "ESTABLECIMIENTO"]],
    body: rowsData,
    styles: {
      font: "times",
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      fontSize: 6.8,
      cellPadding: 0.75,
      minCellHeight: 3.9,
      valign: "middle",
    },
    headStyles: {
      font: "times",
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: "bold",
      lineColor: [0, 0, 0],
      lineWidth: 0.3,
      fontSize: 6.9,
      halign: "center",
    },
    columnStyles: {
      0: { cellWidth: 60, halign: "left" },
      1: { cellWidth: 31, halign: "center" },
      2: { cellWidth: 19, halign: "center" },
      3: { cellWidth: 22, halign: "center", fontSize: 6.4 },
      4: { cellWidth: 16, halign: "center" },
      5: { cellWidth: 42, halign: "center", fontSize: 6.3 },
    },
  });

  const endTableY = (doc as any).lastAutoTable?.finalY ?? opts.startY + 52;

  // Fila inferior: CURSO | COMPLETO | PROMEDIO | valor exacto (sin líneas diagonales)
  const footerH = 4.8;
  doc.setLineWidth(0.35);
  doc.rect(leftM, endTableY, tableWidth, footerH);
  doc.line(leftM + 26, endTableY, leftM + 26, endTableY + footerH);
  doc.line(leftM + 72, endTableY, leftM + 72, endTableY + footerH);
  doc.line(leftM + 104, endTableY, leftM + 104, endTableY + footerH);

  doc.setFont("times", "bold");
  doc.setFontSize(7.6);
  doc.text("CURSO:", leftM + 13, endTableY + 3.4, { align: "center" });
  doc.text(cursoStatus, leftM + 49, endTableY + 3.4, { align: "center" });
  doc.text("PROMEDIO:", leftM + 88, endTableY + 3.4, { align: "center" });
  doc.text(promedioText, leftM + 147, endTableY + 3.4, { align: "center" });

  return endTableY + footerH + 3.2;
}

export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "docente"]);
    const isEdteDocente = user.role === "docente" ? await canUserManageEdte(user) : false;
    if (user.role === "docente" && !isEdteDocente) {
      return NextResponse.json(
        { error: "Solo Conducción, Preceptoría y docentes habilitados en EDTE pueden acceder al Libro Matriz." },
        { status: 403 },
      );
    }
    const canEditHistorical = user.role === "conduccion" || isEdteDocente;
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const studentId = searchParams.get("studentId");
    const wantPdf = searchParams.get("pdf") === "true";

    // PDF del Libro Matriz (Frente y Reverso): EXCLUSIVO de Conducción
    if (wantPdf) {
      if (user.role !== "conduccion") {
        return NextResponse.json(
          { error: "Solo Conducción está autorizada a descargar el PDF oficial del Libro Matriz." },
          { status: 403 },
        );
      }
      if (!studentId) {
        return NextResponse.json({ error: "studentId requerido para exportar Libro Matriz PDF" }, { status: 400 });
      }

      const lm = await getStudentLibroMatrizData(studentId);
      if (!lm) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

      const { student: stu, folio, entries, planCountsByYear } = lm;
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();

      // ─────────── PÁGINA 1: MODELO LIBRO MATRIZ FRENTE ───────────
      doc.setTextColor(0, 0, 0);
      doc.setFont("times", "bold");
      doc.setFontSize(10.5);
      doc.text("REPUBLICA ARGENTINA", pageWidth / 2, 13, { align: "center" });
      doc.text("LEY DE EDUCACION NACIONAL N° 26.206", pageWidth / 2, 18, { align: "center" });
      doc.text("PROVINCIA DE BUENOS AIRES", pageWidth / 2, 23, { align: "center" });

      doc.setFontSize(9.5);
      doc.text("LEY DE EDUCACIÓN PROVINCIAL N° 13.688", pageWidth / 2, 30, { align: "center" });
      doc.text("DIRECCIÓN GENERAL DE CULTURA Y EDUCACIÓN", pageWidth / 2, 34.5, { align: "center" });
      doc.text("DIRECCIÓN PROVINCIAL DE EDUCACIÓN SECUNDARIA", pageWidth / 2, 39, { align: "center" });

      // Párrafo certificante con datos reales de E.E.S. N° 45 y del estudiante
      doc.setFont("times", "normal");
      doc.setFontSize(9);
      const certLine1 = `La autoridad del establecimiento educativo  ESCUELA DE EDUCACIÓN SECUNDARIA N° 45   C.U.E. N° 0004MS0045`;
      const certLine2 = `ubicado en  MONTE SANTIAGO 654   de la ciudad de  LONGCHAMPS   Distrito  Almirante Brown`;
      const certLine3 = `Provincia de Buenos Aires certifica que  ${stu.lastName.toUpperCase()}, ${stu.firstName}   nacido en  ${folio.birthPlace || "Longchamps"}`;
      const certLine4 = `${folio.birthProvince || "Provincia de Bs. As."}   el día  ${formatBirthDateText(stu.birthDate)}   Tipo de Documento  DNI N° ${formatDniDots(stu.dni)}`;
      const certLine5 = `aprobó las materias que con sus respectivas calificaciones a continuación expresan:`;

      doc.text(certLine1, 10, 48);
      doc.text(certLine2, 10, 53);
      doc.setFont("times", "bold");
      doc.text(certLine3, 10, 58);
      doc.setFont("times", "normal");
      doc.text(certLine4, 10, 63);
      doc.text(certLine5, 10, 68);

      let y = 73;
      for (const yr of [1, 2, 3]) {
        y = drawYearTable(doc, {
          startY: y,
          yearLevel: yr,
          entries: entries.filter((e) => e.yearLevel === yr),
          planCount: planCountsByYear[yr] ?? 0,
        });
      }

      // ─────────── PÁGINA 2: MODELO LIBRO MATRIZ REVERSO ───────────
      doc.addPage();
      let yRev = 14;
      for (const yr of [4, 5, 6]) {
        yRev = drawYearTable(doc, {
          startY: yRev,
          yearLevel: yr,
          entries: entries.filter((e) => e.yearLevel === yr),
          planCount: planCountsByYear[yr] ?? 0,
        });
      }

      yRev += 4;
      doc.setFont("times", "bold");
      doc.setFontSize(9.5);
      doc.text("Observaciones:", 10, yRev);
      doc.setFont("times", "normal");
      doc.text(folio.observations || "—", 36, yRev, { maxWidth: pageWidth - 46 });

      yRev += 18;
      doc.setFont("times", "bold");
      doc.text("Título:", 10, yRev);
      doc.setFont("times", "normal");
      doc.text(folio.titleName || "Bachiller en Ciencias Sociales.", 28, yRev);

      yRev += 7;
      doc.setFont("times", "bold");
      doc.text("Norma Jurisdiccional de aprobación:", 10, yRev);
      doc.setFont("times", "normal");
      doc.text(folio.jurisdictionalNorm || "Resolución Conjunta 1650/24", 72, yRev);

      yRev += 7;
      doc.setFont("times", "bold");
      doc.text("Libro Matriz N°:", 10, yRev);
      doc.text(folio.bookNumber || "I", 46, yRev);
      doc.text("Folio N°:", 70, yRev);
      doc.text(folio.folioNumber || "-", 92, yRev);

      yRev += 11;
      doc.setFont("times", "normal");
      const issueIso = folio.issueDate || new Date().toISOString().slice(0, 10);
      const [iy, im, iday] = issueIso.split("-").map(Number);
      doc.text(
        `Otorgado en la ciudad de ${folio.issueCity || "Longchamps"}, provincia de Buenos Aires, República Argentina, el día ${iday} de ${SPANISH_MONTHS[(im || 1) - 1] ?? ""} del año ${iy}`,
        10,
        yRev,
        { maxWidth: pageWidth - 20 },
      );

      const sigY = Math.min(268, yRev + 34);
      doc.setFont("times", "normal");
      doc.setFontSize(8.8);
      doc.text("Sello", 24, sigY, { align: "center" });
      doc.text("Establecimiento", 24, sigY + 4, { align: "center" });

      doc.line(54, sigY - 2, 94, sigY - 2);
      doc.text("Secretaria/o", 74, sigY + 3, { align: "center" });

      doc.line(108, sigY - 2, 148, sigY - 2);
      doc.text("Vicedirector/a", 128, sigY + 3, { align: "center" });

      doc.line(162, sigY - 2, 200, sigY - 2);
      doc.text("Directora", 181, sigY + 3, { align: "center" });

      return new NextResponse(Buffer.from(doc.output("arraybuffer")), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="libro_matriz_L${folio.bookNumber}_F${folio.folioNumber}_${stu.dni}.pdf"`,
        },
      });
    }

    // Vista JSON de un folio individual (con volcado automático al abrirlo + orden oficial de materias)
    if (studentId) {
      const lm = await getStudentLibroMatrizData(studentId);
      if (!lm) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

      // Filtrar cualquier registro huérfano/duplicado de "Proyectos de Investigación en Ciencias Sociales"
      const cleanedEntries = lm.entries.filter(
        (e) => normalizeSubjectKey(e.subjectName) !== "PROYECTOS DE INVESTIGACION EN CIENCIAS SOCIALES",
      );
      const orderedEntries = sortByOfficialSubjectOrder(
        cleanedEntries,
        (e) => e.subjectName,
        (e) => e.yearLevel,
      );

      const cyclesAll = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
      const activeCyc = cyclesAll.find((c) => c.status === "activo") ?? cyclesAll[0];

      let currentYearLevel = 6;
      if (lm.student.status === "egresado" || lm.student.status === "completa_carrera") {
        currentYearLevel = 7;
      } else if (activeCyc) {
        const [enr] = await db
          .select({ yearLevel: schema.sections.yearLevel })
          .from(schema.enrollments)
          .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
          .where(
            and(
              eq(schema.enrollments.studentId, studentId),
              eq(schema.enrollments.schoolYearId, activeCyc.id),
            ),
          )
          .limit(1);
        if (enr?.yearLevel) currentYearLevel = enr.yearLevel;
      }

      const owedRows = activeCyc
        ? await db
            .select({
              subjectId: schema.studentTrajectoryDefinitions.subjectId,
              yearLevel: schema.studentTrajectoryDefinitions.yearLevel,
              subjectName: schema.subjects.name,
              owedFromPrevious: schema.studentTrajectoryDefinitions.owedFromPrevious,
              edteState: schema.studentTrajectoryDefinitions.edteState,
            })
            .from(schema.studentTrajectoryDefinitions)
            .innerJoin(schema.subjects, eq(schema.subjects.id, schema.studentTrajectoryDefinitions.subjectId))
            .where(
              and(
                eq(schema.studentTrajectoryDefinitions.schoolYearId, activeCyc.id),
                eq(schema.studentTrajectoryDefinitions.studentId, studentId),
              ),
            )
        : [];

      const owedPriorSubjects = owedRows
        .filter(
          (r) =>
            r.yearLevel < currentYearLevel &&
            (r.owedFromPrevious ||
              r.edteState === "A_INTENSIFICAR" ||
              r.edteState === "A_RECURSAR" ||
              r.edteState === "PENDIENTE_DEFINICION"),
        )
        .map((r) => ({
          subjectId: r.subjectId,
          yearLevel: r.yearLevel,
          subjectName: r.subjectName,
        }));

      return NextResponse.json({
        ...lm,
        entries: orderedEntries,
        currentYearLevel,
        owedPriorSubjects,
        role: user.role,
        canEdit: user.role === "conduccion",
        canEditFolio: user.role === "conduccion" || user.role === "preceptor",
        canEditHistorical,
        canDownloadPdf: user.role === "conduccion",
      });
    }

    // Listado general de estudiantes con su N° de Libro y N° de Folio
    const q = (searchParams.get("q") ?? "").trim().toLowerCase();
    const sectionFilter = searchParams.get("sectionId") ?? "";

    const cycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const activeCycle = cycles.find((c) => c.status === "activo") ?? cycles[0];
    const sections = activeCycle
      ? await db
          .select()
          .from(schema.sections)
          .where(eq(schema.sections.schoolYearId, activeCycle.id))
          .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber))
      : [];

    const allStudents = await db
      .select({
        id: schema.students.id,
        legajo: schema.students.legajo,
        lastName: schema.students.lastName,
        firstName: schema.students.firstName,
        dni: schema.students.dni,
        status: schema.students.status,
        sectionId: schema.enrollments.sectionId,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        shift: schema.sections.shift,
      })
      .from(schema.students)
      .leftJoin(
        schema.enrollments,
        activeCycle
          ? and(
              eq(schema.enrollments.studentId, schema.students.id),
              eq(schema.enrollments.schoolYearId, activeCycle.id),
            )
          : undefined,
      )
      .leftJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
      .where(isNull(schema.students.deletedAt))
      .orderBy(asc(schema.students.lastName), asc(schema.students.firstName));

    const folios = await db.select().from(schema.libroMatrizFolios);
    const folioMap = new Map(folios.map((f) => [f.studentId, f]));

    const entriesCountRaw = await db
      .select({ studentId: schema.libroMatrizEntries.studentId })
      .from(schema.libroMatrizEntries);
    const countMap = new Map<string, number>();
    for (const ec of entriesCountRaw) {
      countMap.set(ec.studentId, (countMap.get(ec.studentId) ?? 0) + 1);
    }

    // Fase 6 Módulo 6: Buscador obligatorio por Apellido y Nombre o DNI (no listar automáticamente toda la matrícula)
    const cleanQ = q.trim();
    const list =
      cleanQ.length < 2
        ? []
        : allStudents
            .map((s) => {
              const f = folioMap.get(s.id);
              return {
                ...s,
                bookNumber: f?.bookNumber ?? "I",
                folioNumber: f?.folioNumber ?? "Pend.",
                entriesCount: countMap.get(s.id) ?? 0,
              };
            })
            .filter((s) => {
              if (sectionFilter && s.sectionId !== sectionFilter) return false;
              const hay = `${s.lastName} ${s.firstName} ${s.dni} ${s.legajo}`.toLowerCase();
              return hay.includes(cleanQ);
            })
            .slice(0, 40);

    return NextResponse.json({
      students: list,
      sections,
      role: user.role,
      canEdit: user.role === "conduccion",
      canEditFolio: user.role === "conduccion" || user.role === "preceptor",
      canEditHistorical,
      canDownloadPdf: user.role === "conduccion",
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PATCH /api/libro-matriz
 *  - Conducción: edición completa (encabezado, Libro/Folio y materias aprobadas) con confirmación explícita (`confirmed: true`).
 *  - Preceptoría (Fase 6 Módulo 6): puede editar ÚNICAMENTE `N.° de Libro` y `N.° de Folio` (`kind: "folio"`).
 *  - EDTE (Fase 7 Módulo 7): docentes autorizados en EDTE pueden cargar/editar calificaciones históricas de años anteriores (`kind: "entry"`).
 */
export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion", "preceptor", "docente"]);
    const isEdteDocente = user.role === "docente" ? await canUserManageEdte(user) : false;
    if (user.role === "docente" && !isEdteDocente) {
      return NextResponse.json(
        { error: "Solo Conducción y EDTE están habilitados para cargar calificaciones históricas en Libro Matriz." },
        { status: 403 },
      );
    }

    const body = await req.json();

    if (body.confirmed !== true) {
      return NextResponse.json(
        { error: "Debe confirmar la modificación oficial del Libro Matriz antes de guardar cambios." },
        { status: 400 },
      );
    }

    if (user.role === "preceptor" && body.kind !== "folio") {
      return NextResponse.json(
        { error: "Los preceptores pueden editar únicamente el N.° de Libro y el N.° de Folio." },
        { status: 403 },
      );
    }
    if (user.role === "docente" && body.kind !== "entry" && body.kind !== "toggle_owed") {
      return NextResponse.json(
        { error: "El rol EDTE solo puede cargar o editar calificaciones históricas de materias de años anteriores." },
        { status: 403 },
      );
    }

    const db = await getDb();

    // Fase 15 Módulo 4: Marcar / desmarcar tilde de "Adeuda" en materias de años anteriores sin calificación registrada
    if (body.kind === "toggle_owed") {
      const { studentId, yearLevel, subjectName, owed } = body as {
        studentId?: string;
        yearLevel?: number;
        subjectName?: string;
        owed?: boolean;
      };
      if (!studentId || !yearLevel || !subjectName || typeof owed !== "boolean") {
        return NextResponse.json({ error: "Datos incompletos para actualizar estado de adeudada" }, { status: 400 });
      }
      const cyclesAll = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
      const activeCyc = cyclesAll.find((c) => c.status === "activo") ?? cyclesAll[0];
      if (!activeCyc) return NextResponse.json({ error: "Sin ciclo activo" }, { status: 400 });

      const yearSubs = await db
        .select()
        .from(schema.subjects)
        .where(eq(schema.subjects.yearLevel, Number(yearLevel)));
      const targetNorm = normalizeSubjectKey(subjectName);
      const spec = getOfficialSubjectsForYear(Number(yearLevel)).find(
        (sp) =>
          normalizeSubjectKey(sp.name) === targetNorm ||
          sp.aliases.some((al) => al === targetNorm || targetNorm.includes(al) || al.includes(targetNorm)),
      );
      const matchedSub =
        yearSubs.find((s) => {
          const sn = normalizeSubjectKey(s.name);
          if (sn === targetNorm || sn.includes(targetNorm) || targetNorm.includes(sn)) return true;
          if (spec && spec.aliases.some((al) => sn === al || sn.includes(al) || al.includes(sn) || s.code === al)) {
            return true;
          }
          return false;
        }) ?? null;

      if (!matchedSub) {
        return NextResponse.json({ error: "Materia no encontrada en el plan de estudios" }, { status: 404 });
      }

      const nextState = owed ? "A_INTENSIFICAR" : "APROBADA";
      await db
        .insert(schema.studentTrajectoryDefinitions)
        .values({
          schoolYearId: activeCyc.id,
          studentId,
          subjectId: matchedSub.id,
          yearLevel: Number(yearLevel),
          owedFromPrevious: owed,
          edteState: nextState,
          updatedBy: user.id,
        })
        .onConflictDoUpdate({
          target: [
            schema.studentTrajectoryDefinitions.schoolYearId,
            schema.studentTrajectoryDefinitions.studentId,
            schema.studentTrajectoryDefinitions.subjectId,
          ],
          set: {
            owedFromPrevious: owed,
            edteState: nextState,
            updatedBy: user.id,
            updatedAt: new Date(),
          },
        });

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "libro_matriz.prior_owed.toggle",
        entity: "student_trajectory_definitions",
        entityId: `${studentId}:${matchedSub.id}`,
        after: { yearLevel, subjectName, owed, edteState: nextState },
      });

      return NextResponse.json({ ok: true, owed });
    }

    if (body.kind === "update_email") {
      if (user.role !== "conduccion" && user.role !== "preceptor") {
        return NextResponse.json({ error: "Solo Conducción y Preceptoría pueden editar el correo en Libro Matriz." }, { status: 403 });
      }
      const studentId = String(body.studentId ?? "");
      if (!studentId) return NextResponse.json({ error: "studentId requerido" }, { status: 400 });
      const [stu] = await db.select().from(schema.students).where(eq(schema.students.id, studentId)).limit(1);
      if (!stu) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });

      const rawMail = String(body.email ?? "").trim();
      if (rawMail && !normalizeStudentEmail(rawMail)) {
        return NextResponse.json({ error: "Formato de correo electrónico inválido." }, { status: 400 });
      }
      const synced = await syncStudentEmailAndAccount({
        studentId,
        email: rawMail || null,
        fullName: `${stu.lastName}, ${stu.firstName}`,
        dni: stu.dni,
      });
      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "libro_matriz.student_email.update",
        entity: "students",
        entityId: studentId,
        before: { email: stu.email },
        after: { email: synced.email },
      });
      return NextResponse.json({ ok: true, email: synced.email });
    }

    if (body.kind === "folio") {
      const { studentId, bookNumber, folioNumber, birthPlace, birthProvince, titleName, jurisdictionalNorm, observations, issueCity, issueDate } = body;
      if (!studentId || !String(bookNumber ?? "").trim() || !String(folioNumber ?? "").trim()) {
        return NextResponse.json({ error: "studentId, N° de Libro y N° de Folio son obligatorios" }, { status: 400 });
      }
      const before = await ensureStudentFolio(studentId);
      const isPreceptor = user.role === "preceptor";
      const [after] = await db
        .update(schema.libroMatrizFolios)
        .set(
          isPreceptor
            ? {
                bookNumber: String(bookNumber).trim(),
                folioNumber: String(folioNumber).trim(),
                updatedBy: user.id,
                updatedAt: new Date(),
              }
            : {
                bookNumber: String(bookNumber).trim(),
                folioNumber: String(folioNumber).trim(),
                birthPlace: birthPlace ?? before.birthPlace,
                birthProvince: birthProvince ?? before.birthProvince,
                titleName: titleName ?? before.titleName,
                jurisdictionalNorm: jurisdictionalNorm ?? before.jurisdictionalNorm,
                observations: observations ?? null,
                issueCity: issueCity ?? before.issueCity,
                issueDate: issueDate || null,
                updatedBy: user.id,
                updatedAt: new Date(),
              },
        )
        .where(eq(schema.libroMatrizFolios.studentId, studentId))
        .returning();

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "libro_matriz.folio.update",
        entity: "libro_matriz_folios",
        entityId: after.id,
        before,
        after,
        sensitive: true,
      });

      return NextResponse.json({ ok: true, folio: after });
    }

    if (body.kind === "entry") {
      const {
        id,
        studentId,
        yearLevel,
        subjectName,
        finalGrade,
        condition,
        actaCode,
        approvalMonth,
        approvalYear,
        establishment,
      } = body;
      if (!studentId || !subjectName || !yearLevel || finalGrade === undefined || finalGrade === "") {
        return NextResponse.json({ error: "Datos de materia incompletos para Libro Matriz" }, { status: 400 });
      }
      const gradeNum = Number(String(finalGrade).replace(",", "."));
      if (Number.isNaN(gradeNum) || gradeNum < 4 || gradeNum > 10) {
        return NextResponse.json(
          { error: "El Libro Matriz consigna calificaciones finales aprobadas entre 4 y 10." },
          { status: 400 },
        );
      }
      const validCondition = condition === "Equivalencia" ? "Equivalencia" : "Regular";
      const cleanMonth = String(approvalMonth || "DIC").trim().toUpperCase().slice(0, 3);
      const cleanYear = Number(approvalYear) || new Date().getFullYear();
      const cleanEst = String(establishment || "EN ESTE ESTABLECIMIENTO").trim().toUpperCase();
      const cleanSubj = String(subjectName).trim().toUpperCase();

      if (id) {
        const [before] = await db
          .select()
          .from(schema.libroMatrizEntries)
          .where(eq(schema.libroMatrizEntries.id, id))
          .limit(1);
        const [after] = await db
          .update(schema.libroMatrizEntries)
          .set({
            yearLevel: Number(yearLevel),
            subjectName: cleanSubj,
            finalGrade: String(gradeNum),
            condition: validCondition,
            actaCode: actaCode ? String(actaCode).trim() : null,
            approvalMonth: cleanMonth,
            approvalYear: cleanYear,
            establishment: cleanEst,
            manualOverride: true,
            updatedBy: user.id,
            updatedAt: new Date(),
          })
          .where(eq(schema.libroMatrizEntries.id, id))
          .returning();

        await recordAudit({
          userId: user.id,
          userEmail: user.email,
          role: user.role,
          action: "libro_matriz.entry.update",
          entity: "libro_matriz_entries",
          entityId: id,
          before,
          after,
          sensitive: true,
        });
        return NextResponse.json({ ok: true, entry: after });
      }

      const [created] = await db
        .insert(schema.libroMatrizEntries)
        .values({
          studentId,
          yearLevel: Number(yearLevel),
          subjectName: cleanSubj,
          finalGrade: String(gradeNum),
          condition: validCondition,
          actaCode: actaCode ? String(actaCode).trim() : null,
          approvalMonth: cleanMonth,
          approvalYear: cleanYear,
          establishment: cleanEst,
          sourceType: "manual",
          manualOverride: true,
          updatedBy: user.id,
        })
        .onConflictDoUpdate({
          target: [
            schema.libroMatrizEntries.studentId,
            schema.libroMatrizEntries.yearLevel,
            schema.libroMatrizEntries.subjectName,
          ],
          set: {
            finalGrade: String(gradeNum),
            condition: validCondition,
            actaCode: actaCode ? String(actaCode).trim() : null,
            approvalMonth: cleanMonth,
            approvalYear: cleanYear,
            establishment: cleanEst,
            manualOverride: true,
            updatedBy: user.id,
            updatedAt: new Date(),
          },
        })
        .returning();

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "libro_matriz.entry.upsert",
        entity: "libro_matriz_entries",
        entityId: created.id,
        after: created,
        sensitive: true,
      });

      return NextResponse.json({ ok: true, entry: created });
    }

    return NextResponse.json({ error: "Operación inválida" }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const confirmed = searchParams.get("confirmed") === "true";
    if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });
    if (!confirmed) {
      return NextResponse.json(
        { error: "Debe confirmar la eliminación de la entrada en el Libro Matriz." },
        { status: 400 },
      );
    }

    const db = await getDb();
    const [before] = await db
      .select()
      .from(schema.libroMatrizEntries)
      .where(eq(schema.libroMatrizEntries.id, id))
      .limit(1);
    if (before) {
      await db.delete(schema.libroMatrizEntries).where(eq(schema.libroMatrizEntries.id, id));
      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: "libro_matriz.entry.delete",
        entity: "libro_matriz_entries",
        entityId: id,
        before,
        sensitive: true,
      });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
