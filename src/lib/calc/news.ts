/** Pure news utilities: URL canonicalisation, title normalisation, similarity, rule-based classification. */

const TRACKING = /^(utm_|fbclid|gclid|mc_|ref$|cmpid|ocid|taid|guccounter)/i;

export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hash = "";
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.slice(0, -1);
    let s = u.toString();
    if (s.endsWith("/")) s = s.slice(0, -1);
    return s.replace(/^http:/, "https:");
  } catch {
    return raw.trim();
  }
}

/** Removes trailing " - Publisher" / " | Publisher", lowercases and strips punctuation. */
export function normalizeTitle(title: string, publisher?: string): string {
  let t = title.trim();
  if (publisher) {
    const esc = publisher.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp(`\\s*[-|–—:]\\s*${esc}\\s*$`, "i"), "");
  }
  t = t.replace(/\s+[-|–—]\s+[A-Z][\w.&' ]{1,40}$/u, ""); // generic trailing publisher
  return t
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9$%. ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP = new Set(
  "a an the and or of to in on for with at by from as is are was were be been its it this that these those after before over into amid says said say new report reports reportedly up down vs via about than more less will could may might has have had not no yes inc corp co ltd shares stock stocks".split(" "),
);

export function titleTokens(normalized: string): string[] {
  const out = new Set<string>();
  for (let w of normalized.split(" ")) {
    if (w.length < 2 || STOP.has(w)) continue;
    if (w === "nvda") w = "nvidia";
    if (w.length > 4 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
    out.add(w);
  }
  return [...out];
}

export function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const A = new Set(a);
  let inter = 0;
  for (const x of new Set(b)) if (A.has(x)) inter++;
  return inter / (A.size + new Set(b).size - inter);
}

export type EventCandidate = { id: number; tokens: string[]; lastPublishedAt: Date };

/** Returns the most similar recent event, if similar enough to be the same story. */
export function findMatchingEvent(tokens: string[], publishedAt: Date, events: EventCandidate[], threshold = 0.5, windowHours = 72): number | null {
  let best: { id: number; score: number } | null = null;
  for (const e of events) {
    if (Math.abs(e.lastPublishedAt.getTime() - publishedAt.getTime()) > windowHours * 3_600_000) continue;
    const score = jaccard(tokens, e.tokens);
    if (score >= threshold && (!best || score > best.score)) best = { id: e.id, score };
  }
  return best?.id ?? null;
}

// ---------------------------------------------------------------- classification

export type Category = "nvidia" | "customers" | "competition" | "geopolitics" | "governance" | "macro";

export const CATEGORY_LABELS: Record<Category, string> = {
  nvidia: "NVIDIA",
  customers: "Customers & AI infrastructure",
  competition: "Competition",
  geopolitics: "Geopolitics & regulation",
  governance: "Financial & governance risk",
  macro: "Market & macro",
};

export const PRIORITY_LABELS: Record<number, string> = {
  1: "Earnings & material financials",
  2: "Regulatory & legal",
  3: "Major customer spending",
  4: "Management & governance",
  5: "Competitive developments",
  6: "Macro developments",
  7: "Minor industry news",
};

const has = (t: string, words: RegExp) => words.test(t);

const RX = {
  earnings: /\b(earnings|quarterly results|revenue guidance|guidance|10-q|10-k|fiscal (first|second|third|fourth) quarter|q[1-4] (results|revenue)|financial results|beats estimates|misses estimates|outlook)\b/,
  regulatory: /\b(antitrust|investigat\w*|subpoena|probe|doj|ftc|sec charges|lawsuit|sued|class action|regulator\w*|attorney general|fine[ds]?|settle\w*|court|ruling)\b/,
  export: /\b(export (controls?|restrictions?|ban|licen[cs]e)|commerce department|bis rule|entity list|china|chinese|tariff\w*|h20|trade (war|restrictions?))\b/,
  customers: /\b(capex|capital expenditure|capital spending|data cent(er|re)s?|hyperscaler\w*|microsoft|amazon|aws|google|alphabet|meta|oracle|openai|coreweave|xai|ai infrastructure|stargate)\b/,
  spending: /\b(capex|capital expenditure|capital spending|spending|invest\w*|billion|cuts?|slows?|raises?|boosts?)\b/,
  management: /\b(ceo|cfo|chief executive|chief financial|executive|resign\w*|steps down|appoint\w*|board|director|succession|insider|form 4|sells shares|share sale)\b/,
  governance: /\b(accounting|restat\w*|auditor|revenue recognition|receivables|inventory|circular|vendor financing|whistleblower|short seller|fraud)\b/,
  competition: /\b(amd|intel|tpu|trainium|inferentia|mtia|custom (ai )?chips?|asic|broadcom|marvell|cerebras|groq|huawei|ascend|rival|competit\w*|cuda alternative|rocm)\b/,
  macro: /\b(fed|federal reserve|interest rates?|inflation|cpi|recession|treasury|yields?|jobs report|nasdaq|s&p 500|sell-?off|correction|bear market|market crash|vix)\b/,
  nvidia: /\b(nvidia|nvda|jensen huang|blackwell|rubin|hopper|gb200|gb300|cuda|dgx|nvlink)\b/,
};

const CLICKBAIT = [
  /\b(should you buy|is it time to buy|buy now|millionaire|could make you|1 (stock|reason)|2 stocks|3 stocks|top stocks? to buy|no-brainer|screaming buy|before it'?s too late|here'?s why|what to know|soar(s|ing)? \d+%|plunge(s|d)? \d+%)\b/i,
  /\b(stock (is )?(up|down|rises?|falls?|jumps?|slips?|drops?|gains?) (\d+(\.\d+)?%|today))\b/i,
  /\b(price prediction|price target \d{4})\b/i,
];

const SPECULATIVE = /\b(could|might|may|rumou?r\w*|speculat\w*|predict\w*|forecast\w*|bets?|expected to)\b/i;
const REPORTED = /\b(reportedly|people familiar|sources? (say|said)|according to (a )?(report|sources|people)|report says|exclusive)\b/i;
const ALLEGED = /\b(alleg\w*|accus\w*|claims?|lawsuit|complaint|sued)\b/i;

export type Classification = {
  category: Category;
  priorityRank: number;
  verification: "confirmed" | "reported" | "alleged" | "speculative";
  clickbait: boolean;
};

export function classify(title: string, summary: string | null | undefined, isPrimary: boolean): Classification {
  const t = `${title} ${summary ?? ""}`.toLowerCase();
  const titleOnly = title.toLowerCase();
  const clickbait = CLICKBAIT.some((r) => r.test(title));

  let category: Category = "nvidia";
  let priorityRank = 7;
  if (has(titleOnly, RX.earnings) || (isPrimary && has(t, RX.earnings))) {
    priorityRank = 1;
    category = has(titleOnly, RX.nvidia) || isPrimary ? "nvidia" : has(t, RX.customers) ? "customers" : "nvidia";
  } else if (has(t, RX.regulatory) || has(titleOnly, RX.export)) {
    priorityRank = 2;
    category = has(t, RX.export) ? "geopolitics" : has(t, RX.governance) ? "governance" : "geopolitics";
  } else if (has(t, RX.customers) && has(t, RX.spending)) {
    priorityRank = 3;
    category = "customers";
  } else if (has(titleOnly, RX.management) || has(t, RX.governance)) {
    priorityRank = 4;
    category = "governance";
  } else if (has(t, RX.competition)) {
    priorityRank = 5;
    category = "competition";
  } else if (has(t, RX.macro)) {
    priorityRank = 6;
    category = "macro";
  } else {
    priorityRank = 7;
    category = has(t, RX.nvidia) ? "nvidia" : has(t, RX.customers) ? "customers" : "macro";
  }
  if (clickbait) priorityRank = 7;

  let verification: Classification["verification"] = "reported";
  if (isPrimary) verification = "confirmed";
  else if (ALLEGED.test(title)) verification = "alleged";
  else if (REPORTED.test(t)) verification = "reported";
  else if (SPECULATIVE.test(title)) verification = "speculative";

  return { category, priorityRank, verification, clickbait };
}

const REPUTABLE = /\b(reuters|bloomberg|financial times|ft\.com|wall street journal|wsj|cnbc|associated press|ap news|the information|barron'?s|nikkei|axios|the verge|new york times|washington post|economist|sec\.gov|nvidia)\b/i;

export function isReputable(publisher: string): boolean {
  return REPUTABLE.test(publisher);
}

export function importanceScore(args: { priorityRank: number; hasPrimary: boolean; reputableCount: number; articleCount: number; clickbait: boolean }): { score: number; importance: "low" | "medium" | "high" } {
  if (args.clickbait) return { score: 5, importance: "low" };
  const score = (8 - args.priorityRank) * 10 + (args.hasPrimary ? 15 : 0) + Math.min(args.reputableCount, 3) * 7 + Math.min(args.articleCount - 1, 4) * 4;
  return { score, importance: score >= 62 ? "high" : score >= 40 ? "medium" : "low" };
}
