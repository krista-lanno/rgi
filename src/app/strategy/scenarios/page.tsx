import { PageHeader, Notice } from "@/components/ui";
import { StrategyTabs } from "../tabs";
import { ScenarioSimulator } from "@/components/scenario-simulator";
import { getPortfolioState } from "@/lib/services/strategy";

export const dynamic = "force-dynamic";
export const metadata = { title: "Scenario simulator" };

export default async function ScenariosPage() {
  const ps = await getPortfolioState();
  const start = ps.quote?.price ?? ps.strategy?.referencePrice ?? 100;
  const startLabel = ps.quote ? `latest retrieved price (${ps.quote.freshness.label})` : ps.strategy?.referencePrice ? "your historical reference price" : "a placeholder of $100";
  return (
    <div className="space-y-6">
      <PageHeader title="Scenario simulator" sub="Compare how different purchase approaches behave in four hypothetical futures." right={<StrategyTabs />} />
      <Notice tone="warn" title="Hypothetical illustrations, not forecasts">
        Price paths are simple straight-line assumptions you control. Real markets are far noisier. Use this to understand trade-offs (waiting vs. gradual buying vs. pausing), not to predict prices.
      </Notice>
      <ScenarioSimulator startPrice={Math.round(start * 100) / 100} startLabel={startLabel} budget={ps.strategy?.totalBudget ?? 1000} currency={ps.strategy?.currency ?? "EUR"} />
    </div>
  );
}
