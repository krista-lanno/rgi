import {
  pgTable,
  serial,
  integer,
  text,
  boolean,
  timestamp,
  date,
  numeric,
  doublePrecision,
  jsonb,
  uniqueIndex,
  index,
  bigint,
} from "drizzle-orm/pg-core";

const money = (name: string) => numeric(name, { precision: 20, scale: 6, mode: "number" });
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

// ---------------------------------------------------------------- users & settings

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  displayName: text("display_name").notNull().default("Investor"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export type EtfHolding = { ticker: string; valueEur: number; nvdaWeightPct: number; weightSource?: string; weightAsOf?: string };

export const userSettings = pgTable("user_settings", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }).unique(),
  location: text("location").notNull().default("Estonia"),
  platform: text("platform").notNull().default("Lightyear"),
  baseCurrency: text("base_currency").notNull().default("EUR"),
  horizonYears: integer("horizon_years").notNull().default(25),
  maxDrawdownTolerancePct: integer("max_drawdown_tolerance_pct").notNull().default(35),
  monthlyCapacityMin: money("monthly_capacity_min").notNull().default(200),
  monthlyCapacityMax: money("monthly_capacity_max").notNull().default(500),
  experience: text("experience").notNull().default("Relatively new individual investor"),
  // Portfolio context (manual, Lightyear is not connected)
  otherHoldingsValueEur: money("other_holdings_value_eur").notNull().default(0), // individual stocks excl. NVDA & ETFs
  etfHoldings: jsonb("etf_holdings").$type<EtfHolding[]>().notNull().default([]),
  cashOutsidePlanEur: money("cash_outside_plan_eur").notNull().default(0),
  targetAllocationMinPct: doublePrecision("target_allocation_min_pct").notNull().default(3),
  targetAllocationMaxPct: doublePrecision("target_allocation_max_pct").notNull().default(5),
  concentrationWarningPct: doublePrecision("concentration_warning_pct").notNull().default(10),
  reviewIntervalDays: integer("review_interval_days").notNull().default(21),
  notifyMinImportance: text("notify_min_importance").notNull().default("high"), // low|medium|high
  emailNotifications: boolean("email_notifications").notNull().default(false),
  onboardedAt: ts("onboarded_at"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

// ---------------------------------------------------------------- strategy

export const strategies = pgTable("strategies", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  kind: text("kind").notNull().default("balanced"), // balanced | custom
  symbol: text("symbol").notNull().default("NVDA"),
  totalBudget: money("total_budget").notNull(),
  currency: text("currency").notNull().default("EUR"),
  minCashReserve: money("min_cash_reserve").notNull().default(0),
  maxAllocationPct: doublePrecision("max_allocation_pct").notNull().default(5),
  horizonYears: integer("horizon_years").notNull().default(25),
  referencePrice: money("reference_price"),
  referencePriceAt: ts("reference_price_at"),
  referenceNote: text("reference_note"),
  isActive: boolean("is_active").notNull().default(true),
  lastReviewedAt: ts("last_reviewed_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const strategyStages = pgTable(
  "strategy_stages",
  {
    id: serial("id").primaryKey(),
    strategyId: integer("strategy_id").notNull().references(() => strategies.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    name: text("name").notNull(),
    purpose: text("purpose").notNull().default(""),
    plannedAmount: money("planned_amount").notNull(),
    triggerType: text("trigger_type").notNull().default("manual"), // time | price | fundamental | reserve | manual
    priceDeclinePct: doublePrecision("price_decline_pct"), // decline from reference price
    fundamentalCondition: text("fundamental_condition"),
    plannedDate: date("planned_date", { mode: "string" }),
    status: text("status").notNull().default("pending"), // pending | ready | completed | skipped | available
    notes: text("notes"),
    completedAt: ts("completed_at"),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("stages_strategy_idx").on(t.strategyId)],
);

export const transactions = pgTable(
  "transactions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    strategyId: integer("strategy_id").references(() => strategies.id, { onDelete: "set null" }),
    stageId: integer("stage_id").references(() => strategyStages.id, { onDelete: "set null" }),
    symbol: text("symbol").notNull().default("NVDA"),
    side: text("side").notNull().default("buy"), // buy | sell
    tradeDate: date("trade_date", { mode: "string" }).notNull(),
    shares: numeric("shares", { precision: 24, scale: 10, mode: "number" }).notNull(),
    pricePerShare: money("price_per_share").notNull(), // in priceCurrency
    priceCurrency: text("price_currency").notNull().default("USD"),
    totalAmount: money("total_amount").notNull(), // what left/entered the account, excl. fees, in `currency`
    currency: text("currency").notNull().default("EUR"),
    fees: money("fees").notNull().default(0), // in `currency`
    notes: text("notes"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("tx_user_idx").on(t.userId)],
);

export const portfolioSnapshots = pgTable("portfolio_snapshots", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  takenAt: ts("taken_at").notNull().defaultNow(),
  shares: doublePrecision("shares").notNull(),
  priceUsd: doublePrecision("price_usd"),
  marketValueUsd: doublePrecision("market_value_usd"),
  marketValueEur: doublePrecision("market_value_eur"),
  costBasisEur: doublePrecision("cost_basis_eur").notNull(),
  directPct: doublePrecision("direct_pct"),
  indirectPct: doublePrecision("indirect_pct"),
  totalPct: doublePrecision("total_pct"),
});

// ---------------------------------------------------------------- data sources & market data

export const dataSources = pgTable("data_sources", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // market | fundamentals | macro | news | filings | ai
  url: text("url"),
  reliability: text("reliability").notNull().default("reputable"), // primary | reputable | aggregator | other
  enabled: boolean("enabled").notNull().default(true),
  isCustom: boolean("is_custom").notNull().default(false),
  lastSuccessAt: ts("last_success_at"),
  lastAttemptAt: ts("last_attempt_at"),
  lastError: text("last_error"),
  lastErrorAt: ts("last_error_at"),
});

export const quotes = pgTable("quotes", {
  symbol: text("symbol").primaryKey(),
  price: doublePrecision("price").notNull(),
  change: doublePrecision("change"),
  changePct: doublePrecision("change_pct"),
  open: doublePrecision("open"),
  high: doublePrecision("high"),
  low: doublePrecision("low"),
  prevClose: doublePrecision("prev_close"),
  volume: bigint("volume", { mode: "number" }),
  fiftyTwoWeekHigh: doublePrecision("fifty_two_week_high"),
  fiftyTwoWeekLow: doublePrecision("fifty_two_week_low"),
  currency: text("currency").notNull().default("USD"),
  isMarketOpen: boolean("is_market_open"),
  asOf: ts("as_of").notNull(), // provider timestamp of the price
  source: text("source").notNull(),
  retrievedAt: ts("retrieved_at").notNull().defaultNow(),
});

export const priceBars = pgTable(
  "price_bars",
  {
    id: serial("id").primaryKey(),
    symbol: text("symbol").notNull(),
    interval: text("interval").notNull(), // 1day | 1week | 5min
    ts: ts("ts").notNull(),
    open: doublePrecision("open"),
    high: doublePrecision("high"),
    low: doublePrecision("low"),
    close: doublePrecision("close").notNull(),
    volume: bigint("volume", { mode: "number" }),
    source: text("source").notNull(),
    retrievedAt: ts("retrieved_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("bars_unique").on(t.symbol, t.interval, t.ts), index("bars_lookup").on(t.symbol, t.interval)],
);

export const macroObservations = pgTable(
  "macro_observations",
  {
    id: serial("id").primaryKey(),
    seriesId: text("series_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    value: doublePrecision("value").notNull(),
    source: text("source").notNull(),
    retrievedAt: ts("retrieved_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("macro_unique").on(t.seriesId, t.date)],
);

export const financialMetrics = pgTable(
  "financial_metrics",
  {
    id: serial("id").primaryKey(),
    symbol: text("symbol").notNull(),
    metric: text("metric").notNull(),
    periodType: text("period_type").notNull(), // quarter | annual | instant
    fiscalYear: integer("fiscal_year").notNull(),
    fiscalQuarter: integer("fiscal_quarter"), // 1-4, null for annual
    periodStart: date("period_start", { mode: "string" }),
    periodEnd: date("period_end", { mode: "string" }).notNull(),
    value: doublePrecision("value").notNull(),
    unit: text("unit").notNull().default("USD"),
    derived: boolean("derived").notNull().default(false), // e.g. Q4 = FY - (Q1..Q3)
    source: text("source").notNull(), // sec_edgar | earnings_release | manual
    sourceUrl: text("source_url"),
    form: text("form"),
    filedAt: date("filed_at", { mode: "string" }),
    retrievedAt: ts("retrieved_at").notNull().defaultNow(),
    note: text("note"),
  },
  (t) => [
    uniqueIndex("fin_unique").on(t.symbol, t.metric, t.periodType, t.periodEnd, t.source),
    index("fin_lookup").on(t.symbol, t.metric),
  ],
);

// ---------------------------------------------------------------- news

export const newsEvents = pgTable(
  "news_events",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    tokens: jsonb("tokens").$type<string[]>().notNull().default([]),
    category: text("category").notNull(), // nvidia | customers | competition | geopolitics | governance | macro
    priorityRank: integer("priority_rank").notNull().default(7), // 1 (earnings) .. 7 (minor)
    importance: text("importance").notNull().default("low"), // low | medium | high
    importanceScore: integer("importance_score").notNull().default(0),
    impact: text("impact"), // positive | negative | neutral (AI)
    confidence: text("confidence"), // low | medium | high (AI)
    verification: text("verification").notNull().default("reported"), // confirmed | reported | alleged | speculative
    aiSummary: text("ai_summary"),
    whyItMatters: text("why_it_matters"),
    details: text("details"),
    aiModel: text("ai_model"),
    aiProcessedAt: ts("ai_processed_at"),
    aiError: text("ai_error"),
    firstPublishedAt: ts("first_published_at").notNull(),
    lastPublishedAt: ts("last_published_at").notNull(),
    articleCount: integer("article_count").notNull().default(1),
    hasPrimarySource: boolean("has_primary_source").notNull().default(false),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("events_time").on(t.lastPublishedAt)],
);

export const newsArticles = pgTable(
  "news_articles",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id").references(() => newsEvents.id, { onDelete: "set null" }),
    url: text("url").notNull(),
    canonicalUrl: text("canonical_url").notNull().unique(),
    title: text("title").notNull(),
    normalizedTitle: text("normalized_title").notNull(),
    publisher: text("publisher").notNull(),
    sourceKey: text("source_key").notNull(),
    isPrimarySource: boolean("is_primary_source").notNull().default(false),
    publishedAt: ts("published_at").notNull(),
    retrievedAt: ts("retrieved_at").notNull().defaultNow(),
    originalSummary: text("original_summary"), // provider-supplied excerpt, NOT AI-generated
  },
  (t) => [index("articles_norm").on(t.normalizedTitle), index("articles_event").on(t.eventId)],
);

// ---------------------------------------------------------------- AI

export type SourceRef = { id: string; title: string; url?: string | null; publisher?: string | null; publishedAt?: string | null };

export const aiAssessments = pgTable(
  "ai_assessments",
  {
    id: serial("id").primaryKey(),
    kind: text("kind").notNull(), // outlook | chat | news
    outlook: text("outlook"), // positive | cautiously_positive | neutral | cautious | negative
    riskLevel: text("risk_level"), // low | moderate | elevated | high
    thesisStatus: text("thesis_status"),
    strategyAction: text("strategy_action"),
    confidence: text("confidence"),
    summary: text("summary"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    sources: jsonb("sources").$type<SourceRef[]>().notNull().default([]),
    dataAsOf: ts("data_as_of"),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    previousAssessmentId: integer("previous_assessment_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("assess_kind_time").on(t.kind, t.createdAt)],
);

export const thesisChanges = pgTable("thesis_changes", {
  id: serial("id").primaryKey(),
  assessmentId: integer("assessment_id").notNull().references(() => aiAssessments.id, { onDelete: "cascade" }),
  previousAssessmentId: integer("previous_assessment_id"),
  fromOutlook: text("from_outlook"),
  toOutlook: text("to_outlook"),
  fromThesis: text("from_thesis"),
  toThesis: text("to_thesis"),
  reason: text("reason"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: serial("id").primaryKey(),
    threadId: text("thread_id").notNull(),
    role: text("role").notNull(), // user | assistant
    content: text("content").notNull(),
    structured: jsonb("structured").$type<Record<string, unknown> | null>(),
    assessmentId: integer("assessment_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("chat_thread").on(t.threadId, t.createdAt)],
);

// ---------------------------------------------------------------- risk

export const riskIndicators = pgTable("risk_indicators", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  group: text("group").notNull(), // financial | industry | governance
  name: text("name").notNull(),
  whyItMatters: text("why_it_matters").notNull(),
  latestValue: text("latest_value"),
  previousValue: text("previous_value"),
  direction: text("direction").notNull().default("unknown"), // up | down | flat | unknown
  status: text("status").notNull().default("insufficient_data"), // healthy | watch | concerning | critical | insufficient_data
  isAuto: boolean("is_auto").notNull().default(false), // computed from retrieved data
  source: text("source"),
  sourceUrl: text("source_url"),
  dataDate: date("data_date", { mode: "string" }),
  notes: text("notes"),
  updatedAt: ts("updated_at"),
});

export type CaseComparisonRow = {
  indicator: string;
  indicatorKey?: string; // links to risk_indicators.key for the live "NVIDIA today" column
  historical: string;
  similarity: "low" | "medium" | "high" | "unknown";
  similarityNote?: string;
};

export const historicalCases = pgTable("historical_cases", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  company: text("company").notNull(),
  period: text("period").notNull(),
  caseType: text("case_type").notNull(), // fraud | valuation | competitive | nvidia_drawdown | other
  whatHappened: text("what_happened").notNull(),
  mainCauses: text("main_causes").notNull().default(""),
  earlyWarningSigns: text("early_warning_signs").notNull().default(""),
  financialIndicators: text("financial_indicators").notNull().default(""),
  governanceFactors: text("governance_factors").notNull().default(""),
  stockConsequences: text("stock_consequences").notNull().default(""),
  resolution: text("resolution").notNull().default(""),
  whatToMonitor: text("what_to_monitor").notNull().default(""),
  keyDifferences: text("key_differences").notNull().default(""),
  comparison: jsonb("comparison").$type<CaseComparisonRow[]>().notNull().default([]),
  isSeed: boolean("is_seed").notNull().default(false),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

// ---------------------------------------------------------------- notifications & jobs

export const alertRules = pgTable("alert_rules", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // price_below | price_above
  threshold: doublePrecision("threshold").notNull(),
  note: text("note"),
  enabled: boolean("enabled").notNull().default(true),
  lastTriggeredAt: ts("last_triggered_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(),
  type: text("type").notNull(), // earnings | guidance | customer | regulatory | governance | price | thesis | stage | data
  importance: text("importance").notNull(), // low | medium | high
  title: text("title").notNull(),
  body: text("body"),
  link: text("link"),
  dedupeKey: text("dedupe_key").notNull().unique(),
  readAt: ts("read_at"),
  emailedAt: ts("emailed_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const scheduledJobs = pgTable(
  "scheduled_jobs",
  {
    id: serial("id").primaryKey(),
    job: text("job").notNull(),
    trigger: text("trigger").notNull().default("manual"), // manual | cron
    status: text("status").notNull(), // running | success | partial | error
    message: text("message"),
    itemsProcessed: integer("items_processed").notNull().default(0),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
  },
  (t) => [index("jobs_time").on(t.job, t.startedAt)],
);

/** Requests per model per day, so free-tier quotas (e.g. Gemini) are never exceeded by background jobs. */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: serial("id").primaryKey(),
    day: date("day", { mode: "string" }).notNull(), // in America/Los_Angeles, matching Gemini's daily reset
    model: text("model").notNull(),
    purpose: text("purpose").notNull(), // analysis | news
    requests: integer("requests").notNull().default(0),
  },
  (t) => [uniqueIndex("ai_usage_unique").on(t.day, t.model, t.purpose)],
);
