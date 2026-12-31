CREATE TABLE "libro_matriz_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"subject_id" uuid,
	"year_level" integer NOT NULL,
	"subject_name" text NOT NULL,
	"final_grade" numeric(4, 2) NOT NULL,
	"condition" text DEFAULT 'Regular' NOT NULL,
	"acta_code" text,
	"approval_month" text NOT NULL,
	"approval_year" integer NOT NULL,
	"establishment" text DEFAULT 'EN ESTE ESTABLECIMIENTO' NOT NULL,
	"source_type" text DEFAULT 'cursada' NOT NULL,
	"source_ref_id" text,
	"manual_override" boolean DEFAULT false NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "libro_matriz_folios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"book_number" text DEFAULT 'I' NOT NULL,
	"folio_number" text NOT NULL,
	"birth_place" text DEFAULT 'Longchamps',
	"birth_province" text DEFAULT 'Provincia de Bs. As.',
	"title_name" text DEFAULT 'Bachiller en Ciencias Sociales.',
	"jurisdictional_norm" text DEFAULT 'Resolución Conjunta 1650/24',
	"observations" text,
	"issue_city" text DEFAULT 'Longchamps',
	"issue_date" date,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "libro_matriz_folios_student_id_unique" UNIQUE("student_id")
);
--> statement-breakpoint
CREATE TABLE "preceptor_substitutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"titular_user_id" uuid NOT NULL,
	"substitute_user_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"active" boolean DEFAULT true NOT NULL,
	"reason" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "preceptor_temp_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"section_id" uuid,
	"valid_date" date NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "annual_grades" ALTER COLUMN "final_grade" SET DATA TYPE numeric(4, 2) USING "final_grade"::numeric(4,2);--> statement-breakpoint
ALTER TABLE "exam_boards" ADD COLUMN "acta_sequence" integer;--> statement-breakpoint
ALTER TABLE "exam_boards" ADD COLUMN "acta_code" text;--> statement-breakpoint
ALTER TABLE "libro_matriz_entries" ADD CONSTRAINT "libro_matriz_entries_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "libro_matriz_entries" ADD CONSTRAINT "libro_matriz_entries_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "libro_matriz_folios" ADD CONSTRAINT "libro_matriz_folios_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preceptor_substitutions" ADD CONSTRAINT "preceptor_substitutions_titular_user_id_users_id_fk" FOREIGN KEY ("titular_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preceptor_substitutions" ADD CONSTRAINT "preceptor_substitutions_substitute_user_id_users_id_fk" FOREIGN KEY ("substitute_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preceptor_temp_access" ADD CONSTRAINT "preceptor_temp_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preceptor_temp_access" ADD CONSTRAINT "preceptor_temp_access_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "libro_matriz_entry_unique" ON "libro_matriz_entries" USING btree ("student_id","year_level","subject_name");--> statement-breakpoint
CREATE INDEX "libro_matriz_stu_idx" ON "libro_matriz_entries" USING btree ("student_id");--> statement-breakpoint
ALTER TABLE "exam_boards" ADD CONSTRAINT "exam_boards_acta_code_unique" UNIQUE("acta_code");