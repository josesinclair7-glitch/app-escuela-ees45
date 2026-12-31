import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { getDb, schema } from "@/db";
import {
  requireUser,
  handleApiError,
  getTeacherCourseSubjectIds,
} from "@/lib/rbac";
import {
  generateAndSaveCycleSnapshot,
  type HistoricalSnapshotPayload,
} from "@/lib/historical-backup";
import {
  buildInstitutionalPdfHeader,
  addInstitutionalPdfPagination,
  PRINT_HEAD_STYLES,
  PRINT_TABLE_STYLES,
} from "@/lib/pdf-brand";
import { recordAudit } from "@/lib/audit";
import { desc, eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

function escapeCsv(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[;"\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(req: Request) {
  try {
    const user = await requireUser(["conduccion", "docente", "preceptor", "eoe"]);
    const db = await getDb();
    const { searchParams } = new URL(req.url);
    const yearParam = searchParams.get("year");
    const format = searchParams.get("format"); // json | xlsx | csv | pdf

    const allCycles = await db.select().from(schema.schoolYears).orderBy(desc(schema.schoolYears.year));
    const allSnaps = await db
      .select({
        id: schema.cycleHistoricalSnapshots.id,
        year: schema.cycleHistoricalSnapshots.year,
        counts: schema.cycleHistoricalSnapshots.counts,
        editHistory: schema.cycleHistoricalSnapshots.editHistory,
        createdByEmail: schema.cycleHistoricalSnapshots.createdByEmail,
        updatedByEmail: schema.cycleHistoricalSnapshots.updatedByEmail,
        createdAt: schema.cycleHistoricalSnapshots.createdAt,
        updatedAt: schema.cycleHistoricalSnapshots.updatedAt,
      })
      .from(schema.cycleHistoricalSnapshots)
      .orderBy(desc(schema.cycleHistoricalSnapshots.year));

    const closedCycles = allCycles.filter((c) => c.status === "cerrado");
    const availableYears = [
      ...new Set([...allSnaps.map((s) => s.year), ...closedCycles.map((c) => c.year)]),
    ].sort((a, b) => b - a);

    const selectedYear = yearParam ? Number(yearParam) : (availableYears[0] ?? null);

    if (!selectedYear) {
      return NextResponse.json({
        role: user.role,
        canEdit: user.role === "conduccion",
        canDownloadMultiformat: user.role === "conduccion",
        availableYears: [],
        allCycles,
        snapshotsMeta: allSnaps,
        selectedYear: null,
        snapshot: null,
      });
    }

    let [snapRow] = await db
      .select()
      .from(schema.cycleHistoricalSnapshots)
      .where(eq(schema.cycleHistoricalSnapshots.year, selectedYear))
      .limit(1);

    // Si el ciclo está cerrado (o Conducción consulta un año) y aún no tenía snapshot generado, crearlo al vuelo
    if (!snapRow) {
      const targetCycle = allCycles.find((c) => c.year === selectedYear);
      if (targetCycle && (targetCycle.status === "cerrado" || user.role === "conduccion")) {
        const gen = await generateAndSaveCycleSnapshot({
          schoolYearId: targetCycle.id,
          year: targetCycle.year,
          actorUserId: user.id,
          actorEmail: user.email,
        });
        snapRow = gen.snapshot;
      }
    }

    if (!snapRow) {
      return NextResponse.json({
        role: user.role,
        canEdit: user.role === "conduccion",
        canDownloadMultiformat: user.role === "conduccion",
        availableYears,
        allCycles,
        snapshotsMeta: allSnaps,
        selectedYear,
        snapshot: null,
      });
    }

    const rawData = snapRow.snapshotData as HistoricalSnapshotPayload;

    // Bloque 6.3: Descarga del backup en múltiples formatos (exclusivo Conducción)
    if (format) {
      if (user.role !== "conduccion") {
        return NextResponse.json(
          { error: "La descarga integral de backups multiformato está reservada exclusivamente a Conducción." },
          { status: 403 },
        );
      }

      if (format === "json") {
        const jsonStr = JSON.stringify(
          {
            meta: {
              year: snapRow.year,
              counts: snapRow.counts,
              editHistory: snapRow.editHistory,
              createdAt: snapRow.createdAt,
              updatedAt: snapRow.updatedAt,
            },
            data: rawData,
          },
          null,
          2,
        );
        return new NextResponse(jsonStr, {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": `attachment; filename="Backup_Historico_EES45_Ciclo_${selectedYear}.json"`,
          },
        });
      }

      if (format === "xlsx") {
        const wb = new ExcelJS.Workbook();
        wb.creator = "Gestión Escolar Integral — E.E.S. N° 45";

        // Hoja 1: Calificaciones
        const wsCal = wb.addWorksheet("Calificaciones");
        wsCal.addRow([
          "Curso",
          "Turno",
          "Materia",
          "Legajo",
          "DNI",
          "Estudiante",
          "Correo",
          "1° Pre",
          "1° C",
          "2° Pre",
          "Int. 1°C",
          "2° C",
          "Diciembre",
          "Febrero",
          "Calif. Final",
        ]);
        for (const c of rawData.calificaciones ?? []) {
          wsCal.addRow([
            c.course,
            c.shift,
            c.subjectName,
            c.legajo,
            c.dni,
            c.studentName,
            c.studentEmail ?? "",
            c.c1Prelim ?? "",
            c.c1Close ?? "",
            c.c2Prelim ?? "",
            c.c2Intensif1c ?? "",
            c.c2Close ?? "",
            c.intensifDic ?? "",
            c.intensifFeb ?? "",
            c.finalGrade ?? "",
          ]);
        }

        // Hoja 2: Asistencia
        const wsAsist = wb.addWorksheet("Asistencia");
        wsAsist.addRow([
          "Curso",
          "Legajo",
          "DNI",
          "Estudiante",
          "Presentes Inst.",
          "Llegadas Tarde",
          "Ausentes Injust.",
          "Ausentes Just. (JUST)",
          "Suspensiones (S/C)",
          "Clases Materia Pres.",
          "Clases Materia Aus.",
        ]);
        for (const a of rawData.asistenciaEstudiantes ?? []) {
          wsAsist.addRow([
            a.course,
            a.legajo,
            a.dni,
            a.studentName,
            a.presentes,
            a.tardes,
            a.ausentesInjustificados,
            a.ausentesJustificados,
            a.suspensiones,
            a.clasesMateriaPresentes,
            a.clasesMateriaAusentes,
          ]);
        }

        // Hoja 3: Actas Volantes
        const wsActas = wb.addWorksheet("Actas Volantes");
        wsActas.addRow([
          "Acta N°",
          "Categoría",
          "Materia",
          "Año",
          "Fecha",
          "Hora",
          "Tribunal",
          "DNI",
          "Estudiante",
          "Agosto",
          "Diciembre",
          "Febrero",
          "Final",
          "Condición",
        ]);
        for (const ac of rawData.actasVolantes ?? []) {
          wsActas.addRow([
            ac.actaCode ?? "",
            ac.boardCategory,
            ac.subjectName,
            ac.yearLevel,
            ac.examDate,
            ac.examTime ?? "",
            ac.tribunal,
            ac.dni,
            ac.studentName,
            ac.agostoGrade ?? "",
            ac.diciembreGrade ?? "",
            ac.febreroGrade ?? "",
            ac.finalGrade ?? "",
            ac.condition,
          ]);
        }

        // Hoja 4: Completa Carrera
        const wsMcc = wb.addWorksheet("Completa Carrera");
        wsMcc.addRow(["Solicitud", "DNI", "Egresado", "Correo", "Año Egreso", "Origen", "Estado", "Materias"]);
        for (const m of rawData.completaCarrera ?? []) {
          wsMcc.addRow([
            m.requestCode,
            m.dni,
            m.fullName,
            m.email ?? "",
            m.graduationYear ?? "",
            m.source,
            m.status,
            m.subjectsSummary,
          ]);
        }

        // Hoja 5: EOE
        const wsEoe = wb.addWorksheet("EOE");
        wsEoe.addRow(["Tipo Registro", "Fecha / Clasif.", "DNI", "Estudiante", "Motivo / Detalle", "Estado / Respuesta"]);
        for (const p of rawData.eoe?.ppi ?? []) {
          wsEoe.addRow([
            "PPI / Inclusión",
            p.classification,
            p.dni,
            p.studentName,
            p.pedagogicalInfo ?? "",
            p.integratorTeacherName ?? "",
          ]);
        }
        for (const d of rawData.eoe?.derivaciones ?? []) {
          wsEoe.addRow(["Derivación", d.date, d.dni, d.studentName, d.reason, `${d.status} ${d.eoeResponse ?? ""}`]);
        }
        for (const iv of rawData.eoe?.intervenciones ?? []) {
          wsEoe.addRow(["Intervención EOE", iv.date, iv.dni, iv.studentName, iv.description, iv.status]);
        }

        const buf = await wb.xlsx.writeBuffer();
        return new NextResponse(Buffer.from(buf), {
          status: 200,
          headers: {
            "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "Content-Disposition": `attachment; filename="Backup_Historico_EES45_Ciclo_${selectedYear}.xlsx"`,
          },
        });
      }

      if (format === "csv") {
        const lines: string[] = [
          "SECCION;CURSO_O_ACTA;MATERIA_O_TIPO;DNI;ESTUDIANTE;CORREO;DATO_1;DATO_2;ESTADO_O_FINAL",
        ];
        for (const c of rawData.calificaciones ?? []) {
          lines.push(
            [
              "CALIFICACIONES",
              c.course,
              c.subjectName,
              c.dni,
              c.studentName,
              c.studentEmail ?? "",
              `1C:${c.c1Close ?? "-"}`,
              `2C:${c.c2Close ?? "-"}`,
              c.finalGrade ?? "-",
            ]
              .map(escapeCsv)
              .join(";"),
          );
        }
        for (const a of rawData.asistenciaEstudiantes ?? []) {
          lines.push(
            [
              "ASISTENCIA",
              a.course,
              "Anual Institucional",
              a.dni,
              a.studentName,
              "",
              `Pres:${a.presentes + a.tardes}`,
              `Aus:${a.ausentesInjustificados + a.ausentesJustificados}`,
              `Just:${a.ausentesJustificados}`,
            ]
              .map(escapeCsv)
              .join(";"),
          );
        }
        for (const ac of rawData.actasVolantes ?? []) {
          lines.push(
            [
              "ACTAS_VOLANTES",
              ac.actaCode ?? `${ac.yearLevel}°`,
              ac.subjectName,
              ac.dni,
              ac.studentName,
              ac.studentEmail ?? "",
              ac.examDate,
              ac.boardCategory,
              `${ac.condition} (${ac.finalGrade ?? "-"})`,
            ]
              .map(escapeCsv)
              .join(";"),
          );
        }
        for (const m of rawData.completaCarrera ?? []) {
          lines.push(
            [
              "COMPLETA_CARRERA",
              m.requestCode,
              m.subjectsSummary,
              m.dni,
              m.fullName,
              m.email ?? "",
              m.graduationYear ?? "",
              m.source,
              m.status,
            ]
              .map(escapeCsv)
              .join(";"),
          );
        }
        const csvWithBom = "\uFEFF" + lines.join("\r\n");
        return new NextResponse(csvWithBom, {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="Backup_Historico_EES45_Ciclo_${selectedYear}.csv"`,
          },
        });
      }

      if (format === "pdf") {
        const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        buildInstitutionalPdfHeader(
          doc,
          `COMPENDIO OFICIAL DE BACKUP HISTÓRICO — CICLO LECTIVO ${selectedYear}`,
          `Generado: ${new Date(rawData.generatedAt).toLocaleString("es-AR")} · E.E.S. N° 45 (Almirante Brown)`,
        );

        autoTable(doc, {
          startY: 34,
          head: [["Módulo Respaldado", "Cantidad de Registros Consolidados"]],
          body: [
            ["Estudiantes matriculados en el ciclo", String((snapRow.counts as any)?.students ?? 0)],
            ["Registros de Calificaciones de Cursada / Intensificación", String(rawData.calificaciones?.length ?? 0)],
            ["Inscripciones en Actas Volantes (Regulares + Completa Carrera)", String(rawData.actasVolantes?.length ?? 0)],
            ["Solicitudes de Mesas Completa Carrera", String(rawData.completaCarrera?.length ?? 0)],
            ["Resúmenes Anuales de Asistencia Estudiantil", String(rawData.asistenciaEstudiantes?.length ?? 0)],
            ["Registros Horarios de Asistencia Docente", String(rawData.asistenciaDocentes?.length ?? 0)],
            [
              "Registros EOE (PPI + Derivaciones + Intervenciones)",
              String(
                (rawData.eoe?.ppi?.length ?? 0) +
                  (rawData.eoe?.derivaciones?.length ?? 0) +
                  (rawData.eoe?.intervenciones?.length ?? 0),
              ),
            ],
          ],
          headStyles: PRINT_HEAD_STYLES,
          styles: PRINT_TABLE_STYLES,
        });

        doc.addPage();
        buildInstitutionalPdfHeader(
          doc,
          `ASISTENCIA CONSOLIDADA — CICLO LECTIVO ${selectedYear}`,
          "Resumen anual de presentes, llegadas tarde e inasistencias por estudiante",
        );
        autoTable(doc, {
          startY: 34,
          head: [["Curso", "Legajo", "DNI", "Estudiante", "Presentes", "Tardes", "Aus. Injust.", "Aus. Just."]],
          body: (rawData.asistenciaEstudiantes ?? []).slice(0, 260).map((a) => [
            a.course,
            a.legajo,
            a.dni,
            a.studentName,
            String(a.presentes),
            String(a.tardes),
            String(a.ausentesInjustificados),
            String(a.ausentesJustificados),
          ]),
          headStyles: PRINT_HEAD_STYLES,
          styles: { ...PRINT_TABLE_STYLES, fontSize: 7.5 },
        });

        doc.addPage();
        buildInstitutionalPdfHeader(
          doc,
          `ACTAS VOLANTES Y MESAS COMPLETA CARRERA — CICLO ${selectedYear}`,
          "Consolidado de exámenes, tribunales y resultados",
        );
        autoTable(doc, {
          startY: 34,
          head: [["Acta", "Categoría", "Materia", "Año", "Fecha", "Estudiante", "DNI", "Final", "Condición"]],
          body: (rawData.actasVolantes ?? []).slice(0, 260).map((ac) => [
            ac.actaCode ?? "—",
            ac.boardCategory === "completa_carrera" ? "Completa Carrera" : "Regular",
            ac.subjectName,
            `${ac.yearLevel}°`,
            ac.examDate,
            ac.studentName,
            ac.dni,
            ac.finalGrade ?? "—",
            ac.condition,
          ]),
          headStyles: PRINT_HEAD_STYLES,
          styles: { ...PRINT_TABLE_STYLES, fontSize: 7.5 },
        });

        doc.addPage();
        buildInstitutionalPdfHeader(
          doc,
          `RESUMEN EOE Y PROYECTOS DE INCLUSIÓN (PPI) — CICLO ${selectedYear}`,
          `PPI activos: ${rawData.eoe?.ppi?.length ?? 0} · Derivaciones: ${rawData.eoe?.derivaciones?.length ?? 0} · Intervenciones: ${rawData.eoe?.intervenciones?.length ?? 0}`,
        );
        autoTable(doc, {
          startY: 34,
          head: [["DNI", "Estudiante", "Clasificación", "Maestra Integradora", "Horario / Días"]],
          body: (rawData.eoe?.ppi ?? []).map((p) => [
            p.dni,
            p.studentName,
            p.classification,
            p.integratorTeacherName ?? "—",
            p.integratorSchedule ?? "—",
          ]),
          headStyles: PRINT_HEAD_STYLES,
          styles: PRINT_TABLE_STYLES,
        });

        addInstitutionalPdfPagination(doc);
        const pdfBytes = Buffer.from(doc.output("arraybuffer"));
        return new NextResponse(pdfBytes, {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="Compendio_Historico_EES45_Ciclo_${selectedYear}.pdf"`,
          },
        });
      }
    }

    // Filtrado por área para roles institucionales de solo lectura (Bloque 6.2)
    let scopedData: Partial<HistoricalSnapshotPayload> = rawData;
    if (user.role === "docente") {
      const myCsIds = new Set(await getTeacherCourseSubjectIds(user));
      scopedData = {
        year: rawData.year,
        generatedAt: rawData.generatedAt,
        calificaciones: (rawData.calificaciones ?? []).filter((c) => myCsIds.has(c.courseSubjectId)),
        actasVolantes: rawData.actasVolantes ?? [],
        asistenciaEstudiantes: [],
        asistenciaDocentes: [],
        completaCarrera: [],
        eoe: { ppi: [], derivaciones: [], intervenciones: [], comunicadosCount: 0 },
      };
    } else if (user.role === "preceptor") {
      scopedData = {
        year: rawData.year,
        generatedAt: rawData.generatedAt,
        calificaciones: rawData.calificaciones ?? [],
        actasVolantes: rawData.actasVolantes ?? [],
        asistenciaEstudiantes: rawData.asistenciaEstudiantes ?? [],
        asistenciaDocentes: rawData.asistenciaDocentes ?? [],
        completaCarrera: [],
        eoe: { ppi: rawData.eoe?.ppi ?? [], derivaciones: [], intervenciones: [], comunicadosCount: 0 },
      };
    } else if (user.role === "eoe") {
      scopedData = {
        year: rawData.year,
        generatedAt: rawData.generatedAt,
        calificaciones: [],
        actasVolantes: [],
        asistenciaEstudiantes: rawData.asistenciaEstudiantes ?? [],
        asistenciaDocentes: [],
        completaCarrera: [],
        eoe: rawData.eoe,
      };
    }

    return NextResponse.json({
      role: user.role,
      canEdit: user.role === "conduccion",
      canDownloadMultiformat: user.role === "conduccion",
      availableYears,
      allCycles,
      snapshotsMeta: allSnaps,
      selectedYear,
      snapshot: {
        id: snapRow.id,
        year: snapRow.year,
        counts: snapRow.counts,
        editHistory: snapRow.editHistory,
        updatedAt: snapRow.updatedAt,
        updatedByEmail: snapRow.updatedByEmail,
        data: scopedData,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const year = Number(body.year);
    const db = await getDb();

    const [cycle] = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.year, year)).limit(1);
    if (!cycle) {
      return NextResponse.json({ error: `Ciclo lectivo ${year} no encontrado.` }, { status: 404 });
    }

    const gen = await generateAndSaveCycleSnapshot({
      schoolYearId: cycle.id,
      year: cycle.year,
      actorUserId: user.id,
      actorEmail: user.email,
    });

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "historical_snapshot.generate",
      entity: "cycle_historical_snapshots",
      entityId: gen.snapshot.id,
      after: { year: cycle.year, counts: gen.counts },
    });

    return NextResponse.json({ ok: true, counts: gen.counts, year: cycle.year });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PATCH /api/historical-backups — Bloque 6.2:
 * Permite exclusivamente a Conducción editar un registro histórico dejando traza obligatoria
 * de usuario y fecha/hora tanto en `edit_history` del snapshot como en `audit_log`.
 */
export async function PATCH(req: Request) {
  try {
    const user = await requireUser(["conduccion"]);
    const body = await req.json();
    const year = Number(body.year);
    const gradeRowId = String(body.gradeRowId ?? "");
    const nextFinalGrade = body.finalGrade !== undefined ? String(body.finalGrade).trim() : null;
    const nextObs = body.obsC2 !== undefined ? String(body.obsC2).trim() : null;
    const editNote = String(body.editNote ?? "Rectificación administrativa histórica").trim();

    if (!year || !gradeRowId) {
      return NextResponse.json({ error: "Año y registro a editar son obligatorios." }, { status: 400 });
    }

    const db = await getDb();
    const [snapRow] = await db
      .select()
      .from(schema.cycleHistoricalSnapshots)
      .where(eq(schema.cycleHistoricalSnapshots.year, year))
      .limit(1);

    if (!snapRow) {
      return NextResponse.json({ error: "Snapshot histórico no encontrado." }, { status: 404 });
    }

    const data = snapRow.snapshotData as HistoricalSnapshotPayload;
    let targetSummary = "";
    const updatedCalif = (data.calificaciones ?? []).map((c) => {
      if (c.id !== gradeRowId) return c;
      targetSummary = `${c.studentName} — ${c.subjectName} (${c.course}): Calif. Final ${c.finalGrade ?? "—"} → ${nextFinalGrade || "—"}`;
      return {
        ...c,
        finalGrade: nextFinalGrade || null,
        obsC2: nextObs ?? c.obsC2,
      };
    });

    if (!targetSummary) {
      return NextResponse.json({ error: "Registro de calificación no encontrado en el snapshot." }, { status: 404 });
    }

    // Actualizar también la tabla histórica annual_grades si existe la fila
    await db
      .update(schema.annualGrades)
      .set({
        finalGrade: nextFinalGrade || null,
        obsC2: nextObs,
        updatedBy: user.id,
        updatedAt: new Date(),
      })
      .where(eq(schema.annualGrades.id, gradeRowId));

    const prevHistory = Array.isArray(snapRow.editHistory) ? snapRow.editHistory : [];
    const newAuditEntry = {
      editedByName: user.name,
      editedByEmail: user.email,
      editedAt: new Date().toISOString(),
      reason: editNote,
      summary: targetSummary,
    };

    const nextData: HistoricalSnapshotPayload = {
      ...data,
      calificaciones: updatedCalif,
    };

    await db
      .update(schema.cycleHistoricalSnapshots)
      .set({
        snapshotData: nextData,
        editHistory: [newAuditEntry, ...prevHistory],
        updatedBy: user.id,
        updatedByEmail: user.email,
        updatedAt: new Date(),
      })
      .where(eq(schema.cycleHistoricalSnapshots.id, snapRow.id));

    await recordAudit({
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: "historical_snapshot.edit_grade",
      entity: "cycle_historical_snapshots",
      entityId: snapRow.id,
      after: newAuditEntry,
      sensitive: true,
    });

    return NextResponse.json({ ok: true, auditEntry: newAuditEntry });
  } catch (err) {
    return handleApiError(err);
  }
}
