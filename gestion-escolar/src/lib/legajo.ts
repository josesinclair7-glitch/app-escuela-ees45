import "server-only";
import { getDb, schema, sql } from "@/db";
import { eq } from "drizzle-orm";

/**
 * Calcula el año de inscripción inicial según el año cursado en el ciclo lectivo de referencia:
 * 1° año en 2026 → 2026
 * 2° año en 2026 → 2025
 * 3° año en 2026 → 2024 ... etc.
 */
export function inferLegajoYear(currentYearLevel: number, cycleYear: number): number {
  const level = Math.max(1, Math.min(6, Math.trunc(currentYearLevel || 1)));
  return cycleYear - (level - 1);
}

export function normalizeInitial(lastName: string): string {
  const clean = lastName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z]/g, "")
    .toUpperCase();
  return clean[0] || "X";
}

/**
 * Genera el próximo número de legajo único para un año de inscripción dado.
 * Formato: PrimeraLetraApellido + NumeroCreciente / AñoInscripcion (ej: A1/2026).
 */
export async function generateLegajo(lastName: string, enrollmentYear: number): Promise<{
  legajo: string;
  legajoYear: number;
  legajoNumber: number;
}> {
  const db = await getDb();
  const initial = normalizeInitial(lastName);

  // Incremento atómico del contador por año
  const rows = await db
    .insert(schema.legajoCounters)
    .values({ year: enrollmentYear, lastNumber: 1 })
    .onConflictDoUpdate({
      target: schema.legajoCounters.year,
      set: { lastNumber: sql`${schema.legajoCounters.lastNumber} + 1` },
    })
    .returning();

  let num = rows[0].lastNumber;
  let candidate = `${initial}${num}/${enrollmentYear}`;

  // Garantiza unicidad ante cualquier carga manual previa
  while (true) {
    const exists = await db
      .select({ id: schema.students.id })
      .from(schema.students)
      .where(eq(schema.students.legajo, candidate))
      .limit(1);
    if (exists.length === 0) break;
    num += 1;
    candidate = `${initial}${num}/${enrollmentYear}`;
    await db
      .update(schema.legajoCounters)
      .set({ lastNumber: num })
      .where(eq(schema.legajoCounters.year, enrollmentYear));
  }

  return { legajo: candidate, legajoYear: enrollmentYear, legajoNumber: num };
}
