import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

export interface LlmResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface LlmProvider {
  name: string;
  complete(system: string, user: string, opts?: { maxTokens?: number; json?: boolean }): Promise<LlmResult>;
}

// per-token pricing, USD (input / output per 1M tokens)
const PRICING: Record<string, [number, number]> = {
  haiku: [0.1 / 1e6, 0.5 / 1e6],
  gptmini: [0.25 / 1e6, 2.0 / 1e6],
};

function cost(kind: string, input: number, output: number): number {
  const [pi, po] = PRICING[kind] ?? [0, 0];
  return input * pi + output * po;
}

export function anthropicProvider(apiKey: string, model = "claude-haiku-5-5"): LlmProvider {
  const client = new Anthropic({ apiKey });
  return {
    name: `anthropic/${model}`,
    async complete(system, user, opts) {
      const res = await client.messages.create({
        model,
        max_tokens: opts?.maxTokens ?? 1500,
        system,
        messages: [{ role: "user", content: user }],
      });
      const text = res.content
        .filter((b) => b.type === "text")
        .map((b) => (b.type === "text" ? b.text : ""))
        .join("");
      return {
        text,
        model,
        inputTokens: res.usage.input_tokens,
        outputTokens: res.usage.output_tokens,
        costUsd: cost("haiku", res.usage.input_tokens, res.usage.output_tokens),
      };
    },
  };
}

export function openAiProvider(apiKey: string, model = "gpt-5-mini"): LlmProvider {
  const client = new OpenAI({ apiKey });
  return {
    name: `openai/${model}`,
    async complete(system, user, opts) {
      const res = await client.chat.completions.create({
        model,
        max_completion_tokens: opts?.maxTokens ?? 1500,
        response_format: opts?.json ? { type: "json_object" } : undefined,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      });
      const choice = res.choices[0];
      const input = res.usage?.prompt_tokens ?? 0;
      const output = res.usage?.completion_tokens ?? 0;
      return {
        text: choice.message.content ?? "",
        model,
        inputTokens: input,
        outputTokens: output,
        costUsd: cost("gptmini", input, output),
      };
    },
  };
}

/** Try primary, fall back to secondary on failure */
export function withFallback(primary: LlmProvider, fallback: LlmProvider | null): LlmProvider {
  return {
    name: primary.name,
    async complete(system, user, opts) {
      try {
        return await primary.complete(system, user, opts);
      } catch (e) {
        if (!fallback) throw e;
        console.warn(`primary ${primary.name} failed, using fallback:`, (e as Error).message);
        return fallback.complete(system, user, opts);
      }
    },
  };
}

/** Extract first JSON object from possibly-wrapped LLM output */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) throw new Error("no JSON object in output");
  return JSON.parse(text.slice(start, end + 1));
}
