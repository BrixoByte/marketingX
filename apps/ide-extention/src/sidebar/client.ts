// webview frontend app — runs inside the sidebar webview, not the extension host.
// popups (login, note, consent) are host-side centered palette inputs — this ui
// only sends intents and renders state. no toasts here: feedback uses native
// editor notifications in the bottom-right.

import { parseHostMessage, type Snapshot, type WebviewMessage } from "../ui/protocol";

declare function acquireVsCodeApi(): { postMessage(msg: WebviewMessage): void };
const vscode = acquireVsCodeApi();

let state: Snapshot | null = null;

const root = document.getElementById("root")!;

function send(msg: WebviewMessage) {
  vscode.postMessage(msg);
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function timeHHMM(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

const ICON_LOGOUT = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`;
const ICON_EXTERNAL = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/></svg>`;

function render() {
  if (!state) {
    root.innerHTML = `
      <div class="mx-header"><span class="mx-name">marketingX</span></div>
      <div class="mx-card"><div class="mx-skel" style="width:70%"></div><div class="mx-skel" style="width:45%"></div></div>
      <div class="mx-stats"><div class="mx-tile"><div class="mx-skel" style="width:30%;height:20px"></div></div><div class="mx-tile"><div class="mx-skel" style="width:30%;height:20px"></div></div></div>`;
    return;
  }

  const s = state;
  const tracking = s.permission === "tracked" && !s.paused;
  const dotClass = !s.connected
    ? "off"
    : tracking
      ? "on"
      : s.paused || s.permission === "paused"
        ? "paused"
        : s.queuePending > 10
          ? "warn"
          : "off";

  let html = `
    <div class="mx-header">
      <span class="mx-name">marketingX</span>
      <span class="mx-dot ${dotClass}" title="${tracking ? "tracking" : "not tracking"}"></span>
    </div>`;

  // ---- signed out: only a small sign-in button ----
  if (!s.connected) {
    html += `
      <button class="mx-btn primary" id="mx-signin">sign in</button>
      <div class="mx-empty">sign in with your email — we send a sign-in code, no password. nothing is captured while signed out.</div>`;
    root.innerHTML = html;
    document.getElementById("mx-signin")?.addEventListener("click", () => send({ type: "requestSignIn" }));
    return;
  }

  // ---- consent pending: single setup button (popup itself is centered) ----
  if (s.permission === "unknown" && s.project) {
    html += `
      <div class="mx-card">
        <div class="mx-card-title">setup required</div>
        <div class="mx-empty">choose whether "${esc(s.project)}" can be tracked. nothing is captured until you decide.</div>
        <button class="mx-btn primary" id="mx-setup">choose tracking permission</button>
      </div>`;
  } else {
    // ---- tracking card ----
    const statusLabel =
      s.permission === "tracked" ? (s.paused ? "paused" : "tracking") : s.permission === "never" ? "never tracked" : "off";
    html += `
      <div class="mx-card">
        <div class="mx-trackrow">
          <span class="mx-label">${statusLabel}</span>
          <button class="mx-switch" id="mx-toggle" role="switch" aria-checked="${tracking}" aria-label="toggle tracking" ${s.permission !== "tracked" && s.permission !== "paused" ? "disabled" : ""}></button>
        </div>
        <div class="mx-project">${esc(s.project ?? "no folder open")}</div>
        ${s.permission === "never" ? `<button class="mx-btn ghost" id="mx-enable">enable tracking anyway</button>` : ""}
      </div>

      <div class="mx-stats">
        <div class="mx-tile"><span class="mx-num">${s.queuePending}</span><span class="mx-cap">queue pending</span></div>
        <div class="mx-tile"><span class="mx-num">${s.filesActive}</span><span class="mx-cap">active files</span></div>
      </div>

      <button class="mx-btn primary" id="mx-open-note">write note</button>
      <button class="mx-btn ghost" id="mx-dashboard">${ICON_EXTERNAL}open dashboard</button>`;

    // ---- moments: only when there is data ----
    if (s.recentMoments.length > 0) {
      html += `<div class="mx-card"><div class="mx-card-title">recent moments</div><div class="mx-moments">`;
      for (const m of [...s.recentMoments].reverse().slice(0, 5)) {
        html += `<div class="mx-moment"><span class="d"></span>${esc(m.type)}<span class="t">${timeHHMM(m.at)}</span></div>`;
      }
      html += `</div></div>`;
    } else {
      html += `<div class="mx-empty">no moments yet — they appear when something significant happens: a commit, a long focused block, a note you write.</div>`;
    }
  }

  html += `
    <div class="mx-footer">
      <span class="mx-email">${esc(s.email ?? "")}</span>
      <button class="mx-iconbtn" id="mx-signout" title="sign out" aria-label="sign out">${ICON_LOGOUT}</button>
    </div>`;

  root.innerHTML = html;
  bind(s);
}

function bind(_s: Snapshot) {
  document.getElementById("mx-setup")?.addEventListener("click", () => send({ type: "requestConsent" }));
  document.getElementById("mx-toggle")?.addEventListener("click", () => send({ type: "togglePause" }));
  document.getElementById("mx-enable")?.addEventListener("click", () => send({ type: "requestConsent" }));
  document.getElementById("mx-open-note")?.addEventListener("click", () => send({ type: "requestNote" }));
  document.getElementById("mx-dashboard")?.addEventListener("click", () => send({ type: "openDashboard" }));
  document.getElementById("mx-signout")?.addEventListener("click", () => send({ type: "signOut" }));
}

window.addEventListener("message", (ev) => {
  const msg = parseHostMessage(ev.data);
  if (!msg) return;
  if (msg.type === "state") {
    state = msg.snapshot;
    render();
  }
});

send({ type: "ready" });
