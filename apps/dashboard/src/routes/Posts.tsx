import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { StatusDot, Skeleton, Empty } from "../components/ui";

const STATUS_TONE: Record<string, "med" | "low" | "high" | "neutral"> = {
  manual_opened: "med",
  scheduled: "low",
  posted: "low",
  rejected: "high",
};

export default function Posts() {
  const [filter, setFilter] = useState<string>("");
  const { data: posts, isLoading, error } = useQuery({
    queryKey: ["posts", filter],
    queryFn: () => api.posts(filter || undefined),
  });

  if (isLoading) return <Skeleton className="h-40" />;
  if (error) return <p className="text-risk-high text-sm">{(error as Error).message}</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <h2 className="font-semibold">posts history</h2>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="ml-auto text-sm border border-border rounded-md px-2 py-1 bg-bg"
          aria-label="filter by status"
        >
          <option value="">all</option>
          <option value="manual_opened">opened</option>
          <option value="scheduled">scheduled</option>
          <option value="posted">posted</option>
          <option value="rejected">rejected</option>
        </select>
      </div>

      {!posts?.length ? (
        <Empty title="no posts yet" hint="open a draft in X and it will show up here" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-faint border-b border-border">
                <th className="py-2 pr-3 font-medium">date</th>
                <th className="py-2 pr-3 font-medium">post</th>
                <th className="py-2 pr-3 font-medium">status</th>
                <th className="py-2 font-medium">link</th>
              </tr>
            </thead>
            <tbody>
              {posts.map((p) => (
                <tr key={p.id} className="border-b border-border">
                  <td className="py-2 pr-3 whitespace-nowrap text-muted text-xs">
                    {new Date(p.updated_at).toLocaleDateString()}
                    {p.scheduled_for && (
                      <div className="text-faint">for {new Date(p.scheduled_for).toLocaleDateString()}</div>
                    )}
                  </td>
                  <td className="py-2 pr-3 max-w-[280px]">
                    <span className="line-clamp-2 text-xs">{p.drafts?.text ?? "—"}</span>
                  </td>
                  <td className="py-2 pr-3">
                    <StatusDot tone={STATUS_TONE[p.status] ?? "neutral"}>{p.status.replace("manual_", "")}</StatusDot>
                  </td>
                  <td className="py-2 text-xs">
                    {p.x_post_url ? (
                      <a href={p.x_post_url} target="_blank" rel="noopener noreferrer" className="underline text-accent-ink">
                        view on X
                      </a>
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
