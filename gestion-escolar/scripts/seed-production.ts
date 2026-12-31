import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { openCliDb, schema } from "./db-cli";
import { parseAccesosAppBuffer } from "../src/lib/accesos-app-parser";

const dbUrl = (process.env.DATABASE_URL ?? "").trim();
if (!dbUrl || !dbUrl.startsWith("postgres")) {
  console.error("ERROR: Definí la variable DATABASE_URL con tu cadena PostgreSQL de Supabase antes de ejecutar este script.");
  process.exit(1);
}

const tsxBin = process.platform === "win32" ? "npx.cmd" : "npx";
const runStep = (scriptRel: string, label: string) => {
  console.log(`\n▶ ${label}...`);
  execFileSync(tsxBin, ["tsx", scriptRel], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "inherit",
    shell: process.platform === "win32",
  });
};

// 1. Cargar estructura base 2026: 8 cursos, 223 estudiantes, POFA, materias, reglas 1650/24, normativa, períodos y calendario
runStep("scripts/seed.ts", "Cargando Ciclo 2026, 8 cursos, 223 estudiantes, POFA, normativa y períodos");

// 2. Importar horarios oficiales EES 45 (HORARIOS EES45.xlsx)
runStep("scripts/import-horarios.ts", "Importando horarios oficiales de los 8 cursos (HORARIOS EES45.xlsx)");

// 3. Sincronizar correos reales @abc.gob.ar, deshabilitar cuentas de prueba y garantizar Conducción (joots@abc.gob.ar)
console.log("\n▶ Ajustando cuentas de producción en Supabase...");
const { db, close } = await openCliDb();
try {
  // Asegurar joots@abc.gob.ar como Conducción activo
  await db
    .insert(schema.users)
    .values({
      email: "joots@abc.gob.ar",
      name: "Dirección / Conducción EES 45",
      role: "conduccion",
      status: "activo",
      isTest: false,
    })
    .onConflictDoUpdate({
      target: schema.users.email,
      set: { role: "conduccion", status: "activo", isTest: false },
    });

  // Suspender/limpiar cuentas de prueba (isTest = true) para que nadie ingrese con perfiles demo en producción
  const testUsers = await db.select().from(schema.users).where(eq(schema.users.isTest, true));
  for (const tu of testUsers) {
    if (tu.email === "joots@abc.gob.ar") continue;
    try {
      await db.delete(schema.users).where(eq(schema.users.id, tu.id));
    } catch {
      await db
        .update(schema.users)
        .set({ status: "suspendido" })
        .where(eq(schema.users.id, tu.id));
    }
  }
  console.log(`✓ Cuentas de prueba depuradas (${testUsers.length} cuenta(s) demo eliminadas/suspendidas).`);

  // Sincronizar correos reales @abc.gob.ar desde referencia_stitch/ACCESOS_APP_ESCUELA_45.xlsx si existe localmente
  const accesosPath = path.resolve(process.cwd(), "..", "referencia_stitch", "ACCESOS_APP_ESCUELA_45.xlsx");
  if (fs.existsSync(accesosPath)) {
    const buf = fs.readFileSync(accesosPath);
    const parsed = await parseAccesosAppBuffer(buf, "ACCESOS_APP_ESCUELA_45.xlsx");
    const staffAll = await db.select().from(schema.staff);
    let syncedEmails = 0;

    for (const row of parsed.rows) {
      const email = (row.email ?? "").trim().toLowerCase();
      if (!email || !email.endsWith("@abc.gob.ar")) continue;
      const role = row.role ?? "docente";

      const matchedStaff = staffAll.find(
        (s) =>
          (row.dni && s.dni && s.dni.replace(/\D/g, "") === row.dni.replace(/\D/g, "")) ||
          `${s.lastName} ${s.firstName}`.toLowerCase().includes(row.fullName.toLowerCase().split(",")[0].trim()),
      );

      if (matchedStaff && !matchedStaff.email) {
        await db.update(schema.staff).set({ email }).where(eq(schema.staff.id, matchedStaff.id));
      }

      const [existingUser] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
      if (!existingUser) {
        await db.insert(schema.users).values({
          email,
          name: row.fullName,
          role,
          staffId: matchedStaff?.id ?? null,
          status: "activo",
          isTest: false,
        });
        syncedEmails++;
      }
    }
    console.log(`✓ Correos reales @abc.gob.ar sincronizados desde ACCESOS_APP_ESCUELA_45.xlsx (${syncedEmails} usuarios nuevos).`);
  }

  console.log("\n✅ Supabase inicializado con el Ciclo Lectivo 2026 completo de la E.E.S. N° 45.");
} finally {
  await close();
}
