import { describe, it, expect } from "vitest";
import { buildIntentUrl, weightedLength, normalizeHashtag } from "../src/intent.js";

describe("normalizeHashtag", () => {
  it("strips leading #", () => {
    expect(normalizeHashtag("#buildinpublic")).toBe("buildinpublic");
    expect(normalizeHashtag("##double")).toBe("double");
    expect(normalizeHashtag("plain")).toBe("plain");
  });
});

describe("buildIntentUrl", () => {
  it("builds a basic intent url", () => {
    const url = buildIntentUrl({ text: "hello world" });
    expect(url).toBe("https://x.com/intent/post?text=hello+world");
  });

  it("encodes line breaks and special chars", () => {
    const url = buildIntentUrl({ text: "line1\nline2 & more" });
    expect(url).toContain("line1%0Aline2");
    expect(url).toContain("%26");
  });

  it("includes hashtags without #", () => {
    const url = buildIntentUrl({ text: "hi", hashtags: ["#buildinpublic", "dev"] });
    expect(url).toContain("hashtags=buildinpublic%2Cdev");
    expect(url).not.toContain("%23"); // no raw '#'
  });

  it("strips @ from via", () => {
    const url = buildIntentUrl({ text: "hi", via: "@someuser" });
    expect(url).toContain("via=someuser");
  });

  it("returns null for empty text", () => {
    expect(buildIntentUrl({ text: "  " })).toBeNull();
  });

  it("returns null when over 280 weighted chars", () => {
    const long = "a".repeat(281);
    expect(buildIntentUrl({ text: long })).toBeNull();
  });

  it("accepts exactly 280 chars", () => {
    const exact = "a".repeat(280);
    expect(buildIntentUrl({ text: exact })).not.toBeNull();
  });

  it("link counts as 23 chars regardless of actual length", () => {
    const url = "https://example.com/a-very-long-path/that/is/quite/long/indeed";
    const weight = weightedLength({ text: "check this", url });
    expect(weight).toBe("check this".length + 23);
  });

  it("rejects when text + link weight exceeds 280", () => {
    const text = "a".repeat(258); // 258 + 23 = 281
    const url = "https://example.com/x";
    expect(buildIntentUrl({ text, url })).toBeNull();
  });
});
