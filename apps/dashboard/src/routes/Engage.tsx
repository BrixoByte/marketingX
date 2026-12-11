import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MessageSquarePlus, Check, X, Copy } from "lucide-react";
import { api } from "../lib/api";
import { Skeleton, Empty, Button, useToast } from "../components/ui";

interface Reply {
  kind: "insight" | "question" | "shared";
  text: string;
}

interface EngageItem {
  id: string;
  input_text: string;
  context: string | null;
  suggestions: { replies?: Reply[] } | null;
  status: string;
  created_at: string;
}

const KIND_LABELS: Record<string, string> = {
  insight: "value-add insight",
  question: "genuine question",
  shared: "shared experience",
};

export default function Engage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, error } = useQuery({ queryKey: ["engagement"], queryFn: api.engagement });
  const [input, setInput] = useState("");
  const [context, setContext] = useState("");

  const create = useMutation({
    mutationFn: () => api.createEngagement(input, context || undefined),
    onSuccess: () => {
      setInput("");
      setContext("");
      void qc.invalidateQueries({ queryKey: ["engagement"] });
      toast("reply suggestions ready");
    },
    onError: (e) => toast(`failed: ${(e as Error).message}`),
  });

  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.updateEngagement(id, status),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ["engagement"] });
      toast(v.status === "used" ? "marked used" : "dismissed");
    },
  });

  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    toast("copied — edit it in your voice, then post manually");
  }

  if (isLoading) return <Skeleton className="h-40" />;
  if (error) return <Empty title="failed to load" hint={(error as Error).message} />;

  const items = (data?.items ?? []) as EngageItem[];

  return (
    <div className="space-y-5 max-w-3xl">
      {/* paste form */}
      <div className="bg-raised border border-border rounded-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <MessageSquarePlus size={14} className="text-accent-ink" aria-hidden="true" />
          <h2 className="text-sm font-medium">paste a comment or thread</h2>
        </div>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={4}
          placeholder="wo comment/thread paste karo jiska reply karna hai — 3 personalized suggestions milengi tumhari voice mein"
          className="w-full border border-border rounded-control px-3 py-2 text-sm bg-bg resize-y"
        />
        <input
          value={context}
          onChange={(e) => setContext(e.target.value)}
          placeholder="context (optional) — e.g. ye mere competitor ke launch par hai"
          className="w-full border border-border rounded-control px-3 py-2 text-sm bg-bg"
        />
        <div className="flex items-center justify-between">
          <p className="text-xs text-subtle">suggestions hain, scripts nahi — edit karke khud manually post karo</p>
          <Button onClick={() => create.mutate()} disabled={input.trim().length < 10 || create.isPending}>
            {create.isPending ? "thinking…" : "suggest replies"}
          </Button>
        </div>
      </div>

      {items.length === 0 && (
        <Empty
          title="no engagement items yet"
          hint="X par koi interesting thread dekho to paste karo — value-add replies se audience milti hai"
        />
      )}

      <div className="space-y-3">
        {items.map((item) => (
          <div
            key={item.id}
            className={`bg-raised border border-border rounded-card p-4 space-y-3 ${item.status === "dismissed" ? "opacity-50" : ""}`}
          >
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm text-muted whitespace-pre-wrap line-clamp-3 min-w-0">{item.input_text}</p>
              <div className="flex gap-1 shrink-0">
                {item.status !== "used" && (
                  <button
                    onClick={() => update.mutate({ id: item.id, status: "used" })}
                    className="p-1.5 rounded-control text-muted hover:text-accent-ink hover:bg-hover transition-colors"
                    title="mark used"
                    aria-label="mark used"
                  >
                    <Check size={14} aria-hidden="true" />
                  </button>
                )}
                {item.status !== "dismissed" && (
                  <button
                    onClick={() => update.mutate({ id: item.id, status: "dismissed" })}
                    className="p-1.5 rounded-control text-muted hover:text-fg hover:bg-hover transition-colors"
                    title="dismiss"
                    aria-label="dismiss"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {item.status === "used" && (
              <span className="text-xs px-2 py-0.5 rounded-control border border-accent/40 text-accent-ink">used</span>
            )}

            {item.suggestions?.replies && (
              <div className="space-y-2 border-t border-border pt-3">
                {item.suggestions.replies.map((r, i) => (
                  <div key={i} className="flex items-start justify-between gap-3 bg-bg rounded-control p-3">
                    <div className="min-w-0">
                      <p className="text-xs text-subtle capitalize mb-1">{KIND_LABELS[r.kind] ?? r.kind}</p>
                      <p className="text-sm">{r.text}</p>
                    </div>
                    <button
                      onClick={() => void copy(r.text)}
                      className="p-1.5 rounded-control text-muted hover:text-fg hover:bg-hover transition-colors shrink-0"
                      title="copy reply"
                      aria-label="copy reply"
                    >
                      <Copy size={13} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
