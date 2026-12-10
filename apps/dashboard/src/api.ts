export interface Candidate {
  type: string;
  facts: string[];
  confidence: number;
  events?: { source: string; payload: Record<string, unknown>; project?: string };
}

export interface Draft {
  id: string;
  candidate_id: string;
  text: string;
  variant: number;
  chars_weighted: number;
  risk: "low" | "medium" | "high";
  quality?: number;
  status: string;
  created_at: string;
  post_candidates?: Candidate;
}

async function req(path: string, init?: RequestInit) {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (!res.ok) throw new Error((await res.json()).error ?? res.statusText);
  return res.json();
}

export const api = {
  drafts: (): Promise<{ drafts: Draft[] }> => req("/api/drafts"),
  updateDraft: (id: string, updates: { text?: string; status?: string }) =>
    req(`/api/drafts/${id}`, { method: "PATCH", body: JSON.stringify(updates) }),
  feedback: (id: string, action: string, note?: string) =>
    req(`/api/drafts/${id}/feedback`, { method: "POST", body: JSON.stringify({ action, note }) }),
  openInX: (id: string): Promise<{ intent_url: string }> =>
    req(`/api/drafts/${id}/open-in-x`, { method: "POST", body: "{}" }),
};
