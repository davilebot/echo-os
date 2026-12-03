ALTER TABLE "template_steps" ADD COLUMN "parallel" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "template_steps" ADD COLUMN "cadence" text DEFAULT 'apos_conclusao' NOT NULL;