import { sql } from "drizzle-orm";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import type * as schema from "./schema";

/**
 * Garantiza de forma 100% idempotente que todas las columnas y tablas nuevas (Fases 21 y 22)
 * existan tanto en PGlite local como en Supabase PostgreSQL en producción (Vercel).
 */
export async function ensurePhase21And22Schema(db: PgliteDatabase<typeof schema>) {
  await db.execute(sql`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "student_id" uuid;`);
  await db.execute(sql`ALTER TABLE "students" ADD COLUMN IF NOT EXISTS "graduation_year" integer;`);
  await db.execute(
    sql`ALTER TABLE "students" ADD COLUMN IF NOT EXISTS "is_historical_external" boolean DEFAULT false NOT NULL;`,
  );
  await db.execute(
    sql`ALTER TABLE "exam_boards" ADD COLUMN IF NOT EXISTS "board_category" text DEFAULT 'regular' NOT NULL;`,
  );
  await db.execute(sql`ALTER TABLE "exam_boards" ADD COLUMN IF NOT EXISTS "custom_subject_name" text;`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS "completa_carrera_requests" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "request_code" text NOT NULL UNIQUE,
      "student_id" uuid NOT NULL REFERENCES "students"("id"),
      "dni" text NOT NULL,
      "full_name" text NOT NULL,
      "email" text,
      "graduation_year" integer,
      "requested_subjects" jsonb DEFAULT '[]'::jsonb NOT NULL,
      "status" text DEFAULT 'pendiente' NOT NULL,
      "source" text DEFAULT 'autogestion' NOT NULL,
      "notes" text,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );
  `);
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS "mcc_req_stu_idx" ON "completa_carrera_requests" ("student_id");`,
  );
  await db.execute(sql`CREATE INDEX IF NOT EXISTS "mcc_req_dni_idx" ON "completa_carrera_requests" ("dni");`);

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS "cycle_historical_snapshots" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "school_year_id" uuid NOT NULL REFERENCES "school_years"("id"),
      "year" integer NOT NULL UNIQUE,
      "snapshot_data" jsonb NOT NULL,
      "counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
      "edit_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
      "created_by" uuid,
      "created_by_email" text,
      "updated_by" uuid,
      "updated_by_email" text,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );
  `);
}
