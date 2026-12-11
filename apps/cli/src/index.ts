#!/usr/bin/env node
import { Command } from "commander";
import { simpleGit } from "simple-git";
import { execa } from "execa";
import { copyFile, mkdir, writeFile, chmod } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { getSupabase } from "./supabase.js";
import { processEvents } from "./process.js";

const program = new Command();

program
  .name("devlog")
  .description("Capture development moments for marketingX")
  .version("0.1.0");

function currentProject(): string {
  return basename(process.cwd());
}

async function insertEvent(source: string, payload: Record<string, unknown>) {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("events")
    .insert({ source, payload, project: currentProject() })
    .select("id")
    .single();
  if (error) {
    console.error("Failed to save event:", error.message);
    process.exit(1);
  }
  return data.id as string;
}

program
  .command("note")
  .argument("<text...>", "one line of context (most important input)")
  .description("Save a one-line note about what you just did")
  .action(async (textParts: string[]) => {
    const text = textParts.join(" ");
    const id = await insertEvent("note", { text });
    console.log(`note saved (${id.slice(0, 8)})`);
  });

program
  .command("snap")
  .argument("<path>", "path to screenshot file")
  .description("Attach a screenshot to today's capture")
  .action(async (path: string) => {
    const sb = getSupabase();
    const abs = resolve(path);
    // stage locally first
    await mkdir("assets/raw", { recursive: true });
    const staged = `assets/raw/${Date.now()}-${basename(abs)}`;
    await copyFile(abs, staged);

    // upload to private bucket (redaction happens in pipeline later)
    const storagePath = `${currentProject()}/${randomUUID()}-${basename(abs)}`;
    const file = await import("node:fs/promises").then((fs) => fs.readFile(staged));
    const { error: upErr } = await sb.storage.from("assets").upload(storagePath, file);
    if (upErr) {
      console.error("Upload failed:", upErr.message);
      process.exit(1);
    }

    const eventId = await insertEvent("snap", { asset_path: storagePath });
    await sb.from("assets").insert({
      event_id: eventId,
      storage_path: storagePath,
      redacted: false,
    });
    console.log(`screenshot saved (${storagePath})`);
    console.log("reminder: pipeline will QA this for visible secrets before use");
  });

program
  .command("commit")
  .description("Capture the last commit as a focused event")
  .action(async () => {
    const git = simpleGit();
    const log = await git.log({ maxCount: 1 });
    const latest = log.latest;
    if (!latest) {
      console.error("No commits found in this repo");
      process.exit(1);
    }
    const diffSummary = await git.diffSummary(["HEAD~1", "HEAD"]).catch(() => null);
    const id = await insertEvent("commit", {
      commit_hash: latest.hash,
      text: latest.message,
      diff_summary: diffSummary
        ? `${diffSummary.files.length} files, +${diffSummary.insertions} -${diffSummary.deletions}`
        : "first commit or diff unavailable",
    });
    console.log(`commit captured: ${latest.message.split("\n")[0]} (${id.slice(0, 8)})`);
    console.log("tip: run `devlog note \"what was tricky here\"` for better posts");
  });

program
  .command("test")
  .argument("[cmd...]", "test command to run", "npm test")
  .description("Run tests and capture the result")
  .action(async (cmdParts: string[]) => {
    const cmd = cmdParts.join(" ") || "npm test";
    console.log(`running: ${cmd}`);
    const [bin, ...args] = cmd.split(" ");
    let passed = false;
    let output = "";
    try {
      const result = await execa(bin, args, { reject: false });
      passed = result.exitCode === 0;
      output = (result.stdout + "\n" + result.stderr).slice(-2000);
    } catch (e) {
      output = String(e);
    }
    const id = await insertEvent("test", {
      test_command: cmd,
      test_passed: passed,
      test_output_tail: output,
    });
    console.log(passed ? "tests passed" : "tests FAILED", `(${id.slice(0, 8)})`);
  });

program
  .command("process")
  .option("-l, --limit <n>", "max events to process", "10")
  .description("Run the LLM pipeline over unprocessed events")
  .action(async (opts) => {
    await processEvents(parseInt(opts.limit, 10));
  });

program
  .command("hook")
  .description("Install a git post-commit hook in this repo (auto-captures commits)")
  .action(async () => {
    const git = simpleGit();
    const root = await git.revparse(["--show-toplevel"]).catch(() => null);
    if (!root) {
      console.error("not inside a git repository");
      process.exit(1);
    }
    const hookPath = resolve(root.trim(), ".git", "hooks", "post-commit");
    const devlogBin = resolve(process.argv[1]); // path to this CLI entry
    const script = `#!/bin/sh
# marketingX devlog auto-capture (installed by devlog hook)
node "${devlogBin.replaceAll("\\", "/")}" commit >/dev/null 2>&1 || true
`;
    await mkdir(resolve(root.trim(), ".git", "hooks"), { recursive: true });
    await writeFile(hookPath, script, { mode: 0o755 });
    await chmod(hookPath, 0o755).catch(() => {});
    console.log(`post-commit hook installed: ${hookPath}`);
    console.log("every commit in this repo will now be captured as a devlog event");
  });

program
  .command("summary")
  .description("End-of-day summary: today's 3-5 best candidates")
  .action(async () => {
    const sb = getSupabase();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const { data: candidates, error } = await sb
      .from("post_candidates")
      .select("id, type, confidence, facts, status, created_at, events(source, project)")
      .gte("created_at", todayStart.toISOString())
      .order("confidence", { ascending: false })
      .limit(20);
    if (error) {
      console.error("fetch failed:", error.message);
      process.exit(1);
    }
    const list = (candidates ?? []).filter((c) => c.status !== "rejected").slice(0, 5);
    if (list.length === 0) {
      console.log("no candidates today — capture some moments with devlog note/commit/test");
      return;
    }
    const { data: eventsToday } = await sb
      .from("events")
      .select("id", { count: "exact", head: true })
      .gte("created_at", todayStart.toISOString());
    console.log(`today's summary — ${list.length} best candidate(s):\n`);
    list.forEach((c, i) => {
      const ev = Array.isArray(c.events) ? c.events[0] : c.events;
      const facts = Array.isArray(c.facts) ? c.facts.slice(0, 2).join("; ") : "";
      console.log(`${i + 1}. [${c.type}] confidence ${(Number(c.confidence) * 100).toFixed(0)}% — ${ev?.project ?? "?"} (${ev?.source ?? "?"})`);
      if (facts) console.log(`   facts: ${facts}`);
      console.log(`   id: ${c.id.slice(0, 8)}  status: ${c.status}`);
    });
    console.log("\ntip: run `devlog process` then review drafts in the dashboard");
  });

program
  .command("voice")
  .description("Check your voice profile (paste real posts in voice-profile.md)")
  .action(async () => {
    const { loadVoiceProfile } = await import("@marketingx/llm");
    const examples = loadVoiceProfile();
    if (examples.length === 0) {
      console.log("voice-profile.md is empty or missing.");
      console.log("paste 15-30 of your real past X posts there (blank line between posts).");
      console.log("the pipeline will then draft in YOUR voice instead of generic dev voice.");
      return;
    }
    console.log(`voice profile: ${examples.length} posts loaded`);
    console.log(`avg length: ${Math.round(examples.reduce((s, e) => s + e.length, 0) / examples.length)} chars`);
    console.log("\nsample (first post):");
    console.log(examples[0].slice(0, 140) + (examples[0].length > 140 ? "…" : ""));
  });

program.parse();
