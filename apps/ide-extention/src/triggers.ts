// v9e automatic screenshot triggers — deterministic detectors over existing signals.
// quality rules: capture 1-2s after the trigger (terminal/ui settles), per-trigger
// cooldowns, a daily candidate budget, and visual-hash dedupe. no continuous
// recording, no timed screenshots, no random intervals — transitions only.

export type TriggerType = "success_result" | "bug_context" | "resolution" | "complex_struggle" | "visual_progress";

export type TriggerEvent = {
  trigger: TriggerType;
  detail: string;
};

// per-trigger cooldowns — a burst of the same signal must not become a burst of shots
const COOLDOWNS_MS: Record<TriggerType, number> = {
  success_result: 30 * 60_000,
  bug_context: 15 * 60_000,
  resolution: 15 * 60_000,
  complex_struggle: 60 * 60_000,
  visual_progress: 30 * 60_000,
};

const DAILY_BUDGET = 12;

/** hamming distance between two hex perceptual hashes (64 bits each). */
export function hashDistance(a: string, b: string): number {
  if (!a || !b || a.length !== b.length) return 64;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    const x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    dist += x.toString(2).split("1").length - 1 > 0 ? x.toString(2).split("0").join("").length : 0;
  }
  return dist;
}

/** count differing bits — simpler correct implementation. */
export function bitDistance(a: string, b: string): number {
  if (!a || !b || a.length !== b.length) return 64;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

/**
 * budget + cooldown gatekeeper. pure state machine — testable without vscode.
 */
export class TriggerBudget {
  private lastFired = new Map<TriggerType, number>();
  private dayStart = new Date().toDateString();
  private dayCount = 0;
  private lastHash = "";

  private rollover() {
    const today = new Date().toDateString();
    if (today !== this.dayStart) {
      this.dayStart = today;
      this.dayCount = 0;
    }
  }

  /** null = allowed; otherwise the reason it was skipped. */
  check(trigger: TriggerType): string | null {
    this.rollover();
    if (this.dayCount >= DAILY_BUDGET) return "daily candidate budget exhausted";
    const last = this.lastFired.get(trigger) ?? 0;
    if (Date.now() - last < COOLDOWNS_MS[trigger]) return `${trigger} cooldown`;
    return null;
  }

  /** visual dedupe — nearly identical consecutive shots are noise. call after capture. */
  isVisualDupe(hash: string): boolean {
    if (!hash || !this.lastHash) return false;
    return bitDistance(hash, this.lastHash) < 6;
  }

  recordFired(trigger: TriggerType, hash: string) {
    this.rollover();
    this.lastFired.set(trigger, Date.now());
    this.dayCount++;
    if (hash) this.lastHash = hash;
  }

  get todayCount(): number {
    this.rollover();
    return this.dayCount;
  }
}

/**
 * signal classifiers — pure functions over watcher outputs.
 * the wiring in extension.ts feeds watcher events here.
 */
export function classifyTaskRun(kind: string, name: string, success: boolean, recentFailSameTask: boolean): TriggerEvent | null {
  if (kind === "test" && success && recentFailSameTask) {
    return { trigger: "success_result", detail: "tests red-to-green" };
  }
  if ((kind === "build" || kind === "deploy") && success) {
    return { trigger: "success_result", detail: `${kind} success` };
  }
  if (kind === "test" && !success) {
    return { trigger: "bug_context", detail: "tests failing" };
  }
  return null;
}

export function classifyErrorTransition(type: string, count: number): TriggerEvent | null {
  if (type === "errors_spike" && count >= 3) return { trigger: "bug_context", detail: `${count} errors appeared` };
  if (type === "errors_cleared" && count >= 3) return { trigger: "resolution", detail: "errors cleared" };
  return null;
}

export function classifyTaskStart(name: string): TriggerEvent | null {
  const lower = name.toLowerCase();
  if (/dev|serve|start|preview|watch/.test(lower)) {
    return { trigger: "visual_progress", detail: "preview/server starting" };
  }
  return null;
}
