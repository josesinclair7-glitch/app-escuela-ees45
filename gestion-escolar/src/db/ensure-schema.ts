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

  // Fase 23: Aula Virtual por materia y curso (publicaciones, PDFs <= 5MB, Drive y lectura por usuario)
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS "virtual_classroom_posts" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "school_year_id" uuid NOT NULL REFERENCES "school_years"("id"),
      "section_id" uuid NOT NULL REFERENCES "sections"("id"),
      "course_subject_id" uuid NOT NULL REFERENCES "course_subjects"("id"),
      "author_user_id" uuid NOT NULL REFERENCES "users"("id"),
      "title" text NOT NULL,
      "body" text NOT NULL,
      "target_type" text DEFAULT 'curso' NOT NULL,
      "target_student_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
      "drive_url" text,
      "pdf_filename" text,
      "pdf_mime" text,
      "pdf_size" integer,
      "pdf_storage_path" text,
      "deleted_at" timestamp with time zone,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );
  `);
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS "vc_posts_cs_idx" ON "virtual_classroom_posts" ("course_subject_id");`,
  );
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS "vc_posts_sec_idx" ON "virtual_classroom_posts" ("section_id");`,
  );
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS "virtual_classroom_reads" (
      "post_id" uuid NOT NULL REFERENCES "virtual_classroom_posts"("id"),
      "user_id" uuid NOT NULL REFERENCES "users"("id"),
      "read_at" timestamp with time zone DEFAULT now() NOT NULL,
      PRIMARY KEY ("post_id", "user_id")
    );
  `);

  // Fase 23.3: Solicitudes de acceso para exalumnos / egresados (autorización previa de Conducción)
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS "alumni_access_requests" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "dni" text NOT NULL,
      "full_name" text NOT NULL,
      "graduation_year" integer NOT NULL,
      "email" text NOT NULL,
      "status" text DEFAULT 'pendiente' NOT NULL,
      "rejection_reason" text,
      "linked_student_id" uuid REFERENCES "students"("id"),
      "reviewed_by" uuid,
      "reviewed_at" timestamp with time zone,
      "created_at" timestamp with time zone DEFAULT now() NOT NULL,
      "updated_at" timestamp with time zone DEFAULT now() NOT NULL
    );
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS "alumni_req_dni_idx" ON "alumni_access_requests" ("dni");`);
}
