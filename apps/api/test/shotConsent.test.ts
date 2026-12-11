import { describe, it, expect } from "vitest";
import { enforceScreenshotConsent } from "../src/shotConsent";

describe("v9 screenshot consent enforcement", () => {
  it("manual captures are always allowed, even when mode is off", () => {
    for (const shotMode of ["off", "candidate_review", "auto_upload"] as const) {
      const r = enforceScreenshotConsent({ shotMode, captureMode: "manual", captureScope: "fullscreen", candidateApproved: false });
      expect(r.ok).toBe(true);
    }
  });

  it("auto captures are rejected when mode is off", () => {
    const r = enforceScreenshotConsent({ shotMode: "off", captureMode: "auto", captureScope: "window", candidateApproved: true });
    expect(r.ok).toBe(false);
  });

  it("full-screen can NEVER auto-upload — regardless of mode or approval", () => {
    for (const shotMode of ["candidate_review", "auto_upload"] as const) {
      for (const candidateApproved of [true, false]) {
        const r = enforceScreenshotConsent({ shotMode, captureMode: "auto", captureScope: "fullscreen", candidateApproved });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toContain("full-screen");
      }
    }
  });

  it("candidate_review requires explicit candidate approval", () => {
    const nope = enforceScreenshotConsent({ shotMode: "candidate_review", captureMode: "auto", captureScope: "window", candidateApproved: false });
    expect(nope.ok).toBe(false);
    const yes = enforceScreenshotConsent({ shotMode: "candidate_review", captureMode: "auto", captureScope: "window", candidateApproved: true });
    expect(yes.ok).toBe(true);
  });

  it("auto_upload accepts window-scoped auto captures without candidate approval", () => {
    const r = enforceScreenshotConsent({ shotMode: "auto_upload", captureMode: "auto", captureScope: "window", candidateApproved: false });
    expect(r.ok).toBe(true);
  });
});
