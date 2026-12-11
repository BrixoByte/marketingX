import { Auth } from "./auth";
import { cfg } from "./config";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

/** Authenticated API call. Returns null when offline/unauthenticated — caller should queue. */
export async function apiCall<T>(
  auth: Auth,
  method: string,
  path: string,
  body?: unknown
): Promise<T | null> {
  const session = await auth.session();
  if (!session) return null;
  try {
    const res = await fetch(`${cfg().apiBaseUrl}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${session.accessToken}`,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new ApiError(`api ${res.status}: ${text.slice(0, 200)}`, res.status);
    }
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    return null; // network failure — offline
  }
}

export type TrackedStatus = "tracked" | "never" | "paused";

export async function setProjectStatus(auth: Auth, project: string, status: TrackedStatus) {
  return apiCall(auth, "POST", "/api/tracked-projects", { project, status });
}

export async function getProjectStatuses(
  auth: Auth
): Promise<Record<string, TrackedStatus> | null> {
  const data = await apiCall<{ projects: { project: string; status: TrackedStatus }[] }>(
    auth,
    "GET",
    "/api/tracked-projects"
  );
  if (!data) return null;
  const map: Record<string, TrackedStatus> = {};
  for (const p of data.projects) map[p.project] = p.status;
  return map;
}

// ---------- review inbox ----------
import type { Inbox } from "./ui/protocol";

export async function getInbox(auth: Auth): Promise<Inbox | null> {
  return apiCall<Inbox>(auth, "GET", "/api/review/inbox");
}

export async function approveDraft(auth: Auth, id: string) {
  return apiCall(auth, "POST", `/api/drafts/${id}/approve`, {});
}

export async function rejectDraft(auth: Auth, id: string) {
  return apiCall(auth, "POST", `/api/drafts/${id}/reject`, {});
}

export async function unrejectDraft(auth: Auth, id: string) {
  return apiCall(auth, "POST", `/api/drafts/${id}/unreject`, {});
}

export async function refineDraft(auth: Auth, id: string, kind: "fact_context" | "style_angle", text: string) {
  return apiCall(auth, "POST", `/api/drafts/${id}/refine`, { kind, text });
}

export async function regenerateDraft(auth: Auth, id: string): Promise<{ ok: boolean; cost_usd?: number } | null> {
  return apiCall(auth, "POST", `/api/drafts/${id}/regenerate`, {});
}

export async function intentForDraft(auth: Auth, id: string): Promise<{ intent_url: string; post_id: string } | null> {
  return apiCall(auth, "POST", `/api/drafts/${id}/intent`, {});
}

export async function reviewAsset(auth: Auth, id: string, action: "approve" | "reject") {
  return apiCall(auth, "POST", `/api/assets/${id}/review`, { action, source: "extension" });
}

export async function undoRejectAsset(auth: Auth, id: string) {
  return apiCall(auth, "POST", `/api/assets/${id}/undo-reject`, {});
}
