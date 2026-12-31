-- =============================================================================
-- INICIALIZACION COMPLETA SUPABASE / POSTGRESQL — APP ESCOLAR E.E.S. N° 45
-- Ejecuta las 12 migraciones (60 tablas) y autoriza a joots@abc.gob.ar
-- =============================================================================

-- >>> 0000_pink_nightshade.sql
CREATE TABLE "academic_rule_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rule_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"reason" text,
	"changed_by" uuid,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "academic_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"school_year" integer NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"category" text NOT NULL,
	"norm_reference" text NOT NULL,
	"article" text,
	"valid_from" date NOT NULL,
	"status" text DEFAULT 'pendiente_verificacion' NOT NULL,
	"value" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"verified_source" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"type" text NOT NULL,
	"rule_code" text,
	"severity" text DEFAULT 'media' NOT NULL,
	"details" jsonb,
	"status" text DEFAULT 'abierta' NOT NULL,
	"dedupe_key" text,
	"closed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alerts_dedupe_key_unique" UNIQUE("dedupe_key")
);

CREATE TABLE "announcement_recipients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"announcement_id" uuid NOT NULL,
	"user_id" uuid,
	"guardian_id" uuid,
	"student_id" uuid,
	"email" text,
	"delivery_status" text DEFAULT 'pendiente' NOT NULL,
	"email_status" text,
	"push_status" text,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "announcements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sender_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"target_type" text NOT NULL,
	"target_ref" jsonb,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"kind" text DEFAULT 'comunicado' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "attendance_institutional" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"school_year_id" uuid NOT NULL,
	"date" date NOT NULL,
	"shift" text NOT NULL,
	"status" text NOT NULL,
	"justified" boolean DEFAULT false NOT NULL,
	"justification" text,
	"observations" text,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone
);

CREATE TABLE "attendance_subject" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"class_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"status" text NOT NULL,
	"observations" text,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" uuid,
	"user_email" text,
	"role" text,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text,
	"before" jsonb,
	"after" jsonb,
	"sensitive" boolean DEFAULT false NOT NULL,
	"ip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "calendar_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"type" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"shift" text,
	"section_id" uuid,
	"visible_to_families" boolean DEFAULT true NOT NULL,
	"reminder_days" integer,
	"source" text DEFAULT 'institucional' NOT NULL,
	"source_reference" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "course_subjects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"weekly_modules" integer,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "daily_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"date" date NOT NULL,
	"shift" text,
	"data" jsonb NOT NULL,
	"observations" text,
	"generated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"area" text NOT NULL,
	"category" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"filename" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"storage_path" text NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "enrollment_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"school_year_id" uuid,
	"type" text NOT NULL,
	"from_section_id" uuid,
	"to_section_id" uuid,
	"date" date NOT NULL,
	"reason" text,
	"other_school" text,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "enrollments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"school_year_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"status" text DEFAULT 'activa' NOT NULL,
	"condition" text,
	"outcome" text,
	"start_date" date,
	"end_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "evaluation_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"grade_type" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"status" text DEFAULT 'programado' NOT NULL,
	"all_subjects" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"rule_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "family_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"status" text DEFAULT 'pendiente' NOT NULL,
	"requested_by" uuid,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "grade_exceptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_id" uuid NOT NULL,
	"course_subject_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"valid_until" timestamp with time zone NOT NULL,
	"authorized_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "grades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"course_subject_id" uuid NOT NULL,
	"period_id" uuid NOT NULL,
	"numeric" numeric(4, 2),
	"conceptual" text,
	"assessment" text,
	"observations" text,
	"published" boolean DEFAULT false NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone
);

CREATE TABLE "guardians" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"last_name" text NOT NULL,
	"first_name" text DEFAULT '' NOT NULL,
	"dni" text,
	"phone" text,
	"email" text,
	"email_validated" boolean DEFAULT false NOT NULL,
	"email_validated_by" uuid,
	"address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "intensifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"outcome_id" uuid NOT NULL,
	"period_id" uuid,
	"date" date,
	"grade" numeric(4, 2),
	"result" text,
	"notes" text,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "interventions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"referral_id" uuid,
	"date" date NOT NULL,
	"professional_id" uuid NOT NULL,
	"type" text NOT NULL,
	"description" text NOT NULL,
	"agreements" text,
	"strategies" text,
	"follow_up" text,
	"result" text,
	"status" text DEFAULT 'en_seguimiento' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "legajo_counters" (
	"year" integer PRIMARY KEY NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL
);

CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"link" text,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "period_subjects" (
	"period_id" uuid NOT NULL,
	"course_subject_id" uuid NOT NULL,
	CONSTRAINT "period_subjects_period_id_course_subject_id_pk" PRIMARY KEY("period_id","course_subject_id")
);

CREATE TABLE "pofa_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"filename" text NOT NULL,
	"school_year_id" uuid NOT NULL,
	"status" text DEFAULT 'borrador' NOT NULL,
	"rows" jsonb NOT NULL,
	"summary" jsonb,
	"uploaded_by" uuid NOT NULL,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "referral_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"referral_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"note" text,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "referrals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"section_id" uuid,
	"date" date NOT NULL,
	"reason" text NOT NULL,
	"description" text,
	"priority" text DEFAULT 'media' NOT NULL,
	"status" text DEFAULT 'pendiente' NOT NULL,
	"created_by" uuid NOT NULL,
	"assigned_to" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "school_years" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"year" integer NOT NULL,
	"status" text DEFAULT 'planificado' NOT NULL,
	"start_date" date,
	"end_date" date,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "school_years_year_unique" UNIQUE("year")
);

CREATE TABLE "sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid NOT NULL,
	"year_level" integer NOT NULL,
	"division_letter" text NOT NULL,
	"division_number" integer NOT NULL,
	"shift" text NOT NULL,
	"orientation" text DEFAULT 'Ciencias Sociales' NOT NULL,
	"status" text DEFAULT 'activa' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "staff" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"last_name" text NOT NULL,
	"first_name" text DEFAULT '' NOT NULL,
	"dni" text,
	"cuil" text,
	"email" text,
	"position" text,
	"revista" text,
	"phone" text,
	"status" text DEFAULT 'activo' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "staff_attendance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"staff_id" uuid NOT NULL,
	"date" date NOT NULL,
	"shift" text NOT NULL,
	"status" text NOT NULL,
	"license" text,
	"observations" text,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "student_guardians" (
	"student_id" uuid NOT NULL,
	"guardian_id" uuid NOT NULL,
	"relationship" text,
	"is_primary" boolean DEFAULT false NOT NULL,
	"authorized_pickup" boolean DEFAULT false NOT NULL,
	"emergency_contact" boolean DEFAULT false NOT NULL,
	CONSTRAINT "student_guardians_student_id_guardian_id_pk" PRIMARY KEY("student_id","guardian_id")
);

CREATE TABLE "students" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legajo" text NOT NULL,
	"legajo_year" integer NOT NULL,
	"legajo_number" integer NOT NULL,
	"last_name" text NOT NULL,
	"first_name" text NOT NULL,
	"dni" text NOT NULL,
	"sex" text,
	"birth_date" date,
	"nationality" text,
	"address" text,
	"locality" text,
	"phone" text,
	"mobile" text,
	"email" text,
	"entry_date" date,
	"status" text DEFAULT 'regular' NOT NULL,
	"academic_notes" text,
	"is_test" boolean DEFAULT false NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	"delete_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "students_legajo_unique" UNIQUE("legajo"),
	CONSTRAINT "students_dni_unique" UNIQUE("dni")
);

CREATE TABLE "study_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"orientation" text NOT NULL,
	"norm_reference" text,
	"valid_from_year" integer,
	"valid_to_year" integer,
	"status" text DEFAULT 'borrador' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "subject_classes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_subject_id" uuid NOT NULL,
	"date" date NOT NULL,
	"topic" text,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "subject_outcomes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"school_year_id" uuid NOT NULL,
	"course_subject_id" uuid,
	"status" text DEFAULT 'en_curso' NOT NULL,
	"final_grade" numeric(4, 2),
	"accredited_at" date,
	"accreditation_instance" text,
	"notes" text,
	"recorded_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "subjects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid,
	"name" text NOT NULL,
	"code" text,
	"year_level" integer NOT NULL,
	"formation" text,
	"weekly_modules" integer,
	"status" text DEFAULT 'propuesta' NOT NULL,
	"source" text DEFAULT 'POFA' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "teaching_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_subject_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"revista" text,
	"modules" integer,
	"schedule" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cupof" text,
	"source" text DEFAULT 'POFA' NOT NULL,
	"pofa_import_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "user_sections" (
	"user_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_sections_user_id_section_id_pk" PRIMARY KEY("user_id","section_id")
);

CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"status" text DEFAULT 'invitado' NOT NULL,
	"staff_id" uuid,
	"guardian_id" uuid,
	"is_test" boolean DEFAULT false NOT NULL,
	"preferences" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"push_tokens" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"last_access_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);

ALTER TABLE "academic_rule_versions" ADD CONSTRAINT "academic_rule_versions_rule_id_academic_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."academic_rules"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "announcement_recipients" ADD CONSTRAINT "announcement_recipients_announcement_id_announcements_id_fk" FOREIGN KEY ("announcement_id") REFERENCES "public"."announcements"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "announcement_recipients" ADD CONSTRAINT "announcement_recipients_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "attendance_institutional" ADD CONSTRAINT "attendance_institutional_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "attendance_institutional" ADD CONSTRAINT "attendance_institutional_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "attendance_institutional" ADD CONSTRAINT "attendance_institutional_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "attendance_subject" ADD CONSTRAINT "attendance_subject_class_id_subject_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."subject_classes"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "attendance_subject" ADD CONSTRAINT "attendance_subject_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "course_subjects" ADD CONSTRAINT "course_subjects_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "course_subjects" ADD CONSTRAINT "course_subjects_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "course_subjects" ADD CONSTRAINT "course_subjects_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "enrollment_movements" ADD CONSTRAINT "enrollment_movements_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "enrollment_movements" ADD CONSTRAINT "enrollment_movements_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "evaluation_periods" ADD CONSTRAINT "evaluation_periods_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "family_links" ADD CONSTRAINT "family_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "family_links" ADD CONSTRAINT "family_links_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "grade_exceptions" ADD CONSTRAINT "grade_exceptions_period_id_evaluation_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."evaluation_periods"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "grade_exceptions" ADD CONSTRAINT "grade_exceptions_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "grade_exceptions" ADD CONSTRAINT "grade_exceptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "grades" ADD CONSTRAINT "grades_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "grades" ADD CONSTRAINT "grades_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "grades" ADD CONSTRAINT "grades_period_id_evaluation_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."evaluation_periods"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "intensifications" ADD CONSTRAINT "intensifications_outcome_id_subject_outcomes_id_fk" FOREIGN KEY ("outcome_id") REFERENCES "public"."subject_outcomes"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "intensifications" ADD CONSTRAINT "intensifications_period_id_evaluation_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."evaluation_periods"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "interventions" ADD CONSTRAINT "interventions_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "interventions" ADD CONSTRAINT "interventions_referral_id_referrals_id_fk" FOREIGN KEY ("referral_id") REFERENCES "public"."referrals"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "period_subjects" ADD CONSTRAINT "period_subjects_period_id_evaluation_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."evaluation_periods"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "period_subjects" ADD CONSTRAINT "period_subjects_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "pofa_imports" ADD CONSTRAINT "pofa_imports_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "referral_events" ADD CONSTRAINT "referral_events_referral_id_referrals_id_fk" FOREIGN KEY ("referral_id") REFERENCES "public"."referrals"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "sections" ADD CONSTRAINT "sections_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "staff_attendance" ADD CONSTRAINT "staff_attendance_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_guardian_id_guardians_id_fk" FOREIGN KEY ("guardian_id") REFERENCES "public"."guardians"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "subject_classes" ADD CONSTRAINT "subject_classes_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "subject_outcomes" ADD CONSTRAINT "subject_outcomes_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "subject_outcomes" ADD CONSTRAINT "subject_outcomes_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "subject_outcomes" ADD CONSTRAINT "subject_outcomes_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "subject_outcomes" ADD CONSTRAINT "subject_outcomes_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_plan_id_study_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."study_plans"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "teaching_assignments" ADD CONSTRAINT "teaching_assignments_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "teaching_assignments" ADD CONSTRAINT "teaching_assignments_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "user_sections" ADD CONSTRAINT "user_sections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "user_sections" ADD CONSTRAINT "user_sections_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;
CREATE UNIQUE INDEX "rules_code_year" ON "academic_rules" USING btree ("code","school_year");
CREATE INDEX "ann_rec_user" ON "announcement_recipients" USING btree ("user_id");
CREATE UNIQUE INDEX "att_inst_unique" ON "attendance_institutional" USING btree ("student_id","date");
CREATE INDEX "att_inst_section_date" ON "attendance_institutional" USING btree ("section_id","date");
CREATE UNIQUE INDEX "att_subj_unique" ON "attendance_subject" USING btree ("class_id","student_id");
CREATE INDEX "audit_entity" ON "audit_log" USING btree ("entity","entity_id");
CREATE INDEX "audit_user" ON "audit_log" USING btree ("user_id");
CREATE UNIQUE INDEX "course_subjects_unique" ON "course_subjects" USING btree ("section_id","subject_id");
CREATE UNIQUE INDEX "enrollments_student_year" ON "enrollments" USING btree ("student_id","school_year_id");
CREATE INDEX "enrollments_section_idx" ON "enrollments" USING btree ("section_id");
CREATE UNIQUE INDEX "family_links_unique" ON "family_links" USING btree ("user_id","student_id");
CREATE UNIQUE INDEX "grades_unique" ON "grades" USING btree ("student_id","course_subject_id","period_id");
CREATE INDEX "notif_user" ON "notifications" USING btree ("user_id","read_at");
CREATE UNIQUE INDEX "sections_unique" ON "sections" USING btree ("school_year_id","year_level","division_letter");
CREATE INDEX "staff_cuil_idx" ON "staff" USING btree ("cuil");
CREATE UNIQUE INDEX "staff_att_unique" ON "staff_attendance" USING btree ("staff_id","date","shift");
CREATE INDEX "students_name_idx" ON "students" USING btree ("last_name","first_name");
CREATE UNIQUE INDEX "subject_classes_unique" ON "subject_classes" USING btree ("course_subject_id","date");
CREATE UNIQUE INDEX "subject_outcomes_unique" ON "subject_outcomes" USING btree ("student_id","subject_id","school_year_id");
CREATE UNIQUE INDEX "subjects_unique" ON "subjects" USING btree ("plan_id","year_level","name");
CREATE INDEX "ta_staff_idx" ON "teaching_assignments" USING btree ("staff_id");

-- >>> 0001_sweet_devos.sql
CREATE TABLE "exam_board_students" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"final_grade" numeric(4, 2),
	"condition" text DEFAULT 'PENDIENTE' NOT NULL,
	"observations" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "exam_boards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid NOT NULL,
	"period" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"year_level" integer NOT NULL,
	"exam_date" date NOT NULL,
	"exam_time" text,
	"book_number" text,
	"folio_number" text,
	"president_staff_id" uuid,
	"vocal1_staff_id" uuid,
	"vocal2_staff_id" uuid,
	"status" text DEFAULT 'abierta' NOT NULL,
	"observations" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "student_trajectory_definitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"year_level" integer NOT NULL,
	"owed_from_previous" boolean DEFAULT false NOT NULL,
	"edte_state" text DEFAULT 'SIN_CURSAR' NOT NULL,
	"recurse_course_subject_id" uuid,
	"notes" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "exam_board_students" ADD CONSTRAINT "exam_board_students_board_id_exam_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."exam_boards"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "exam_board_students" ADD CONSTRAINT "exam_board_students_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "exam_boards" ADD CONSTRAINT "exam_boards_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "exam_boards" ADD CONSTRAINT "exam_boards_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "exam_boards" ADD CONSTRAINT "exam_boards_president_staff_id_staff_id_fk" FOREIGN KEY ("president_staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "exam_boards" ADD CONSTRAINT "exam_boards_vocal1_staff_id_staff_id_fk" FOREIGN KEY ("vocal1_staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "exam_boards" ADD CONSTRAINT "exam_boards_vocal2_staff_id_staff_id_fk" FOREIGN KEY ("vocal2_staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "student_trajectory_definitions" ADD CONSTRAINT "student_trajectory_definitions_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "student_trajectory_definitions" ADD CONSTRAINT "student_trajectory_definitions_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "student_trajectory_definitions" ADD CONSTRAINT "student_trajectory_definitions_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "student_trajectory_definitions" ADD CONSTRAINT "student_trajectory_definitions_recurse_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("recurse_course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;
CREATE UNIQUE INDEX "exam_board_stu_unique" ON "exam_board_students" USING btree ("board_id","student_id");
CREATE UNIQUE INDEX "traj_def_unique" ON "student_trajectory_definitions" USING btree ("school_year_id","student_id","subject_id");
CREATE INDEX "traj_def_recurse_cs" ON "student_trajectory_definitions" USING btree ("recurse_course_subject_id");

-- >>> 0002_striped_albert_cleary.sql
CREATE TABLE "annual_grades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid NOT NULL,
	"course_subject_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"c1_prelim" text,
	"c1_close" integer,
	"c2_prelim" text,
	"c2_intensif_1c" text,
	"c2_close" integer,
	"intensif_dic" text,
	"intensif_feb" text,
	"final_grade" integer,
	"obs_c1" text,
	"obs_c2" text,
	"recorded_by" uuid NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "annual_grades" ADD CONSTRAINT "annual_grades_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "annual_grades" ADD CONSTRAINT "annual_grades_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "annual_grades" ADD CONSTRAINT "annual_grades_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
CREATE UNIQUE INDEX "annual_grades_unique" ON "annual_grades" USING btree ("school_year_id","course_subject_id","student_id");
CREATE INDEX "annual_grades_student_idx" ON "annual_grades" USING btree ("student_id");
CREATE INDEX "annual_grades_cs_idx" ON "annual_grades" USING btree ("course_subject_id");

-- >>> 0003_thankful_invisible_woman.sql
CREATE TABLE "student_inclusion_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"filename" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"storage_path" text NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "teacher_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"course_subject_id" uuid NOT NULL,
	"target_type" text DEFAULT 'curso' NOT NULL,
	"student_id" uuid,
	"teacher_user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"filename" text,
	"mime" text,
	"size" integer,
	"storage_path" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "teacher_schedule_attendance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"course_subject_id" uuid NOT NULL,
	"staff_id" uuid,
	"date" date NOT NULL,
	"shift" text NOT NULL,
	"horario" text NOT NULL,
	"status" text NOT NULL,
	"observations" text,
	"recorded_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "exam_board_students" ADD COLUMN "initial_pending_saberes" text;
ALTER TABLE "exam_board_students" ADD COLUMN "agosto_grade" text;
ALTER TABLE "exam_board_students" ADD COLUMN "diciembre_grade" text;
ALTER TABLE "exam_board_students" ADD COLUMN "febrero_grade" text;
ALTER TABLE "exam_board_students" ADD COLUMN "final_pending_saberes" text;
ALTER TABLE "referrals" ADD COLUMN "eoe_response" text;
ALTER TABLE "referrals" ADD COLUMN "responded_by" uuid;
ALTER TABLE "referrals" ADD COLUMN "responded_at" timestamp with time zone;
ALTER TABLE "students" ADD COLUMN "has_inclusion_project" boolean DEFAULT false NOT NULL;
ALTER TABLE "students" ADD COLUMN "inclusion_notes" text;
ALTER TABLE "student_inclusion_documents" ADD CONSTRAINT "student_inclusion_documents_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "teacher_activities" ADD CONSTRAINT "teacher_activities_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "teacher_activities" ADD CONSTRAINT "teacher_activities_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "teacher_activities" ADD CONSTRAINT "teacher_activities_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "teacher_activities" ADD CONSTRAINT "teacher_activities_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "teacher_activities" ADD CONSTRAINT "teacher_activities_teacher_user_id_users_id_fk" FOREIGN KEY ("teacher_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "teacher_schedule_attendance" ADD CONSTRAINT "teacher_schedule_attendance_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "teacher_schedule_attendance" ADD CONSTRAINT "teacher_schedule_attendance_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "teacher_schedule_attendance" ADD CONSTRAINT "teacher_schedule_attendance_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "teacher_schedule_attendance" ADD CONSTRAINT "teacher_schedule_attendance_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;
CREATE INDEX "stu_inclusion_doc_idx" ON "student_inclusion_documents" USING btree ("student_id");
CREATE INDEX "teacher_act_cs_idx" ON "teacher_activities" USING btree ("course_subject_id");
CREATE INDEX "teacher_act_stu_idx" ON "teacher_activities" USING btree ("student_id");
CREATE UNIQUE INDEX "teacher_sched_att_unique" ON "teacher_schedule_attendance" USING btree ("course_subject_id","date","horario");
CREATE INDEX "teacher_sched_att_date_idx" ON "teacher_schedule_attendance" USING btree ("date","shift");

-- >>> 0004_silky_william_stryker.sql
ALTER TABLE "staff" ADD COLUMN "birth_date" date;
ALTER TABLE "staff" ADD COLUMN "can_edit_app" boolean DEFAULT true NOT NULL;
ALTER TABLE "teaching_assignments" ADD COLUMN "has_substitute" boolean DEFAULT false NOT NULL;
ALTER TABLE "teaching_assignments" ADD COLUMN "substitute_staff_id" uuid;
ALTER TABLE "teaching_assignments" ADD CONSTRAINT "teaching_assignments_substitute_staff_id_staff_id_fk" FOREIGN KEY ("substitute_staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;

-- >>> 0005_complex_valeria_richards.sql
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

ALTER TABLE "annual_grades" ALTER COLUMN "final_grade" SET DATA TYPE numeric(4, 2) USING "final_grade"::numeric(4,2);
ALTER TABLE "exam_boards" ADD COLUMN "acta_sequence" integer;
ALTER TABLE "exam_boards" ADD COLUMN "acta_code" text;
ALTER TABLE "libro_matriz_entries" ADD CONSTRAINT "libro_matriz_entries_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "libro_matriz_entries" ADD CONSTRAINT "libro_matriz_entries_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "libro_matriz_folios" ADD CONSTRAINT "libro_matriz_folios_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "preceptor_substitutions" ADD CONSTRAINT "preceptor_substitutions_titular_user_id_users_id_fk" FOREIGN KEY ("titular_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "preceptor_substitutions" ADD CONSTRAINT "preceptor_substitutions_substitute_user_id_users_id_fk" FOREIGN KEY ("substitute_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "preceptor_temp_access" ADD CONSTRAINT "preceptor_temp_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "preceptor_temp_access" ADD CONSTRAINT "preceptor_temp_access_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;
CREATE UNIQUE INDEX "libro_matriz_entry_unique" ON "libro_matriz_entries" USING btree ("student_id","year_level","subject_name");
CREATE INDEX "libro_matriz_stu_idx" ON "libro_matriz_entries" USING btree ("student_id");
ALTER TABLE "exam_boards" ADD CONSTRAINT "exam_boards_acta_code_unique" UNIQUE("acta_code");

-- >>> 0006_nostalgic_black_bird.sql
CREATE TABLE "absence_threshold_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"threshold" integer NOT NULL,
	"accumulated_at_trigger" numeric(5, 2) NOT NULL,
	"announcement_id" uuid,
	"triggered_by" uuid,
	"triggered_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "school_day_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid NOT NULL,
	"date" text NOT NULL,
	"shift" text DEFAULT 'TODOS' NOT NULL,
	"section_id" uuid,
	"event_type" text NOT NULL,
	"reason" text,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "absence_threshold_alerts" ADD CONSTRAINT "absence_threshold_alerts_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "absence_threshold_alerts" ADD CONSTRAINT "absence_threshold_alerts_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "absence_threshold_alerts" ADD CONSTRAINT "absence_threshold_alerts_announcement_id_announcements_id_fk" FOREIGN KEY ("announcement_id") REFERENCES "public"."announcements"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "absence_threshold_alerts" ADD CONSTRAINT "absence_threshold_alerts_triggered_by_users_id_fk" FOREIGN KEY ("triggered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "school_day_events" ADD CONSTRAINT "school_day_events_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "school_day_events" ADD CONSTRAINT "school_day_events_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "school_day_events" ADD CONSTRAINT "school_day_events_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
CREATE UNIQUE INDEX "absence_threshold_unique" ON "absence_threshold_alerts" USING btree ("school_year_id","student_id","threshold");
CREATE INDEX "absence_threshold_stu_idx" ON "absence_threshold_alerts" USING btree ("student_id");
CREATE INDEX "school_day_events_cycle_date" ON "school_day_events" USING btree ("school_year_id","date");

-- >>> 0007_hot_wiccan.sql
CREATE TABLE "ppi_student_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"teacher_user_id" uuid NOT NULL,
	"subject_name" text,
	"title" text NOT NULL,
	"description" text,
	"filename" text,
	"mime" text,
	"size" integer,
	"storage_path" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "student_ppi_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"classification" text DEFAULT 'PPI' NOT NULL,
	"pedagogical_info" text,
	"integrator_teacher_name" text,
	"integrator_teacher_contact" text,
	"integrator_days" text,
	"integrator_schedule" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_ppi_profiles_student_id_unique" UNIQUE("student_id")
);

ALTER TABLE "ppi_student_activities" ADD CONSTRAINT "ppi_student_activities_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "ppi_student_activities" ADD CONSTRAINT "ppi_student_activities_teacher_user_id_users_id_fk" FOREIGN KEY ("teacher_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "student_ppi_profiles" ADD CONSTRAINT "student_ppi_profiles_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "student_ppi_profiles" ADD CONSTRAINT "student_ppi_profiles_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
CREATE INDEX "ppi_act_stu_idx" ON "ppi_student_activities" USING btree ("student_id");

-- >>> 0008_amazing_miek.sql
ALTER TABLE "exam_board_students" ADD COLUMN "agosto_graded_by" uuid;
ALTER TABLE "exam_board_students" ADD COLUMN "diciembre_graded_by" uuid;
ALTER TABLE "exam_board_students" ADD COLUMN "febrero_graded_by" uuid;
ALTER TABLE "exam_board_students" ADD COLUMN "final_graded_by" uuid;
ALTER TABLE "student_ppi_profiles" ADD COLUMN "auto_desvinculado" boolean DEFAULT false NOT NULL;
ALTER TABLE "student_ppi_profiles" ADD COLUMN "desvinculado_cleared_at" timestamp with time zone;
ALTER TABLE "student_ppi_profiles" ADD COLUMN "desvinculado_cleared_by" uuid;
ALTER TABLE "student_ppi_profiles" ADD COLUMN "last_streak_end_date" date;
ALTER TABLE "student_ppi_profiles" ADD CONSTRAINT "student_ppi_profiles_desvinculado_cleared_by_users_id_fk" FOREIGN KEY ("desvinculado_cleared_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

-- >>> 0009_fast_barracuda.sql
CREATE TABLE "daily_welcome_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"target_type" text DEFAULT 'todos' NOT NULL,
	"target_roles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"target_user_id" uuid,
	"is_global_priority" boolean DEFAULT true NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"repeat_mode" text DEFAULT 'unica_vez' NOT NULL,
	"repeat_weekdays" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "exam_board_students" ADD COLUMN "is_manual" boolean DEFAULT false NOT NULL;
ALTER TABLE "daily_welcome_messages" ADD CONSTRAINT "daily_welcome_messages_target_user_id_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "daily_welcome_messages" ADD CONSTRAINT "daily_welcome_messages_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;

-- >>> 0010_glorious_ultimatum.sql
CREATE TABLE "staff_cargos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid,
	"category" text NOT NULL,
	"cargo_name" text NOT NULL,
	"shift" text DEFAULT 'MAÑANA' NOT NULL,
	"staff_id" uuid,
	"revista" text DEFAULT 'TITULAR' NOT NULL,
	"has_substitute" boolean DEFAULT false NOT NULL,
	"substitute_staff_id" uuid,
	"schedule_text" text,
	"cupof" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "students" ADD COLUMN "data_updated" boolean DEFAULT false NOT NULL;
ALTER TABLE "students" ADD COLUMN "data_updated_at" timestamp with time zone;
ALTER TABLE "students" ADD COLUMN "data_updated_by" uuid;
ALTER TABLE "students" ADD COLUMN "origin_school" text;
ALTER TABLE "students" ADD COLUMN "destination_school" text;
ALTER TABLE "students" ADD COLUMN "exit_date" date;
ALTER TABLE "staff_cargos" ADD CONSTRAINT "staff_cargos_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "staff_cargos" ADD CONSTRAINT "staff_cargos_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "staff_cargos" ADD CONSTRAINT "staff_cargos_substitute_staff_id_staff_id_fk" FOREIGN KEY ("substitute_staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;
CREATE INDEX "staff_cargos_cat_idx" ON "staff_cargos" USING btree ("category");

-- >>> 0011_mean_thanos.sql
CREATE TABLE "completa_carrera_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_code" text NOT NULL,
	"student_id" uuid NOT NULL,
	"dni" text NOT NULL,
	"full_name" text NOT NULL,
	"email" text,
	"graduation_year" integer,
	"requested_subjects" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'pendiente' NOT NULL,
	"source" text DEFAULT 'autogestion' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "completa_carrera_requests_request_code_unique" UNIQUE("request_code")
);

CREATE TABLE "cycle_historical_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"school_year_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"snapshot_data" jsonb NOT NULL,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"edit_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" uuid,
	"created_by_email" text,
	"updated_by" uuid,
	"updated_by_email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cycle_historical_snapshots_year_unique" UNIQUE("year")
);

ALTER TABLE "exam_boards" ADD COLUMN "board_category" text DEFAULT 'regular' NOT NULL;
ALTER TABLE "exam_boards" ADD COLUMN "custom_subject_name" text;
ALTER TABLE "students" ADD COLUMN "graduation_year" integer;
ALTER TABLE "students" ADD COLUMN "is_historical_external" boolean DEFAULT false NOT NULL;
ALTER TABLE "users" ADD COLUMN "student_id" uuid;
ALTER TABLE "completa_carrera_requests" ADD CONSTRAINT "completa_carrera_requests_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "cycle_historical_snapshots" ADD CONSTRAINT "cycle_historical_snapshots_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;
CREATE INDEX "mcc_req_stu_idx" ON "completa_carrera_requests" USING btree ("student_id");
CREATE INDEX "mcc_req_dni_idx" ON "completa_carrera_requests" USING btree ("dni");

-- >>> Usuario inicial de Conducción
INSERT INTO users (email, name, role, status, is_test)
VALUES ('joots@abc.gob.ar', 'Dirección / Conducción EES 45', 'conduccion', 'activo', false)
ON CONFLICT (email) DO UPDATE
SET role = 'conduccion', status = 'activo', is_test = false;
