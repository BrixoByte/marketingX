import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { X, ShieldAlert, ShieldCheck, Eye, FileText, ImagePlus, Check } from "lucide-react";
import { api } from "../lib/api";
import { Skeleton, Empty } from "../components/ui";

type Asset = NonNullable<Awaited<ReturnType<typeof api.assets>>["assets"]>[number];

// privacy gate: never display an image before its secret scan completed,
// and never display one flagged for secrets — even though it's the owner's own file,
// the cloud copy must not be casually re-exposed.
function displayable(asset: Asset): boolean {
  return Boolean(asset.qa_at) && !asset.qa_secrets;
}

function ScanBlocked({ asset, small }: { asset: Asset; small?: boolean }) {
  return (
    <div className={`w-full h-full flex flex-col items-center justify-center gap-1 bg-hover text-faint ${small ? "aspect-video" : "py-16"}`}>
      <ShieldAlert size={small ? 18 : 28} aria-hidden="true" />
      <span className="text-xs">{asset.qa_at ? "hidden — secret risk flagged" : "scan pending — hidden until checked"}</span>
    </div>
  );
}

function Thumb({ asset, onOpen }: { asset: Asset; onOpen: () => void }) {
  const { data } = useQuery({
    queryKey: ["asset-url", asset.id],
    queryFn: () => api.assetUrl(asset.id),
    staleTime: 55 * 60_000, // signed urls live 1h — refresh slightly before
  });
  return (
    <button
      onClick={onOpen}
      className="block w-full aspect-video bg-hover rounded-t-card overflow-hidden focus-visible:outline-2 focus-visible:outline-accent"
      aria-label="open preview"
    >
      {!displayable(asset) ? (
        <ScanBlocked asset={asset} small />
      ) : data?.url ? (
        <img src={data.url} alt="screenshot" className="w-full h-full object-cover" loading="lazy" />
      ) : (
        <div className="w-full h-full animate-pulse bg-hover" />
      )}
    </button>
  );
}

function QaBadges({ asset }: { asset: Asset }) {
  const items: { icon: typeof ShieldCheck; label: string; tone: string }[] = [];
  if (asset.redacted) items.push({ icon: ShieldCheck, label: "redacted", tone: "text-risk-low" });
  if (asset.qa_at) {
    if (asset.qa_secrets) items.push({ icon: ShieldAlert, label: "secret risk", tone: "text-risk-high" });
    if (asset.qa_readable === false) items.push({ icon: Eye, label: "unreadable", tone: "text-risk-med" });
    if (asset.qa_readable === true && !asset.qa_secrets) items.push({ icon: ShieldCheck, label: "qa pass", tone: "text-risk-low" });
  } else {
    items.push({ icon: Eye, label: "qa pending", tone: "text-faint" });
  }
  if (asset.review_status === "approved") items.push({ icon: Check, label: "approved", tone: "text-risk-low" });
  if (asset.review_status === "rejected") items.push({ icon: ShieldAlert, label: "rejected", tone: "text-risk-high" });
  // v9 provenance: how/why the shot was captured + before/after pairing
  if (asset.capture_trigger && asset.capture_trigger !== "manual") {
    items.push({ icon: Eye, label: asset.capture_trigger.replace(/_/g, " "), tone: "text-faint" });
  }
  if (asset.paired_asset_id) items.push({ icon: Check, label: "before/after pair", tone: "text-risk-low" });
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((it) => (
        <span key={it.label} className={`inline-flex items-center gap-1 text-xs ${it.tone}`}>
          <it.icon size={12} strokeWidth={1.8} aria-hidden="true" />
          {it.label}
        </span>
      ))}
    </div>
  );
}

function ReviewActions({ asset }: { asset: Asset }) {
  const qc = useQueryClient();
  const review = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "approve" | "reject" }) => api.reviewAsset(id, action),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["assets"] }),
  });
  const undo = useMutation({
    mutationFn: (id: string) => api.undoRejectAsset(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["assets"] }),
  });
  const busy = review.isPending || undo.isPending;
  if (asset.review_status === "deleted") return null;
  if (asset.review_status === "rejected") {
    const undoable = !asset.deletion_due_at || new Date(asset.deletion_due_at) > new Date();
    return (
      <div className="flex items-center gap-2 text-xs">
        <span className="text-risk-high">rejected — deletes {asset.deletion_due_at ? new Date(asset.deletion_due_at).toLocaleString() : "soon"}</span>
        {undoable && (
          <button onClick={() => undo.mutate(asset.id)} disabled={busy} className="text-muted hover:text-ink px-1.5 py-0.5 rounded-control hover:bg-hover">
            undo
          </button>
        )}
      </div>
    );
  }
  if (asset.review_status === "approved") {
    return <span className="text-xs text-risk-low inline-flex items-center gap-1"><Check size={11} aria-hidden="true" /> approved for use</span>;
  }
  return (
    <div className="flex items-center gap-1.5">
      <button
        onClick={() => review.mutate({ id: asset.id, action: "approve" })}
        disabled={busy}
        className="inline-flex items-center gap-1 text-xs text-risk-low px-1.5 py-0.5 rounded-control hover:bg-hover disabled:opacity-50"
      >
        <Check size={12} aria-hidden="true" /> approve
      </button>
      <button
        onClick={() => review.mutate({ id: asset.id, action: "reject" })}
        disabled={busy}
        className="inline-flex items-center gap-1 text-xs text-risk-high px-1.5 py-0.5 rounded-control hover:bg-hover disabled:opacity-50"
      >
        <X size={12} aria-hidden="true" /> reject
      </button>
    </div>
  );
}

function PreviewModal({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const { data } = useQuery({
    queryKey: ["asset-url", asset.id],
    queryFn: () => api.assetUrl(asset.id),
    staleTime: 55 * 60_000,
  });
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="screenshot preview">
      <div className="max-w-4xl w-full max-h-full flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="text-sm text-muted">
            {asset.events?.project ?? "unknown project"} · {new Date(asset.created_at).toLocaleString()}
          </div>
          <button onClick={onClose} aria-label="close preview" className="p-1.5 rounded-control hover:bg-hover text-muted hover:text-ink">
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
        {displayable(asset) && data?.url ? (
          <img src={data.url} alt="screenshot full preview" className="max-h-[75vh] w-auto mx-auto rounded-card border border-border object-contain" />
        ) : (
          <div className="rounded-card border border-border">
            <ScanBlocked asset={asset} />
          </div>
        )}
        {asset.qa_notes && <p className="text-xs text-faint">qa: {asset.qa_notes}</p>}
        {asset.related_drafts.length > 0 && (
          <div className="flex gap-2 items-center text-xs text-muted">
            <FileText size={12} aria-hidden="true" />
            linked to {asset.related_drafts.length} draft(s) — status: {asset.related_drafts.map((d) => d.status).join(", ")}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

function UseInDraftModal({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["drafts-all"], queryFn: () => api.drafts() });
  const [done, setDone] = useState<string | null>(null);
  const link = useMutation({
    mutationFn: ({ draftId, role }: { draftId: string; role: string }) => api.linkAsset(draftId, asset.id, role),
    onSuccess: (_d, vars) => {
      setDone(vars.draftId);
      void qc.invalidateQueries({ queryKey: ["assets"] });
    },
  });

  const candidates = (data ?? []).filter((d) => ["needs_review", "ready"].includes(d.status));

  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="use in draft">
      <div className="w-full max-w-md bg-raised border border-border rounded-card p-4 space-y-3 max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">attach to draft</h3>
          <button onClick={onClose} aria-label="close" className="p-1.5 rounded-control hover:bg-hover text-muted hover:text-ink">
            <X size={14} strokeWidth={1.8} />
          </button>
        </div>
        {candidates.length === 0 ? (
          <p className="text-xs text-faint py-4">no open drafts — review queue is empty</p>
        ) : (
          <div className="space-y-2">
            {candidates.slice(0, 12).map((d) => (
              <div key={d.id} className="flex items-start gap-2 p-2 rounded-control border border-border hover:bg-hover">
                <p className="text-xs text-muted flex-1 line-clamp-2">{d.text}</p>
                {done === d.id ? (
                  <span className="text-risk-low shrink-0 p-1"><Check size={14} /></span>
                ) : (
                  <button
                    onClick={() => link.mutate({ draftId: d.id, role: "primary" })}
                    disabled={link.isPending}
                    className="shrink-0 text-xs px-2 py-1 rounded-control bg-accent text-accent-fg font-medium hover:bg-accent-hover disabled:opacity-40"
                  >
                    attach
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-faint">role: primary — before/after roles coming with multi-image posts</p>
      </div>
    </div>,
    document.body
  );
}

export default function Gallery() {
  const { data, isLoading, error } = useQuery({ queryKey: ["assets"], queryFn: api.assets });
  const [filter, setFilter] = useState<"all" | "qa_pass" | "qa_pending" | "secret_risk" | "used" | "unused" | "needs_review" | "approved" | "rejected">("all");
  const [preview, setPreview] = useState<Asset | null>(null);
  const [useInDraft, setUseInDraft] = useState<Asset | null>(null);

  const assets = useMemo(() => {
    const all = data?.assets ?? [];
    switch (filter) {
      case "qa_pass":
        return all.filter((a) => a.qa_at && a.qa_readable === true && !a.qa_secrets);
      case "qa_pending":
        return all.filter((a) => !a.qa_at);
      case "secret_risk":
        return all.filter((a) => a.qa_secrets);
      case "used":
        return all.filter((a) => a.related_drafts.length > 0);
      case "unused":
        return all.filter((a) => a.related_drafts.length === 0);
      case "needs_review":
        return all.filter((a) => a.review_status === "pending_review");
      case "approved":
        return all.filter((a) => a.review_status === "approved");
      case "rejected":
        return all.filter((a) => a.review_status === "rejected");
      default:
        // rejected/deleted assets hide from the default view immediately (spec: asset lifecycle)
        return all.filter((a) => !["rejected", "deletion_pending", "deleted"].includes(a.review_status));
    }
  }, [data, filter]);

  if (isLoading) return <Skeleton className="h-40" />;
  if (error) return <Empty title="failed to load gallery" hint={(error as Error).message} />;
  if (!data || data.assets.length === 0)
    return <Empty title="no screenshots yet" hint="capture one with the extension hotkey or devlog snap" />;

  const filters = ["all", "needs_review", "approved", "qa_pass", "qa_pending", "secret_risk", "used", "unused", "rejected"] as const;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-1 bg-raised border border-border rounded-control p-1 w-fit" role="tablist" aria-label="asset filters">
        {filters.map((f) => (
          <button
            key={f}
            role="tab"
            aria-selected={filter === f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1 text-xs rounded-control capitalize ${filter === f ? "bg-hover text-ink font-medium" : "text-faint hover:text-muted"}`}
          >
            {f.replace("_", " ")}
          </button>
        ))}
      </div>

      {assets.length === 0 ? (
        <Empty title="nothing matches this filter" />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
          {assets.map((a) => (
            <div key={a.id} className="bg-raised border border-border rounded-card overflow-hidden">
              <Thumb asset={a} onOpen={() => setPreview(a)} />
              <div className="p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted truncate">{a.events?.project ?? "unknown"}</span>
                  <span className="text-xs text-faint tabular-nums shrink-0">
                    {new Date(a.created_at).toLocaleDateString([], { month: "short", day: "numeric" })}
                  </span>
                </div>
                <QaBadges asset={a} />
                <ReviewActions asset={a} />
                <div className="flex items-center justify-between gap-2">
                  {a.related_drafts.length > 0 ? (
                    <div className="text-xs text-faint inline-flex items-center gap-1">
                      <FileText size={11} aria-hidden="true" />
                      used in {a.related_drafts.length} draft(s)
                    </div>
                  ) : (
                    <span />
                  )}
                  <button
                    onClick={() => setUseInDraft(a)}
                    className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink px-1.5 py-0.5 rounded-control hover:bg-hover"
                    aria-label="use in draft"
                  >
                    <ImagePlus size={12} strokeWidth={1.8} aria-hidden="true" />
                    use in draft
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {preview && <PreviewModal asset={preview} onClose={() => setPreview(null)} />}
      {useInDraft && <UseInDraftModal asset={useInDraft} onClose={() => setUseInDraft(null)} />}
    </div>
  );
}
