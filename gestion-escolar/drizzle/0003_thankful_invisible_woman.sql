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
--> statement-breakpoint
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
--> statement-breakpoint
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
--> statement-breakpoint
ALTER TABLE "exam_board_students" ADD COLUMN "initial_pending_saberes" text;--> statement-breakpoint
ALTER TABLE "exam_board_students" ADD COLUMN "agosto_grade" text;--> statement-breakpoint
ALTER TABLE "exam_board_students" ADD COLUMN "diciembre_grade" text;--> statement-breakpoint
ALTER TABLE "exam_board_students" ADD COLUMN "febrero_grade" text;--> statement-breakpoint
ALTER TABLE "exam_board_students" ADD COLUMN "final_pending_saberes" text;--> statement-breakpoint
ALTER TABLE "referrals" ADD COLUMN "eoe_response" text;--> statement-breakpoint
ALTER TABLE "referrals" ADD COLUMN "responded_by" uuid;--> statement-breakpoint
ALTER TABLE "referrals" ADD COLUMN "responded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "has_inclusion_project" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "inclusion_notes" text;--> statement-breakpoint
ALTER TABLE "student_inclusion_documents" ADD CONSTRAINT "student_inclusion_documents_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_activities" ADD CONSTRAINT "teacher_activities_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_activities" ADD CONSTRAINT "teacher_activities_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_activities" ADD CONSTRAINT "teacher_activities_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_activities" ADD CONSTRAINT "teacher_activities_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_activities" ADD CONSTRAINT "teacher_activities_teacher_user_id_users_id_fk" FOREIGN KEY ("teacher_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_schedule_attendance" ADD CONSTRAINT "teacher_schedule_attendance_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_schedule_attendance" ADD CONSTRAINT "teacher_schedule_attendance_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_schedule_attendance" ADD CONSTRAINT "teacher_schedule_attendance_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_schedule_attendance" ADD CONSTRAINT "teacher_schedule_attendance_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stu_inclusion_doc_idx" ON "student_inclusion_documents" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "teacher_act_cs_idx" ON "teacher_activities" USING btree ("course_subject_id");--> statement-breakpoint
CREATE INDEX "teacher_act_stu_idx" ON "teacher_activities" USING btree ("student_id");--> statement-breakpoint
CREATE UNIQUE INDEX "teacher_sched_att_unique" ON "teacher_schedule_attendance" USING btree ("course_subject_id","date","horario");--> statement-breakpoint
CREATE INDEX "teacher_sched_att_date_idx" ON "teacher_schedule_attendance" USING btree ("date","shift");