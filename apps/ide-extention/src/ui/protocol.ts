// typed message protocol between extension host and sidebar webview.
// pure module — no vscode imports — so it is unit-testable.

export type PermissionState = "unknown" | "tracked" | "never" | "paused";

// ---------- review inbox payload shapes (mirror /api/review/inbox) ----------
export type InboxDraft = {
  id: string;
  candidate_id: string;
  text: string;
  variant: number;
  chars_weighted: number;
  risk: "low" | "medium" | "high";
  status: string;
  category: string | null;
  created_at: string;
  refinement_count: number;
  duplicate_warning: boolean;
  assets: { asset_id: string; role: string }[];
  post_candidates: {
    type: string;
    category: string | null;
    facts: string[];
    confidence: number;
  } | null;
};

export type InboxAsset = {
  id: string;
  width: number | null;
  height: number | null;
  created_at: string;
  qa_readable: boolean | null;
  qa_secrets: boolean | null;
  qa_notes: string | null;
  qa_at: string | null;
  review_status: string;
  deletion_due_at: string | null;
};

export type Inbox = {
  drafts: InboxDraft[];
  pending_assets: InboxAsset[];
  cadence: { bip_today: number; bip_max: number; total_originals_today: number };
};

export type CandidateInfo = {
  id: string;
  trigger: string;
  scope: "window" | "fullscreen";
  capturedAt: string;
  pairedCandidateId?: string;
  imageUri: string; // webview-uri for the local file — never leaves the machine before approval
};

export type Snapshot = {
  connected: boolean;
  email: string | null;
  project: string | null;
  permission: PermissionState;
  paused: boolean;
  queuePending: number;
  filesActive: number;
  recentMoments: { type: string; at: string }[];
  // capture health
  lastSyncAt: string | null;
  authExpired: boolean;
  pauseReason: string | null;
  // review inbox — null until first successful fetch
  inbox: Inbox | null;
  inboxError: string | null;
  // user config passed to the webview
  keys: { approve: string; reject: string; refine: string; snooze: string; variant: string };
  dashboardUrl: string;
  // signed urls for renderable pending assets (qa passed, no secrets) — thumbnails in the inbox
  assetUrls: Record<string, string>;
  // v9 screenshot consent + local candidates awaiting approve-upload
  screenshotMode: "off" | "candidate_review" | "auto_upload" | null;
  candidates: CandidateInfo[];
};

// ---------- host -> webview ----------
export type HostMessage = { type: "state"; snapshot: Snapshot };

// ---------- webview -> host ----------
// popups (login, note, consent) are host-side centered palette inputs,
// so the webview only sends intents — never raw form data. refine text is
// the exception: it is user-authored content bound to a specific draft.
export type WebviewMessage =
  | { type: "ready" }
  | { type: "togglePause" }
  | { type: "requestSignIn" }
  | { type: "signOut" }
  | { type: "requestConsent" }
  | { type: "requestNote" }
  | { type: "openDashboard" }
  | { type: "refreshInbox" }
  | { type: "approveDraft"; id: string }
  | { type: "rejectDraft"; id: string }
  | { type: "snoozeDraft"; id: string }
  | { type: "refineDraft"; id: string; kind: "fact_context" | "style_angle"; text: string }
  | { type: "regenerateDraft"; id: string }
  | { type: "openInX"; id: string }
  | { type: "reviewAsset"; id: string; action: "approve" | "reject" }
  | { type: "approveCandidate"; id: string }
  | { type: "discardCandidate"; id: string }
  | { type: "changeScreenshotMode" }
  | { type: "undoRejectAsset"; id: string };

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
  "refreshInbox",
  "changeScreenshotMode",
];

/** validate a webview->host message; returns null when invalid */
export function parseWebviewMessage(v: unknown): WebviewMessage | null {
  if (!isObj(v) || typeof v.type !== "string") return null;
  if (SIMPLE.includes(v.type)) return { type: v.type as WebviewMessage["type"] } as WebviewMessage;
  switch (v.type) {
    case "approveDraft":
    case "rejectDraft":
    case "snoozeDraft":
    case "regenerateDraft":
    case "openInX":
    case "undoRejectAsset":
    case "approveCandidate":
    case "discardCandidate":
      return typeof v.id === "string" ? ({ type: v.type, id: v.id } as WebviewMessage) : null;
    case "refineDraft":
      return typeof v.id === "string" &&
        (v.kind === "fact_context" || v.kind === "style_angle") &&
        typeof v.text === "string"
        ? { type: "refineDraft", id: v.id, kind: v.kind, text: v.text }
        : null;
    case "reviewAsset":
      return typeof v.id === "string" && (v.action === "approve" || v.action === "reject")
        ? { type: "reviewAsset", id: v.id, action: v.action }
        : null;
    default:
      return null;
  }
}
