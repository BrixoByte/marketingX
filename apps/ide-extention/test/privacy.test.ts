import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { compilePattern, parseIgnoreContent, matchesAny, IgnoreEngine, BUILTIN_PATTERNS } from "../src/privacy";

function builtinSet() {
  return BUILTIN_PATTERNS.map((p) => compilePattern(p)).filter((c): c is NonNullable<typeof c> => c !== null);
}

describe("compilePattern", () => {
  it("drops comments, blanks and negation lines", () => {
    expect(compilePattern("# comment")).toBeNull();
    expect(compilePattern("")).toBeNull();
    expect(compilePattern("   ")).toBeNull();
    expect(compilePattern("!.env")).toBeNull(); // negation unsupported — fail closed
  });

  it("treats any slash as anchored", () => {
    const c = compilePattern("secrets/**");
    expect(c).not.toBeNull();
    expect(c!.anchored).toBe(true);
  });
});

describe("built-in denylist", () => {
  const pats = builtinSet();
  const deny = [
    ".env",
    ".env.local",
    ".env.production",
    "config/.env",
    "src/deep/.env.test",
    "secrets/app.pem",
    "certs/server.key",
    "home/user/id_rsa",
    "id_rsa.pub",
    "client/private/data.txt",
    "my-credentials.json",
    "db_passwords.txt",
    "secretstuff.ts",
  ];
  for (const p of deny) {
    it(`denies ${p}`, () => {
      expect(matchesAny(pats, p)).toBe(true);
    });
  }

  const allow = ["src/index.ts", "apps/api/src/index.ts", "README.md", "packages/core/src/index.ts", "environment.ts"];
  for (const p of allow) {
    it(`allows ${p}`, () => {
      expect(matchesAny(pats, p)).toBe(false);
    });
  }
});

describe("user patterns", () => {
  it("matches gitignore-style rules", () => {
    const pats = parseIgnoreContent("client-work/**/ntmp\n");
    // junk lines drop out instead of crashing
    const clean = parseIgnoreContent("client-work/**\n**/internal/**\n");
    expect(matchesAny(clean, "client-work/foo.ts")).toBe(true);
    expect(matchesAny(clean, "src/internal/x.ts")).toBe(true);
    expect(matchesAny(clean, "src/index.ts")).toBe(false);
  });

  it("negation attempts cannot un-protect built-ins", () => {
    // user writes `!.env` hoping to allow it — negation is dropped, built-in still wins
    const user = parseIgnoreContent("!.env\n!*.pem");
    const builtins = builtinSet();
    expect(matchesAny([...builtins, ...user], ".env")).toBe(true);
    expect(matchesAny([...builtins, ...user], "x.pem")).toBe(true);
  });

  it("double-star matches zero or more segments", () => {
    const pats = parseIgnoreContent("**/private/**");
    expect(matchesAny(pats, "private/x.ts")).toBe(true);
    expect(matchesAny(pats, "a/b/private/x.ts")).toBe(true);
    expect(matchesAny(pats, "a/public/x.ts")).toBe(false);
  });
});

describe("IgnoreEngine", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "mx-ignore-"));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("loads workspace ignore file and matches abs paths", () => {
    fs.writeFileSync(path.join(dir, ".marketingxignore"), "client/**\n");
    const eng = new IgnoreEngine(dir);
    expect(eng.isIgnoredAbs(path.join(dir, "client", "app.ts"))).toBe(true);
    expect(eng.isIgnoredAbs(path.join(dir, "src", "app.ts"))).toBe(false);
    expect(eng.malformed).toBe(false);
    eng.dispose();
  });

  it("built-ins apply even without a file", () => {
    const eng = new IgnoreEngine(dir);
    expect(eng.isIgnoredAbs(path.join(dir, ".env"))).toBe(true);
    eng.dispose();
  });

  it("missing file is not malformed", () => {
    const eng = new IgnoreEngine(dir);
    expect(eng.malformed).toBe(false);
    eng.dispose();
  });

  it("unreadable file fails closed (malformed)", () => {
    // simulate: pass a root whose ignore path is a directory — readFileSync throws EISDIR
    fs.mkdirSync(path.join(dir, ".marketingxignore"));
    const eng = new IgnoreEngine(dir);
    expect(eng.malformed).toBe(true);
    eng.dispose();
  });

  it("outside-root absolute paths are treated as ignored", () => {
    const eng = new IgnoreEngine(dir);
    expect(eng.isIgnoredAbs(path.join(os.tmpdir(), "somewhere-else", "x.ts"))).toBe(true);
    eng.dispose();
  });
});
