// v9 capture eligibility gates — every check must pass, and anything uncertain
// fails closed (capture skipped, silent count only). privacy before convenience.

import * as vscode from "vscode";
import { IgnoreEngine } from "./privacy";

export type GateResult = { ok: true } | { ok: false; reason: string };

export type GateContext = {
  tracked: boolean;
  screenshotMode: "off" | "candidate_review" | "auto_upload";
  ignoreEngine: IgnoreEngine | null;
  sensitivePromptActive: boolean;
  lastUserActivity: number; // ms timestamp of last edit/input activity
};

function visiblePathsIgnored(eng: IgnoreEngine): string | null {
  for (const editor of vscode.window.visibleTextEditors) {
    const fsPath = editor.document.uri.fsPath;
    if (eng.isIgnoredAbs(fsPath)) return `visible editor matches ignore rules`;
  }
  // terminal names best-effort — a terminal titled after a sensitive path skips capture
  for (const term of vscode.window.terminals) {
    const name = term.name.toLowerCase();
    if (/\.env|secret|credential|password|id_rsa/.test(name)) return "terminal title looks sensitive";
  }
  return null;
}

/**
 * evaluate all capture gates. returns the first failing reason — the caller logs/counts it
 * and never captures. ordering: cheap deterministic checks first.
 */
export function evaluateGates(ctx: GateContext): GateResult {
  if (!ctx.tracked) return { ok: false, reason: "project not tracked" };
  if (ctx.screenshotMode === "off") return { ok: false, reason: "screenshot mode off" };

  // ignore file unreadable -> fail closed, no exceptions
  if (ctx.ignoreEngine?.malformed) return { ok: false, reason: "ignore file unreadable — fail closed" };

  // vscode window must be foreground — window.state.focused is authoritative
  if (!vscode.window.state.focused) return { ok: false, reason: "window not focused" };

  // user must be recently active — idle/locked machines never capture
  if (Date.now() - ctx.lastUserActivity > 2 * 60_000) return { ok: false, reason: "user idle" };

  // sensitive prompts (login/consent/privacy) suppress capture while visible
  if (ctx.sensitivePromptActive) return { ok: false, reason: "sensitive prompt active" };

  // visible editors + terminal titles must pass ignore rules
  if (ctx.ignoreEngine) {
    const hit = visiblePathsIgnored(ctx.ignoreEngine);
    if (hit) return { ok: false, reason: hit };
  }

  return { ok: true };
}
