import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type ModelRun } from "../lib/api";
import { Skeleton, Empty } from "../components/ui";

const MONTHLY_TARGET = 3; // spec: roughly $1-3/month
const STAGE_LABELS: Record<string, string> = {
  understand: "understand",
  draft: "content",
  verify: "verify",
  vision_qa: "screenshot qa",
};

export default function Costs() {
  const { data: runs, isLoading, error } = useQuery({ queryKey: ["costs"], queryFn: api.costs });

  const { byDay, byStage, monthTotal, maxDayCost } = useMemo(() => {
    const byDay = new Map<string, number>();
    const byStage = new Map<string, number>();
    let monthTotal = 0;
    const now = new Date();
    for (const r of runs ?? []) {
      const day = r.created_at.slice(0, 10);
      const cost = Number(r.cost_usd);
      byDay.set(day, (byDay.get(day) ?? 0) + cost);
      byStage.set(r.stage, (byStage.get(r.stage) ?? 0) + cost);
      const d = new Date(r.created_at);
      if (d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()) monthTotal += cost;
    }
    const maxDayCost = Math.max(0.0001, ...byDay.values());
    return { byDay, byStage, monthTotal, maxDayCost };
  }, [runs]);

  if (isLoading) return <Skeleton className="h-40" />;
  if (error) return <p className="text-risk-high text-sm">{(error as Error).message}</p>;

  const days = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-14);
  const overBudget = monthTotal > MONTHLY_TARGET;

  return (
    <div className="space-y-6">
      <div className="flex items-baseline gap-3 flex-wrap">
        <h2 className="font-semibold">costs</h2>
        <span className={`text-sm ${overBudget ? "text-risk-high font-bold" : "text-muted"}`}>
          this month: ${monthTotal.toFixed(4)} / ~${MONTHLY_TARGET} target
        </span>
        {overBudget && (
          <span className="text-xs text-risk-high px-2 py-0.5 rounded-full" role="alert">
            over budget — check pipeline volume
          </span>
        )}
      </div>

      {!runs?.length ? (
        <Empty title="no model runs yet" hint="cost logging starts when the pipeline processes events" />
      ) : (
        <>
          <section aria-label="cost per day">
            <h3 className="text-sm font-medium mb-2">per day (last 14 days with activity)</h3>
            <div className="flex items-end gap-1 h-28" role="img" aria-label="bar chart of daily costs">
              {days.map(([day, cost]) => (
                <div key={day} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                  <div
                    className="w-full rounded-t bg-accent opacity-70"
                    style={{ height: `${Math.max(2, (cost / maxDayCost) * 90)}px` }}
                    title={`${day}: $${cost.toFixed(4)}`}
                  />
                  <span className="text-[9px] text-faint rotate-0 truncate w-full text-center">{day.slice(5)}</span>
                </div>
              ))}
            </div>
          </section>

          <section aria-label="cost per stage">
            <h3 className="text-sm font-medium mb-2">per stage</h3>
            <div className="space-y-1.5">
              {[...byStage.entries()].map(([stage, cost]) => (
                <div key={stage} className="flex justify-between text-sm">
                  <span className="text-muted">{STAGE_LABELS[stage] ?? stage}</span>
                  <span className="font-mono text-xs">${cost.toFixed(4)}</span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
