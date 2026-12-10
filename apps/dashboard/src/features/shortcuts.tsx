import { useEffect } from "react";
import type { NavigateFunction } from "react-router-dom";
import { Sheet } from "../components/ui";

// card-level shortcuts (j/k/a/e/r/o) are registered by the queue screen
export interface QueueShortcuts {
  approve: () => void;
  edit: () => void;
  reject: () => void;
  openInX: () => void;
  move: (dir: 1 | -1) => void;
}

// module-level holder — the active screen registers, global listener reads
export const queueShortcuts: { current: QueueShortcuts | null } = { current: null };

export function useGlobalShortcuts(navigate: NavigateFunction, openHelp: () => void) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      // never hijack typing
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) return;
      switch (e.key) {
        case "?":
          openHelp();
          break;
        case "g":
          // simple g then q sequence is overkill for 4 tabs; g = go queue
          navigate("/");
          break;
        case "j":
          queueShortcuts.current?.move(1);
          break;
        case "k":
          queueShortcuts.current?.move(-1);
          break;
        case "a":
          queueShortcuts.current?.approve();
          break;
        case "e":
          queueShortcuts.current?.edit();
          break;
        case "r":
          queueShortcuts.current?.reject();
          break;
        case "o":
          queueShortcuts.current?.openInX();
          break;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, openHelp]);
}

const SHORTCUTS: Array<[string, string]> = [
  ["j / k", "move between cards"],
  ["a", "approve focused card"],
  ["e", "edit focused card"],
  ["r", "reject focused card"],
  ["o", "open in X"],
  ["g", "go to queue"],
  ["?", "this help"],
];

export function ShortcutsHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="keyboard shortcuts">
      <ul className="space-y-1.5 text-sm">
        {SHORTCUTS.map(([key, desc]) => (
          <li key={key} className="flex justify-between">
            <kbd className="px-1.5 py-0.5 rounded bg-hover border border-border text-xs font-mono">{key}</kbd>
            <span className="text-muted">{desc}</span>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
