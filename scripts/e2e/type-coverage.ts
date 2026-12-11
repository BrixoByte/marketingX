// Post-type coverage check: does the understand stage classify each post type correctly?
// Runs ONLY the understand LLM stage on grounded synthetic inputs. Writes nothing to the DB.
// Usage (repo root): npx tsx scripts/e2e/type-coverage.ts
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { openRouterProvider, understand } from "@marketingx/llm";

const env = Object.fromEntries(
  readFileSync(resolve(process.cwd(), ".env.local"), "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()])
);
const key = env.OPENROUTER_API_KEY;
if (!key) throw new Error("OPENROUTER_API_KEY missing in .env.local");
const model = process.env.MARKETINGX_CHEAP_MODEL ?? "anthropic/claude-haiku-4.5";
const provider = openRouterProvider(key, model);

type Case = { expect: string; source: string; payload: Record<string, unknown> };

const CASES: Record<string, Case> = {
  progress: {
    expect: "progress",
    source: "note",
    payload: { text: "Radar feed ab pagination ke saath chal raha hai, 40 tweets per page. Next: source filter.", cwd: "marketingX" },
  },
  bug_story: {
    expect: "bug_story",
    source: "note",
    payload: { text: "Spent 2 hours on RLS insert failures. Root cause: server used the publishable key, not the secret key. Fix: switch key.", cwd: "marketingX" },
  },
  feature_shipped: {
    expect: "feature_shipped",
    source: "note",
    payload: { text: "Shipped the swipe file: save any post, auto-analyze its hook and structure. Built because good posts kept getting lost.", cwd: "marketingX" },
  },
  lesson: {
    expect: "lesson",
    source: "note",
    payload: { text: "Lesson: check which API key a client uses before debugging auth for hours. Mine took 2 hours to find.", cwd: "marketingX" },
  },
  decision: {
    expect: "decision",
    source: "note",
    payload: { text: "Chose OpenRouter over direct provider keys: one key for all models and fallback. Tradeoff: small markup on tokens.", cwd: "marketingX" },
  },
  demo: {
    expect: "demo",
    source: "note",
    payload: { text: "Gallery demo: screenshots with secret-risk flags are hidden by default. Visual proof attached in screenshot.", cwd: "marketingX" },
  },
  failure: {
    expect: "failure",
    source: "note",
    payload: { text: "Postmortem: pushed a migration without running it first. Gallery broke for 20 minutes. Still adding a guard.", cwd: "marketingX" },
  },
  milestone: {
    expect: "milestone",
    source: "note",
    payload: { text: "The build-in-public thread hit 1,000 impressions this week. Previous best was 300.", cwd: "marketingX" },
  },
  question_poll: {
    expect: "question_poll",
    source: "note",
    payload: { text: "Open decision for my audience: posts in Roman Urdu, pure English, or mixed? I can't decide.", cwd: "marketingX" },
  },
  before_after: {
    expect: "before_after",
    source: "note",
    payload: { text: "Before: 14 manual steps to get a post out. After: one hotkey, then review in the queue.", cwd: "marketingX" },
  },
  resource_drop: {
    expect: "resource_drop",
    source: "note",
    payload: { text: "Made a free Supabase RLS checklist for indie devs. Sharing it for anyone shipping their first multi-tenant app.", cwd: "marketingX" },
  },
  skip_routine: {
    expect: "skip",
    source: "devin-auto-capture",
    payload: { kind: "moment", moment_type: "focus_block", duration_min: 25, signals: { files: ["a.ts"] } },
  },
};

async function main() {
  const rows: Array<{ name: string; expect: string; got: string; ok: boolean; conf: number; cost: number }> = [];
  let total = 0;
  for (const [name, c] of Object.entries(CASES)) {
    const runs: Array<{ cost_usd: number }> = [];
    const u = await understand(provider, { source: c.source, payload: c.payload, project: "marketingX" } as never, runs as never);
    const got = u ? (u.postworthy ? u.type : "skip") : "parse_error";
    const cost = runs.reduce((a, r) => a + r.cost_usd, 0);
    total += cost;
    rows.push({ name, expect: c.expect, got, ok: got === c.expect, conf: u?.confidence ?? 0, cost });
  }
  console.log("\ncase              expected          got               conf   ok");
  for (const r of rows) {
    console.log(`${r.name.padEnd(18)}${r.expect.padEnd(18)}${r.got.padEnd(18)}${r.conf.toFixed(2).padEnd(7)}${r.ok ? "PASS" : "FAIL"}`);
  }
  const pass = rows.filter((r) => r.ok).length;
  console.log(`\n${pass}/${rows.length} classified as expected · model=${model} · cost≈$${total.toFixed(4)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
