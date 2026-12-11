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
