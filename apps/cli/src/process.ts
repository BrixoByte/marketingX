import { openRouterProvider, withFallback, runPipeline, qaScreenshot } from "@marketingx/llm";
import { loadVoiceProfile } from "@marketingx/llm";
import { scanText, blocksLlm } from "@marketingx/safety";
import { trigramSimilarity, resolveCategory } from "@marketingx/core";
import { getSupabase } from "./supabase.js";

// OpenRouter model ids — cheap model for understand/verify, better model for writing.
// Override via env if needed.
const CHEAP_MODEL = process.env.MARKETINGX_CHEAP_MODEL ?? "anthropic/claude-haiku-4.5";
const WRITE_MODEL = process.env.MARKETINGX_WRITE_MODEL ?? "openai/gpt-5-mini";

export async function processEvents(limit = 10) {
  const openrouterKey = process.env.OPENROUTER_API_KEY;
  if (!openrouterKey) {
    console.error("Need OPENROUTER_API_KEY in .env.local");
    process.exit(1);
  }

  const cheap = openRouterProvider(openrouterKey, CHEAP_MODEL);
  const writer0 = openRouterProvider(openrouterKey, WRITE_MODEL);
  const understander = withFallback(cheap, writer0);
  const writer = withFallback(writer0, cheap);
  const verifier = cheap;

  const sb = getSupabase();

  // events not yet turned into candidates
  const { data: events, error } = await sb
    .from("events")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error("fetch failed:", error.message);
    process.exit(1);
  }

  const { data: existing } = await sb.from("post_candidates").select("event_id");
  const done = new Set((existing ?? []).map((r) => r.event_id));
  const pending = (events ?? []).filter((e) => !done.has(e.id)).slice(0, limit);

  if (pending.length === 0) {
    console.log("no new events to process");
    return;
  }
  console.log(`processing ${pending.length} event(s)...`);

  // recent draft texts for duplicate detection (last 30 days)
  const { data: recentDrafts } = await sb
    .from("drafts")
    .select("text")
    .gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString())
    .order("created_at", { ascending: false })
    .limit(200);
  const recentTexts = (recentDrafts ?? []).map((r) => r.text as string);

  // voice profile: author's real posts from voice-profile.md + recent user-edited drafts
  const voiceExamples = loadVoiceProfile();
  const { data: editFeedback } = await sb
    .from("feedback")
    .select("draft_id, drafts(text)")
    .eq("action", "edit")
    .order("created_at", { ascending: false })
    .limit(8);
  const editedDrafts = (editFeedback ?? [])
    .map((f) => (Array.isArray(f.drafts) ? f.drafts[0]?.text : (f.drafts as { text?: string } | null)?.text))
    .filter((t): t is string => typeof t === "string" && t.length > 20);
  if (voiceExamples.length > 0) console.log(`voice profile: ${voiceExamples.length} example posts loaded`);
  if (editedDrafts.length > 0) console.log(`voice tuning: ${editedDrafts.length} edited draft(s) as style signal`);

  let draftsCreated = 0;
  for (const event of pending) {
    const text = JSON.stringify(event.payload);

    // routine auto-capture noise (Devin session counters): skip without an LLM call
    if ((event.payload as { kind?: string })?.kind === "devin_session_activity") {
      await sb.from("post_candidates").insert({ event_id: event.id, type: "skip", facts: [], confidence: 0, status: "rejected" });
      continue;
    }

    // deterministic pre-LLM safety scan
    const scan = scanText(text);
    if (blocksLlm(scan)) {
      console.warn(`SKIP ${event.id.slice(0, 8)}: severe secret detected, never sent to LLM`);
      await sb.from("post_candidates").insert({
        event_id: event.id,
        type: "skip",
        facts: [],
        confidence: 0,
        status: "rejected",
      });
      continue;
    }

    const output = await runPipeline(
      understander,
      writer,
      verifier,
      {
        source: event.source,
        payload: event.payload,
        project: event.project,
      },
      { examples: voiceExamples, editedDrafts }
    );

    // cost logging
    for (const run of output.runs) {
      await sb.from("model_runs").insert({
        stage: run.stage,
        model: run.model,
        input_tokens: run.input_tokens,
        output_tokens: run.output_tokens,
        cost_usd: run.cost_usd,
      });
    }

    if (!output.understanding?.postworthy || output.drafts.length === 0) {
      console.log(`skip ${event.id.slice(0, 8)}: not postworthy`);
      await sb.from("post_candidates").insert({
        event_id: event.id,
        type: "skip",
        facts: output.understanding?.facts ?? [],
        confidence: output.understanding?.confidence ?? 0,
        status: "rejected",
      });
      continue;
    }

    const category = resolveCategory(output.understanding);
    const { data: candidate, error: cErr } = await sb
      .from("post_candidates")
      .insert({
        event_id: event.id,
        type: output.understanding.type,
        category,
        facts: output.understanding.facts,
        confidence: output.understanding.confidence,
        status: "drafted",
      })
      .select("id")
      .single();
    if (cErr || !candidate) {
      console.error("candidate insert failed:", cErr?.message);
      continue;
    }

    for (const d of output.drafts) {
      // duplicate detection: skip if too similar to any recent draft (trigram jaccard)
      if (recentTexts.some((t) => trigramSimilarity(t, d.text) > 0.75)) {
        console.log(`  skipped duplicate draft (similarity > 0.75): "${d.text.slice(0, 50)}..."`);
        continue;
      }
      await sb.from("drafts").insert({
        candidate_id: candidate.id,
        category,
        text: d.text,
        variant: d.variant,
        chars_weighted: d.chars_weighted,
        risk: d.risk,
        status: d.status,
      });
      recentTexts.push(d.text);
      draftsCreated++;
    }
    console.log(`${event.id.slice(0, 8)}: type=${output.understanding.type} conf=${output.understanding.confidence.toFixed(2)} -> ${output.drafts.length} draft(s)`);
  }

  const totalCost = (await sb.from("model_runs").select("cost_usd").gte("created_at", new Date(Date.now() - 86400000).toISOString()))
    .data?.reduce((s, r) => s + Number(r.cost_usd), 0) ?? 0;
  // screenshot QA: vision-check assets not yet QA'd
  const { data: unQa } = await sb.from("assets").select("id, storage_path").is("qa_at", null).limit(5);
  for (const asset of unQa ?? []) {
    try {
      const { data: fileData, error: dlErr } = await sb.storage.from("assets").download(asset.storage_path);
      if (dlErr || !fileData) continue;
      const buf = Buffer.from(await fileData.arrayBuffer());
      const mime = asset.storage_path.endsWith(".png") ? "image/png" : "image/jpeg";
      const { qa, costUsd } = await qaScreenshot(openrouterKey, CHEAP_MODEL, buf.toString("base64"), mime);
      if (qa) {
        // content hash for duplicate detection — stable identity of the image itself
        const { createHash } = await import("node:crypto");
        const contentHash = createHash("sha256").update(buf).digest("hex");
        await sb.from("assets").update({
          qa_readable: qa.readable,
          qa_secrets: qa.secrets_visible,
          qa_notes: qa.notes,
          qa_at: new Date().toISOString(),
          content_hash: contentHash,
        }).eq("id", asset.id);
        // rich analysis row — gallery intelligence
        await sb.from("asset_analysis").upsert({
          asset_id: asset.id,
          asset_type: qa.asset_type ?? "other",
          summary: qa.summary ?? null,
          visible_text: qa.visible_text ?? null,
          contains_secret: qa.secrets_visible,
          readability_score: qa.readability_score ?? null,
          post_relevance: qa.post_relevance ?? null,
          fingerprint: contentHash,
        }, { onConflict: "asset_id" });
        await sb.from("model_runs").insert({
          stage: "vision_qa",
          model: CHEAP_MODEL,
          input_tokens: 0,
          output_tokens: 0,
          cost_usd: costUsd,
        });
        console.log(`asset qa: ${asset.storage_path.slice(-30)} readable=${qa.readable} secrets=${qa.secrets_visible}`);
      }
    } catch (e) {
      console.error(`asset qa failed for ${asset.storage_path}:`, (e as Error).message);
    }
  }

  console.log(`\ndone. ${draftsCreated} draft(s) created. today's llm cost so far: $${totalCost.toFixed(4)}`);
}
