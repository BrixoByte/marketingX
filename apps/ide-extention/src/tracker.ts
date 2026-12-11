import * as vscode from "vscode";
import * as path from "node:path";

/** Paths that must never appear in any signal — not even as redacted names. */
const NEVER_PATTERNS = [/\.env(\.|$)/i, /secret/i, /credential/i, /password/i, /\.pem$/i, /id_rsa/i, /\.key$/i];

export function isForbiddenPath(fsPath: string): boolean {
  const norm = fsPath.replace(/\\/g, "/");
  return NEVER_PATTERNS.some((re) => re.test(norm));
}

/** Strip user directories — paths leave the machine only in relative redacted form. */
export function redactPath(fsPath: string, root: string): string {
  const rel = path.relative(root, fsPath).replace(/\\/g, "/");
  if (rel.startsWith("..")) return "[outside]";
  const parts = rel.split("/");
  // keep at most last 2 segments, drop anything beyond src-ish depth
  return parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : rel;
}

export type FileEditSignal = {
  file: string;
  edits: number;
  language: string;
};

/**
 * Passive file-activity tracker. Watches document edits, counts per file.
 * Never reads or transmits file contents — counts and redacted paths only.
 */
export class FileTracker implements vscode.Disposable {
  private counts = new Map<string, { edits: number; language: string }>();
  private disposables: vscode.Disposable[] = [];

  constructor(private root: string) {
    this.disposables.push(
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.scheme !== "file") return;
        if (e.contentChanges.length === 0) return;
        const fsPath = e.document.uri.fsPath;
        if (isForbiddenPath(fsPath)) return;
        if (!fsPath.startsWith(root)) return;
        const rel = redactPath(fsPath, root);
        const cur = this.counts.get(rel) ?? { edits: 0, language: e.document.languageId };
        cur.edits += 1;
        cur.language = e.document.languageId;
        this.counts.set(rel, cur);
      })
    );
  }

  /** Drain current counts — called when a focus block closes. */
  drain(): FileEditSignal[] {
    const out: FileEditSignal[] = [...this.counts.entries()].map(([file, v]) => ({
      file,
      edits: v.edits,
      language: v.language,
    }));
    this.counts.clear();
    return out.sort((a, b) => b.edits - a.edits).slice(0, 15); // cap — top files only
  }

  peekCount(): number {
    return this.counts.size;
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
  }
}

/**
 * Focus-time tracker — active minutes while the window is focused and edits happen.
 * Idle detection: no edit for 5 minutes = not active.
 */
export class TimeTracker implements vscode.Disposable {
  private lastActivity = 0;
  private activeMs = 0;
  private blockStart = Date.now();
  private disposable: vscode.Disposable;
  private timer: NodeJS.Timeout;

  constructor() {
    this.disposable = vscode.workspace.onDidChangeTextDocument(() => {
      this.lastActivity = Date.now();
    });
    this.timer = setInterval(() => this.tick(), 30_000);
  }

  private tick() {
    const now = Date.now();
    const idle = now - this.lastActivity > 5 * 60_000;
    const focused = vscode.window.state.focused;
    if (focused && !idle && this.lastActivity > this.blockStart) {
      this.activeMs += 30_000;
    }
  }

  /** Drain active minutes since block start and restart the block. */
  drain(): { activeMinutes: number; blockMinutes: number } {
    const now = Date.now();
    const out = {
      activeMinutes: Math.round(this.activeMs / 60_000),
      blockMinutes: Math.round((now - this.blockStart) / 60_000),
    };
    this.activeMs = 0;
    this.blockStart = now;
    return out;
  }

  dispose() {
    clearInterval(this.timer);
    this.disposable.dispose();
  }
}
