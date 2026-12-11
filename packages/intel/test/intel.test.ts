import { describe, it, expect } from "vitest";
import { parseManualImport, parseSwipeAnalysis } from "../src/index.js";

describe("parseManualImport", () => {
  it("extracts handle from x.com status url", () => {
    const r = parseManualImport({ url: "https://x.com/jameschesters/status/123456", text: "hello world post" });
    expect(r.authorHandle).toBe("jameschesters");
    expect(r.url).toContain("x.com");
  });
  it("handles twitter.com urls", () => {
    const r = parseManualImport({ url: "https://twitter.com/devtips/status/999", text: "some post text" });
    expect(r.authorHandle).toBe("devtips");
  });
  it("no url — no handle", () => {
    const r = parseManualImport({ text: "just pasted text without url" });
    expect(r.authorHandle).toBeNull();
    expect(r.url).toBeNull();
  });
  it("trims text", () => {
    expect(parseManualImport({ text: "  padded  " }).text).toBe("padded");
  });
});

describe("parseSwipeAnalysis", () => {
  const valid = {
    topic: "shipping fast", post_type: "lesson", hook_type: "contrarian",
    hook_text: "most devs ship too slow", cta_type: "none", proof_type: "story",
    structure: ["hook", "story", "lesson"], why_it_works: "contrarian hook",
    reusable_pattern: "challenge a common belief",
  };
  it("parses clean json", () => {
    const a = parseSwipeAnalysis(JSON.stringify(valid));
    expect(a.hook_type).toBe("contrarian");
    expect(a.structure).toHaveLength(3);
  });
  it("parses json wrapped in prose", () => {
    const a = parseSwipeAnalysis("Here is the analysis:\n" + JSON.stringify(valid) + "\nDone.");
    expect(a.topic).toBe("shipping fast");
  });
  it("throws on missing keys", () => {
    const bad = { ...valid } as Record<string, unknown>;
    delete bad.structure;
    expect(() => parseSwipeAnalysis(JSON.stringify(bad))).toThrow("structure");
  });
  it("throws when structure is not array", () => {
    expect(() => parseSwipeAnalysis(JSON.stringify({ ...valid, structure: "nope" }))).toThrow();
  });
  it("throws on non-json", () => {
    expect(() => parseSwipeAnalysis("no json here")).toThrow();
  });
});
