CREATE TABLE "ai_assessments" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"outlook" text,
	"risk_level" text,
	"thesis_status" text,
	"strategy_action" text,
	"confidence" text,
	"summary" text,
	"payload" jsonb NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"data_as_of" timestamp with time zone,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"previous_assessment_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "alert_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"kind" text NOT NULL,
	"threshold" double precision NOT NULL,
	"note" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_triggered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"thread_id" text NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"structured" jsonb,
	"assessment_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "data_sources" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"url" text,
	"reliability" text DEFAULT 'reputable' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"is_custom" boolean DEFAULT false NOT NULL,
	"last_success_at" timestamp with time zone,
	"last_attempt_at" timestamp with time zone,
	"last_error" text,
	"last_error_at" timestamp with time zone,
	CONSTRAINT "data_sources_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "financial_metrics" (
	"id" serial PRIMARY KEY NOT NULL,
	"symbol" text NOT NULL,
	"metric" text NOT NULL,
	"period_type" text NOT NULL,
	"fiscal_year" integer NOT NULL,
	"fiscal_quarter" integer,
	"period_start" date,
	"period_end" date NOT NULL,
	"value" double precision NOT NULL,
	"unit" text DEFAULT 'USD' NOT NULL,
	"derived" boolean DEFAULT false NOT NULL,
	"source" text NOT NULL,
	"source_url" text,
	"form" text,
	"filed_at" date,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "historical_cases" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"company" text NOT NULL,
	"period" text NOT NULL,
	"case_type" text NOT NULL,
	"what_happened" text NOT NULL,
	"main_causes" text DEFAULT '' NOT NULL,
	"early_warning_signs" text DEFAULT '' NOT NULL,
	"financial_indicators" text DEFAULT '' NOT NULL,
	"governance_factors" text DEFAULT '' NOT NULL,
	"stock_consequences" text DEFAULT '' NOT NULL,
	"resolution" text DEFAULT '' NOT NULL,
	"what_to_monitor" text DEFAULT '' NOT NULL,
	"key_differences" text DEFAULT '' NOT NULL,
	"comparison" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_seed" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "historical_cases_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "macro_observations" (
	"id" serial PRIMARY KEY NOT NULL,
	"series_id" text NOT NULL,
	"date" date NOT NULL,
	"value" double precision NOT NULL,
	"source" text NOT NULL,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "news_articles" (
	"id" serial PRIMARY KEY NOT NULL,
	"event_id" integer,
	"url" text NOT NULL,
	"canonical_url" text NOT NULL,
	"title" text NOT NULL,
	"normalized_title" text NOT NULL,
	"publisher" text NOT NULL,
	"source_key" text NOT NULL,
	"is_primary_source" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"original_summary" text,
	CONSTRAINT "news_articles_canonical_url_unique" UNIQUE("canonical_url")
);
--> statement-breakpoint
CREATE TABLE "news_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"tokens" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"category" text NOT NULL,
	"priority_rank" integer DEFAULT 7 NOT NULL,
	"importance" text DEFAULT 'low' NOT NULL,
	"importance_score" integer DEFAULT 0 NOT NULL,
	"impact" text,
	"confidence" text,
	"verification" text DEFAULT 'reported' NOT NULL,
	"ai_summary" text,
	"why_it_matters" text,
	"details" text,
	"ai_model" text,
	"ai_processed_at" timestamp with time zone,
	"ai_error" text,
	"first_published_at" timestamp with time zone NOT NULL,
	"last_published_at" timestamp with time zone NOT NULL,
	"article_count" integer DEFAULT 1 NOT NULL,
	"has_primary_source" boolean DEFAULT false NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"importance" text NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"link" text,
	"dedupe_key" text NOT NULL,
	"read_at" timestamp with time zone,
	"emailed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_dedupe_key_unique" UNIQUE("dedupe_key")
);
--> statement-breakpoint
CREATE TABLE "portfolio_snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL,
	"shares" double precision NOT NULL,
	"price_usd" double precision,
	"market_value_usd" double precision,
	"market_value_eur" double precision,
	"cost_basis_eur" double precision NOT NULL,
	"direct_pct" double precision,
	"indirect_pct" double precision,
	"total_pct" double precision
);
--> statement-breakpoint
CREATE TABLE "price_bars" (
	"id" serial PRIMARY KEY NOT NULL,
	"symbol" text NOT NULL,
	"interval" text NOT NULL,
	"ts" timestamp with time zone NOT NULL,
	"open" double precision,
	"high" double precision,
	"low" double precision,
	"close" double precision NOT NULL,
	"volume" bigint,
	"source" text NOT NULL,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quotes" (
	"symbol" text PRIMARY KEY NOT NULL,
	"price" double precision NOT NULL,
	"change" double precision,
	"change_pct" double precision,
	"open" double precision,
	"high" double precision,
	"low" double precision,
	"prev_close" double precision,
	"volume" bigint,
	"fifty_two_week_high" double precision,
	"fifty_two_week_low" double precision,
	"currency" text DEFAULT 'USD' NOT NULL,
	"is_market_open" boolean,
	"as_of" timestamp with time zone NOT NULL,
	"source" text NOT NULL,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk_indicators" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"group" text NOT NULL,
	"name" text NOT NULL,
	"why_it_matters" text NOT NULL,
	"latest_value" text,
	"previous_value" text,
	"direction" text DEFAULT 'unknown' NOT NULL,
	"status" text DEFAULT 'insufficient_data' NOT NULL,
	"is_auto" boolean DEFAULT false NOT NULL,
	"source" text,
	"source_url" text,
	"data_date" date,
	"notes" text,
	"updated_at" timestamp with time zone,
	CONSTRAINT "risk_indicators_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "scheduled_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"job" text NOT NULL,
	"trigger" text DEFAULT 'manual' NOT NULL,
	"status" text NOT NULL,
	"message" text,
	"items_processed" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "strategies" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'balanced' NOT NULL,
	"symbol" text DEFAULT 'NVDA' NOT NULL,
	"total_budget" numeric(20, 6) NOT NULL,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"min_cash_reserve" numeric(20, 6) DEFAULT 0 NOT NULL,
	"max_allocation_pct" double precision DEFAULT 5 NOT NULL,
	"horizon_years" integer DEFAULT 25 NOT NULL,
	"reference_price" numeric(20, 6),
	"reference_price_at" timestamp with time zone,
	"reference_note" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "strategy_stages" (
	"id" serial PRIMARY KEY NOT NULL,
	"strategy_id" integer NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"purpose" text DEFAULT '' NOT NULL,
	"planned_amount" numeric(20, 6) NOT NULL,
	"trigger_type" text DEFAULT 'manual' NOT NULL,
	"price_decline_pct" double precision,
	"fundamental_condition" text,
	"planned_date" date,
	"status" text DEFAULT 'pending' NOT NULL,
	"notes" text,
	"completed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "thesis_changes" (
	"id" serial PRIMARY KEY NOT NULL,
	"assessment_id" integer NOT NULL,
	"previous_assessment_id" integer,
	"from_outlook" text,
	"to_outlook" text,
	"from_thesis" text,
	"to_thesis" text,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"strategy_id" integer,
	"stage_id" integer,
	"symbol" text DEFAULT 'NVDA' NOT NULL,
	"side" text DEFAULT 'buy' NOT NULL,
	"trade_date" date NOT NULL,
	"shares" numeric(24, 10) NOT NULL,
	"price_per_share" numeric(20, 6) NOT NULL,
	"price_currency" text DEFAULT 'USD' NOT NULL,
	"total_amount" numeric(20, 6) NOT NULL,
	"currency" text DEFAULT 'EUR' NOT NULL,
	"fees" numeric(20, 6) DEFAULT 0 NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"location" text DEFAULT 'Estonia' NOT NULL,
	"platform" text DEFAULT 'Lightyear' NOT NULL,
	"base_currency" text DEFAULT 'EUR' NOT NULL,
	"horizon_years" integer DEFAULT 25 NOT NULL,
	"max_drawdown_tolerance_pct" integer DEFAULT 35 NOT NULL,
	"monthly_capacity_min" numeric(20, 6) DEFAULT 200 NOT NULL,
	"monthly_capacity_max" numeric(20, 6) DEFAULT 500 NOT NULL,
	"experience" text DEFAULT 'Relatively new individual investor' NOT NULL,
	"other_holdings_value_eur" numeric(20, 6) DEFAULT 0 NOT NULL,
	"etf_holdings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cash_outside_plan_eur" numeric(20, 6) DEFAULT 0 NOT NULL,
	"target_allocation_min_pct" double precision DEFAULT 3 NOT NULL,
	"target_allocation_max_pct" double precision DEFAULT 5 NOT NULL,
	"concentration_warning_pct" double precision DEFAULT 10 NOT NULL,
	"review_interval_days" integer DEFAULT 21 NOT NULL,
	"notify_min_importance" text DEFAULT 'high' NOT NULL,
	"email_notifications" boolean DEFAULT false NOT NULL,
	"onboarded_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_settings_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"display_name" text DEFAULT 'Investor' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "news_articles" ADD CONSTRAINT "news_articles_event_id_news_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."news_events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_snapshots" ADD CONSTRAINT "portfolio_snapshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategies" ADD CONSTRAINT "strategies_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategy_stages" ADD CONSTRAINT "strategy_stages_strategy_id_strategies_id_fk" FOREIGN KEY ("strategy_id") REFERENCES "public"."strategies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "thesis_changes" ADD CONSTRAINT "thesis_changes_assessment_id_ai_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."ai_assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_strategy_id_strategies_id_fk" FOREIGN KEY ("strategy_id") REFERENCES "public"."strategies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_stage_id_strategy_stages_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."strategy_stages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assess_kind_time" ON "ai_assessments" USING btree ("kind","created_at");--> statement-breakpoint
CREATE INDEX "chat_thread" ON "chat_messages" USING btree ("thread_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "fin_unique" ON "financial_metrics" USING btree ("symbol","metric","period_type","period_end","source");--> statement-breakpoint
CREATE INDEX "fin_lookup" ON "financial_metrics" USING btree ("symbol","metric");--> statement-breakpoint
CREATE UNIQUE INDEX "macro_unique" ON "macro_observations" USING btree ("series_id","date");--> statement-breakpoint
CREATE INDEX "articles_norm" ON "news_articles" USING btree ("normalized_title");--> statement-breakpoint
CREATE INDEX "articles_event" ON "news_articles" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "events_time" ON "news_events" USING btree ("last_published_at");--> statement-breakpoint
CREATE UNIQUE INDEX "bars_unique" ON "price_bars" USING btree ("symbol","interval","ts");--> statement-breakpoint
CREATE INDEX "bars_lookup" ON "price_bars" USING btree ("symbol","interval");--> statement-breakpoint
CREATE INDEX "jobs_time" ON "scheduled_jobs" USING btree ("job","started_at");--> statement-breakpoint
CREATE INDEX "stages_strategy_idx" ON "strategy_stages" USING btree ("strategy_id");--> statement-breakpoint
CREATE INDEX "tx_user_idx" ON "transactions" USING btree ("user_id");