import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { weightedCharCount, cleanHashtag } from "@marketingx/core";
import { buildIntentUrl } from "@marketingx/x-intent";
import { api, type Draft } from "../../lib/api";
import { useQuery as useAssetsQuery, useMutation as useAssetsMutation, useQueryClient as useAssetsQC } from "@tanstack/react-query";
import { Button, useToast } from "../../components/ui";

export function EditorDrawer({
  draft,
  onClose,
  onSaved,
}: {
  draft: Draft | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [hashtagsInput, setHashtagsInput] = useState("");
  const [note, setNote] = useState("");
  const [firstReply, setFirstReply] = useState("got the resource? grab it here — free: [your-utm-link]");
  const [busy, setBusy] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    if (draft) {
      setText(draft.text);
      setHashtagsInput("");
      setNote("");
      setAcknowledged(false);
    }
  }, [draft]);

  const hashtags = useMemo(
    () => hashtagsInput.split(",").map(cleanHashtag).filter(Boolean),
    [hashtagsInput]
  );
  const count = weightedCharCount(text);
  const overLimit = count > 280;
  const intentPreview = useMemo(() => {
    if (!text.trim() || overLimit) return null;
    return buildIntentUrl({ text, hashtags });
  }, [text, hashtags, overLimit]);

  if (!draft) return null;

  async function save() {
    setBusy(true);
    try {
      await api.updateDraft(draft!.id, { text });
      await api.feedback(draft!.id, "edit", note || "edited in dashboard");
      toast("saved");
      onSaved();
      onClose();
    } catch (e) {
      toast(`save failed: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  }

  const highRisk = draft.risk === "high";

  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label="edit draft">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-surface border-l border-border w-full sm:max-w-lg h-full overflow-y-auto p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">edit draft</h2>
          <Button variant="ghost" onClick={onClose} aria-label="close editor"><X size={16} strokeWidth={1.8} /></Button>
        </div>

        {highRisk && (
          <div className="text-risk-high border border-risk-high/30 text-sm rounded-md p-3 space-y-2" role="alert">
            <p className="font-medium">high risk draft</p>
            <p className="text-xs">
              the verifier flagged possible secret exposure or unverified claims. review carefully — open in X stays
              blocked until you acknowledge.
            </p>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
              i reviewed this and accept the risk
            </label>
          </div>
        )}

        <div className="space-y-1">
          <div className="flex justify-between items-center">
            <label htmlFor="draft-text" className="text-sm font-medium">post text</label>
            <span className={`text-xs ${overLimit ? "text-risk-high font-medium" : count >= 260 ? "text-risk-med" : "text-faint"}`}>
              {count}/280 {overLimit && "— over limit"}
            </span>
          </div>
          <textarea
            id="draft-text"
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            className="w-full border border-border rounded-md p-3 text-sm bg-bg leading-relaxed"
          />
          <p className="text-xs text-faint">urls count as 23 characters each, per X rules</p>
        </div>

        <div className="space-y-1">
          <label htmlFor="hashtags" className="text-sm font-medium">hashtags</label>
          <input
            id="hashtags"
            value={hashtagsInput}
            onChange={(e) => setHashtagsInput(e.target.value)}
            placeholder="buildinpublic, devlog (no # needed)"
            className="w-full border border-border rounded-md px-3 py-2 text-sm bg-bg"
          />
          {hashtags.length > 0 && (
            <p className="text-xs text-muted">will use: {hashtags.map((t) => `#${t}`).join(" ")}</p>
          )}
        </div>

        {/* tweet preview — text only, no fake branding */}
        <div className="space-y-1">
          <span className="text-sm font-medium">preview</span>
          <div className="border border-border rounded-md p-3 bg-raised">
            <p className="text-sm whitespace-pre-wrap leading-relaxed">{text || "…"}</p>
            {hashtags.length > 0 && (
              <p className="text-sm mt-1 text-accent-ink">
                {hashtags.map((t) => `#${t}`).join(" ")}
              </p>
            )}
          </div>
        </div>

        {/* intent url preview */}
        <div className="space-y-1">
          <span className="text-sm font-medium">intent url</span>
          <div className="flex gap-2">
            <input
              readOnly
              value={intentPreview ?? "— fix text first (empty or over limit) —"}
              className="flex-1 border border-border rounded-md px-2 py-1.5 text-xs bg-bg font-mono text-muted"
              aria-label="intent url preview"
            />
            <Button
              className="text-xs"
              disabled={!intentPreview}
              onClick={() => {
                navigator.clipboard.writeText(intentPreview!);
                toast("intent link copied");
              }}
            >
              copy
            </Button>
          </div>
        </div>

        <AttachedAssets draftId={draft.id} />

        {draft.post_candidates?.type === "resource_drop" && (
          <div className="border border-accent/40 rounded-md p-3 space-y-2 bg-accent/5">
            <p className="text-sm font-medium">resource drop checklist</p>
            <ul className="text-xs text-muted space-y-1 list-disc ml-4">
              <li>main post = hook + benefit + audience. NO link in the post itself</li>
              <li>after posting, paste the landing page link in the FIRST REPLY manually</li>
              <li>link should have UTM tags, e.g. ?utm_source=x&utm_medium=first_reply</li>
              <li>end the post with a real question — replies are manual, never automated</li>
            </ul>
            <div className="flex items-center gap-2 pt-1">
              <input
                value={firstReply}
                onChange={(e) => setFirstReply(e.target.value)}
                placeholder="first reply text — paste your UTM link here"
                className="flex-1 border border-border rounded-md px-2 py-1.5 text-xs bg-bg"
              />
              <Button variant="ghost" onClick={() => { navigator.clipboard.writeText(firstReply); toast("first reply copied"); }}>
                copy
              </Button>
            </div>
          </div>
        )}

        <div className="space-y-1">
          <label htmlFor="edit-note" className="text-sm font-medium">edit note (optional)</label>
          <input
            id="edit-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="why the change? helps the voice learning loop"
            className="w-full border border-border rounded-md px-3 py-2 text-sm bg-bg"
          />
        </div>

        <div className="flex gap-2 pt-2">
          <Button variant="primary" onClick={save} disabled={busy || overLimit || !text.trim()}>
            {busy ? "saving..." : "save"}
          </Button>
          <Button onClick={onClose}>cancel</Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ---------- attached assets strip ----------

function AssetThumb({ assetId, onRemove }: { assetId: string; onRemove: () => void }) {
  const { data } = useAssetsQuery({
    queryKey: ["asset-url", assetId],
    queryFn: () => api.assetUrl(assetId),
    staleTime: 55 * 60_000,
  });
  return (
    <div className="relative group w-20 h-14 rounded-control overflow-hidden border border-border shrink-0">
      {data?.url ? (
        <img src={data.url} alt="attached screenshot" className="w-full h-full object-cover" />
      ) : (
        <div className="w-full h-full animate-pulse bg-hover" />
      )}
      <button
        onClick={onRemove}
        aria-label="remove asset"
        className="absolute top-0.5 right-0.5 p-0.5 rounded bg-black/60 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
      >
        <X size={10} />
      </button>
    </div>
  );
}

function AttachedAssets({ draftId }: { draftId: string }) {
  const qc = useAssetsQC();
  const { data } = useAssetsQuery({
    queryKey: ["draft-assets", draftId],
    queryFn: () => api.draftAssets(draftId),
  });
  const unlink = useAssetsMutation({
    mutationFn: (assetId: string) => api.unlinkAsset(draftId, assetId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["draft-assets", draftId] }),
  });
  const links = data?.links ?? [];
  if (links.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-faint">attached screenshots ({links.length}) — remember: media is attached manually in the X composer</p>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {links.map((l) => (
          <AssetThumb key={l.asset_id} assetId={l.asset_id} onRemove={() => unlink.mutate(l.asset_id)} />
        ))}
      </div>
    </div>
  );
}

