import { describe, it, expect } from "vitest";
import { canonicalUrl, normalizeTitle, titleTokens, findMatchingEvent, classify, importanceScore } from "@/lib/calc/news";

describe("dedupe helpers", () => {
  it("canonicalises URLs", () => {
    expect(canonicalUrl("http://www.Reuters.com/a/b/?utm_source=x&id=2#frag")).toBe("https://reuters.com/a/b?id=2");
  });
  it("strips publisher suffix", () => {
    expect(normalizeTitle("Nvidia beats estimates as data center sales surge - Reuters", "Reuters")).toBe("nvidia beats estimates as data center sales surge");
  });
  it("matches the same story from two outlets", () => {
    const a = titleTokens(normalizeTitle("Nvidia forecasts fourth-quarter revenue above estimates on AI chip demand"));
    const b = titleTokens(normalizeTitle("Nvidia forecasts Q4 revenue above estimates as AI chip demand stays strong"));
    const now = new Date();
    expect(findMatchingEvent(b, now, [{ id: 7, tokens: a, lastPublishedAt: now }])).toBe(7);
  });
  it("does not merge unrelated stories", () => {
    const a = titleTokens(normalizeTitle("Microsoft raises AI capital spending plans"));
    const b = titleTokens(normalizeTitle("AMD unveils new MI400 accelerator"));
    expect(findMatchingEvent(b, new Date(), [{ id: 1, tokens: a, lastPublishedAt: new Date() }])).toBeNull();
  });
});

describe("classify", () => {
  it("ranks earnings first", () => expect(classify("NVIDIA Announces Financial Results for Third Quarter Fiscal 2027", null, true)).toMatchObject({ priorityRank: 1, verification: "confirmed" }));
  it("detects export restrictions", () => expect(classify("US tightens export controls on AI chips to China", null, false)).toMatchObject({ category: "geopolitics", priorityRank: 2 }));
  it("detects customer capex", () => expect(classify("Meta raises 2027 capex forecast for AI data centers", null, false)).toMatchObject({ category: "customers", priorityRank: 3 }));
  it("flags clickbait", () => expect(classify("Should you buy Nvidia stock now?", null, false).clickbait).toBe(true));
  it("marks reported information", () => expect(classify("Nvidia in talks for new deal, people familiar say", null, false).verification).toBe("reported"));
  it("scores importance", () => {
    expect(importanceScore({ priorityRank: 1, hasPrimary: true, reputableCount: 2, articleCount: 3, clickbait: false }).importance).toBe("high");
    expect(importanceScore({ priorityRank: 7, hasPrimary: false, reputableCount: 0, articleCount: 1, clickbait: false }).importance).toBe("low");
  });
});

describe("verification heuristics", () => {
  it("does not treat company forecasts as speculation", () => {
    expect(classify("Nvidia forecasts fourth-quarter revenue above estimates", null, false).verification).toBe("reported");
    expect(classify("Meta raises 2027 capex forecast for AI data centers", null, false).verification).toBe("reported");
  });
  it("flags rumours", () => expect(classify("Rumor: Nvidia could buy a chip startup", null, false).verification).toBe("speculative"));
});
