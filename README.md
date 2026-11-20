# Rich Girl Prediction Dashboard

A personal NVIDIA (NASDAQ: NVDA) investment research and decision-support app for a long-term investor.
It combines a curated newsroom, official fundamentals, a skeptical AI analyst, a staged accumulation tracker and a risk radar with historical comparisons.

> "Don't chase the hype. Don't panic at the dip. Understand what changed, check the fundamentals, and follow the plan."

It is decision support, not financial advice. It never executes trades and never shows invented data: anything that has not been retrieved from a source is shown as unavailable.

## Features

| Area | What works |
|---|---|
| **Overview** | NVDA price with live / delayed / last-close / stale labelling, 1W/1M/YTD/1Y performance, 52-week range, distance from all-time high, volume, market session; price chart (1D to MAX, price / % change / drawdown, with your stage review levels); AI outlook; strategy snapshot; business metrics; valuation; market context with "market-wide vs company-specific" diagnosis; top news. Mobile layout prioritises price, AI outlook, news, strategy |
| **Newsroom** | NVIDIA newsroom + SEC filings (primary), Google News searches and Finnhub (aggregators) → duplicate removal, grouping into events, 7-level priority ranking, clickbait filtering, confirmed / reported / alleged / speculative labels, AI summary + "why it matters" + impact + confidence, filters (category, importance, sentiment, source, date, confirmed), "ask the AI about this" |
| **AI Analyst** | Chat with the required decision structure (short answer → what changed → meaning for NVIDIA → meaning for my strategy → what to monitor → sources and confidence), counterarguments, outlook assessments stored as memory with "what changed vs last time", thesis change log, citations validated against retrieved context |
| **My Strategy** | Setup flow, editable budget/currency/reserve/allocation/horizon, 5-stage balanced plan (edit, add, skip, complete, reset), transaction recording with fractional shares and fees, average price, cost basis, EUR/USD value, unrealised and realised P/L, remaining budget, direct + indirect (ETF) exposure with concentration warning, historical reference price and review levels (-10% … -50%), review-interval discipline, price alerts |
| **Scenario simulator** | Four scenarios (growth, correction, crash, fundamental deterioration) with adjustable assumptions, comparing "everything now", "balanced staged plan" and "wait for a correction"; charts, tables and plain-language takeaways, all labelled hypothetical |
| **Risk Radar** | Current decline vs all-time / 52-week high, peak-to-trough drawdown history computed from price data (dates, decline, duration, recovery), market vs company diagnosis, 28-indicator thesis checklist (9 computed from SEC data, the rest updated from evidence with mandatory source), editable historical case database (Enron, Wirecard, Nortel, Cisco 2000, Intel, NVIDIA's own drawdowns) with comparison tables that pull "NVIDIA today" live from the checklist |
| **Company Fundamentals** | 11 key metrics with latest / previous quarter / year ago / direction / plain-language explanation / unusual-development flags / source link; quarterly and annual statements; revenue, Data Center and margin charts; valuation (trailing P/E, P/S, EV/EBITDA, FCF yield) with own-history P/E chart and peers; price analysis (moving averages, volatility, support/resistance estimates, relative performance) |
| **Settings** | Integration status with last success/error, portfolio context (VWCE etc.), guidelines, notification preferences, news sources (enable/disable/add RSS), manual job runner + job log, CSV price import |
| **Notifications** | Earnings filings, high-importance events, thesis changes, price thresholds, stages becoming relevant, review reminders; optional e-mail |

## Tech stack

Next.js 16 (App Router, server actions, Turbopack) · React 19 · TypeScript · Tailwind CSS 4 · Recharts · Drizzle ORM · PostgreSQL (Supabase or any Postgres) or embedded PGlite for local use · Zod · Vitest. AI via Anthropic or any OpenAI-compatible API behind one interface (`src/lib/ai/provider.ts`).

```
src/
  app/            pages, server actions (actions.ts), API routes (chart data, cron)
  components/     UI kit, charts, dashboard widgets, chat, simulator
  lib/
    providers/    Twelve Data, Finnhub, FRED, SEC EDGAR (+ XBRL parser), RSS
    services/     market, fundamentals, news, strategy, risk, notifications, jobs, refresh
    calc/         pure, unit-tested logic: portfolio, drawdowns, valuation, scenarios, news dedupe
    ai/           provider abstraction, schemas, prompts, retrieval context, analyst
    db/           Drizzle schema, client, seed content
drizzle/          SQL migrations
scripts/          migrate, seed, refresh (CLI)
docs/             INTEGRATIONS.md
```

Data retrieval and AI interpretation are separate: providers write sourced, timestamped rows to the database; the AI only ever receives a context object built from those rows (`src/lib/ai/context.ts`).

## Run locally

Requirements: Node.js 20.9+ (22 recommended).

```bash
npm install
cp .env.example .env.local     # add whatever keys you have (all optional)
npm run dev                     # http://localhost:3000
```

With no `DATABASE_URL`, the app uses an embedded PostgreSQL (PGlite) stored in `./.data`; it migrates and seeds itself on first start. Open the app, run **Setup**, then press **Refresh data** (or Settings → Data updates).

Minimum useful configuration (all free):

1. `SEC_USER_AGENT="RichGirlDashboard you@example.com"`: fundamentals, filings, earnings releases (no key).
2. `TWELVE_DATA_API_KEY`: prices and history.
3. `FRED_API_KEY`: macro context and EUR/USD.
4. `ANTHROPIC_API_KEY` (or `AI_PROVIDER=openai` + `OPENAI_API_KEY`): AI summaries, outlook, chat.
5. Optional: `FINNHUB_API_KEY` (market status, extra news), Resend for e-mail.

No market-data key yet? Import a daily price CSV (Date, Close) in Settings to get charts and drawdowns from real data.

## Database and migrations

- **Local (default):** nothing to do; PGlite migrates automatically (`AUTO_MIGRATE=false` disables).
- **PostgreSQL / Supabase:** set `DATABASE_URL` (Supabase: Project Settings → Database → connection string, pooler URI). Pending migrations are applied automatically when the app starts (`AUTO_MIGRATE=false` turns this off). To set up or migrate manually:

```bash
npm run db:setup       # applies drizzle/*.sql and seeds defaults (idempotent)
```

- **Changing the schema:** edit `src/lib/db/schema.ts`, run `npm run db:generate` to create a new SQL migration, then `npm run db:migrate`.
- Seeding never inserts market or financial values. It creates your profile, the default strategy (with the brief's historical reference price, clearly labelled), data-source definitions, risk indicators (as "insufficient data") and the historical case notes.

## Scheduled updates

`GET /api/cron/refresh` with header `Authorization: Bearer $CRON_SECRET` runs whatever is due: quotes every 15 min in US sessions, history, news every 30 min, macro and fundamentals every 12 h, AI outlook daily (or sooner after high-importance news). `?job=news` runs one job.

- **Local:** `npm run refresh` (what's due), `npm run refresh -- all`, or `npm run refresh -- news`.
- **GitHub Actions (free):** `.github/workflows/refresh.yml` calls the endpoint every 30 minutes (every 15 would exceed the 2000 free minutes/month on a private repo; use cron-job.org for that). Add repository secrets `APP_URL` and `CRON_SECRET`, and a repository variable `REFRESH_ENABLED=true`.
- **Vercel Cron:** `vercel.json` includes a daily run (Hobby plan limit). On Pro you can change it to `*/15 * * * *`.

## Deploying

1. Create a Supabase (or other Postgres) database and run `npm run db:setup` against it locally.
2. Deploy to Vercel (or any Node host) with the same environment variables, plus `APP_PASSWORD`, `SESSION_SECRET` (long random string) and `CRON_SECRET`.
3. Do not use PGlite on serverless hosts: their file system is not persistent.
4. If a page shows "Something went wrong", open `/api/health` (after logging in). Production builds hide error messages; this page shows the real database error, missing tables and missing configuration.

## Security

Keys only in server environment variables; single-user password gate (`APP_PASSWORD`, HMAC-signed httpOnly cookie) protecting all pages and API routes except the secret-protected cron route; Zod validation on every server action; in-memory rate limits on login, refresh, AI outlook and chat; API keys redacted from stored error messages; no brokerage credentials or account numbers stored.

## Tests

```bash
npm test          # unit tests: SEC XBRL parsing, portfolio maths, drawdowns, news dedupe/classification, scenarios
npm run typecheck
npm run build
```

## Known limitations

- **Not verified against live APIs from the build environment.** Network access to the providers was blocked where this was built, so provider integrations were written against their documented formats, parsers were tested with fixtures, and the UI was tested with synthetic data in a throwaway database. Expect to fix small format mismatches on first real run; Settings → Integrations and the job log show any errors.
- Data Center revenue relies on a best-effort parser of NVIDIA's press release wording; check it, or enter it manually with a source.
- Historical P/E is approximate (quarter-end close × diluted shares ÷ TTM net income) and only goes back as far as stored price history.
- Market session without Finnhub is estimated (no holiday calendar).
- Forward P/E, analyst estimates and price targets are not shown (need a licensed source).
- News uses headlines and feed excerpts only; paywalled articles are not read.
- Indirect ETF exposure needs you to enter each ETF's NVIDIA weight from the issuer's site.
- Rate limits are per server instance (in memory).
- Single user. Multi-user would need real authentication (e.g. Supabase Auth) and per-user scoping of the queries that currently use `USER_ID = 1`.

## Not yet implemented

- Push notifications (in-app and e-mail work).
- AI suggesting updates to manual risk indicators for one-click approval (indicators are updated manually with a source, or computed).
- A demo mode (intentionally left out so sample data can never mix with real records; tests use separate fixture databases).
- Insider-transaction parsing (Form 4 filings appear as news items but buy/sell amounts are not extracted).
- Customer-concentration extraction from 10-Q text.

## Suggested next steps

1. Add keys, run all jobs once, and compare a few numbers with NVIDIA's latest 10-Q and press release.
2. Fill in ETF holdings and your other investments in Settings so concentration warnings are meaningful.
3. Update the manual indicators (export restrictions, regulatory investigations, cloud capex) from primary sources.
4. Add an estimates provider for forward P/E and analyst targets.
5. Parse Form 4 filings to separate planned insider sales from discretionary ones.
6. Add Supabase Auth if anyone else should use it.
