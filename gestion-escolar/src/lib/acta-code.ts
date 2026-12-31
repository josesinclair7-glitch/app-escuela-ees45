import { getDb, schema, type DB } from "@/db";
import { and, asc, eq, isNull } from "drizzle-orm";

/**
 * Normaliza o genera el código PID de 3 letras mayúsculas de una materia (ej. "MATEMATICA" -> "MTM").
 */
export function resolveSubjectPid(subjectCode: string | null | undefined, subjectName: string): string {
  const cleanCode = String(subjectCode ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 4);
  if (cleanCode.length >= 2) return cleanCode;

  const words = subjectName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .toUpperCase()
    .trim()
    .split(/\s+/)
    .filter((w) => !["DE", "LA", "DEL", "EN", "Y", "EL", "LOS", "LAS"].includes(w));
  if (words.length >= 3) return `${words[0][0]}${words[1][0]}${words[2][0]}`;
  if (words.length === 2) return `${words[0].slice(0, 2)}${words[1][0]}`;
  return (words[0] ?? "MAT").slice(0, 3);
}

export function formatActaCode(pid: string, yearLevel: number, seq: number, cycleYear: number): string {
  const yy = String(cycleYear).slice(-2);
  return `${pid}${yearLevel}°${seq}/${yy}`;
}

/**
 * Genera el próximo número/código identificador único de acta de mesa examinadora:
 * [Código PID de la materia][Año de la materia][Número de acta]/[Año del ciclo lectivo]
 * Ejemplo: MTM3°2/26
 */
export async function generateNextActaCode(
  dbParam: DB | null,
  params: {
    schoolYearId: string;
    cycleYear: number;
    subjectId: string;
    yearLevel: number;
  },
): Promise<{ actaSequence: number; actaCode: string }> {
  const db = dbParam ?? (await getDb());
  const [subj] = await db
    .select({ code: schema.subjects.code, name: schema.subjects.name })
    .from(schema.subjects)
    .where(eq(schema.subjects.id, params.subjectId))
    .limit(1);

  const pid = resolveSubjectPid(subj?.code, subj?.name ?? "MAT");

  const existing = await db
    .select({
      actaSequence: schema.examBoards.actaSequence,
      actaCode: schema.examBoards.actaCode,
    })
    .from(schema.examBoards)
    .where(
      and(
        eq(schema.examBoards.schoolYearId, params.schoolYearId),
        eq(schema.examBoards.subjectId, params.subjectId),
        eq(schema.examBoards.yearLevel, params.yearLevel),
      ),
    );

  let maxSeq = 0;
  for (const row of existing) {
    if (typeof row.actaSequence === "number" && row.actaSequence > maxSeq) {
      maxSeq = row.actaSequence;
    }
  }

  let nextSeq = maxSeq + 1;
  let candidate = formatActaCode(pid, params.yearLevel, nextSeq, params.cycleYear);

  while (true) {
    const clash = await db
      .select({ id: schema.examBoards.id })
      .from(schema.examBoards)
      .where(eq(schema.examBoards.actaCode, candidate))
      .limit(1);
    if (clash.length === 0) break;
    nextSeq += 1;
    candidate = formatActaCode(pid, params.yearLevel, nextSeq, params.cycleYear);
  }

  return { actaSequence: nextSeq, actaCode: candidate };
}

/**
 * Asigna códigos oficiales de acta a cualquier mesa examinadora existente que aún no tenga actaCode.
 */
export async function ensureActaCodesForExistingBoards(): Promise<number> {
  const db = await getDb();
  const missing = await db
    .select({
      id: schema.examBoards.id,
      schoolYearId: schema.examBoards.schoolYearId,
      subjectId: schema.examBoards.subjectId,
      yearLevel: schema.examBoards.yearLevel,
      year: schema.schoolYears.year,
    })
    .from(schema.examBoards)
    .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.examBoards.schoolYearId))
    .where(isNull(schema.examBoards.actaCode))
    .orderBy(asc(schema.examBoards.createdAt));

  let updated = 0;
  for (const b of missing) {
    const { actaSequence, actaCode } = await generateNextActaCode(db, {
      schoolYearId: b.schoolYearId,
      cycleYear: b.year,
      subjectId: b.subjectId,
      yearLevel: b.yearLevel,
    });
    await db
      .update(schema.examBoards)
      .set({ actaSequence, actaCode })
      .where(eq(schema.examBoards.id, b.id));
    updated++;
  }
  return updated;
}
