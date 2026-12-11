import * as vscode from "vscode";
import * as path from "node:path";
import * as fs from "node:fs";
import { Auth } from "./auth";
import { apiCall } from "./api";
import { projectId } from "./config";
import type { FileEditSignal } from "./tracker";

export type MomentType =
  | "focus_block"
  | "commit"
  | "tests_green"
  | "shipped"
  | "struggle"
  | "errors_fixed"
  | "user_note";

export type Moment = {
  kind: "moment";
  moment_type: MomentType;
  at: string;
  duration_min?: number;
  signals: {
    files?: FileEditSignal[];
    commit_message?: string;
    commit_stats?: string;
    note?: string;
    detail?: string;
    task_name?: string;
    errors_cleared?: number;
  };
};

/** locally queued moments survive restarts and offline time */
export class MomentQueue {
  private file: string;
  constructor(storageDir: string) {
    fs.mkdirSync(storageDir, { recursive: true });
    this.file = path.join(storageDir, "moment-queue.json");
  }

  load(): Moment[] {
    try {
      return JSON.parse(fs.readFileSync(this.file, "utf8"));
    } catch {
      return [];
    }
  }

  private save(items: Moment[]) {
    fs.writeFileSync(this.file, JSON.stringify(items));
  }

  push(m: Moment) {
    const items = this.load();
    items.push(m);
    // cap the queue — a week offline should never become a flood
    if (items.length > 200) items.splice(0, items.length - 200);
    this.save(items);
  }

  async flush(auth: Auth): Promise<number> {
    const items = this.load();
    if (items.length === 0) return 0;
    const project = projectId();
    if (!project) return 0;
    let sent = 0;
    for (const m of [...items]) {
      try {
        const res = await apiCall<{ ok: boolean }>(auth, "POST", "/api/events", {
          source: "moment",
          payload: m,
          project,
        });
        if (!res) break; // offline — stop, keep the rest queued
        items.shift();
        sent++;
      } catch {
        break; // server rejected one — don't hammer; retry next cycle
      }
    }
    this.save(items);
    return sent;
  }

  pendingCount(): number {
    return this.load().length;
  }
}

/**
 * Aggregator: collects raw signals for one focus block, decides whether the
 * block contains a significant moment, and emits at most one moment per block.
 * Deterministic rules only — no LLM on the client.
 */
export class Aggregator {
  private commits: { message: string; stats: string }[] = [];
  private notes: string[] = [];

  noteCommit(message: string, stats: string) {
    this.commits.push({ message: message.split("\n")[0].slice(0, 140), stats });
  }

  noteUserNote(text: string) {
    this.notes.push(text.slice(0, 280));
  }

  /**
   * Close the current block and build moments.
   * Returns [] when nothing significant happened — noise never leaves the machine.
   */
  closeBlock(
    files: FileEditSignal[],
    activeMinutes: number,
    blockMinutes: number,
    story?: {
      errors?: { transitions: { type: string; count: number; at: string }[]; maxErrors: number; currentErrors: number };
      tasks?: { kind: string; name: string; success: boolean; at: string }[];
    }
  ): Moment[] {
    const at = new Date().toISOString();
    const moments: Moment[] = [];

    // ---- v2 story signals — these outrank plain focus blocks ----
    const tasks = story?.tasks ?? [];

    // tests fail -> pass inside the block = the classic red-to-green arc
    const testRuns = tasks.filter((t) => t.kind === "test");
    const sawFail = testRuns.some((t) => !t.success);
    const lastTest = testRuns[testRuns.length - 1];
    if (sawFail && lastTest?.success) {
      moments.push({
        kind: "moment",
        moment_type: "tests_green",
        at,
        signals: { task_name: lastTest.name, files: files.slice(0, 5) },
      });
    }

    // successful deploy/publish task
    const deploy = tasks.filter((t) => t.kind === "deploy" && t.success).pop();
    if (deploy) {
      moments.push({
        kind: "moment",
        moment_type: "shipped",
        at,
        signals: { task_name: deploy.name, files: files.slice(0, 5) },
      });
    }

    // errors cleared after a spike = resolution arc
    const cleared = story?.errors?.transitions.filter((t) => t.type === "errors_cleared").pop();
    if (cleared && cleared.count >= 3) {
      moments.push({
        kind: "moment",
        moment_type: "errors_fixed",
        at,
        duration_min: activeMinutes || undefined,
        signals: { errors_cleared: cleared.count, files: files.slice(0, 5) },
      });
    }

    // user notes always pass through — they ARE the story
    for (const note of this.notes) {
      moments.push({
        kind: "moment",
        moment_type: "user_note",
        at,
        signals: { note, files: files.slice(0, 5) },
      });
    }

    // commits are significant on their own
    for (const c of this.commits) {
      moments.push({
        kind: "moment",
        moment_type: "commit",
        at,
        signals: { commit_message: c.message, commit_stats: c.stats, files: files.slice(0, 5) },
      });
    }

    // struggle detection: long focused time on few files — honest build-in-public gold
    const substantialWork = files.some((f) => f.edits >= 10) || files.length >= 3;
    if (activeMinutes >= 90 && substantialWork) {
      moments.push({
        kind: "moment",
        moment_type: "struggle",
        at,
        duration_min: activeMinutes,
        signals: { files: files.slice(0, 5) },
      });
    } else if (activeMinutes >= 20 && substantialWork && moments.length === 0) {
      // plain progress block — only if nothing else emitted (one moment per block max)
      moments.push({
        kind: "moment",
        moment_type: "focus_block",
        at,
        duration_min: activeMinutes,
        signals: { files: files.slice(0, 5) },
      });
    }

    this.commits = [];
    this.notes = [];
    return moments;
  }

  hasPendingSignals(): boolean {
    return this.commits.length > 0 || this.notes.length > 0;
  }
}
