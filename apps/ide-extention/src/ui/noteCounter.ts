// note character counter — pure, unit-testable. 280 chars like an X post.

export const NOTE_MAX = 280;

export type NoteCount = {
  used: number;
  remaining: number;
  valid: boolean;
  state: "empty" | "ok" | "warning" | "over";
};

export function countNote(text: string): NoteCount {
  const used = [...text].length; // codepoints, not utf16 units
  const remaining = NOTE_MAX - used;
  const trimmedEmpty = text.trim().length === 0;
  let state: NoteCount["state"] = "ok";
  if (remaining < 0) state = "over";
  else if (trimmedEmpty) state = "empty";
  else if (remaining <= 20) state = "warning";
  return { used, remaining, valid: state === "ok" || state === "warning", state };
}
