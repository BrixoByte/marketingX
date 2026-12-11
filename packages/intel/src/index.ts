// Radar intel — manual swipe file first, read-only providers later.
// Boundary: inspiration/structure analysis only, never verbatim copying into drafts.

export interface IntelProvider {
  name: string;
  readonly: true;
  fetch(query: IntelQuery): Promise<RawIntelItem[]>;
}

export interface IntelQuery {
  kind: "account" | "search";
  value: string;
  since?: string;
  limit?: number;
}

export interface RawIntelItem {
  externalId: string;
  authorHandle: string;
  url: string;
  text: string;
  postedAt?: string;
  metrics?: { likes?: number; reposts?: number; replies?: number; views?: number };
}

/** v0: user pastes a post URL or raw text. No network — extraction only. */
export function parseManualImport(input: { url?: string; text: string }): {
  text: string;
  url: string | null;
  authorHandle: string | null;
} {
  let authorHandle: string | null = null;
  let url: string | null = null;
  if (input.url) {
    url = input.url.trim();
    const m = url.match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})\/status\//);
    if (m) authorHandle = m[1];
  }
  return { text: input.text.trim(), url, authorHandle };
}

export const SWIPE_ANALYSIS_SYSTEM = `You analyze social posts for content-structure intelligence.
Extract ONLY observable structure. Never suggest copying the text verbatim.
Return strict JSON with exactly these keys:
{
  "topic": string,                      // what the post is about, one line
  "post_type": "progress"|"bug_story"|"feature_shipped"|"lesson"|"decision"|"demo"|"failure"|"milestone"|"question_poll"|"before_after"|"resource_drop"|"other",
  "hook_type": "curiosity"|"number"|"contrarian"|"pain"|"result"|"question"|"none",
  "hook_text": string,                  // the actual opening line
  "cta_type": "link"|"reply"|"follow"|"repost"|"none",
  "proof_type": "screenshot"|"metric"|"demo"|"story"|"none",
  "structure": string[],                // ordered beats, e.g. ["hook","problem","what i tried","fix","result","cta"]
  "why_it_works": string,               // 1-2 sentences, structural reasons only
  "reusable_pattern": string            // the abstract pattern one could apply to DIFFERENT content
}`;

export interface SwipeAnalysis {
  topic: string;
  post_type: string;
  hook_type: string;
  hook_text: string;
  cta_type: string;
  proof_type: string;
  structure: string[];
  why_it_works: string;
  reusable_pattern: string;
}

const ANALYSIS_KEYS: Array<keyof SwipeAnalysis> = [
  "topic", "post_type", "hook_type", "hook_text", "cta_type",
  "proof_type", "structure", "why_it_works", "reusable_pattern",
];

export function parseSwipeAnalysis(raw: string): SwipeAnalysis {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("no JSON in analysis output");
  const obj = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  for (const key of ANALYSIS_KEYS) {
    if (!(key in obj)) throw new Error(`analysis missing key: ${key}`);
  }
  if (!Array.isArray(obj.structure)) throw new Error("structure must be an array");
  return obj as unknown as SwipeAnalysis;
}

/** Fetch-based OpenRouter call — no sdk dependency, worker-safe. */
export async function analyzeWithOpenRouter(opts: {
  apiKey: string;
  model: string;
  postText: string;
}): Promise<{ analysis: SwipeAnalysis; costUsd: number; model: string }> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${opts.apiKey}`,
    },
    body: JSON.stringify({
      model: opts.model,
      max_completion_tokens: 1200,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SWIPE_ANALYSIS_SYSTEM },
        { role: "user", content: `Analyze this post:\n\n${opts.postText}` },
      ],
    }),
  });
  if (!res.ok) throw new Error(`openrouter ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as {
    choices: Array<{ message: { content: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = data.choices[0]?.message?.content ?? "";
  const analysis = parseSwipeAnalysis(text);
  const input = data.usage?.prompt_tokens ?? 0;
  const output = data.usage?.completion_tokens ?? 0;
  // cheap-model approx (gpt-5-mini family): $0.25/$2.0 per 1M
  const costUsd = (input * 0.25 + output * 2.0) / 1e6;
  return { analysis, costUsd, model: opts.model };
}

export * from "./ingest.js";
export * from "./digest.js";
