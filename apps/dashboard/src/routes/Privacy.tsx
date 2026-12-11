import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert, ShieldCheck, Eye } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { Skeleton, Empty, Button, useToast } from "../components/ui";

// privacy center — everything the system knows about sensitive data in your captures
export default function Privacy() {
  const { data, isLoading, error } = useQuery({ queryKey: ["assets"], queryFn: api.assets });

  const { secretRisk, qaPending, qaPassed, redactedCount } = useMemo(() => {
    const all = data?.assets ?? [];
    return {
      secretRisk: all.filter((a) => a.qa_secrets),
      qaPending: all.filter((a) => !a.qa_at),
      qaPassed: all.filter((a) => a.qa_at && !a.qa_secrets),
      redactedCount: all.filter((a) => a.redacted).length,
    };
  }, [data]);

  if (isLoading) return <Skeleton className="h-40" />;
  if (error) return <Empty title="failed to load privacy center" hint={(error as Error).message} />;

  const total = (data?.assets ?? []).length;

  return (
    <div className="space-y-6 max-w-3xl">
      {/* summary tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-raised border border-border rounded-card p-3">
          <div className="text-xl tabular-nums">{total}</div>
          <div className="text-xs text-faint">screenshots stored</div>
        </div>
        <div className="bg-raised border border-border rounded-card p-3">
          <div className={`text-xl tabular-nums ${secretRisk.length > 0 ? "text-risk-high" : ""}`}>{secretRisk.length}</div>
          <div className="text-xs text-faint">secret risk flagged</div>
        </div>
        <div className="bg-raised border border-border rounded-card p-3">
          <div className="text-xl tabular-nums">{qaPending.length}</div>
          <div className="text-xs text-faint">qa pending</div>
        </div>
        <div className="bg-raised border border-border rounded-card p-3">
          <div className="text-xl tabular-nums">{redactedCount}</div>
          <div className="text-xs text-faint">redacted</div>
        </div>
      </div>

      {/* protection model */}
      <div className="bg-raised border border-border rounded-card p-4 space-y-2">
        <h2 className="text-sm font-medium inline-flex items-center gap-2">
          <ShieldCheck size={14} className="text-risk-low" aria-hidden="true" /> protection layers
        </h2>
        <ul className="text-xs text-muted space-y-1.5 leading-relaxed">
          <li>· extension never captures file contents — only redacted paths, counts, languages</li>
          <li>· `.env`, secrets, keys: even their paths are excluded client-side</li>
          <li>· screenshots skip automatically when a secrets file is visible in the editor</li>
          <li>· 5-second cancel window before every screenshot upload</li>
          <li>· server re-checks project permission on every event and asset upload</li>
          <li>· vision qa scans every screenshot for visible secrets before it can be used in a post</li>
        </ul>
      </div>

      {/* secret risk list */}
      {secretRisk.length > 0 ? (
        <section className="space-y-2">
          <h3 className="text-xs font-medium text-risk-high uppercase tracking-wide inline-flex items-center gap-1.5">
            <ShieldAlert size={12} aria-hidden="true" /> flagged — review before any use
          </h3>
          {secretRisk.map((a) => (
            <div key={a.id} className="bg-raised border border-risk-high/40 rounded-card p-3 space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted">{a.events?.project ?? "unknown project"}</span>
                <span className="text-faint">{new Date(a.created_at).toLocaleDateString()}</span>
              </div>
              {a.qa_notes && <p className="text-xs text-faint">{a.qa_notes}</p>}
              <Link to="/gallery" className="text-xs text-accent-ink hover:underline inline-flex items-center gap-1">
                <Eye size={11} aria-hidden="true" /> review in gallery
              </Link>
            </div>
          ))}
        </section>
      ) : (
        total > 0 && (
          <div className="bg-raised border border-border rounded-card p-4 text-sm text-muted">
            no screenshots flagged with visible secrets — vision qa is doing its job
          </div>
        )
      )}

      {qaPending.length > 0 && (
        <p className="text-xs text-faint">{qaPending.length} screenshot(s) waiting for vision qa — it runs during `devlog process`</p>
      )}
      {/* policy watch — phase 6 */}
      <PolicyWatch />
    </div>
  );
}


// policy watch: human-review alerts for official policy changes — never auto-compliance decisions
function PolicyWatch() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data } = useQuery({ queryKey: ["policy-alerts"], queryFn: api.policyAlerts });

  const check = useMutation({
    mutationFn: api.policyCheck,
    onSuccess: (d) => {
      void qc.invalidateQueries({ queryKey: ["policy-alerts"] });
      const r = d as { checked?: number; alerts?: number };
      toast(`checked ${r.checked ?? 0} pages — ${r.alerts ?? 0} new alerts`);
    },
    onError: (e) => toast(`check failed: ${(e as Error).message}`),
  });

  const review = useMutation({
    mutationFn: (id: string) => api.reviewPolicyAlert(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["policy-alerts"] }),
  });

  const alerts = data?.alerts ?? [];
  const unreviewed = alerts.filter((a) => !a.reviewed);

  return (
    <div className="bg-raised border border-border rounded-card p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-medium">policy watch</h2>
          <p className="text-xs text-subtle">
            official X policy pages monitored daily — alerts need YOUR review, never auto-decisions
            {data?.last_check ? ` · last check ${new Date(data.last_check).toLocaleDateString()}` : ""}
          </p>
        </div>
        <Button onClick={() => check.mutate()} disabled={check.isPending}>
          {check.isPending ? "checking…" : "check now"}
        </Button>
      </div>

      {unreviewed.length === 0 && alerts.length === 0 && (
        <p className="text-xs text-muted">no alerts — pages unchanged since monitoring started</p>
      )}

      <div className="space-y-2">
        {alerts.map((a) => {
          const sum = a.summary as { what_changed?: string; relevance?: string; action_needed?: string };
          return (
            <div key={a.id} className={`border rounded-control p-3 space-y-1.5 ${a.reviewed ? "border-border opacity-50" : "border-risk-med/50"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-subtle truncate">{a.url}</span>
                <div className="flex items-center gap-2 shrink-0">
                  {sum.relevance && (
                    <span className={`text-xs px-2 py-0.5 rounded-control border ${sum.relevance === "high" ? "border-risk-high/50 text-risk-high" : "border-border text-muted"}`}>
                      {sum.relevance}
                    </span>
                  )}
                  {!a.reviewed && (
                    <button
                      onClick={() => review.mutate(a.id)}
                      className="text-xs px-2 py-1 rounded-control border border-accent text-accent-ink hover:bg-hover transition-colors"
                    >
                      mark reviewed
                    </button>
                  )}
                </div>
              </div>
              {sum.what_changed && <p className="text-xs text-muted"><span className="text-fg">changed:</span> {sum.what_changed}</p>}
              {sum.action_needed && <p className="text-xs text-muted"><span className="text-fg">suggested action:</span> {sum.action_needed}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
