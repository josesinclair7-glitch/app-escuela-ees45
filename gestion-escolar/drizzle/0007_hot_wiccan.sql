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
--> statement-breakpoint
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
--> statement-breakpoint
ALTER TABLE "ppi_student_activities" ADD CONSTRAINT "ppi_student_activities_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ppi_student_activities" ADD CONSTRAINT "ppi_student_activities_teacher_user_id_users_id_fk" FOREIGN KEY ("teacher_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_ppi_profiles" ADD CONSTRAINT "student_ppi_profiles_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_ppi_profiles" ADD CONSTRAINT "student_ppi_profiles_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ppi_act_stu_idx" ON "ppi_student_activities" USING btree ("student_id");