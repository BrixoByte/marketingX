import { useMemo, useState, useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type Draft } from "../lib/api";
import { Button, Skeleton, Empty, useToast } from "../components/ui";
import type { QueueShortcuts } from "../features/shortcuts";
import { DraftCard, RISK_REASONS } from "../features/queue/DraftCard";
import { EditorDrawer } from "../features/editor/EditorDrawer";
import { OpenInXSheet } from "../features/editor/OpenInXSheet";
import { useQueueShortcutRegistration } from "../features/useRegisterShortcuts";

export { RISK_REASONS };

export default function Queue() {
  const qc = useQueryClient();
  const toast = useToast();
  const [statusTab, setStatusTab] = useState<string | undefined>(undefined);
  const [focusedIdx, setFocusedIdx] = useState(-1);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [openInXDraft, setOpenInXDraft] = useState<Draft | null>(null);
  // chosen variant per candidate — sibling is muted, never deleted
  const [chosen, setChosen] = useState<Record<string, string>>({});

  const { data: drafts, isLoading, error, refetch } = useQuery({
    queryKey: ["drafts", statusTab ?? "queue"],
    queryFn: () => api.drafts(statusTab),
  });

  const invalidate = useCallback(() => {
    qc.invalidateQueries({ queryKey: ["drafts"] });
    qc.invalidateQueries({ queryKey: ["daily-cap"] });
  }, [qc]);

  const approveMut = useMutation({
    mutationFn: api.approve,
    // optimistic update with rollback
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["drafts"] });
      const prev = qc.getQueriesData({ queryKey: ["drafts"] });
      qc.setQueriesData({ queryKey: ["drafts"] }, (old: Draft[] | undefined) =>
        Array.isArray(old) ? old.filter((d) => d.id !== id) : old
      );
      return { prev };
    },
    onError: (e, _id, ctx) => {
      ctx?.prev?.forEach(([key, data]) => qc.setQueryData(key, data));
      toast(`approve failed: ${e.message}`, "error");
    },
    onSuccess: () => {
      toast("approved — ready to open in X");
      invalidate();
    },
  });

  const rejectMut = useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) => api.reject(id, note),
    onMutate: async ({ id }) => {
      await qc.cancelQueries({ queryKey: ["drafts"] });
      const prev = qc.getQueriesData({ queryKey: ["drafts"] });
      qc.setQueriesData({ queryKey: ["drafts"] }, (old: Draft[] | undefined) =>
        Array.isArray(old) ? old.filter((d) => d.id !== id) : old
      );
      return { prev };
    },
    onError: (e, _v, ctx) => {
      ctx?.prev?.forEach(([key, data]) => qc.setQueryData(key, data));
      toast(`reject failed: ${e.message}`, "error");
    },
    onSuccess: () => {
      toast("rejected");
      invalidate();
    },
  });

  // group by candidate, variants sorted
  const groups = useMemo(() => {
    const map = new Map<string, Draft[]>();
    for (const d of drafts ?? []) {
      const list = map.get(d.candidate_id) ?? [];
      list.push(d);
      map.set(d.candidate_id, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.variant - b.variant);
    return [...map.entries()];
  }, [drafts]);

  const flatDrafts = useMemo(() => groups.flatMap(([, list]) => list), [groups]);
  const focused = flatDrafts[focusedIdx];

  const shortcuts: QueueShortcuts = useMemo(
    () => ({
      move: (dir) => setFocusedIdx((i) => (i === -1 ? 0 : Math.max(0, Math.min(flatDrafts.length - 1, i + dir)))),
      approve: () => focused && approveMut.mutate(focused.id),
      edit: () => focused && setEditing(focused),
      reject: () => focused && rejectMut.mutate({ id: focused.id }),
      openInX: () => focused && setOpenInXDraft(focused),
    }),
    [focused, flatDrafts.length, approveMut, rejectMut]
  );
  useQueueShortcutRegistration(shortcuts);

  useEffect(() => {
    setFocusedIdx(-1);
  }, [statusTab]);

  const tabs: Array<[string | undefined, string]> = [
    [undefined, "queue"],
    ["ready", "ready"],
    ["manual_opened", "opened"],
    ["rejected", "rejected"],
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="inline-flex rounded-control border border-border p-0.5" role="tablist" aria-label="draft status filter">
          {tabs.map(([value, label]) => (
            <button
              key={label}
              role="tab"
              aria-selected={statusTab === value}
              onClick={() => setStatusTab(value)}
              className={`px-3 py-1 text-sm rounded-[6px] ${
                statusTab === value ? "bg-raised text-ink font-medium" : "text-muted hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="ml-auto text-xs text-faint">sorted by newest</span>
      </div>

      {isLoading && (
        <div className="space-y-4">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
      )}
      {error && <p className="text-risk-high text-sm">{(error as Error).message}</p>}
      {!isLoading && groups.length === 0 && (
        <Empty
          title="no drafts in this view"
          hint="capture dev activity with devlog, then run the pipeline: npx tsx apps/cli/src/index.ts process"
        />
      )}

      {groups.map(([candidateId, variants]) => {
        const chosenId = chosen[candidateId];
        return (
          <section key={candidateId} aria-label="draft variants group">
            <h2 className="text-xs uppercase tracking-[0.04em] text-faint mb-2">
              {variants.length} variant{variants.length > 1 ? "s" : ""} — pick one
            </h2>
            <div className="grid gap-4 lg:grid-cols-2 items-start">
              {variants.map((d) => (
                <DraftCard
                  key={d.id}
                  draft={d}
                  muted={!!chosenId && chosenId !== d.id}
                  focused={focused?.id === d.id}
                  chosen={chosenId === d.id}
                  onPick={() => setChosen((c) => ({ ...c, [candidateId]: d.id }))}
                  onApprove={() => approveMut.mutate(d.id)}
                  onEdit={() => setEditing(d)}
                  onReject={() => rejectMut.mutate({ id: d.id })}
                  onOpenInX={() => setOpenInXDraft(d)}
                  allDrafts={drafts ?? []}
                />
              ))}
            </div>
          </section>
        );
      })}

      <EditorDrawer draft={editing} onClose={() => setEditing(null)} onSaved={invalidate} />
      <OpenInXSheet draft={openInXDraft} onClose={() => setOpenInXDraft(null)} onDone={invalidate} />
    </div>
  );
}
