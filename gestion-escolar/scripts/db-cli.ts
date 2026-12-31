import path from "node:path";
import fs from "node:fs";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { sql } from "drizzle-orm";
import * as schema from "../src/db/schema";
import { ensurePhase21And22Schema } from "../src/db/ensure-schema";

export async function openCliDb(): Promise<{
  db: PgliteDatabase<typeof schema>;
  close: () => Promise<void>;
}> {
  const migrationsFolder = path.join(process.cwd(), "drizzle");
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const client = postgres(url, { max: 5, prepare: false, ssl: url.includes("localhost") ? false : "require" });
    const db = drizzle(client, { schema });
    if (fs.existsSync(migrationsFolder)) {
      try {
        await migrate(db, { migrationsFolder });
      } catch (err) {
        console.warn("[db-cli] migrate notice:", err instanceof Error ? err.message : err);
      }
    }
    await ensurePhase21And22Schema(db as unknown as PgliteDatabase<typeof schema>);
    await applyTriggers(db as unknown as PgliteDatabase<typeof schema>);
    return { db: db as unknown as PgliteDatabase<typeof schema>, close: async () => { await client.end(); } };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR ?? path.resolve(process.cwd(), "..", ".gei-data", "pg");
  fs.mkdirSync(dir, { recursive: true });
  const stalePid = path.join(dir, "postmaster.pid");
  if (fs.existsSync(stalePid)) {
    try {
      fs.unlinkSync(stalePid);
    } catch {
      // Ignorar si está bloqueado.
    }
  }
  const client = new PGlite(dir);
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder });
  await ensurePhase21And22Schema(db);
  await applyTriggers(db);
  return { db, close: async () => { await client.close(); } };
}

async function applyTriggers(db: PgliteDatabase<typeof schema>) {
  await db.execute(sql`
    CREATE OR REPLACE FUNCTION prevent_audit_modification()
    RETURNS TRIGGER AS $$
    BEGIN
      RAISE EXCEPTION 'audit_log es de solo inserción (inmutable por Ley 25.326 y trazabilidad institucional)';
    END;
    $$ LANGUAGE plpgsql;
  `);
  await db.execute(sql`DROP TRIGGER IF EXISTS trg_audit_no_update ON audit_log;`);
  await db.execute(sql`
    CREATE TRIGGER trg_audit_no_update
      BEFORE UPDATE OR DELETE ON audit_log
      FOR EACH ROW EXECUTE FUNCTION prevent_audit_modification();
  `);
}

export { schema, sql };
