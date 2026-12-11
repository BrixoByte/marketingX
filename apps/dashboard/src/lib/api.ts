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
  category: z.string().nullish(),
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
  category: z.string().nullish(),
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
  category: z.string().nullish(),
  format: z.string().nullish(),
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
  bip_today: z.number().optional(),
  total_originals_today: z.number().optional(),
  per_category: z.record(z.number()).optional(),
  warnings: z.array(z.string()).optional(),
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

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "https://marketingx-api.mentariq-app.workers.dev";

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
  extensionStatus: () =>
    req(
      "/api/extension-status",
      z.object({
        projects: z.array(
          z.object({
            project: z.string(),
            status: z.string(),
            last_event_at: z.string().nullable(),
          })
        ),
      })
    ),
  assetUrl: (id: string) => req(`/api/assets/${id}/url`, z.object({ url: z.string() })),
  reviewAsset: (id: string, action: "approve" | "reject") =>
    req(`/api/assets/${id}/review`, z.object({ ok: z.boolean() }), { method: "POST", body: JSON.stringify({ action, source: "dashboard" }) }),
  undoRejectAsset: (id: string) =>
    req(`/api/assets/${id}/undo-reject`, z.object({ ok: z.boolean() }), { method: "POST", body: "{}" }),
  addMetrics: (postId: string, metrics: Record<string, number>) =>
    req(`/api/posts/${postId}/metrics`, z.object({ ok: z.boolean() }), {
      method: "POST",
      body: JSON.stringify(metrics),
    }),
  metrics: () =>
    req(
      "/api/metrics",
      z.object({
        metrics: z.array(
          z.object({
            id: z.string(),
            post_id: z.string(),
            captured_at: z.string(),
            source: z.string(),
            impressions: z.number().nullable(),
            likes: z.number().nullable(),
            replies: z.number().nullable(),
            reposts: z.number().nullable(),
            quotes: z.number().nullable(),
            bookmarks: z.number().nullable(),
            profile_clicks: z.number().nullable(),
            url_clicks: z.number().nullable(),
            follows: z.number().nullable(),
            posts: z.object({
              x_post_url: z.string().nullable(),
              status: z.string(),
              drafts: z.object({ text: z.string(), variant: z.number(), post_candidates: z.object({ type: z.string() }).nullish() }).nullish(),
            }).nullish(),
          })
        ),
      })
    ),
  ideas: () => req("/api/ideas", z.object({ ideas: z.array(z.object({
    id: z.string(), kind: z.string(), title: z.string(), detail: z.string().nullable(),
    status: z.string(), created_at: z.string(),
  })) })),
  addIdea: (kind: string, title: string, detail?: string) =>
    req("/api/ideas", z.object({ ok: z.boolean() }), { method: "POST", body: JSON.stringify({ kind, title, detail }) }),
  updateIdea: (id: string, patch: Record<string, unknown>) =>
    req(`/api/ideas/${id}`, z.object({ ok: z.boolean() }), { method: "PATCH", body: JSON.stringify(patch) }),
  swipe: () => req("/api/swipe", z.object({ items: z.array(z.object({
    id: z.string(), url: z.string().nullable(), text: z.string(),
    author_handle: z.string().nullable(), tags: z.array(z.string()).default([]),
    notes: z.string().nullable(), status: z.string(), created_at: z.string(),
    analysis: z.unknown().nullable(),
  })) })),
  addSwipe: (body: { url?: string; text: string; tags?: string[]; notes?: string }) =>
    req("/api/swipe", z.object({ ok: z.boolean() }), { method: "POST", body: JSON.stringify(body) }),
  updateSwipe: (id: string, patch: Record<string, unknown>) =>
    req(`/api/swipe/${id}`, z.object({ ok: z.boolean() }), { method: "PATCH", body: JSON.stringify(patch) }),
  analyzeSwipe: (id: string) =>
    req(`/api/swipe/${id}/analyze`, z.object({ ok: z.boolean(), cost_usd: z.number().optional() }), { method: "POST" }),
  createAngle: (id: string, facts: string) =>
    req(`/api/swipe/${id}/angle`, z.object({ ok: z.boolean(), angle: z.unknown().optional(), cost_usd: z.number().optional() }), {
      method: "POST", body: JSON.stringify({ facts }),
    }),
  radarSources: () => req("/api/radar/sources", z.object({ sources: z.array(z.object({
    id: z.string(), kind: z.string(), handle: z.string().nullable(), query: z.string().nullable(),
    label: z.string().nullable(), active: z.boolean(),
  })) })),
  addRadarSource: (body: { kind: string; handle?: string; query?: string; label?: string }) =>
    req("/api/radar/sources", z.object({ ok: z.boolean() }), { method: "POST", body: JSON.stringify(body) }),
  updateRadarSource: (id: string, patch: Record<string, unknown>) =>
    req(`/api/radar/sources/${id}`, z.object({ ok: z.boolean() }), { method: "PATCH", body: JSON.stringify(patch) }),
  deleteRadarSource: (id: string) =>
    req(`/api/radar/sources/${id}`, z.object({ ok: z.boolean() }), { method: "DELETE" }),
  radarFeed: (status = "new") =>
    req(`/api/radar/feed?status=${status}`, z.object({ items: z.array(z.object({
      id: z.string(), author_handle: z.string(), url: z.string(), text: z.string(),
      posted_at: z.string().nullable(), status: z.string(),
      metrics: z.record(z.unknown()).default({}),
    })) })),
  radarItemAction: (id: string, action: string) =>
    req(`/api/radar/items/${id}/action`, z.object({ ok: z.boolean() }), { method: "POST", body: JSON.stringify({ action }) }),
  radarFetch: () =>
    req("/api/radar/fetch", z.object({ ok: z.boolean() }).passthrough(), { method: "POST" }),
  radarFetchRuns: () =>
    req("/api/radar/fetch-runs", z.object({ runs: z.array(z.object({
      started_at: z.string(), items_fetched: z.number(), cost_usd: z.union([z.number(), z.string()]), status: z.string(),
    })) })),
  radarPatterns: () =>
    req("/api/radar/patterns", z.object({ stats: z.unknown(), latest_digest: z.unknown().nullable() })),
  radarDigest: () =>
    req("/api/radar/digest", z.object({ ok: z.boolean() }), { method: "POST" }),
  snapshotMetrics: () =>
    req("/api/metrics/snapshot", z.object({ ok: z.boolean(), snapshotted: z.number().optional(), cost_usd: z.number().optional() }).passthrough(), { method: "POST" }),
  experiments: () =>
    req("/api/experiments", z.object({ experiments: z.unknown().nullable(), posts_analyzed: z.number().optional() })),
  policyAlerts: () =>
    req("/api/policy/alerts", z.object({ alerts: z.array(z.object({
      id: z.string(), url: z.string(), summary: z.record(z.unknown()), reviewed: z.boolean(), created_at: z.string(),
    })), last_check: z.string().nullable() })),
  policyCheck: () =>
    req("/api/policy/check", z.object({ ok: z.boolean(), checked: z.number().optional(), alerts: z.number().optional() }), { method: "POST" }),
  reviewPolicyAlert: (id: string) =>
    req(`/api/policy/alerts/${id}/review`, z.object({ ok: z.boolean() }), { method: "POST" }),
  engagement: () =>
    req("/api/engagement", z.object({ items: z.array(z.object({
      id: z.string(), input_text: z.string(), context: z.string().nullable(),
      suggestions: z.unknown().nullable(), status: z.string(), created_at: z.string(),
    })) })),
  createEngagement: (input_text: string, context?: string) =>
    req("/api/engagement", z.object({ ok: z.boolean(), item: z.unknown().optional() }), { method: "POST", body: JSON.stringify({ input_text, context }) }),
  updateEngagement: (id: string, status: string) =>
    req(`/api/engagement/${id}`, z.object({ ok: z.boolean() }), { method: "PATCH", body: JSON.stringify({ status }) }),
  weeklyReview: () =>
    req("/api/weekly-review", z.object({ review: z.unknown().nullable() })),
  generateWeeklyReview: () =>
    req("/api/weekly-review", z.object({ ok: z.boolean() }), { method: "POST" }),
  linkAsset: (draftId: string, assetId: string, role = "primary") =>
    req(`/api/drafts/${draftId}/assets`, z.object({ ok: z.boolean() }), {
      method: "POST",
      body: JSON.stringify({ asset_id: assetId, role }),
    }),
  unlinkAsset: (draftId: string, assetId: string) =>
    req(`/api/drafts/${draftId}/assets/${assetId}`, z.object({ ok: z.boolean() }), { method: "DELETE" }),
  draftAssets: (draftId: string) =>
    req(
      `/api/drafts/${draftId}/assets`,
      z.object({
        links: z.array(
          z.object({
            asset_id: z.string(),
            role: z.string(),
            sort_order: z.number(),
            assets: z.object({ id: z.string(), storage_path: z.string(), width: z.number().nullable(), height: z.number().nullable(), created_at: z.string() }).nullable(),
          })
        ),
      })
    ),
  assets: () =>
    req(
      "/api/assets",
      z.object({
        assets: z.array(
          z.object({
            id: z.string(),
            event_id: z.string().nullable(),
            storage_path: z.string(),
            redacted: z.boolean(),
            width: z.number().nullable(),
            height: z.number().nullable(),
            created_at: z.string(),
            qa_readable: z.boolean().nullable().optional(),
            qa_secrets: z.boolean().nullable().optional(),
            qa_notes: z.string().nullable().optional(),
            qa_at: z.string().nullable().optional(),
            review_status: z.string().default("pending_review"),
            deletion_due_at: z.string().nullable().optional(),
            capture_trigger: z.string().nullable().optional(),
            capture_mode: z.string().nullable().optional(),
            paired_asset_id: z.string().nullable().optional(),
            events: EventInfoSchema.nullish(),
            related_drafts: z.array(z.object({ id: z.string(), status: z.string() })).default([]),
          })
        ),
      })
    ),
};
