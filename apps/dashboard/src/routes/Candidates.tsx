import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { Button, StatusDot, Card, Skeleton, Empty, useToast, Menu } from "../components/ui";

export default function Candidates() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: candidates, isLoading, error } = useQuery({ queryKey: ["candidates"], queryFn: api.candidates });

  const dismissMut = useMutation({
    mutationFn: api.dismissCandidate,
    onSuccess: () => {
      toast("dismissed");
      qc.invalidateQueries({ queryKey: ["candidates"] });
    },
    onError: (e) => toast(`dismiss failed: ${e.message}`, "error"),
  });

  if (isLoading) return <Skeleton className="h-40" />;
  if (error) return <p className="text-risk-high text-sm">{(error as Error).message}</p>;
  if (!candidates?.length) {
    return <Empty title="no candidates yet" hint="the pipeline creates these when dev activity looks post-worthy" />;
  }

  return (
    <div className="space-y-4">
      <h2 className="font-semibold">candidates</h2>
      {candidates.map((cand) => (
        <Card key={cand.id} className="space-y-2">
          <div className="flex items-center gap-2 text-xs flex-wrap">
            <StatusDot tone={cand.status === "rejected" ? "high" : cand.status === "drafted" ? "low" : "med"}>
              {cand.status}
            </StatusDot>
            <span className="text-faint">{cand.type}</span>
            <span className="text-faint">confidence {(cand.confidence * 100).toFixed(0)}%</span>
            <span className="ml-auto text-faint">{cand.created_at ? new Date(cand.created_at).toLocaleDateString() : ""}</span>
          </div>
          {(cand.facts ?? []).length > 0 && (
            <ul className="list-disc ml-4 text-sm text-muted space-y-0.5">
              {(cand.facts ?? []).slice(0, 4).map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          )}
          {cand.events?.payload && typeof cand.events.payload.text === "string" && (
            <p className="text-xs text-faint italic">source: {cand.events.payload.text}</p>
          )}
          <div className="flex gap-2 pt-1">
            {cand.status !== "rejected" && (
              <Menu items={[{ label: "dismiss", danger: true, onClick: () => cand.id && dismissMut.mutate(cand.id) }]} />
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}
