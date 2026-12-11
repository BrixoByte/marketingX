// screenshot capture — os-level, because the vscode api has no screen capture.
// win32 uses powershell System.Drawing; other platforms are unsupported for now
// (the command fails gracefully with a notification, capture never crashes the host).

import * as vscode from "vscode";
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { isForbiddenPath } from "./tracker";

const PS_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$bmp.Save($args[0], [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
Write-Output "$($bounds.Width)x$($bounds.Height)"
`;

export type CaptureResult = {
  base64: string;
  width: number;
  height: number;
};

/** capture the primary screen. throws on non-win32 or capture failure. */
export async function captureScreen(): Promise<CaptureResult> {
  if (process.platform !== "win32") {
    throw new Error("screenshot capture is currently windows-only");
  }
  const tmp = path.join(os.tmpdir(), `mx-shot-${Date.now()}.png`);
  try {
    // powershell -Command pitfall: trailing arguments merge into the command text
    // instead of binding to $args. the fix is a scriptblock invocation —
    // & { ...script... } 'path' — where trailing args bind correctly.
    const psPath = "'" + tmp.replace(/'/g, "''") + "'";
    const cmd = "& { " + PS_SCRIPT + " } " + psPath;
    const sizeOut = await new Promise<string>((resolve, reject) => {
      execFile(
        "powershell",
        ["-NoProfile", "-NonInteractive", "-Command", cmd],
        { timeout: 15_000 },
        (err, stdout) => (err ? reject(err) : resolve(stdout.trim()))
      );
    });
    const buf = fs.readFileSync(tmp);
    const [w, h] = sizeOut.split("x").map(Number);
    return { base64: buf.toString("base64"), width: w || 0, height: h || 0 };
  } finally {
    fs.rmSync(tmp, { force: true });
  }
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
