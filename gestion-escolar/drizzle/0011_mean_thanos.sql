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
--> statement-breakpoint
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
--> statement-breakpoint
ALTER TABLE "exam_boards" ADD COLUMN "board_category" text DEFAULT 'regular' NOT NULL;--> statement-breakpoint
ALTER TABLE "exam_boards" ADD COLUMN "custom_subject_name" text;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "graduation_year" integer;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "is_historical_external" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "student_id" uuid;--> statement-breakpoint
ALTER TABLE "completa_carrera_requests" ADD CONSTRAINT "completa_carrera_requests_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cycle_historical_snapshots" ADD CONSTRAINT "cycle_historical_snapshots_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcc_req_stu_idx" ON "completa_carrera_requests" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "mcc_req_dni_idx" ON "completa_carrera_requests" USING btree ("dni");