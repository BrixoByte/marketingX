import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { Card, Skeleton, Empty, useToast } from "../components/ui";
import { Inbox, CheckCircle, ExternalLink, DollarSign, ArrowRight } from "lucide-react";

function Stat({ label, value, sub, icon: Icon }: { label: string; value: string; sub?: string; icon: React.ElementType }) {
  return (
    <Card className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs text-faint uppercase tracking-wide">{label}</span>
        <Icon size={15} strokeWidth={1.8} className="text-faint" />
      </div>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {sub && <p className="text-xs text-muted">{sub}</p>}
    </Card>
  );
}

// weekly review — phase 6 generator output
function WeeklyReviewCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data } = useQuery({ queryKey: ["weekly-review"], queryFn: api.weeklyReview });

  const gen = useMutation({
    mutationFn: api.generateWeeklyReview,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["weekly-review"] });
      toast("weekly review generated");
    },
    onError: (e) => toast(`failed: ${(e as Error).message}`),
  });

  const review = data?.review as {
    period_start: string;
    period_end: string;
    report: { week_summary?: string; lesson?: string; next_focus?: string; cost_note?: string };
  } | null;

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium">weekly review</h2>
        <button
          onClick={() => gen.mutate()}
          disabled={gen.isPending}
          className="text-xs px-2.5 py-1 rounded-control border border-accent text-accent-ink hover:bg-hover transition-colors disabled:opacity-50"
        >
          {gen.isPending ? "generating…" : "generate"}
        </button>
      </div>
      {!review ? (
        <p className="text-xs text-muted">week-end par generate karo — shipped work, best post, cost, lesson, next focus ka honest summary</p>
      ) : (
        <div className="space-y-2 text-xs">
          <p className="text-subtle">{review.period_start} → {review.period_end}</p>
          {review.report.week_summary && <p className="text-muted">{review.report.week_summary}</p>}
          {review.report.lesson && <p className="text-muted"><span className="text-fg">lesson:</span> {review.report.lesson}</p>}
          {review.report.next_focus && <p className="text-accent-ink"><span className="text-fg">next focus:</span> {review.report.next_focus}</p>}
        </div>
      )}
    </Card>
  );
}

// content calendar: type balance over the last 14 days + repetition warning + next suggestion
const TYPE_ORDER = ["bug_story", "progress", "lesson", "feature_shipped", "milestone", "demo", "failure", "decision", "question_poll", "before_after", "resource_drop"];

function TypeBalance({ drafts }: { drafts: { created_at: string; post_candidates?: { type?: string } | null }[] }) {
  const cutoff = Date.now() - 14 * 86400_000;
  const recent = drafts.filter((d) => new Date(d.created_at).getTime() > cutoff);
  const counts = new Map<string, number>();
  for (const d of recent) {
    const t = d.post_candidates?.type ?? "unknown";
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  if (recent.length === 0) return null;

  const maxType = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const overused = maxType && maxType[1] >= 3 ? maxType[0] : null;
  // next suggestion: a strong type not used recently
  const suggestion = TYPE_ORDER.find((t) => !counts.has(t)) ?? TYPE_ORDER.find((t) => (counts.get(t) ?? 0) < (maxType?.[1] ?? 0));

  return (
    <Card className="space-y-3">
      <h2 className="text-sm font-medium">type balance — last 14 days</h2>
      <div className="flex flex-wrap gap-2">
        {[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([type, n]) => (
          <span
            key={type}
            className={`text-xs px-2 py-1 rounded-control border tabular-nums ${
              type === overused ? "border-risk-med/50 text-risk-med" : "border-border text-muted"
            }`}
          >
            {type.replace("_", " ")} ×{n}
          </span>
        ))}
      </div>
      {overused && (
        <p className="text-xs text-risk-med">
          repetition warning — {overused.replace("_", " ")} is {Math.round((maxType[1] / recent.length) * 100)}% of recent drafts, mix it up
        </p>
      )}
      {suggestion && (
        <p className="text-xs text-muted">
          next suggested type: <span className="text-accent-ink capitalize">{suggestion.replace("_", " ")}</span>
        </p>
      )}
    </Card>
  );
}

export default function Dashboard() {
  const { data: drafts, isLoading } = useQuery({ queryKey: ["drafts"], queryFn: () => api.drafts() });
  const { data: cap } = useQuery({ queryKey: ["daily-cap"], queryFn: api.dailyCap });
  const { data: posts } = useQuery({ queryKey: ["posts"], queryFn: () => api.posts() });
  const { data: runs } = useQuery({ queryKey: ["costs"], queryFn: api.costs });

  const queueCount = drafts?.filter((d) => d.status === "needs_review").length ?? 0;
  const readyCount = drafts?.filter((d) => d.status === "ready").length ?? 0;
  const postedCount = posts?.filter((p) => p.status === "posted").length ?? 0;
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const monthCost = (runs ?? [])
    .filter((r) => new Date(r.created_at) >= monthStart)
    .reduce((s, r) => s + Number(r.cost_usd), 0);
  const recent = (drafts ?? []).slice(0, 3);

  if (isLoading) {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}
        </div>
        <Skeleton className="h-40" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="in queue" value={String(queueCount)} sub="drafts waiting for review" icon={Inbox} />
        <Stat label="ready" value={String(readyCount)} sub="approved, can open in X" icon={CheckCircle} />
        <Stat
          label="daily cap"
          value={cap ? `${cap.originals_today}/${cap.max}` : "—"}
          sub="originals today"
          icon={ExternalLink}
        />
        <Stat
          label="llm cost"
          value={`$${monthCost.toFixed(3)}`}
          sub={`this month · budget $3`}
          icon={DollarSign}
        />
      </div>

      <WeeklyReviewCard />

      <TypeBalance drafts={drafts ?? []} />

      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium">latest drafts</h2>
          <Link to="/posts" className="text-xs text-accent-ink hover:underline flex items-center gap-1">
            review all <ArrowRight size={12} />
          </Link>
        </div>
        {recent.length === 0 ? (
          <Empty title="no drafts yet" hint="capture moments with devlog, then run the pipeline" />
        ) : (
          <ul className="divide-y divide-border">
            {recent.map((d) => (
              <li key={d.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start gap-3">
                <span
                  className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                    d.risk === "high" ? "bg-risk-high" : d.risk === "medium" ? "bg-risk-med" : "bg-risk-low"
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-sm truncate">{d.text}</p>
                  <p className="text-xs text-faint mt-0.5">
                    {d.post_candidates?.type ?? "draft"} · v{d.variant} · {d.status}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="space-y-2">
        <h2 className="text-sm font-medium">posted so far</h2>
        <p className="text-sm text-muted">
          {postedCount === 0
            ? "nothing posted yet — approve a draft and open it in X"
            : `${postedCount} post(s) published · ${(posts ?? []).filter((p) => p.status === "scheduled").length} scheduled`}
        </p>
      </Card>
    </div>
  );
}
