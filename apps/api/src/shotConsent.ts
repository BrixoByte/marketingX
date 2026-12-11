// v9 server-side screenshot consent enforcement — pure decision function.
// the endpoint calls this before accepting any upload; the tests verify the rules.
// hard rules (spec): manual always allowed; auto needs mode != off;
// candidate_review needs candidate_approved; full-screen can NEVER auto-upload.

export type ShotMode = "off" | "candidate_review" | "auto_upload";

export function enforceScreenshotConsent(opts: {
  shotMode: ShotMode;
  captureMode: "manual" | "auto";
  captureScope: "window" | "fullscreen";
  candidateApproved: boolean;
}): { ok: true } | { ok: false; reason: string } {
  const { shotMode, captureMode, captureScope, candidateApproved } = opts;
  if (captureMode === "manual") return { ok: true }; // explicit user action + client confirm window
  if (shotMode === "off") return { ok: false, reason: "automatic screenshots are off for this project" };
  if (captureScope === "fullscreen") return { ok: false, reason: "full-screen captures can never auto-upload" };
  if (shotMode === "candidate_review" && !candidateApproved) {
    return { ok: false, reason: "candidate_review mode requires explicit candidate approval before upload" };
  }
  return { ok: true };
}
