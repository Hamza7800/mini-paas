ALTER TABLE "deployments" ADD COLUMN "image_tag" text;--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "image_digest" text;--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "git_commit" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "active_deployment_id" text;