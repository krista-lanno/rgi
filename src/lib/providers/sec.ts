import { fetchJson, fetchWithTimeout, ProviderError } from "./http";
import type { CompanyFacts } from "./sec-parse";

export const NVDA_CIK = 1045810;
const pad = (cik: number) => String(cik).padStart(10, "0");

function headers() {
  const ua = process.env.SEC_USER_AGENT;
  if (!ua || !/@/.test(ua)) {
    throw new ProviderError("SEC EDGAR", "SEC_USER_AGENT must be set to 'AppName your-email@example.com' (SEC fair-access policy)", undefined, "not_configured");
  }
  return { "User-Agent": ua, Accept: "application/json" };
}

/** https://www.sec.gov/search-filings/edgar-application-programming-interfaces */
export async function secCompanyFacts(cik = NVDA_CIK): Promise<CompanyFacts> {
  return fetchJson<CompanyFacts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${pad(cik)}.json`, { headers: headers(), timeoutMs: 45_000 }, "SEC EDGAR");
}

export type Filing = { accession: string; form: string; filingDate: string; reportDate: string | null; primaryDocument: string; description: string; items: string; url: string; indexUrl: string };

export async function secRecentFilings(cik = NVDA_CIK): Promise<Filing[]> {
  const j = await fetchJson<{ filings: { recent: Record<string, string[]> } }>(`https://data.sec.gov/submissions/CIK${pad(cik)}.json`, { headers: headers() }, "SEC EDGAR");
  const r = j.filings.recent;
  return r.accessionNumber.map((acc, i) => {
    const folder = `https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, "")}`;
    return {
      accession: acc,
      form: r.form[i],
      filingDate: r.filingDate[i],
      reportDate: r.reportDate?.[i] || null,
      primaryDocument: r.primaryDocument[i],
      description: r.primaryDocDescription?.[i] ?? "",
      items: r.items?.[i] ?? "",
      url: `${folder}/${r.primaryDocument[i]}`,
      indexUrl: `${folder}/`,
    };
  });
}

/** Lists documents in a filing folder (used to locate the earnings press release exhibit 99.1). */
export async function secFilingIndex(cik: number, accession: string): Promise<{ name: string; url: string }[]> {
  const folder = `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, "")}`;
  const j = await fetchJson<{ directory: { item: { name: string }[] } }>(`${folder}/index.json`, { headers: headers() }, "SEC EDGAR");
  return j.directory.item.map((it) => ({ name: it.name, url: `${folder}/${it.name}` }));
}

export async function secFetchText(url: string): Promise<string> {
  const res = await fetchWithTimeout(url, { headers: { ...headers(), Accept: "text/html" }, timeoutMs: 30_000 }, "SEC EDGAR");
  return res.text();
}

const SEGMENT_RX = [
  /Data Center revenue (?:for the (?:first|second|third|fourth) quarter )?(?:was|of) (?:a record )?\$([\d.,]+) (billion|million)/i,
  /(?:quarter|fiscal \d{4}) Data Center revenue (?:was )?(?:a )?(?:record )?\$([\d.,]+) (billion|million)/i,
  /Data Center[^.]{0,80}?revenue[^.$]{0,40}\$([\d.,]+) (billion|million)/i,
];

/** Best-effort extraction of quarterly Data Center revenue from an NVIDIA earnings press release. */
export function parseDataCenterRevenue(html: string): number | null {
  const text = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
  for (const rx of SEGMENT_RX) {
    const m = text.match(rx);
    if (m) {
      const v = Number(m[1].replace(/,/g, ""));
      if (Number.isFinite(v)) return v * (m[2].toLowerCase() === "billion" ? 1e9 : 1e6);
    }
  }
  return null;
}
