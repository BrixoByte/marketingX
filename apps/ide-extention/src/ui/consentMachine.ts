// consent state machine — pure, unit-testable.
// tracking is ON only in exactly one state: "tracked" (and not paused).

import type { PermissionState } from "./protocol";

export type ConsentEvent =
  | { type: "track" }
  | { type: "never" }
  | { type: "notnow" }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "reset" }; // user explicitly changes permission again

export function transition(state: PermissionState, event: ConsentEvent): PermissionState {
  switch (event.type) {
    case "track":
      return "tracked"; // explicit consent — from any state
    case "never":
      return "never"; // permanent ignore — from any state
    case "notnow":
      return state === "unknown" ? "unknown" : state; // defer — nothing changes
    case "pause":
      return state === "tracked" ? "paused" : state;
    case "resume":
      return state === "paused" ? "tracked" : state;
    case "reset":
      return "unknown";
  }
}

/** the single source of truth: is anything allowed to be captured right now? */
export function isCaptureAllowed(state: PermissionState, paused: boolean): boolean {
  return state === "tracked" && !paused;
}
