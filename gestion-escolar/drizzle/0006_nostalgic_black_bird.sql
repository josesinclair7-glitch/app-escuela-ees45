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
--> statement-breakpoint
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
--> statement-breakpoint
ALTER TABLE "absence_threshold_alerts" ADD CONSTRAINT "absence_threshold_alerts_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absence_threshold_alerts" ADD CONSTRAINT "absence_threshold_alerts_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absence_threshold_alerts" ADD CONSTRAINT "absence_threshold_alerts_announcement_id_announcements_id_fk" FOREIGN KEY ("announcement_id") REFERENCES "public"."announcements"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absence_threshold_alerts" ADD CONSTRAINT "absence_threshold_alerts_triggered_by_users_id_fk" FOREIGN KEY ("triggered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_day_events" ADD CONSTRAINT "school_day_events_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_day_events" ADD CONSTRAINT "school_day_events_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "school_day_events" ADD CONSTRAINT "school_day_events_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "absence_threshold_unique" ON "absence_threshold_alerts" USING btree ("school_year_id","student_id","threshold");--> statement-breakpoint
CREATE INDEX "absence_threshold_stu_idx" ON "absence_threshold_alerts" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "school_day_events_cycle_date" ON "school_day_events" USING btree ("school_year_id","date");