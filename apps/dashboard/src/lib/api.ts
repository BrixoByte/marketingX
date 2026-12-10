import { z } from "zod";
import { supabase } from "./supabase";

// ---------- types matching API contract ----------
export const EventInfoSchema = z.object({
  source: z.string(),
  payload: z.record(z.unknown()),
  project: z.string().nullable().optional(),
  created_at: z.string().optional(),
});

export const CandidateSchema = z.object({
  id: z.string().optional(),
  type: z.string(),
  facts: z.array(z.string()).default([]),
  confidence: z.number().default(0),
  status: z.string().optional(),
  created_at: z.string().optional(),
  events: EventInfoSchema.nullish(),
});
export type Candidate = z.infer<typeof CandidateSchema>;

export const DraftSchema = z.object({
  id: z.string(),
  candidate_id: z.string(),
  text: z.string(),
  variant: z.number(),
  chars_weighted: z.number(),
  risk: z.enum(["low", "medium", "high"]),
  quality: z.number().nullish(),
  status: z.string(),
  created_at: z.string(),
  post_candidates: CandidateSchema.nullish(),
});
export type Draft = z.infer<typeof DraftSchema>;

export const PostSchema = z.object({
  id: z.string(),
  draft_id: z.string(),
  intent_url: z.string(),
  scheduled_for: z.string().nullable(),
  x_post_url: z.string().nullable(),
  status: z.string(),
  updated_at: z.string(),
  drafts: z.object({ text: z.string(), variant: z.number(), risk: z.string() }).nullish(),
});
export type Post = z.infer<typeof PostSchema>;

export const ModelRunSchema = z.object({
  id: z.string(),
  stage: z.string(),
  model: z.string(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  cost_usd: z.number(),
  created_at: z.string(),
});
export type ModelRun = z.infer<typeof ModelRunSchema>;

export const DailyCapSchema = z.object({
  originals_today: z.number(),
  max: z.number(),
});
export type DailyCap = z.infer<typeof DailyCapSchema>;

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "";

async function req<T>(path: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  // attach user JWT when logged in — server may enforce later
  const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
  const token = data.session?.access_token;
  if (token) headers.authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, { ...init, headers: { ...headers, ...init?.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(typeof body.error === "string" ? body.error : res.statusText, res.status);
  }
  return schema.parse(body);
}

const wrap = <T>(key: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>) =>
  z
    .object({})
    .passthrough()
    .transform((obj) => schema.parse((obj as Record<string, unknown>)[key])) as unknown as z.ZodType<T, z.ZodTypeDef, unknown>;

export const api = {
  drafts: (status?: string) =>
    req(`/api/drafts${status ? `?status=${status}` : ""}`, wrap("drafts", z.array(DraftSchema))),
  draft: (id: string) => req(`/api/drafts/${id}`, wrap("draft", DraftSchema)),
  updateDraft: (id: string, body: { text?: string }) =>
    req(`/api/drafts/${id}`, z.object({ ok: z.boolean() }), { method: "PATCH", body: JSON.stringify(body) }),
  approve: (id: string) =>
    req(`/api/drafts/${id}/approve`, z.object({ ok: z.boolean(), status: z.string() }), { method: "POST", body: "{}" }),
  reject: (id: string, note?: string) =>
    req(`/api/drafts/${id}/reject`, z.object({ ok: z.boolean(), status: z.string() }), {
      method: "POST",
      body: JSON.stringify({ note }),
    }),
  intent: (id: string, hashtags?: string[]) =>
    req(`/api/drafts/${id}/intent`, z.object({ intent_url: z.string(), post_id: z.string() }), {
      method: "POST",
      body: JSON.stringify({ hashtags }),
    }),
  mark: (id: string, body: { status: string; scheduled_for?: string; x_post_url?: string }) =>
    req(`/api/drafts/${id}/mark`, z.object({ ok: z.boolean() }), { method: "POST", body: JSON.stringify(body) }),
  feedback: (id: string, action: string, note?: string) =>
    req(`/api/drafts/${id}/feedback`, z.object({ ok: z.boolean() }), {
      method: "POST",
      body: JSON.stringify({ action, note }),
    }),
  candidates: () => req("/api/candidates", wrap("candidates", z.array(CandidateSchema))),
  dismissCandidate: (id: string) =>
    req(`/api/candidates/${id}/dismiss`, z.object({ ok: z.boolean() }), { method: "POST", body: "{}" }),
  posts: (status?: string) => req(`/api/posts${status ? `?status=${status}` : ""}`, wrap("posts", z.array(PostSchema))),
  costs: () => req("/api/costs", wrap("runs", z.array(ModelRunSchema))),
  dailyCap: () => req("/api/daily-cap", DailyCapSchema),
  assetUrl: (id: string) => req(`/api/assets/${id}/url`, z.object({ url: z.string() })),
};
