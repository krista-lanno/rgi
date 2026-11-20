CREATE TABLE "ai_usage" (
	"id" serial PRIMARY KEY NOT NULL,
	"day" date NOT NULL,
	"model" text NOT NULL,
	"purpose" text NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "ai_usage_unique" ON "ai_usage" USING btree ("day","model","purpose");