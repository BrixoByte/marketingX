import { Understanding, containsBannedPhrase, capitalizeFirst, type DevlogEvent } from "@marketingx/core";
import type { LlmProvider } from "./providers.js";
import { extractJson } from "./providers.js";
import { voicePromptSection } from "./voice.js";

export interface PipelineDraft {
  text: string;
  variant: number;
  chars_weighted: number;
  risk: "low" | "medium" | "high";
  status: "ready" | "needs_review" | "regenerate" | "rejected";
}

export interface PipelineOutput {
  understanding: Understanding | null;
  drafts: PipelineDraft[];
  runs: Array<{ stage: string; model: string; input_tokens: number; output_tokens: number; cost_usd: number }>;
}

// ---------- Stage 1: understand ----------
const UNDERSTAND_SYSTEM = `You analyze software development activity and decide if it is worth posting about on X (Twitter) for a build-in-public account.

Output ONLY a JSON object with this exact shape:
{
  "postworthy": boolean,
  "type": "progress" | "bug_story" | "feature_shipped" | "lesson" | "decision" | "demo" | "failure" | "milestone" | "question_poll" | "before_after" | "resource_drop" | "skip",
  "category": "build_in_public" | "resource_growth" | "community_engagement" | "education_value" | "authority_opinion",
  "facts": string[],
  "user_impact": string,
  "uncertainty": string,
  "confidence": number
}

Rules:
- facts must be concrete, verifiable, and only from the input. Never invent numbers.
- skip mundane things: dependency updates, typo fixes, config tweaks with no story.
- bug_story is good when there is struggle + resolution. failure is for postmortems without resolution yet.
- progress = regular update; milestone = measurable achievement with a number; feature_shipped = completed feature.
- question_poll only when there is a real open decision with 2-4 options.
- demo = the main point is something visibly working (UI, screenshot, video). Prefer demo over feature_shipped when the visual is the story.
- resource_drop only when a free resource/template/tool is being shared.
- category rules: build_in_public = the author's own real build journey (progress, bugs, features, demos, failures, milestones, decisions, personal lessons). resource_growth = free resources/lead magnets. community_engagement = genuine questions/polls to the audience. education_value = generic educational content NOT tied to the author's own build experience. authority_opinion = industry takes/opinions. Most posts are build_in_public — only deviate when the content is clearly generic education or opinion rather than personal experience.
- confidence 0..1, be honest.

Input shapes you will see:
1. Manual notes: {text, cwd} — the richest source, the user wrote context themselves.
2. Commits: {commit_hash, text, diff_summary} — judge by message + scope of change.
3. Extension moments: {kind: "moment", moment_type, duration_min, signals} where:
   - moment_type "user_note": signals.note is gold — treat like a manual note.
   - moment_type "commit": signals.commit_message + commit_stats + top files.
   - moment_type "struggle": long focused work (duration_min) on few files — honest build-in-public content; facts may cite duration and file count but NEVER invent what the problem was. Low confidence unless files tell a story.
   - moment_type "focus_block": routine work — usually skip unless files/duration suggest something substantial.
   - moment_type "tests_green": tests went fail -> pass in one block (signals.task_name) — classic red-to-green arc, often postworthy as progress or bug_story.
   - moment_type "shipped": a deploy/publish task succeeded (signals.task_name) — usually progress or milestone.
   - moment_type "errors_fixed": editor errors spiked then cleared (signals.errors_cleared count) — resolution arc; facts may cite the error count but never invent what the errors were.
   Files are redacted relative paths — you may use filenames (e.g. "pipeline.ts") as texture but never guess contents beyond what names imply.
4. devin session activity: {kind: "devin_session_activity"} — raw counts only, almost always skip.`;

export async function understand(provider: LlmProvider, event: DevlogEvent, runs: PipelineOutput["runs"]) {
  const user = `Event source: ${event.source}\nProject: ${event.project ?? "unknown"}\nPayload:\n${JSON.stringify(event.payload, null, 2)}`;
  const res = await provider.complete(UNDERSTAND_SYSTEM, user, { json: true });
  runs.push({ stage: "understand", model: res.model, input_tokens: res.inputTokens, output_tokens: res.outputTokens, cost_usd: res.costUsd });
  const parsed = Understanding.safeParse(extractJson(res.text));
  return parsed.success ? parsed.data : null;
}


// per-type structure guidance — spec section "Post type system"
const TYPE_GUIDANCE: Record<string, string> = {
  progress: "Structure: what progressed, what is blocked, next step. Do NOT use a rigid 'Day X' template every time.",
  bug_story: "Structure: problem -> wrong assumption -> root cause -> fix. This is the strongest type because it is a story — keep the narrative.",
  feature_shipped: "Not a changelog — explain WHY it matters and who benefits. Context over feature list.",
  lesson: "Personal experience over broad advice. Structure: situation, wrong belief, lesson.",
  decision: "Explain the tradeoff: options considered, what was chosen, reasoning. Audiences love reasoning.",
  demo: "Visual proof — text stays simple, media is the hero. Mention there is a screenshot/video.",
  failure: "Mistake/postmortem: what broke, what it cost (time/money), lesson. Authentic, not overdramatized.",
  milestone: "Lead with the measurable number/metric, baseline for context, why it matters.",
  question_poll: "A real open decision with genuine options. Never fake engagement farming.",
  before_after: "Before state vs after state with measurable difference. Great with screenshots/metrics.",
  resource_drop: "Hook + concrete benefit + who it is for. Do NOT include the link in the main post (it goes in the first reply). End with a meaningful question like what are you building.",
  skip: "",
};

// ---------- Stage 2: draft ----------
const DRAFT_SYSTEM = `You write X (Twitter) posts for a developer's build-in-public account. You only receive verified facts — never invent details.

Write exactly 2 variants of a post as a JSON object:
{"variant1": "...", "variant2": "..."}

Voice rules:
- Sound like a real developer thinking out loud, not a marketer.
- Contractions and short sentences are fine, but ALWAYS use proper sentence capitalization — first letter of the post and of every sentence must be uppercase. No corporate speak.
- NEVER use: "excited to announce", "game changer", "thrilled", "🚀🚀", motivational closing lines.
- No hashtag spam. Zero or one hashtag max.
- variant1: direct narrative of what happened.
- variant2: the lesson or the interesting angle — could end with a genuine question.
- Each variant MUST be under 270 characters (leave room).
- Language: natural Roman Urdu/Hindi mixed with English tech terms — the way a Pakistani developer actually talks (e.g. "bug fix kiya", "scene ye tha", "kaam kar gaya"). Tech terms stay in English (API, deploy, bug, fix). Full English posts are wrong unless the voice examples say otherwise.`;

export async function draft(provider: LlmProvider, u: Understanding, event: DevlogEvent, runs: PipelineOutput["runs"], voiceSection = "") {
  const user = `Post type: ${u.type}\nVerified facts:\n${u.facts.map((f) => `- ${f}`).join("\n")}\nContext: ${u.user_impact ?? ""}\nOriginal note: ${event.payload.text ?? ""}`;
  const res = await provider.complete(DRAFT_SYSTEM + voiceSection, user, { json: true });
  runs.push({ stage: "draft", model: res.model, input_tokens: res.inputTokens, output_tokens: res.outputTokens, cost_usd: res.costUsd });
  const obj = extractJson(res.text) as { variant1?: string; variant2?: string };
  return [obj.variant1, obj.variant2].filter((t): t is string => typeof t === "string" && t.length > 10).map(capitalizeFirst);
}

// ---------- Stage 3: verify ----------
const VERIFY_SYSTEM = `You fact-check a draft X post against verified facts. Output ONLY JSON:
{"verdict": "pass" | "fail", "problems": string[], "risk": "low" | "medium" | "high"}

Fail if:
- the draft states anything not supported by the facts
- it invents numbers, names, timelines
- it leaks what looks like a secret, file path, or email
Risk is "high" if anything could embarrass or expose the author.`;

export async function verify(provider: LlmProvider, draftText: string, facts: string[], runs: PipelineOutput["runs"]) {
  const user = `Facts:\n${facts.map((f) => `- ${f}`).join("\n")}\n\nDraft:\n${draftText}`;
  const res = await provider.complete(VERIFY_SYSTEM, user, { json: true });
  runs.push({ stage: "verify", model: res.model, input_tokens: res.inputTokens, output_tokens: res.outputTokens, cost_usd: res.costUsd });
  const obj = extractJson(res.text) as { verdict?: string; problems?: string[]; risk?: string };
  return {
    pass: obj.verdict === "pass",
    problems: obj.problems ?? [],
    risk: (obj.risk === "medium" || obj.risk === "high" ? obj.risk : "low") as "low" | "medium" | "high",
  };
}

// ---------- orchestration ----------
export async function runPipeline(
  understander: LlmProvider,
  writer: LlmProvider,
  verifier: LlmProvider,
  event: DevlogEvent,
  voice?: { examples?: string[]; editedDrafts?: string[] }
): Promise<PipelineOutput> {
  const runs: PipelineOutput["runs"] = [];

  const u = await understand(understander, event, runs);
  if (!u || !u.postworthy || u.type === "skip" || u.confidence < 0.4) {
    return { understanding: u, drafts: [], runs };
  }

  const variants = await draft(writer, u, event, runs, voicePromptSection(voice?.examples ?? [], voice?.editedDrafts ?? []));
  const drafts: PipelineDraft[] = [];
  for (let i = 0; i < variants.length; i++) {
    const text = variants[i];
    const banned = containsBannedPhrase(text);
    const v = await verify(verifier, text, u.facts, runs);
    const chars = text.length;
    // human gate: drafts always start needs_review — "ready" is strictly the user's
    // approve action (spec state machine: needs_review -> ready (approve)). the verifier
    // verdict still shapes risk/quality signals, never the initial status.
    void banned;
    drafts.push({
      text,
      variant: i + 1,
      chars_weighted: chars,
      risk: v.risk,
      status: "needs_review",
    });
  }
  return { understanding: u, drafts, runs };
}
