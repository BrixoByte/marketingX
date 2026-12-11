import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { X, TrendingUp, Plus, RefreshCw, FlaskConical} from "lucide-react";
import { api } from "../lib/api";
import { Skeleton, Empty, Button, useToast } from "../components/ui";

type MetricsRow = NonNullable<Awaited<ReturnType<typeof api.metrics>>["metrics"]>[number];

const FIELDS = ["impressions", "likes", "replies", "reposts", "bookmarks", "profile_clicks", "url_clicks", "follows"] as const;

function engagementRate(m: MetricsRow): number | null {
  if (!m.impressions || m.impressions === 0) return null;
  const engagement = (m.likes ?? 0) + (m.replies ?? 0) + (m.reposts ?? 0) + (m.bookmarks ?? 0);
  return (engagement / m.impressions) * 100;
}

function AddMetricsModal({ postId, postText, onClose }: { postId: string; postText: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [values, setValues] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => {
      const nums: Record<string, number> = {};
      for (const [k, v] of Object.entries(values)) {
        const n = Number(v);
        if (v.trim() !== "" && Number.isFinite(n) && n >= 0) nums[k] = n;
      }
      return api.addMetrics(postId, nums);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["metrics"] });
      toast("metrics saved");
      onClose();
    },
    onError: (e) => toast(`failed: ${(e as Error).message}`),
  });

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="add metrics">
      <div className="w-full max-w-sm bg-raised border border-border rounded-card p-4 space-y-3 max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">add metrics</h3>
          <button onClick={onClose} aria-label="close" className="p-1.5 rounded-control hover:bg-hover text-muted hover:text-ink">
            <X size={14} strokeWidth={1.8} />
          </button>
        </div>
        <p className="text-xs text-faint line-clamp-2">{postText}</p>
        <div className="grid grid-cols-2 gap-2">
          {FIELDS.map((f) => (
            <label key={f} className="space-y-1">
              <span className="text-xs text-muted capitalize block">{f.replace("_", " ")}</span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={values[f] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
                className="w-full border border-border rounded-control px-2 py-1.5 text-sm bg-bg tabular-nums"
                placeholder="0"
              />
            </label>
          ))}
        </div>
        <Button variant="primary" className="w-full" disabled={save.isPending} onClick={() => save.mutate()}>
          save snapshot
        </Button>
        <p className="text-xs text-faint">enter numbers from X analytics — take snapshots at 24h and 7d for comparison</p>
      </div>
    </div>,
    document.body
  );
}

export default function Performance() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, error } = useQuery({ queryKey: ["metrics"], queryFn: api.metrics });
  const { data: posts } = useQuery({ queryKey: ["posts"], queryFn: () => api.posts() });
  const { data: expData } = useQuery({ queryKey: ["experiments"], queryFn: api.experiments });
  const [addingFor, setAddingFor] = useState<{ id: string; text: string } | null>(null);

  const snapshot = useMutation({
    mutationFn: api.snapshotMetrics,
    onSuccess: (d) => {
      void qc.invalidateQueries({ queryKey: ["metrics"] });
      void qc.invalidateQueries({ queryKey: ["experiments"] });
      const r = d as { snapshotted?: number; cost_usd?: number };
      toast(`snapshotted ${r.snapshotted ?? 0} posts — cost $${(r.cost_usd ?? 0).toFixed(4)}`);
    },
    onError: (e) => toast(`snapshot failed: ${(e as Error).message}`),
  });

  const rows = data?.metrics ?? [];

  // latest snapshot per post
  const latestByPost = useMemo(() => {
    const map = new Map<string, MetricsRow>();
    for (const m of rows) {
      if (!map.has(m.post_id)) map.set(m.post_id, m);
    }
    return map;
  }, [rows]);

  // insights: engagement rate by post type
  const typeInsights = useMemo(() => {
    const byType = new Map<string, { rates: number[]; impressions: number; count: number }>();
    for (const m of latestByPost.values()) {
      const type = m.posts?.drafts?.post_candidates?.type ?? "unknown";
      const rate = engagementRate(m);
      const cur = byType.get(type) ?? { rates: [], impressions: 0, count: 0 };
      if (rate !== null) cur.rates.push(rate);
      cur.impressions += m.impressions ?? 0;
      cur.count++;
      byType.set(type, cur);
    }
    return [...byType.entries()]
      .map(([type, v]) => ({
        type,
        avgRate: v.rates.length > 0 ? v.rates.reduce((a, b) => a + b, 0) / v.rates.length : null,
        impressions: v.impressions,
        count: v.count,
      }))
      .sort((a, b) => (b.avgRate ?? 0) - (a.avgRate ?? 0));
  }, [latestByPost]);

  // posts without any metrics yet — the entry point for manual input
  const untracked = useMemo(() => {
    const tracked = new Set(latestByPost.keys());
    return (posts ?? []).filter((p) => !tracked.has(p.id) && ["posted", "scheduled"].includes(p.status));
  }, [posts, latestByPost]);

  if (isLoading) return <Skeleton className="h-40" />;
  if (error) return <Empty title="failed to load performance" hint={(error as Error).message} />;

  const hasData = latestByPost.size > 0;

  return (
    <div className="space-y-6 max-w-4xl">
      {/* auto snapshot — public metrics via intel provider, no official api needed */}
      <div className="flex items-center justify-between bg-raised border border-border rounded-card px-4 py-3">
        <p className="text-xs text-muted">
          auto-snapshot public metrics (likes, reposts, replies, views, bookmarks) for posts with x urls
        </p>
        <Button onClick={() => snapshot.mutate()} disabled={snapshot.isPending}>
          <RefreshCw size={13} aria-hidden="true" className={snapshot.isPending ? "animate-spin" : ""} />
          {snapshot.isPending ? "snapshotting…" : "snapshot now"}
        </Button>
      </div>

      {/* experiments — feature x engagement correlation */}
      {Array.isArray(expData?.experiments) && expData.experiments.length > 0 && (
        <div className="bg-raised border border-border rounded-card p-4 space-y-3">
          <div className="flex items-center gap-2">
            <FlaskConical size={14} className="text-accent-ink" aria-hidden="true" />
            <h2 className="text-sm font-medium">experiments — what correlates with engagement</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(expData.experiments as Array<{ dimension: string; variants: Array<{ variant: string; posts: number; avg_impressions: number; avg_likes: number; engagement_rate: number | null }> }>).map((dim) => (
              <div key={dim.dimension} className="space-y-1.5">
                <p className="text-xs text-subtle capitalize">{dim.dimension.replace("_", " ")}</p>
                {dim.variants.sort((a, b) => (b.engagement_rate ?? 0) - (a.engagement_rate ?? 0)).map((v) => (
                  <div key={v.variant} className="flex items-center justify-between text-xs bg-bg rounded-control px-3 py-2">
                    <span className="text-muted">{v.variant} <span className="text-subtle">({v.posts})</span></span>
                    <span className="tabular-nums">
                      {v.engagement_rate !== null ? <span className="text-accent-ink">{v.engagement_rate}% eng</span> : <span className="text-subtle">n/a</span>}
                      {" · "}{v.avg_likes} likes · {v.avg_impressions} impr
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p className="text-xs text-subtle">small sample warning — correlation nahi causation. 10+ posts per variant hone par trust karo.</p>
        </div>
      )}

      {/* insights strip */}
      {hasData && typeInsights.length > 0 && (
        <div className="bg-raised border border-border rounded-card p-4 space-y-3">
          <div className="flex items-center gap-2">
            <TrendingUp size={14} className="text-accent-ink" aria-hidden="true" />
            <h2 className="text-sm font-medium">what's working — engagement rate by post type</h2>
          </div>
          <div className="space-y-1.5">
            {typeInsights.map((t) => (
              <div key={t.type} className="flex items-center gap-3 text-sm">
                <span className="w-28 text-muted capitalize text-xs">{t.type.replace("_", " ")}</span>
                <div className="flex-1 h-1.5 rounded-full bg-hover overflow-hidden">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: `${Math.min(100, ((t.avgRate ?? 0) / Math.max(1, ...typeInsights.map((x) => x.avgRate ?? 0))) * 100)}%` }}
                  />
                </div>
                <span className="text-xs tabular-nums text-faint w-20 text-right">
                  {t.avgRate !== null ? `${t.avgRate.toFixed(1)}% eng` : "—"}
                </span>
                <span className="text-xs tabular-nums text-faint w-16 text-right">{t.count} post(s)</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* untracked posts — needs manual metrics */}
      {untracked.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-medium text-muted">posts missing metrics</h2>
          {untracked.slice(0, 6).map((p) => (
            <div key={p.id} className="bg-raised border border-border rounded-card p-3 flex items-start gap-3">
              <p className="text-sm text-muted flex-1 line-clamp-2">{p.drafts?.text ?? "—"}</p>
              <Button variant="secondary" className="shrink-0 inline-flex items-center gap-1" onClick={() => setAddingFor({ id: p.id, text: p.drafts?.text ?? "" })}>
                <Plus size={12} aria-hidden="true" /> add metrics
              </Button>
            </div>
          ))}
        </div>
      )}

      {/* tracked posts table */}
      {hasData ? (
        <div className="space-y-2">
          <h2 className="text-sm font-medium text-muted">tracked posts</h2>
          {[...latestByPost.values()].map((m) => {
            const rate = engagementRate(m);
            return (
              <div key={m.post_id} className="bg-raised border border-border rounded-card p-3 space-y-2">
                <div className="flex items-start gap-3">
                  <p className="text-sm flex-1 line-clamp-2">{m.posts?.drafts?.text ?? "—"}</p>
                  {m.posts?.x_post_url && (
                    <a href={m.posts.x_post_url} target="_blank" rel="noreferrer" className="text-xs text-accent-ink hover:underline shrink-0">
                      view on X
                    </a>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-faint tabular-nums">
                  <span>{m.impressions ?? 0} impr</span>
                  <span>{m.likes ?? 0} likes</span>
                  <span>{m.replies ?? 0} replies</span>
                  <span>{m.bookmarks ?? 0} saves</span>
                  {rate !== null && <span className="text-accent-ink font-medium">{rate.toFixed(1)}% eng</span>}
                  <span className="ml-auto">{new Date(m.captured_at).toLocaleDateString()}</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        untracked.length === 0 && (
          <Empty
            title="no performance data yet"
            hint="post something via open-in-x, paste the x link in posts, then add metrics here after 24h — this page learns what works for your account"
          />
        )
      )}

      {addingFor && <AddMetricsModal postId={addingFor.id} postText={addingFor.text} onClose={() => setAddingFor(null)} />}
    </div>
  );
}
