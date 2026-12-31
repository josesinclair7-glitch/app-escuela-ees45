CREATE TABLE "exam_board_students" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"final_grade" numeric(4, 2),
	"condition" text DEFAULT 'PENDIENTE' NOT NULL,
	"observations" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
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
--> statement-breakpoint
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
--> statement-breakpoint
ALTER TABLE "exam_board_students" ADD CONSTRAINT "exam_board_students_board_id_exam_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."exam_boards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_board_students" ADD CONSTRAINT "exam_board_students_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_boards" ADD CONSTRAINT "exam_boards_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_boards" ADD CONSTRAINT "exam_boards_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_boards" ADD CONSTRAINT "exam_boards_president_staff_id_staff_id_fk" FOREIGN KEY ("president_staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_boards" ADD CONSTRAINT "exam_boards_vocal1_staff_id_staff_id_fk" FOREIGN KEY ("vocal1_staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_boards" ADD CONSTRAINT "exam_boards_vocal2_staff_id_staff_id_fk" FOREIGN KEY ("vocal2_staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_trajectory_definitions" ADD CONSTRAINT "student_trajectory_definitions_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_trajectory_definitions" ADD CONSTRAINT "student_trajectory_definitions_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_trajectory_definitions" ADD CONSTRAINT "student_trajectory_definitions_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_trajectory_definitions" ADD CONSTRAINT "student_trajectory_definitions_recurse_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("recurse_course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "exam_board_stu_unique" ON "exam_board_students" USING btree ("board_id","student_id");--> statement-breakpoint
CREATE UNIQUE INDEX "traj_def_unique" ON "student_trajectory_definitions" USING btree ("school_year_id","student_id","subject_id");--> statement-breakpoint
CREATE INDEX "traj_def_recurse_cs" ON "student_trajectory_definitions" USING btree ("recurse_course_subject_id");