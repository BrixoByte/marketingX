import OpenAI from "openai";
import { extractJson } from "./providers.js";

export interface ScreenshotQa {
  readable: boolean;
  secrets_visible: boolean;
  notes: string;
  // rich analysis (spec: gallery/asset intelligence)
  asset_type?: "ui" | "terminal" | "error" | "graph" | "code" | "document" | "other";
  summary?: string;
  visible_text?: string;
  readability_score?: number;
  post_relevance?: number;
}

/**
 * Vision QA for screenshots: checks readability + visible secrets before a
 * screenshot may be attached to a post. Uses an OpenRouter vision-capable model.
 * Cost is approximate (image tokens vary by size).
 */
export async function qaScreenshot(
  apiKey: string,
  model: string,
  imageBase64: string,
  mimeType: string
): Promise<{ qa: ScreenshotQa | null; costUsd: number; raw: string }> {
  const client = new OpenAI({ apiKey, baseURL: "https://openrouter.ai/api/v1" });
  const res = await client.chat.completions.create({
    model,
    max_completion_tokens: 300,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "You analyze screenshots for a build-in-public posting tool. Respond with JSON only: " +
          '{"readable": boolean, "secrets_visible": boolean, "notes": string, ' +
          '"asset_type": "ui"|"terminal"|"error"|"graph"|"code"|"document"|"other", ' +
          '"summary": string, "visible_text": string, "readability_score": number, "post_relevance": number}. ' +
          "readable = text in the screenshot is legible at a glance. " +
          "secrets_visible = any API keys, tokens, passwords, .env contents, private emails or internal hostnames are visible. " +
          "summary = one sentence of what the screenshot shows. " +
          "visible_text = the most important readable text, truncated. " +
          "readability_score 0..1, post_relevance 0..1 = how useful as visual proof in a dev post.",
      },
      {
        role: "user",
        content: [
          { type: "text", text: "QA this screenshot." },
          { type: "image_url", image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
        ],
      },
    ],
  });
  const raw = res.choices[0]?.message?.content ?? "";
  const input = res.usage?.prompt_tokens ?? 0;
  const output = res.usage?.completion_tokens ?? 0;
  const costUsd = input * (0.8 / 1e6) + output * (4.0 / 1e6); // haiku-ish rates
  let qa: ScreenshotQa | null = null;
  try {
    const parsed = extractJson(raw) as Partial<ScreenshotQa>;
    if (typeof parsed?.readable === "boolean" && typeof parsed?.secrets_visible === "boolean") {
      qa = {
        readable: parsed.readable,
        secrets_visible: parsed.secrets_visible,
        notes: String(parsed.notes ?? ""),
        asset_type: parsed.asset_type,
        summary: typeof parsed.summary === "string" ? parsed.summary.slice(0, 300) : undefined,
        visible_text: typeof parsed.visible_text === "string" ? parsed.visible_text.slice(0, 500) : undefined,
        readability_score: typeof parsed.readability_score === "number" ? parsed.readability_score : undefined,
        post_relevance: typeof parsed.post_relevance === "number" ? parsed.post_relevance : undefined,
      };
    }
  } catch {
    qa = null;
  }
  return { qa, costUsd, raw };
}
