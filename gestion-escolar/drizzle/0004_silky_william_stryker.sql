ALTER TABLE "staff" ADD COLUMN "birth_date" date;--> statement-breakpoint
ALTER TABLE "staff" ADD COLUMN "can_edit_app" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "teaching_assignments" ADD COLUMN "has_substitute" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "teaching_assignments" ADD COLUMN "substitute_staff_id" uuid;--> statement-breakpoint
ALTER TABLE "teaching_assignments" ADD CONSTRAINT "teaching_assignments_substitute_staff_id_staff_id_fk" FOREIGN KEY ("substitute_staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;