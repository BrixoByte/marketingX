import { describe, it, expect } from "vitest";
import { dedupeItems, capExceeded, estimateCost, aggregateAnalysis, extractJsonObject, MONTHLY_CAP_USD, TWEET_COST_USD } from "../src/index.js";

describe("dedupeItems", () => {
  const items = [
    { externalId: "1", authorHandle: "a", url: "u1", text: "t1" },
    { externalId: "2", authorHandle: "b", url: "u2", text: "t2" },
    { externalId: "3", authorHandle: "c", url: "u3", text: "t3" },
  ];
  it("filters out existing ids", () => {
    const fresh = dedupeItems(items, new Set(["2"]));
    expect(fresh.map((i) => i.externalId)).toEqual(["1", "3"]);
  });
  it("keeps all when nothing exists", () => {
    expect(dedupeItems(items, new Set())).toHaveLength(3);
  });
  it("drops items with empty external id", () => {
    const bad = [{ externalId: "", authorHandle: "x", url: "u", text: "t" }];
    expect(dedupeItems(bad, new Set())).toHaveLength(0);
  });
});

describe("cost cap", () => {
  it("under cap passes", () => expect(capExceeded(1.5)).toBe(false));
  it("at cap blocks", () => expect(capExceeded(2.0)).toBe(true));
  it("over cap blocks", () => expect(capExceeded(5)).toBe(true));
  it("custom cap respected", () => expect(capExceeded(0.5, 0.4)).toBe(true));
  it("cap constant is $2", () => expect(MONTHLY_CAP_USD).toBe(2.0));
});

describe("estimateCost", () => {
  it("scales per tweet", () => {
    expect(estimateCost(1000)).toBeCloseTo(1000 * TWEET_COST_USD, 6);
  });
  it("zero tweets zero cost", () => expect(estimateCost(0)).toBe(0));
});

describe("aggregateAnalysis", () => {
  it("counts hook/type/cta across rows", () => {
    const rows = [
      { analysis: { hook_type: "curiosity", post_type: "lesson", cta_type: "none" } },
      { analysis: { hook_type: "curiosity", post_type: "demo", cta_type: "link" } },
      { analysis: { hook_type: "number", post_type: "lesson", cta_type: "none" } },
    ];
    const s = aggregateAnalysis(rows);
    expect(s.hook_counts.curiosity).toBe(2);
    expect(s.type_counts.lesson).toBe(2);
    expect(s.cta_counts.none).toBe(2);
    expect(s.total).toBe(3);
  });
  it("ignores malformed rows", () => {
    const s = aggregateAnalysis([{ analysis: {} }, { analysis: { hook_type: "pain" } }]);
    expect(s.hook_counts.pain).toBe(1);
    expect(Object.keys(s.type_counts)).toHaveLength(0);
  });
});

describe("extractJsonObject", () => {
  it("parses wrapped json", () => {
    expect(extractJsonObject('prefix {"a":1} suffix')).toEqual({ a: 1 });
  });
  it("throws on no json", () => {
    expect(() => extractJsonObject("nothing")).toThrow();
  });
});
