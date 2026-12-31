import fs from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { openCliDb, schema, sql } from "./db-cli";
import { parsePofaBuffer } from "../src/lib/pofa-parser";
import { parseMatriculadorCsv } from "../src/lib/matriculador-parser";

const WORKSPACE_ROOT = path.resolve(process.cwd(), "..");
const POFA_PATH = path.join(WORKSPACE_ROOT, "DOCENTES Y MATERIAS", "POFA.xlsx");
const MATRICULADOR_PATH = path.join(WORKSPACE_ROOT, "DOCENTES Y MATERIAS", "Matriculador");
const NORMATIVA_DIR = path.join(WORKSPACE_ROOT, "normativa_oficial");
const UPLOADS_DIR = path.join(process.cwd(), "uploads");

const INITIAL_SECTIONS = [
  { yearLevel: 1, divisionLetter: "A", divisionNumber: 1, shift: "MAÑANA", orientation: "Ciclo Básico" },
  { yearLevel: 1, divisionLetter: "B", divisionNumber: 2, shift: "MAÑANA", orientation: "Ciclo Básico" },
  { yearLevel: 2, divisionLetter: "A", divisionNumber: 1, shift: "MAÑANA", orientation: "Ciclo Básico" },
  { yearLevel: 2, divisionLetter: "B", divisionNumber: 2, shift: "MAÑANA", orientation: "Ciclo Básico" },
  { yearLevel: 3, divisionLetter: "A", divisionNumber: 1, shift: "TARDE", orientation: "Ciclo Básico" },
  { yearLevel: 4, divisionLetter: "A", divisionNumber: 1, shift: "TARDE", orientation: "Ciencias Sociales" },
  { yearLevel: 5, divisionLetter: "A", divisionNumber: 1, shift: "TARDE", orientation: "Ciencias Sociales" },
  { yearLevel: 6, divisionLetter: "A", divisionNumber: 1, shift: "TARDE", orientation: "Ciencias Sociales" },
];

const VERIFIED_RULES = [
  {
    code: "ASIST_TOPE_INSTITUCIONAL",
    name: "Límite anual de inasistencias institucionales y cómputo",
    description: "Tope de 28 inasistencias institucionales por ciclo lectivo. 1 falta por turno único, 0.5 por turno con contraturno/doble turno, 0.25 por llegada tarde hasta 20 min.",
    category: "asistencia",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 4, Incisos 7, 8, 9 y 10",
    validFrom: "2024-06-25",
    status: "vigente",
    value: { maxInstitutionalAbsences: 28, singleShiftWeight: 1, doubleOrContraShiftWeight: 0.5, lateArrivalUpToMinutes: 20, lateArrivalWeight: 0.25 },
    verifiedSource: "normativa_oficial/Anexo_4.pdf",
  },
  {
    code: "ASIST_PORCENTAJE_MATERIA",
    name: "Asistencia mínima por materia al superar el tope institucional",
    description: "Al exceder las 28 inasistencias institucionales, se evalúa el 75% de asistencia sobre las clases efectivamente dictadas por materia; si no lo alcanza, participa de intensificación.",
    category: "asistencia",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 4, Inciso 11",
    validFrom: "2024-06-25",
    status: "vigente",
    value: { minAttendancePercentBySubject: 75, triggerOnInstitutionalExceeded: true },
    verifiedSource: "normativa_oficial/Anexo_4.pdf",
  },
  {
    code: "ASIST_ALERTA_CONSECUTIVAS",
    name: "Alerta automática por inasistencias consecutivas",
    description: "Ante 3 o más inasistencias consecutivas, Conducción, Preceptoría y EOE se comunican con responsables y labran acta en el legajo.",
    category: "alertas",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 4, Inciso 23",
    validFrom: "2024-06-25",
    status: "vigente",
    value: { consecutiveAbsencesThreshold: 3, notifyRoles: ["eoe", "preceptor", "conduccion"] },
    verifiedSource: "normativa_oficial/Anexo_4.pdf",
  },
  {
    code: "ASIST_UMBRALES_CITACION",
    name: "Umbrales de inasistencias acumuladas y Plan de Continuidad",
    description: "10 faltas: reunión con responsables. 20 faltas: segunda citación. 28 faltas: reunión Conducción + EOE + responsables y Plan de Continuidad Pedagógica Personalizado.",
    category: "alertas",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 4, Incisos 24, 25, 26 y 27",
    validFrom: "2024-06-25",
    status: "vigente",
    value: { firstWarningAt: 10, secondWarningAt: 20, criticalLimitAt: 28, repeatedAbsenceMonthlyThreshold: 5 },
    verifiedSource: "normativa_oficial/Anexo_4.pdf",
  },
  {
    code: "EVAL_VALORACIONES_PRELIMINARES",
    name: "Valoraciones preliminares cuatrimestrales (TEA / TEP / TED)",
    description: "A mediados de cada cuatrimestre (mayo y octubre) se comunican avances mediante TEA, TEP y TED.",
    category: "evaluacion",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 5, Inciso 2",
    validFrom: "2024-06-25",
    status: "vigente",
    value: { categories: ["TEA", "TEP", "TED"], months: [5, 10] },
    verifiedSource: "normativa_oficial/Anexo_5.pdf",
  },
  {
    code: "EVAL_CUATRIMESTRES_ESCALA",
    name: "Escala numérica cuatrimestral y aprobación de cursada",
    description: "Escala entera de 1 a 10 por cuatrimestre. Aprobación de 7 a 10. Si ambos cuatrimestres ≥ 7, calificación final = promedio.",
    category: "evaluacion",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 5, Incisos 3, 4 y 8",
    validFrom: "2024-06-25",
    status: "vigente",
    value: { minGrade: 1, maxGrade: 10, passingTermGrade: 7, integerOnly: true },
    verifiedSource: "normativa_oficial/Anexo_5.pdf",
  },
  {
    code: "EVAL_INTENSIFICACION",
    name: "Períodos de intensificación y acreditación",
    description: "Instancias en 2° cuatrimestre, diciembre y febrero/marzo. Aprobación de 4 a 10. De no aprobar: 'Continúa intensificando'.",
    category: "evaluacion",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 5, Incisos 5, 6, 8, 9 y 34",
    validFrom: "2024-06-25",
    status: "vigente",
    value: { minPassingIntensificationGrade: 4, maxGrade: 10, notPassedLabel: "Continúa intensificando" },
    verifiedSource: "normativa_oficial/Anexo_5.pdf",
  },
  {
    code: "EVAL_PENDIENTES_EDTE",
    name: "Tope de 4 materias pendientes e intervención del EDTE",
    description: "Las materias aprobadas no se recursan. Hasta 4 pendientes intensifican; con 5+ interviene el EDTE (4 intensifican, restantes recursan). Tope 12 materias por año.",
    category: "promocion",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 5, Incisos 1, 12, 13, 14 y 17",
    validFrom: "2024-06-25",
    status: "vigente",
    value: { maxPendingToIntensify: 4, edteInterventionFromPending: 5, maxTotalSubjectsPerYear: 12 },
    verifiedSource: "normativa_oficial/Anexo_5.pdf",
  },
  {
    code: "EVAL_MODELOS_INTENSIFICACION",
    name: "Combinación institucional de Modelos de Intensificación",
    description: "Combinación adoptada (A: M1+M2, B: M1+M3, C: M1+M2+M3, D: M1+M4), vigente por mínimo 3 ciclos lectivos.",
    category: "evaluacion",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 5, Incisos 26 a 36",
    validFrom: "2024-06-25",
    status: "vigente",
    value: { combination: "A", models: ["Modelo 1", "Modelo 2"], minDurationYears: 3 },
    verifiedSource: "normativa_oficial/Anexo_5.pdf",
  },
  {
    code: "EVAL_EGRESO_COMISIONES",
    name: "Comisiones Evaluadoras para completar el Nivel (6° año)",
    description: "Estudiantes de 6° con pendientes intensifican diciembre y febrero/marzo, y luego rinden en Comisiones Evaluadoras desde abril (aprobación 4 a 10).",
    category: "promocion",
    normReference: "Resolución Conjunta 1650/24 (DGCyE PBA)",
    article: "Anexo 5, Incisos 16 y 21",
    validFrom: "2024-06-25",
    status: "vigente",
    value: { minPassingCommissionGrade: 4, maxGrade: 10, commissionsStartMonth: 4 },
    verifiedSource: "normativa_oficial/Anexo_5.pdf",
  },
];

function normalizeInitial(lastName: string): string {
  const clean = lastName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z]/g, "").toUpperCase();
  return clean[0] || "X";
}

const { db, close } = await openCliDb();

try {
  console.log("→ Inicializando institución E.E.S. N° 45 (0004MS0045)...");

  // 1. Configuración institucional
  const defaultSettings: Record<string, unknown> = {
    institution: {
      name: "E.E.S. N° 45",
      fullName: "Escuela de Educación Secundaria N° 45",
      cue: "0004MS0045",
      district: "Almirante Brown",
      locality: "Longchamps",
      province: "Provincia de Buenos Aires",
      orientation: "Ciencias Sociales",
      emailDomain: "@abc.gob.ar",
      systemName: "GESTIÓN ESCOLAR INTEGRAL",
    },
    activeCycleYear: 2026,
  };

  for (const [key, value] of Object.entries(defaultSettings)) {
    await db
      .insert(schema.settings)
      .values({ key, value })
      .onConflictDoNothing({ target: schema.settings.key });
  }

  // 2. Ciclo lectivo 2026 (activo)
  let [cycle2026] = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.year, 2026)).limit(1);
  if (!cycle2026) {
    [cycle2026] = await db
      .insert(schema.schoolYears)
      .values({
        year: 2026,
        status: "activo",
        startDate: "2026-03-02",
        endDate: "2026-12-18",
        notes: "Ciclo Lectivo 2026 — Régimen Académico Res. Conj. 1650/24",
      })
      .returning();
  }

  // 3. 8 secciones iniciales
  const sectionMap = new Map<string, string>();
  for (const s of INITIAL_SECTIONS) {
    const key = `${s.yearLevel}-${s.divisionLetter}`;
    const existing = await db
      .select()
      .from(schema.sections)
      .where(
        and(
          eq(schema.sections.schoolYearId, cycle2026.id),
          eq(schema.sections.yearLevel, s.yearLevel),
          eq(schema.sections.divisionLetter, s.divisionLetter),
        ),
      )
      .limit(1);
    if (existing.length) {
      sectionMap.set(key, existing[0].id);
    } else {
      const [ins] = await db
        .insert(schema.sections)
        .values({ schoolYearId: cycle2026.id, ...s })
        .returning();
      sectionMap.set(key, ins.id);
    }
  }
  console.log(`✓ ${sectionMap.size} secciones listas para el ciclo 2026.`);

  // 4. Reglas normativas 1650/24 verificadas
  for (const r of VERIFIED_RULES) {
    await db
      .insert(schema.academicRules)
      .values({
        ...r,
        schoolYear: 2026,
        version: 1,
      })
      .onConflictDoNothing();
  }
  console.log(`✓ ${VERIFIED_RULES.length} reglas normativas Res. 1650/24 cargadas.`);

  // 5. Plan de Estudios (Ciclo Básico + Orientación Ciencias Sociales)
  let [plan] = await db.select().from(schema.studyPlans).where(eq(schema.studyPlans.orientation, "Ciencias Sociales")).limit(1);
  if (!plan) {
    [plan] = await db
      .insert(schema.studyPlans)
      .values({
        name: "Diseño Curricular Educación Secundaria — Orientación Ciencias Sociales (PBA)",
        orientation: "Ciencias Sociales",
        normReference: "Ley Provincial 13.688 / Res. Conjunta 1650/24 / Diseños Curriculares DGCyE",
        validFromYear: 2024,
        status: "vigente",
      })
      .returning();
  }

  // 6. Importar POFA.xlsx real
  let firstTeacherStaffId: string | null = null;
  let firstPreceptorStaffId: string | null = null;
  let directorStaffId: string | null = null;

  if (fs.existsSync(POFA_PATH)) {
    const buf = fs.readFileSync(POFA_PATH);
    const parsed = await parsePofaBuffer(buf, "POFA.xlsx");
    console.log(`→ POFA.xlsx interpretada: ${parsed.cargos.length} cargos base, ${parsed.docentes.length} asignaciones docentes.`);

    const staffByKey = new Map<string, string>();
    const existingStaff = await db.select().from(schema.staff);
    for (const st of existingStaff) {
      if (st.cuil) staffByKey.set(`cuil:${st.cuil}`, st.id);
      staffByKey.set(`name:${st.lastName.toUpperCase()}|${st.firstName.toUpperCase()}`, st.id);
    }

    async function upsertStaff(row: (typeof parsed.cargos)[number]) {
      const kCuil = row.cuil ? `cuil:${row.cuil}` : null;
      const kName = `name:${row.lastName.toUpperCase()}|${row.firstName.toUpperCase()}`;
      const found = (kCuil && staffByKey.get(kCuil)) || staffByKey.get(kName);
      if (found) return found;
      const [ins] = await db
        .insert(schema.staff)
        .values({
          lastName: row.lastName,
          firstName: row.firstName,
          dni: row.dni,
          cuil: row.cuil,
          position: row.position,
          revista: row.revista,
          source: "POFA",
        })
        .returning();
      if (kCuil) staffByKey.set(kCuil, ins.id);
      staffByKey.set(kName, ins.id);
      return ins.id;
    }

    for (const c of parsed.cargos) {
      const sid = await upsertStaff(c);
      if (c.position.toUpperCase().includes("DIRECTOR") && !directorStaffId) directorStaffId = sid;
      if (c.position.toUpperCase().startsWith("PR ") && !firstPreceptorStaffId) firstPreceptorStaffId = sid;
    }

    let createdAssignments = 0;
    for (const d of parsed.docentes) {
      if (!d.yearLevel || !d.divisionLetter || !d.subjectName) continue;
      const secId = sectionMap.get(`${d.yearLevel}-${d.divisionLetter}`);
      if (!secId) continue;

      const sid = await upsertStaff(d);
      if (!firstTeacherStaffId && d.lastName.toUpperCase().includes("GRANELLA")) firstTeacherStaffId = sid;
      if (!firstTeacherStaffId) firstTeacherStaffId = sid;

      // Subject
      const subjExisting = await db
        .select()
        .from(schema.subjects)
        .where(
          and(
            eq(schema.subjects.planId, plan.id),
            eq(schema.subjects.yearLevel, d.yearLevel),
            eq(schema.subjects.name, d.subjectName),
          ),
        )
        .limit(1);
      let subjectId: string;
      if (subjExisting.length) {
        subjectId = subjExisting[0].id;
      } else {
        const [insSubj] = await db
          .insert(schema.subjects)
          .values({
            planId: plan.id,
            name: d.subjectName,
            code: d.subjectCode ?? null,
            yearLevel: d.yearLevel,
            formation: d.yearLevel <= 3 ? "Ciclo Básico" : "Orientación Ciencias Sociales",
            weeklyModules: d.modules ?? null,
            status: "confirmada",
            source: "POFA",
          })
          .returning();
        subjectId = insSubj.id;
      }

      // CourseSubject
      const csExisting = await db
        .select()
        .from(schema.courseSubjects)
        .where(and(eq(schema.courseSubjects.sectionId, secId), eq(schema.courseSubjects.subjectId, subjectId)))
        .limit(1);
      let csId: string;
      if (csExisting.length) {
        csId = csExisting[0].id;
      } else {
        const [insCs] = await db
          .insert(schema.courseSubjects)
          .values({
            schoolYearId: cycle2026.id,
            sectionId: secId,
            subjectId,
            weeklyModules: d.modules ?? null,
            enabled: true,
          })
          .returning();
        csId = insCs.id;
      }

      // TeachingAssignment
      const taExisting = await db
        .select()
        .from(schema.teachingAssignments)
        .where(
          and(
            eq(schema.teachingAssignments.courseSubjectId, csId),
            eq(schema.teachingAssignments.staffId, sid),
          ),
        )
        .limit(1);
      if (!taExisting.length) {
        await db.insert(schema.teachingAssignments).values({
          courseSubjectId: csId,
          staffId: sid,
          revista: d.revista,
          modules: d.modules ?? null,
          schedule: d.schedule ?? [],
          cupof: d.cupof,
          source: "POFA",
          active: true,
        });
        createdAssignments++;
      }
    }
    console.log(`✓ POFA cargada: ${staffByKey.size} registros indexados, ${createdAssignments} nuevas asignaciones.`);
  }

  // 7. Importar Matriculador real (223 estudiantes)
  let firstStudentIds: string[] = [];
  if (fs.existsSync(MATRICULADOR_PATH)) {
    const csv = fs.readFileSync(MATRICULADOR_PATH, "utf8");
    const parsed = parseMatriculadorCsv(csv);
    console.log(`→ Matriculador interpretado (${parsed.exportDate ?? "sin fecha"}): ${parsed.students.length} estudiantes.`);

    let insertedCount = 0;
    for (const s of parsed.students) {
      const secId = sectionMap.get(`${s.yearLevel}-${s.divisionLetter}`);
      if (!secId) continue;

      const existing = await db.select().from(schema.students).where(eq(schema.students.dni, s.dni)).limit(1);
      let studentId: string;

      if (existing.length) {
        studentId = existing[0].id;
      } else {
        // Año de inscripción: 1°→2026, 2°→2025, 3°→2024, 4°→2023, 5°→2022, 6°→2021
        const enrollmentYear = 2026 - (s.yearLevel - 1);
        const counterRows = await db
          .insert(schema.legajoCounters)
          .values({ year: enrollmentYear, lastNumber: 1 })
          .onConflictDoUpdate({
            target: schema.legajoCounters.year,
            set: { lastNumber: sql`${schema.legajoCounters.lastNumber} + 1` },
          })
          .returning();
        const num = counterRows[0].lastNumber;
        const legajo = `${normalizeInitial(s.lastName)}${num}/${enrollmentYear}`;

        const [insStu] = await db
          .insert(schema.students)
          .values({
            legajo,
            legajoYear: enrollmentYear,
            legajoNumber: num,
            lastName: s.lastName,
            firstName: s.firstName,
            dni: s.dni,
            sex: s.sex,
            birthDate: s.birthDate,
            nationality: s.nationality,
            address: s.address,
            locality: s.locality,
            phone: s.phone,
            mobile: s.mobile,
            entryDate: `${enrollmentYear}-03-01`,
            status: "regular",
            source: "Matriculador",
          })
          .returning();
        studentId = insStu.id;
        insertedCount++;

        // Inscripción en 2026
        await db.insert(schema.enrollments).values({
          studentId,
          schoolYearId: cycle2026.id,
          sectionId: secId,
          status: "activa",
          condition: s.condition,
          startDate: "2026-03-02",
        });

        await db.insert(schema.enrollmentMovements).values({
          studentId,
          schoolYearId: cycle2026.id,
          type: "inscripcion",
          toSectionId: secId,
          date: "2026-03-02",
          reason: s.condition ?? "Importación oficial Matriculador 0004MS0045",
        });

        // Responsables familiares
        for (const g of s.guardians) {
          const [insG] = await db
            .insert(schema.guardians)
            .values({
              lastName: g.lastName,
              firstName: g.firstName,
              dni: g.dni,
              phone: g.phone,
              address: s.address,
            })
            .returning();
          await db.insert(schema.studentGuardians).values({
            studentId,
            guardianId: insG.id,
            relationship: g.relationship,
            isPrimary: g.isPrimary,
            authorizedPickup: g.isPrimary,
            emergencyContact: true,
          });
        }
      }
      if (firstStudentIds.length < 2) firstStudentIds.push(studentId);
    }
    console.log(`✓ Matriculador cargado: ${insertedCount} estudiantes nuevos insertados.`);
  }

  // 8. Períodos de evaluación 2026 (Res. 1650/24)
  const existingPeriods = await db
    .select()
    .from(schema.evaluationPeriods)
    .where(eq(schema.evaluationPeriods.schoolYearId, cycle2026.id));
  if (!existingPeriods.length) {
    await db.insert(schema.evaluationPeriods).values([
      {
        schoolYearId: cycle2026.id,
        name: "1° Valoración Preliminar (Mayo)",
        kind: "valoracion_preliminar",
        gradeType: "conceptual",
        startDate: "2026-05-04",
        endDate: "2026-05-22",
        status: "cerrado",
        allSubjects: true,
        sortOrder: 1,
        ruleCode: "EVAL_VALORACIONES_PRELIMINARES",
      },
      {
        schoolYearId: cycle2026.id,
        name: "1° Cuatrimestre",
        kind: "cuatrimestre",
        gradeType: "numerica",
        startDate: "2026-07-01",
        endDate: "2026-07-17",
        status: "cerrado",
        allSubjects: true,
        sortOrder: 2,
        ruleCode: "EVAL_CUATRIMESTRES_ESCALA",
      },
      {
        schoolYearId: cycle2026.id,
        name: "2° Valoración Preliminar (Octubre)",
        kind: "valoracion_preliminar",
        gradeType: "conceptual",
        startDate: "2026-10-05",
        endDate: "2026-10-23",
        status: "cerrado",
        allSubjects: true,
        sortOrder: 3,
        ruleCode: "EVAL_VALORACIONES_PRELIMINARES",
      },
      {
        schoolYearId: cycle2026.id,
        name: "2° Cuatrimestre",
        kind: "cuatrimestre",
        gradeType: "numerica",
        startDate: "2026-11-16",
        endDate: "2026-12-11",
        status: "abierto",
        allSubjects: true,
        sortOrder: 4,
        ruleCode: "EVAL_CUATRIMESTRES_ESCALA",
      },
      {
        schoolYearId: cycle2026.id,
        name: "Intensificación Diciembre 2026",
        kind: "intensificacion",
        gradeType: "numerica",
        startDate: "2026-12-09",
        endDate: "2026-12-23",
        status: "abierto",
        allSubjects: true,
        sortOrder: 5,
        ruleCode: "EVAL_INTENSIFICACION",
      },
      {
        schoolYearId: cycle2026.id,
        name: "Intensificación Febrero/Marzo",
        kind: "intensificacion",
        gradeType: "numerica",
        startDate: "2027-02-15",
        endDate: "2027-02-26",
        status: "programado",
        allSubjects: true,
        sortOrder: 6,
        ruleCode: "EVAL_INTENSIFICACION",
      },
    ]);
    console.log("✓ Períodos de evaluación 2026 creados.");
  }

  // 9. Usuarios de prueba claramente identificados (isTest: true) — 1 por cada perfil
  const testAccounts = [
    {
      email: "conduccion.ees45@abc.gob.ar",
      name: "GIMENEZ FOTH, Cecilia (Conducción - Prueba)",
      role: "conduccion",
      staffId: directorStaffId,
    },
    {
      email: "docente.ees45@abc.gob.ar",
      name: "GRANELLA, Silvina (Docente - Prueba)",
      role: "docente",
      staffId: firstTeacherStaffId,
    },
    {
      email: "preceptor.ees45@abc.gob.ar",
      name: "WALTER, Fernanda (Preceptora - Prueba)",
      role: "preceptor",
      staffId: firstPreceptorStaffId,
    },
    {
      email: "eoe.ees45@abc.gob.ar",
      name: "Equipo de Orientación Escolar (EOE - Prueba)",
      role: "eoe",
      staffId: null,
    },
    {
      email: "familia.prueba@gmail.com",
      name: "Responsable Familiar (Familia - Prueba)",
      role: "familia",
      staffId: null,
    },
  ];

  let adminUserId = "";
  for (const acc of testAccounts) {
    const ex = await db.select().from(schema.users).where(eq(schema.users.email, acc.email)).limit(1);
    let uid: string;
    if (ex.length) {
      uid = ex[0].id;
    } else {
      const [u] = await db
        .insert(schema.users)
        .values({
          email: acc.email,
          name: acc.name,
          role: acc.role,
          status: "activo",
          staffId: acc.staffId,
          isTest: true,
        })
        .returning();
      uid = u.id;
    }
    if (acc.role === "conduccion") adminUserId = uid;

    // Preceptor asignado a las 4 secciones de Turno Mañana (1° A, 1° B, 2° A, 2° B)
    if (acc.role === "preceptor") {
      for (const k of ["1-A", "1-B", "2-A", "2-B"]) {
        const sid = sectionMap.get(k);
        if (sid) {
          await db
            .insert(schema.userSections)
            .values({ userId: uid, sectionId: sid })
            .onConflictDoNothing();
        }
      }
    }

    // Familia vinculada a los 2 primeros estudiantes reales (múltiples estudiantes por cuenta familiar)
    if (acc.role === "familia") {
      for (const stId of firstStudentIds) {
        await db
          .insert(schema.familyLinks)
          .values({
            userId: uid,
            studentId: stId,
            status: "aprobado",
            approvedBy: adminUserId || uid,
            approvedAt: new Date(),
          })
          .onConflictDoNothing();
      }
    }
  }
  console.log("✓ Cuentas de prueba (isTest: true) listas para los 5 perfiles.");

  // 10. Cargar los PDFs oficiales de la Res. Conjunta 1650/24 en la sección NORMATIVA
  if (fs.existsSync(NORMATIVA_DIR) && adminUserId) {
    const destDir = path.join(UPLOADS_DIR, "normativa");
    fs.mkdirSync(destDir, { recursive: true });
    const normFiles: { file: string; title: string; category: string }[] = [
      { file: "Res1650-24_texto.pdf", title: "Resolución Conjunta 1650/24 — Texto Completo (DGCyE PBA)", category: "Régimen Académico" },
      { file: "Anexo_1.pdf", title: "Res. 1650/24 — Anexo 1: Principios y Definiciones Generales", category: "Régimen Académico" },
      { file: "Anexo_2.pdf", title: "Res. 1650/24 — Anexo 2: Organización Pedagógica Institucional", category: "Régimen Académico" },
      { file: "Anexo_3.pdf", title: "Res. 1650/24 — Anexo 3: Ingreso y Matriculación", category: "Régimen Académico" },
      { file: "Anexo_4.pdf", title: "Res. 1650/24 — Anexo 4: Asistencia", category: "Régimen Académico" },
      { file: "Anexo_5.pdf", title: "Res. 1650/24 — Anexo 5: Evaluación y Acreditación", category: "Régimen Académico" },
      { file: "Anexo_6.pdf", title: "Res. 1650/24 — Anexo 6: Convivencia Escolar", category: "Régimen Académico" },
      { file: "Anexo_7.pdf", title: "Res. 1650/24 — Anexo 7: Educación Secundaria Especializada en Arte", category: "Resoluciones" },
      { file: "Anexo_8.pdf", title: "Res. 1650/24 — Anexo 8: Educación Secundaria Técnica y Agraria", category: "Resoluciones" },
    ];
    for (const nf of normFiles) {
      const src = path.join(NORMATIVA_DIR, nf.file);
      if (!fs.existsSync(src)) continue;
      const ex = await db
        .select()
        .from(schema.documents)
        .where(and(eq(schema.documents.area, "normativa"), eq(schema.documents.filename, nf.file)))
        .limit(1);
      if (ex.length) continue;
      const dst = path.join(destDir, nf.file);
      fs.copyFileSync(src, dst);
      const st = fs.statSync(dst);
      await db.insert(schema.documents).values({
        area: "normativa",
        category: nf.category,
        title: nf.title,
        description: "Documento oficial descargado de SINDMA (normas.gba.gob.ar)",
        filename: nf.file,
        mime: "application/pdf",
        size: st.size,
        storagePath: `normativa/${nf.file}`,
        uploadedBy: adminUserId,
      });
    }
    console.log("✓ PDFs oficiales de la Resolución Conjunta 1650/24 cargados en Normativa.");
  }

  // 11. Eventos base del Calendario Escolar 2026
  const existingEvents = await db
    .select()
    .from(schema.calendarEvents)
    .where(eq(schema.calendarEvents.schoolYearId, cycle2026.id));
  if (!existingEvents.length) {
    await db.insert(schema.calendarEvents).values([
      {
        schoolYearId: cycle2026.id,
        title: "Inicio del Ciclo Lectivo 2026",
        type: "ciclo_lectivo",
        startDate: "2026-03-02",
        visibleToFamilies: true,
        source: "oficial",
        sourceReference: "Calendario Escolar DGCyE PBA 2026",
        createdBy: adminUserId || null,
      },
      {
        schoolYearId: cycle2026.id,
        title: "1° Valoración Preliminar (TEA / TEP / TED)",
        type: "evaluacion",
        startDate: "2026-05-04",
        endDate: "2026-05-22",
        visibleToFamilies: true,
        source: "oficial",
        sourceReference: "Res. Conjunta 1650/24 — Anexo 5, Inc. 2",
        createdBy: adminUserId || null,
      },
      {
        schoolYearId: cycle2026.id,
        title: "Receso Invernal",
        type: "receso",
        startDate: "2026-07-20",
        endDate: "2026-07-31",
        visibleToFamilies: true,
        source: "oficial",
        sourceReference: "Calendario Escolar DGCyE PBA 2026",
        createdBy: adminUserId || null,
      },
      {
        schoolYearId: cycle2026.id,
        title: "2° Valoración Preliminar (TEA / TEP / TED)",
        type: "evaluacion",
        startDate: "2026-10-05",
        endDate: "2026-10-23",
        visibleToFamilies: true,
        source: "oficial",
        sourceReference: "Res. Conjunta 1650/24 — Anexo 5, Inc. 2",
        createdBy: adminUserId || null,
      },
      {
        schoolYearId: cycle2026.id,
        title: "Período de Intensificación — Diciembre",
        type: "intensificacion",
        startDate: "2026-12-09",
        endDate: "2026-12-23",
        visibleToFamilies: true,
        source: "oficial",
        sourceReference: "Res. Conjunta 1650/24 — Anexo 5",
        createdBy: adminUserId || null,
      },
      {
        schoolYearId: cycle2026.id,
        title: "Finalización del Ciclo Lectivo 2026",
        type: "ciclo_lectivo",
        startDate: "2026-12-18",
        visibleToFamilies: true,
        source: "oficial",
        sourceReference: "Calendario Escolar DGCyE PBA 2026",
        createdBy: adminUserId || null,
      },
    ]);
    console.log("✓ Calendario Escolar 2026 inicializado.");
  }

  console.log("\n✅ Seed completo de GESTIÓN ESCOLAR INTEGRAL — E.E.S. N° 45.");
} finally {
  await close();
}
