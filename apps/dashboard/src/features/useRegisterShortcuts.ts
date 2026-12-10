import { useEffect } from "react";
import { queueShortcuts, type QueueShortcuts } from "./shortcuts";

// the queue screen registers its handlers so global keys can drive cards
export function useQueueShortcutRegistration(shortcuts: QueueShortcuts) {
  useEffect(() => {
    queueShortcuts.current = shortcuts;
    return () => {
      queueShortcuts.current = null;
    };
  }, [shortcuts]);
}
