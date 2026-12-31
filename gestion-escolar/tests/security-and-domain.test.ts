import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { eq } from "drizzle-orm";
import { openCliDb, schema, sql } from "../scripts/db-cli";
import ExcelJS from "exceljs";
import { parsePofaBuffer } from "../src/lib/pofa-parser";
import { parseMatriculadorCsv, parseMatriculadorBuffer } from "../src/lib/matriculador-parser";
import { parseHorariosXlsx } from "../src/lib/horarios-ees45";
import {
  exactAverageNoRounding,
  computeAnnualClosure,
  formatExactGrade,
  formatLibroMatrizGrade,
  formatLibroMatrizFecha,
  getSequentialGradeLocks,
  computeGradeSheetSummaryTables,
  evaluateCycleClosureRule,
  computeExamBoardClosure,
  validateEdteTrajectory,
  sortSubjectRosterWithRecursantesLast,
} from "../src/lib/grade-math";
import { parseAccesosAppBuffer } from "../src/lib/accesos-app-parser";
import {
  computeMonthlyCierreRegistros,
  computePeriodAttendanceClosure,
  roundAdministrativeMean,
  computeBalancedPercentages,
  isEducacionFisicaSubject,
  formatAbsenceThresholdMessage,
  computeSubjectAttendance75Rule,
} from "../src/lib/attendance-closure";
import {
  buildDailyWelcomeCard,
  extractFirstName,
  isLastBusinessDayOfMonth,
  matchesDailyMessageRecipient,
  matchesDailyMessageSchedule,
} from "../src/lib/daily-welcome";
import { sortByOfficialSubjectOrder, getOfficialSubjectsForYear } from "../src/lib/subject-order";
import { getValidPastClassDatesForSubject } from "../src/lib/schedule-check";

// Copiamos la lógica pura para probarla sin depender del guard "server-only" de Next.js
function isInstitutionalDomain(email: string): boolean {
  return email.trim().toLowerCase().endsWith("@abc.gob.ar");
}

function evaluateTrajectory1650(params: { pendingCount: number; totalSubjectsCount: number; yearLevel: number }) {
  if (params.yearLevel >= 6) {
    return params.pendingCount === 0
      ? { status: "egresa", needsEdte: false }
      : { status: "egreso_pendiente", needsEdte: params.pendingCount >= 5 };
  }
  if (params.totalSubjectsCount > 0 && params.pendingCount >= params.totalSubjectsCount) {
    return { status: "recursa_completo", needsEdte: true };
  }
  if (params.pendingCount === 0) return { status: "promociona", needsEdte: false };
  if (params.pendingCount <= 4) return { status: "intensifica_hasta_4", needsEdte: false };
  return { status: "requiere_edte", needsEdte: true };
}

test("1. Dominio institucional @abc.gob.ar validado estrictamente", () => {
  assert.equal(isInstitutionalDomain("director@abc.gob.ar"), true);
  assert.equal(isInstitutionalDomain("DOCENTE@ABC.GOB.AR"), true);
  assert.equal(isInstitutionalDomain("usuario@gmail.com"), false);
  assert.equal(isInstitutionalDomain("falso@abc.gob.ar.evil.com"), false);
});

test("2. Motor normativo Res. 1650/24 Anexo 5 (pendientes y EDTE)", () => {
  assert.equal(evaluateTrajectory1650({ pendingCount: 0, totalSubjectsCount: 10, yearLevel: 2 }).status, "promociona");
  assert.equal(evaluateTrajectory1650({ pendingCount: 4, totalSubjectsCount: 10, yearLevel: 3 }).status, "intensifica_hasta_4");
  const edte = evaluateTrajectory1650({ pendingCount: 5, totalSubjectsCount: 10, yearLevel: 4 });
  assert.equal(edte.status, "requiere_edte");
  assert.equal(edte.needsEdte, true);
  assert.equal(evaluateTrajectory1650({ pendingCount: 10, totalSubjectsCount: 10, yearLevel: 1 }).status, "recursa_completo");
  assert.equal(evaluateTrajectory1650({ pendingCount: 0, totalSubjectsCount: 10, yearLevel: 6 }).status, "egresa");
});

test("3. Parsers reales de Matriculador (223 estudiantes) y POFA.xlsx", async () => {
  const root = path.resolve(process.cwd(), "..");
  const matPath = path.join(root, "DOCENTES Y MATERIAS", "Matriculador");
  const pofaPath = path.join(root, "DOCENTES Y MATERIAS", "POFA.xlsx");

  const mat = parseMatriculadorCsv(fs.readFileSync(matPath, "utf8"));
  assert.equal(mat.students.length, 223);
  const shifts = new Set(mat.students.map((s) => s.shift));
  assert.ok(shifts.has("MAÑANA"));
  assert.ok(shifts.has("TARDE"));

  const pofa = await parsePofaBuffer(fs.readFileSync(pofaPath), "POFA.xlsx");
  assert.ok(pofa.cargos.length >= 7);
  assert.ok(pofa.docentes.length >= 75);
});

test("4. Inmutabilidad de audit_log garantizada por trigger PostgreSQL", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gei-test-pg-"));
  process.env.PGLITE_DIR = tmpDir;
  const { db, close } = await openCliDb();
  try {
    const [inserted] = await db
      .insert(schema.auditLog)
      .values({ action: "test.insert", entity: "tests", entityId: "1" })
      .returning();
    assert.ok(inserted.id > 0);

    await assert.rejects(
      async () => {
        await db.execute(sql`UPDATE audit_log SET action = 'tampered' WHERE id = ${inserted.id}`);
      },
      (err: any) => /solo inserción/i.test(String(err?.cause?.message ?? err?.message)),
    );

    await assert.rejects(
      async () => {
        await db.execute(sql`DELETE FROM audit_log WHERE id = ${inserted.id}`);
      },
      (err: any) => /solo inserción/i.test(String(err?.cause?.message ?? err?.message)),
    );
  } finally {
    await close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.PGLITE_DIR;
  }
});

test("5. Horarios oficiales E.E.S. N° 45 (HORARIOS EES45.xlsx) cubren las 8 secciones institucionales", async () => {
  const root = path.resolve(process.cwd(), "..");
  const horariosPath = path.join(root, "referencia_stitch", "HORARIOS EES45.xlsx");
  const entries = await parseHorariosXlsx(horariosPath);
  assert.ok(entries.length >= 75, `Se esperaban >= 75 asignaciones horarias y se leyeron ${entries.length}`);
  const courses = new Set(entries.map((h) => `${h.yearLevel}°${h.divisionLetter}`));
  for (const expected of ["1°A", "1°B", "2°A", "2°B", "3°A", "4°A", "5°A", "6°A"]) {
    assert.ok(courses.has(expected), `Falta horario para ${expected}`);
  }
});

test("6. Tablas de planilla anual, EDTE y actas de mesas examinadoras operativas en PostgreSQL", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gei-test-b5-"));
  process.env.PGLITE_DIR = tmpDir;
  const { db, close } = await openCliDb();
  try {
    const [cy] = await db.insert(schema.schoolYears).values({ year: 2026, status: "activo" }).returning();
    const [sec] = await db
      .insert(schema.sections)
      .values({
        schoolYearId: cy.id,
        yearLevel: 1,
        divisionLetter: "A",
        divisionNumber: 1,
        shift: "MAÑANA",
      })
      .returning();
    const [sub] = await db.insert(schema.subjects).values({ name: "CIENCIAS SOCIALES", yearLevel: 1 }).returning();
    const [cs] = await db
      .insert(schema.courseSubjects)
      .values({ schoolYearId: cy.id, sectionId: sec.id, subjectId: sub.id, enabled: true })
      .returning();
    const [stu] = await db
      .insert(schema.students)
      .values({
        legajo: "G1/2026",
        legajoYear: 2026,
        legajoNumber: 1,
        lastName: "GOMEZ",
        firstName: "LUCIA",
        dni: "50123456",
      })
      .returning();
    const [u] = await db
      .insert(schema.users)
      .values({ email: "dir@abc.gob.ar", name: "Dirección", role: "conduccion", status: "activo" })
      .returning();

    const [ag] = await db
      .insert(schema.annualGrades)
      .values({
        schoolYearId: cy.id,
        courseSubjectId: cs.id,
        studentId: stu.id,
        c1Prelim: "TEA",
        c1Close: 8,
        c2Prelim: "TEA",
        c2Close: 9,
        finalGrade: "9.00",
        obsC1: "Muy buen desempeño",
        recordedBy: u.id,
      })
      .returning();
    assert.equal(ag.c1Prelim, "TEA");
    assert.equal(Number(ag.finalGrade), 9);

    const [eb] = await db
      .insert(schema.examBoards)
      .values({
        schoolYearId: cy.id,
        period: "DICIEMBRE",
        subjectId: sub.id,
        yearLevel: 1,
        examDate: "2026-12-18",
        createdBy: u.id,
      })
      .returning();
    assert.equal(eb.period, "DICIEMBRE");

    // Fase 2: Asistencia docente por horario, Proyecto de Inclusión, Actividades Docentes y AIC EES45
    const [slotAtt] = await db
      .insert(schema.teacherScheduleAttendance)
      .values({
        schoolYearId: cy.id,
        sectionId: sec.id,
        courseSubjectId: cs.id,
        date: "2026-12-18",
        shift: "MAÑANA",
        horario: "07:30 a 08:35",
        status: "ausente",
        recordedBy: u.id,
      })
      .returning();
    assert.equal(slotAtt.status, "ausente");

    const [updatedStu] = await db
      .update(schema.students)
      .set({ hasInclusionProject: true, inclusionNotes: "Configuraciones de apoyo EOE" })
      .where(eq(schema.students.id, stu.id))
      .returning();
    assert.equal(updatedStu.hasInclusionProject, true);

    const [incDoc] = await db
      .insert(schema.studentInclusionDocuments)
      .values({
        studentId: stu.id,
        title: "PPI 2026",
        filename: "ppi_2026.pdf",
        mime: "application/pdf",
        size: 1024,
        storagePath: "inclusion/ppi_2026.pdf",
        uploadedBy: u.id,
      })
      .returning();
    assert.equal(incDoc.title, "PPI 2026");

    const [act] = await db
      .insert(schema.teacherActivities)
      .values({
        schoolYearId: cy.id,
        sectionId: sec.id,
        courseSubjectId: cs.id,
        targetType: "estudiante",
        studentId: stu.id,
        teacherUserId: u.id,
        title: "Actividad Práctica N° 1",
      })
      .returning();
    assert.equal(act.targetType, "estudiante");

    const aicPublicPdf = path.join(process.cwd(), "public", "AIC_EES45.pdf");
    assert.equal(fs.existsSync(aicPublicPdf), true, "Debe existir public/AIC_EES45.pdf para descarga obligatoria de Familias");

    // Fase 3: Legajo integral docente (birthDate, canEditApp), suplencias y AIC en Normativa
    const [titular] = await db
      .insert(schema.staff)
      .values({
        lastName: "PEREZ",
        firstName: "ANA",
        dni: "28111222",
        cuil: "27-28111222-4",
        birthDate: "1982-05-14",
        email: "perez.ana@abc.gob.ar",
        phone: "1144445555",
        position: "DOCENTE",
        revista: "TITULAR",
        canEditApp: false,
      })
      .returning();
    assert.equal(titular.canEditApp, false);
    assert.equal(titular.birthDate, "1982-05-14");

    const [suplente] = await db
      .insert(schema.staff)
      .values({
        lastName: "RODRIGUEZ",
        firstName: "MARCOS",
        dni: "36999888",
        cuil: "20-36999888-9",
        birthDate: "1993-09-20",
        email: "rodriguez.marcos@abc.gob.ar",
        phone: "1166667777",
        position: "DOCENTE",
        revista: "SUPLENTE",
        canEditApp: true,
      })
      .returning();

    const [asg] = await db
      .insert(schema.teachingAssignments)
      .values({
        courseSubjectId: cs.id,
        staffId: titular.id,
        hasSubstitute: true,
        substituteStaffId: suplente.id,
        revista: "TITULAR",
        active: true,
      })
      .returning();
    assert.equal(asg.hasSubstitute, true);
    assert.equal(asg.substituteStaffId, suplente.id);

    const aicNormativaPdf = path.join(process.cwd(), "uploads", "normativa", "AIC_EES45.pdf");
    assert.equal(fs.existsSync(aicNormativaPdf), true, "Debe existir uploads/normativa/AIC_EES45.pdf en sección Normativa");
  } finally {
    await close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.PGLITE_DIR;
  }
});

test("7. Fase 4: Parser universal Matriculador (CSV y Excel .xlsx de Google Drive) y AIC EES45 en Biblioteca", async () => {
  const publicAic = path.join(process.cwd(), "public", "AIC_EES45.pdf");
  assert.equal(fs.existsSync(publicAic), true, "Debe existir public/AIC_EES45.pdf para descarga directa en Biblioteca");

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Matriculador Drive");
  ws.addRow(["Listado Matriculador 15-12-2026"]);
  ws.addRow([
    "Estudiante",
    "Año",
    "Nombre de sección",
    "Turno",
    "DNI",
    "Sexo",
    "Fecha de nacimiento",
    "Edad escolar",
    "Nacionalidad",
    "Domicilio",
    "Teléfono casa",
    "Teléfono celular",
    "Responsable 1",
    "Vinculo responsable 1",
    "Teléfono responsable 1",
    "Documento responsable 1",
    "Responsable 2",
    "Vinculo responsable 2",
    "Teléfono responsable 2",
    "Documento responsable 2",
    "Condición de inscripción",
  ]);
  ws.addRow([
    "AGUILO, CIRO DANTE",
    "1er año",
    "1",
    "MAÑANA",
    "54050576",
    "Varón",
    "2014-06-15",
    "12",
    "ARGENTINA",
    "FONROUGE N° 1058, LONGCHAMPS, ALMIRANTE BROWN",
    "42993242",
    "1158449477",
    "AGUILO, GONZALO",
    "Padre",
    "-",
    "35218526",
    "",
    "",
    "",
    "",
    "INGRESANTE AL NIVEL",
  ]);

  const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());
  const parsed = await parseMatriculadorBuffer(xlsxBuf, "Matriculador_Drive.xlsx");
  assert.equal(parsed.students.length, 1);
  assert.equal(parsed.exportDate, "15-12-2026");
  assert.equal(parsed.students[0].dni, "54050576");
  assert.equal(parsed.students[0].yearLevel, 1);
  assert.equal(parsed.students[0].divisionLetter, "A");
  assert.equal(parsed.students[0].guardians.length, 1);
});

test("8. Fase 5: Promedio exacto sin redondeo, sin compensación entre cuatrimestres, Intensificación 1C y cierre en Febrero", () => {
  const base = {
    c1Prelim: null,
    c1Close: null,
    c2Prelim: null,
    c2Intensif1c: null,
    c2Close: null,
    intensifDic: null,
    intensifFeb: null,
    obsC1: null,
    obsC2: null,
  };

  // Promedio exacto sin redondeo (7 y 8 -> 7.5, nunca 8 ni 7)
  assert.equal(exactAverageNoRounding([7, 8]), 7.5);
  assert.equal(formatExactGrade(7.5), "7.5");
  assert.equal(formatExactGrade(8), "8");

  // Sin compensación entre cuatrimestres (6 y 10 -> pasa a Diciembre)
  const noComp = computeAnnualClosure({ ...base, c1Close: 6, c2Close: 10 });
  assert.equal(noComp.stage, "PASE_DICIEMBRE");
  assert.equal(noComp.status, "pendiente");
  assert.equal(noComp.finalGrade, null);

  // Aprobación directa (7 y 8 -> 7.5 exacto)
  const direct = computeAnnualClosure({ ...base, c1Close: 7, c2Close: 8 });
  assert.equal(direct.stage, "APROBADA_CURSADA");
  assert.equal(direct.status, "acreditada");
  assert.equal(direct.finalGrade, 7.5);

  // Recuperación en Intensificación 1.° Cuatrimestre (c1=5, intensif1c="7", c2=8 -> promedio exacto 7.5)
  const rec1c = computeAnnualClosure({ ...base, c1Close: 5, c2Intensif1c: "7", c2Close: 8 });
  assert.equal(rec1c.stage, "APROBADA_INTENSIF_1C");
  assert.equal(rec1c.status, "acreditada");
  assert.equal(rec1c.finalGrade, 7.5);

  // Diciembre aprobado con 4 -> aprobada con 4
  const dicOk = computeAnnualClosure({ ...base, c1Close: 5, c2Close: 6, intensifDic: "4" });
  assert.equal(dicOk.stage, "APROBADA_DICIEMBRE");
  assert.equal(dicOk.status, "acreditada");
  assert.equal(dicOk.finalGrade, 4);

  // Diciembre desaprobado (3) y Febrero desaprobado (2) -> nota final = 2 (desaprobada / pendiente)
  const febFail = computeAnnualClosure({ ...base, c1Close: 5, c2Close: 6, intensifDic: "3", intensifFeb: "2" });
  assert.equal(febFail.stage, "DESAPROBADA_FEBRERO");
  assert.equal(febFail.status, "pendiente");
  assert.equal(febFail.finalGrade, 2);

  // Febrero aprobado con 4 -> nota final = 4 (acreditada)
  const febOk = computeAnnualClosure({ ...base, c1Close: 5, c2Close: 6, intensifDic: "3", intensifFeb: "4" });
  assert.equal(febOk.stage, "APROBADA_FEBRERO");
  assert.equal(febOk.status, "acreditada");
  assert.equal(febOk.finalGrade, 4);
});

test("9. Fase 5: Formato de código de acta [PID][Año]°[N°]/[AA] y formatos de Libro Matriz (número y letra, fecha)", () => {
  const formatCode = (pid: string, yr: number, seq: number, cycle: number) =>
    `${pid}${yr}°${seq}/${String(cycle).slice(-2)}`;
  assert.equal(formatCode("MTM", 3, 2, 2026), "MTM3°2/26");
  assert.equal(formatCode("PLG", 1, 1, 2026), "PLG1°1/26");

  assert.equal(formatLibroMatrizGrade(8), "8,00 (Ocho)");
  assert.equal(formatLibroMatrizGrade(7.5), "7,50 (Siete/50)");
  assert.equal(formatLibroMatrizGrade(10), "10,00 (Diez)");
  assert.equal(formatLibroMatrizFecha("DIC", 2026), "DIC 26");
  assert.equal(formatLibroMatrizFecha("AGO", 2025), "AGO 25");
});

test("10. Fase 5: Parser de ACCESOS_APP_ESCUELA_45 (legajos docentes y correos @abc.gob.ar)", async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("ACCESOS");
  ws.addRow(["Apellido y Nombre", "DNI", "CUIT", "Correo ABC", "Cargo", "Cursos", "Celular"]);
  ws.addRow([
    "WALTER, FERNANDA",
    "30111222",
    "27-30111222-3",
    "walter.fernanda@abc.gob.ar",
    "PRECEPTOR",
    "1° B, 2° B",
    "1155554444",
  ]);
  ws.addRow([
    "GOMEZ, LUCAS",
    "33444555",
    "20-33444555-7",
    "gomez.lucas@abc.gob.ar",
    "DOCENTE",
    "3° A",
    "1166667777",
  ]);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const parsed = await parseAccesosAppBuffer(buf, "ACCESOS_APP_ESCUELA_45.xlsx");
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].role, "preceptor");
  assert.equal(parsed.rows[0].email, "walter.fernanda@abc.gob.ar");
  assert.deepEqual(parsed.rows[0].courseLabels, ["1°B", "2°B"]);
  assert.equal(parsed.rows[1].role, "docente");
  assert.equal(parsed.rows[1].email, "gomez.lucas@abc.gob.ar");
});

test("11. Fase 6: Validación secuencial estricta de calificaciones (Preinformes -> Cuatrimestres -> Int.1C -> Dic -> Feb)", () => {
  const empty = {
    c1Prelim: null,
    c1Close: null,
    c2Prelim: null,
    c2Intensif1c: null,
    c2Close: null,
    intensifDic: null,
    intensifFeb: null,
  };

  // Sin 1° Preinforme ni 2° Preinforme: 1°C y 2°C bloqueados
  const l0 = getSequentialGradeLocks(empty);
  assert.equal(l0.c1Prelim.allowed, true);
  assert.equal(l0.c1Close.allowed, false);
  assert.equal(l0.c2Prelim.allowed, true);
  assert.equal(l0.c2Close.allowed, false);
  assert.equal(l0.c2Intensif1c.allowed, false);
  assert.equal(l0.intensifDic.allowed, false);
  assert.equal(l0.intensifFeb.allowed, false);

  // Con 1° Preinforme cargado -> habilita 1°C
  const l1 = getSequentialGradeLocks({ ...empty, c1Prelim: "TEA" });
  assert.equal(l1.c1Close.allowed, true);

  // 1°C aprobado (7) -> Intensificación 1°C bloqueada; con 2°C aprobado (8) -> Dic y Feb bloqueados
  const lApproved = getSequentialGradeLocks({
    ...empty,
    c1Prelim: "TEA",
    c1Close: 7,
    c2Prelim: "TEA",
    c2Close: 8,
  });
  assert.equal(lApproved.c2Intensif1c.allowed, false);
  assert.equal(lApproved.intensifDic.allowed, false);
  assert.equal(lApproved.intensifFeb.allowed, false);

  // 1°C desaprobado (5) -> habilita Intensificación 1°C; si 2°C=8 sin recuperar -> habilita Diciembre, bloquea Febrero
  const lNeedDic = getSequentialGradeLocks({
    ...empty,
    c1Prelim: "TED",
    c1Close: 5,
    c2Prelim: "TEA",
    c2Close: 8,
  });
  assert.equal(lNeedDic.c2Intensif1c.allowed, true);
  assert.equal(lNeedDic.intensifDic.allowed, true);
  assert.equal(lNeedDic.intensifFeb.allowed, false);

  // Diciembre aprobado (4) -> Febrero bloqueado
  const lDicPass = getSequentialGradeLocks({
    ...empty,
    c1Prelim: "TED",
    c1Close: 5,
    c2Prelim: "TEA",
    c2Close: 8,
    intensifDic: "4",
  });
  assert.equal(lDicPass.intensifFeb.allowed, false);

  // Diciembre desaprobado (3) -> Febrero habilitado
  const lDicFail = getSequentialGradeLocks({
    ...empty,
    c1Prelim: "TED",
    c1Close: 5,
    c2Prelim: "TEA",
    c2Close: 8,
    intensifDic: "3",
  });
  assert.equal(lDicFail.intensifFeb.allowed, true);
});

test("12. Fase 6: Lectura real de referencia_stitch/ACCESOS_APP_ESCUELA_45.xlsx multi-bloque", async () => {
  const realPath = path.resolve(process.cwd(), "..", "referencia_stitch", "ACCESOS_APP_ESCUELA_45.xlsx");
  assert.equal(fs.existsSync(realPath), true, "Debe existir referencia_stitch/ACCESOS_APP_ESCUELA_45.xlsx");
  const buf = fs.readFileSync(realPath);
  const parsed = await parseAccesosAppBuffer(buf, "ACCESOS_APP_ESCUELA_45.xlsx");
  assert.ok(parsed.rows.length >= 20, `Se esperaban >=20 filas, se obtuvieron ${parsed.rows.length}`);
  assert.ok(
    parsed.rows.some((r) => r.email === "joots@abc.gob.ar" && r.role === "conduccion"),
    "Debe reconocer a Secretario con correo joots@abc.gob.ar",
  );
  assert.ok(
    parsed.rows.some((r) => r.email === "dbouza@abc.gob.ar" && r.role === "docente" && r.courseLabels.includes("1°A")),
    "Debe reconocer docentes de bloque CURSO 1° A con correo @abc.gob.ar",
  );
});

test("13. Fase 7: Cierre de Registros (Escenarios A/B, tardanza=presente, EF=0,5, redondeo admin y cierre 100,00%)", () => {
  // Redondeo administrativo: >=5 arriba, <=4 abajo
  assert.equal(roundAdministrativeMean(26.6), 27);
  assert.equal(roundAdministrativeMean(26.5), 27);
  assert.equal(roundAdministrativeMean(26.48), 26);

  // Cierre exacto 100,00% en porcentajes
  const bal = computeBalancedPercentages(2, 1, 3); // 66.67% y 33.33% -> 100.00%
  assert.equal(Number((bal.pctAsistencia + bal.pctInasistencia).toFixed(2)), 100);

  // Junio 2026 tiene 22 días L-V; descontamos 2 días (feriado + lluvia) -> exactamente 20 días hábiles
  const excluded = new Map<string, string>([
    ["2026-06-15", "Feriado"],
    ["2026-06-19", "Lluvia"],
  ]);

  // 2 alumnos estables (20 días c/u = 40) + 1 alumno que ingresa el 16/06 (después del día hábil 10 -> 10 días restantes)
  const students = [
    { studentId: "s1", fullName: "ALUMNO 1", legajo: "A1/2026" },
    { studentId: "s2", fullName: "ALUMNO 2", legajo: "A2/2026" },
    { studentId: "s3", fullName: "ALUMNO 3", legajo: "A3/2026", enrolledFrom: "2026-06-16" },
  ];

  // s1: 1 ausencia (1.0) + 1 llegada tarde (0.0) + 1 ausencia EF (0.5) => 1.5 inasistencias
  const res = computeMonthlyCierreRegistros({
    year: 2026,
    month: 6,
    excludedDatesMap: excluded,
    students,
    institutionalAttendance: [
      { studentId: "s1", date: "2026-06-01", status: "ausente" },
      { studentId: "s1", date: "2026-06-02", status: "tarde" },
    ],
    efAbsences: [{ studentId: "s1", date: "2026-06-03" }],
  });

  assert.equal(res.diasHabilesMes, 20);
  assert.equal(res.hasEnrollmentMovements, true);
  assert.equal(res.asistenciaPerfecta, 50); // 20 + 20 + 10
  assert.equal(res.totalInasistencias, 1.5);
  assert.equal(res.totalAsistencias, 48.5);
  assert.equal(res.totalAsistencias + res.totalInasistencias, res.asistenciaPerfecta);
  assert.equal(Number((res.pctAsistencia + res.pctInasistencia).toFixed(2)), 100);
});

test("14. Fase 7: Orden Oficial de Asignaturas por Año (Ciclo Básico y Ciclo Superior Ciencias Sociales)", () => {
  const firstYearMixed = [
    { name: "INGLÉS" },
    { name: "MATEMÁTICA" },
    { name: "CONSTRUCCIÓN DE CIUDADANÍA" },
    { name: "PRÁCTICAS DEL LENGUAJE" },
    { name: "EDUCACIÓN FÍSICA" },
    { name: "CIENCIAS SOCIALES" },
    { name: "CIENCIAS NATURALES" },
    { name: "EDUCACIÓN ARTÍSTICA" },
  ];
  const sorted1 = sortByOfficialSubjectOrder(firstYearMixed, (s) => s.name, () => 1).map((s) => s.name);
  assert.deepEqual(sorted1, [
    "PRÁCTICAS DEL LENGUAJE",
    "MATEMÁTICA",
    "CIENCIAS SOCIALES",
    "CIENCIAS NATURALES",
    "EDUCACIÓN ARTÍSTICA",
    "EDUCACIÓN FÍSICA",
    "INGLÉS",
    "CONSTRUCCIÓN DE CIUDADANÍA",
  ]);

  const sixthYearMixed = [
    { name: "PROY. INVEST. EN CIENCIAS SOCIALES" },
    { name: "FILOSOFÍA" },
    { name: "LITERATURA" },
    { name: "MATEMÁTICA" },
  ];
  const sorted6 = sortByOfficialSubjectOrder(sixthYearMixed, (s) => s.name, () => 6).map((s) => s.name);
  assert.deepEqual(sorted6, [
    "LITERATURA",
    "MATEMÁTICA",
    "FILOSOFÍA",
    "PROY. INVEST. EN CIENCIAS SOCIALES",
  ]);
});

test("15. Fase 7: Contraturno Educación Física, texto exacto de alertas 10/20/28 y Service Worker PWA offline", () => {
  assert.equal(isEducacionFisicaSubject("EDUCACION FISICA -EFC-"), true);
  assert.equal(isEducacionFisicaSubject("MATEMATICA", "MTM"), false);
  assert.equal(
    formatAbsenceThresholdMessage("PEREZ, Juan", 10),
    "PEREZ, Juan ha alcanzado las 10 inasistencias, deberá acercarse al establecimiento a firmar el acta de notificación de inasistencias.",
  );
  assert.equal(
    formatAbsenceThresholdMessage("PEREZ, Juan", 28),
    "PEREZ, Juan ha alcanzado las 28 inasistencias, deberá acercarse al establecimiento a firmar el acta de notificación de inasistencias.",
  );
  const swPath = path.join(process.cwd(), "public", "sw.js");
  assert.equal(fs.existsSync(swPath), true, "Debe existir public/sw.js para soporte PWA Offline");
});

test("16. Res. 1650/24: Diferenciación SUSP (no computable) vs JUST (desglose mensual + regla 75% por materia >28 faltas)", () => {
  const res = computeMonthlyCierreRegistros({
    year: 2026,
    month: 6,
    excludedDatesMap: new Map<string, string>(),
    students: [{ studentId: "s1", fullName: "GOMEZ, Ana", legajo: "G1/2026" }],
    institutionalAttendance: [
      { studentId: "s1", date: "2026-06-01", status: "SUSP", justified: false }, // No computable
      { studentId: "s1", date: "2026-06-02", status: "ausente", justified: true }, // JUST (1 inasistencia justificada)
      { studentId: "s1", date: "2026-06-03", status: "ausente", justified: false }, // Injustificada (1)
    ],
  });
  // Junio 2026 tiene 22 días L-V; 1 día SUSP se excluye => 21 días computables
  assert.equal(res.asistenciaPerfecta, 21);
  assert.equal(res.totalInasistencias, 2);
  assert.equal(res.totalInasistenciasJustificadas, 1);
  assert.equal(res.totalInasistenciasInjustificadas, 1);
  assert.equal(res.totalAsistencias, 19);

  // Control del 75% por materia cuando supera 28 faltas institucionales: las faltas JUST no perjudican el porcentaje
  const r75 = computeSubjectAttendance75Rule({
    institutionalAbsences: 30,
    subjectRecords: [
      { date: "2026-06-01", status: "presente" },
      { date: "2026-06-02", status: "presente" },
      { date: "2026-06-03", status: "ausente" }, // JUST -> no perjudica
      { date: "2026-06-04", status: "ausente" }, // Injustificada
    ],
    institutionalJustifiedDates: new Set(["2026-06-03"]),
  });
  assert.equal(r75.exceeded28Institutional, true);
  assert.equal(r75.presentCount, 2);
  assert.equal(r75.justifiedCount, 1);
  assert.equal(r75.unjustifiedCount, 1);
  assert.equal(r75.subjectAttendancePct, 75);
  assert.equal(r75.meets75Rule, true);
});

test("17. Planillas de Calificaciones: Tablas Resumen Automáticas (Regla SIN EVALUAR = 0 presentes y Dictado de Clases)", () => {
  const summary = computeGradeSheetSummaryTables({
    students: [
      // Alumno 1: aprueba cursada directa (8 y 9)
      { studentId: "s1", c1Close: 8, c2Intensif1c: null, c2Close: 9, intensifDic: null, intensifFeb: null, presentCountC1: 10, presentCountC2: 12, presentCountDic: null, presentCountFeb: null },
      // Alumno 2: desaprueba 1°C (5) y 2°C (6), aprueba en Diciembre (6)
      { studentId: "s2", c1Close: 5, c2Intensif1c: null, c2Close: 6, intensifDic: "6", intensifFeb: null, presentCountC1: 8, presentCountC2: 9, presentCountDic: 2, presentCountFeb: null },
      // Alumno 3: desaprueba Diciembre (2) y desaprueba Febrero (3)
      { studentId: "s3", c1Close: 4, c2Intensif1c: null, c2Close: 5, intensifDic: "2", intensifFeb: "3", presentCountC1: 7, presentCountC2: 6, presentCountDic: 1, presentCountFeb: 1 },
      // Alumno 4: 0 presentes en 1°C y 2°C -> debe ir EXCLUSIVAMENTE a SIN EVALUAR
      { studentId: "s4", c1Close: null, c2Intensif1c: null, c2Close: null, intensifDic: null, intensifFeb: null, presentCountC1: 0, presentCountC2: 0, presentCountDic: null, presentCountFeb: null },
    ],
    teacherClassesC1: { present: 24, absent: 4 },
    teacherClassesC2: { present: 28, absent: 2 },
  });

  // Cierre vertical exacto en cada columna
  for (const col of [
    summary.trayectorias.c1,
    summary.trayectorias.c2,
    summary.trayectorias.dic,
    summary.trayectorias.febMar,
    summary.trayectorias.totales,
  ]) {
    assert.equal(col.aprobados + col.desaprobados + col.sinEvaluar, col.totalEstudiantes);
  }
  assert.equal(summary.trayectorias.totales.totalEstudiantes, 4);
  assert.equal(summary.trayectorias.totales.aprobados, 2); // s1 + s2
  assert.equal(summary.trayectorias.totales.desaprobados, 1); // s3
  assert.equal(summary.trayectorias.totales.sinEvaluar, 1); // s4

  // Tabla 2: Dictado de clases
  assert.equal(summary.dictadoClases.c1.totalClases, 28);
  assert.equal(summary.dictadoClases.c1.clasesDadas, 24);
  assert.equal(summary.dictadoClases.c2.totalClases, 30);
  assert.equal(summary.dictadoClases.c2.clasesDadas, 28);
});

test("18. Correcciones 10: Regla de Cierre de Ciclo (1°-5° >=1 aprobada promueve / 0 permanece; 6° Egresado vs Completa Carrera)", () => {
  // 1° a 5° año: con 1 materia aprobada -> promueve
  assert.deepEqual(evaluateCycleClosureRule({ yearLevel: 2, approvedInCycle: 1, totalPendingAllYears: 9 }), {
    decision: "promociona",
    studentStatus: "regular",
  });
  // 1° a 5° año: con 0 materias aprobadas -> permanece
  assert.deepEqual(evaluateCycleClosureRule({ yearLevel: 3, approvedInCycle: 0, totalPendingAllYears: 10 }), {
    decision: "permanece",
    studentStatus: "regular",
  });
  // 6° año: 0 pendientes -> Egresado
  assert.deepEqual(evaluateCycleClosureRule({ yearLevel: 6, approvedInCycle: 10, totalPendingAllYears: 0 }), {
    decision: "egresa",
    studentStatus: "egresado",
  });
  // 6° año: >=1 pendiente -> Completa Carrera (no promueve a año superior)
  assert.deepEqual(evaluateCycleClosureRule({ yearLevel: 6, approvedInCycle: 8, totalPendingAllYears: 2 }), {
    decision: "completa_carrera",
    studentStatus: "completa_carrera",
  });
});

test("19. Fase 14: Flujo lógico de Actas Volantes (Agosto -> Diciembre -> Febrero -> Final) e impacto en Libro Matriz", () => {
  // 1) Agosto aprobado (4..10) -> nota final = Agosto, bloquea Diciembre y Febrero, vuelca a Libro Matriz
  const agoOk = computeExamBoardClosure({ agostoGrade: "7", diciembreGrade: null, febreroGrade: null });
  assert.equal(agoOk.finalNumeric, 7);
  assert.equal(agoOk.finalDisplay, "7");
  assert.equal(agoOk.condition, "APROBADO");
  assert.equal(agoOk.diciembreAllowed, false);
  assert.equal(agoOk.febreroAllowed, false);
  assert.equal(agoOk.shouldSyncApprovedToLibroMatriz, true);

  // 2) Agosto desaprobado (AUS o 1..3) -> habilita Diciembre (Febrero sigue bloqueado)
  const agoAus = computeExamBoardClosure({ agostoGrade: "AUS", diciembreGrade: null, febreroGrade: null });
  assert.equal(agoAus.diciembreAllowed, true);
  assert.equal(agoAus.febreroAllowed, false);
  assert.equal(agoAus.condition, "PENDIENTE");
  assert.equal(agoAus.shouldSyncApprovedToLibroMatriz, false);

  // 3) Diciembre aprobado (4..10) -> nota final = Diciembre, bloquea Febrero, vuelca a Libro Matriz
  const dicOk = computeExamBoardClosure({ agostoGrade: "2", diciembreGrade: "6", febreroGrade: null });
  assert.equal(dicOk.finalNumeric, 6);
  assert.equal(dicOk.finalDisplay, "6");
  assert.equal(dicOk.condition, "APROBADO");
  assert.equal(dicOk.febreroAllowed, false);
  assert.equal(dicOk.shouldSyncApprovedToLibroMatriz, true);

  // 4) Diciembre desaprobado (1..3 o AUS) -> habilita Febrero; Febrero pasa a ser calificación final (aprobada, desaprobada o Ausente)
  const febOk = computeExamBoardClosure({ agostoGrade: "AUS", diciembreGrade: "3", febreroGrade: "4" });
  assert.equal(febOk.finalNumeric, 4);
  assert.equal(febOk.finalDisplay, "4");
  assert.equal(febOk.condition, "APROBADO");
  assert.equal(febOk.shouldSyncApprovedToLibroMatriz, true);

  const febDesap = computeExamBoardClosure({ agostoGrade: "2", diciembreGrade: "AUS", febreroGrade: "2" });
  assert.equal(febDesap.finalNumeric, 2);
  assert.equal(febDesap.finalDisplay, "2");
  assert.equal(febDesap.condition, "DESAPROBADO");
  assert.equal(febDesap.shouldSyncApprovedToLibroMatriz, false);

  const febAus = computeExamBoardClosure({ agostoGrade: "AUS", diciembreGrade: "AUS", febreroGrade: "Ausente" });
  assert.equal(febAus.finalNumeric, null);
  assert.equal(febAus.finalDisplay, "AUS");
  assert.equal(febAus.condition, "AUSENTE");
  assert.equal(febAus.shouldSyncApprovedToLibroMatriz, false);
});

test("20. Cartel de Bienvenida Diario (Fase 16): jerarquía 1..4 (Conducción > Cumpleaños usuario > Cumpleaños estudiante > Eventos/Tips) y RBAC", () => {
  assert.equal(extractFirstName("LÓPEZ, MARÍA ELENA"), "María");
  assert.equal(extractFirstName("maría lópez"), "María");

  // Mayo 2026: 31 es domingo, 30 sábado -> viernes 29 es el último día hábil
  assert.equal(isLastBusinessDayOfMonth("2026-05-29"), true);
  assert.equal(isLastBusinessDayOfMonth("2026-05-28"), false);
  assert.equal(isLastBusinessDayOfMonth("2026-05-28", ["2026-05-29"]), true);

  // Prioridad 2 (Cumpleaños del usuario) prevalece sobre Cumpleaños de estudiante (3) y Último día hábil (4)
  const bday = buildDailyWelcomeCard({
    role: "docente",
    todayStr: "2026-05-29",
    firstName: "María",
    birthDate: "1988-05-29",
    studentBirthdaysToday: [{ fullName: "Juan Pérez", courseLabel: "3° A" }],
  });
  assert.equal(bday.priority, 2);
  assert.equal(bday.category, "cumpleanos");
  assert.ok(bday.message.includes("María"));

  // Prioridad 4 (Último día hábil) aplica a Docente/Preceptor/Conducción, pero NO a Familias
  const lastDayTeacher = buildDailyWelcomeCard({
    role: "preceptor",
    todayStr: "2026-05-29",
    firstName: "Carlos",
  });
  assert.equal(lastDayTeacher.priority, 4);
  assert.equal(lastDayTeacher.category, "ultimo_dia_habil");

  const lastDayFamily = buildDailyWelcomeCard({
    role: "familia",
    todayStr: "2026-05-29",
    firstName: "Laura",
    randomFn: () => 0.99,
  });
  assert.equal(lastDayFamily.priority, 4);
  assert.notEqual(lastDayFamily.category, "frase_docente");
  assert.equal(lastDayFamily.category, "tip");

  // Frase alentadora docente disponible para roles institucionales
  const quoteTeacher = buildDailyWelcomeCard({
    role: "docente",
    todayStr: "2026-05-14",
    firstName: "Ana",
    randomFn: () => 0.99,
  });
  assert.equal(quoteTeacher.category, "frase_docente");
});

test("21. Fase 15: Reglas de cursada (Int.1C 7..10, Dic CI->Feb 1..10), 4 reglas EDTE y eliminación de materia duplicada 6.° Año", () => {
  const base = {
    c1Prelim: "TEP",
    c1Close: 5,
    c2Prelim: "TEA",
    c2Intensif1c: null as string | null,
    c2Close: 8,
    intensifDic: null as string | null,
    intensifFeb: null as string | null,
    obsC1: null,
    obsC2: null,
  };

  // Int. 1°C menor a 7 NO acredita la recuperación del 1.° Cuatrimestre -> pasa a Diciembre
  const int6 = computeAnnualClosure({ ...base, c2Intensif1c: "6" });
  assert.equal(int6.status, "pendiente");
  assert.equal(int6.stage, "PASE_DICIEMBRE");

  // Int. 1°C entre 7 y 10 SÍ acredita -> promedio exacto con 2.°C
  const int8 = computeAnnualClosure({ ...base, c2Intensif1c: "8" });
  assert.equal(int8.status, "acreditada");
  assert.equal(int8.finalGrade, 8);

  // Diciembre con "CI" habilita Febrero y exige nota 1..10 en Febrero
  const locksCi = getSequentialGradeLocks({ ...base, intensifDic: "CI" });
  assert.equal(locksCi.intensifFeb.allowed, true);
  const febAfterCi = computeAnnualClosure({ ...base, intensifDic: "CI", intensifFeb: "7" });
  assert.equal(febAfterCi.status, "acreditada");
  assert.equal(febAfterCi.finalGrade, 7);

  // 4 reglas obligatorias de Consola EDTE
  const over12 = validateEdteTrajectory({
    studentCurrentYearLevel: 4,
    rows: Array.from({ length: 13 }, (_, i) => ({
      subjectId: `s-${i}`,
      subjectName: `Materia ${i}`,
      yearLevel: i < 11 ? 4 : 3,
      edteState: i < 11 ? "CURSA" : "A_RECURSAR",
      owedFromPrevious: i >= 11,
    })),
  });
  assert.equal(over12.valid, false);
  assert.ok(over12.warnings.some((w) => w.includes("13/12")));

  const over4Mesas = validateEdteTrajectory({
    studentCurrentYearLevel: 4,
    rows: Array.from({ length: 5 }, (_, i) => ({
      subjectId: `m-${i}`,
      subjectName: `Adeudada ${i}`,
      yearLevel: 2,
      edteState: "A_INTENSIFICAR",
      owedFromPrevious: true,
    })),
  });
  assert.equal(over4Mesas.valid, false);
  assert.ok(over4Mesas.warnings.some((w) => w.includes("5/4")));

  const sinCursarBlocked = validateEdteTrajectory({
    studentCurrentYearLevel: 4,
    rows: [
      { subjectId: "a1", subjectName: "Historia", yearLevel: 2, edteState: "SIN_CURSAR", owedFromPrevious: true },
    ],
  });
  assert.equal(sinCursarBlocked.valid, false);
  assert.ok(sinCursarBlocked.warnings.some((w) => w.includes("más de 16 materias adeudadas")));

  const mutualExcl = validateEdteTrajectory({
    studentCurrentYearLevel: 4,
    rows: [
      { subjectId: "cur1", subjectName: "Literatura", yearLevel: 4, edteState: "A_INTENSIFICAR", owedFromPrevious: false },
    ],
  });
  assert.equal(mutualExcl.valid, false);
  assert.ok(mutualExcl.warnings.some((w) => w.includes("Exclusión mutua")));

  // 6.° Año sin duplicado "Proyectos de Investigación en Ciencias Sociales"
  const sixthSpecs = getOfficialSubjectsForYear(6);
  assert.equal(sixthSpecs.length, 10);
  assert.equal(
    sixthSpecs.some((s) => s.name === "PROYECTOS DE INVESTIGACIÓN EN CIENCIAS SOCIALES"),
    false,
  );
});

test("22. Fase 16: Carteles Diarios personalizados de Conducción, Cumpleaños de estudiantes por curso y Resumen por Período en Cierre de Registros", () => {
  // 1) Repeticiones y vigencia de carteles diarios
  assert.equal(
    matchesDailyMessageSchedule(
      { active: true, startDate: "2026-05-11", endDate: "2026-05-11", repeatMode: "unica_vez" },
      "2026-05-11",
    ),
    true,
  );
  assert.equal(
    matchesDailyMessageSchedule(
      { active: true, startDate: "2026-05-11", endDate: "2026-05-20", repeatMode: "unica_vez" },
      "2026-05-12",
    ),
    false,
  );
  // 2026-05-11 es lunes (dow=1), 2026-05-18 también es lunes
  assert.equal(
    matchesDailyMessageSchedule(
      { active: true, startDate: "2026-05-11", endDate: "2026-05-31", repeatMode: "semanal" },
      "2026-05-18",
    ),
    true,
  );
  assert.equal(
    matchesDailyMessageSchedule(
      { active: true, startDate: "2026-05-11", endDate: "2026-05-31", repeatMode: "dias_especificos", repeatWeekdays: [1, 3, 5] },
      "2026-05-13", // miércoles (dow=3)
    ),
    true,
  );

  // 2) Segmentación por destinatario (todos / roles / usuario)
  assert.equal(matchesDailyMessageRecipient({ targetType: "todos" }, "familia"), true);
  assert.equal(
    matchesDailyMessageRecipient({ targetType: "roles", targetRoles: ["docente", "preceptor"] }, "docente"),
    true,
  );
  assert.equal(
    matchesDailyMessageRecipient({ targetType: "roles", targetRoles: ["docente"] }, "familia"),
    false,
  );
  assert.equal(
    matchesDailyMessageRecipient({ targetType: "usuario", targetUserId: "u-123" }, "docente", "u-123"),
    true,
  );

  // 3) Prioridad 1 (Cartel urgente de Conducción) prevalece incluso sobre el cumpleaños del propio usuario
  const p1Urgent = buildDailyWelcomeCard({
    userId: "u-1",
    role: "docente",
    todayStr: "2026-05-11",
    firstName: "Sofía",
    birthDate: "1990-05-11",
    customMessages: [
      {
        id: "msg-1",
        title: "Jornada Institucional",
        message: "Hoy realizamos jornada pedagógica a las 13:00 hs.",
        targetType: "todos",
        isGlobalPriority: true,
        startDate: "2026-05-11",
        repeatMode: "unica_vez",
        active: true,
      },
    ],
  });
  assert.equal(p1Urgent.priority, 1);
  assert.equal(p1Urgent.category, "conduccion_urgente");

  // 4) Prioridad 3 (Cumpleaños de estudiante del curso): visible para Docente/Preceptor, oculto para Familia/EOE
  const stuBdayForTeacher = buildDailyWelcomeCard({
    role: "docente",
    todayStr: "2026-05-12",
    firstName: "Martín",
    studentBirthdaysToday: [{ fullName: "Valentina Gómez", courseLabel: "2° A" }],
  });
  assert.equal(stuBdayForTeacher.priority, 3);
  assert.equal(stuBdayForTeacher.category, "cumpleanos_estudiante");
  assert.ok(stuBdayForTeacher.message.includes("Valentina Gómez"));

  const stuBdayBlockedForFamily = buildDailyWelcomeCard({
    role: "familia",
    todayStr: "2026-05-12",
    firstName: "Laura",
    studentBirthdaysToday: [{ fullName: "Valentina Gómez", courseLabel: "2° A" }],
    randomFn: () => 0.99,
  });
  assert.notEqual(stuBdayBlockedForFamily.category, "cumpleanos_estudiante");
  assert.equal(stuBdayBlockedForFamily.priority, 4);

  // 5) Cierre de Registros — Resumen por cierre de período (Días hábiles | Presentes | Ausentes | Justificados)
  const perSummary = computePeriodAttendanceClosure({
    key: "cierre_c1",
    label: "Acumulado 1.° Cuatrimestre",
    startDate: "2026-06-01",
    endDate: "2026-06-05", // Lunes a Viernes = 5 días; descontamos 1 feriado -> 4 días hábiles
    excludedDatesMap: new Map([["2026-06-04", "Feriado"]]),
    students: [{ studentId: "st-1", fullName: "DIAZ, Lucas", legajo: "L1/26", dni: "45000111" }],
    institutionalAttendance: [
      { studentId: "st-1", date: "2026-06-01", status: "ausente", justified: true },
      { studentId: "st-1", date: "2026-06-02", status: "tarde", justified: false }, // tarde = presente
    ],
    efAbsences: [{ studentId: "st-1", date: "2026-06-03" }], // contraturno = 0.5 ausente
  });
  assert.equal(perSummary.diasHabilesPeriodo, 4);
  assert.equal(perSummary.students[0].diasHabiles, 4);
  assert.equal(perSummary.students[0].ausentes, 1.5);
  assert.equal(perSummary.students[0].justificados, 1);
  assert.equal(perSummary.students[0].presentes, 2.5);
});

test("23. Fase 17: Selector restringido de clases pasadas para Docentes e impacto estadístico de fechas de Ingreso/Salida", () => {
  // Materia que se dicta solo Lunes y Miércoles.
  // Del 2026-05-04 (Lunes) al 2026-05-15 (hoy = Viernes):
  // Lunes posibles: 2026-05-04, 2026-05-11 (feriado Día del Himno -> excluido)
  // Miércoles posibles: 2026-05-06, 2026-05-13
  // Ni hoy (2026-05-15), ni futuros (2026-05-18), ni sábados/domingos ni otros días deben aparecer.
  const validPast = getValidPastClassDatesForSubject({
    schedule: [
      { dia: "Lunes", horario: "07:30 a 09:30", turno: "MAÑANA" },
      { dia: "Miércoles", horario: "09:40 a 11:40", turno: "MAÑANA" },
    ],
    cycleStartIso: "2026-05-04",
    todayIso: "2026-05-15",
    excludedDates: new Set(["2026-05-11"]),
  });

  assert.deepEqual(
    validPast.map((v) => v.date),
    ["2026-05-13", "2026-05-06", "2026-05-04"],
  );

  // Impacto automático de fecha de salida (pase) en días hábiles y asistencia perfecta
  const cierreWithExit = computePeriodAttendanceClosure({
    key: "cierre_c1",
    label: "Cierre con Pase",
    startDate: "2026-06-01",
    endDate: "2026-06-12", // 10 días hábiles (2 semanas L-V)
    excludedDatesMap: new Map(),
    students: [
      { studentId: "st-activo", fullName: "ALUMNO ACTIVO", legajo: "A1/26" },
      { studentId: "st-pase", fullName: "ALUMNO CON PASE", legajo: "A2/26", enrolledUntil: "2026-06-05" }, // solo primera semana (5 días)
    ],
    institutionalAttendance: [],
  });
  assert.equal(cierreWithExit.diasHabilesPeriodo, 10);
  assert.equal(cierreWithExit.students[0].diasHabiles, 10);
  assert.equal(cierreWithExit.students[1].diasHabiles, 5);
  assert.equal(cierreWithExit.totals.diasHabiles, 15);
});

test("24. Fase 20: Ordenamiento de estudiantes Recursantes al final (regulares A-Z primero, recursantes A-Z últimos)", () => {
  const mixed = [
    { lastName: "ALVAREZ", firstName: "Sofía", cursadaCondition: "RECURSA" },
    { lastName: "ZAPATA", firstName: "Mateo", cursadaCondition: "CURSA" },
    { lastName: "BENITEZ", firstName: "Lucía", cursadaCondition: "CURSA POR 1RA VEZ" },
    { lastName: "CASTRO", firstName: "Diego", cursadaCondition: "RECURSA" },
    { lastName: "ACOSTA", firstName: "Valentina", cursadaCondition: "CURSA" },
    { lastName: "BENITEZ", firstName: "Alan", cursadaCondition: "RECURSA" },
  ];

  const ordered = sortSubjectRosterWithRecursantesLast(mixed);
  assert.deepEqual(
    ordered.map((x) => `${x.lastName}, ${x.firstName} [${x.cursadaCondition}]`),
    [
      "ACOSTA, Valentina [CURSA]",
      "BENITEZ, Lucía [CURSA POR 1RA VEZ]",
      "ZAPATA, Mateo [CURSA]",
      "ALVAREZ, Sofía [RECURSA]",
      "BENITEZ, Alan [RECURSA]",
      "CASTRO, Diego [RECURSA]",
    ],
  );
});

test("25. Fases 21 y 22: Temporizador de inactividad 20 min / aviso 60s y nuevas tablas Completa Carrera + Snapshots Históricos", async () => {
  const { INACTIVITY_TIMEOUT_MS, INACTIVITY_WARNING_MS } = await import(
    "../src/components/SessionInactivityGuard"
  );
  assert.equal(INACTIVITY_TIMEOUT_MS, 1_200_000, "Inactividad exacta de 20 minutos (1.200.000 ms)");
  assert.equal(INACTIVITY_WARNING_MS, 60_000, "Aviso preventivo exacto a los 60 segundos antes");

  const { db, close } = await openCliDb();
  try {
    const mccCount = await db.select().from(schema.completaCarreraRequests);
    const snapCount = await db.select().from(schema.cycleHistoricalSnapshots);
    const vcPosts = await db.select().from(schema.virtualClassroomPosts);
    const vcReads = await db.select().from(schema.virtualClassroomReads);
    assert.ok(Array.isArray(mccCount));
    assert.ok(Array.isArray(snapCount));
    assert.ok(Array.isArray(vcPosts));
    assert.ok(Array.isArray(vcReads));
  } finally {
    await close();
  }
});
