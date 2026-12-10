import { Understanding, containsBannedPhrase, type DevlogEvent } from "@marketingx/core";
import type { LlmProvider } from "./providers.js";
import { extractJson } from "./providers.js";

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
  "type": "bug_story" | "feature" | "lesson" | "poll" | "demo" | "skip",
  "facts": string[],
  "user_impact": string,
  "uncertainty": string,
  "confidence": number
}

Rules:
- facts must be concrete, verifiable, and only from the input. Never invent numbers.
- skip mundane things: dependency updates, typo fixes, config tweaks with no story.
- bug_story is good when there is struggle + resolution.
- confidence 0..1, be honest.`;

export async function understand(provider: LlmProvider, event: DevlogEvent, runs: PipelineOutput["runs"]) {
  const user = `Event source: ${event.source}\nProject: ${event.project ?? "unknown"}\nPayload:\n${JSON.stringify(event.payload, null, 2)}`;
  const res = await provider.complete(UNDERSTAND_SYSTEM, user, { json: true });
  runs.push({ stage: "understand", model: res.model, input_tokens: res.inputTokens, output_tokens: res.outputTokens, cost_usd: res.costUsd });
  const parsed = Understanding.safeParse(extractJson(res.text));
  return parsed.success ? parsed.data : null;
}

// ---------- Stage 2: draft ----------
const DRAFT_SYSTEM = `You write X (Twitter) posts for a developer's build-in-public account. You only receive verified facts — never invent details.

Write exactly 2 variants of a post as a JSON object:
{"variant1": "...", "variant2": "..."}

Voice rules:
- Sound like a real developer thinking out loud, not a marketer.
- Contractions, lowercase ok, short sentences. No corporate speak.
- NEVER use: "excited to announce", "game changer", "thrilled", "🚀🚀", motivational closing lines.
- No hashtag spam. Zero or one hashtag max.
- variant1: direct narrative of what happened.
- variant2: the lesson or the interesting angle — could end with a genuine question.
- Each variant MUST be under 270 characters (leave room).
- Roman Urdu/Hindi mixed with English is welcome if the facts suggest it, but default to casual English.`;

export async function draft(provider: LlmProvider, u: Understanding, event: DevlogEvent, runs: PipelineOutput["runs"]) {
  const user = `Post type: ${u.type}\nVerified facts:\n${u.facts.map((f) => `- ${f}`).join("\n")}\nContext: ${u.user_impact ?? ""}\nOriginal note: ${event.payload.text ?? ""}`;
  const res = await provider.complete(DRAFT_SYSTEM, user, { json: true });
  runs.push({ stage: "draft", model: res.model, input_tokens: res.inputTokens, output_tokens: res.outputTokens, cost_usd: res.costUsd });
  const obj = extractJson(res.text) as { variant1?: string; variant2?: string };
  return [obj.variant1, obj.variant2].filter((t): t is string => typeof t === "string" && t.length > 10);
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
  event: DevlogEvent
): Promise<PipelineOutput> {
  const runs: PipelineOutput["runs"] = [];

  const u = await understand(understander, event, runs);
  if (!u || !u.postworthy || u.type === "skip" || u.confidence < 0.4) {
    return { understanding: u, drafts: [], runs };
  }

  const variants = await draft(writer, u, event, runs);
  const drafts: PipelineDraft[] = [];
  for (let i = 0; i < variants.length; i++) {
    const text = variants[i];
    const banned = containsBannedPhrase(text);
    const v = await verify(verifier, text, u.facts, runs);
    const chars = text.length;
    let status: PipelineDraft["status"] = "needs_review";
    if (banned || !v.pass) status = "needs_review";
    else if (v.pass && v.risk === "low" && chars <= 270) status = "ready";
    drafts.push({
      text,
      variant: i + 1,
      chars_weighted: chars,
      risk: v.risk,
      status,
    });
  }
  return { understanding: u, drafts, runs };
}
