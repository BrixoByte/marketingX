import OpenAI from "openai";
import type { LlmProvider, LlmResult } from "./providers.js";

/**
 * OpenRouter: one key, all models (Claude, GPT, etc).
 * OpenAI-compatible API. Model ids like "anthropic/claude-haiku-4.5", "openai/gpt-5-mini".
 * Pricing is fetched per-model; we use approximate per-family rates for cost tracking.
 */

// approximate pricing per 1M tokens [input, output] by model id substring
const PRICING: Array<[string, number, number]> = [
  ["claude-haiku", 0.8, 4.0],
  ["claude-sonnet", 3.0, 15.0],
  ["gpt-5-mini", 0.25, 2.0],
  ["gpt-5", 1.25, 10.0],
  ["deepseek", 0.14, 0.28],
];

function costPerToken(model: string): [number, number] {
  const lower = model.toLowerCase();
  for (const [key, pi, po] of PRICING) {
    if (lower.includes(key)) return [pi / 1e6, po / 1e6];
  }
  return [1.0 / 1e6, 1.0 / 1e6]; // unknown: assume mid-range so cost tracking errs high
}

export function openRouterProvider(apiKey: string, model: string): LlmProvider {
  const client = new OpenAI({
    apiKey,
    baseURL: "https://openrouter.ai/api/v1",
  });
  return {
    name: `openrouter/${model}`,
    async complete(system, user, opts): Promise<LlmResult> {
      const res = await client.chat.completions.create({
        model,
        max_completion_tokens: opts?.maxTokens ?? 1500,
        response_format: opts?.json ? { type: "json_object" } : undefined,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      });
      const input = res.usage?.prompt_tokens ?? 0;
      const output = res.usage?.completion_tokens ?? 0;
      const [pi, po] = costPerToken(model);
      return {
        text: res.choices[0]?.message?.content ?? "",
        model,
        inputTokens: input,
        outputTokens: output,
        costUsd: input * pi + output * po,
      };
    },
  };
}
