// v2 story signals — error transitions, test fail->pass, deploy detection.
// everything is metadata-only: counts and transitions, never file contents or error text.

import * as vscode from "vscode";

/**
 * Watches the problems panel (diagnostics). Counts errors workspace-wide.
 * The story signal is the TRANSITION: errors rising (struggle begins) then
 * dropping to zero (resolution) — that's the arc of a bug_story.
 */
export class ErrorWatcher implements vscode.Disposable {
  private errorCount = 0;
  private maxInBlock = 0;
  private transitions: { type: "errors_spike" | "errors_cleared"; count: number; at: string }[] = [];
  private hadErrors = false;
  private disposable: vscode.Disposable;

  constructor() {
    this.disposable = vscode.languages.onDidChangeDiagnostics(() => this.recount());
    this.recount();
  }

  private recount() {
    let errors = 0;
    for (const [, diags] of vscode.languages.getDiagnostics()) {
      for (const d of diags) {
        if (d.severity === vscode.DiagnosticSeverity.Error) errors++;
      }
    }
    const prev = this.errorCount;
    this.errorCount = errors;
    this.maxInBlock = Math.max(this.maxInBlock, errors);

    const now = new Date().toISOString();
    if (!this.hadErrors && errors >= 3 && prev < errors) {
      this.transitions.push({ type: "errors_spike", count: errors, at: now });
      this.hadErrors = true;
    }
    if (this.hadErrors && errors === 0 && prev > 0) {
      this.transitions.push({ type: "errors_cleared", count: prev, at: now });
      this.hadErrors = false;
    }
  }

  drain(): { transitions: { type: "errors_spike" | "errors_cleared"; count: number; at: string }[]; maxErrors: number; currentErrors: number } {
    const out = { transitions: this.transitions, maxErrors: this.maxInBlock, currentErrors: this.errorCount };
    this.transitions = [];
    this.maxInBlock = this.errorCount;
    return out;
  }

  current(): number {
    return this.errorCount;
  }

  dispose() {
    this.disposable.dispose();
  }
}

export type TaskRun = {
  kind: "test" | "deploy" | "build";
  name: string;
  success: boolean;
  at: string;
};

/**
 * Watches task executions (npm scripts, build tasks). Classifies test/deploy/build
 * by task name — the exit code tells pass/fail. fail->pass sequences become visible
 * in the aggregator as the classic red-to-green arc.
 */
export class TaskWatcher implements vscode.Disposable {
  private runs: TaskRun[] = [];
  private disposable: vscode.Disposable;

  constructor() {
    this.disposable = vscode.tasks.onDidEndTaskProcess((e) => {
      const name = e.execution.task.name.slice(0, 80);
      const lower = name.toLowerCase();
      let kind: TaskRun["kind"] | null = null;
      if (/test|spec|vitest|jest|pytest/.test(lower)) kind = "test";
      else if (/deploy|publish|release|wrangler|pages/.test(lower)) kind = "deploy";
      else if (/build|compile|bundle/.test(lower)) kind = "build";
      if (!kind) return;
      this.runs.push({
        kind,
        name: name.replace(/[^\x20-\x7E]/g, ""), // strip any odd chars
        success: e.exitCode === 0,
        at: new Date().toISOString(),
      });
      if (this.runs.length > 30) this.runs.splice(0, this.runs.length - 30);
    });
  }

  drain(): TaskRun[] {
    const out = this.runs;
    this.runs = [];
    return out;
  }

  dispose() {
    this.disposable.dispose();
  }
}
