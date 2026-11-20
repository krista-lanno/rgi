import { XMLParser } from "fast-xml-parser";
import { fetchWithTimeout } from "./http";

export type RssItem = { title: string; url: string; publisher: string | null; publishedAt: Date | null; summary: string | null };

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", textNodeName: "#text" });

const text = (v: unknown): string | null => {
  if (v == null) return null;
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (typeof v === "object" && "#text" in (v as Record<string, unknown>)) return String((v as Record<string, unknown>)["#text"]);
  return null;
};

export const stripHtml = (s: string | null) => (s ? s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim() : null);

/** Parses RSS 2.0 and Atom feeds. Google News items carry the original publisher in <source>. */
export function parseFeed(xml: string): RssItem[] {
  const doc = parser.parse(xml);
  const channel = doc?.rss?.channel;
  if (channel) {
    const items = Array.isArray(channel.item) ? channel.item : channel.item ? [channel.item] : [];
    return items.map((it: Record<string, unknown>) => ({
      title: stripHtml(text(it.title)) ?? "",
      url: text(it.link) ?? "",
      publisher: text(it.source),
      publishedAt: it.pubDate ? new Date(String(it.pubDate)) : null,
      summary: stripHtml(text(it.description))?.slice(0, 600) ?? null,
    }));
  }
  const feed = doc?.feed;
  if (feed) {
    const entries = Array.isArray(feed.entry) ? feed.entry : feed.entry ? [feed.entry] : [];
    return entries.map((e: Record<string, any>) => {
      const link = Array.isArray(e.link) ? e.link.find((l: any) => !l["@_rel"] || l["@_rel"] === "alternate") ?? e.link[0] : e.link;
      return {
        title: stripHtml(text(e.title)) ?? "",
        url: link?.["@_href"] ?? text(link) ?? "",
        publisher: text(feed.title),
        publishedAt: e.published || e.updated ? new Date(String(e.published ?? e.updated)) : null,
        summary: stripHtml(text(e.summary) ?? text(e.content))?.slice(0, 600) ?? null,
      };
    });
  }
  return [];
}

export async function fetchFeed(url: string): Promise<RssItem[]> {
  const res = await fetchWithTimeout(url, { headers: { "User-Agent": "Mozilla/5.0 (RichGirlPredictionDashboard; personal research)", Accept: "application/rss+xml, application/xml, text/xml" } }, "RSS");
  return parseFeed(await res.text()).filter((i) => i.title && i.url);
}
