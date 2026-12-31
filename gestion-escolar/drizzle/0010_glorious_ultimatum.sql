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
--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "data_updated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "data_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "data_updated_by" uuid;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "origin_school" text;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "destination_school" text;--> statement-breakpoint
ALTER TABLE "students" ADD COLUMN "exit_date" date;--> statement-breakpoint
ALTER TABLE "staff_cargos" ADD CONSTRAINT "staff_cargos_school_year_id_school_years_id_fk" FOREIGN KEY ("school_year_id") REFERENCES "public"."school_years"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_cargos" ADD CONSTRAINT "staff_cargos_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_cargos" ADD CONSTRAINT "staff_cargos_substitute_staff_id_staff_id_fk" FOREIGN KEY ("substitute_staff_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_cargos_cat_idx" ON "staff_cargos" USING btree ("category");