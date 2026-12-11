import { z } from "zod";

// ---------- Event sources ----------
export const EventSource = z.enum(["note", "commit", "test", "snap"]);
export type EventSource = z.infer<typeof EventSource>;

export const EventPayload = z.object({
  text: z.string().optional(),
  project: z.string().optional(),
  commit_hash: z.string().optional(),
  diff_summary: z.string().optional(),
  test_command: z.string().optional(),
  test_passed: z.boolean().optional(),
  test_output_tail: z.string().optional(),
  asset_id: z.string().optional(),
});
export type EventPayload = z.infer<typeof EventPayload>;

export const DevlogEvent = z.object({
  id: z.string().uuid().optional(),
  created_at: z.string().optional(),
  source: EventSource,
  payload: EventPayload,
  project: z.string().optional(),
});
export type DevlogEvent = z.infer<typeof DevlogEvent>;

// ---------- Understanding layer output ----------
export const PostType = z.enum(["progress", "bug_story", "feature_shipped", "lesson", "decision", "demo", "failure", "milestone", "question_poll", "before_after", "resource_drop", "skip"]);
export type PostType = z.infer<typeof PostType>;

// ---------- Category model (cap/cadence policy) ----------
// type = post shape; category = cap/cadence decision. See spec "Posting cadence + cap policy".
export const PostCategory = z.enum(["build_in_public", "resource_growth", "community_engagement", "education_value", "authority_opinion"]);
export type PostCategory = z.infer<typeof PostCategory>;

export const PostFormat = z.enum(["original", "thread", "quote", "reply"]);
export type PostFormat = z.infer<typeof PostFormat>;

// deterministic type -> category fallback (spec mapping table).
// the understand layer may override for edge cases (e.g. generic-educational `lesson`),
// but anything it returns must be sanity-checked against this.
const TYPE_CATEGORY: Record<string, PostCategory | null> = {
  progress: "build_in_public",
  bug_story: "build_in_public",
  feature_shipped: "build_in_public",
  lesson: "build_in_public",
  decision: "build_in_public",
  demo: "build_in_public",
  failure: "build_in_public",
  milestone: "build_in_public",
  before_after: "build_in_public",
  resource_drop: "resource_growth",
  question_poll: "community_engagement",
  skip: null,
};

export function categoryForType(type: string): PostCategory | null {
  return TYPE_CATEGORY[type] ?? null;
}

export const Understanding = z.object({
  postworthy: z.boolean(),
  type: PostType,
  category: PostCategory.optional(),
  facts: z.array(z.string()),
  user_impact: z.string().optional(),
  uncertainty: z.string().optional(),
  confidence: z.number().min(0).max(1),
});
export type Understanding = z.infer<typeof Understanding>;

// resolve final category: LLM override if present, else deterministic type mapping
export function resolveCategory(u: { type: string; category?: string }): PostCategory | null {
  const parsed = PostCategory.safeParse(u.category);
  if (parsed.success) return parsed.data;
  return categoryForType(u.type);
}

// ---------- Draft ----------
export const DraftStatus = z.enum(["needs_review", "ready", "rejected", "regenerate"]);
export type DraftStatus = z.infer<typeof DraftStatus>;

export const Draft = z.object({
  id: z.string().uuid().optional(),
  candidate_id: z.string().uuid().optional(),
  text: z.string(),
  variant: z.number().int().min(1).max(2),
  chars_weighted: z.number().int(),
  risk: z.enum(["low", "medium", "high"]).default("low"),
  quality: z.number().min(0).max(1).optional(),
  status: DraftStatus.default("needs_review"),
  created_at: z.string().optional(),
});
export type Draft = z.infer<typeof Draft>;

// ---------- Post handoff ----------
export const PostStatus = z.enum(["manual_opened", "scheduled", "posted", "rejected"]);
export type PostStatus = z.infer<typeof PostStatus>;

// ---------- Cost tracking ----------
export const ModelRun = z.object({
  stage: z.enum(["understand", "draft", "verify", "vision_qa"]),
  model: z.string(),
  input_tokens: z.number().int(),
  output_tokens: z.number().int(),
  cost_usd: z.number(),
});
export type ModelRun = z.infer<typeof ModelRun>;

// ---------- Banned phrases for voice ----------
export const BANNED_PHRASES = [
  "excited to announce",
  "game changer",
  "game-changer",
  "thrilled",
  "🚀🚀",
  "to the moon",
];

export function containsBannedPhrase(text: string): string | null {
  const lower = text.toLowerCase();
  for (const phrase of BANNED_PHRASES) {
    if (lower.includes(phrase.toLowerCase())) return phrase;
  }
  return null;
}

// ---------- Status transition guard (shared client/server) ----------
// needs_review -> ready (approve) -> manual_opened (open in X) -> scheduled | posted
// any state -> rejected. Never backwards.
export const ALLOWED_TRANSITIONS: Record<string, readonly string[]> = {
  needs_review: ["ready", "rejected"],
  ready: ["manual_opened", "rejected", "needs_review"],
  manual_opened: ["scheduled", "posted", "rejected"],
  scheduled: ["posted", "rejected"],
  posted: [],
  rejected: [],
} as const;

export function canTransition(from: string, to: string): boolean {
  return (ALLOWED_TRANSITIONS[from] ?? []).includes(to);
}

// ---------- API payload schemas ----------
export const MarkBody = z.object({
  status: z.enum(["manual_opened", "scheduled", "posted", "rejected"]),
  scheduled_for: z.string().optional(),
  x_post_url: z.string().regex(/^https:\/\/(www\.)?(x|twitter)\.com\/[A-Za-z0-9_]+\/status\/\d+/, "must be x.com/<user>/status/<id>").optional(),
});
export type MarkBody = z.infer<typeof MarkBody>;

export const DailyCap = z.object({
  originals_today: z.number().int(),
  max: z.number().int(),
});
export type DailyCap = z.infer<typeof DailyCap>;

export const DAILY_CAP_MAX = 2;

// ---------- weighted char count (x rules: any URL counts 23) ----------
const URL_RE = /https?:\/\/\S+/g;
export function weightedCharCount(text: string): number {
  let weight = 0;
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    weight += m.index - last; // chars before the url
    weight += 23; // url weight
    last = m.index + m[0].length;
  }
  weight += text.length - last;
  return weight;
}

export function cleanHashtag(input: string): string {
  return input.trim().replace(/^#+/, "").replace(/\s+/g, "").slice(0, 100);
}

// simple similarity for duplicate detection (trigram jaccard)
export function trigramSimilarity(a: string, b: string): number {
  const tri = (s: string) => {
    const set = new Set<string>();
    const t = s.toLowerCase().replace(/\s+/g, " ");
    for (let i = 0; i < t.length - 2; i++) set.add(t.slice(i, i + 3));
    return set;
  };
  const sa = tri(a);
  const sb = tri(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter++;
  return inter / (sa.size + sb.size - inter);
}

// basic english rule: first letter of the post uppercase, rest of text untouched
export function capitalizeFirst(text: string): string {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
