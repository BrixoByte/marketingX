import * as vscode from "vscode";
import { parseWebviewMessage, type HostMessage, type Snapshot } from "../ui/protocol";

export type SidebarHandlers = {
  getSnapshot(): Snapshot;
  onTogglePause(): void;
  onRequestSignIn(): void;
  onSignOut(): void;
  onRequestConsent(): void;
  onRequestNote(): void;
  onOpenDashboard(): void;
};

function nonce(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let i = 0; i < 32; i++) out += chars.charAt(Math.floor(Math.random() * chars.length));
  return out;
}

export class SidebarProvider implements vscode.WebviewViewProvider {
  private view: vscode.WebviewView | null = null;

  constructor(
    private extensionUri: vscode.Uri,
    private handlers: SidebarHandlers
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    const { webview } = webviewView;

    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "media")],
    };

    webview.html = this.html(webview);

    webview.onDidReceiveMessage((raw) => {
      const msg = parseWebviewMessage(raw);
      if (!msg) return;
      switch (msg.type) {
        case "ready":
          this.pushState();
          break;
        case "togglePause":
          this.handlers.onTogglePause();
          break;
        case "requestSignIn":
          this.handlers.onRequestSignIn();
          break;
        case "signOut":
          this.handlers.onSignOut();
          break;
        case "requestConsent":
          this.handlers.onRequestConsent();
          break;
        case "requestNote":
          this.handlers.onRequestNote();
          break;
        case "openDashboard":
          this.handlers.onOpenDashboard();
          break;
      }
    });

    webviewView.onDidDispose(() => {
      this.view = null;
    });
  }

  pushState(): void {
    const msg: HostMessage = { type: "state", snapshot: this.handlers.getSnapshot() };
    void this.view?.webview.postMessage(msg);
  }

  /** badge on the activity bar icon — used when consent is waiting */
  setBadge(count: number): void {
    if (this.view) {
      this.view.badge = count > 0 ? { value: count, tooltip: "marketingX needs your input" } : undefined;
    }
  }

  reveal(): void {
    this.view?.show?.(false);
  }

  private html(webview: vscode.Webview): string {
    const n = nonce();
    const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "sidebar.css"));
    const jsUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "media", "sidebar.js"));
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource}`,
      `script-src 'nonce-${n}'`,
      `font-src ${webview.cspSource}`,
      `img-src ${webview.cspSource} data:`,
    ].join("; ");
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<link rel="stylesheet" href="${cssUri}" />
</head>
<body>
<div id="root" class="mx-root"></div>
<script nonce="${n}" src="${jsUri}"></script>
</body>
</html>`;
  }
}
