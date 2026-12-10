/**
 * Deterministic pre-LLM safety scan.
 * Runs BEFORE any data leaves the machine. No LLM involved.
 */

export interface ScanHit {
  kind: string;
  match: string;
  index: number;
}

export interface ScanResult {
  safe: boolean;
  hits: ScanHit[];
}

const PATTERNS: Array<{ kind: string; re: RegExp }> = [
  // API keys / tokens
  { kind: "aws_key", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: "openai_key", re: /\bsk-[a-zA-Z0-9_-]{20,}\b/g },
  { kind: "anthropic_key", re: /\bsk-ant-[a-zA-Z0-9_-]{20,}\b/g },
  { kind: "github_token", re: /\b(ghp|gho|ghu|ghs|ghr)_[a-zA-Z0-9]{20,}\b/g },
  { kind: "supabase_secret", re: /\bsb_secret_[a-zA-Z0-9_-]+\b/g },
  { kind: "bearer_jwt", re: /\beyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\b/g },
  { kind: "generic_secret", re: /\b(api[_-]?key|secret|token|password)\s*[:=]\s*["']?[a-zA-Z0-9_\-./+]{16,}["']?/gi },
  // env file contents
  { kind: "env_line", re: /^[A-Z_]+=(\S+)$/gm },
  // private user paths
  { kind: "windows_user_path", re: /[A-Z]:\\Users\\[^\s"']+/gi },
  { kind: "unix_home_path", re: /\/home\/[^\s"']+|\/Users\/[^\s"']+/g },
  // emails (allow none by default in drafts)
  { kind: "email", re: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g },
  // x/twitter cookies or auth artifacts
  { kind: "x_auth", re: /\b(auth_token|ct0)=[a-zA-Z0-9]+\b/g },
];

export function scanText(text: string): ScanResult {
  const hits: ScanHit[] = [];
  for (const { kind, re } of PATTERNS) {
    // reset stateful regex
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      hits.push({ kind, match: m[0].slice(0, 40) + (m[0].length > 40 ? "..." : ""), index: m.index });
      if (re.lastIndex === m.index) re.lastIndex++; // avoid zero-width loops
    }
  }
  return { safe: hits.length === 0, hits };
}

/** Redact hits from text, replacing with [REDACTED:kind] */
export function redactText(text: string, hits: ScanHit[]): string {
  // rebuild using original patterns — simpler: re-scan and replace
  let out = text;
  for (const { kind, re } of PATTERNS) {
    out = out.replace(new RegExp(re.source, re.flags), `[REDACTED:${kind}]`);
  }
  return out;
}

/** Should this text even go to the LLM? hard block on severe hits */
export function blocksLlm(scan: ScanResult): boolean {
  const severe = new Set(["x_auth", "supabase_secret", "anthropic_key", "openai_key", "github_token", "aws_key", "bearer_jwt"]);
  return scan.hits.some((h) => severe.has(h.kind));
}
