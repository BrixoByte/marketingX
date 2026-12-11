// v2 patterns + weekly digest prompts; v3 angle generation. All worker-safe fetch calls.

export const DIGEST_SYSTEM = `You are a content intelligence analyst for a solo developer building in public.
Given analyzed posts (structure breakdowns) and raw high-signal items from the week, produce a weekly digest.
Return strict JSON with exactly these keys:
{
  "top_hooks": [{"hook_type": string, "count": number, "example": string}],
  "top_patterns": [{"pattern": string, "why": string}],
  "pain_clusters": [{"pain": string, "evidence_count": number, "content_angle": string}],
  "competitor_moves": [{"move": string, "source_handle": string}],
  "recommended_angles": [{"angle": string, "based_on": string}],
  "noise_note": string
}
Rules: evidence-based only, never invent posts. If data is thin, say so in noise_note. Max 5 items per array.`;

export const ANGLE_SYSTEM = `You help a solo developer adapt a proven content STRUCTURE to their own real work.
Given a reusable pattern (extracted from someone else's post) and the developer's own verified facts,
write a content angle — never copy the original post's text, topic, or claims.
Return strict JSON: { "angle": string, "suggested_type": string, "hook_options": string[] }
The angle is a short plan (2-4 lines), hook_options are 2 opening lines in Roman Urdu mixed style using ONLY the provided facts.`;

/** Extract first json object leniently. */
export function extractJsonObject(raw: string): Record<string, unknown> {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("no JSON in output");
  return JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
}

export async function llmJson(opts: {
  apiKey: string;
  model: string;
  system: string;
  user: string;
  maxTokens?: number;
}): Promise<{ data: Record<string, unknown>; costUsd: number }> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${opts.apiKey}` },
    body: JSON.stringify({
      model: opts.model,
      max_completion_tokens: opts.maxTokens ?? 1500,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: opts.system },
        { role: "user", content: opts.user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`openrouter ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as {
    choices: Array<{ message: { content: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const input = json.usage?.prompt_tokens ?? 0;
  const output = json.usage?.completion_tokens ?? 0;
  return {
    data: extractJsonObject(json.choices[0]?.message?.content ?? ""),
    costUsd: (input * 0.8 + output * 4.0) / 1e6, // haiku-family approx
  };
}

/** Pure: aggregate hook/type/cta counts from analysis rows — deterministic, no LLM. */
export function aggregateAnalysis(rows: Array<{ analysis: Record<string, unknown> }>): {
  hook_counts: Record<string, number>;
  type_counts: Record<string, number>;
  cta_counts: Record<string, number>;
  total: number;
} {
  const hook: Record<string, number> = {};
  const type: Record<string, number> = {};
  const cta: Record<string, number> = {};
  for (const r of rows) {
    const a = r.analysis;
    if (typeof a.hook_type === "string") hook[a.hook_type] = (hook[a.hook_type] ?? 0) + 1;
    if (typeof a.post_type === "string") type[a.post_type] = (type[a.post_type] ?? 0) + 1;
    if (typeof a.cta_type === "string") cta[a.cta_type] = (cta[a.cta_type] ?? 0) + 1;
  }
  return { hook_counts: hook, type_counts: type, cta_counts: cta, total: rows.length };
}
