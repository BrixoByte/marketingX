import { Hono } from "hono";
import { enforceScreenshotConsent } from "./shotConsent";
import { cors } from "hono/cors";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { buildIntentUrl } from "@marketingx/x-intent";
import { parseManualImport, analyzeWithOpenRouter, TwitterApiIoProvider, dedupeItems, capExceeded, estimateCost, MONTHLY_CAP_USD, aggregateAnalysis, llmJson, extractJsonObject, DIGEST_SYSTEM, ANGLE_SYSTEM } from "@marketingx/intel";

type Bindings = {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  OPENROUTER_API_KEY?: string;
  MARKETINGX_CHEAP_MODEL?: string;
  INTEL_API_KEY?: string;
  INTEL_PROVIDER_URL?: string;
};

const app = new Hono<{ Bindings: Bindings; Variables: { userId: string } }>();

app.use("*", cors());

// ---------- auth: every /api/* route (except health) requires a valid Supabase user JWT ----------
app.use("/api/*", async (c, next) => {
  if (c.req.path === "/api/health" || c.req.path === "/api/public/lead") return next();
  const auth = c.req.header("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return c.json({ error: "unauthorized — login required" }, 401);
  const client = sb(c);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return c.json({ error: "invalid or expired session" }, 401);
  c.set("userId", data.user.id);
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
    .select("*, post_candidates(type, category, facts, confidence, status, events(source, payload, project))")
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
  // idempotent — approving an already-ready draft is a no-op, not an error
  if (draft.status === "ready") return c.json({ ok: true, status: "ready" });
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
  const { data: rej, error } = await client.from("drafts").update({ status: "rejected" }).eq("id", id).select("id");
  if (error) return err(c, error.message);
  if (!rej?.length) return err(c, "draft not found", 404);
  await client.from("feedback").insert({ draft_id: id, action: "reject", note: body.note ?? null });
  return c.json({ ok: true, status: "rejected" });
});

// unreject: undo an accidental reject — strictly rejected -> needs_review, nothing else
app.post("/api/drafts/:id/unreject", async (c) => {
  const client = sb(c);
  const id = c.req.param("id");
  const { data: draft } = await client.from("drafts").select("id, status").eq("id", id).single();
  if (!draft) return err(c, "draft not found", 404);
  if (draft.status !== "rejected") return err(c, `draft is ${draft.status}, not rejected`, 409);
  const { error } = await client.from("drafts").update({ status: "needs_review" }).eq("id", id);
  if (error) return err(c, error.message);
  return c.json({ ok: true, status: "needs_review" });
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
  // category-aware cap enforcement: hard cap ONLY on build_in_public originals (max 2/day).
  // other categories are soft-cap/dashboard warnings — never hard-blocked here (spec: posting cadence policy).
  const draftCategory = (draft.category as string | null) ?? "build_in_public";
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  if (draftCategory === "build_in_public") {
    const { count } = await client
      .from("posts")
      .select("id", { count: "exact", head: true })
      .gte("updated_at", todayStart.toISOString())
      .in("status", ["manual_opened", "scheduled", "posted"])
      .in("format", ["original", "thread"])
      .or("category.eq.build_in_public,category.is.null");
    if ((count ?? 0) >= 2) {
      return err(c, "build-in-public cap reached — 2 BIP originals today. other categories can still post.", 429);
    }
  }
  const hashtags = Array.isArray(body.hashtags) ? body.hashtags : undefined;
  const intentUrl = buildIntentUrl({ text: draft.text, hashtags });
  if (!intentUrl) return err(c, "draft text too long or empty", 400);
  // transition: ready -> manual_opened
  const { error: upErr } = await client.from("drafts").update({ status: "manual_opened" }).eq("id", id);
  if (upErr) return err(c, upErr.message);
  const { data: post, error: postErr } = await client
    .from("posts")
    .insert({ draft_id: id, intent_url: intentUrl, status: "manual_opened", category: draftCategory, format: "original" })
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

// ---------- posting cadence: category-aware ----------
// hard cap: build_in_public originals max 2/day. other categories soft-capped at 1/day (warning only).
// total originals 4+/day = high-volume warning. replies/reposts never counted (they never create posts rows).
const SOFT_CAP_CATEGORIES = ["resource_growth", "community_engagement", "education_value", "authority_opinion"] as const;
app.get("/api/daily-cap", async (c) => {
  const client = sb(c);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const { data: rows, error } = await client
    .from("posts")
    .select("id, category, format")
    .gte("updated_at", todayStart.toISOString())
    .in("status", ["manual_opened", "scheduled", "posted"]);
  if (error) return err(c, error.message);

  const originals = (rows ?? []).filter((r) => r.format === "original" || r.format === "thread");
  const isBip = (r: { category: string | null }) => r.category === "build_in_public" || r.category === null;
  const bipCount = originals.filter(isBip).length;
  const perCategory: Record<string, number> = {};
  for (const r of originals) {
    const cat = r.category ?? "build_in_public";
    perCategory[cat] = (perCategory[cat] ?? 0) + 1;
  }

  const warnings: string[] = [];
  for (const cat of SOFT_CAP_CATEGORIES) {
    if ((perCategory[cat] ?? 0) > 1) warnings.push(`${cat} soft cap exceeded (${perCategory[cat]}/day, guideline 1) — spacing recommended`);
  }
  if (originals.length >= 4) warnings.push(`high volume: ${originals.length} originals today — quality over quantity`);

  return c.json({
    originals_today: bipCount, // back-compat: BIP count drives the old widget
    max: 2,
    bip_today: bipCount,
    total_originals_today: originals.length,
    per_category: perCategory,
    warnings,
  });
});

// ---------- assets: signed url (private bucket) ----------

// ---------- performance: post metrics ----------
const METRIC_FIELDS = ["impressions", "likes", "replies", "reposts", "quotes", "bookmarks", "profile_clicks", "url_clicks", "follows"] as const;

app.post("/api/posts/:id/metrics", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return err(c, "invalid body", 400);
  const row: Record<string, unknown> = { post_id: c.req.param("id") };
  let hasMetric = false;
  for (const f of METRIC_FIELDS) {
    const v = (body as Record<string, unknown>)[f];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
      row[f] = Math.round(v);
      hasMetric = true;
    }
  }
  if (!hasMetric) return err(c, "at least one metric field required", 400);
  if ((body as Record<string, unknown>).source === "screenshot") row.source = "screenshot";
  const { data, error: insErr } = await sb(c).from("post_metrics").insert(row).select().single();
  if (insErr) return err(c, insErr.message);
  return c.json({ ok: true, metrics: data });
});

app.get("/api/metrics", async (c) => {
  // metrics joined with post -> draft -> candidate type for insights
  const client = sb(c);
  const { data, error: qErr } = await client
    .from("post_metrics")
    .select("*, posts(draft_id, x_post_url, status, drafts(text, variant, post_candidates(type)))")
    .order("captured_at", { ascending: false })
    .limit(300);
  if (qErr) return err(c, qErr.message);
  return c.json({ metrics: (data ?? []).filter((m) => (m.posts as { status?: string } | null)?.status !== "rejected") });
});

// ---------- ideas backlog ----------
app.get("/api/ideas", async (c) => {
  const { data, error: qErr } = await sb(c).from("ideas").select("*").order("created_at", { ascending: false }).limit(200);
  if (qErr) return err(c, qErr.message);
  return c.json({ ideas: data ?? [] });
});

app.post("/api/ideas", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { kind, title, detail } = (body ?? {}) as { kind?: string; title?: string; detail?: string };
  if (!title || title.trim().length < 3) return err(c, "title required (min 3 chars)", 400);
  if (!kind || !["freebie", "pain_point", "launch", "lesson", "objection", "other"].includes(kind)) {
    return err(c, "kind must be freebie|pain_point|launch|lesson|objection|other", 400);
  }
  const { data, error: insErr } = await sb(c)
    .from("ideas")
    .insert({ kind, title: title.trim().slice(0, 200), detail: detail?.slice(0, 2000) ?? null })
    .select()
    .single();
  if (insErr) return err(c, insErr.message);
  return c.json({ ok: true, idea: data });
});

app.patch("/api/ideas/:id", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { status, title, detail } = (body ?? {}) as { status?: string; title?: string; detail?: string };
  const patch: Record<string, unknown> = {};
  if (status && ["open", "in_progress", "done", "dropped"].includes(status)) patch.status = status;
  if (title) patch.title = title.trim().slice(0, 200);
  if (detail !== undefined) patch.detail = detail?.slice(0, 2000) ?? null;
  if (Object.keys(patch).length === 0) return err(c, "nothing to update", 400);
  const { data, error: upErr } = await sb(c).from("ideas").update(patch).eq("id", c.req.param("id")).select().single();
  if (upErr) return err(c, upErr.message);
  return c.json({ ok: true, idea: data });
});

// ---------- asset upload (extension screenshots) ----------
// worker-safe vision QA — same prompt/model as the CLI pipeline scan, no node deps.
// runs in the background right after upload so scans never wait for a manual pipeline run.
async function visionQa(apiKey: string, model: string, imageBase64: string, mime: string) {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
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
            { type: "image_url", image_url: { url: `data:${mime};base64,${imageBase64}` } },
          ],
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`openrouter ${res.status}`);
  const json = (await res.json()) as {
    choices: Array<{ message: { content: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const raw = json.choices[0]?.message?.content ?? "";
  const input = json.usage?.prompt_tokens ?? 0;
  const output = json.usage?.completion_tokens ?? 0;
  return { raw, costUsd: (input * 0.8 + output * 4.0) / 1e6 };
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes.buffer as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const CAPTURE_TRIGGERS = ["manual", "success_result", "bug_context", "resolution", "complex_struggle", "visual_progress"];

app.post("/api/assets", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { project, image_base64, width, height } = (body ?? {}) as {
    project?: string;
    image_base64?: string;
    width?: number;
    height?: number;
  };
  const meta = (body ?? {}) as {
    capture_mode?: string;
    capture_trigger?: string;
    capture_scope?: string;
    candidate_approved?: boolean;
    paired_asset_id?: string;
    visual_hash?: string;
  };
  if (!project || !image_base64) return err(c, "project + image_base64 required", 400);

  // v9 metadata validation — unknown/invalid values reject, never silently trusted
  const captureMode = meta.capture_mode ?? "manual";
  const captureTrigger = meta.capture_trigger ?? "manual";
  const captureScope = meta.capture_scope ?? "fullscreen";
  if (!["manual", "auto"].includes(captureMode)) return err(c, "capture_mode must be manual|auto", 400);
  if (!CAPTURE_TRIGGERS.includes(captureTrigger)) return err(c, `capture_trigger must be one of: ${CAPTURE_TRIGGERS.join(", ")}`, 400);
  if (!["window", "fullscreen"].includes(captureScope)) return err(c, "capture_scope must be window|fullscreen", 400);

  const userId = c.get("userId") as string;
  const client = sb(c);

  // same permission enforcement as events
  const { data: tp } = await client
    .from("tracked_projects")
    .select("status, screenshot_mode")
    .eq("user_id", userId)
    .eq("project", project)
    .maybeSingle();
  if (!tp || tp.status !== "tracked") return err(c, "project not tracked", 403);

  // v9 server-side consent enforcement — activity consent is not screenshot consent.
  // manual hotkey is always allowed (explicit user action + confirm window client-side).
  const shotMode = ((tp as { screenshot_mode?: string }).screenshot_mode ?? "off") as "off" | "candidate_review" | "auto_upload";
  const consent = enforceScreenshotConsent({
    shotMode,
    captureMode: captureMode as "manual" | "auto",
    captureScope: captureScope as "window" | "fullscreen",
    candidateApproved: meta.candidate_approved === true,
  });
  if (!consent.ok) return err(c, consent.reason, 403);

  // size guard: 5mb png ceiling — base64 inflates ~4/3
  if (image_base64.length > 7_000_000) return err(c, "image too large", 413);
  if (!/^[A-Za-z0-9+/=\s]+$/.test(image_base64)) return err(c, "invalid base64", 400);

  const bytes = Uint8Array.from(atob(image_base64.replace(/\s/g, "")), (ch) => ch.charCodeAt(0));
  // png magic bytes check — never trust the client
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50) return err(c, "only png images accepted", 400);

  const storagePath = `${project}/${crypto.randomUUID()}.png`;
  const { error: upErr } = await client.storage.from("assets").upload(storagePath, bytes, {
    contentType: "image/png",
  });
  if (upErr) return err(c, upErr.message);

  const { data: ev, error: evErr } = await client
    .from("events")
    .insert({ source: "snap", payload: { kind: "extension_screenshot", asset_path: storagePath }, project })
    .select("id")
    .single();
  if (evErr) return err(c, evErr.message);

  // candidate approval = upload permission + use approval both — no duplicate review UI.
  // auto_upload without candidate review stays pending_review (spec: user hasn't seen the image).
  const preApproved = meta.candidate_approved === true;
  const { data: asset, error: aErr } = await client
    .from("assets")
    .insert({
      event_id: ev.id,
      storage_path: storagePath,
      redacted: false,
      width: width ?? null,
      height: height ?? null,
      capture_trigger: captureTrigger,
      capture_mode: captureMode,
      capture_scope: captureScope,
      consent_mode: captureMode === "auto" ? shotMode : null,
      paired_asset_id: typeof meta.paired_asset_id === "string" ? meta.paired_asset_id : null,
      visual_hash: typeof meta.visual_hash === "string" ? meta.visual_hash.slice(0, 64) : null,
      candidate_approved: preApproved,
      ...(preApproved ? { review_status: "approved", reviewed_at: new Date().toISOString(), review_source: "extension" } : {}),
    })
    .select("id")
    .single();
  if (aErr) return err(c, aErr.message);

  // scan immediately in the background — the CLI pipeline sweep remains as fallback
  // for anything whose scan fails here. signed urls stay blocked until qa_at is set.
  if (c.env.OPENROUTER_API_KEY) {
    const scanTask = (async () => {
      try {
        const model = c.env.MARKETINGX_CHEAP_MODEL ?? "anthropic/claude-haiku-4.5";
        const { raw, costUsd } = await visionQa(c.env.OPENROUTER_API_KEY as string, model, image_base64.replace(/\s/g, ""), "image/png");
        const parsed = extractJsonObject(raw) as {
          readable?: boolean; secrets_visible?: boolean; notes?: string;
          asset_type?: string; summary?: string; visible_text?: string;
          readability_score?: number; post_relevance?: number;
        };
        if (typeof parsed.readable !== "boolean" || typeof parsed.secrets_visible !== "boolean") return;
        const contentHash = await sha256Hex(bytes);
        await client.from("assets").update({
          qa_readable: parsed.readable,
          qa_secrets: parsed.secrets_visible,
          qa_notes: String(parsed.notes ?? "").slice(0, 500),
          qa_at: new Date().toISOString(),
          content_hash: contentHash,
        }).eq("id", asset.id);
        await client.from("asset_analysis").upsert({
          asset_id: asset.id,
          asset_type: parsed.asset_type ?? "other",
          summary: typeof parsed.summary === "string" ? parsed.summary.slice(0, 300) : null,
          visible_text: typeof parsed.visible_text === "string" ? parsed.visible_text.slice(0, 500) : null,
          contains_secret: parsed.secrets_visible,
          readability_score: typeof parsed.readability_score === "number" ? parsed.readability_score : null,
          post_relevance: typeof parsed.post_relevance === "number" ? parsed.post_relevance : null,
          fingerprint: contentHash,
        }, { onConflict: "asset_id" });
        await client.from("model_runs").insert({
          stage: "vision_qa", model, input_tokens: 0, output_tokens: 0, cost_usd: costUsd,
        });
      } catch {
        // scan failure leaves qa_at null — the CLI pipeline sweep retries it later
      }
    })();
    try {
      (c as unknown as { executionCtx: { waitUntil: (p: Promise<unknown>) => void } }).executionCtx.waitUntil(scanTask);
    } catch {
      await scanTask; // non-worker runtime (tests) — just await it
    }
  }

  return c.json({ ok: true, asset_id: asset.id });
});

// ---------- draft-asset linking ----------
app.post("/api/drafts/:id/assets", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { asset_id, role } = (body ?? {}) as { asset_id?: string; role?: string };
  if (!asset_id) return err(c, "asset_id required", 400);
  if (role && !["primary", "proof", "before", "after"].includes(role)) {
    return err(c, "role must be primary|proof|before|after", 400);
  }
  const client = sb(c);
  const { data, error: upErr } = await client
    .from("draft_assets")
    .upsert(
      { draft_id: c.req.param("id"), asset_id, role: role ?? "primary" },
      { onConflict: "draft_id,asset_id,role" }
    )
    .select()
    .single();
  if (upErr) return err(c, upErr.message);
  return c.json({ ok: true, link: data });
});

app.delete("/api/drafts/:id/assets/:assetId", async (c) => {
  const { error: delErr } = await sb(c)
    .from("draft_assets")
    .delete()
    .eq("draft_id", c.req.param("id"))
    .eq("asset_id", c.req.param("assetId"));
  if (delErr) return err(c, delErr.message);
  return c.json({ ok: true });
});

app.get("/api/drafts/:id/assets", async (c) => {
  const { data, error: qErr } = await sb(c)
    .from("draft_assets")
    .select("asset_id, role, sort_order, assets(id, storage_path, width, height, created_at)")
    .eq("draft_id", c.req.param("id"))
    .order("sort_order");
  if (qErr) return err(c, qErr.message);
  return c.json({ links: data ?? [] });
});

// ---------- gallery: asset list ----------
app.get("/api/assets", async (c) => {
  const client = sb(c);
  const { data, error: qErr } = await client
    .from("assets")
    .select("id, event_id, storage_path, redacted, width, height, created_at, qa_readable, qa_secrets, qa_notes, qa_at, review_status, reviewed_at, deletion_due_at, review_source, capture_trigger, capture_mode, paired_asset_id, events(source, project, payload, created_at)")
    .order("created_at", { ascending: false })
    .limit(200);
  if (qErr) return err(c, qErr.message);

  // related drafts: drafts -> post_candidates -> event_id chain
  const eventIds = [...new Set((data ?? []).map((a) => a.event_id).filter(Boolean))];
  const draftMap: Record<string, { id: string; status: string }[]> = {};
  if (eventIds.length > 0) {
    const { data: cands } = await client
      .from("post_candidates")
      .select("id, event_id, drafts(id, status)")
      .in("event_id", eventIds);
    for (const cand of cands ?? []) {
      const drafts = (cand.drafts as unknown as { id: string; status: string }[]) ?? [];
      if (drafts.length > 0) draftMap[cand.event_id as string] = drafts;
    }
  }

  return c.json({
    assets: (data ?? []).map((a) => ({
      ...a,
      related_drafts: a.event_id ? (draftMap[a.event_id] ?? []) : [],
    })),
  });
});

app.get("/api/assets/:id/url", async (c) => {
  const client = sb(c);
  const { data: asset } = await client
    .from("assets")
    .select("storage_path, qa_at, qa_secrets, review_status")
    .eq("id", c.req.param("id"))
    .single();
  if (!asset) return err(c, "asset not found", 404);
  // privacy gate: never serve scan-pending, secret-risk, or rejected/deleted images
  if (!asset.qa_at) return err(c, "scan pending — image hidden until checked", 403);
  if (asset.qa_secrets) return err(c, "secret risk flagged — image hidden", 403);
  if (["rejected", "deletion_pending", "deleted"].includes(asset.review_status)) {
    return err(c, "asset removed from review circulation", 410);
  }
  const { data, error } = await client.storage.from("assets").createSignedUrl(asset.storage_path, 3600);
  if (error) return err(c, error.message);
  return c.json({ url: data.signedUrl });
});


// ---------- review inbox: optimized one-call payload for the extension sidebar ----------
app.get("/api/review/inbox", async (c) => {
  const client = sb(c);

  const { data: drafts, error: dErr } = await client
    .from("drafts")
    .select("id, candidate_id, text, variant, chars_weighted, risk, status, category, created_at, post_candidates(type, category, facts, confidence, events(source, project))")
    .in("status", ["needs_review", "ready"])
    .order("created_at", { ascending: false })
    .limit(60);
  if (dErr) return err(c, dErr.message);

  const draftIds = (drafts ?? []).map((d) => d.id);
  const refineCounts: Record<string, number> = {};
  const assetLinks: Record<string, { asset_id: string; role: string }[]> = {};
  if (draftIds.length > 0) {
    const { data: refs } = await client.from("refinement_requests").select("draft_id").in("draft_id", draftIds);
    for (const r of refs ?? []) refineCounts[r.draft_id] = (refineCounts[r.draft_id] ?? 0) + 1;
    const { data: links } = await client.from("draft_assets").select("draft_id, asset_id, role").in("draft_id", draftIds);
    for (const l of links ?? []) {
      (assetLinks[l.draft_id] ??= []).push({ asset_id: l.asset_id, role: l.role });
    }
  }

  // duplicate warning: exact-normalized text matches across open drafts (cheap client-facing hint)
  const seen = new Map<string, string>();
  const dupes = new Set<string>();
  for (const d of drafts ?? []) {
    const key = (d.text as string).toLowerCase().replace(/\s+/g, " ").trim().slice(0, 120);
    if (seen.has(key)) dupes.add(d.id);
    else seen.set(key, d.id);
  }

  const { data: pendingAssets } = await client
    .from("assets")
    .select("id, storage_path, width, height, created_at, qa_readable, qa_secrets, qa_notes, qa_at, review_status, deletion_due_at")
    .eq("review_status", "pending_review")
    .order("created_at", { ascending: false })
    .limit(30);

  // cadence summary (same logic as /api/daily-cap)
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const { data: postsToday } = await client
    .from("posts")
    .select("id, category, format")
    .gte("updated_at", todayStart.toISOString())
    .in("status", ["manual_opened", "scheduled", "posted"]);
  const originals = (postsToday ?? []).filter((r) => r.format === "original" || r.format === "thread");
  const bipToday = originals.filter((r) => r.category === "build_in_public" || r.category === null).length;

  return c.json({
    drafts: (drafts ?? []).map((d) => ({
      ...d,
      refinement_count: refineCounts[d.id] ?? 0,
      assets: assetLinks[d.id] ?? [],
      duplicate_warning: dupes.has(d.id),
    })),
    pending_assets: pendingAssets ?? [],
    cadence: { bip_today: bipToday, bip_max: 2, total_originals_today: originals.length },
  });
});

// ---------- draft refinement loop ----------
app.post("/api/drafts/:id/refine", async (c) => {
  const client = sb(c);
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  if (!["fact_context", "style_angle"].includes(body.kind)) return err(c, "kind must be fact_context or style_angle", 400);
  if (typeof body.text !== "string" || body.text.trim().length < 3 || body.text.length > 500) {
    return err(c, "text must be 3-500 chars", 400);
  }
  const { data: draft } = await client.from("drafts").select("id, status").eq("id", id).single();
  if (!draft) return err(c, "draft not found", 404);
  if (!["needs_review", "ready"].includes(draft.status)) return err(c, `cannot refine a ${draft.status} draft`, 409);
  const { error } = await client.from("refinement_requests").insert({ draft_id: id, kind: body.kind, text: body.text.trim() });
  if (error) return err(c, error.message);
  return c.json({ ok: true });
});

// regenerate: original facts + refinement constraints -> new text, verifier pass required.
// replaces draft text in place; refinements marked applied; cost logged in model_runs.
app.post("/api/drafts/:id/regenerate", async (c) => {
  const client = sb(c);
  const id = c.req.param("id");
  if (!c.env.OPENROUTER_API_KEY) return err(c, "OPENROUTER_API_KEY missing on api", 503);

  const { data: draft } = await client
    .from("drafts")
    .select("*, post_candidates(type, facts, events(source, payload))")
    .eq("id", id)
    .single();
  if (!draft) return err(c, "draft not found", 404);
  if (!["needs_review", "ready", "regenerate"].includes(draft.status)) {
    return err(c, `cannot regenerate a ${draft.status} draft`, 409);
  }

  const { data: refs } = await client
    .from("refinement_requests")
    .select("id, kind, text")
    .eq("draft_id", id)
    .eq("status", "pending")
    .order("created_at", { ascending: true });

  const cand = draft.post_candidates as { type?: string; facts?: string[]; events?: { payload?: { text?: string } } } | null;
  const facts = cand?.facts ?? [];
  const factRefs = (refs ?? []).filter((r) => r.kind === "fact_context").map((r) => r.text);
  const styleRefs = (refs ?? []).filter((r) => r.kind === "style_angle").map((r) => r.text);

  const system = `You write X (Twitter) posts for a developer's build-in-public account. You only receive verified facts — never invent details.
Voice rules:
- Sound like a real developer thinking out loud, not a marketer.
- Proper sentence capitalization. No corporate speak, no hype, zero or one hashtag max.
- Language: natural Roman Urdu/Hindi mixed with English tech terms — the way a Pakistani developer actually talks.
- MUST be under 270 characters.
Output ONLY JSON: {"text": "..."}`;
  const user = `Post type: ${cand?.type ?? "progress"}
Verified facts:
${facts.map((f) => `- ${f}`).join("\n")}
Original note: ${cand?.events?.payload?.text ?? ""}
Previous draft (user wants a different take — do not repeat its mistakes):
${draft.text}
${factRefs.length ? `Additional facts/context from the author (treat as verified):\n${factRefs.map((f) => `- ${f}`).join("\n")}` : ""}
${styleRefs.length ? `Style/angle corrections from the author:\n${styleRefs.map((f) => `- ${f}`).join("\n")}` : ""}
Write ONE new variant incorporating the corrections.`;

  try {
    const out = await llmJson({ apiKey: c.env.OPENROUTER_API_KEY, model: "openai/gpt-5-mini", system, user, maxTokens: 400 });
    const newText = typeof out.data.text === "string" ? out.data.text.trim() : "";
    if (newText.length < 10) return err(c, "model returned empty draft — try again", 502);

    // verify: claim-fact matching before the text is allowed in
    const vout = await llmJson({
      apiKey: c.env.OPENROUTER_API_KEY,
      model: "anthropic/claude-haiku-4.5",
      system: `You fact-check a draft X post against verified facts. Output ONLY JSON: {"verdict": "pass" | "fail", "problems": string[], "risk": "low" | "medium" | "high"}
Fail if the draft states anything not supported by the facts, invents numbers/names/timelines, or leaks what looks like a secret/file path/email.`,
      user: `Facts:\n${[...facts, ...factRefs].map((f) => `- ${f}`).join("\n")}\n\nDraft:\n${newText}`,
      maxTokens: 300,
    });
    await client.from("model_runs").insert([
      { stage: "regenerate", model: "openai/gpt-5-mini", input_tokens: 0, output_tokens: 0, cost_usd: out.costUsd },
      { stage: "regenerate", model: "anthropic/claude-haiku-4.5", input_tokens: 0, output_tokens: 0, cost_usd: vout.costUsd },
    ]);
    if (vout.data.verdict !== "pass") {
      return err(c, `verifier rejected regeneration: ${((vout.data.problems as string[]) ?? []).join("; ") || "unsupported claims"}`, 422);
    }
    const risk = ["low", "medium", "high"].includes(vout.data.risk as string) ? (vout.data.risk as string) : "low";

    const { error: upErr } = await client
      .from("drafts")
      .update({ text: newText, chars_weighted: newText.length, risk, status: "needs_review" })
      .eq("id", id);
    if (upErr) return err(c, upErr.message);
    if (refs?.length) {
      await client.from("refinement_requests").update({ status: "applied" }).in("id", refs.map((r) => r.id));
    }
    return c.json({ ok: true, text: newText, risk, cost_usd: out.costUsd + vout.costUsd });
  } catch (e) {
    return err(c, `regenerate failed: ${(e as Error).message}`, 502);
  }
});

// ---------- asset review lifecycle ----------
app.post("/api/assets/:id/review", async (c) => {
  const client = sb(c);
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  if (!["approve", "reject"].includes(body.action)) return err(c, "action must be approve or reject", 400);
  const source = ["extension", "dashboard"].includes(body.source) ? body.source : null;

  const { data: asset } = await client.from("assets").select("id, review_status, deleted_at").eq("id", id).single();
  if (!asset) return err(c, "asset not found", 404);
  if (asset.deleted_at || asset.review_status === "deleted") return err(c, "asset permanently deleted", 410);

  const now = new Date();
  const updates: Record<string, unknown> =
    body.action === "approve"
      ? { review_status: "approved", reviewed_at: now.toISOString(), deletion_due_at: null, review_source: source }
      : {
          review_status: "rejected",
          reviewed_at: now.toISOString(),
          deletion_due_at: new Date(now.getTime() + 24 * 3600000).toISOString(), // 24h undo window
          review_source: source,
        };
  const { error } = await client.from("assets").update(updates).eq("id", id);
  if (error) return err(c, error.message);
  return c.json({ ok: true, review_status: updates.review_status, deletion_due_at: updates.deletion_due_at ?? null });
});

app.post("/api/assets/:id/undo-reject", async (c) => {
  const client = sb(c);
  const id = c.req.param("id");
  const { data: asset } = await client.from("assets").select("id, review_status, deletion_due_at, deleted_at").eq("id", id).single();
  if (!asset) return err(c, "asset not found", 404);
  if (asset.deleted_at || asset.review_status === "deleted") return err(c, "too late — binary already deleted", 410);
  if (asset.review_status !== "rejected") return err(c, "asset is not rejected", 409);
  if (asset.deletion_due_at && new Date(asset.deletion_due_at) < new Date()) {
    return err(c, "undo window expired", 409);
  }
  const { error } = await client
    .from("assets")
    .update({ review_status: "pending_review", reviewed_at: null, deletion_due_at: null })
    .eq("id", id);
  if (error) return err(c, error.message);
  return c.json({ ok: true, review_status: "pending_review" });
});

// rejected-asset purge — called from the daily cron
async function purgeRejectedAssets(env: Bindings): Promise<number> {
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  const { data: due } = await client
    .from("assets")
    .select("id, storage_path")
    .eq("review_status", "rejected")
    .lt("deletion_due_at", new Date().toISOString())
    .is("deleted_at", null)
    .limit(50);
  let purged = 0;
  for (const a of due ?? []) {
    const { error: rmErr } = await client.storage.from("assets").remove([a.storage_path]);
    if (!rmErr) {
      await client.from("assets").update({ review_status: "deleted", deleted_at: new Date().toISOString() }).eq("id", a.id);
      purged++;
    }
  }
  return purged;
}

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

// public lead capture — freebie landing page. no auth, but validated + minimal.
// ---------- events ingestion (VS Code extension + CLI) ----------
const EVENT_SOURCES = ["note", "commit", "test", "snap", "moment"] as const;

app.post("/api/events", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return err(c, "invalid json body", 400);
  const { source, payload, project } = body as {
    source?: string;
    payload?: Record<string, unknown>;
    project?: string;
  };
  if (!source || !EVENT_SOURCES.includes(source as (typeof EVENT_SOURCES)[number])) {
    return err(c, `source must be one of: ${EVENT_SOURCES.join(", ")}`, 400);
  }
  if (!payload || typeof payload !== "object") return err(c, "payload object required", 400);
  if (!project || typeof project !== "string") return err(c, "project required", 400);

  const userId = c.get("userId") as string;
  const client = sb(c);

  // per-project permission: extension-tracked events must belong to a tracked project
  const { data: tp } = await client
    .from("tracked_projects")
    .select("status")
    .eq("user_id", userId)
    .eq("project", project)
    .maybeSingle();
  if (!tp) return err(c, "project not registered — track it first via /api/tracked-projects", 403);
  if (tp.status === "never") return err(c, "project is on the never-track list", 403);
  if (tp.status === "paused") return c.json({ ok: true, skipped: "paused" });

  // size guard — extension signals are metadata only, never file contents
  const payloadStr = JSON.stringify(payload);
  if (payloadStr.length > 8000) return err(c, "payload too large (max 8kb) — contents are never allowed", 413);

  const { data, error: insErr } = await client
    .from("events")
    .insert({ source: source === "moment" ? "note" : source, payload, project })
    .select("id")
    .single();
  if (insErr) return err(c, insErr.message);
  return c.json({ ok: true, id: data.id });
});

// ---------- tracked projects (extension permission model) ----------
app.get("/api/tracked-projects", async (c) => {
  const userId = c.get("userId") as string;
  const { data, error: qErr } = await sb(c)
    .from("tracked_projects")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (qErr) return err(c, qErr.message);
  return c.json({ projects: data });
});

app.post("/api/tracked-projects", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { project, status, screenshot_mode } = (body ?? {}) as { project?: string; status?: string; screenshot_mode?: string };
  if (!project || !["tracked", "never", "paused"].includes(status ?? "")) {
    return err(c, "project + status (tracked|never|paused) required", 400);
  }
  if (screenshot_mode !== undefined && !["off", "candidate_review", "auto_upload"].includes(screenshot_mode)) {
    return err(c, "screenshot_mode must be off|candidate_review|auto_upload", 400);
  }
  const userId = c.get("userId") as string;
  // screenshot_mode updates must never clobber an existing mode when the caller only means status —
  // merge with the current row first.
  const { data: existing } = await sb(c)
    .from("tracked_projects")
    .select("screenshot_mode")
    .eq("user_id", userId)
    .eq("project", project)
    .maybeSingle();
  const mergedMode = screenshot_mode ?? (existing as { screenshot_mode?: string } | null)?.screenshot_mode ?? "off";
  const { data, error: upErr } = await sb(c)
    .from("tracked_projects")
    .upsert(
      { user_id: userId, project, status, screenshot_mode: mergedMode, updated_at: new Date().toISOString() },
      { onConflict: "user_id,project" }
    )
    .select()
    .single();
  if (upErr) return err(c, upErr.message);
  return c.json({ ok: true, project: data });
});

// lightweight liveness ping from the extension — not an event, never enters the pipeline
app.post("/api/extension-heartbeat", async (c) => {
  const body = await c.req.json().catch(() => null);
  const project = typeof body?.project === "string" ? body.project : null;
  if (!project) return err(c, "project required", 400);
  const userId = c.get("userId") as string;
  const { error: upErr } = await sb(c)
    .from("tracked_projects")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("project", project);
  if (upErr) return err(c, upErr.message);
  return c.json({ ok: true });
});

// ---------- extension connection status (dashboard indicator) ----------
app.get("/api/extension-status", async (c) => {
  const userId = c.get("userId") as string;
  const client = sb(c);
  const { data: projects } = await client
    .from("tracked_projects")
    .select("project, status, last_seen_at")
    .eq("user_id", userId);
  // latest event per project — events carry the project name in the project column
  const { data: events } = await client
    .from("events")
    .select("project, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  const lastSeen: Record<string, string> = {};
  for (const e of events ?? []) {
    if (e.project && !lastSeen[e.project]) lastSeen[e.project] = e.created_at;
  }
  return c.json({
    projects: (projects ?? []).map((p) => ({
      project: p.project,
      status: p.status,
      last_event_at: lastSeen[p.project] ?? null,
      last_seen_at: (p as { last_seen_at?: string | null }).last_seen_at ?? null,
    })),
  });
});

app.post("/api/public/lead", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err(c, "valid email required", 400);
  const client = sb(c);
  const { error } = await client.from("leads").insert({
    email,
    resource: typeof body.resource === "string" ? body.resource.slice(0, 100) : "default",
    utm_source: typeof body.utm_source === "string" ? body.utm_source.slice(0, 100) : null,
    utm_medium: typeof body.utm_medium === "string" ? body.utm_medium.slice(0, 100) : null,
    utm_campaign: typeof body.utm_campaign === "string" ? body.utm_campaign.slice(0, 100) : null,
  });
  if (error) return err(c, error.message);
  return c.json({ ok: true });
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


// ---------- radar: swipe file (manual import v0) ----------
app.get("/api/swipe", async (c) => {
  const client = sb(c);
  const { data, error: qErr } = await client
    .from("swipe_items")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(300);
  if (qErr) return err(c, qErr.message);
  // attach latest analysis per item
  const ids = (data ?? []).map((d) => d.id);
  let analyses: Record<string, unknown> = {};
  if (ids.length > 0) {
    const { data: an } = await client
      .from("intel_analysis")
      .select("swipe_item_id, analysis, created_at")
      .in("swipe_item_id", ids)
      .order("created_at", { ascending: false });
    for (const row of an ?? []) {
      if (!analyses[row.swipe_item_id]) analyses[row.swipe_item_id] = row.analysis;
    }
  }
  return c.json({ items: (data ?? []).map((d) => ({ ...d, analysis: analyses[d.id] ?? null })) });
});

app.post("/api/swipe", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { url, text, tags, notes } = (body ?? {}) as {
    url?: string; text?: string; tags?: string[]; notes?: string;
  };
  if (!text || text.trim().length < 10) return err(c, "text required (min 10 chars) — paste the post content", 400);
  const parsed = parseManualImport({ url, text });
  const userId = c.get("userId") as string;
  const cleanTags = Array.isArray(tags)
    ? tags.filter((t) => typeof t === "string").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 10)
    : [];
  const { data, error: insErr } = await sb(c)
    .from("swipe_items")
    .insert({
      user_id: userId,
      url: parsed.url,
      text: parsed.text.slice(0, 5000),
      author_handle: parsed.authorHandle,
      tags: cleanTags,
      notes: notes?.slice(0, 1000) ?? null,
    })
    .select()
    .single();
  if (insErr) return err(c, insErr.message);
  return c.json({ ok: true, item: data });
});

app.patch("/api/swipe/:id", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { tags, notes, status } = (body ?? {}) as { tags?: string[]; notes?: string; status?: string };
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (Array.isArray(tags)) {
    patch.tags = tags.filter((t) => typeof t === "string").map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 10);
  }
  if (notes !== undefined) patch.notes = notes?.slice(0, 1000) ?? null;
  if (status && ["saved", "archived"].includes(status)) patch.status = status;
  const { data, error: upErr } = await sb(c)
    .from("swipe_items")
    .update(patch)
    .eq("id", c.req.param("id"))
    .select()
    .single();
  if (upErr) return err(c, upErr.message);
  return c.json({ ok: true, item: data });
});

app.delete("/api/swipe/:id", async (c) => {
  const { error: delErr } = await sb(c).from("swipe_items").delete().eq("id", c.req.param("id"));
  if (delErr) return err(c, delErr.message);
  return c.json({ ok: true });
});

app.post("/api/swipe/:id/analyze", async (c) => {
  if (!c.env.OPENROUTER_API_KEY) return err(c, "analysis not configured — OPENROUTER_API_KEY missing on api", 503);
  const client = sb(c);
  const { data: item, error: qErr } = await client
    .from("swipe_items")
    .select("id, text")
    .eq("id", c.req.param("id"))
    .single();
  if (qErr || !item) return err(c, "swipe item not found", 404);

  try {
    const { analysis, costUsd, model } = await analyzeWithOpenRouter({
      apiKey: c.env.OPENROUTER_API_KEY,
      model: "anthropic/claude-haiku-4.5",
      postText: item.text,
    });
    const userId = c.get("userId") as string;
    const { error: insErr } = await client.from("intel_analysis").insert({
      user_id: userId,
      swipe_item_id: item.id,
      analysis: { ...analysis, _cost_usd: costUsd, _model: model },
    });
    if (insErr) return err(c, insErr.message);
    await client.from("model_runs").insert({ stage: "swipe_analysis", model, cost_usd: costUsd });
    return c.json({ ok: true, analysis, cost_usd: costUsd });
  } catch (e) {
    return err(c, `analysis failed: ${(e as Error).message}`, 502);
  }
});


// ---------- radar v1: sources + ingestion ----------
app.get("/api/radar/sources", async (c) => {
  const { data, error: qErr } = await sb(c).from("intel_sources").select("*").order("created_at", { ascending: false });
  if (qErr) return err(c, qErr.message);
  return c.json({ sources: data ?? [] });
});

app.post("/api/radar/sources", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { kind, handle, query, label } = (body ?? {}) as { kind?: string; handle?: string; query?: string; label?: string };
  if (!kind || !["account", "query"].includes(kind)) return err(c, "kind must be account|query", 400);
  if (kind === "account" && !handle) return err(c, "handle required for account source", 400);
  if (kind === "query" && !query) return err(c, "query required for query source", 400);
  const userId = c.get("userId") as string;
  const { data, error: insErr } = await sb(c)
    .from("intel_sources")
    .insert({
      user_id: userId,
      kind,
      handle: handle?.replace(/^@/, "").slice(0, 30) ?? null,
      query: query?.slice(0, 200) ?? null,
      label: label?.slice(0, 80) ?? null,
    })
    .select()
    .single();
  if (insErr) return err(c, insErr.message);
  return c.json({ ok: true, source: data });
});

app.patch("/api/radar/sources/:id", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { active } = (body ?? {}) as { active?: boolean };
  if (typeof active !== "boolean") return err(c, "active (boolean) required", 400);
  const { data, error: upErr } = await sb(c).from("intel_sources").update({ active }).eq("id", c.req.param("id")).select().single();
  if (upErr) return err(c, upErr.message);
  return c.json({ ok: true, source: data });
});

app.delete("/api/radar/sources/:id", async (c) => {
  const { error: delErr } = await sb(c).from("intel_sources").delete().eq("id", c.req.param("id"));
  if (delErr) return err(c, delErr.message);
  return c.json({ ok: true });
});

// shared ingestion logic — manual endpoint + cron use the same runner
async function runIngestion(env: Bindings): Promise<{ fetched: number; inserted: number; cost: number; skipped?: string }> {
  if (!env.INTEL_API_KEY) throw new Error("INTEL_API_KEY not configured — add provider key as worker secret");
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);

  // cost cap: sum this month's fetch runs (single-user system)
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const { data: runs } = await client.from("intel_fetch_runs").select("cost_usd").gte("started_at", monthStart.toISOString());
  const spent = (runs ?? []).reduce((a, r) => a + (Number(r.cost_usd) || 0), 0);
  if (capExceeded(spent)) return { fetched: 0, inserted: 0, cost: 0, skipped: `monthly cap $${MONTHLY_CAP_USD} reached (spent $${spent.toFixed(3)})` };

  const { data: sources } = await client.from("intel_sources").select("*").eq("active", true);
  if (!sources || sources.length === 0) return { fetched: 0, inserted: 0, cost: 0, skipped: "no active sources" };

  const provider = new TwitterApiIoProvider(env.INTEL_API_KEY, env.INTEL_PROVIDER_URL);
  const { data: run } = await client.from("intel_fetch_runs").insert({ user_id: sources[0].user_id, status: "running" }).select().single();

  let fetched = 0;
  let inserted = 0;
  try {
    for (const src of sources) {
      const items = await provider.fetch({
        kind: src.kind === "account" ? "account" : "search",
        value: src.kind === "account" ? src.handle : src.query,
        limit: 20,
      });
      fetched += items.length;
      if (items.length === 0) continue;
      const ids = items.map((i) => i.externalId);
      const { data: existing } = await client.from("intel_items").select("external_id").eq("user_id", src.user_id).in("external_id", ids);
      const existingSet = new Set((existing ?? []).map((e) => e.external_id));
      const fresh = dedupeItems(items, existingSet);
      if (fresh.length > 0) {
        const rows = fresh.map((i) => ({
          user_id: src.user_id,
          source_id: src.id,
          external_id: i.externalId,
          author_handle: i.authorHandle,
          url: i.url,
          text: i.text.slice(0, 5000),
          posted_at: i.postedAt ?? null,
          metrics: i.metrics ?? {},
        }));
        const { error: insErr } = await client.from("intel_items").upsert(rows, { onConflict: "user_id,external_id", ignoreDuplicates: true });
        if (!insErr) inserted += fresh.length;
      }
    }
    const cost = estimateCost(fetched);
    await client.from("intel_fetch_runs").update({ finished_at: new Date().toISOString(), items_fetched: fetched, cost_usd: cost, status: "ok" }).eq("id", run.id);
    return { fetched, inserted, cost };
  } catch (e) {
    await client.from("intel_fetch_runs").update({ finished_at: new Date().toISOString(), items_fetched: fetched, status: "error", error: (e as Error).message }).eq("id", run.id);
    throw e;
  }
}

app.post("/api/radar/fetch", async (c) => {
  try {
    const result = await runIngestion(c.env);
    return c.json({ ok: true, ...result });
  } catch (e) {
    return err(c, (e as Error).message, 502);
  }
});

app.get("/api/radar/fetch-runs", async (c) => {
  const { data, error: qErr } = await sb(c).from("intel_fetch_runs").select("*").order("started_at", { ascending: false }).limit(20);
  if (qErr) return err(c, qErr.message);
  return c.json({ runs: data ?? [] });
});

app.get("/api/radar/feed", async (c) => {
  const status = c.req.query("status") ?? "new";
  const client = sb(c);
  let q = client.from("intel_items").select("*").order("created_at", { ascending: false }).limit(100);
  if (status !== "all") q = q.eq("status", status);
  const { data, error: qErr } = await q;
  if (qErr) return err(c, qErr.message);
  return c.json({ items: data ?? [] });
});

app.post("/api/radar/items/:id/action", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { action } = (body ?? {}) as { action?: string };
  if (!action || !["save", "ignore", "pain", "competitor"].includes(action)) {
    return err(c, "action must be save|ignore|pain|competitor", 400);
  }
  const client = sb(c);
  const userId = c.get("userId") as string;
  const { data: item, error: qErr } = await client.from("intel_items").select("*").eq("id", c.req.param("id")).single();
  if (qErr || !item) return err(c, "item not found", 404);

  const statusMap: Record<string, string> = { save: "saved", ignore: "ignored", pain: "pain", competitor: "competitor" };
  const { error: upErr } = await client.from("intel_items").update({ status: statusMap[action] }).eq("id", item.id);
  if (upErr) return err(c, upErr.message);

  // save also copies into the swipe file
  if (action === "save") {
    const { error: swErr } = await client.from("swipe_items").insert({
      user_id: userId,
      intel_item_id: item.id,
      url: item.url,
      text: item.text,
      author_handle: item.author_handle,
      tags: [],
    });
    if (swErr) return err(c, swErr.message);
  }
  return c.json({ ok: true });
});

// ---------- radar v2: patterns + weekly digest ----------
app.get("/api/radar/patterns", async (c) => {
  const client = sb(c);
  const { data: rows, error: qErr } = await client.from("intel_analysis").select("analysis").order("created_at", { ascending: false }).limit(200);
  if (qErr) return err(c, qErr.message);
  const stats = aggregateAnalysis(rows ?? []);
  const { data: latest } = await client.from("intel_reports").select("*").eq("kind", "weekly_digest").order("created_at", { ascending: false }).limit(1);
  return c.json({ stats, latest_digest: latest?.[0] ?? null });
});

app.post("/api/radar/digest", async (c) => {
  if (!c.env.OPENROUTER_API_KEY) return err(c, "OPENROUTER_API_KEY missing on api", 503);
  const client = sb(c);
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();

  const { data: analyses } = await client.from("intel_analysis").select("analysis, created_at").gte("created_at", since).limit(60);
  const { data: painItems } = await client.from("intel_items").select("text, author_handle").eq("status", "pain").gte("created_at", since).limit(20);
  const { data: compItems } = await client.from("intel_items").select("text, author_handle").eq("status", "competitor").gte("created_at", since).limit(20);

  const payload = {
    analyzed_posts: (analyses ?? []).map((a) => a.analysis),
    pain_points: painItems ?? [],
    competitor_moves: compItems ?? [],
  };
  if ((analyses ?? []).length === 0 && (painItems ?? []).length === 0) {
    return err(c, "not enough data this week — analyze swipe items or mark feed items first", 400);
  }

  try {
    const { data, costUsd } = await llmJson({
      apiKey: c.env.OPENROUTER_API_KEY,
      model: "anthropic/claude-haiku-4.5",
      system: DIGEST_SYSTEM,
      user: JSON.stringify(payload),
      maxTokens: 2000,
    });
    const userId = c.get("userId") as string;
    const now = new Date();
    const weekAgo = new Date(Date.now() - 7 * 86400_000);
    const { data: report, error: insErr } = await client.from("intel_reports").insert({
      user_id: userId,
      kind: "weekly_digest",
      period_start: weekAgo.toISOString().slice(0, 10),
      period_end: now.toISOString().slice(0, 10),
      report: { ...data, _cost_usd: costUsd },
    }).select().single();
    if (insErr) return err(c, insErr.message);
    await client.from("model_runs").insert({ stage: "radar_digest", model: "anthropic/claude-haiku-4.5", cost_usd: costUsd });
    return c.json({ ok: true, digest: report });
  } catch (e) {
    return err(c, `digest failed: ${(e as Error).message}`, 502);
  }
});

// ---------- radar v3: create angle from swipe item -> pipeline event ----------
app.post("/api/swipe/:id/angle", async (c) => {
  if (!c.env.OPENROUTER_API_KEY) return err(c, "OPENROUTER_API_KEY missing on api", 503);
  const body = await c.req.json().catch(() => null);
  const { facts } = (body ?? {}) as { facts?: string };
  if (!facts || facts.trim().length < 10) return err(c, "facts required (min 10 chars) — your own verified facts, not the original post", 400);

  const client = sb(c);
  const userId = c.get("userId") as string;
  const { data: item, error: qErr } = await client.from("swipe_items").select("id, text").eq("id", c.req.param("id")).single();
  if (qErr || !item) return err(c, "swipe item not found", 404);
  const { data: an } = await client.from("intel_analysis").select("analysis").eq("swipe_item_id", item.id).order("created_at", { ascending: false }).limit(1);
  const pattern = (an?.[0]?.analysis as Record<string, unknown> | undefined)?.reusable_pattern ?? null;
  if (!pattern) return err(c, "analyze this item first — angle needs the reusable pattern", 400);

  try {
    const { data, costUsd } = await llmJson({
      apiKey: c.env.OPENROUTER_API_KEY,
      model: "anthropic/claude-haiku-4.5",
      system: ANGLE_SYSTEM,
      user: JSON.stringify({ reusable_pattern: pattern, my_facts: facts.trim().slice(0, 1500) }),
      maxTokens: 800,
    });

    // feed into normal pipeline as an event — voice + verification rails apply there
    const { data: event, error: evErr } = await client.from("events").insert({
      source: "note",
      payload: {
        type: "user_note",
        text: `content angle (pattern: ${String(pattern).slice(0, 200)}): ${String(data.angle ?? "").slice(0, 600)} — facts: ${facts.trim().slice(0, 600)} — hooks: ${(Array.isArray(data.hook_options) ? data.hook_options.join(" | ") : "").slice(0, 400)}`,
      },
    }).select().single();
    if (evErr) return err(c, evErr.message);

    const { error: angErr } = await client.from("radar_angles").insert({
      user_id: userId,
      swipe_item_id: item.id,
      facts: facts.trim().slice(0, 1500),
      angle: JSON.stringify(data),
      event_id: event.id,
    });
    if (angErr) return err(c, angErr.message);
    await client.from("model_runs").insert({ stage: "radar_angle", model: "anthropic/claude-haiku-4.5", cost_usd: costUsd });
    return c.json({ ok: true, angle: data, cost_usd: costUsd, note: "pipeline event created — draft will appear after next devlog process run" });
  } catch (e) {
    return err(c, `angle failed: ${(e as Error).message}`, 502);
  }
});


// ---------- phase 6: owned-post metrics snapshots (public data, no official api) ----------
app.post("/api/metrics/snapshot", async (c) => {
  if (!c.env.INTEL_API_KEY) return err(c, "INTEL_API_KEY not configured", 503);
  const client = sb(c);
  // posts that have an x url — fetch their public metrics in batches of 20
  const { data: posts, error: qErr } = await client
    .from("posts")
    .select("id, x_post_url")
    .not("x_post_url", "is", null)
    .neq("status", "rejected")
    .order("updated_at", { ascending: false })
    .limit(50);
  if (qErr) return err(c, qErr.message);
  if (!posts || posts.length === 0) return err(c, "no posts with x_post_url yet — post something and paste its url first", 400);

  const idToPost = new Map<string, string>();
  for (const p of posts) {
    const m = (p.x_post_url as string).match(/status\/(\d+)/);
    if (m) idToPost.set(m[1], p.id);
  }
  const tweetIds = [...idToPost.keys()];
  if (tweetIds.length === 0) return err(c, "no valid tweet ids found in post urls", 400);

  let snapshotted = 0;
  let fetched = 0;
  for (let i = 0; i < tweetIds.length; i += 20) {
    const batch = tweetIds.slice(i, i + 20);
    const res = await fetch(
      `https://api.twitterapi.io/twitter/tweets?tweet_ids=${batch.join(",")}`,
      { headers: { "x-api-key": c.env.INTEL_API_KEY } }
    );
    if (!res.ok) return err(c, `provider ${res.status}`, 502);
    const data = (await res.json()) as { tweets?: Array<Record<string, unknown>> };
    const tweets = data.tweets ?? [];
    fetched += tweets.length;
    for (const t of tweets) {
      const postId = idToPost.get(String(t.id));
      if (!postId) continue;
      const { error: insErr } = await client.from("post_metrics").insert({
        post_id: postId,
        source: "api",
        impressions: (t.viewCount as number) ?? null,
        likes: (t.likeCount as number) ?? null,
        replies: (t.replyCount as number) ?? null,
        reposts: (t.retweetCount as number) ?? null,
        bookmarks: (t.bookmarkCount as number) ?? null,
      });
      if (!insErr) snapshotted++;
    }
  }
  const cost = fetched * 0.00015;
  const userId = c.get("userId") as string;
  await client.from("intel_fetch_runs").insert({ user_id: userId, finished_at: new Date().toISOString(), items_fetched: fetched, cost_usd: cost, status: "ok" });
  return c.json({ ok: true, snapshotted, posts_checked: posts.length, cost_usd: cost, note: "public metrics only — impressions here are public view counts" });
});

// ---------- experiments: feature x engagement correlation ----------
app.get("/api/experiments", async (c) => {
  const client = sb(c);
  // latest metrics per post joined with draft features
  const { data: metrics, error: mErr } = await client
    .from("post_metrics")
    .select("post_id, impressions, likes, replies, reposts, bookmarks, captured_at")
    .order("captured_at", { ascending: false })
    .limit(500);
  if (mErr) return err(c, mErr.message);
  // keep latest snapshot per post
  const latest = new Map<string, Record<string, number>>();
  for (const m of metrics ?? []) {
    if (!latest.has(m.post_id)) latest.set(m.post_id, m as Record<string, number>);
  }
  if (latest.size === 0) return c.json({ experiments: null, note: "no metrics yet — snapshot or enter manually first" });

  const { data: posts } = await client.from("posts").select("id, drafts(id, text, candidate_id, post_candidates(type))").in("id", [...latest.keys()]).neq("status", "rejected");
  // posts -> drafts is many-to-one: PostgREST returns an object (not an array)
  type DraftRel = { id: string; text: string; post_candidates?: { type?: string } | Array<{ type?: string }> | null };
  const draftOf = (p: { drafts?: unknown }): DraftRel | null => {
    const d = p.drafts;
    return Array.isArray(d) ? ((d[0] as DraftRel) ?? null) : ((d as DraftRel) ?? null);
  };
  const { data: links } = await client.from("draft_assets").select("draft_id").in(
    "draft_id",
    (posts ?? []).map((p) => draftOf(p)?.id).filter((x): x is string => Boolean(x))
  );

  const mediaDrafts = new Set((links ?? []).map((l) => l.draft_id));
  type Bucket = { impressions: number; likes: number; replies: number; reposts: number; bookmarks: number; n: number };
  const groups: Record<string, Record<string, Bucket>> = {};

  function add(dim: string, key: string, m: Record<string, number>) {
    groups[dim] ??= {};
    groups[dim][key] ??= { impressions: 0, likes: 0, replies: 0, reposts: 0, bookmarks: 0, n: 0 };
    const b = groups[dim][key];
    b.impressions += m.impressions ?? 0;
    b.likes += m.likes ?? 0;
    b.replies += m.replies ?? 0;
    b.reposts += m.reposts ?? 0;
    b.bookmarks += m.bookmarks ?? 0;
    b.n += 1;
  }

  for (const p of posts ?? []) {
    const m = latest.get(p.id);
    if (!m) continue;
    const draft = draftOf(p);
    if (!draft) continue;
    const candRaw = draft.post_candidates;
    const candType = Array.isArray(candRaw) ? candRaw[0]?.type : candRaw?.type;
    const text = draft.text ?? "";
    add("post_type", candType ?? "unknown", m);
    add("media", mediaDrafts.has(draft.id) ? "with media" : "text only", m);
    add("link", /https?:\/\//.test(text) ? "has link" : "no link", m);
    add("cta", /[?؟]\s*$/.test(text.trim()) || /\?/.test(text.split("\n")[0] ?? "") ? "question hook/cta" : "statement", m);
    add("length", text.length > 200 ? "long (200+)" : "short (<200)", m);
  }

  const experiments = Object.entries(groups).map(([dim, keys]) => ({
    dimension: dim,
    variants: Object.entries(keys).map(([key, b]) => ({
      variant: key,
      posts: b.n,
      avg_impressions: Math.round(b.impressions / b.n),
      avg_likes: Math.round((b.likes / b.n) * 10) / 10,
      avg_replies: Math.round((b.replies / b.n) * 10) / 10,
      engagement_rate: b.impressions > 0 ? Math.round(((b.likes + b.replies + b.reposts + b.bookmarks) / b.impressions) * 1000) / 10 : null,
    })),
  }));
  return c.json({ experiments, posts_analyzed: latest.size });
});

// ---------- policy watch ----------
const POLICY_URLS = [
  "https://developer.x.com/en/developer-terms/policy",
  "https://help.x.com/en/rules-and-policies/x-automation-rules",
];

async function stripHtml(html: string): Promise<string> {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 15000);
}

async function hashText(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function runPolicyCheck(env: Bindings, userId: string): Promise<{ checked: number; alerts: number }> {
  const client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  let checked = 0;
  let alerts = 0;
  for (const url of POLICY_URLS) {
    let text: string;
    try {
      const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 policy-watch/1.0" } });
      if (!res.ok) continue;
      text = await stripHtml(await res.text());
    } catch {
      continue;
    }
    checked++;
    const hash = await hashText(text);
    const { data: lastSnap } = await client
      .from("policy_snapshots")
      .select("content_hash, excerpt")
      .eq("url", url)
      .order("fetched_at", { ascending: false })
      .limit(1);

    const changed = !lastSnap?.[0] ? false : lastSnap[0].content_hash !== hash;
    await client.from("policy_snapshots").insert({ user_id: userId, url, content_hash: hash, excerpt: text.slice(0, 2000) });

    if (changed && env.OPENROUTER_API_KEY && lastSnap?.[0]) {
      try {
        const { data: summary } = await llmJson({
          apiKey: env.OPENROUTER_API_KEY,
          model: "anthropic/claude-haiku-4.5",
          system: `You monitor policy pages for a solo dev whose tool posts to X manually via intent links (no automation, no api writes).
Summarize what CHANGED on this page and whether it matters for manual intent-link posting tools.
Return strict JSON: { "what_changed": string, "relevance": "high"|"medium"|"low", "action_needed": string, "confidence": string }
If you cannot tell what changed from content alone, say so honestly in what_changed. Never make compliance decisions — flag for human review.`,
          user: `URL: ${url}\n\nCURRENT CONTENT (excerpt):\n${text.slice(0, 6000)}\n\nPREVIOUS CONTENT (excerpt):\n${(lastSnap[0].excerpt ?? "").slice(0, 6000)}`,
          maxTokens: 600,
        });
        await client.from("policy_alerts").insert({
          user_id: userId,
          url,
          diff_excerpt: text.slice(0, 1000),
          summary,
        });
        alerts++;
      } catch (e) {
        console.error("policy summary failed:", (e as Error).message);
      }
    }
  }
  return { checked, alerts };
}

app.post("/api/policy/check", async (c) => {
  const userId = c.get("userId") as string;
  const result = await runPolicyCheck(c.env, userId);
  return c.json({ ok: true, ...result });
});

app.get("/api/policy/alerts", async (c) => {
  const client = sb(c);
  const { data, error: qErr } = await client.from("policy_alerts").select("*").order("created_at", { ascending: false }).limit(20);
  if (qErr) return err(c, qErr.message);
  const { data: snaps } = await client.from("policy_snapshots").select("url, fetched_at").order("fetched_at", { ascending: false }).limit(4);
  return c.json({ alerts: data ?? [], last_check: snaps?.[0]?.fetched_at ?? null });
});

app.post("/api/policy/alerts/:id/review", async (c) => {
  const { error: upErr } = await sb(c).from("policy_alerts").update({ reviewed: true }).eq("id", c.req.param("id"));
  if (upErr) return err(c, upErr.message);
  return c.json({ ok: true });
});

// ---------- engagement workspace ----------
app.get("/api/engagement", async (c) => {
  const { data, error: qErr } = await sb(c).from("engagement_items").select("*").order("created_at", { ascending: false }).limit(50);
  if (qErr) return err(c, qErr.message);
  return c.json({ items: data ?? [] });
});

app.post("/api/engagement", async (c) => {
  if (!c.env.OPENROUTER_API_KEY) return err(c, "OPENROUTER_API_KEY missing", 503);
  const body = await c.req.json().catch(() => null);
  const { input_text, context } = (body ?? {}) as { input_text?: string; context?: string };
  if (!input_text || input_text.trim().length < 10) return err(c, "input_text required — paste the comment/thread (min 10 chars)", 400);

  const client = sb(c);
  const userId = c.get("userId") as string;
  // voice examples: recent approved drafts — real style reference
  const { data: approved } = await client.from("drafts").select("text").eq("status", "approved").order("created_at", { ascending: false }).limit(6);
  const voiceExamples = (approved ?? []).map((d) => d.text).join("\n---\n");

  try {
    const { data, costUsd } = await llmJson({
      apiKey: c.env.OPENROUTER_API_KEY,
      model: "anthropic/claude-haiku-4.5",
      system: `You write reply suggestions for a solo dev building in public. Voice: Roman Urdu/English mixed, casual, honest, no fluff.
${voiceExamples ? `STYLE EXAMPLES (their approved posts):\n${voiceExamples.slice(0, 2000)}\n` : ""}
Given a comment/thread they want to reply to, write 3 reply options: (1) value-add insight, (2) genuine question, (3) shared-experience.
Rules: never sycophantic openers, never generic. Each reply under 200 chars. Replies are SUGGESTIONS — human edits and posts manually.
Return strict JSON: { "replies": [{"kind": "insight"|"question"|"shared", "text": string}] }`,
      user: `comment/thread to reply to:\n${input_text.trim().slice(0, 2000)}${context ? `\n\nextra context: ${context.slice(0, 500)}` : ""}`,
      maxTokens: 700,
    });
    const { data: item, error: insErr } = await client.from("engagement_items").insert({
      user_id: userId,
      input_text: input_text.trim().slice(0, 2000),
      context: context?.slice(0, 500) ?? null,
      suggestions: data,
    }).select().single();
    if (insErr) return err(c, insErr.message);
    await client.from("model_runs").insert({ stage: "swipe_analysis", model: "engagement-reply", cost_usd: costUsd });
    return c.json({ ok: true, item });
  } catch (e) {
    return err(c, `suggestion failed: ${(e as Error).message}`, 502);
  }
});

app.patch("/api/engagement/:id", async (c) => {
  const body = await c.req.json().catch(() => null);
  const { status } = (body ?? {}) as { status?: string };
  if (!status || !["used", "dismissed", "new"].includes(status)) return err(c, "status must be used|dismissed|new", 400);
  const { error: upErr } = await sb(c).from("engagement_items").update({ status }).eq("id", c.req.param("id"));
  if (upErr) return err(c, upErr.message);
  return c.json({ ok: true });
});

// ---------- weekly review generator ----------
app.get("/api/weekly-review", async (c) => {
  const { data } = await sb(c).from("intel_reports").select("*").eq("kind", "weekly_review").order("created_at", { ascending: false }).limit(1);
  return c.json({ review: data?.[0] ?? null });
});

app.post("/api/weekly-review", async (c) => {
  if (!c.env.OPENROUTER_API_KEY) return err(c, "OPENROUTER_API_KEY missing", 503);
  const client = sb(c);
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();

  const { data: events } = await client.from("events").select("payload").gte("created_at", since).limit(300);
  const { data: posts } = await client.from("posts").select("id, updated_at").gte("updated_at", since);
  const { data: metrics } = await client.from("post_metrics").select("post_id, impressions, likes").order("captured_at", { ascending: false }).limit(100);
  const { data: costs } = await client.from("model_runs").select("cost_usd").gte("created_at", since);
  const { data: drafts } = await client.from("drafts").select("status").gte("created_at", since);

  const momentCounts: Record<string, number> = {};
  for (const e of events ?? []) {
    const t = ((e.payload as Record<string, unknown>)?.type as string) ?? "unknown";
    momentCounts[t] = (momentCounts[t] ?? 0) + 1;
  }
  const weekCost = (costs ?? []).reduce((a, r) => a + Number(r.cost_usd), 0);
  const draftStats = { total: (drafts ?? []).length, approved: (drafts ?? []).filter((d) => d.status === "approved").length, rejected: (drafts ?? []).filter((d) => d.status === "rejected").length };
  const bestPost = (metrics ?? []).sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))[0] ?? null;

  const payload = {
    moments_by_type: momentCounts,
    posts_published: (posts ?? []).length,
    best_post_likes: bestPost?.likes ?? null,
    llm_cost_usd: Math.round(weekCost * 1000) / 1000,
    drafts: draftStats,
  };

  try {
    const { data, costUsd } = await llmJson({
      apiKey: c.env.OPENROUTER_API_KEY,
      model: "anthropic/claude-haiku-4.5",
      system: `You write a weekly build-in-public review for a solo dev. Given their week's activity stats, produce an honest review.
Return strict JSON: {
  "week_summary": string,        // 2-3 lines, honest not motivational fluff
  "shipped": string,             // what evidence says got built
  "best_post_note": string,      // what worked content-wise, or honest "not enough data"
  "cost_note": string,           // is the cost reasonable for value
  "lesson": string,              // one concrete lesson from the numbers
  "next_focus": string           // one specific actionable focus for next week
}
Never invent activity that stats don't show. If week was quiet, say so plainly.`,
      user: JSON.stringify(payload),
      maxTokens: 800,
    });
    const userId = c.get("userId") as string;
    const now = new Date();
    const { data: report, error: insErr } = await client.from("intel_reports").insert({
      user_id: userId,
      kind: "weekly_review",
      period_start: new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10),
      period_end: now.toISOString().slice(0, 10),
      report: { ...data, _stats: payload, _cost_usd: costUsd },
    }).select().single();
    if (insErr) return err(c, insErr.message);
    await client.from("model_runs").insert({ stage: "radar_digest", model: "weekly-review", cost_usd: costUsd });
    return c.json({ ok: true, review: report });
  } catch (e) {
    return err(c, `review failed: ${(e as Error).message}`, 502);
  }
});

export default {
  fetch: app.fetch,
  // daily ingestion cron — same runner as manual /api/radar/fetch
  async scheduled(_event: unknown, env: Bindings): Promise<void> {
    try {
      await runIngestion(env);
    } catch (e) {
      console.error("radar cron ingestion failed:", (e as Error).message);
    }
    // policy watch — cheap html fetch, alert only on actual change
    try {
      const client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
      const { data: anyRun } = await client.from("intel_fetch_runs").select("user_id").limit(1);
      if (anyRun?.[0]) await runPolicyCheck(env, anyRun[0].user_id);
    } catch (e) {
      console.error("policy cron failed:", (e as Error).message);
    }
    // rejected-asset purge — binaries removed after the 24h undo window
    try {
      const purged = await purgeRejectedAssets(env);
      if (purged > 0) console.log(`purged ${purged} rejected asset(s)`);
    } catch (e) {
      console.error("asset purge failed:", (e as Error).message);
    }
  },
};
