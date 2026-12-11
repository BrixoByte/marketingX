import { readFileSync, existsSync } from "node:fs";

/**
 * Voice profile: the author's real past posts, used as style examples.
 * Lives in voice-profile.md at the project root — one post per line, or separated by blank lines.
 * Empty/missing file = no examples injected (pipeline still works).
 */
export function loadVoiceProfile(path = "voice-profile.md"): string[] {
  if (!existsSync(path)) return [];
  const raw = readFileSync(path, "utf8");
  return raw
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter((b) => b.length > 20 && !b.startsWith("#"));
}

/** build the voice section of the draft prompt */
export function voicePromptSection(examples: string[], editedDrafts: string[] = []): string {
  const parts: string[] = [];
  if (examples.length > 0) {
    parts.push(
      "Here are real posts written by the author — match this voice exactly (sentence length, tone, quirks, language mix):\n" +
        examples.slice(0, 12).map((e, i) => `--- example ${i + 1} ---\n${e}`).join("\n")
    );
  }
  if (editedDrafts.length > 0) {
    parts.push(
      "The author recently edited AI drafts into these final versions — these show how they fix your writing. Prefer these patterns:\n" +
        editedDrafts.slice(0, 4).map((e, i) => `--- edited ${i + 1} ---\n${e}`).join("\n")
    );
  }
  return parts.length ? "\n\n" + parts.join("\n\n") : "";
}
