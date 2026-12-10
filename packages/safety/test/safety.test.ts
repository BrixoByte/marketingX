import { describe, it, expect } from "vitest";
import { scanText, redactText, blocksLlm } from "../src/index.js";

describe("scanText", () => {
  it("passes clean text", () => {
    const r = scanText("fixed the auth bug, took 2 days");
    expect(r.safe).toBe(true);
    expect(r.hits).toHaveLength(0);
  });

  it("catches openai keys", () => {
    const r = scanText("my key is sk-abcdefghijklmnop1234567890");
    expect(r.safe).toBe(false);
    expect(r.hits.some((h) => h.kind === "openai_key")).toBe(true);
  });

  it("catches jwt tokens", () => {
    const r = scanText("token: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4ifq.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJVadQssw5c");
    expect(r.hits.some((h) => h.kind === "bearer_jwt")).toBe(true);
  });

  it("catches windows user paths", () => {
    const r = scanText(String.raw`file at C:\Users\Ahtasham734\secret\x.ts`);
    expect(r.hits.some((h) => h.kind === "windows_user_path")).toBe(true);
  });

  it("catches x auth cookies", () => {
    const r = scanText("auth_token=abc123xyz");
    expect(r.hits.some((h) => h.kind === "x_auth")).toBe(true);
  });

  it("catches emails", () => {
    const r = scanText("contact me at test@example.com");
    expect(r.hits.some((h) => h.kind === "email")).toBe(true);
  });
});

describe("redactText", () => {
  it("replaces secrets with redaction markers", () => {
    const out = redactText("key sk-abcdefghijklmnop1234567890 here", []);
    expect(out).not.toContain("sk-abcdefgh");
    expect(out).toContain("[REDACTED:openai_key]");
  });
});

describe("blocksLlm", () => {
  it("blocks on severe hits", () => {
    const r = scanText("sk-ant-abcdefghijklmnop123456");
    expect(blocksLlm(r)).toBe(true);
  });

  it("does not block on mild hits only", () => {
    const r = scanText("email me test@example.com");
    expect(blocksLlm(r)).toBe(false);
  });
});
