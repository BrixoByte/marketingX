// v9a `.marketingxignore` privacy engine — gitignore-style matching with a built-in
// denylist the user can never override. over-matching is acceptable (fail-closed):
// privacy comes before convenience. file contents never leave the machine.

import * as fs from "node:fs";
import * as path from "node:path";

/** built-in protections — always apply, user cannot negate or override them. */
export const BUILTIN_PATTERNS = [
  ".env",
  ".env.*",
  "**/.env",
  "**/.env.*",
  "*secret*",
  "*secrets*",
  "*credential*",
  "*credentials*",
  "*password*",
  "*.pem",
  "*.key",
  "id_rsa",
  "id_rsa.*",
  "**/id_rsa",
  "**/id_rsa.*",
  "**/private/**",
];

type Compiled = {
  re: RegExp;
  anchored: boolean;
};

function escapeCh(ch: string): string {
  return ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
}

/** convert one gitignore glob (no leading slash, no trailing slash) to a regex. */
function globRe(glob: string): RegExp {
  let out = "";
  let i = 0;
  while (i < glob.length) {
    const ch = glob[i];
    if (ch === "*") {
      if (glob[i + 1] === "*") {
        if (glob[i + 2] === "/") {
          out += "(?:.*/)?"; // `**/` matches zero or more path segments
          i += 3;
        } else {
          out += ".*";
          i += 2;
        }
      } else {
        out += "[^/]*";
        i++;
      }
    } else if (ch === "?") {
      out += "[^/]";
      i++;
    } else {
      out += escapeCh(ch);
      i++;
    }
  }
  return new RegExp("^" + out + "$", "i"); // case-insensitive — windows paths are
}

/**
 * compile a gitignore line. negation (`!`) is intentionally unsupported:
 * un-ignoring is the opposite of fail-closed, so negation lines are dropped.
 * returns null for comments/blank/negation lines.
 */
export function compilePattern(line: string): Compiled | null {
  let pat = line.trim();
  if (!pat || pat.startsWith("#") || pat.startsWith("!")) return null;
  if (pat.endsWith("/")) pat = pat.slice(0, -1); // dir-only — parent-prefix matching covers containment
  if (!pat) return null;
  let anchored = false;
  if (pat.startsWith("/")) {
    anchored = true;
    pat = pat.slice(1);
  }
  if (pat.includes("/")) anchored = true; // any slash anchors to root (gitignore rule)
  if (!pat) return null;
  return { re: globRe(pat), anchored };
}

/** parse ignore-file content into compiled patterns. never throws — junk lines drop out. */
export function parseIgnoreContent(content: string): Compiled[] {
  const out: Compiled[] = [];
  for (const line of content.split(/\r?\n/)) {
    const c = compilePattern(line);
    if (c) out.push(c);
  }
  return out;
}

/** test one compiled pattern against a posix relative path (no leading slash). */
function matchOne(c: Compiled, rel: string): boolean {
  if (!c.anchored) {
    // basename-class pattern: any segment match ignores the path (dir containment included)
    for (const seg of rel.split("/")) {
      if (c.re.test(seg)) return true;
    }
    return false;
  }
  // anchored: full-path match, or any parent directory prefix — ignoring a dir ignores its tree
  if (c.re.test(rel)) return true;
  const parts = rel.split("/");
  for (let i = 1; i < parts.length; i++) {
    if (c.re.test(parts.slice(0, i).join("/"))) return true;
  }
  return false;
}

export function matchesAny(patterns: Compiled[], relPath: string): boolean {
  const rel = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  return patterns.some((c) => matchOne(c, rel));
}

/**
 * workspace-scoped ignore engine. watches `.marketingxignore` at the root and reloads
 * on change. if the file exists but cannot be read/parsed, `malformed` is set and the
 * caller must fail closed (skip auto capture entirely).
 */
export class IgnoreEngine {
  private userPatterns: Compiled[] = [];
  private builtin: Compiled[];
  private watcher: fs.FSWatcher | null = null;
  malformed = false;
  readonly filePath: string;

  constructor(private root: string) {
    this.builtin = BUILTIN_PATTERNS.map((p) => compilePattern(p)).filter((c): c is Compiled => c !== null);
    this.filePath = path.join(root, ".marketingxignore");
    this.reload();
    try {
      this.watcher = fs.watch(this.filePath, { persistent: false }, () => this.reload());
    } catch {
      // file missing — fs.watch on a non-existent path throws on some platforms; that's fine,
      // we reload on construction and the file can be created later (next reload() call picks it up)
      try {
        this.watcher = fs.watch(root, { persistent: false }, (ev, name) => {
          if (name && name.toLowerCase() === ".marketingxignore") this.reload();
        });
      } catch {
        this.watcher = null;
      }
    }
  }

  reload() {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.userPatterns = [];
        this.malformed = false;
        return;
      }
      const content = fs.readFileSync(this.filePath, "utf8");
      this.userPatterns = parseIgnoreContent(content);
      this.malformed = false;
    } catch {
      this.userPatterns = [];
      this.malformed = true; // fail closed — auto capture must skip
    }
  }

  /** relPath: workspace-relative posix or windows path. */
  isIgnored(relPath: string): boolean {
    return matchesAny(this.builtin, relPath) || matchesAny(this.userPatterns, relPath);
  }

  /** absolute fsPath convenience — outside-root paths are treated as ignored for capture purposes. */
  isIgnoredAbs(fsPath: string): boolean {
    const rel = path.relative(this.root, fsPath).replace(/\\/g, "/");
    if (rel.startsWith("..")) return true;
    return this.isIgnored(rel);
  }

  dispose() {
    this.watcher?.close();
    this.watcher = null;
  }
}
