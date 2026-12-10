import { useState } from "react";
import { weightedCharCount, trigramSimilarity } from "@marketingx/core";
import { buildIntentUrl } from "@marketingx/x-intent";
import type { Draft } from "../../lib/api";
import { Button, StatusDot, Menu, useToast } from "../../components/ui";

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
  const openable = draft.status === "ready" || draft.status === "manual_opened";
  const riskTone = draft.risk === "low" ? "low" : draft.risk === "medium" ? "med" : "high";

  return (
    <article
      aria-label={`draft variant ${draft.variant}`}
      aria-current={focused}
      onClick={onPick}
      className={`bg-raised border rounded-card p-5 space-y-3 cursor-pointer ${
        muted ? "opacity-60" : ""
      } ${chosen || focused ? "border-accent/60" : "border-border"}`}
    >
      {/* meta row: dot-labels only, no duplicate info */}
      <div className="flex items-center gap-3 text-xs flex-wrap">
        <StatusDot tone={riskTone} title={RISK_REASONS[draft.risk].join("\n")}>
          {draft.risk} risk
        </StatusDot>
        <span className="text-faint">{type} · v{draft.variant}</span>
        {chosen && (
          <StatusDot tone="accent">picked</StatusDot>
        )}
        {muted && <span className="text-faint italic">not chosen</span>}
        <span className="ml-auto">
          <CharCount text={draft.text} />
        </span>
      </div>

      <p className="whitespace-pre-wrap leading-relaxed text-ink">{draft.text}</p>

      {duplicate && (
        <p className="text-xs text-risk-med" role="alert">
          near-duplicate of another {duplicate.status} draft — edit to differentiate
        </p>
      )}

      {facts.length > 0 && (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer select-none hover:text-ink">source facts ({facts.length})</summary>
          <ul className="list-disc ml-4 mt-1 space-y-0.5">
            {facts.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </details>
      )}

      {/* one primary action per card; rest ghost; reject in menu. hidden when not chosen */}
      {!muted && (
      <div className="flex items-center gap-1 pt-1" onClick={(e) => e.stopPropagation()}>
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
            open in X
          </Button>
        ) : (
          <Button variant="primary" onClick={onApprove}>
            approve
          </Button>
        )}
        <Button variant="ghost" onClick={onEdit}>
          edit
        </Button>
        <Button variant="ghost" onClick={() => copy(draft.text, "text")}>
          copy
        </Button>
        <span className="ml-auto">
          <Menu
            items={[
              { label: "copy intent link", onClick: () => copy(buildIntentUrl({ text: draft.text }) ?? draft.text, "intent link") },
              { label: "reject", onClick: onReject, danger: true },
            ]}
          />
        </span>
      </div>
      )}
    </article>
  );
}
