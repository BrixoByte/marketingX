import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Plus, Sparkles, Archive, ExternalLink, Bookmark, X, AlertTriangle,
  Building2, RefreshCw, Trash2, Compass, FileText,
} from "lucide-react";
import { api } from "../lib/api";
import { Skeleton, Empty, Button, useToast } from "../components/ui";

interface SwipeAnalysis {
  topic: string;
  post_type: string;
  hook_type: string;
  hook_text: string;
  cta_type: string;
  proof_type: string;
  structure: string[];
  why_it_works: string;
  reusable_pattern: string;
}

interface SwipeItem {
  id: string;
  url: string | null;
  text: string;
  author_handle: string | null;
  tags: string[];
  notes: string | null;
  status: string;
  created_at: string;
  analysis: SwipeAnalysis | null;
}

interface FeedItem {
  id: string;
  author_handle: string;
  url: string;
  text: string;
  posted_at: string | null;
  status: string;
  metrics: { likes?: number; reposts?: number; replies?: number; views?: number };
}

interface Source {
  id: string;
  kind: string;
  handle: string | null;
  query: string | null;
  label: string | null;
  active: boolean;
}

const TABS = [
  { to: "/radar/swipe", key: "swipe", label: "swipe file" },
  { to: "/radar/feed", key: "feed", label: "feed" },
  { to: "/radar/accounts", key: "accounts", label: "accounts" },
  { to: "/radar/patterns", key: "patterns", label: "patterns" },
];

export default function Radar({ tab }: { tab: string }) {
  return (
    <div className="space-y-5 max-w-3xl">
      <div className="flex items-center gap-4 border-b border-border">
        {TABS.map((t) => (
          <Link
            key={t.key}
            to={t.to}
            className={`pb-2 text-sm capitalize border-b-2 -mb-px transition-colors ${
              tab === t.key ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {tab === "swipe" && <SwipeTab />}
      {tab === "feed" && <FeedTab />}
      {tab === "accounts" && <AccountsTab />}
      {tab === "patterns" && <PatternsTab />}
    </div>
  );
}

// ---------- swipe file (v0) ----------
function SwipeTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, error } = useQuery({ queryKey: ["swipe"], queryFn: api.swipe });
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [tags, setTags] = useState("");
  const [notes, setNotes] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [analyzing, setAnalyzing] = useState<string | null>(null);
  const [angleFor, setAngleFor] = useState<SwipeItem | null>(null);

  const add = useMutation({
    mutationFn: () =>
      api.addSwipe({
        url: url || undefined,
        text,
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        notes: notes || undefined,
      }),
    onSuccess: () => {
      setUrl("");
      setText("");
      setTags("");
      setNotes("");
      void qc.invalidateQueries({ queryKey: ["swipe"] });
      toast("saved to swipe file");
    },
    onError: (e) => toast(`failed: ${(e as Error).message}`),
  });

  const archive = useMutation({
    mutationFn: (id: string) => api.updateSwipe(id, { status: "archived" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["swipe"] }),
  });

  const analyze = useMutation({
    mutationFn: (id: string) => {
      setAnalyzing(id);
      return api.analyzeSwipe(id);
    },
    onSuccess: () => {
      setAnalyzing(null);
      void qc.invalidateQueries({ queryKey: ["swipe"] });
      toast("structure analyzed");
    },
    onError: (e) => {
      setAnalyzing(null);
      toast(`analysis failed: ${(e as Error).message}`);
    },
  });

  if (isLoading) return <Skeleton className="h-40" />;
  if (error) return <Empty title="failed to load swipe file" hint={(error as Error).message} />;

  const items = (data?.items ?? []) as SwipeItem[];
  const visible = items.filter((i) => showArchived || i.status !== "archived");

  return (
    <div className="space-y-5">
      <div className="bg-raised border border-border rounded-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Plus size={14} className="text-accent-ink" aria-hidden="true" />
          <h2 className="text-sm font-medium">save a post to swipe file</h2>
        </div>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="post url (optional — x.com/.../status/...)"
          className="w-full border border-border rounded-control px-3 py-2 text-sm bg-bg"
        />
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="paste the post text here — structure analysis ke liye yahi use hoga"
          rows={4}
          className="w-full border border-border rounded-control px-3 py-2 text-sm bg-bg resize-y"
        />
        <div className="flex gap-2">
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="tags, comma separated (hook, cta, pricing…)"
            className="flex-1 border border-border rounded-control px-3 py-2 text-sm bg-bg"
          />
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="note — kyun save kiya?"
            className="flex-1 border border-border rounded-control px-3 py-2 text-sm bg-bg"
          />
        </div>
        <div className="flex items-center justify-between">
          <p className="text-xs text-subtle">inspiration ke liye — copy karne ke liye nahi. analysis sirf structure extract karti hai.</p>
          <Button onClick={() => add.mutate()} disabled={text.trim().length < 10 || add.isPending}>
            {add.isPending ? "saving…" : "save"}
          </Button>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm text-muted">
          {visible.length} item{visible.length === 1 ? "" : "s"}
        </p>
        <label className="flex items-center gap-2 text-xs text-muted cursor-pointer">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          show archived
        </label>
      </div>

      {visible.length === 0 && (
        <Empty
          title="swipe file empty"
          hint="koi achha post dekho to url/text paste karo — analyze par uska hook/structure/cta breakdown mil jayega"
        />
      )}

      <div className="space-y-3">
        {visible.map((item) => (
          <div
            key={item.id}
            className={`bg-raised border border-border rounded-card p-4 space-y-3 ${item.status === "archived" ? "opacity-50" : ""}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-muted">
                  {item.author_handle && <span className="text-fg">@{item.author_handle}</span>}
                  <span>{new Date(item.created_at).toLocaleDateString()}</span>
                  {item.url && (
                    <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-fg">
                      original <ExternalLink size={10} aria-hidden="true" />
                    </a>
                  )}
                </div>
                <p className="text-sm mt-1 whitespace-pre-wrap line-clamp-4">{item.text}</p>
              </div>
              <div className="flex gap-1 shrink-0">
                <button
                  onClick={() => analyze.mutate(item.id)}
                  disabled={analyzing === item.id}
                  className="p-1.5 rounded-control text-muted hover:text-accent-ink hover:bg-hover transition-colors disabled:opacity-40"
                  title="analyze structure"
                  aria-label="analyze structure"
                >
                  <Sparkles size={14} aria-hidden="true" className={analyzing === item.id ? "animate-pulse" : ""} />
                </button>
                {item.analysis && (
                  <button
                    onClick={() => setAngleFor(item)}
                    className="p-1.5 rounded-control text-muted hover:text-accent-ink hover:bg-hover transition-colors"
                    title="create angle — use this pattern with your own facts"
                    aria-label="create angle"
                  >
                    <Compass size={14} aria-hidden="true" />
                  </button>
                )}
                {item.status !== "archived" && (
                  <button
                    onClick={() => archive.mutate(item.id)}
                    className="p-1.5 rounded-control text-muted hover:text-fg hover:bg-hover transition-colors"
                    title="archive"
                    aria-label="archive"
                  >
                    <Archive size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {(item.tags.length > 0 || item.notes) && (
              <div className="flex flex-wrap items-center gap-2">
                {item.tags.map((t) => (
                  <span key={t} className="text-xs px-2 py-0.5 rounded-control border border-border text-muted">{t}</span>
                ))}
                {item.notes && <span className="text-xs text-subtle italic">{item.notes}</span>}
              </div>
            )}

            {item.analysis && (
              <div className="border-t border-border pt-3 space-y-2 text-sm">
                <div className="flex flex-wrap gap-2 text-xs">
                  <Chip label={`type: ${item.analysis.post_type}`} />
                  <Chip label={`hook: ${item.analysis.hook_type}`} />
                  <Chip label={`cta: ${item.analysis.cta_type}`} />
                  <Chip label={`proof: ${item.analysis.proof_type}`} />
                </div>
                <p className="text-xs text-muted">
                  <span className="text-fg">hook:</span> “{item.analysis.hook_text}”
                </p>
                <p className="text-xs text-muted">
                  <span className="text-fg">beats:</span> {item.analysis.structure.join(" → ")}
                </p>
                <p className="text-xs text-muted">
                  <span className="text-fg">why it works:</span> {item.analysis.why_it_works}
                </p>
                <p className="text-xs text-accent-ink">
                  <span className="text-fg">reusable pattern:</span> {item.analysis.reusable_pattern}
                </p>
              </div>
            )}
          </div>
        ))}
      </div>

      {angleFor && <AngleModal item={angleFor} onClose={() => setAngleFor(null)} />}
    </div>
  );
}

// v3: create angle — user's own facts + extracted pattern -> pipeline event
function AngleModal({ item, onClose }: { item: SwipeItem; onClose: () => void }) {
  const toast = useToast();
  const [facts, setFacts] = useState("");
  const [result, setResult] = useState<{ angle?: string; hook_options?: string[] } | null>(null);

  const create = useMutation({
    mutationFn: () => api.createAngle(item.id, facts),
    onSuccess: (data) => {
      setResult((data as { angle?: { angle?: string; hook_options?: string[] } }).angle ?? null);
      toast("angle created — pipeline event queued");
    },
    onError: (e) => toast(`failed: ${(e as Error).message}`),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="bg-raised border border-border rounded-card p-5 w-full max-w-lg space-y-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="create angle"
      >
        <h3 className="text-sm font-medium">create angle — your facts, their pattern</h3>
        <p className="text-xs text-muted">
          pattern: <span className="text-accent-ink">{item.analysis?.reusable_pattern}</span>
        </p>
        {!result ? (
          <>
            <textarea
              value={facts}
              onChange={(e) => setFacts(e.target.value)}
              rows={4}
              placeholder="apne VERIFIED facts likho — kya build kiya, kya result aaya, kya seekha. original post ka content nahi."
              className="w-full border border-border rounded-control px-3 py-2 text-sm bg-bg resize-y"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>cancel</Button>
              <Button onClick={() => create.mutate()} disabled={facts.trim().length < 10 || create.isPending}>
                {create.isPending ? "creating…" : "create angle"}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-2 text-sm">
              <p className="text-xs text-muted">angle:</p>
              <p className="text-sm">{result.angle}</p>
              {result.hook_options && result.hook_options.length > 0 && (
                <>
                  <p className="text-xs text-muted pt-2">hook options:</p>
                  {result.hook_options.map((h, i) => (
                    <p key={i} className="text-sm text-accent-ink">• {h}</p>
                  ))}
                </>
              )}
              <p className="text-xs text-subtle pt-2">
                pipeline event created — agle `devlog process` run mein ye draft ban jayega tumhari voice mein
              </p>
            </div>
            <div className="flex justify-end">
              <Button onClick={onClose}>done</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------- v1: feed ----------
function FeedTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const [statusFilter, setStatusFilter] = useState("new");
  const { data, isLoading, error } = useQuery({
    queryKey: ["radar-feed", statusFilter],
    queryFn: () => api.radarFeed(statusFilter),
  });

  const fetchNow = useMutation({
    mutationFn: api.radarFetch,
    onSuccess: (d) => {
      const r = d as { fetched?: number; inserted?: number; cost?: number; skipped?: string };
      void qc.invalidateQueries({ queryKey: ["radar-feed"] });
      toast(
        r.skipped
          ? `skipped: ${r.skipped}`
          : `fetched ${r.fetched ?? 0} tweets, ${r.inserted ?? 0} new — cost $${(r.cost ?? 0).toFixed(4)}`
      );
    },
    onError: (e) => toast(`fetch failed: ${(e as Error).message}`),
  });

  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) => api.radarItemAction(id, action),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ["radar-feed"] });
      if (v.action === "save") toast("saved to swipe file");
    },
    onError: (e) => toast(`failed: ${(e as Error).message}`),
  });

  const items = (data?.items ?? []) as FeedItem[];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex gap-1">
          {["new", "saved", "pain", "competitor", "ignored", "all"].map((f) => (
            <button
              key={f}
              onClick={() => setStatusFilter(f)}
              className={`text-xs px-2.5 py-1 rounded-control border transition-colors capitalize ${
                statusFilter === f ? "border-accent text-accent-ink" : "border-border text-muted hover:text-fg"
              }`}
            >
              {f}
            </button>
          ))}
        </div>
        <Button onClick={() => fetchNow.mutate()} disabled={fetchNow.isPending}>
          <RefreshCw size={13} aria-hidden="true" className={fetchNow.isPending ? "animate-spin" : ""} />
          {fetchNow.isPending ? "fetching…" : "fetch now"}
        </Button>
      </div>

      {isLoading && <Skeleton className="h-40" />}
      {error && <Empty title="failed to load feed" hint={(error as Error).message} />}

      {!isLoading && !error && items.length === 0 && (
        <Empty
          title={statusFilter === "new" ? "no new items" : `no ${statusFilter} items`}
          hint="accounts tab mein sources add karo, phir fetch now — daily auto-fetch bhi chalta hai (06:00 UTC)"
        />
      )}

      <div className="space-y-3">
        {items.map((item) => (
          <div key={item.id} className="bg-raised border border-border rounded-card p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs text-muted">
              <div className="flex items-center gap-2">
                <span className="text-fg">@{item.author_handle}</span>
                {item.posted_at && <span>{new Date(item.posted_at).toLocaleDateString()}</span>}
                <span className="tabular-nums">
                  {item.metrics?.likes ?? 0}♥ {item.metrics?.reposts ?? 0}↻ {item.metrics?.views ?? 0}👁
                </span>
              </div>
              <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-fg shrink-0">
                original <ExternalLink size={10} aria-hidden="true" />
              </a>
            </div>
            <p className="text-sm whitespace-pre-wrap">{item.text}</p>
            <div className="flex gap-1 pt-1">
              <ActionBtn icon={<Bookmark size={13} />} label="save" onClick={() => act.mutate({ id: item.id, action: "save" })} />
              <ActionBtn icon={<AlertTriangle size={13} />} label="pain" onClick={() => act.mutate({ id: item.id, action: "pain" })} />
              <ActionBtn icon={<Building2 size={13} />} label="competitor" onClick={() => act.mutate({ id: item.id, action: "competitor" })} />
              <ActionBtn icon={<X size={13} />} label="ignore" onClick={() => act.mutate({ id: item.id, action: "ignore" })} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ActionBtn({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-control border border-border text-muted hover:text-fg hover:border-fg/30 transition-colors capitalize"
    >
      {icon}
      {label}
    </button>
  );
}

// ---------- v1: accounts / sources ----------
function AccountsTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, error } = useQuery({ queryKey: ["radar-sources"], queryFn: api.radarSources });
  const { data: runsData } = useQuery({ queryKey: ["radar-runs"], queryFn: api.radarFetchRuns });
  const [kind, setKind] = useState<"account" | "query">("account");
  const [value, setValue] = useState("");

  const add = useMutation({
    mutationFn: () =>
      api.addRadarSource({
        kind,
        handle: kind === "account" ? value : undefined,
        query: kind === "query" ? value : undefined,
      }),
    onSuccess: () => {
      setValue("");
      void qc.invalidateQueries({ queryKey: ["radar-sources"] });
      toast("source added");
    },
    onError: (e) => toast(`failed: ${(e as Error).message}`),
  });

  const toggle = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => api.updateRadarSource(id, { active }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["radar-sources"] }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteRadarSource(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["radar-sources"] }),
  });

  if (isLoading) return <Skeleton className="h-40" />;
  if (error) return <Empty title="failed to load sources" hint={(error as Error).message} />;

  const sources = (data?.sources ?? []) as Source[];
  const accounts = sources.filter((s) => s.kind === "account");
  const queries = sources.filter((s) => s.kind === "query");
  const runs = (runsData?.runs ?? []) as Array<{ started_at: string; items_fetched: number; cost_usd: number; status: string }>;
  const monthSpent = runs
    .filter((r) => new Date(r.started_at).getUTCMonth() === new Date().getUTCMonth())
    .reduce((a, r) => a + (Number(r.cost_usd) || 0), 0);

  return (
    <div className="space-y-5">
      <div className="bg-raised border border-border rounded-card p-4 space-y-3">
        <h2 className="text-sm font-medium">add source</h2>
        <div className="flex gap-2">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as "account" | "query")}
            className="border border-border rounded-control px-2 py-2 text-sm bg-bg"
            aria-label="source kind"
          >
            <option value="account">account</option>
            <option value="query">query</option>
          </select>
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={kind === "account" ? "handle (without @)" : 'search query e.g. "looking for" ai tool'}
            className="flex-1 border border-border rounded-control px-3 py-2 text-sm bg-bg"
          />
          <Button onClick={() => add.mutate()} disabled={!value.trim() || add.isPending}>add</Button>
        </div>
        <p className="text-xs text-subtle">
          read-only public posts — spec limit: 5-10 accounts, 3-5 queries. Daily fetch 06:00 UTC + manual "fetch now" feed tab mein.
        </p>
      </div>

      <div className="flex items-center justify-between text-xs text-muted">
        <span>
          {accounts.length}/10 accounts · {queries.length}/5 queries
        </span>
        <span className="tabular-nums">month spend: ${monthSpent.toFixed(4)} / $2.00 cap</span>
      </div>

      {sources.length === 0 && (
        <Empty title="no sources yet" hint="competitors, creators, indie hackers ke handles add karo — ya pain-discovery queries" />
      )}

      <div className="space-y-2">
        {sources.map((src) => (
          <div key={src.id} className="flex items-center justify-between bg-raised border border-border rounded-card px-4 py-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className={`text-xs px-2 py-0.5 rounded-control border ${src.kind === "account" ? "border-accent/40 text-accent-ink" : "border-border text-muted"}`}>
                {src.kind}
              </span>
              <span className="text-sm truncate">{src.kind === "account" ? `@${src.handle}` : src.query}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => toggle.mutate({ id: src.id, active: !src.active })}
                className={`text-xs px-2 py-1 rounded-control border transition-colors ${
                  src.active ? "border-accent text-accent-ink" : "border-border text-muted"
                }`}
              >
                {src.active ? "active" : "paused"}
              </button>
              <button
                onClick={() => remove.mutate(src.id)}
                className="p-1.5 rounded-control text-muted hover:text-risk-high hover:bg-hover transition-colors"
                title="delete source"
                aria-label="delete source"
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {runs.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">recent fetch runs</h3>
          {runs.slice(0, 5).map((r, i) => (
            <div key={i} className="flex items-center justify-between text-xs text-muted bg-raised border border-border rounded-card px-4 py-2">
              <span>{new Date(r.started_at).toLocaleString()}</span>
              <span className="tabular-nums">
                {r.items_fetched} tweets · ${Number(r.cost_usd).toFixed(4)} · {r.status}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- v2: patterns + digest ----------
function PatternsTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, error } = useQuery({ queryKey: ["radar-patterns"], queryFn: api.radarPatterns });

  const digest = useMutation({
    mutationFn: api.radarDigest,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["radar-patterns"] });
      toast("weekly digest generated");
    },
    onError: (e) => toast(`digest failed: ${(e as Error).message}`),
  });

  if (isLoading) return <Skeleton className="h-40" />;
  if (error) return <Empty title="failed to load patterns" hint={(error as Error).message} />;

  const stats = data?.stats as {
    hook_counts: Record<string, number>;
    type_counts: Record<string, number>;
    cta_counts: Record<string, number>;
    total: number;
  };
  const report = data?.latest_digest as {
    created_at: string;
    period_start: string;
    period_end: string;
    report: {
      top_hooks?: Array<{ hook_type: string; count: number; example: string }>;
      top_patterns?: Array<{ pattern: string; why: string }>;
      pain_clusters?: Array<{ pain: string; evidence_count: number; content_angle: string }>;
      recommended_angles?: Array<{ angle: string; based_on: string }>;
      noise_note?: string;
    };
  } | null;

  return (
    <div className="space-y-5">
      {/* deterministic stats */}
      <div className="bg-raised border border-border rounded-card p-4 space-y-3">
        <h2 className="text-sm font-medium">structure stats — {stats.total} analyzed posts</h2>
        {stats.total === 0 ? (
          <p className="text-xs text-muted">swipe items analyze karo — yahan hook/type/cta distributions banenge</p>
        ) : (
          <div className="grid grid-cols-3 gap-4">
            <StatBlock title="hooks" counts={stats.hook_counts} total={stats.total} />
            <StatBlock title="post types" counts={stats.type_counts} total={stats.total} />
            <StatBlock title="ctas" counts={stats.cta_counts} total={stats.total} />
          </div>
        )}
      </div>

      {/* weekly digest */}
      <div className="bg-raised border border-border rounded-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium">weekly digest</h2>
          <Button onClick={() => digest.mutate()} disabled={digest.isPending}>
            <FileText size={13} aria-hidden="true" />
            {digest.isPending ? "generating…" : "generate digest"}
          </Button>
        </div>

        {!report && (
          <p className="text-xs text-muted">
            abhi tak koi digest nahi — week ke analyzed posts + pain/competitor marks se AI summary banti hai
          </p>
        )}

        {report && (
          <div className="space-y-4 text-sm">
            <p className="text-xs text-subtle">
              {report.period_start} → {report.period_end} · generated {new Date(report.created_at).toLocaleDateString()}
            </p>

            {report.report.top_patterns && report.report.top_patterns.length > 0 && (
              <Section title="top patterns">
                {report.report.top_patterns.map((p, i) => (
                  <p key={i} className="text-xs text-muted">
                    <span className="text-fg">{p.pattern}</span> — {p.why}
                  </p>
                ))}
              </Section>
            )}

            {report.report.pain_clusters && report.report.pain_clusters.length > 0 && (
              <Section title="pain clusters">
                {report.report.pain_clusters.map((p, i) => (
                  <div key={i} className="text-xs">
                    <p className="text-fg">{p.pain} <span className="text-subtle">({p.evidence_count}× evidence)</span></p>
                    <p className="text-accent-ink">angle: {p.content_angle}</p>
                  </div>
                ))}
              </Section>
            )}

            {report.report.recommended_angles && report.report.recommended_angles.length > 0 && (
              <Section title="recommended angles">
                {report.report.recommended_angles.map((a, i) => (
                  <p key={i} className="text-xs text-muted">
                    <span className="text-fg">{a.angle}</span> <span className="text-subtle">(based on: {a.based_on})</span>
                  </p>
                ))}
              </Section>
            )}

            {report.report.noise_note && <p className="text-xs text-subtle italic">{report.report.noise_note}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

function StatBlock({ title, counts, total }: { title: string; counts: Record<string, number>; total: number }) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-subtle capitalize">{title}</p>
      {entries.map(([k, n]) => (
        <div key={k} className="space-y-0.5">
          <div className="flex justify-between text-xs">
            <span className="text-muted">{k}</span>
            <span className="tabular-nums text-subtle">{n}</span>
          </div>
          <div className="h-1 bg-hover rounded-full overflow-hidden">
            <div className="h-full bg-accent/60 rounded-full" style={{ width: `${(n / total) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-fg capitalize">{title}</p>
      {children}
    </div>
  );
}

function Chip({ label }: { label: string }) {
  return <span className="px-2 py-0.5 rounded-control bg-hover text-muted">{label}</span>;
}
