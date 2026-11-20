import { z } from "zod";

export const OUTLOOKS = ["positive", "cautiously_positive", "neutral", "cautious", "negative"] as const;
export const RISK_LEVELS = ["low", "moderate", "elevated", "high"] as const;
export const THESIS = ["intact", "intact_with_risks", "weakening", "at_risk", "insufficient_data"] as const;
export const ACTIONS = ["continue_plan", "consider_next_purchase", "wait_for_confirmation", "delay_next_purchase", "reassess_thesis"] as const;
const conf = z.enum(["low", "medium", "high"]);

export const OutlookSchema = z.object({
  headline: z.string().describe("One plain-language sentence summarising the assessment."),
  outlook: z.enum(OUTLOOKS),
  riskLevel: z.enum(RISK_LEVELS),
  thesisStatus: z.enum(THESIS).describe("Is the long-term thesis (AI infrastructure demand, NVIDIA's competitive position, healthy margins and cash flow) still valid?"),
  businessStrength: z.object({
    verdict: z.enum(["strong", "solid", "weakening", "weak", "insufficient_data"]),
    explanation: z.string().describe("Answers ONLY: is NVIDIA still a strong business?"),
  }),
  stockAttractiveness: z.object({
    verdict: z.enum(["attractive", "reasonable", "demanding", "very_demanding", "insufficient_data"]),
    explanation: z.string().describe("Answers ONLY: is the stock attractive at its current valuation and risk level? Keep separate from business quality."),
  }),
  strategyAction: z.enum(ACTIONS),
  strategyUnchanged: z.boolean().describe("True if the balanced staged plan should continue as configured."),
  nextPurchase: z.string().describe("Whether the next planned stage deserves consideration and under which conditions. Never an unconditional buy instruction."),
  reasons: z.array(z.string()).min(1).max(5).describe("The three most important reasons, most important first."),
  counterarguments: z.array(z.string()).max(5).describe("Strongest evidence against the assessment."),
  warningSigns: z.array(z.object({ signal: z.string(), severity: z.enum(["low", "medium", "high"]), evidence: z.string() })).max(8),
  upcomingEvent: z.string().describe("The most important upcoming event, or 'Unknown from available data'."),
  monitorNext: z.array(z.string()).max(6),
  changesVsPrevious: z.string().describe("What changed compared with the previous assessment and why; 'No previous assessment' if none."),
  confidence: conf,
  dataLimitations: z.array(z.string()).describe("Missing, stale or unverified data that limits this assessment."),
  sourceIds: z.array(z.string()).describe("IDs of context sources (e.g. S3) that support the assessment. Only IDs present in the context."),
});
export type Outlook = z.infer<typeof OutlookSchema>;

export const ChatSchema = z.object({
  kind: z.enum(["decision", "general"]).describe("'decision' for buy/wait/reconsider questions, otherwise 'general'."),
  shortAnswer: z.string().describe("For decisions: e.g. 'Continue with the existing plan', 'Consider the next planned purchase', 'Wait for additional confirmation', 'Delay the next purchase', 'Reassess the investment thesis'. For general questions: a one-sentence answer."),
  strategyAction: z.enum(ACTIONS).nullable(),
  whatChanged: z.string().describe("Latest relevant developments, from the context only. Empty string if not relevant."),
  meaningForNvidia: z.string().describe("Implications for revenue, margins, growth, competition, valuation or governance."),
  meaningForStrategy: z.string().describe("Whether the next stage of the plan should proceed as intended."),
  monitorNext: z.array(z.string()).max(6),
  counterarguments: z.array(z.string()).max(5),
  uncertainty: z.string().describe("What is uncertain or missing, including stale data."),
  body: z.string().describe("For general questions: the full explanation in plain language (short paragraphs). Empty for decisions unless needed."),
  confidence: conf,
  sourceIds: z.array(z.string()),
});
export type ChatAnswer = z.infer<typeof ChatSchema>;

export const NewsEnrichSchema = z.object({
  items: z.array(
    z.object({
      eventId: z.number().int(),
      summary: z.string().describe("2-3 sentence neutral summary based only on the provided headlines/excerpts."),
      whyItMatters: z.string().describe("Why this matters (or does not) for NVIDIA's business and stock, 1-3 sentences."),
      impact: z.enum(["positive", "negative", "neutral"]),
      importance: z.enum(["low", "medium", "high"]),
      confidence: conf.describe("Confidence in this assessment given limited excerpts."),
      verification: z.enum(["confirmed", "reported", "alleged", "speculative"]),
      category: z.enum(["nvidia", "customers", "competition", "geopolitics", "governance", "macro"]),
      details: z.string().describe("Longer analysis for the expandable section: context, what to verify next, possible second-order effects."),
    }),
  ),
});
export type NewsEnrich = z.infer<typeof NewsEnrichSchema>;
