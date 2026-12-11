// webview frontend app — runs inside the sidebar webview, not the extension host.
// capture state + review inbox are primary; feedback uses native editor notifications.

import { parseHostMessage, type InboxDraft, type Snapshot, type WebviewMessage } from "../ui/protocol";

declare function acquireVsCodeApi(): { postMessage(msg: WebviewMessage): void };
const vscode = acquireVsCodeApi();

let state: Snapshot | null = null;

// ---------- client-local ui state ----------
const variantPick = new Map<string, number>(); // candidate_id -> chosen variant
const factsOpen = new Set<string>();
const refineOpenFor = new Map<string, "fact_context" | "style_angle">(); // draft_id -> kind
let triageMode = false;
let triageIndex = 0;
let shotsOpen = true;
let inboxOpen = true;
let candsOpen = true;

// snooze is client-side: hide a draft for 20h (workspace-local, intentional)
const SNOOZE_KEY = "mx.snoozed";
function snoozedMap(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(SNOOZE_KEY) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}
function isSnoozed(id: string): boolean {
  const until = snoozedMap()[id];
  return typeof until === "number" && until > Date.now();
}
function snooze(id: string) {
  const m = snoozedMap();
  m[id] = Date.now() + 20 * 3600_000;
  localStorage.setItem(SNOOZE_KEY, JSON.stringify(m));
}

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

function relTime(iso: string | null): string {
  if (!iso) return "never";
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  return `${Math.round(mins / 60)}h ago`;
}

const ICON_CHECK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
const ICON_X = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
const ICON_NOTE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`;
const ICON_LOGOUT = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`;

const CATEGORY_LABELS: Record<string, string> = {
  build_in_public: "BIP",
  resource_growth: "resource",
  community_engagement: "community",
  education_value: "education",
  authority_opinion: "opinion",
};

// group drafts by candidate, ordered by variant
type DraftGroup = { candidateId: string; type: string; category: string | null; facts: string[]; drafts: InboxDraft[] };
function groups(): DraftGroup[] {
  if (!state?.inbox) return [];
  const byCand = new Map<string, InboxDraft[]>();
  for (const d of state.inbox.drafts) {
    if (isSnoozed(d.id)) continue;
    (byCand.get(d.candidate_id) ?? byCand.set(d.candidate_id, []).get(d.candidate_id)!).push(d);
  }
  return [...byCand.entries()].map(([candidateId, drafts]) => {
    const first = drafts[0];
    return {
      candidateId,
      type: first.post_candidates?.type ?? "unknown",
      category: first.category ?? first.post_candidates?.category ?? null,
      facts: first.post_candidates?.facts ?? [],
      drafts: [...drafts].sort((a, b) => a.variant - b.variant),
    };
  });
}

function riskDot(risk: string): string {
  const cls = risk === "low" ? "on" : risk === "medium" ? "warn" : "err";
  return `<span class="mx-dot ${cls}" title="${risk} risk"></span>`;
}

function draftCard(g: DraftGroup, opts: { triage: boolean }): string {
  const pick = variantPick.get(g.candidateId) ?? 1;
  const d = g.drafts.find((x) => x.variant === pick) ?? g.drafts[0];
  if (!d) return "";
  const ready = d.status === "ready";
  const cat = g.category ? (CATEGORY_LABELS[g.category] ?? g.category) : null;
  const refineKind = refineOpenFor.get(d.id);

  let html = `<article class="mx-draft" data-draft="${d.id}" data-cand="${g.candidateId}">
    <div class="mx-draft-meta">
      ${riskDot(d.risk)}
      <span class="mx-type">${esc(g.type)}</span>
      ${cat ? `<span class="mx-cat ${g.category === "build_in_public" ? "bip" : ""}">${esc(cat)}</span>` : ""}
      <span class="mx-chars ${d.chars_weighted > 280 ? "over" : ""}">${d.chars_weighted}/280</span>
      ${d.duplicate_warning ? `<span class="mx-dupe" title="very similar to another open draft">dupe?</span>` : ""}
    </div>`;

  // variant switcher
  if (g.drafts.length > 1) {
    html += `<div class="mx-variants" role="tablist">`;
    for (const v of g.drafts) {
      html += `<button class="mx-variant ${v.variant === d.variant ? "active" : ""}" data-variant="${v.variant}" data-cand="${g.candidateId}" role="tab">v${v.variant}${v.status === "ready" ? " ✓" : ""}</button>`;
    }
    html += `</div>`;
  }

  html += `<p class="mx-text">${esc(d.text)}</p>`;

  // source facts expander — why this draft exists
  if (g.facts.length > 0) {
    const open = factsOpen.has(g.candidateId);
    html += `<button class="mx-facts-toggle" data-cand="${g.candidateId}">${open ? "▾" : "▸"} source facts (${g.facts.length})</button>`;
    if (open) {
      html += `<ul class="mx-facts">` + g.facts.map((f) => `<li>${esc(f)}</li>`).join("") + `</ul>`;
    }
  }

  // refinement input — contextual, per draft
  if (refineKind) {
    html += `<div class="mx-refine">
      <div class="mx-refine-kinds">
        <button class="mx-kind ${refineKind === "fact_context" ? "active" : ""}" data-kind="fact_context" data-draft="${d.id}">fact/context</button>
        <button class="mx-kind ${refineKind === "style_angle" ? "active" : ""}" data-kind="style_angle" data-draft="${d.id}">style/angle</button>
      </div>
      <textarea class="mx-refine-input" data-draft="${d.id}" rows="2" maxlength="500" placeholder="${refineKind === "fact_context" ? "missing fact ya context likho — verified fact ki tarah treat hoga" : "angle ya tone correction — facts nahi badlenge"}"></textarea>
      <div class="mx-refine-actions">
        <button class="mx-btn primary sm mx-refine-save" data-draft="${d.id}">save note</button>
        <button class="mx-btn ghost sm mx-regen" data-draft="${d.id}" title="regenerate with saved notes — llm cost applies">regen${d.refinement_count > 0 ? ` (${d.refinement_count})` : ""}</button>
        <button class="mx-btn ghost sm mx-refine-cancel" data-draft="${d.id}">cancel</button>
      </div>
    </div>`;
  }

  // actions: one row, icon-only, consistent styling.
  // review-only surface: approve sends the draft to the dashboard queue (ready);
  // posting happens from the dashboard — no open-in-X here.
  html += `<div class="mx-draft-actions">`;
  if (ready) {
    html += `<button class="mx-act ok done mx-approve" data-draft="${d.id}" title="approved — dashboard queue mein hai, wahan se post karo" aria-label="approved">${ICON_CHECK}</button>`;
  } else {
    html += `<button class="mx-act ok mx-approve" data-draft="${d.id}" title="approve — dashboard queue mein chala jayega (${esc(state?.keys.approve ?? "a")})" aria-label="approve">${ICON_CHECK}</button>`;
  }
  html += `
    <button class="mx-act mx-refine-open" data-draft="${d.id}" title="add note — fact ya angle correction (${esc(state?.keys.refine ?? "f")})" aria-label="add note">${ICON_NOTE}</button>
    <button class="mx-act danger mx-reject" data-draft="${d.id}" title="reject (${esc(state?.keys.reject ?? "r")})" aria-label="reject">${ICON_X}</button>
  </div>`;

  if (opts.triage) {
    html += `<div class="mx-triage-hint">keys: ${esc(state?.keys.approve ?? "a")} approve · ${esc(state?.keys.reject ?? "r")} reject · ${esc(state?.keys.variant ?? "v")} variant · ${esc(state?.keys.snooze ?? "s")} snooze · esc exit</div>`;
  }
  return html + `</article>`;
}

function inboxSection(): string {
  if (!state) return "";
  const inbox = state.inbox;
  const gs = groups();

  let html = `<div class="mx-inbox-head">
    <span class="mx-card-title">review inbox</span>
    ${inbox ? `<span class="mx-count">${gs.length}</span>` : ""}
    <button class="mx-iconbtn mx-triage-toggle ${triageMode ? "active" : ""}" title="triage mode — one card at a time" aria-label="triage mode">▸</button>
    <button class="mx-iconbtn mx-refresh" title="refresh inbox" aria-label="refresh">⟳</button>
    <button class="mx-iconbtn mx-inbox-toggle" aria-label="toggle review inbox">${inboxOpen ? "▾" : "▸"}</button>
  </div>`;
  if (!inboxOpen) return html;

  if (state.inboxError) {
    html += `<div class="mx-empty">inbox ${esc(state.inboxError)} — will retry</div>`;
  } else if (!inbox) {
    html += `<div class="mx-empty">loading inbox…</div>`;
  } else if (gs.length === 0) {
    html += `<div class="mx-empty">inbox zero — nothing to review. drafts appear here when the pipeline processes your moments.</div>`;
  } else if (triageMode) {
    const g = gs[Math.min(triageIndex, gs.length - 1)];
    html += `<div class="mx-triage-pos">${Math.min(triageIndex, gs.length - 1) + 1} / ${gs.length}</div>` + draftCard(g, { triage: true });
  } else {
    // type-balance hint: 3+ open drafts of the same type
    const typeCounts: Record<string, number> = {};
    for (const g of gs) typeCounts[g.type] = (typeCounts[g.type] ?? 0) + 1;
    const heavy = Object.entries(typeCounts).find(([, n]) => n >= 3);
    if (heavy) {
      html += `<div class="mx-hint">type balance: ${heavy[1]}× ${esc(heavy[0])} in queue — mixing types reads better</div>`;
    }
    html += gs.map((g) => draftCard(g, { triage: false })).join("");
  }
  return html;
}

function assetsSection(): string {
  if (!state?.inbox) return "";
  const assets = state.inbox.pending_assets;
  let html = `<div class="mx-inbox-head mx-shots-head">
    <span class="mx-card-title">screenshots</span>
    <span class="mx-count">${assets.length}</span>
    <button class="mx-iconbtn mx-shots-toggle" aria-label="toggle screenshots">${shotsOpen ? "▾" : "▸"}</button>
  </div>`;
  if (!shotsOpen) return html;
  if (assets.length === 0) {
    return html + `<div class="mx-empty">no screenshots pending — capture one with ctrl+alt+s at a milestone</div>`;
  }
  html += `<div class="mx-shots">`;
  for (const a of assets) {
    const url = state.assetUrls[a.id];
    const qaState = !a.qa_at
      ? `<span class="mx-qa pend">scan pending</span>`
      : a.qa_secrets
        ? `<span class="mx-qa err">secret risk</span>`
        : `<span class="mx-qa ok">qa pass</span>`;
    html += `<div class="mx-shot" data-asset="${a.id}">
      ${url ? `<img class="mx-thumb" src="${esc(url)}" alt="screenshot" loading="lazy" />` : `<div class="mx-thumb mx-thumb-off">${a.qa_secrets ? "hidden" : "scanning…"}</div>`}
      <div class="mx-shot-meta">
        ${qaState}
        <span class="t">${timeHHMM(a.created_at)}</span>
        ${a.qa_notes ? `<span class="mx-qa-notes" title="${esc(a.qa_notes)}">notes</span>` : ""}
      </div>
      <div class="mx-shot-actions">
        <button class="mx-act ok mx-shot-approve" data-asset="${a.id}" title="approve screenshot" aria-label="approve screenshot">${ICON_CHECK}</button>
        <button class="mx-act danger mx-shot-reject" data-asset="${a.id}" title="reject screenshot — deletes after 24h" aria-label="reject screenshot">${ICON_X}</button>
      </div>
    </div>`;
  }
  return html + `</div>`;
}

function candidatesSection(): string {
  if (!state) return "";
  const cands = state.candidates ?? [];
  const mode = state.screenshotMode;
  const modeLabel = mode === "auto_upload" ? "auto-upload" : mode === "candidate_review" ? "candidates" : mode === "off" ? "off" : "not set";
  let html = `<div class="mx-inbox-head">
    <span class="mx-card-title">candidates</span>
    <span class="mx-count">${cands.length}</span>
    <button class="mx-btn ghost sm mx-shotmode" title="screenshot consent: ${modeLabel} — click to change">cam: ${modeLabel}</button>
    <button class="mx-iconbtn mx-cands-toggle" aria-label="toggle candidates">${candsOpen ? "▾" : "▸"}</button>
  </div>`;
  if (!candsOpen) return html;
  if (cands.length === 0) {
    return html + `<div class="mx-empty">no candidates — automatic triggers capture here first when consent is on</div>`;
  }
  html += `<div class="mx-shots">`;
  for (const c of cands) {
    html += `<div class="mx-shot" data-cand="${c.id}">
      ${c.imageUri ? `<img class="mx-thumb" src="${esc(c.imageUri)}" alt="candidate" loading="lazy" />` : `<div class="mx-thumb mx-thumb-off">local</div>`}
      <div class="mx-shot-meta">
        <span class="mx-qa pend">${esc(c.trigger)}</span>
        <span class="t">${timeHHMM(c.capturedAt)}</span>
        ${c.pairedCandidateId ? `<span class="mx-pair" title="before/after pair">pair</span>` : ""}
      </div>
      <div class="mx-shot-actions">
        <button class="mx-act ok mx-cand-approve" data-cand="${c.id}" title="approve + upload — one step, no second review" aria-label="approve and upload">${ICON_CHECK}</button>
        <button class="mx-act danger mx-cand-discard" data-cand="${c.id}" title="discard — deleted locally, nothing uploaded" aria-label="discard">${ICON_X}</button>
      </div>
    </div>`;
  }
  return html + `</div>`;
}

function render() {
  if (!state) {
    root.innerHTML = `
      <div class="mx-header"><span class="mx-name">marketingX</span></div>
      <div class="mx-card"><div class="mx-skel" style="width:70%"></div><div class="mx-skel" style="width:45%"></div></div>`;
    return;
  }

  const s = state;
  const tracking = s.permission === "tracked" && !s.paused;
  const dotClass = !s.connected ? "off" : tracking ? "on" : s.paused || s.permission === "paused" ? "paused" : "off";

  let html = `
    <div class="mx-header">
      <span class="mx-name">marketingX</span>
      <span class="mx-dot ${dotClass}" title="${tracking ? "tracking" : "not tracking"}"></span>
    </div>`;

  if (!s.connected) {
    html += `
      <button class="mx-btn primary" id="mx-signin">sign in</button>
      <div class="mx-empty">sign in with your email — nothing is captured while signed out.</div>`;
    root.innerHTML = html;
    document.getElementById("mx-signin")?.addEventListener("click", () => send({ type: "requestSignIn" }));
    return;
  }

  if (s.permission === "unknown" && s.project) {
    html += `
      <div class="mx-card">
        <div class="mx-card-title">setup required</div>
        <div class="mx-empty">choose whether "${esc(s.project)}" can be tracked. nothing is captured until you decide.</div>
        <button class="mx-btn primary" id="mx-setup">choose tracking permission</button>
      </div>`;
  } else {
    // ---- capture state card (compact) ----
    const statusLabel =
      s.permission === "tracked" ? (s.paused ? `paused${s.pauseReason ? ` — ${s.pauseReason}` : ""}` : "tracking") : s.permission === "never" ? "never tracked" : "off";
    html += `
      <div class="mx-card mx-capture">
        <div class="mx-trackrow">
          <span class="mx-label">${statusLabel}</span>
          <button class="mx-switch" id="mx-toggle" role="switch" aria-checked="${tracking}" aria-label="toggle tracking" ${s.permission !== "tracked" && s.permission !== "paused" ? "disabled" : ""}></button>
        </div>
        ${
          s.queuePending > 0 || s.authExpired
            ? `<div class="mx-health">
          ${s.queuePending > 0 ? `<span class="mx-health-item warn" title="moments waiting to sync">${s.queuePending} queued</span>` : ""}
          ${s.authExpired ? `<span class="mx-health-item err">auth expired — sign in again</span>` : ""}
        </div>`
            : ""
        }
        ${s.permission === "never" ? `<button class="mx-btn ghost" id="mx-enable">enable tracking anyway</button>` : ""}
      </div>`;

    // review inbox — the primary surface
    html += inboxSection();
    html += candidatesSection();
    html += assetsSection();

    // moments collapsed — secondary now
    if (s.recentMoments.length > 0) {
      html += `<details class="mx-moments-wrap"><summary>recent moments (${s.recentMoments.length})</summary><div class="mx-moments">`;
      for (const m of [...s.recentMoments].reverse().slice(0, 5)) {
        html += `<div class="mx-moment"><span class="d"></span>${esc(m.type)}<span class="t">${timeHHMM(m.at)}</span></div>`;
      }
      html += `</div></details>`;
    }
  }

  html += `
    <div class="mx-footer">
      <span class="mx-email">${esc(s.email ?? "")}</span>
      <button class="mx-iconbtn" id="mx-note" title="write note (ctrl+alt+n)" aria-label="write note">✎</button>
      <button class="mx-iconbtn" id="mx-signout" title="sign out" aria-label="sign out">${ICON_LOGOUT}</button>
    </div>`;

  root.innerHTML = html;
  bind(s);
}

// pick the draft id the user is acting on in triage mode
function triageDraftId(): string | null {
  const gs = groups();
  if (gs.length === 0) return null;
  const g = gs[Math.min(triageIndex, gs.length - 1)];
  const pick = variantPick.get(g.candidateId) ?? 1;
  return (g.drafts.find((x) => x.variant === pick) ?? g.drafts[0])?.id ?? null;
}

function advanceTriage() {
  const gs = groups();
  if (triageIndex < gs.length - 1) triageIndex++;
  render();
}

function bind(_s: Snapshot) {
  document.getElementById("mx-setup")?.addEventListener("click", () => send({ type: "requestConsent" }));
  document.getElementById("mx-toggle")?.addEventListener("click", () => send({ type: "togglePause" }));
  document.getElementById("mx-enable")?.addEventListener("click", () => send({ type: "requestConsent" }));
  document.getElementById("mx-note")?.addEventListener("click", () => send({ type: "requestNote" }));
  document.getElementById("mx-signout")?.addEventListener("click", () => send({ type: "signOut" }));

  document.querySelector(".mx-refresh")?.addEventListener("click", () => send({ type: "refreshInbox" }));
  document.querySelector(".mx-triage-toggle")?.addEventListener("click", () => {
    triageMode = !triageMode;
    triageIndex = 0;
    render();
  });
  document.querySelector(".mx-shots-toggle")?.addEventListener("click", () => {
    shotsOpen = !shotsOpen;
    render();
  });
  document.querySelector(".mx-inbox-toggle")?.addEventListener("click", () => {
    inboxOpen = !inboxOpen;
    render();
  });
  document.querySelector(".mx-cands-toggle")?.addEventListener("click", () => {
    candsOpen = !candsOpen;
    render();
  });
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-cand-approve"))) {
    btn.addEventListener("click", () => send({ type: "approveCandidate", id: btn.dataset.cand! }));
  }
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-cand-discard"))) {
    btn.addEventListener("click", () => send({ type: "discardCandidate", id: btn.dataset.cand! }));
  }
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-shotmode"))) {
    btn.addEventListener("click", () => send({ type: "changeScreenshotMode" }));
  }

  // variant switching
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-variant"))) {
    btn.addEventListener("click", () => {
      variantPick.set(btn.dataset.cand!, Number(btn.dataset.variant));
      render();
    });
  }
  // facts expander
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-facts-toggle"))) {
    btn.addEventListener("click", () => {
      const id = btn.dataset.cand!;
      if (factsOpen.has(id)) factsOpen.delete(id);
      else factsOpen.add(id);
      render();
    });
  }
  // draft actions
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-approve"))) {
    btn.addEventListener("click", () => {
      send({ type: "approveDraft", id: btn.dataset.draft! });
      if (triageMode) advanceTriage();
    });
  }
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-reject"))) {
    btn.addEventListener("click", () => {
      send({ type: "rejectDraft", id: btn.dataset.draft! });
      if (triageMode) advanceTriage();
    });
  }
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-openinx"))) {
    btn.addEventListener("click", () => send({ type: "openInX", id: btn.dataset.draft! }));
  }
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-regen"))) {
    btn.addEventListener("click", () => {
      if (!btn.dataset.confirmed) {
        btn.dataset.confirmed = "1";
        btn.textContent = "confirm regen?";
        setTimeout(() => render(), 2500);
        return;
      }
      send({ type: "regenerateDraft", id: btn.dataset.draft! });
    });
  }
  // refine ui
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-refine-open"))) {
    btn.addEventListener("click", () => {
      const id = btn.dataset.draft!;
      if (refineOpenFor.has(id)) refineOpenFor.delete(id);
      else refineOpenFor.set(id, "fact_context");
      render();
    });
  }
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-kind"))) {
    btn.addEventListener("click", () => {
      refineOpenFor.set(btn.dataset.draft!, btn.dataset.kind as "fact_context" | "style_angle");
      render();
    });
  }
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-refine-cancel"))) {
    btn.addEventListener("click", () => {
      refineOpenFor.delete(btn.dataset.draft!);
      render();
    });
  }
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-refine-save"))) {
    btn.addEventListener("click", () => {
      const id = btn.dataset.draft!;
      const ta = document.querySelector<HTMLTextAreaElement>(`.mx-refine-input[data-draft="${id}"]`);
      const text = ta?.value.trim() ?? "";
      if (text.length < 3) return;
      const kind = refineOpenFor.get(id) ?? "fact_context";
      send({ type: "refineDraft", id, kind, text });
      refineOpenFor.delete(id);
    });
  }
  // asset review
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-shot-approve"))) {
    btn.addEventListener("click", () => send({ type: "reviewAsset", id: btn.dataset.asset!, action: "approve" }));
  }
  for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>(".mx-shot-reject"))) {
    btn.addEventListener("click", () => send({ type: "reviewAsset", id: btn.dataset.asset!, action: "reject" }));
  }
}

// keyboard workflow — active only in triage mode, keys configurable via settings
document.addEventListener("keydown", (ev) => {
  if (!triageMode || !state) return;
  const target = ev.target as HTMLElement;
  if (target.tagName === "TEXTAREA" || target.tagName === "INPUT") return;
  const id = triageDraftId();
  const key = ev.key.toLowerCase();
  if (ev.key === "Escape") {
    triageMode = false;
    render();
    return;
  }
  if (!id) return;
  if (key === state.keys.approve) {
    send({ type: "approveDraft", id });
    advanceTriage();
  } else if (key === state.keys.reject) {
    send({ type: "rejectDraft", id });
    advanceTriage();
  } else if (key === state.keys.snooze) {
    snooze(id);
    advanceTriage();
  } else if (key === state.keys.variant) {
    const gs = groups();
    const g = gs[Math.min(triageIndex, gs.length - 1)];
    const cur = variantPick.get(g.candidateId) ?? 1;
    const next = g.drafts.find((d) => d.variant !== cur)?.variant ?? cur;
    variantPick.set(g.candidateId, next);
    render();
  } else if (key === state.keys.refine) {
    if (!refineOpenFor.has(id)) refineOpenFor.set(id, "fact_context");
    render();
  }
});

window.addEventListener("message", (ev) => {
  const msg = parseHostMessage(ev.data);
  if (!msg) return;
  if (msg.type === "state") {
    state = msg.snapshot;
    render();
  }
});

send({ type: "ready" });
