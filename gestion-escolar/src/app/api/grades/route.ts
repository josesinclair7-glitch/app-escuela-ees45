import { NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { getDb, schema } from "@/db";
import {
  buildInstitutionalPdfHeader,
  addInstitutionalPdfPagination,
  PRINT_HEAD_STYLES,
  PRINT_TABLE_STYLES,
} from "@/lib/pdf-brand";
import {
  requireUser,
  handleApiError,
  getLinkedStudentIds,
  getTeacherCourseSubjectIds,
  getAccessibleSectionIds,
  canAccessStudent,
  canTeacherEditApp,
  assertTeacherCanEdit,
} from "@/lib/rbac";
import { recordAudit } from "@/lib/audit";
import {
  CURSADA_TOGGLE_DEFS,
  GRADE_INSTANCE_DEFS,
  VALID_PRELIM_VALUES,
  VALID_INTENSIF_1C_VALUES,
  VALID_INTENSIF_DIC_VALUES,
  VALID_INTENSIF_FEB_VALUES,
  type CursadaPeriodKey,
  type GradeInstanceKey,
  type GradeInstancesConfig,
  type AnnualGradeFields,
  emptyAnnualGradeFields,
  getActiveSchoolYear,
  getGradeInstancesConfig,
  setGradeInstancesConfig,
  getCourseSubjectAnnualRoster,
  getStudentAnnualBoletin,
  deriveOutcomeFromAnnualGrade,
  notifyTeachersPeriodOpened,
  parseDbNumeric,
  computeAnnualClosure,
} from "@/lib/annual-grades";
import { syncStudentLibroMatriz } from "@/lib/libro-matriz";
import { getSequentialGradeLocks, type SequentialGradeKey } from "@/lib/grade-math";
import { sortByOfficialSubjectOrder } from "@/lib/subject-order";
import { and, asc, desc, eq, inArray } from "drizzle-orm";

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const courseSubjectId = searchParams.get("courseSubjectId");
    const boletinStudentId = searchParams.get("boletinStudentId") ?? searchParams.get("studentId");

    // 1. Perfil FAMILIA y ESTUDIANTE: devuelve boletines anuales completos (formato BOLETIN.png) de sus estudiantes vinculados
    if (user.role === "familia" || user.role === "estudiante") {
      const linked = await getLinkedStudentIds(user.id);
      if (!linked.length) return NextResponse.json({ role: user.role, boletines: [] });
      const targetIds = boletinStudentId ? (linked.includes(boletinStudentId) ? [boletinStudentId] : []) : linked;
      if (!targetIds.length) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

      const boletines = [];
      for (const sid of targetIds) {
        const b = await getStudentAnnualBoletin(sid);
        if (b) boletines.push(b);
      }
      return NextResponse.json({ role: user.role, boletines });
    }

    // 2. Vista previa individual de Boletín (para Conducción, Preceptor, EOE o Docente sobre sus estudiantes)
    if (boletinStudentId) {
      if (!(await canAccessStudent(user, boletinStudentId))) {
        return NextResponse.json({ error: "No tiene permisos para consultar el boletín de este estudiante" }, { status: 403 });
      }
      const boletin = await getStudentAnnualBoletin(boletinStudentId);
      if (!boletin) return NextResponse.json({ error: "Estudiante no encontrado" }, { status: 404 });
      return NextResponse.json({ role: user.role, boletin });
    }

    // 3. Planilla anual completa de una materia-curso (formato CALIFICACIONES.png + recursantes EDTE)
    if (courseSubjectId) {
      // Fase 11 Módulo 2: El rol EOE solo puede acceder a la vista de Boletín Individual (bloquear planillas de curso)
      if (user.role === "eoe") {
        return NextResponse.json(
          { error: "El rol EOE solo está autorizado a consultar el Boletín Individual de cada estudiante." },
          { status: 403 },
        );
      }

      const [cs] = await db
        .select()
        .from(schema.courseSubjects)
        .where(eq(schema.courseSubjects.id, courseSubjectId))
        .limit(1);
      if (!cs) return NextResponse.json({ error: "Materia inexistente" }, { status: 404 });

      if (user.role === "docente") {
        const myIds = await getTeacherCourseSubjectIds(user);
        if (!myIds.includes(courseSubjectId)) {
          return NextResponse.json({ error: "No tiene asignada esta materia" }, { status: 403 });
        }
      } else if (user.role === "preceptor") {
        const allowedSections = await getAccessibleSectionIds(user);
        if (allowedSections !== null && !allowedSections.includes(cs.sectionId)) {
          return NextResponse.json({ error: "No tiene asignada esta sección" }, { status: 403 });
        }
      }

      const sheet = await getCourseSubjectAnnualRoster(courseSubjectId);
      if (!sheet) return NextResponse.json({ error: "Materia no encontrada" }, { status: 404 });

      // Fase 15 Módulo 2: Exportación PDF en tamaño Oficio (Legal: 215.9 x 355.6 mm) y orientación Vertical (Portrait)
      if (searchParams.get("pdf") === "true") {
        const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "legal" });
        const csMeta = sheet.courseSubject;
        buildInstitutionalPdfHeader(
          doc,
          `PLANILLA ANUAL DE CALIFICACIONES — ${csMeta.subjectName.toUpperCase()} (${csMeta.yearLevel}° ${csMeta.divisionLetter})`,
          `Turno ${csMeta.shift} · Matrícula en planilla: ${sheet.roster.length} estudiantes`,
        );

        const compactFontSize = sheet.roster.length > 36 ? 6.8 : 7.3;
        const compactPadding = sheet.roster.length > 36 ? 1.05 : 1.3;

        autoTable(doc, {
          startY: 32,
          margin: { left: 8, right: 8, bottom: 12 },
          head: [
            [
              "DNI",
              "Estudiante",
              "Cond.",
              "1° Pre",
              "1° C",
              "2° Pre",
              "Int. 1°C",
              "2° C",
              "Dic.",
              "Feb.",
              "Final",
            ],
          ],
          body: sheet.roster.map((s) => {
            const g = s.annualGrade;
            return [
              s.dni,
              `${s.lastName}, ${s.firstName}${s.cursadaCondition === "RECURSA" ? " (Recursa)" : ""}`,
              s.cursadaCondition === "RECURSA" ? "REC" : "CUR",
              g.c1Prelim ?? "—",
              g.c1Close != null ? String(g.c1Close) : "—",
              g.c2Prelim ?? "—",
              g.c2Intensif1c ?? "—",
              g.c2Close != null ? String(g.c2Close) : "—",
              g.intensifDic === "Continúa intensificando" ? "CI" : (g.intensifDic ?? "—"),
              g.intensifFeb ?? "—",
              g.finalGrade != null ? String(g.finalGrade).replace(".", ",") : "—",
            ];
          }),
          headStyles: {
            ...PRINT_HEAD_STYLES,
            fontSize: 7.2,
            halign: "center",
            cellPadding: 1.4,
          },
          styles: {
            ...PRINT_TABLE_STYLES,
            fontSize: compactFontSize,
            cellPadding: compactPadding,
            valign: "middle",
          },
          columnStyles: {
            0: { cellWidth: 18, halign: "center" },
            1: { cellWidth: 53, halign: "left" },
            2: { cellWidth: 11, halign: "center" },
            3: { cellWidth: 14, halign: "center" },
            4: { cellWidth: 13, halign: "center" },
            5: { cellWidth: 14, halign: "center" },
            6: { cellWidth: 15, halign: "center" },
            7: { cellWidth: 13, halign: "center" },
            8: { cellWidth: 14, halign: "center" },
            9: { cellWidth: 14, halign: "center" },
            10: { cellWidth: 20.5, halign: "center" },
          },
          didParseCell(data) {
            if (data.section === "head" && data.column.index === 1) {
              data.cell.styles.halign = "left";
            }
            // Fase 15 Módulo 2: En Calificación Final, resaltar en negrita únicamente las aprobadas (4 a 10)
            if (data.section === "body" && data.column.index === 10) {
              const rawTxt = String(data.cell.raw ?? "").trim().replace(",", ".");
              const num = Number(rawTxt);
              if (rawTxt !== "" && Number.isFinite(num) && num >= 4 && num <= 10) {
                data.cell.styles.fontStyle = "bold";
              } else {
                data.cell.styles.fontStyle = "normal";
              }
            }
          },
        });

        // Evitar que las Tablas Resumen queden cortadas entre dos páginas y aprovechar hoja Oficio Vertical
        const pageH = doc.internal.pageSize.getHeight();
        let nextY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120) + 5;
        if (nextY > pageH - 60) {
          doc.addPage();
          nextY = 16;
        }

        const st = sheet.summaryTables;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.2);
        doc.setTextColor(15, 23, 42);
        doc.text("TABLA 1: RESUMEN DE TRAYECTORIAS Y CALIFICACIONES", 8, nextY);

        autoTable(doc, {
          startY: nextY + 1.8,
          margin: { left: 8, right: 8 },
          pageBreak: "avoid",
          rowPageBreak: "avoid",
          head: [["Indicador", "1º C", "2º C", "DIC", "FEB-MAR", "TOTALES"]],
          body: [
            [
              "TOTAL DE ESTUDIANTES",
              String(st.trayectorias.c1.totalEstudiantes),
              String(st.trayectorias.c2.totalEstudiantes),
              String(st.trayectorias.dic.totalEstudiantes),
              String(st.trayectorias.febMar.totalEstudiantes),
              String(st.trayectorias.totales.totalEstudiantes),
            ],
            [
              "APROBADAS/OS",
              String(st.trayectorias.c1.aprobados),
              String(st.trayectorias.c2.aprobados),
              String(st.trayectorias.dic.aprobados),
              String(st.trayectorias.febMar.aprobados),
              String(st.trayectorias.totales.aprobados),
            ],
            [
              "DESAPROBADAS/OS",
              String(st.trayectorias.c1.desaprobados),
              String(st.trayectorias.c2.desaprobados),
              String(st.trayectorias.dic.desaprobados),
              String(st.trayectorias.febMar.desaprobados),
              String(st.trayectorias.totales.desaprobados),
            ],
            [
              "SIN EVALUAR (0 presentes)",
              String(st.trayectorias.c1.sinEvaluar),
              String(st.trayectorias.c2.sinEvaluar),
              String(st.trayectorias.dic.sinEvaluar),
              String(st.trayectorias.febMar.sinEvaluar),
              String(st.trayectorias.totales.sinEvaluar),
            ],
          ],
          headStyles: { ...PRINT_HEAD_STYLES, fontSize: 7.2, halign: "center", cellPadding: 1.1 },
          styles: { ...PRINT_TABLE_STYLES, fontSize: 7.1, cellPadding: 1.05, halign: "center" },
          columnStyles: { 0: { halign: "left" } },
        });

        let y2 = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 28) + 4.5;
        if (y2 > pageH - 28) {
          doc.addPage();
          y2 = 16;
        }
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.text("TABLA 2: RESUMEN DE DICTADO DE CLASES", 14, y2);

        autoTable(doc, {
          startY: y2 + 2.5,
          pageBreak: "avoid",
          rowPageBreak: "avoid",
          tableWidth: 135,
          head: [["Indicador de Dictado", "1º C", "2º C"]],
          body: [
            [
              "TOTAL DE CLASES DE LA MATERIA",
              String(st.dictadoClases.c1.totalClases),
              String(st.dictadoClases.c2.totalClases),
            ],
            [
              "CLASES EFECTIVAMENTE DADAS",
              String(st.dictadoClases.c1.clasesDadas),
              String(st.dictadoClases.c2.clasesDadas),
            ],
          ],
          headStyles: PRINT_HEAD_STYLES,
          styles: { ...PRINT_TABLE_STYLES, fontSize: 8 },
        });

        addInstitutionalPdfPagination(doc);
        const pdfBytes = Buffer.from(doc.output("arraybuffer"));
        return new NextResponse(pdfBytes, {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `inline; filename="Planilla_${csMeta.yearLevel}${csMeta.divisionLetter}_${csMeta.subjectName.replace(/\s+/g, "_")}.pdf"`,
          },
        });
      }

      const teacherAllowedEdit = user.role === "docente" ? await canTeacherEditApp(user) : false;
      return NextResponse.json({
        role: user.role,
        canEdit: user.role === "conduccion" || (user.role === "docente" && teacherAllowedEdit),
        canManageInstances: user.role === "conduccion",
        canDownloadSabana: user.role === "conduccion" || user.role === "preceptor",
        instanceDefs: CURSADA_TOGGLE_DEFS,
        ...sheet,
      });
    }

    // 4. Listado inicial de cursos, materias e instancias habilitadas según perfil (con selector histórico ?year=YYYY)
    const yearParam = searchParams.get("year");
    const allCycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const activeCycle =
      (yearParam ? allCycles.find((c) => c.year === Number(yearParam)) : allCycles.find((c) => c.status === "activo")) ??
      (await getActiveSchoolYear());
    const isHistoricalReadOnly = activeCycle?.status === "cerrado";
    const instances = activeCycle
      ? await getGradeInstancesConfig(activeCycle.id)
      : ({} as GradeInstancesConfig);

    const allowedSectionIds = await getAccessibleSectionIds(user);
    const teacherCsIds = user.role === "docente" ? await getTeacherCourseSubjectIds(user) : null;

    let subjectsList: {
      id: string;
      subjectId: string;
      subjectName: string;
      sectionId: string;
      yearLevel: number;
      divisionLetter: string;
      shift: string;
    }[] = [];

    if (teacherCsIds !== null && teacherCsIds.length === 0) {
      subjectsList = [];
    } else if (allowedSectionIds !== null && allowedSectionIds.length === 0) {
      subjectsList = [];
    } else {
      const allSubs = await db
        .select({
          id: schema.courseSubjects.id,
          subjectId: schema.subjects.id,
          subjectName: schema.subjects.name,
          sectionId: schema.sections.id,
          schoolYearId: schema.courseSubjects.schoolYearId,
          enabled: schema.courseSubjects.enabled,
          yearLevel: schema.sections.yearLevel,
          divisionLetter: schema.sections.divisionLetter,
          divisionNumber: schema.sections.divisionNumber,
          shift: schema.sections.shift,
        })
        .from(schema.courseSubjects)
        .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
        .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
        .orderBy(asc(schema.sections.yearLevel), asc(schema.sections.divisionNumber), asc(schema.subjects.name));

      subjectsList = allSubs.filter((s) => {
        if (activeCycle && s.schoolYearId !== activeCycle.id) return false;
        if (teacherCsIds !== null) return teacherCsIds.includes(s.id);
        if (!s.enabled && user.role !== "conduccion") return false;
        if (allowedSectionIds !== null && !allowedSectionIds.includes(s.sectionId)) return false;
        return true;
      });
    }

    const sectionMap = new Map<
      string,
      { id: string; yearLevel: number; divisionLetter: string; shift: string }
    >();
    for (const s of subjectsList) {
      if (!sectionMap.has(s.sectionId)) {
        sectionMap.set(s.sectionId, {
          id: s.sectionId,
          yearLevel: s.yearLevel,
          divisionLetter: s.divisionLetter,
          shift: s.shift,
        });
      }
    }

    const teacherAllowedEdit = user.role === "docente" ? await canTeacherEditApp(user) : false;
    const orderedSubjects = sortByOfficialSubjectOrder(
      subjectsList,
      (s) => s.subjectName,
      (s) => s.yearLevel,
    );
    return NextResponse.json({
      role: user.role,
      canEdit: !isHistoricalReadOnly && (user.role === "conduccion" || (user.role === "docente" && teacherAllowedEdit)),
      canManageInstances: !isHistoricalReadOnly && user.role === "conduccion",
      canDownloadSabana: user.role === "conduccion" || user.role === "preceptor",
      activeCycle,
      isHistoricalReadOnly,
      availableCycles: allCycles.map((c) => ({ year: c.year, status: c.status })),
      instances,
      instanceDefs: CURSADA_TOGGLE_DEFS,
      sections: [...sectionMap.values()],
      subjects: orderedSubjects,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PUT /api/grades — Punto 8: SÓLO CONDUCCIÓN puede habilitar o cerrar instancias de calificación.
 */
export async function PUT(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = (await req.json()) as {
      schoolYearId?: string;
      instances?: Partial<GradeInstancesConfig> & Partial<Record<CursadaPeriodKey, boolean>>;
      cursadaPeriods?: Partial<Record<CursadaPeriodKey, boolean>>;
    };

    const activeCycle = await getActiveSchoolYear();
    const targetSchoolYearId = body.schoolYearId ?? activeCycle?.id;
    if (!targetSchoolYearId) {
      return NextResponse.json({ error: "No hay ciclo lectivo activo" }, { status: 400 });
    }
    const incomingPatch = {
      ...(body.instances ?? {}),
      ...(body.cursadaPeriods ?? {}),
    };
    if (Object.keys(incomingPatch).length === 0) {
      return NextResponse.json({ error: "Debe enviar las instancias a actualizar" }, { status: 400 });
    }

    const { before, after, newlyOpenedNames } = await setGradeInstancesConfig(
      targetSchoolYearId,
      incomingPatch,
      user.id,
    );

    const notifiedCount =
      newlyOpenedNames.length > 0 ? await notifyTeachersPeriodOpened(newlyOpenedNames) : 0;

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "grade_instances.update",
      entity: "evaluation_periods",
      entityId: targetSchoolYearId,
      before,
      after: { ...after, newlyOpenedNames, notifiedCount },
    });

    return NextResponse.json({ ok: true, instances: after, newlyOpenedNames, notifiedCount });
  } catch (err) {
    return handleApiError(err);
  }
}

function normStr(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

function normInt(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  if (!Number.isInteger(n)) return NaN;
  return n;
}

/**
 * POST /api/grades — Guarda la planilla anual de una materia-curso.
 * Punto 8:
 *  - Preceptores, EOE y Familias: bloqueados (403 sólo lectura).
 *  - Docentes: sólo pueden completar sus materias asignadas y ÚNICAMENTE las instancias habilitadas por Conducción.
 *  - Conducción: acceso completo (con auditoría excepcional si edita una instancia cerrada).
 */
export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion", "docente"]);
    await assertTeacherCanEdit(user);
    const body = (await req.json()) as {
      courseSubjectId: string;
      entries: ({ studentId: string } & Partial<Record<GradeInstanceKey, string | number | null>>)[];
    };

    const { courseSubjectId, entries } = body;
    if (!courseSubjectId || !Array.isArray(entries)) {
      return NextResponse.json({ error: "courseSubjectId y entries son obligatorios" }, { status: 400 });
    }

    const db = await getDb();
    const [cs] = await db
      .select()
      .from(schema.courseSubjects)
      .where(eq(schema.courseSubjects.id, courseSubjectId))
      .limit(1);
    if (!cs) return NextResponse.json({ error: "Materia no encontrada" }, { status: 404 });

    if (user.role === "docente") {
      const assigned = await getTeacherCourseSubjectIds(user);
      if (!assigned.includes(courseSubjectId)) {
        return NextResponse.json(
          { error: "No puede modificar calificaciones de una materia en la que no se encuentra asignado" },
          { status: 403 },
        );
      }
    }

    const instances = await getGradeInstancesConfig(cs.schoolYearId);
    const labelByKey = new Map(GRADE_INSTANCE_DEFS.map((d) => [d.key, d.label]));

    const studentIds = entries.map((e) => e.studentId).filter(Boolean);
    const existingRows = studentIds.length
      ? await db
          .select()
          .from(schema.annualGrades)
          .where(
            and(
              eq(schema.annualGrades.schoolYearId, cs.schoolYearId),
              eq(schema.annualGrades.courseSubjectId, courseSubjectId),
              inArray(schema.annualGrades.studentId, studentIds),
            ),
          )
      : [];
    const existingByStu = new Map(existingRows.map((r) => [r.studentId, r]));

    let savedCount = 0;
    let exceptionalUsed = false;

    // Primera pasada: validación normativa completa y bloqueo estricto de instancias cerradas para docentes
    const prepared: {
      studentId: string;
      existing: (typeof existingRows)[number] | null;
      merged: AnnualGradeFields;
      changed: boolean;
      closedFieldModified: boolean;
    }[] = [];

    for (const raw of entries) {
      if (!raw.studentId) continue;
      const ex = existingByStu.get(raw.studentId) ?? null;
      const prev: AnnualGradeFields = ex
        ? {
            c1Prelim: ex.c1Prelim,
            c1Close: ex.c1Close,
            c2Prelim: ex.c2Prelim,
            c2Intensif1c: ex.c2Intensif1c,
            c2Close: ex.c2Close,
            intensifDic: ex.intensifDic,
            intensifFeb: ex.intensifFeb,
            finalGrade: parseDbNumeric(ex.finalGrade),
            obsC1: ex.obsC1,
            obsC2: ex.obsC2,
          }
        : emptyAnnualGradeFields();

      const incoming: AnnualGradeFields = {
        c1Prelim: "c1Prelim" in raw ? normStr(raw.c1Prelim) : prev.c1Prelim,
        c1Close: "c1Close" in raw ? normInt(raw.c1Close) : prev.c1Close,
        c2Prelim: "c2Prelim" in raw ? normStr(raw.c2Prelim) : prev.c2Prelim,
        c2Intensif1c: "c2Intensif1c" in raw ? normStr(raw.c2Intensif1c) : prev.c2Intensif1c,
        c2Close: "c2Close" in raw ? normInt(raw.c2Close) : prev.c2Close,
        intensifDic: "intensifDic" in raw ? normStr(raw.intensifDic) : prev.intensifDic,
        intensifFeb: "intensifFeb" in raw ? normStr(raw.intensifFeb) : prev.intensifFeb,
        finalGrade: prev.finalGrade, // Se calcula automáticamente por computeAnnualClosure (sin redondeo)
        obsC1: "obsC1" in raw ? normStr(raw.obsC1) : prev.obsC1,
        obsC2: "obsC2" in raw ? normStr(raw.obsC2) : prev.obsC2,
      };

      // Validaciones de escala oficial (Res. 1650/24 Anexo 5)
      if (incoming.c1Prelim && !(VALID_PRELIM_VALUES as readonly string[]).includes(incoming.c1Prelim)) {
        return NextResponse.json(
          { error: `Valoración preliminar 1°C inválida (${incoming.c1Prelim}). Use TEA, TEP o TED.` },
          { status: 400 },
        );
      }
      if (incoming.c2Prelim && !(VALID_PRELIM_VALUES as readonly string[]).includes(incoming.c2Prelim)) {
        return NextResponse.json(
          { error: `Valoración preliminar 2°C inválida (${incoming.c2Prelim}). Use TEA, TEP o TED.` },
          { status: 400 },
        );
      }
      for (const [k, v] of [
        ["1°C Cierre", incoming.c1Close],
        ["2°C Cierre", incoming.c2Close],
        ["Calificación Final", incoming.finalGrade],
      ] as const) {
        if (v !== null && (Number.isNaN(v) || v < 1 || v > 10)) {
          return NextResponse.json(
            { error: `${k}: la calificación numérica debe ser un entero entre 1 y 10 (Res. 1650/24 Anexo 5).` },
            { status: 400 },
          );
        }
      }
      if (
        incoming.c2Intensif1c &&
        !(VALID_INTENSIF_1C_VALUES as readonly string[]).includes(incoming.c2Intensif1c)
      ) {
        return NextResponse.json(
          {
            error: `Intensificación 1.° Cuatrimestre: solo se permiten calificaciones entre 7 y 10 (recibido: ${incoming.c2Intensif1c}).`,
          },
          { status: 400 },
        );
      }
      if (
        incoming.intensifDic &&
        !(VALID_INTENSIF_DIC_VALUES as readonly string[]).includes(incoming.intensifDic)
      ) {
        return NextResponse.json(
          {
            error: `Diciembre (cursada): solo se permiten números enteros de 1 a 10 o "CI" (Continúa Intensificando). Recibido: ${incoming.intensifDic}.`,
          },
          { status: 400 },
        );
      }
      if (
        incoming.intensifFeb &&
        !(VALID_INTENSIF_FEB_VALUES as readonly string[]).includes(incoming.intensifFeb)
      ) {
        return NextResponse.json(
          {
            error: `Febrero (cursada): solo se permiten números enteros de 1 a 10. Recibido: ${incoming.intensifFeb}.`,
          },
          { status: 400 },
        );
      }

      // Verificar qué columnas cambiaron y validar permisos de instancia + secuencia estricta (Fase 6 Módulo 2)
      const seqLocks = getSequentialGradeLocks(incoming);
      let changed = false;
      let closedFieldModified = false;
      for (const def of GRADE_INSTANCE_DEFS) {
        const key = def.key;
        if (key === "finalGrade") continue; // Calculada automáticamente
        if (incoming[key] !== prev[key]) {
          changed = true;
          if (!instances[key]) {
            return NextResponse.json(
              {
                error: `El período "${labelByKey.get(key) ?? key}" se encuentra CERRADO. La carga o modificación de calificaciones de cursada solo se habilita mientras el período correspondiente figure en estado Abierto.`,
              },
              { status: 403 },
            );
          }
          // Validación secuencial estricta al cargar una calificación no vacía
          if (key in seqLocks && incoming[key] !== null) {
            const lock = seqLocks[key as SequentialGradeKey];
            if (!lock.allowed) {
              return NextResponse.json(
                {
                  error: `Secuencia de calificación bloqueada en "${labelByKey.get(key) ?? key}": ${lock.reason}`,
                },
                { status: 400 },
              );
            }
          }
        }
      }

      // Calcular calificación final exacta SIN redondeo siguiendo el flujo lógico oficial
      const closure = computeAnnualClosure(incoming);
      incoming.finalGrade = closure.finalGrade;
      if (closure.finalGrade !== prev.finalGrade) changed = true;

      prepared.push({
        studentId: raw.studentId,
        existing: ex,
        merged: incoming,
        changed,
        closedFieldModified,
      });
    }

    // Segunda pasada: persistencia atómica y sincronización con subject_outcomes + auditoría
    for (const item of prepared) {
      if (!item.changed) continue;
      if (item.closedFieldModified) exceptionalUsed = true;

      const m = item.merged;
      const derived = deriveOutcomeFromAnnualGrade(m);
      const finalDbStr = derived.finalNumericStr;

      await db
        .insert(schema.annualGrades)
        .values({
          schoolYearId: cs.schoolYearId,
          courseSubjectId,
          studentId: item.studentId,
          c1Prelim: m.c1Prelim,
          c1Close: m.c1Close,
          c2Prelim: m.c2Prelim,
          c2Intensif1c: m.c2Intensif1c,
          c2Close: m.c2Close,
          intensifDic: m.intensifDic,
          intensifFeb: m.intensifFeb,
          finalGrade: finalDbStr,
          obsC1: m.obsC1,
          obsC2: m.obsC2,
          recordedBy: user.id,
          updatedBy: user.id,
        })
        .onConflictDoUpdate({
          target: [
            schema.annualGrades.schoolYearId,
            schema.annualGrades.courseSubjectId,
            schema.annualGrades.studentId,
          ],
          set: {
            c1Prelim: m.c1Prelim,
            c1Close: m.c1Close,
            c2Prelim: m.c2Prelim,
            c2Intensif1c: m.c2Intensif1c,
            c2Close: m.c2Close,
            intensifDic: m.intensifDic,
            intensifFeb: m.intensifFeb,
            finalGrade: finalDbStr,
            obsC1: m.obsC1,
            obsC2: m.obsC2,
            updatedBy: user.id,
            updatedAt: new Date(),
          },
        });

      // Sincronizar resultado normativo en subject_outcomes
      await db
        .insert(schema.subjectOutcomes)
        .values({
          studentId: item.studentId,
          subjectId: cs.subjectId,
          schoolYearId: cs.schoolYearId,
          courseSubjectId,
          status: derived.status,
          finalGrade: derived.finalNumericStr,
          accreditedAt: derived.status === "acreditada" ? new Date().toISOString().slice(0, 10) : null,
          accreditationInstance: derived.accreditationInstance,
          recordedBy: user.id,
        })
        .onConflictDoUpdate({
          target: [
            schema.subjectOutcomes.studentId,
            schema.subjectOutcomes.subjectId,
            schema.subjectOutcomes.schoolYearId,
          ],
          set: {
            courseSubjectId,
            status: derived.status,
            finalGrade: derived.finalNumericStr,
            accreditedAt: derived.status === "acreditada" ? new Date().toISOString().slice(0, 10) : null,
            accreditationInstance: derived.accreditationInstance,
            recordedBy: user.id,
            updatedAt: new Date(),
          },
        });

      // Volcado automático al Libro Matriz cuando la materia queda acreditada/aprobada
      if (derived.status === "acreditada") {
        await syncStudentLibroMatriz(item.studentId, user.id);
      }

      await recordAudit({
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        action: item.closedFieldModified ? "annual_grade.upsert_exceptional" : "annual_grade.upsert",
        entity: "annual_grades",
        entityId: item.existing?.id ?? `${cs.schoolYearId}:${courseSubjectId}:${item.studentId}`,
        before: item.existing ?? null,
        after: { ...m, courseSubjectId, schoolYearId: cs.schoolYearId },
      });

      savedCount++;
    }

    return NextResponse.json({
      ok: true,
      saved: savedCount,
      exceptional: exceptionalUsed,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
