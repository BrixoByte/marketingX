import { describe, it, expect } from "vitest";
import { parseHostMessage, parseWebviewMessage, type Snapshot } from "../src/ui/protocol";

const snap: Snapshot = {
  connected: true,
  email: "a@b.com",
  project: "marketingX",
  permission: "tracked",
  paused: false,
  queuePending: 2,
  filesActive: 3,
  recentMoments: [{ type: "commit", at: "2026-01-01T00:00:00Z" }],
};

describe("host messages", () => {
  it("accepts valid state", () => {
    expect(parseHostMessage({ type: "state", snapshot: snap })).not.toBeNull();
  });
  it("rejects broken snapshot", () => {
    expect(parseHostMessage({ type: "state", snapshot: { connected: "yes" } })).toBeNull();
  });
  it("rejects unknown/garbage input", () => {
    expect(parseHostMessage({ type: "toast" })).toBeNull();
    expect(parseHostMessage(null)).toBeNull();
    expect(parseHostMessage("state")).toBeNull();
  });
});

describe("webview messages — intents only, no form data", () => {
  it("accepts all valid intents", () => {
    for (const t of ["ready", "togglePause", "requestSignIn", "signOut", "requestConsent", "requestNote", "openDashboard"]) {
      expect(parseWebviewMessage({ type: t })).toEqual({ type: t });
    }
  });
  it("rejects removed legacy messages — forms must never come through the webview", () => {
    expect(parseWebviewMessage({ type: "connect", email: "a@b.com", password: "x" })).toBeNull();
    expect(parseWebviewMessage({ type: "writeNote", text: "hi" })).toBeNull();
    expect(parseWebviewMessage({ type: "consent", choice: "tracked" })).toBeNull();
  });
  it("rejects unknown types", () => {
    expect(parseWebviewMessage({ type: "eval", code: "x" })).toBeNull();
    expect(parseWebviewMessage({})).toBeNull();
    expect(parseWebviewMessage(42)).toBeNull();
  });
});
