import "server-only";
import path from "node:path";
import fs from "node:fs";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { sql, type SQL } from "drizzle-orm";
import * as schema from "./schema";
import { ensurePhase21And22Schema } from "./ensure-schema";

export type DB = PgliteDatabase<typeof schema>;

type GlobalDb = { db?: DB; ready?: Promise<void> };
const g = globalThis as unknown as { __gei?: GlobalDb };
g.__gei ??= {};

const MIGRATIONS = path.join(process.cwd(), "drizzle");

async function createDb(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    // Producción: Supabase PostgreSQL (o cualquier PostgreSQL 15+).
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const client = postgres(url, { max: 10, prepare: false, ssl: url.includes("localhost") ? false : "require" });
    const db = drizzle(client, { schema });
    if (fs.existsSync(MIGRATIONS)) {
      try {
        await migrate(db, { migrationsFolder: MIGRATIONS });
      } catch (err) {
        console.warn("[db] migrate skipped/notice:", err instanceof Error ? err.message : err);
      }
    }
    await ensurePhase21And22Schema(db as unknown as DB);
    return db as unknown as DB;
  }
  // Desarrollo / instalación local: PostgreSQL embebido (PGlite) persistido fuera del árbol vigilado por Next.js/Turbopack.
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR ?? path.resolve(process.cwd(), "..", ".gei-data", "pg");
  fs.mkdirSync(dir, { recursive: true });
  const stalePid = path.join(dir, "postmaster.pid");
  if (fs.existsSync(stalePid)) {
    try {
      fs.unlinkSync(stalePid);
    } catch {
      // Si otro proceso activo lo mantiene abierto, ignorar.
    }
  }
  const client = new PGlite(dir);
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder: MIGRATIONS });
  await ensurePhase21And22Schema(db);
  return db;
}

export async function getDb(): Promise<DB> {
  if (g.__gei!.db) return g.__gei!.db;
  if (!g.__gei!.ready) {
    g.__gei!.ready = createDb().then((db) => { g.__gei!.db = db; });
  }
  await g.__gei!.ready;
  return g.__gei!.db!;
}

/** Ejecuta SQL crudo y devuelve filas, independientemente del driver. */
export async function query<T = Record<string, unknown>>(q: SQL): Promise<T[]> {
  const db = await getDb();
  const res = (await db.execute(q)) as unknown as { rows?: T[] } | T[];
  return Array.isArray(res) ? res : (res.rows ?? []);
}

export { sql, schema };
