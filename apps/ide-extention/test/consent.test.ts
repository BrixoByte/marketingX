import { describe, it, expect } from "vitest";
import { transition, isCaptureAllowed } from "../src/ui/consentMachine";

describe("consent state machine", () => {
  it("unknown + track -> tracked", () => {
    expect(transition("unknown", { type: "track" })).toBe("tracked");
  });
  it("unknown + never -> never", () => {
    expect(transition("unknown", { type: "never" })).toBe("never");
  });
  it("unknown + notnow -> stays unknown (deferred, still no capture)", () => {
    expect(transition("unknown", { type: "notnow" })).toBe("unknown");
  });
  it("tracked + pause -> paused; paused + resume -> tracked", () => {
    expect(transition("tracked", { type: "pause" })).toBe("paused");
    expect(transition("paused", { type: "resume" })).toBe("tracked");
  });
  it("never can be re-enabled only via explicit track", () => {
    expect(transition("never", { type: "pause" })).toBe("never");
    expect(transition("never", { type: "track" })).toBe("tracked");
  });
  it("capture allowed ONLY when tracked and not paused", () => {
    expect(isCaptureAllowed("tracked", false)).toBe(true);
    expect(isCaptureAllowed("tracked", true)).toBe(false);
    expect(isCaptureAllowed("unknown", false)).toBe(false);
    expect(isCaptureAllowed("never", false)).toBe(false);
    expect(isCaptureAllowed("paused", false)).toBe(false);
  });
});
