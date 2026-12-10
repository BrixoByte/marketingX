#!/usr/bin/env node
/**
 * marketingX Devin hook capture — zero-dependency, fast startup.
 * Reads hook JSON from stdin, buffers PostToolUse events locally,
 * and flushes a compact summary to Supabase on Stop.
 *
 * Usage:
 *   node hook.mjs capture   (PostToolUse: buffer one line, exit fast)
 *   node hook.mjs flush     (Stop: summarize buffer -> Supabase, clear)
 */
import { appendFile, readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const MODE = process.argv[2] ?? "capture";
const BUFFER_DIR = join(tmpdir(), "marketingx-hooks");

// load env from repo root .env.local (hook.mjs is in apps/cli/)
const envPath = join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".env.local");
function loadEnv() {
  if (!existsSync(envPath)) return {};
  const out = {};
  for (const line of readFileSync(envPath, "utf-8").split("\n")) {
    const t = line.trim();
    if (t && !t.startsWith("#") && t.includes("=")) {
      const [k, ...rest] = t.split("=");
      out[k.trim()] = rest.join("=").trim();
    }
  }
  return out;
}

async function readStdin() {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  try {
    return JSON.parse(data);
  } catch {
    return {};
  }
}

function truncate(s, n) {
  if (typeof s !== "string") s = JSON.stringify(s) ?? "";
  return s.length > n ? s.slice(0, n) + "…" : s;
}

async function main() {
  const input = await readStdin();
  const sessionId = input.session_id ?? "unknown";
  await mkdir(BUFFER_DIR, { recursive: true });
  const bufferFile = join(BUFFER_DIR, `buf-${sessionId.replace(/[^a-zA-Z0-9-]/g, "")}.jsonl`);

  if (MODE === "capture") {
    // fast path: one compact line, no network
    const line = JSON.stringify({
      t: Date.now(),
      tool: input.tool_name,
      cmd: truncate(input.tool_input?.command ?? input.tool_input?.file_path ?? "", 150),
      ok: input.tool_response?.success ?? null,
      err: input.tool_response?.error ? truncate(input.tool_response.error, 120) : null,
      out: input.tool_response?.success === false ? truncate(input.tool_response?.output, 150) : null,
    });
    await appendFile(bufferFile, line + "\n");
    process.exit(0);
  }

  if (MODE === "flush") {
    if (!existsSync(bufferFile)) return;
    const raw = await readFile(bufferFile, "utf-8");
    const events = raw.trim().split("\n").filter(Boolean).map((l) => {
      try { return JSON.parse(l); } catch { return null; }
    }).filter(Boolean);
    // clear buffer immediately so we never double-send
    await writeFile(bufferFile, "");

    if (events.length < 3) return; // trivial turn, not worth a post

    const execs = events.filter((e) => e.tool === "exec");
    const edits = events.filter((e) => e.tool === "edit" || e.tool === "write");
    const failures = events.filter((e) => e.ok === false);
    const files = [...new Set(edits.map((e) => e.cmd))].slice(0, 8);
    const errorSnippets = failures.map((e) => e.err ?? e.out).filter(Boolean).slice(0, 3);

    const summary = {
      kind: "devin_session_activity",
      tools_used: events.length,
      commands_run: execs.length,
      files_edited: files,
      commands_sample: execs.map((e) => e.cmd).filter(Boolean).slice(0, 8),
      errors_hit: errorSnippets,
      cwd: process.cwd(),
    };

    const env = loadEnv();
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;

    // plain REST insert, no SDK
    await fetch(`${env.SUPABASE_URL}/rest/v1/events`, {
      method: "POST",
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        "content-type": "application/json",
        prefer: "return=minimal",
      },
      body: JSON.stringify({
        source: "note",
        payload: { text: `Devin session activity: ${summary.commands_run} commands, ${edits.length} edits, ${failures.length} errors`, ...summary },
        project: "devin-auto-capture",
      }),
    }).catch(() => {});
    return;
  }
}

main().then(() => { process.exitCode = 0; }).catch(() => { process.exitCode = 0; });
