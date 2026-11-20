import type { CaseComparisonRow } from "./schema";

/**
 * Seed content. Nothing here is live market data.
 * - The reference price comes from the user's initial brief and is labelled as a historical reference.
 * - Historical cases are editable research notes about well-documented past events.
 * - Risk indicators start as "insufficient_data" until real data or a manual review fills them.
 */

export const INITIAL_REFERENCE = {
  price: 136.85,
  at: new Date("2026-11-20T15:54:00Z"), // ~10:54 EST
  note: "Historical reference from the initial strategy brief (20 Nov 2026, ~10:54 EST). Not a live price and not a prediction. Reset it from the strategy page when you want a new reference point.",
};

export const DEFAULT_STAGES = [
  {
    name: "Initial purchase",
    purpose: "Establish a small initial position.",
    plannedAmount: 200,
    triggerType: "manual",
    priceDeclinePct: null,
    fundamentalCondition: null,
  },
  {
    name: "Second purchase",
    purpose: "Accumulate after a period of observation (review every 2-4 weeks).",
    plannedAmount: 200,
    triggerType: "time",
    priceDeclinePct: null,
    fundamentalCondition: "Thesis unchanged after 2-4 weeks of observation.",
  },
  {
    name: "Correction purchase",
    purpose: "Use a meaningful further decline, only if fundamentals remain healthy.",
    plannedAmount: 250,
    triggerType: "price",
    priceDeclinePct: 15,
    fundamentalCondition: "Revenue, Data Center growth and margins still healthy; decline looks market-driven, not company-specific deterioration.",
  },
  {
    name: "Confirmation purchase",
    purpose: "Invest after positive earnings or business confirmation.",
    plannedAmount: 200,
    triggerType: "fundamental",
    priceDeclinePct: null,
    fundamentalCondition: "Next quarterly results confirm revenue growth, Data Center growth and stable gross margin; guidance not cut.",
  },
  {
    name: "Reserve",
    purpose: "Keep available for a deeper correction or later reassessment.",
    plannedAmount: 150,
    triggerType: "reserve",
    priceDeclinePct: 30,
    fundamentalCondition: "Only if the investment thesis is still intact after a deep correction.",
  },
] as const;

export const DATA_SOURCES = [
  { key: "twelvedata", name: "Twelve Data", kind: "market", url: "https://twelvedata.com", reliability: "reputable" },
  { key: "finnhub", name: "Finnhub", kind: "market", url: "https://finnhub.io", reliability: "reputable" },
  { key: "fred", name: "FRED (St. Louis Fed)", kind: "macro", url: "https://fred.stlouisfed.org", reliability: "primary" },
  { key: "sec_companyfacts", name: "SEC EDGAR XBRL company facts", kind: "fundamentals", url: "https://data.sec.gov/api/xbrl/companyfacts/CIK0001045810.json", reliability: "primary" },
  { key: "sec_filings", name: "SEC EDGAR filings (NVIDIA)", kind: "filings", url: "https://data.sec.gov/submissions/CIK0001045810.json", reliability: "primary" },
  { key: "nvidia_newsroom", name: "NVIDIA Newsroom (press releases)", kind: "news", url: "https://nvidianews.nvidia.com/releases.xml", reliability: "primary" },
  { key: "finnhub_news", name: "Finnhub company news", kind: "news", url: "https://finnhub.io/docs/api/company-news", reliability: "aggregator" },
  { key: "gnews_nvidia", name: "Google News: NVIDIA", kind: "news", url: "https://news.google.com/rss/search?q=NVIDIA+OR+NVDA+when:7d&hl=en-US&gl=US&ceid=US:en", reliability: "aggregator" },
  { key: "gnews_customers", name: "Google News: AI capex (MSFT, AMZN, GOOGL, META, ORCL, OpenAI)", kind: "news", url: "https://news.google.com/rss/search?q=(Microsoft+OR+Amazon+OR+Alphabet+OR+Meta+OR+Oracle+OR+OpenAI)+(capex+OR+%22capital+expenditure%22+OR+%22data+center%22)+AI+when:7d&hl=en-US&gl=US&ceid=US:en", reliability: "aggregator" },
  { key: "gnews_competition", name: "Google News: AI chip competition", kind: "news", url: "https://news.google.com/rss/search?q=(AMD+OR+Intel+OR+TPU+OR+Trainium+OR+%22custom+AI+chip%22)+AI+chips+when:7d&hl=en-US&gl=US&ceid=US:en", reliability: "aggregator" },
  { key: "gnews_regulation", name: "Google News: chip export controls & regulation", kind: "news", url: "https://news.google.com/rss/search?q=(Nvidia+OR+semiconductor)+(%22export+controls%22+OR+antitrust+OR+investigation+OR+subpoena)+when:7d&hl=en-US&gl=US&ceid=US:en", reliability: "aggregator" },
] as const;

type Indicator = { key: string; group: "financial" | "industry" | "governance"; name: string; whyItMatters: string; isAuto: boolean; notes?: string };

export const RISK_INDICATORS: Indicator[] = [
  // financial (computed from SEC filings where possible)
  { key: "revenue_growth", group: "financial", name: "Revenue growth (YoY)", isAuto: true, whyItMatters: "The core of the growth thesis. A sharp slowdown matters more than any single price move." },
  { key: "datacenter_growth", group: "financial", name: "Data Center revenue growth (YoY)", isAuto: true, whyItMatters: "Data Center is most of NVIDIA's revenue. Slowing growth here is the clearest sign AI demand is cooling." },
  { key: "gross_margin", group: "financial", name: "Gross margin", isAuto: true, whyItMatters: "Shows pricing power. A sustained decline can mean pricing pressure, higher costs or a weaker product mix." },
  { key: "operating_margin", group: "financial", name: "Operating margin", isAuto: true, whyItMatters: "How much of revenue becomes operating profit after R&D and other costs." },
  { key: "free_cash_flow", group: "financial", name: "Free cash flow (TTM)", isAuto: true, whyItMatters: "Real cash generated after capital spending. Earnings that never turn into cash are a classic warning sign." },
  { key: "cash_conversion", group: "financial", name: "Cash conversion (operating cash flow / net income, TTM)", isAuto: true, whyItMatters: "Persistently below ~80% can mean earnings quality is weakening (e.g. customers paying slower)." },
  { key: "receivables_vs_revenue", group: "financial", name: "Receivables vs revenue (days sales outstanding)", isAuto: true, whyItMatters: "Receivables growing much faster than revenue can signal looser payment terms or weaker customers." },
  { key: "inventory_vs_revenue", group: "financial", name: "Inventory growth vs revenue growth", isAuto: true, whyItMatters: "Inventory rising faster than sales can be a launch build-up, or a sign demand is weakening." },
  { key: "guidance", group: "financial", name: "Guidance vs expectations", isAuto: false, whyItMatters: "Whether management's next-quarter outlook beats, meets or misses what the market expects." },
  { key: "valuation", group: "financial", name: "Valuation vs own history (trailing P/E)", isAuto: true, whyItMatters: "A great business can still be an expensive stock. Compares today's multiple with NVIDIA's own history." },
  // industry
  { key: "ai_capex", group: "industry", name: "AI infrastructure spending", isAuto: false, whyItMatters: "NVIDIA's revenue depends on customers continuing to spend heavily on AI data centers." },
  { key: "cloud_capex", group: "industry", name: "Cloud-provider capex guidance", isAuto: false, whyItMatters: "Microsoft, Amazon, Google, Meta and Oracle capex plans are the leading indicator for GPU demand." },
  { key: "gpu_demand", group: "industry", name: "GPU demand / lead times", isAuto: false, whyItMatters: "Shortening lead times or discounting would signal supply catching up with demand." },
  { key: "dc_capacity", group: "industry", name: "Data center capacity expansion (power, sites)", isAuto: false, whyItMatters: "Power and site constraints can delay deployments even if demand exists." },
  { key: "supply_constraints", group: "industry", name: "Semiconductor supply constraints (TSMC, HBM, packaging)", isAuto: false, whyItMatters: "Supply bottlenecks cap how much NVIDIA can ship." },
  { key: "amd_competition", group: "industry", name: "Competition from AMD", isAuto: false, whyItMatters: "Credible alternatives reduce pricing power." },
  { key: "custom_chips", group: "industry", name: "Custom chips by major customers (TPU, Trainium, MTIA...)", isAuto: false, whyItMatters: "NVIDIA's biggest customers are also building their own chips." },
  { key: "model_efficiency", group: "industry", name: "AI model efficiency improvements", isAuto: false, whyItMatters: "More efficient models could reduce compute needed per task (or expand usage overall)." },
  // business & governance
  { key: "customer_concentration", group: "governance", name: "Customer concentration", isAuto: false, whyItMatters: "A few customers making up a large share of revenue increases the impact if one cuts spending. Check 10-Q/10-K disclosures." },
  { key: "circular_financing", group: "governance", name: "Customer financing / circular deals", isAuto: false, whyItMatters: "Revenue supported by investments in, or financing of, your own customers can overstate real demand." },
  { key: "partnerships", group: "governance", name: "Major partnerships", isAuto: false, whyItMatters: "New large partnerships can support demand; their terms matter (see circular financing)." },
  { key: "management_credibility", group: "governance", name: "Management credibility", isAuto: false, whyItMatters: "Whether guidance has historically been reliable and communication transparent." },
  { key: "executive_departures", group: "governance", name: "Leadership changes / executive departures", isAuto: false, whyItMatters: "Track current leadership rather than assuming historical management is still in place." },
  { key: "insider_transactions", group: "governance", name: "Insider transactions", isAuto: false, whyItMatters: "Routine planned selling is common; heavy selling combined with weakening fundamentals is a warning sign." },
  { key: "regulatory_investigations", group: "governance", name: "Regulatory investigations", isAuto: false, whyItMatters: "Distinguish subpoenas, investigations, allegations and actual findings.", notes: "To verify: Reuters report (19 Nov 2026) about a California investigation involving NVIDIA. Retrieve the original report and check official company/regulator statements before updating status." },
  { key: "export_restrictions", group: "governance", name: "Export restrictions (US-China)", isAuto: false, whyItMatters: "Restrictions shrink NVIDIA's addressable market and can force write-downs." },
  { key: "litigation", group: "governance", name: "Litigation", isAuto: false, whyItMatters: "Large lawsuits or class actions can create costs and reputational damage." },
  { key: "accounting_concerns", group: "governance", name: "Accounting / reporting concerns", isAuto: false, whyItMatters: "Restatements, auditor changes or revenue recognition questions are serious red flags." },
];

const row = (indicator: string, indicatorKey: string | undefined, historical: string): CaseComparisonRow => ({
  indicator,
  indicatorKey,
  historical,
  similarity: "unknown",
  similarityNote: "Not yet assessed. Set this yourself or ask the AI Analyst, based on current evidence.",
});

type CaseSeed = {
  slug: string;
  company: string;
  period: string;
  caseType: string;
  whatHappened: string;
  mainCauses: string;
  earlyWarningSigns: string;
  financialIndicators: string;
  governanceFactors: string;
  stockConsequences: string;
  resolution: string;
  whatToMonitor: string;
  keyDifferences: string;
  comparison: CaseComparisonRow[];
};

export const HISTORICAL_CASES: CaseSeed[] = [
  {
    slug: "enron",
    company: "Enron",
    period: "2000-2001",
    caseType: "fraud",
    whatHappened: "Energy trader that reported rapid profit growth. In late 2001 it restated years of earnings, revealed off-balance-sheet partnerships hiding debt and losses, and filed for bankruptcy in December 2001.",
    mainCauses: "Accounting fraud using special purpose entities, mark-to-market accounting on long-term contracts, and executives who personally profited from the hidden partnerships.",
    earlyWarningSigns: "Reported earnings far above operating cash flow; complex, hard-to-understand financial statements; related-party transactions involving the CFO; aggressive mark-to-market gains; very high valuation for an energy trader.",
    financialIndicators: "Weak and volatile cash flow relative to reported profit, rising debt hidden off balance sheet, opaque segment reporting.",
    governanceFactors: "Board approved conflicts of interest; auditor (Arthur Andersen) also earned large consulting fees and later shredded documents.",
    stockConsequences: "Shares fell from roughly $90 in 2000 to under $1 by the end of 2001. Shareholders were largely wiped out.",
    resolution: "Bankruptcy; criminal convictions of senior executives; Arthur Andersen collapsed; Sarbanes-Oxley Act (2002) followed.",
    whatToMonitor: "Gap between earnings and cash flow, related-party transactions, restatements, auditor independence, unusually complex structures.",
    keyDifferences: "Enron's profits were largely not backed by cash. Similarity on any single indicator is not evidence of fraud; check whether reported earnings convert to cash and whether disclosures are transparent.",
    comparison: [
      row("Revenue quality", "cash_conversion", "Reported profits were not backed by operating cash flow."),
      row("Accounting concerns", "accounting_concerns", "Off-balance-sheet entities hid debt and losses; earnings restated."),
      row("Governance", "management_credibility", "Board waived conflict-of-interest rules for the CFO."),
      row("Valuation", "valuation", "Valued like a high-growth tech company despite opaque earnings."),
    ],
  },
  {
    slug: "wirecard",
    company: "Wirecard",
    period: "2015-2020",
    caseType: "fraud",
    whatHappened: "German payments company and DAX member. In June 2020 it admitted that about €1.9 billion of cash supposedly held in trustee accounts in Asia probably did not exist, and filed for insolvency days later.",
    mainCauses: "Fabricated revenue from third-party acquirer partners and non-existent cash balances.",
    earlyWarningSigns: "Years of investigative reporting (notably the Financial Times) and short-seller reports; profits concentrated in opaque partner businesses; cash held through third-party trustees; regulator targeted critics instead of the company; delayed special audit.",
    financialIndicators: "Large cash balances that could not be independently verified; weak cash flow from core operations; growth via acquisitions with unclear accounting.",
    governanceFactors: "Auditor failed to confirm cash with banks for years; German regulator BaFin banned short selling and filed complaints against journalists.",
    stockConsequences: "Shares collapsed by more than 95% within days in June 2020.",
    resolution: "Insolvency; arrests of executives (COO fled); reform of German financial supervision.",
    whatToMonitor: "Independent verification of cash, auditor opinions and changes, credible investigative reporting, revenue routed through opaque partners.",
    keyDifferences: "Wirecard's key assets did not exist. Controversy or regulatory attention alone is not comparable; what matters is whether cash, revenue and customers can be independently verified.",
    comparison: [
      row("Revenue quality", "cash_conversion", "Revenue largely from opaque third-party partners."),
      row("Accounting concerns", "accounting_concerns", "€1.9bn cash could not be verified."),
      row("Governance", "regulatory_investigations", "Oversight failures by auditor and regulator."),
      row("Customer concentration", "customer_concentration", "Profits concentrated in a few partner arrangements."),
    ],
  },
  {
    slug: "nortel",
    company: "Nortel Networks",
    period: "2000-2009",
    caseType: "fraud",
    whatHappened: "Canadian telecom equipment giant that was once a large share of the Toronto stock index. After the dot-com peak, demand collapsed; later it restated results several times over accounting irregularities, and filed for bankruptcy in 2009.",
    mainCauses: "Telecom overinvestment bubble followed by demand collapse; vendor financing to customers; accounting manipulation of reserves to hit targets and bonuses.",
    earlyWarningSigns: "Revenue dependent on heavily indebted telecom customers; vendor financing; acquisitions at extreme valuations; repeated restatements.",
    financialIndicators: "Rising receivables and customer financing commitments; reserve releases boosting earnings.",
    governanceFactors: "Executives fired for cause in 2004; bonuses tied to manipulated earnings.",
    stockConsequences: "Shares fell from about C$124 in 2000 to under C$1 by 2002, never recovered.",
    resolution: "Bankruptcy in 2009; assets and patents sold off.",
    whatToMonitor: "Customer financing, customer financial health, receivables, restatements, reserve changes.",
    keyDifferences: "Nortel's customers were financially fragile telecoms. Vendor financing is worth comparing; check whether NVIDIA's customers can fund purchases from their own cash flow.",
    comparison: [
      row("Revenue quality", "circular_financing", "Vendor financing supported customer purchases."),
      row("Customer concentration", "customer_concentration", "Dependence on a small set of heavily indebted telecom carriers."),
      row("Accounting concerns", "accounting_concerns", "Multiple restatements; reserve manipulation."),
      row("Valuation", "valuation", "Extreme valuation at the 2000 peak."),
    ],
  },
  {
    slug: "cisco-dotcom",
    company: "Cisco (dot-com crash)",
    period: "2000-2002",
    caseType: "valuation",
    whatHappened: "Cisco briefly became the most valuable company in the world in March 2000, supplying the networking gear for the internet build-out. When telecom and internet spending collapsed, the stock fell sharply even though Cisco stayed a strong, profitable business.",
    mainCauses: "Extreme valuation priced in years of perfect growth; customers had overbuilt capacity; inventory write-down (about $2.2bn in 2001).",
    earlyWarningSigns: "P/E above 100; customers funded by cheap capital markets; growth expectations far ahead of end demand; rising inventory.",
    financialIndicators: "Revenue growth slowed abruptly in 2001; inventory write-downs; margins temporarily compressed.",
    governanceFactors: "No fraud. Management credibility was hit because demand forecasts proved too optimistic.",
    stockConsequences: "Shares fell roughly 85-90% from the 2000 peak to the 2002 low and stayed below the 2000 peak for more than two decades.",
    resolution: "Business survived and remained highly profitable, but the valuation never returned to bubble levels.",
    whatToMonitor: "Valuation vs growth, customer capex sustainability, inventory, order trends, whether customers earn a return on what they buy.",
    keyDifferences: "The most relevant comparison for a dominant hardware supplier in an infrastructure boom: a strong business can still be a poor investment if bought at an extreme valuation. Compare actual valuation multiples and customer economics rather than headlines.",
    comparison: [
      row("Valuation", "valuation", "P/E above 100 at the peak."),
      row("Revenue quality", "ai_capex", "Customer spending funded by capital markets, not end-user revenue."),
      row("Competitive position", "amd_competition", "Strong position; the problem was demand and valuation, not competition."),
      row("Inventory", "inventory_vs_revenue", "Inventory write-down when demand collapsed."),
    ],
  },
  {
    slug: "intel",
    company: "Intel",
    period: "2015-2024",
    caseType: "competitive",
    whatHappened: "Long-time semiconductor leader that fell behind in manufacturing process technology, lost share to AMD in PCs and servers, missed the AI accelerator wave, and saw large losses during its foundry turnaround in 2024.",
    mainCauses: "Repeated manufacturing delays (10nm, 7nm), strategic missteps (mobile, AI), competitors using TSMC's leading-edge manufacturing.",
    earlyWarningSigns: "Delayed product roadmaps; market share losses; shrinking gross margin over several years; rising capex without matching revenue growth.",
    financialIndicators: "Gross margin fell from ~60%+ to around 40% and lower; free cash flow turned negative; dividend cut and then suspended (2024).",
    governanceFactors: "Several CEO changes; credibility of roadmap promises weakened over time.",
    stockConsequences: "Slow multi-year decline rather than one crash; shares hit decade-plus lows in 2024.",
    resolution: "Ongoing restructuring; government support (CHIPS Act) and strategic investments.",
    whatToMonitor: "Gross margin trend, product roadmap execution, market share, competitors' alternatives, customer adoption of alternatives.",
    keyDifferences: "A competitive-decline case: no fraud, just gradual loss of advantage. The relevant question for NVIDIA is whether competitors and customers' own chips are eroding its position and margins over time.",
    comparison: [
      row("Competitive position", "custom_chips", "Lost technology leadership; customers moved to alternatives."),
      row("Gross margin", "gross_margin", "Gross margin eroded for years."),
      row("Governance", "executive_departures", "Repeated leadership changes."),
      row("Valuation", "valuation", "Looked cheap on P/E for years while the business weakened (value trap)."),
    ],
  },
  {
    slug: "nvda-2018",
    company: "NVIDIA",
    period: "2018 correction",
    caseType: "nvidia_drawdown",
    whatHappened: "After the crypto-mining boom faded, NVIDIA was left with excess gaming GPU inventory in the channel, and the broader market sold off in Q4 2018.",
    mainCauses: "Crypto-mining demand collapse, channel inventory build-up, weak guidance, broad Q4 2018 market sell-off.",
    earlyWarningSigns: "Revenue partly dependent on volatile crypto demand; channel inventory rising.",
    financialIndicators: "Guidance miss and inventory overhang in gaming.",
    governanceFactors: "Later SEC settlement (2022) over inadequate disclosure of crypto mining's impact on gaming revenue.",
    stockConsequences: "Peak-to-trough decline is computed from price history on the Risk Radar (roughly half the value at the trough).",
    resolution: "Inventory cleared over several quarters; Data Center growth resumed.",
    whatToMonitor: "Channel inventory, demand sources that may be temporary, guidance changes.",
    keyDifferences: "Company-specific inventory problem plus market sell-off; the core business recovered.",
    comparison: [],
  },
  {
    slug: "nvda-2020",
    company: "NVIDIA",
    period: "2020 pandemic volatility",
    caseType: "nvidia_drawdown",
    whatHappened: "Market-wide crash in February-March 2020 as COVID-19 spread.",
    mainCauses: "Broad market panic, not company-specific.",
    earlyWarningSigns: "None company-specific.",
    financialIndicators: "Fundamentals stayed healthy; Data Center and gaming demand rose during lockdowns.",
    governanceFactors: "None notable.",
    stockConsequences: "Computed on the Risk Radar from price history.",
    resolution: "Fast recovery as stimulus arrived and demand for compute increased.",
    whatToMonitor: "Whether a decline is market-wide (similar drops in Nasdaq/SOX) or company-specific.",
    keyDifferences: "Example of a market-driven decline while the business stayed intact.",
    comparison: [],
  },
  {
    slug: "nvda-2021-2022",
    company: "NVIDIA",
    period: "2021-2022 semiconductor & tech downturn",
    caseType: "nvidia_drawdown",
    whatHappened: "Rising interest rates hit high-valuation tech stocks; the crypto bust and PC/gaming slowdown left excess inventory; US export restrictions to China were introduced in 2022.",
    mainCauses: "Valuation compression from rising rates, gaming inventory correction, export restrictions.",
    earlyWarningSigns: "Very high valuation in late 2021; gaming demand inflated by pandemic and crypto.",
    financialIndicators: "Gaming revenue declined sharply; inventory write-downs; margins dipped.",
    governanceFactors: "Arm acquisition abandoned after regulatory opposition (2022).",
    stockConsequences: "Computed on the Risk Radar from price history (deepest drawdown in recent history).",
    resolution: "Recovered strongly from 2023 with generative AI demand for Data Center GPUs.",
    whatToMonitor: "Interest rates and valuation, inventory, export rules.",
    keyDifferences: "A mix of valuation compression and a real (but temporary) business slowdown.",
    comparison: [],
  },
  {
    slug: "nvda-2025",
    company: "NVIDIA",
    period: "2025 correction",
    caseType: "nvidia_drawdown",
    whatHappened: "Early 2025 sell-off driven by worries about AI spending efficiency (DeepSeek's efficient model in January), tariffs and broad market weakness in spring 2025, and new China export restrictions on H20 chips.",
    mainCauses: "AI efficiency fears, trade policy and tariffs, export restrictions, broad market sell-off.",
    earlyWarningSigns: "Concentrated investor positioning; high expectations.",
    financialIndicators: "Business results stayed strong; a charge related to H20 export restrictions was reported.",
    governanceFactors: "None notable.",
    stockConsequences: "Computed on the Risk Radar from price history.",
    resolution: "Verify recovery details from price history.",
    whatToMonitor: "Export policy, AI efficiency narrative vs actual customer capex.",
    keyDifferences: "Mostly sentiment and policy driven while reported fundamentals stayed strong.",
    comparison: [],
  },
];
