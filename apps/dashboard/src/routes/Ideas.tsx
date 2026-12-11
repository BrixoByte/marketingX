import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Lightbulb } from "lucide-react";
import { api } from "../lib/api";
import { Skeleton, Empty, Button, useToast } from "../components/ui";

const KINDS = ["freebie", "pain_point", "launch", "lesson", "objection", "other"] as const;
const KIND_LABELS: Record<string, string> = {
  freebie: "freebie",
  pain_point: "pain point",
  launch: "launch",
  lesson: "lesson",
  objection: "objection",
  other: "other",
};

export default function Ideas() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, error } = useQuery({ queryKey: ["ideas"], queryFn: api.ideas });
  const [kind, setKind] = useState<string>("freebie");
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [filter, setFilter] = useState<"open" | "all">("open");

  const add = useMutation({
    mutationFn: () => api.addIdea(kind, title, detail || undefined),
    onSuccess: () => {
      setTitle("");
      setDetail("");
      void qc.invalidateQueries({ queryKey: ["ideas"] });
      toast("idea saved");
    },
    onError: (e) => toast(`failed: ${(e as Error).message}`),
  });

  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api.updateIdea(id, { status }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ideas"] }),
  });

  if (isLoading) return <Skeleton className="h-40" />;
  if (error) return <Empty title="failed to load ideas" hint={(error as Error).message} />;

  const ideas = (data?.ideas ?? []).filter((i) => filter === "all" || i.status === "open" || i.status === "in_progress");

  return (
    <div className="space-y-5 max-w-3xl">
      {/* capture form */}
      <div className="bg-raised border border-border rounded-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Lightbulb size={14} className="text-accent-ink" aria-hidden="true" />
          <h2 className="text-sm font-medium">capture an idea</h2>
        </div>
        <div className="flex gap-2">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className="border border-border rounded-control px-2 py-1.5 text-sm bg-bg capitalize"
            aria-label="idea kind"
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>{KIND_LABELS[k]}</option>
            ))}
          </select>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="idea title — what's the thing?"
            className="flex-1 border border-border rounded-control px-2.5 py-1.5 text-sm bg-bg"
          />
        </div>
        <textarea
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          placeholder="detail (optional) — context, why now, who hurts"
          rows={2}
          className="w-full border border-border rounded-control px-2.5 py-1.5 text-sm bg-bg resize-y"
        />
        <Button
          variant="primary"
          disabled={title.trim().length < 3 || add.isPending}
          onClick={() => add.mutate()}
          className="inline-flex items-center gap-1.5"
        >
          <Plus size={13} aria-hidden="true" /> save idea
        </Button>
      </div>

      {/* filter */}
      <div className="flex items-center gap-1 bg-raised border border-border rounded-control p-1 w-fit">
        {(["open", "all"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className={`px-3 py-1 text-xs rounded-control capitalize ${filter === f ? "bg-hover text-ink font-medium" : "text-faint hover:text-muted"}`}
          >
            {f === "open" ? "open + in progress" : "all"}
          </button>
        ))}
      </div>

      {/* list */}
      {ideas.length === 0 ? (
        <Empty title="no ideas yet" hint="capture freebie ideas, pain points you notice, launch ideas — they become resource_drop and lesson posts later" />
      ) : (
        <div className="space-y-2">
          {ideas.map((i) => (
            <div key={i.id} className="bg-raised border border-border rounded-card p-3 flex items-start gap-3">
              <div className="flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-accent-ink capitalize">{KIND_LABELS[i.kind]}</span>
                  <span className="text-xs text-faint">{new Date(i.created_at).toLocaleDateString()}</span>
                  {i.status !== "open" && <span className="text-xs text-faint capitalize">· {i.status.replace("_", " ")}</span>}
                </div>
                <p className="text-sm font-medium">{i.title}</p>
                {i.detail && <p className="text-xs text-muted line-clamp-2">{i.detail}</p>}
              </div>
              <select
                value={i.status}
                onChange={(e) => update.mutate({ id: i.id, status: e.target.value })}
                className="shrink-0 border border-border rounded-control px-1.5 py-1 text-xs bg-bg"
                aria-label="idea status"
              >
                <option value="open">open</option>
                <option value="in_progress">in progress</option>
                <option value="done">done</option>
                <option value="dropped">dropped</option>
              </select>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
