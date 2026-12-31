import "server-only";
import { getDb, schema } from "@/db";
import { getOfficialSubjectsForYear, normalizeSubjectKey } from "./subject-order";
import { computeAnnualClosure, computeExamBoardClosure } from "./grade-math";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";

const INSTITUTIONAL_ROLES = new Set(["conduccion", "docente", "preceptor", "eoe"]);

export function normalizeStudentEmail(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return null;
  return s;
}

/**
 * Sincroniza el correo electrónico del estudiante en `students.email` y habilita/actualiza
 * automáticamente su cuenta de acceso con rol `estudiante` en `users` (sin pisar cuentas institucionales o familiares).
 */
export async function syncStudentEmailAndAccount(params: {
  studentId: string;
  email: string | null;
  fullName: string;
  dni: string;
}) {
  const db = await getDb();
  const cleanEmail = normalizeStudentEmail(params.email);

  await db
    .update(schema.students)
    .set({ email: cleanEmail, updatedAt: new Date() })
    .where(eq(schema.students.id, params.studentId));

  if (!cleanEmail) return { email: null, userCreatedOrUpdated: false };

  // Verificar si el correo ya pertenece a otro usuario
  const [byEmail] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, cleanEmail))
    .limit(1);

  if (byEmail) {
    if (INSTITUTIONAL_ROLES.has(byEmail.role) || byEmail.role === "familia") {
      // No pisar el rol de un docente/directivo/familia existente
      return { email: cleanEmail, userCreatedOrUpdated: false };
    }
    await db
      .update(schema.users)
      .set({
        studentId: params.studentId,
        name: params.fullName,
        role: "estudiante",
        status: "activo",
      })
      .where(eq(schema.users.id, byEmail.id));
    return { email: cleanEmail, userCreatedOrUpdated: true };
  }

  // Verificar si ya tenía cuenta previa por studentId (ej. acceso inicial por DNI)
  const [byStudent] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.studentId, params.studentId), eq(schema.users.role, "estudiante")))
    .limit(1);

  if (byStudent) {
    await db
      .update(schema.users)
      .set({
        email: cleanEmail,
        name: params.fullName,
        status: "activo",
      })
      .where(eq(schema.users.id, byStudent.id));
    return { email: cleanEmail, userCreatedOrUpdated: true };
  }

  await db.insert(schema.users).values({
    email: cleanEmail,
    name: params.fullName,
    role: "estudiante",
    studentId: params.studentId,
    status: "activo",
    isTest: false,
  });

  return { email: cleanEmail, userCreatedOrUpdated: true };
}

export interface StudentOwedSubjectItem {
  subjectId: string | null;
  subjectName: string;
  yearLevel: number;
  key: string;
}

export interface StudentCompletaCarreraBoardItem {
  boardId: string;
  entryId: string;
  actaCode: string | null;
  subjectName: string;
  yearLevel: number;
  examDate: string;
  examTime: string | null;
  tribunalNames: string[];
  condition: string;
  finalGrade: string | null;
  agostoGrade: string | null;
  diciembreGrade: string | null;
  febreroGrade: string | null;
  boardStatus: string;
  displayStatus: string;
}

/**
 * Calcula las materias adeudadas de un estudiante (consultando Libro Matriz, trayectorias, cursadas y actas)
 * y obtiene sus mesas de Completa Carrera asignadas (incluyendo egresados históricos externos).
 */
export async function getStudentCompletaCarreraOverview(studentId: string) {
  const db = await getDb();
  const [student] = await db
    .select()
    .from(schema.students)
    .where(and(eq(schema.students.id, studentId), isNull(schema.students.deletedAt)))
    .limit(1);

  if (!student) return null;

  const [
    enrRows,
    matrizRows,
    trajRows,
    annualRows,
    allSubjects,
    boardEntries,
    staffAll,
    requests,
  ] = await Promise.all([
    db
      .select({
        year: schema.schoolYears.year,
        cycleStatus: schema.schoolYears.status,
        enrStatus: schema.enrollments.status,
        outcome: schema.enrollments.outcome,
        yearLevel: schema.sections.yearLevel,
        divisionLetter: schema.sections.divisionLetter,
        shift: schema.sections.shift,
      })
      .from(schema.enrollments)
      .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.enrollments.schoolYearId))
      .innerJoin(schema.sections, eq(schema.sections.id, schema.enrollments.sectionId))
      .where(eq(schema.enrollments.studentId, studentId))
      .orderBy(desc(schema.schoolYears.year)),
    db.select().from(schema.libroMatrizEntries).where(eq(schema.libroMatrizEntries.studentId, studentId)),
    db
      .select({
        subjectId: schema.studentTrajectoryDefinitions.subjectId,
        yearLevel: schema.studentTrajectoryDefinitions.yearLevel,
        owedFromPrevious: schema.studentTrajectoryDefinitions.owedFromPrevious,
        edteState: schema.studentTrajectoryDefinitions.edteState,
        subjectName: schema.subjects.name,
      })
      .from(schema.studentTrajectoryDefinitions)
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.studentTrajectoryDefinitions.subjectId))
      .where(eq(schema.studentTrajectoryDefinitions.studentId, studentId)),
    db
      .select({
        subjectId: schema.subjects.id,
        subjectName: schema.subjects.name,
        yearLevel: schema.subjects.yearLevel,
        c1Prelim: schema.annualGrades.c1Prelim,
        c1Close: schema.annualGrades.c1Close,
        c2Prelim: schema.annualGrades.c2Prelim,
        c2Intensif1c: schema.annualGrades.c2Intensif1c,
        c2Close: schema.annualGrades.c2Close,
        intensifDic: schema.annualGrades.intensifDic,
        intensifFeb: schema.annualGrades.intensifFeb,
        finalGrade: schema.annualGrades.finalGrade,
      })
      .from(schema.annualGrades)
      .innerJoin(schema.courseSubjects, eq(schema.courseSubjects.id, schema.annualGrades.courseSubjectId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
      .where(eq(schema.annualGrades.studentId, studentId)),
    db.select().from(schema.subjects).orderBy(asc(schema.subjects.yearLevel), asc(schema.subjects.name)),
    db
      .select({
        entryId: schema.examBoardStudents.id,
        boardId: schema.examBoards.id,
        actaCode: schema.examBoards.actaCode,
        boardCategory: schema.examBoards.boardCategory,
        customSubjectName: schema.examBoards.customSubjectName,
        subjectId: schema.examBoards.subjectId,
        subjectName: schema.subjects.name,
        yearLevel: schema.examBoards.yearLevel,
        examDate: schema.examBoards.examDate,
        examTime: schema.examBoards.examTime,
        boardStatus: schema.examBoards.status,
        presidentStaffId: schema.examBoards.presidentStaffId,
        vocal1StaffId: schema.examBoards.vocal1StaffId,
        vocal2StaffId: schema.examBoards.vocal2StaffId,
        agostoGrade: schema.examBoardStudents.agostoGrade,
        diciembreGrade: schema.examBoardStudents.diciembreGrade,
        febreroGrade: schema.examBoardStudents.febreroGrade,
        finalGrade: schema.examBoardStudents.finalGrade,
        condition: schema.examBoardStudents.condition,
      })
      .from(schema.examBoardStudents)
      .innerJoin(schema.examBoards, eq(schema.examBoards.id, schema.examBoardStudents.boardId))
      .innerJoin(schema.subjects, eq(schema.subjects.id, schema.examBoards.subjectId))
      .where(eq(schema.examBoardStudents.studentId, studentId))
      .orderBy(desc(schema.examBoards.examDate)),
    db.select().from(schema.staff),
    db
      .select()
      .from(schema.completaCarreraRequests)
      .where(eq(schema.completaCarreraRequests.studentId, studentId))
      .orderBy(desc(schema.completaCarreraRequests.createdAt)),
  ]);

  const staffNameMap = new Map(staffAll.map((s) => [s.id, `${s.lastName}, ${s.firstName}`.trim()]));
  const highestYearLevel = enrRows.reduce((m, r) => Math.max(m, r.yearLevel), student.isHistoricalExternal ? 6 : 0);
  const graduationYear =
    student.graduationYear ??
    enrRows.find((r) => r.yearLevel === 6)?.year ??
    (student.exitDate ? Number(String(student.exitDate).slice(0, 4)) : null);

  // Construir mapa de materias aprobadas y adeudadas
  const approvedKeys = new Set<string>();
  const explicitOwedMap = new Map<string, StudentOwedSubjectItem>();

  const makeNormKey = (yr: number, name: string) => `${yr}::${normalizeSubjectKey(name)}`;

  const findSubjectId = (yr: number, name: string): string | null => {
    const norm = normalizeSubjectKey(name);
    const hit = allSubjects.find(
      (s) => s.yearLevel === yr && (normalizeSubjectKey(s.name) === norm || normalizeSubjectKey(s.name).includes(norm)),
    );
    return hit?.id ?? null;
  };

  for (const m of matrizRows) {
    const fg = Number(m.finalGrade);
    if (Number.isFinite(fg) && fg >= 4) {
      approvedKeys.add(makeNormKey(m.yearLevel, m.subjectName));
    }
  }

  for (const ag of annualRows) {
    const cl = computeAnnualClosure({
      c1Prelim: ag.c1Prelim,
      c1Close: ag.c1Close,
      c2Prelim: ag.c2Prelim,
      c2Intensif1c: ag.c2Intensif1c,
      c2Close: ag.c2Close,
      intensifDic: ag.intensifDic,
      intensifFeb: ag.intensifFeb,
      obsC1: null,
      obsC2: null,
    });
    const fg = ag.finalGrade != null ? Number(ag.finalGrade) : null;
    const key = makeNormKey(ag.yearLevel, ag.subjectName);
    if (cl.status === "acreditada" || (fg !== null && fg >= 4)) {
      approvedKeys.add(key);
    } else if (fg !== null && fg < 4) {
      explicitOwedMap.set(key, {
        subjectId: ag.subjectId,
        subjectName: ag.subjectName,
        yearLevel: ag.yearLevel,
        key,
      });
    } else if (cl.stage === "PASE_DICIEMBRE" || cl.stage === "PASE_FEBRERO" || cl.stage === "PENDIENTE_MESA") {
      explicitOwedMap.set(key, {
        subjectId: ag.subjectId,
        subjectName: ag.subjectName,
        yearLevel: ag.yearLevel,
        key,
      });
    }
  }

  for (const tr of trajRows) {
    const key = makeNormKey(tr.yearLevel, tr.subjectName);
    if (tr.edteState === "APROBADA") {
      approvedKeys.add(key);
    } else if (tr.owedFromPrevious || tr.edteState === "A_INTENSIFICAR" || tr.edteState === "PENDIENTE_DEFINICION") {
      explicitOwedMap.set(key, {
        subjectId: tr.subjectId,
        subjectName: tr.subjectName,
        yearLevel: tr.yearLevel,
        key,
      });
    }
  }

  for (const b of boardEntries) {
    const sName = b.customSubjectName || b.subjectName;
    const key = makeNormKey(b.yearLevel, sName);
    const cls = computeExamBoardClosure({
      agostoGrade: b.agostoGrade,
      diciembreGrade: b.diciembreGrade,
      febreroGrade: b.febreroGrade,
    });
    const fg = b.finalGrade != null ? Number(b.finalGrade) : null;
    if (cls.shouldSyncApprovedToLibroMatriz || (b.condition === "APROBADO" && fg !== null && fg >= 4)) {
      approvedKeys.add(key);
    } else {
      explicitOwedMap.set(key, {
        subjectId: b.subjectId,
        subjectName: sName,
        yearLevel: b.yearLevel,
        key,
      });
    }
  }

  // Si tiene Libro Matriz parcialmente cargado y no es histórico externo, comparar también contra el plan oficial hasta su año máximo cursado si ya está en completa_carrera
  if (!student.isHistoricalExternal && (student.status === "completa_carrera" || matrizRows.length > 0)) {
    const maxYr = Math.min(6, Math.max(highestYearLevel, 6));
    if (matrizRows.length > 0) {
      for (let yr = 1; yr <= maxYr; yr++) {
        // Solo inferir faltantes de un año en Libro Matriz si ese año tiene al menos 1 materia registrada y menos del total
        const entriesInYr = matrizRows.filter((m) => m.yearLevel === yr);
        const specs = getOfficialSubjectsForYear(yr);
        if (entriesInYr.length > 0 && entriesInYr.length < specs.length) {
          for (const sp of specs) {
            const matched = entriesInYr.some((e) => {
              const ne = normalizeSubjectKey(e.subjectName);
              return sp.aliases.some((al) => ne === al || ne.includes(al) || al.includes(ne));
            });
            if (!matched) {
              const key = makeNormKey(yr, sp.name);
              if (!approvedKeys.has(key) && !explicitOwedMap.has(key)) {
                explicitOwedMap.set(key, {
                  subjectId: findSubjectId(yr, sp.name),
                  subjectName: sp.name,
                  yearLevel: yr,
                  key,
                });
              }
            }
          }
        }
      }
    }
  }

  const owedSubjects = [...explicitOwedMap.values()]
    .filter((item) => !approvedKeys.has(item.key))
    .sort((a, b) => a.yearLevel - b.yearLevel || a.subjectName.localeCompare(b.subjectName, "es"));

  const assignedBoards: StudentCompletaCarreraBoardItem[] = boardEntries.map((b) => {
    const tribunalNames = [b.presidentStaffId, b.vocal1StaffId, b.vocal2StaffId]
      .filter((sid): sid is string => Boolean(sid))
      .map((sid) => staffNameMap.get(sid) ?? "Docente designado");

    const cls = computeExamBoardClosure({
      agostoGrade: b.agostoGrade,
      diciembreGrade: b.diciembreGrade,
      febreroGrade: b.febreroGrade,
    });
    const finalNum = b.finalGrade != null ? String(b.finalGrade) : cls.finalDisplay || null;
    let displayStatus = "Confirmada";
    if (b.condition === "APROBADO" || cls.condition === "APROBADO") {
      displayStatus = `Aprobada (Calificación final: ${finalNum})`;
    } else if (b.condition === "DESAPROBADO" || cls.condition === "DESAPROBADO") {
      displayStatus = `Desaprobada (Calificación: ${finalNum})`;
    } else if (b.condition === "AUSENTE" || cls.condition === "AUSENTE") {
      displayStatus = "Ausente";
    }

    return {
      boardId: b.boardId,
      entryId: b.entryId,
      actaCode: b.actaCode,
      subjectName: b.customSubjectName || b.subjectName,
      yearLevel: b.yearLevel,
      examDate: String(b.examDate),
      examTime: b.examTime ?? null,
      tribunalNames,
      condition: b.condition,
      finalGrade: finalNum,
      agostoGrade: b.agostoGrade,
      diciembreGrade: b.diciembreGrade,
      febreroGrade: b.febreroGrade,
      boardStatus: b.boardStatus,
      displayStatus,
    };
  });

  const isCompletaCarreraEligible =
    Boolean(student.isHistoricalExternal) ||
    student.status === "completa_carrera" ||
    (highestYearLevel === 6 && owedSubjects.length > 0 && (student.status === "egresado" || enrRows.some((e) => e.yearLevel === 6)));

  return {
    student: {
      id: student.id,
      legajo: student.legajo,
      dni: student.dni,
      lastName: student.lastName,
      firstName: student.firstName,
      fullName: `${student.lastName}, ${student.firstName}`,
      email: student.email ?? null,
      status: student.status,
      isHistoricalExternal: Boolean(student.isHistoricalExternal),
      graduationYear,
      highestYearLevel,
    },
    hasActiveRegularEnrollment: enrRows.some((e) => e.enrStatus === "activa" && e.cycleStatus === "activo"),
    isCompletaCarreraEligible,
    owedSubjects,
    assignedBoards,
    requests,
  };
}
