# Data sources and integrations

Rules the app follows for every integration:

- Keys stay on the server (environment variables). Nothing secret is sent to the browser.
- Every stored value keeps its source, the provider's timestamp and when it was retrieved.
- If a provider fails, the last valid data stays visible, its source is marked as failing in Settings, freshness badges turn **Stale**, and nothing is substituted.
- No provider is assumed to be unlimited, real-time or licensed for redistribution. This is a personal research tool.

Provider limits change. Check the linked pricing pages before relying on the numbers below (last reviewed November 2026).

---

## 1. Twelve Data (primary market data)

| | |
|---|---|
| Data | NVDA and SOXX quotes (price, change, volume, 52-week range), daily + weekly history (split-adjusted), 5-minute intraday bars for the 1D chart, AMD/AVGO/INTC quotes for peer valuation |
| Endpoints | `GET https://api.twelvedata.com/quote?symbol=NVDA&apikey=…`, `GET /time_series?symbol=NVDA&interval=1day|1week|5min&outputsize=5000&start_date=…` |
| Auth | `TWELVE_DATA_API_KEY` |
| Free tier | Basic plan: 800 API credits/day, 8 credits/minute. US equities included |
| Paid | Grow/Pro plans for more credits and extended history/WebSocket |
| Rate limits | The app throttles itself to 8 calls/minute (`TWELVE_DATA_CREDITS_PER_MINUTE` to change) |
| Update frequency | Quotes every 15 min during US sessions (2 credits/run); history every 15 min in session, every 6 h otherwise (incremental) |
| Freshness | Labelled **Live** only if the market is open and the provider's own price timestamp is < 3 min old; **Delayed** < 30 min; **Last close** when closed; otherwise **Stale** |
| Fallback | Finnhub quote; for history, CSV import in Settings |

## 2. Finnhub (fallback quote, market status, news)

| | |
|---|---|
| Data | Quote fallback (no volume/52w), US market session (`pre-market`/`regular`/`post-market`), NVDA company news |
| Endpoints | `/api/v1/quote`, `/api/v1/stock/market-status?exchange=US`, `/api/v1/company-news?symbol=NVDA&from=…&to=…` |
| Auth | `FINNHUB_API_KEY` |
| Free tier | 60 calls/minute; candles (history) are not on the free tier |
| Paid | Required for candles, estimates, price targets |
| Update frequency | Market status cached 5 min; news every 30 min |
| Fallback | Without Finnhub, market session is *estimated* from the New York clock (no holiday calendar) and labelled "estimated" |

## 3. FRED (macro, FX)

| | |
|---|---|
| Data | `DGS10`, `DGS2` (Treasury yields), `VIXCLS` (VIX), `NASDAQCOM`, `SP500`, `DEXUSEU` (USD per EUR, used to value the position in EUR) |
| Endpoint | `GET https://api.stlouisfed.org/fred/series/observations?series_id=…&api_key=…&file_type=json&observation_start=…` |
| Auth | `FRED_API_KEY` (free) |
| Free tier | Free; reasonable-use limits (~120 requests/minute) |
| Update frequency | Every 12 h. Data is daily and published with ~1 business day lag; labelled as such |
| Fallback | Without FX, the position is shown in USD and the EUR value is marked unavailable |

## 4. SEC EDGAR (official fundamentals and filings)

| | |
|---|---|
| Data | XBRL company facts (revenue, gross profit, operating income, net income, EPS, cash flow, capex, D&A, cash, securities, debt, inventory, receivables, shares) for NVDA and peers (AMD, AVGO, INTC); recent filings (8-K, 10-Q, 10-K, Form 4/144, proxy); earnings press releases (exhibit 99.1) |
| Endpoints | `https://data.sec.gov/api/xbrl/companyfacts/CIK0001045810.json`, `https://data.sec.gov/submissions/CIK0001045810.json`, `https://www.sec.gov/Archives/edgar/data/1045810/<accession>/index.json` |
| Auth | No key. **`SEC_USER_AGENT` is required** ("AppName your-email@example.com") per SEC fair-access policy |
| Limits | Max 10 requests/second |
| Update frequency | Every 12 h (filings show up in news every 30 min) |
| Notes | Quarter values for cash-flow items and Q4 are **derived** (YTD differences, FY minus Q1-Q3) and flagged in the UI. Data Center revenue is not in XBRL company facts; it is parsed best-effort from the earnings press release and can be entered manually with a source URL |
| Fallback | Manual entry for segment data; last stored values remain if SEC is unreachable |

## 5. News feeds (RSS)

| Source | URL | Reliability |
|---|---|---|
| NVIDIA Newsroom | `https://nvidianews.nvidia.com/releases.xml` | Primary |
| SEC filings | (submissions API above) | Primary |
| Google News searches (NVIDIA, AI capex, competition, regulation) | `https://news.google.com/rss/search?q=…` | Aggregator: links to the original publisher (Reuters, Bloomberg, FT, CNBC, WSJ, AP…) |
| Finnhub company news | API above | Aggregator |

- Auth: none (except Finnhub).
- Limits: be polite; the app fetches each feed at most every 30 minutes.
- Custom feeds can be added/disabled in Settings.
- Processing: URL canonicalisation → exact duplicate removal → normalised-title matching → grouping into events (token Jaccard ≥ 0.5 within 72 h) → rule-based category/priority/verification → optional AI assessment.
- Paywalled outlets: only headlines/excerpts from feeds are used; the AI is told not to infer beyond them.
- Not used: social media, anonymous blogs.

## 6. AI provider

| | |
|---|---|
| Use | News summaries/classification, investment outlook, analyst chat |
| Providers | `AI_PROVIDER=anthropic` (default, Messages API with forced tool use for structured output) or `openai` (Chat Completions with JSON schema; works with OpenAI-compatible endpoints via `OPENAI_BASE_URL`) |
| Auth | `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`; model via `ANTHROPIC_MODEL` / `OPENAI_MODEL` |
| Cost | Usage-based. Roughly: one outlook ≈ 15-25k input tokens; news enrichment batches of 6 events |
| Limits in app | Chat 30/hour, outlook 5/hour (manual), automatic outlook max once per 24 h (or earlier after high-importance news, at most every 2 h) |
| Separate models | `OPENAI_NEWS_MODEL` / `ANTHROPIC_NEWS_MODEL` use a cheaper model for news; outlook and chat use `*_MODEL` |
| Daily caps | `AI_DAILY_LIMIT` (outlook + chat) and `AI_NEWS_DAILY_LIMIT` (news), counted per Pacific-time day in the `ai_usage` table; usage shown in Settings |
| Free option | Google Gemini free tier via its OpenAI-compatible endpoint. See `.env.example`. If the endpoint rejects the JSON schema format, the app falls back to JSON mode with the schema in the prompt |
| Guardrails | The model only receives a retrieved, freshness-labelled context object; outputs are schema-validated; citations to IDs not in the context are removed and reported |

## 7. E-mail (optional): Resend

`RESEND_API_KEY`, `NOTIFY_EMAIL_TO`, `NOTIFY_EMAIL_FROM` (verified domain), optional `APP_URL` for links. Free tier ~100 e-mails/day. Enable in Settings. In-app notifications work without it.

## Not integrated (and why)

- **Forward P/E, analyst estimates and price targets**: need a licensed estimates feed (e.g. Financial Modeling Prep or Finnhub paid tiers). The UI says "not available" instead of guessing. Add a provider in `src/lib/providers/` and surface it in `getValuationView`.
- **Lightyear**: no public API. Transactions are entered manually.
- **Bloomberg / Reuters / FT APIs**: commercial licences. Their articles appear through RSS aggregators with links to the original.
- **CBOE**: VIX comes from FRED instead.
