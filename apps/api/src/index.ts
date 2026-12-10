import { Hono } from "hono";
import { cors } from "hono/cors";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { buildIntentUrl } from "@marketingx/x-intent";

type Bindings = {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
};

const app = new Hono<{ Bindings: Bindings }>();

app.use("*", cors());

// ---------- auth: every /api/* route (except health) requires a valid Supabase user JWT ----------
app.use("/api/*", async (c, next) => {
  if (c.req.path === "/api/health") return next();
  const auth = c.req.header("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return c.json({ error: "unauthorized — login required" }, 401);
  const client = sb(c);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return c.json({ error: "invalid or expired session" }, 401);
  return next();
});

function sb(c: { env: Bindings }): SupabaseClient {
  return createClient(c.env.SUPABASE_URL, c.env.SUPABASE_SERVICE_ROLE_KEY);
}

function err(c: { json: (body: unknown, status?: number) => Response }, message: string, status = 500) {
  return c.json({ error: message }, status);
}

// X post URL validation: https://x.com/<user>/status/<id>
const X_POST_RE = /^https:\/\/(www\.)?(x|twitter)\.com\/[A-Za-z0-9_]+\/status\/\d+/;

// Status transition guard — single source of truth for draft status flow:
// needs_review -> ready (approve) -> manual_opened (open in X) -> scheduled | posted
// any state -> rejected. Never backwards, never skip ready before manual_opened.
const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  needs_review: ["ready", "rejected"],
  ready: ["manual_opened", "rejected", "needs_review"],
  manual_opened: ["scheduled", "posted", "rejected"],
  scheduled: ["posted", "rejected"],
  posted: [],
  rejected: [],
};

export function canTransition(from: string, to: string): boolean {
  return (ALLOWED_TRANSITIONS[from] ?? []).includes(to);
}

// ---------- drafts ----------

app.get("/api/drafts", async (c) => {
  const client = sb(c);
  const status = c.req.query("status");
  const candidateId = c.req.query("candidate_id");
  let q = client
    .from("drafts")
    .select("*, post_candidates(type, facts, confidence, status, events(source, payload, project))")
    .order("created_at", { ascending: false })
    .limit(100);
  if (status) q = q.eq("status", status);
  else q = q.in("status", ["needs_review", "ready"]);
  if (candidateId) q = q.eq("candidate_id", candidateId);
  const { data, error } = await q;
  if (error) return err(c, error.message);
  return c.json({ drafts: data });
});

app.get("/api/drafts/:id", async (c) => {
  const client = sb(c);
  const { data, error } = await client
    .from("drafts")
    .select("*, post_candidates(type, facts, confidence, events(source, payload, project))")
    .eq("id", c.req.param("id"))
    .single();
  if (error) return err(c, "draft not found", 404);
  return c.json({ draft: data });
});

app.patch("/api/drafts/:id", async (c) => {
  const client = sb(c);
  const body = await c.req.json();
  const updates: Record<string, unknown> = {};
  if (typeof body.text === "string") {
    if (!body.text.trim()) return err(c, "text cannot be empty", 400);
    updates.text = body.text;
    updates.chars_weighted = body.text.length;
  }
  if (Object.keys(updates).length === 0) return err(c, "nothing to update", 400);
  const { error } = await client.from("drafts").update(updates).eq("id", c.req.param("id"));
  if (error) return err(c, error.message);
  return c.json({ ok: true });
});

// approve: needs_review -> ready (+ feedback row)
app.post("/api/drafts/:id/approve", async (c) => {
  const client = sb(c);
  const id = c.req.param("id");
  const { data: draft } = await client.from("drafts").select("status").eq("id", id).single();
  if (!draft) return err(c, "draft not found", 404);
  if (!canTransition(draft.status, "ready")) {
    return err(c, `cannot approve from status ${draft.status}`, 409);
  }
  const { error } = await client.from("drafts").update({ status: "ready" }).eq("id", id);
  if (error) return err(c, error.message);
  await client.from("feedback").insert({ draft_id: id, action: "approve" });
  return c.json({ ok: true, status: "ready" });
});

app.post("/api/drafts/:id/reject", async (c) => {
  const client = sb(c);
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const { error } = await client.from("drafts").update({ status: "rejected" }).eq("id", id);
  if (error) return err(c, error.message);
  await client.from("feedback").insert({ draft_id: id, action: "reject", note: body.note ?? null });
  return c.json({ ok: true, status: "rejected" });
});

// intent: server builds the URL via x-intent — UI never reimplements this
app.post("/api/drafts/:id/intent", async (c) => {
  const client = sb(c);
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const { data: draft, error } = await client.from("drafts").select("*").eq("id", id).single();
  if (error || !draft) return err(c, "draft not found", 404);
  if (!canTransition(draft.status, "manual_opened")) {
    return err(c, `cannot open in X from status ${draft.status} — approve first`, 409);
  }
  // daily cap enforcement: max 2 originals/day
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const { count } = await client
    .from("posts")
    .select("id", { count: "exact", head: true })
    .gte("updated_at", todayStart.toISOString())
    .in("status", ["manual_opened", "scheduled", "posted"]);
  if ((count ?? 0) >= 2) {
    return err(c, "daily cap reached — 2 originals today, come back tomorrow", 429);
  }
  const hashtags = Array.isArray(body.hashtags) ? body.hashtags : undefined;
  const intentUrl = buildIntentUrl({ text: draft.text, hashtags });
  if (!intentUrl) return err(c, "draft text too long or empty", 400);
  // transition: ready -> manual_opened
  const { error: upErr } = await client.from("drafts").update({ status: "manual_opened" }).eq("id", id);
  if (upErr) return err(c, upErr.message);
  const { data: post, error: postErr } = await client
    .from("posts")
    .insert({ draft_id: id, intent_url: intentUrl, status: "manual_opened" })
    .select("id")
    .single();
  if (postErr) return err(c, postErr.message);
  return c.json({ intent_url: intentUrl, post_id: post.id });
});

// mark: manual_opened -> scheduled | posted (or back-out)
app.post("/api/drafts/:id/mark", async (c) => {
  const client = sb(c);
  const id = c.req.param("id");
  const body = await c.req.json();
  const status = body.status as string;
  if (!["manual_opened", "scheduled", "posted", "rejected"].includes(status)) {
    return err(c, "invalid status", 400);
  }
  if (status === "posted") {
    if (!body.x_post_url || !X_POST_RE.test(body.x_post_url)) {
      return err(c, "x_post_url must match x.com/<user>/status/<id>", 400);
    }
  }
  // update the latest posts row for this draft
  const { data: post } = await client
    .from("posts")
    .select("id")
    .eq("draft_id", id)
    .order("updated_at", { ascending: false })
    .limit(1)
    .single();
  if (!post) return err(c, "no posts row — open in X first", 404);
  const updates: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
  if (body.scheduled_for) updates.scheduled_for = body.scheduled_for;
  if (body.x_post_url) updates.x_post_url = body.x_post_url;
  const { error } = await client.from("posts").update(updates).eq("id", post.id);
  if (error) return err(c, error.message);
  // mirror the state onto the draft when final
  if (status === "scheduled" || status === "posted" || status === "rejected") {
    await client.from("drafts").update({ status }).eq("id", id);
  }
  return c.json({ ok: true });
});

// ---------- candidates ----------

app.get("/api/candidates", async (c) => {
  const client = sb(c);
  const { data, error } = await client
    .from("post_candidates")
    .select("*, events(source, payload, project, created_at)")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return err(c, error.message);
  return c.json({ candidates: data });
});

app.post("/api/candidates/:id/dismiss", async (c) => {
  const client = sb(c);
  const { error } = await client
    .from("post_candidates")
    .update({ status: "rejected" })
    .eq("id", c.req.param("id"));
  if (error) return err(c, error.message);
  return c.json({ ok: true });
});

// ---------- posts ----------

app.get("/api/posts", async (c) => {
  const client = sb(c);
  const status = c.req.query("status");
  let q = client
    .from("posts")
    .select("*, drafts(text, variant, risk)")
    .order("updated_at", { ascending: false })
    .limit(100);
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) return err(c, error.message);
  return c.json({ posts: data });
});

// ---------- daily cap: max 2 originals/day ----------
// counts drafts opened/scheduled/posted today (intent created = intent to publish)
app.get("/api/daily-cap", async (c) => {
  const client = sb(c);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const { count, error } = await client
    .from("posts")
    .select("id", { count: "exact", head: true })
    .gte("updated_at", todayStart.toISOString())
    .in("status", ["manual_opened", "scheduled", "posted"]);
  if (error) return err(c, error.message);
  return c.json({ originals_today: count ?? 0, max: 2 });
});

// ---------- assets: signed url (private bucket) ----------

app.get("/api/assets/:id/url", async (c) => {
  const client = sb(c);
  const { data: asset } = await client
    .from("assets")
    .select("storage_path")
    .eq("id", c.req.param("id"))
    .single();
  if (!asset) return err(c, "asset not found", 404);
  const { data, error } = await client.storage.from("assets").createSignedUrl(asset.storage_path, 3600);
  if (error) return err(c, error.message);
  return c.json({ url: data.signedUrl });
});

// ---------- costs ----------

app.get("/api/costs", async (c) => {
  const client = sb(c);
  const from = c.req.query("from");
  const to = c.req.query("to");
  let q = client.from("model_runs").select("*").order("created_at", { ascending: false }).limit(2000);
  if (from) q = q.gte("created_at", from);
  if (to) q = q.lte("created_at", to);
  const { data, error } = await q;
  if (error) return err(c, error.message);
  return c.json({ runs: data });
});

app.get("/api/health", (c) => c.json({ ok: true, service: "marketingx-api" }));

app.get("/", (c) =>
  c.json({
    service: "marketingx-api",
    status: "running",
    endpoints: ["/api/health", "/api/drafts", "/api/candidates", "/api/posts", "/api/daily-cap", "/api/costs"],
    note: "this is the API worker — the dashboard is a separate app",
  })
);

export default app;
