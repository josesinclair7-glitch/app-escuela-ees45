ALTER TABLE "exam_board_students" ADD COLUMN "agosto_graded_by" uuid;--> statement-breakpoint
ALTER TABLE "exam_board_students" ADD COLUMN "diciembre_graded_by" uuid;--> statement-breakpoint
ALTER TABLE "exam_board_students" ADD COLUMN "febrero_graded_by" uuid;--> statement-breakpoint
ALTER TABLE "exam_board_students" ADD COLUMN "final_graded_by" uuid;--> statement-breakpoint
ALTER TABLE "student_ppi_profiles" ADD COLUMN "auto_desvinculado" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "student_ppi_profiles" ADD COLUMN "desvinculado_cleared_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "student_ppi_profiles" ADD COLUMN "desvinculado_cleared_by" uuid;--> statement-breakpoint
ALTER TABLE "student_ppi_profiles" ADD COLUMN "last_streak_end_date" date;--> statement-breakpoint
ALTER TABLE "student_ppi_profiles" ADD CONSTRAINT "student_ppi_profiles_desvinculado_cleared_by_users_id_fk" FOREIGN KEY ("desvinculado_cleared_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;