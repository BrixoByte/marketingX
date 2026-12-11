// screenshot capture — os-level, because the vscode api has no screen capture.
// v9: two scopes. window = foreground window rect (editor-scoped, required for auto-upload).
// fullscreen = primary screen (manual hotkey only — never auto-uploaded, server-enforced).
// the capture script also produces an 8x8 perceptual hash for visual dedupe.

import * as vscode from "vscode";
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { isForbiddenPath } from "./tracker";

export type CaptureResult = {
  base64: string;
  width: number;
  height: number;
  visualHash: string;
  scope: "window" | "fullscreen";
};

async function runCapture(scriptPath: string, mode: "window" | "fullscreen"): Promise<CaptureResult> {
  if (process.platform !== "win32") {
    throw new Error("screenshot capture is currently windows-only");
  }
  const tmp = path.join(os.tmpdir(), `mx-shot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`);
  try {
    const out = await new Promise<string>((resolve, reject) => {
      execFile(
        "powershell",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath, "-outPath", tmp, "-mode", mode],
        { timeout: 15_000 },
        (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout.trim()))
      );
    });
    const buf = fs.readFileSync(tmp);
    const [sizePart, hashPart] = out.split("|");
    const [w, h] = (sizePart ?? "").split("x").map(Number);
    return { base64: buf.toString("base64"), width: w || 0, height: h || 0, visualHash: hashPart ?? "", scope: mode };
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** capture the foreground window rect — editor-scoped. fails if the window is missing/tiny. */
export async function captureWindow(extensionUri: vscode.Uri): Promise<CaptureResult> {
  const scriptPath = vscode.Uri.joinPath(extensionUri, "media", "capture.ps1").fsPath;
  return runCapture(scriptPath, "window");
}

/** capture the primary screen — manual hotkey only. auto-upload of fullscreen is server-blocked. */
export async function captureScreen(extensionUri: vscode.Uri): Promise<CaptureResult> {
  const scriptPath = vscode.Uri.joinPath(extensionUri, "media", "capture.ps1").fsPath;
  return runCapture(scriptPath, "fullscreen");
}

/** visible-editor privacy pre-scan — capturing while secrets are open is an auto-skip. */
export function secretsVisibleNow(): boolean {
  for (const editor of vscode.window.visibleTextEditors) {
    if (isForbiddenPath(editor.document.uri.fsPath)) return true;
  }
  return false;
}

/**
 * cancel window: shows a countdown-style notification for 5 seconds.
 * resolves true if the user did NOT cancel.
 */
export async function confirmUploadWindow(): Promise<boolean> {
  let cancelled = false;
  const pick = vscode.window.showInformationMessage(
    "marketingX: screenshot captured — uploading in 5s",
    "Cancel"
  );
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), 5000));
  const choice = await Promise.race([pick, timeout]);
  if (choice === "Cancel") cancelled = true;
  return !cancelled;
}
