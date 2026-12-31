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
--> statement-breakpoint
ALTER TABLE "annual_grades" ADD CONSTRAINT "annual_grades_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "annual_grades" ADD CONSTRAINT "annual_grades_course_subject_id_course_subjects_id_fk" FOREIGN KEY ("course_subject_id") REFERENCES "public"."course_subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "annual_grades" ADD CONSTRAINT "annual_grades_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "annual_grades_unique" ON "annual_grades" USING btree ("school_year_id","course_subject_id","student_id");--> statement-breakpoint
CREATE INDEX "annual_grades_student_idx" ON "annual_grades" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "annual_grades_cs_idx" ON "annual_grades" USING btree ("course_subject_id");