import path from "node:path";
import fs from "node:fs";
import { eq } from "drizzle-orm";
import { openCliDb, schema } from "./db-cli";
import { matchSubjectKey, parseHorariosXlsx } from "../src/lib/horarios-ees45";

const HORARIOS_PATH = path.resolve(process.cwd(), "..", "referencia_stitch", "HORARIOS EES45.xlsx");
if (!fs.existsSync(HORARIOS_PATH)) {
  throw new Error(`No se encontró ${HORARIOS_PATH}`);
}

const entries = await parseHorariosXlsx(HORARIOS_PATH);
console.log(`→ HORARIOS EES45.xlsx interpretado: ${entries.length} materias con grilla horaria en los 8 cursos.`);

const { db, close } = await openCliDb();
try {
  const [cycle2026] = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.year, 2026)).limit(1);
  if (!cycle2026) throw new Error("Ciclo 2026 no encontrado");

  const rows = await db
    .select({
      assignmentId: schema.teachingAssignments.id,
      courseSubjectId: schema.courseSubjects.id,
      subjectName: schema.subjects.name,
      yearLevel: schema.sections.yearLevel,
      divisionLetter: schema.sections.divisionLetter,
    })
    .from(schema.courseSubjects)
    .innerJoin(schema.subjects, eq(schema.subjects.id, schema.courseSubjects.subjectId))
    .innerJoin(schema.sections, eq(schema.sections.id, schema.courseSubjects.sectionId))
    .leftJoin(schema.teachingAssignments, eq(schema.teachingAssignments.courseSubjectId, schema.courseSubjects.id))
    .where(eq(schema.courseSubjects.schoolYearId, cycle2026.id));

  let updated = 0;
  for (const r of rows) {
    if (!r.assignmentId) continue;
    const normDb = matchSubjectKey(r.subjectName);
    const hit = entries.find(
      (e) => e.yearLevel === r.yearLevel && e.divisionLetter === r.divisionLetter && e.normalizedKey === normDb,
    );
    if (hit) {
      await db
        .update(schema.teachingAssignments)
        .set({ schedule: hit.slots })
        .where(eq(schema.teachingAssignments.id, r.assignmentId));
      updated++;
    }
  }
  console.log(`✓ Horarios aplicados en PostgreSQL a ${updated} asignaciones docentes del ciclo 2026.`);
} finally {
  await close();
}
