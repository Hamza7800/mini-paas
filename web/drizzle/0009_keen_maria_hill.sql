CREATE TABLE "env_vars" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"key" text NOT NULL,
	"value" text NOT NULL,
	"is_secret" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "build_logs" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "env_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "env_vars" ADD CONSTRAINT "env_vars_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "env_vars_project_key_idx" ON "env_vars" USING btree ("project_id","key");--> statement-breakpoint
CREATE INDEX "env_vars_project_idx" ON "env_vars" USING btree ("project_id");