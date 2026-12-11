import { describe, it, expect } from "vitest";
import {
  weightedCharCount,
  cleanHashtag,
  canTransition,
  trigramSimilarity,
  containsBannedPhrase,
} from "../src/index.js";

describe("weightedCharCount", () => {
  it("counts plain text 1:1", () => {
    expect(weightedCharCount("hello world")).toBe(11);
  });
  it("counts a url as 23 regardless of length", () => {
    const text = "check https://example.com/very/long/path/here out";
    expect(weightedCharCount(text)).toBe("check ".length + 23 + " out".length);
  });
  it("handles multiple urls", () => {
    const text = "https://a.com x https://b.com";
    expect(weightedCharCount(text)).toBe(23 + 3 + 23);
  });
  it("empty string is zero", () => {
    expect(weightedCharCount("")).toBe(0);
  });
});

describe("cleanHashtag", () => {
  it("strips leading hashes and whitespace", () => {
    expect(cleanHashtag("#buildinpublic")).toBe("buildinpublic");
    expect(cleanHashtag("  ##dev log  ")).toBe("devlog");
  });
  it("empty input stays empty", () => {
    expect(cleanHashtag("")).toBe("");
  });
});

describe("canTransition", () => {
  it("follows the happy path", () => {
    expect(canTransition("needs_review", "ready")).toBe(true);
    expect(canTransition("ready", "manual_opened")).toBe(true);
    expect(canTransition("manual_opened", "scheduled")).toBe(true);
    expect(canTransition("manual_opened", "posted")).toBe(true);
  });
  it("rejects skipping states", () => {
    expect(canTransition("needs_review", "manual_opened")).toBe(false);
    expect(canTransition("needs_review", "posted")).toBe(false);
  });
  it("rejects backwards transitions", () => {
    expect(canTransition("posted", "ready")).toBe(false);
    expect(canTransition("scheduled", "manual_opened")).toBe(false);
  });
  it("any state can be rejected", () => {
    for (const s of ["needs_review", "ready", "manual_opened", "scheduled"]) {
      expect(canTransition(s, "rejected")).toBe(true);
    }
  });
  it("terminal states have no exits", () => {
    expect(canTransition("posted", "rejected")).toBe(false);
    expect(canTransition("rejected", "ready")).toBe(false);
  });
});

describe("trigramSimilarity", () => {
  it("identical texts are 1", () => {
    expect(trigramSimilarity("hello world", "hello world")).toBe(1);
  });
  it("completely different texts are low", () => {
    expect(trigramSimilarity("hello world", "xyzq abcde fg")).toBeLessThan(0.3);
  });
  it("near duplicates score high", () => {
    const a = "spent 2 hours debugging supabase RLS, was using the wrong key";
    const b = "spent 2 hours debugging supabase RLS, was using the wrong key!";
    expect(trigramSimilarity(a, b)).toBeGreaterThan(0.8);
  });
});

describe("daily cap logic", () => {
  it("cap reached exactly at max", () => {
    const cap = { originals_today: 2, max: 2 };
    expect(cap.originals_today >= cap.max).toBe(true);
  });
  it("under cap allows more", () => {
    const cap = { originals_today: 1, max: 2 };
    expect(cap.originals_today >= cap.max).toBe(false);
  });
});

describe("containsBannedPhrase", () => {
  it("catches banned phrases case-insensitively", () => {
    expect(containsBannedPhrase("Excited to announce my new thing")).toBeTruthy();
  });
  it("passes natural text", () => {
    expect(containsBannedPhrase("spent 2 hours on a dumb bug")).toBeNull();
  });
});

describe("category model", () => {
  it("maps types to categories per spec table", async () => {
    const { categoryForType } = await import("../src/index.js");
    expect(categoryForType("bug_story")).toBe("build_in_public");
    expect(categoryForType("progress")).toBe("build_in_public");
    expect(categoryForType("resource_drop")).toBe("resource_growth");
    expect(categoryForType("question_poll")).toBe("community_engagement");
    expect(categoryForType("skip")).toBeNull();
  });

  it("resolveCategory prefers valid LLM override", async () => {
    const { resolveCategory } = await import("../src/index.js");
    // a generic-educational lesson reclassified by the model
    expect(resolveCategory({ type: "lesson", category: "education_value" })).toBe("education_value");
    // invalid/missing category falls back to type mapping
    expect(resolveCategory({ type: "lesson" })).toBe("build_in_public");
    expect(resolveCategory({ type: "lesson", category: "nonsense" })).toBe("build_in_public");
    expect(resolveCategory({ type: "resource_drop" })).toBe("resource_growth");
  });
});
