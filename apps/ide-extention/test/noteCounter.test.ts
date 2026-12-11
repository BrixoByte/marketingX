import { describe, it, expect } from "vitest";
import { countNote, NOTE_MAX } from "../src/ui/noteCounter";

describe("note counter", () => {
  it("empty note is not valid", () => {
    expect(countNote("").state).toBe("empty");
    expect(countNote("   ").valid).toBe(false);
  });
  it("normal note is ok and valid", () => {
    const c = countNote("spent 2 hours on rls");
    expect(c.state).toBe("ok");
    expect(c.valid).toBe(true);
    expect(c.remaining).toBe(NOTE_MAX - "spent 2 hours on rls".length);
  });
  it("warning zone near the limit", () => {
    expect(countNote("x".repeat(NOTE_MAX - 10)).state).toBe("warning");
  });
  it("over the limit is invalid", () => {
    const c = countNote("x".repeat(NOTE_MAX + 1));
    expect(c.state).toBe("over");
    expect(c.valid).toBe(false);
    expect(c.remaining).toBe(-1);
  });
  it("counts unicode codepoints correctly", () => {
    const c = countNote("🔥".repeat(10));
    expect(c.used).toBe(10);
  });
});
