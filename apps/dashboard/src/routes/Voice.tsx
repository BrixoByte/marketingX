import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, X, PencilLine } from "lucide-react";
import { api } from "../lib/api";
import { Skeleton, Empty } from "../components/ui";

// voice memory = what the system has learned about how you write:
// drafts you approved (good), rejected (bad), and edited (your corrections).
// these already feed the pipeline prompt — this page is the transparent view.
export default function Voice() {
  const { data: drafts, isLoading, error } = useQuery({ queryKey: ["drafts-all"], queryFn: () => api.drafts() });

  const { approved, rejected, edited } = useMemo(() => {
    const all = drafts ?? [];
    return {
      approved: all.filter((d) => ["ready", "manual_opened", "scheduled", "posted"].includes(d.status)),
      rejected: all.filter((d) => d.status === "rejected"),
      edited: all.filter((d) => d.quality !== null && d.quality !== undefined && d.status !== "rejected"),
    };
  }, [drafts]);

  if (isLoading) return <Skeleton className="h-40" />;
  if (error) return <Empty title="failed to load voice memory" hint={(error as Error).message} />;

  const total = approved.length + rejected.length;

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="bg-raised border border-border rounded-card p-4 space-y-2">
        <h2 className="text-sm font-medium">how voice learning works</h2>
        <p className="text-xs text-muted leading-relaxed">
          every draft you approve, reject or edit teaches the pipeline. approved drafts become positive examples,
          rejected ones become anti-examples, and your edits show exactly how you fix ai writing. next drafts use these automatically.
        </p>
        <div className="flex gap-4 text-xs tabular-nums pt-1">
          <span className="text-risk-low">{approved.length} approved</span>
          <span className="text-risk-high">{rejected.length} rejected</span>
          <span className="text-faint">{total} total signals</span>
        </div>
      </div>

      {total === 0 ? (
        <Empty title="no voice signals yet" hint="review drafts in the queue — every approve/reject/edit trains your voice" />
      ) : (
        <>
          {approved.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-medium text-muted uppercase tracking-wide inline-flex items-center gap-1.5">
                <Check size={12} className="text-risk-low" aria-hidden="true" /> sounds like you
              </h3>
              <div className="space-y-1.5">
                {approved.slice(0, 5).map((d) => (
                  <div key={d.id} className="bg-raised border border-border rounded-card p-3">
                    <p className="text-sm text-muted line-clamp-2">{d.text}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {rejected.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-medium text-muted uppercase tracking-wide inline-flex items-center gap-1.5">
                <X size={12} className="text-risk-high" aria-hidden="true" /> doesn't sound like you
              </h3>
              <div className="space-y-1.5">
                {rejected.slice(0, 5).map((d) => (
                  <div key={d.id} className="bg-raised border border-border/60 rounded-card p-3 opacity-70">
                    <p className="text-sm text-muted line-clamp-2">{d.text}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {edited.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-medium text-muted uppercase tracking-wide inline-flex items-center gap-1.5">
                <PencilLine size={12} className="text-accent-ink" aria-hidden="true" /> your corrections
              </h3>
              <p className="text-xs text-faint">edited drafts carry the strongest signal — the diff shows your exact style fixes</p>
            </section>
          )}
        </>
      )}

      <div className="bg-raised border border-border rounded-card p-4 space-y-2">
        <h3 className="text-sm font-medium">voice profile file</h3>
        <p className="text-xs text-muted leading-relaxed">
          for the strongest results, paste 15-30 of your real past posts into <code className="text-accent-ink">voice-profile.md</code> in
          the project root — blank line between posts. these become permanent style examples in every draft prompt.
        </p>
      </div>
    </div>
  );
}
