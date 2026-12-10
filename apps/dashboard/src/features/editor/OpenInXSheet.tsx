import { useEffect, useState } from "react";
import { api, type Draft } from "../../lib/api";
import { Button, Sheet, useToast } from "../../components/ui";

const X_POST_RE = /^https:\/\/(www\.)?(x|twitter)\.com\/[A-Za-z0-9_]+\/status\/\d+/;

type Stage = "opening" | "confirm";

export function OpenInXSheet({
  draft,
  onClose,
  onDone,
}: {
  draft: Draft | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [stage, setStage] = useState<Stage>("opening");
  const [busy, setBusy] = useState(false);
  const [xUrl, setXUrl] = useState("");
  const [mode, setMode] = useState<"idle" | "scheduled" | "posted">("idle");
  const [scheduledFor, setScheduledFor] = useState("");

  const draftId = draft?.id;
  useEffect(() => {
    setStage("opening");
    setMode("idle");
    setXUrl("");
    setScheduledFor("");
  }, [draftId]);

  useEffect(() => {
    if (draftId && stage === "opening" && !busy) {
      void openFlow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId, stage]);

  if (!draft) return null;

  async function openFlow() {
    setBusy(true);
    try {
      // server builds the intent url with x-intent AND transitions status
      const { intent_url } = await api.intent(draft!.id);
      // user gesture chain: this runs inside the click handler's promise —
      // popup blockers may still catch it; if so user copies the link manually
      const win = window.open(intent_url, "_blank", "noopener");
      if (!win) {
        await navigator.clipboard.writeText(intent_url);
        toast("popup blocked — intent link copied to clipboard instead", "error");
      }
      setStage("confirm");
    } catch (e) {
      toast(`open failed: ${(e as Error).message}`, "error");
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function mark(body: { status: string; scheduled_for?: string; x_post_url?: string }) {
    setBusy(true);
    try {
      await api.mark(draft!.id, body);
      toast(
        body.status === "scheduled" ? "marked scheduled" : body.status === "posted" ? "marked posted 🎉" : "kept as opened"
      );
      onDone();
      onClose();
    } catch (e) {
      toast(`mark failed: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  }

  const urlValid = X_POST_RE.test(xUrl);

  return (
    <Sheet open onClose={onClose} title="did you schedule it on X?">
      {stage === "opening" ? (
        <p className="text-sm text-muted">{busy ? "building intent link and opening composer..." : "opening..."}</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            the composer opened in a new tab with your text prefilled. attach any image there, pick a time with the
            calendar icon, then come back and tell us what happened:
          </p>

          <div className="flex flex-col gap-2">
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => setMode(mode === "scheduled" ? "idle" : "scheduled")}
            >
              yes, scheduled it
            </Button>
            {mode === "scheduled" && (
              <div className="space-y-2 pl-1">
                <label htmlFor="sched-for" className="text-xs text-muted">
                  scheduled for (optional)
                </label>
                <input
                  id="sched-for"
                  type="datetime-local"
                  value={scheduledFor}
                  onChange={(e) => setScheduledFor(e.target.value)}
                  className="w-full border border-border rounded-md px-3 py-2 text-sm bg-bg"
                />
                <Button
                  disabled={busy}
                  onClick={() =>
                    mark({
                      status: "scheduled",
                      scheduled_for: scheduledFor ? new Date(scheduledFor).toISOString() : undefined,
                    })
                  }
                >
                  confirm scheduled
                </Button>
              </div>
            )}

            <Button disabled={busy} onClick={() => setMode(mode === "posted" ? "idle" : "posted")}>
              posted it right away
            </Button>
            {mode === "posted" && (
              <div className="space-y-2 pl-1">
                <label htmlFor="x-url" className="text-xs text-muted">
                  paste the X post url
                </label>
                <input
                  id="x-url"
                  value={xUrl}
                  onChange={(e) => setXUrl(e.target.value)}
                  placeholder="https://x.com/you/status/123..."
                  className="w-full border border-border rounded-md px-3 py-2 text-sm bg-bg"
                />
                {xUrl && !urlValid && (
                  <p className="text-xs text-risk-high">must look like x.com/&lt;user&gt;/status/&lt;id&gt;</p>
                )}
                <Button disabled={busy || !urlValid} onClick={() => mark({ status: "posted", x_post_url: xUrl })}>
                  confirm posted
                </Button>
              </div>
            )}

            <Button variant="ghost" disabled={busy} onClick={() => mark({ status: "manual_opened" })}>
              not yet — remind me later
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
