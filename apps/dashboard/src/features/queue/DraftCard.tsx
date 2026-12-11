import { useState } from "react";
import { weightedCharCount, trigramSimilarity } from "@marketingx/core";
import type { Draft } from "../../lib/api";
import { Button, StatusDot, useToast } from "../../components/ui";
import { ExternalLink, Pencil, Copy, XCircle, Check } from "lucide-react";

// explainable risk — reasons come from verifier output + deterministic scan
export const RISK_REASONS: Record<string, string[]> = {
  low: ["facts verified against source", "no secrets detected", "within character limit"],
  medium: ["verifier flagged uncertainty", "review claims before posting"],
  high: ["possible secret/path exposure or unverified claims", "must acknowledge before opening in X"],
};

function CharCount({ text }: { text: string }) {
  const count = weightedCharCount(text);
  const tone = count > 280 ? "text-risk-high font-medium" : count >= 260 ? "text-risk-med" : "text-faint";
  return (
    <span className={`text-xs tabular-nums ${tone}`} aria-label={`${count} of 280 characters`}>
      {count}/280
    </span>
  );
}

export function DraftCard({
  draft,
  muted,
  focused,
  chosen,
  onPick,
  onApprove,
  onEdit,
  onReject,
  onOpenInX,
  allDrafts,
}: {
  draft: Draft;
  muted: boolean;
  focused: boolean;
  chosen: boolean;
  onPick: () => void;
  onApprove: () => void;
  onEdit: () => void;
  onReject: () => void;
  onOpenInX: () => void;
  allDrafts: Draft[];
}) {
  const toast = useToast();
  const [, setCopied] = useState(false);
  const overLimit = weightedCharCount(draft.text) > 280;
  const highRiskBlocked = draft.risk === "high";

  // near-duplicate warning against other pending/published drafts
  const duplicate = allDrafts.find(
    (other) => other.id !== draft.id && trigramSimilarity(other.text, draft.text) > 0.75
  );

  async function copy(text: string, label: string) {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    toast(`${label} copied`);
    setTimeout(() => setCopied(false), 1500);
  }

  const facts = draft.post_candidates?.facts ?? [];
  const type = draft.post_candidates?.type ?? "unknown";
  const category = draft.category ?? draft.post_candidates?.category ?? null;
  const CATEGORY_LABELS: Record<string, string> = {
    build_in_public: "BIP",
    resource_growth: "resource",
    community_engagement: "community",
    education_value: "education",
    authority_opinion: "opinion",
  };
  const openable = draft.status === "ready" || draft.status === "manual_opened";
  const riskTone = draft.risk === "low" ? "low" : draft.risk === "medium" ? "med" : "high";

  return (
    <article
      aria-label={`draft variant ${draft.variant}`}
      aria-current={focused}
      onClick={onPick}
      className={`bg-raised border rounded-card p-5 space-y-3 cursor-pointer h-full flex flex-col ${
        muted ? "opacity-60" : ""
      } ${chosen ? "border-accent/60" : "border-border"} ${focused && !chosen ? "ring-1 ring-accent/40" : ""}`}
    >
      {/* meta row: dot-labels only, no duplicate info */}
      <div className="flex items-center gap-3 text-xs flex-wrap">
        <StatusDot tone={riskTone} title={RISK_REASONS[draft.risk].join("\n")}>
          {draft.risk} risk
        </StatusDot>
        <span className="text-faint">{type} · v{draft.variant}</span>
        {category && (
          <span
            title={`category: ${category} — decides cap/cadence policy`}
            className={`px-1.5 py-0.5 rounded text-[10px] uppercase tracking-wide font-medium ${
              category === "build_in_public" ? "bg-accent/15 text-accent-ink" : "bg-hover text-muted"
            }`}
          >
            {CATEGORY_LABELS[category] ?? category}
          </span>
        )}
        {chosen && (
          <StatusDot tone="accent">picked</StatusDot>
        )}
        {muted && <span className="text-faint italic">not chosen</span>}
        <span className="ml-auto">
          <CharCount text={draft.text} />
        </span>
      </div>

      <p className="whitespace-pre-wrap leading-relaxed text-ink min-h-[6rem]">{draft.text}</p>

      {duplicate && (
        <p className="text-xs text-risk-med" role="alert">
          near-duplicate of another {duplicate.status} draft — edit to differentiate
        </p>
      )}

      {facts.length > 0 && (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer select-none hover:text-ink">source facts ({facts.length})</summary>
          <ul className="list-disc ml-4 mt-1 space-y-0.5 max-h-28 overflow-y-auto pr-1">
            {facts.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </details>
      )}

      {/* one primary action; ghost icon actions; reject visible as danger ghost. hidden when not chosen */}
      <div className="flex flex-wrap items-center gap-1 pt-1 mt-auto [&_button]:whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
        {openable ? (
          <Button
            variant="primary"
            disabled={overLimit || highRiskBlocked}
            title={
              highRiskBlocked
                ? "high risk — open the editor and acknowledge first"
                : overLimit
                  ? "over character limit"
                  : "open prefilled composer in a new tab"
            }
            onClick={onOpenInX}
          >
            <span className="inline-flex items-center gap-1.5">
              <ExternalLink size={13} strokeWidth={2} />
              open in X
            </span>
          </Button>
        ) : (
          <Button variant="primary" onClick={onApprove}>
            <span className="inline-flex items-center gap-1.5">
              <Check size={13} strokeWidth={2} />
              approve
            </span>
          </Button>
        )}
        <Button variant="ghost" onClick={onEdit} title="edit draft" aria-label="edit draft">
          <span className="inline-flex items-center gap-1.5">
            <Pencil size={13} strokeWidth={1.8} />
            edit
          </span>
        </Button>
        <Button variant="ghost" onClick={() => copy(draft.text, "text")} title="copy text" aria-label="copy text">
          <span className="inline-flex items-center gap-1.5">
            <Copy size={13} strokeWidth={1.8} />
            copy
          </span>
        </Button>
        <Button
          variant="ghost"
          onClick={onReject}
          title="reject draft"
          aria-label="reject draft"
          className="ml-auto text-risk-high hover:bg-risk-high/10"
        >
          <span className="inline-flex items-center gap-1.5">
            <XCircle size={13} strokeWidth={1.8} />
            reject
          </span>
        </Button>
      </div>
    </article>
  );
}
