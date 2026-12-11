// typed message protocol between extension host and sidebar webview.
// pure module — no vscode imports — so it is unit-testable.

export type PermissionState = "unknown" | "tracked" | "never" | "paused";

export type Snapshot = {
  connected: boolean;
  email: string | null;
  project: string | null;
  permission: PermissionState;
  paused: boolean;
  queuePending: number;
  filesActive: number;
  recentMoments: { type: string; at: string }[];
};

// ---------- host -> webview ----------
export type HostMessage = { type: "state"; snapshot: Snapshot };

// ---------- webview -> host ----------
// popups (login, note, consent) are host-side centered palette inputs,
// so the webview only sends intents — never form data.
export type WebviewMessage =
  | { type: "ready" }
  | { type: "togglePause" }
  | { type: "requestSignIn" }
  | { type: "signOut" }
  | { type: "requestConsent" }
  | { type: "requestNote" }
  | { type: "openDashboard" };

const PERMISSIONS: PermissionState[] = ["unknown", "tracked", "never", "paused"];

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function isSnapshot(v: unknown): v is Snapshot {
  if (!isObj(v)) return false;
  return (
    typeof v.connected === "boolean" &&
    (v.email === null || typeof v.email === "string") &&
    (v.project === null || typeof v.project === "string") &&
    PERMISSIONS.includes(v.permission as PermissionState) &&
    typeof v.paused === "boolean" &&
    typeof v.queuePending === "number" &&
    typeof v.filesActive === "number" &&
    Array.isArray(v.recentMoments)
  );
}

/** validate a host->webview message; returns null when invalid */
export function parseHostMessage(v: unknown): HostMessage | null {
  if (!isObj(v) || v.type !== "state" || !isSnapshot(v.snapshot)) return null;
  return { type: "state", snapshot: v.snapshot };
}

const SIMPLE: readonly string[] = [
  "ready",
  "togglePause",
  "requestSignIn",
  "signOut",
  "requestConsent",
  "requestNote",
  "openDashboard",
];

/** validate a webview->host message; returns null when invalid */
export function parseWebviewMessage(v: unknown): WebviewMessage | null {
  if (!isObj(v) || typeof v.type !== "string") return null;
  if (!SIMPLE.includes(v.type)) return null;
  return { type: v.type as WebviewMessage["type"] } as WebviewMessage;
}
