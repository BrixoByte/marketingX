import * as vscode from "vscode";
import * as path from "node:path";
import { Auth } from "./auth";
import { Permissions } from "./permissions";
import { FileTracker, TimeTracker } from "./tracker";
import { ErrorWatcher, TaskWatcher } from "./signals";
import { Aggregator, MomentQueue, type Moment } from "./moments";
import { GitWatcher } from "./gitwatch";
import { SidebarProvider } from "./sidebar/view";
import { isCaptureAllowed, transition } from "./ui/consentMachine";
import { captureScreen, captureWindow, secretsVisibleNow, confirmUploadWindow } from "./screenshot";
import { IgnoreEngine } from "./privacy";
import { CandidateQueue } from "./candidates";
import { TriggerBudget, classifyTaskRun, classifyErrorTransition, classifyTaskStart, type TriggerEvent, type TriggerType } from "./triggers";
import { evaluateGates } from "./gates";
import { apiCall, getInbox, approveDraft, rejectDraft, unrejectDraft, refineDraft, regenerateDraft, intentForDraft, reviewAsset, undoRejectAsset } from "./api";
import { promptConsent, promptNote, promptLoginEmail, promptLoginPassword } from "./ui/popups";
import type { Snapshot, Inbox } from "./ui/protocol";
import { cfg, projectId, workspaceRoot } from "./config";

let statusBar: vscode.StatusBarItem | undefined;

export async function activate(context: vscode.ExtensionContext) {
  const root = workspaceRoot();
  const project = projectId();

  const auth = new Auth(context.secrets);
  const permissions = new Permissions(context.workspaceState, auth);
  const aggregator = new Aggregator();
  const queue = new MomentQueue(context.globalStorageUri.fsPath);

  // ---------- v9 screenshot privacy/consent/capture state ----------
  const ignoreEngine = root ? new IgnoreEngine(root) : null;
  const candidates = new CandidateQueue(context.globalStorageUri.fsPath);
  const candidatesDir = () => path.join(context.globalStorageUri.fsPath, "candidates");
  const triggerBudget = new TriggerBudget();
  let lastUserActivity = Date.now();
  let sensitivePromptActive = false;
  let lastBugContextCandidate: string | null = null; // before/after pairing
  candidates.sweep(); // unreviewed candidates older than 24h are cleaned up

  // screenshot consent is per-project and separate from activity consent.
  // null = never asked — first trigger prompts. server sync is best-effort.
  type ShotMode = "off" | "candidate_review" | "auto_upload";
  const modeKey = `screenshotMode:${project ?? ""}`;
  const modeAskedKey = `screenshotModeAsked:${project ?? ""}`;
  const getShotMode = (): ShotMode | null =>
    context.workspaceState.get<ShotMode>(modeKey) ?? null;
  const shotModeAsked = (): boolean => context.workspaceState.get<boolean>(modeAskedKey) ?? false;
  const syncShotModeToServer = (mode: ShotMode) => {
    if (!connected || !project) return;
    void apiCall(auth, "POST", "/api/tracked-projects", {
      project,
      status: permissions.current() === "paused" ? "paused" : "tracked",
      screenshot_mode: mode,
    }).catch(() => {});
  };
  const setShotMode = (mode: ShotMode) => {
    void context.workspaceState.update(modeKey, mode);
    void context.workspaceState.update(modeAskedKey, true);
    syncShotModeToServer(mode);
    refreshUi();
  };
  // migration: deprecated autoScreenshots boolean — true meant auto capture, so candidate_review
  // is the safe equivalent; false meant off. never silently auto_upload.
  if (!shotModeAsked() && getShotMode() === null) {
    const legacy = vscode.workspace.getConfiguration("marketingx").get<boolean>("autoScreenshots");
    if (legacy === false) {
      void context.workspaceState.update(modeKey, "off" as ShotMode);
      void context.workspaceState.update(modeAskedKey, true);
    } else if (legacy === true) {
      void context.workspaceState.update(modeKey, "candidate_review" as ShotMode);
      void context.workspaceState.update(modeAskedKey, true);
    }
  }

  let paused = false;
  let pauseReason: string | null = null;
  let connected = false;
  let email: string | null = null;
  let recentMoments: { type: string; at: string }[] = [];
  let lastSyncAt: string | null = null;
  let inbox: Inbox | null = null;
  let inboxError: string | null = null;
  const assetUrls = new Map<string, string>();
  let sidebarVisible = false;
  let knownReadyIds = new Set<string>();

  // ---------- sidebar webview (state rendering only — feedback is native notifications) ----------
  const extCfg = () => vscode.workspace.getConfiguration("marketingx");
  const snapshot = (): Snapshot => ({
    connected,
    email,
    project,
    permission: permissions.current(),
    paused,
    queuePending: queue.pendingCount(),
    filesActive: fileTracker?.peekCount() ?? 0,
    recentMoments,
    lastSyncAt,
    authExpired: connected === false && email !== null,
    pauseReason,
    inbox,
    inboxError,
    keys: {
      approve: extCfg().get<string>("keys.approve", "a"),
      reject: extCfg().get<string>("keys.reject", "r"),
      refine: extCfg().get<string>("keys.refine", "f"),
      snooze: extCfg().get<string>("keys.snooze", "s"),
      variant: extCfg().get<string>("keys.variant", "v"),
    },
    dashboardUrl: "https://marketingx.pages.dev",
    assetUrls: Object.fromEntries(assetUrls),
    screenshotMode: getShotMode(),
    candidates: candidates.list().map((c) => ({
      id: c.id,
      trigger: c.trigger,
      scope: c.scope,
      capturedAt: c.capturedAt,
      pairedCandidateId: c.pairedCandidateId,
      imageUri: sidebar.candidateWebviewUri(c.file),
    })),
  });

  // ---------- review inbox: visible-only smart polling + batched notifications ----------
  const quietHoursActive = (): boolean => {
    const cfgv = extCfg();
    const start = cfgv.get<number>("quietHoursStart", -1);
    const end = cfgv.get<number>("quietHoursEnd", -1);
    if (start < 0 || end < 0) return false;
    const h = new Date().getHours();
    return start <= end ? h >= start && h < end : h >= start || h < end;
  };

  const refreshInbox = async (notify: boolean) => {
    if (!connected) return;
    try {
      const data = await getInbox(auth);
      if (!data) {
        inboxError = "offline";
      } else {
        inboxError = null;
        const prevKnown = knownReadyIds;
        const readyNow = new Set(data.drafts.filter((d) => d.status === "ready").map((d) => d.id));
        const isFirstLoad = prevKnown.size === 0 && inbox === null;
        inbox = data;
        // batched notification: one message no matter how many new ready drafts
        if (notify && !isFirstLoad && !quietHoursActive()) {
          const fresh = [...readyNow].filter((id) => !prevKnown.has(id));
          if (fresh.length > 0) {
            void vscode.window.showInformationMessage(
              `marketingX: ${fresh.length} draft${fresh.length > 1 ? "s" : ""} ready for review`,
              "open inbox"
            ).then((pick) => {
              if (pick) sidebar.reveal();
            });
          }
        }
        knownReadyIds = readyNow;
        // thumbnails: signed urls for renderable pending assets only (qa passed, no secrets) — max 6
        const renderable = data.pending_assets.filter((a) => a.qa_at && !a.qa_secrets).slice(0, 6);
        const wanted = new Set(renderable.map((a) => a.id));
        for (const key of [...assetUrls.keys()]) if (!wanted.has(key)) assetUrls.delete(key);
        for (const a of renderable) {
          if (assetUrls.has(a.id)) continue;
          void apiCall<{ url: string }>(auth, "GET", `/api/assets/${a.id}/url`).then((res) => {
            if (res?.url) {
              assetUrls.set(a.id, res.url);
              refreshUi();
            }
          });
        }
      }
    } catch {
      inboxError = "fetch failed";
    }
    refreshUi();
  };

  // ---------- connectivity heartbeat — liveness signal for the dashboard indicator ----------
  // moments can legitimately take 25+ min to surface, so events alone can't mean "connected".
  const sendHeartbeat = () => {
    if (!connected || !project) return;
    if (permissions.current() === "never") return;
    void apiCall(auth, "POST", "/api/extension-heartbeat", { project }).catch(() => {});
  };
  const heartbeatTimer = setInterval(sendHeartbeat, 10 * 60_000);
  context.subscriptions.push({ dispose: () => clearInterval(heartbeatTimer) });
  context.subscriptions.push({ dispose: () => ignoreEngine?.dispose() });

  // ---------- centered popup flows ----------
  const runSignIn = async () => {
    sensitivePromptActive = true;
    let em: string | null | undefined;
    let pw: string | null | undefined;
    try {
      em = await promptLoginEmail();
      if (!em) return;
      pw = await promptLoginPassword(em);
      if (!pw) return;
    } finally {
      sensitivePromptActive = false;
    }
    const ok = await auth.signIn(em, pw);
    if (!ok) {
      vscode.window.showErrorMessage("marketingX: login failed — check email/password or your connection");
      return;
    }
    connected = true;
    email = await auth.email();
    vscode.window.showInformationMessage("marketingX: signed in");
    sendHeartbeat();
    if (permissions.current() === "unknown" && project) void runConsent();
    void queue.flush(auth).then((sent2) => {
      if (sent2 > 0) {
        lastSyncAt = new Date().toISOString();
        vscode.window.showInformationMessage(`marketingX: ${sent2} queued moment(s) synced`);
      }
      refreshUi();
    });
    refreshUi();
  };

  const runConsent = async () => {
    if (!project) return;
    sensitivePromptActive = true;
    let choice: Awaited<ReturnType<typeof promptConsent>>;
    try {
      choice = await promptConsent(project);
    } finally {
      sensitivePromptActive = false;
    }
    if (!choice || choice === "notnow") return; // deferred — asked again next session
    const ev = choice === "tracked" ? ({ type: "track" } as const) : ({ type: "never" } as const);
    const next = transition(permissions.current(), ev);
    if (next !== permissions.current()) {
      void permissions.setProject(next as "tracked" | "never");
    }
    if (choice === "tracked") {
      vscode.window.showInformationMessage(`marketingX: tracking "${project}" — moments will be captured`);
    } else {
      vscode.window.showWarningMessage(`marketingX: "${project}" will never be tracked`);
    }
    refreshUi();
  };

  const runNote = async () => {
    if (!isCapturing()) {
      vscode.window.showWarningMessage("marketingX: project not tracked — enable tracking first");
      return;
    }
    const text = await promptNote();
    if (!text) return;
    aggregator.noteUserNote(text);
    const files = fileTracker?.drain() ?? [];
    const moments = aggregator.closeBlock(files, 0, 0);
    void emitMoments(moments);
    vscode.window.showInformationMessage("marketingX: note captured");
    refreshUi();
  };

  // ---------- v9 screenshots: manual hotkey + privacy-gated automatic triggers ----------
  // manual hotkey: full-screen capture + explicit confirm window — the user asked for it,
  // the user confirms it. review_status stays pending_review in the inbox.
  const runScreenshot = async () => {
    if (!isCapturing()) return;
    if (!project) return;
    if (secretsVisibleNow()) {
      vscode.window.showWarningMessage("marketingX: a secrets/.env file is visible in the editor — screenshot skipped");
      return;
    }
    try {
      const shot = await captureScreen(context.extensionUri);
      const proceed = await confirmUploadWindow();
      if (!proceed) {
        vscode.window.showInformationMessage("marketingX: screenshot discarded");
        return;
      }
      const res = await apiCall(auth, "POST", "/api/assets", {
        project,
        image_base64: shot.base64,
        width: shot.width,
        height: shot.height,
        capture_mode: "manual",
        capture_trigger: "manual",
        capture_scope: shot.scope,
        visual_hash: shot.visualHash,
      });
      if (res) {
        vscode.window.showInformationMessage("marketingX: screenshot saved — vision qa runs automatically now");
      } else {
        vscode.window.showWarningMessage("marketingX: screenshot upload failed — offline or server error");
      }
    } catch (e) {
      vscode.window.showErrorMessage(`marketingX: screenshot failed — ${(e as Error).message}`);
    }
  };

  // first-use consent: the first automatic trigger asks once per project.
  // auto_upload copy is deliberately scary — it is a trusted-personal-projects mode.
  const promptShotConsent = async (): Promise<void> => {
    sensitivePromptActive = true;
    try {
      const pick = await vscode.window.showInformationMessage(
        `marketingX: automatic screenshots for "${project}"? captures happen at milestones (tests green, errors fixed…). activity tracking is already on — this is separate.`,
        { modal: true },
        "candidates — review before upload",
        "auto-upload (trusted projects only)",
        "off"
      );
      if (pick === "candidates — review before upload") {
        setShotMode("candidate_review");
        vscode.window.showInformationMessage("marketingX: screenshot candidates will wait for your approval in the sidebar");
      } else if (pick === "auto-upload (trusted projects only)") {
        const confirm2 = await vscode.window.showWarningMessage(
          "auto-upload sends editor-window screenshots to your server without per-shot review. full-screen is never auto-uploaded. ignore rules still apply. sure?",
          { modal: true },
          "yes, auto-upload"
        );
        if (confirm2) {
          setShotMode("auto_upload");
        } else {
          setShotMode("candidate_review");
        }
      } else {
        setShotMode("off");
      }
    } finally {
      sensitivePromptActive = false;
    }
  };

  const uploadCapture = async (shot: { base64: string; width: number; height: number; visualHash: string; scope: string }, meta: Record<string, unknown>): Promise<boolean> => {
    const res = await apiCall(auth, "POST", "/api/assets", {
      project,
      image_base64: shot.base64,
      width: shot.width,
      height: shot.height,
      visual_hash: shot.visualHash,
      ...meta,
    });
    return !!res;
  };

  // the automatic trigger pipeline: budget -> consent -> gates -> delayed window capture ->
  // visual dedupe -> candidate queue (candidate_review) or direct upload (auto_upload).
  // every uncertainty fails closed: skip silently, count only.
  let triggerSkips = 0;
  const handleTrigger = (ev: TriggerEvent) => {
    if (!isCapturing() || !project || !connected) return;

    // first trigger ever — consent before anything else
    if (!shotModeAsked()) {
      void promptShotConsent();
      return; // this trigger is spent asking; the next one captures
    }
    const mode = getShotMode() ?? "off";
    if (mode === "off") return;

    const budgetSkip = triggerBudget.check(ev.trigger);
    if (budgetSkip) {
      triggerSkips++;
      return;
    }

    // capture 1.5s after the trigger — terminal/ui final state settles first
    setTimeout(async () => {
      try {
        const gate = evaluateGates({
          tracked: permissions.current() === "tracked" && !paused,
          screenshotMode: mode,
          ignoreEngine,
          sensitivePromptActive,
          lastUserActivity,
        });
        if (!gate.ok) {
          triggerSkips++;
          return;
        }

        // auto captures are always window-scoped — full-screen auto is impossible by design
        const shot = await captureWindow(context.extensionUri);
        // focus race: user may have alt-tabbed during the capture — re-verify and discard
        if (!vscode.window.state.focused) {
          triggerSkips++;
          return;
        }
        if (triggerBudget.isVisualDupe(shot.visualHash)) {
          triggerSkips++;
          return;
        }
        triggerBudget.recordFired(ev.trigger, shot.visualHash);

        if (mode === "candidate_review") {
          // before/after pairing: a resolution shot pairs with the last bug_context candidate
          const pair = ev.trigger === "resolution" ? lastBugContextCandidate ?? undefined : undefined;
          const cand = candidates.add(shot, ev.trigger, pair);
          if (ev.trigger === "bug_context") lastBugContextCandidate = cand.id;
          if (ev.trigger === "resolution") lastBugContextCandidate = null;
          vscode.window.showInformationMessage(
            `marketingX: screenshot candidate captured (${ev.detail}) — review in sidebar`,
            "review now"
          ).then((pick) => {
            if (pick) sidebar.reveal();
          });
          refreshUi();
        } else {
          // auto_upload — window scope only, server enforces this too
          const ok = await uploadCapture(shot, {
            capture_mode: "auto",
            capture_trigger: ev.trigger,
            capture_scope: "window",
            candidate_approved: false,
          });
          if (!ok) triggerSkips++;
        }
      } catch {
        triggerSkips++; // capture failure fails closed — never crash, never retry aggressively
      }
    }, 1500);
  };

  // complex_struggle + resolution milestones surface through the moment aggregator
  const maybeAutoShot = (moments: Moment[]) => {
    for (const m of moments) {
      if (m.moment_type === "struggle") handleTrigger({ trigger: "complex_struggle", detail: "long focused struggle" });
      if (m.moment_type === "tests_green") handleTrigger({ trigger: "success_result", detail: "tests green" });
      if (m.moment_type === "shipped") handleTrigger({ trigger: "success_result", detail: "deploy success" });
      if (m.moment_type === "errors_fixed") handleTrigger({ trigger: "resolution", detail: "errors fixed" });
    }
  };

  const sidebar = new SidebarProvider(context.extensionUri, {
    getSnapshot: snapshot,
    onTogglePause: () => {
      if (permissions.current() !== "tracked" && permissions.current() !== "paused") return;
      paused = !paused;
      pauseReason = paused ? "manual" : null;
      if (paused) {
        vscode.window.showInformationMessage("marketingX: paused — nothing is being captured");
      } else {
        vscode.window.showInformationMessage("marketingX: resumed");
      }
      refreshUi();
    },
    onRequestSignIn: () => void runSignIn(),
    onSignOut: () => {
      void auth.signOut();
      connected = false;
      email = null;
      stopCapture();
      vscode.window.showInformationMessage("marketingX: signed out");
      refreshUi();
    },
    onRequestConsent: () => void runConsent(),
    onRequestNote: () => void runNote(),
    onOpenDashboard: () => {
      void vscode.env.openExternal(vscode.Uri.parse("https://marketingx.pages.dev"));
    },
    onRefreshInbox: () => void refreshInbox(false),
    onApproveDraft: (id) => {
      void approveDraft(auth, id).then((res) => {
        if (res) {
          vscode.window.showInformationMessage("marketingX: approved — ready to post");
        } else {
          vscode.window.showWarningMessage("marketingX: approve failed — offline or server error");
        }
        void refreshInbox(false);
      });
    },
    onRejectDraft: (id) => {
      void rejectDraft(auth, id).then((res) => {
        if (!res) {
          vscode.window.showWarningMessage("marketingX: reject failed — offline or server error");
        } else {
          // undo snackbar — reverts strictly within the review flow
          void vscode.window.showInformationMessage("marketingX: draft rejected", "undo").then((pick) => {
            if (pick === "undo") {
              void unrejectDraft(auth, id).then(() => void refreshInbox(false));
            }
          });
        }
        void refreshInbox(false);
      });
    },
    onRefineDraft: (id, kind, text) => {
      void refineDraft(auth, id, kind, text).then((res) => {
        if (res) {
          vscode.window.showInformationMessage("marketingX: refinement saved — hit regenerate to apply");
        } else {
          vscode.window.showWarningMessage("marketingX: refinement failed to save");
        }
        void refreshInbox(false);
      });
    },
    onRegenerateDraft: (id) => {
      void vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: "marketingX: regenerating draft…" },
        async () => {
          try {
            const res = await regenerateDraft(auth, id);
            if (res?.ok) {
              vscode.window.showInformationMessage(
                `marketingX: regenerated ($${(res.cost_usd ?? 0).toFixed(4)}) — verifier passed`
              );
            } else {
              vscode.window.showWarningMessage("marketingX: regenerate failed — offline or verifier rejected");
            }
          } catch (e) {
            vscode.window.showWarningMessage(`marketingX: ${(e as Error).message.slice(0, 140)}`);
          }
          void refreshInbox(false);
        }
      );
    },
    onOpenInX: (id) => {
      void (async () => {
        try {
          const res = await intentForDraft(auth, id);
          if (!res) {
            vscode.window.showWarningMessage("marketingX: could not build intent — offline or server error");
            return;
          }
          void vscode.env.openExternal(vscode.Uri.parse(res.intent_url));
          vscode.window.showInformationMessage("marketingX: opened in X — post manually, then mark posted in dashboard");
          void refreshInbox(false);
        } catch (e) {
          // 429 bip cap etc — surface server message
          vscode.window.showWarningMessage(`marketingX: ${(e as Error).message.slice(0, 140)}`);
        }
      })();
    },
    onReviewAsset: (id, action) => {
      void reviewAsset(auth, id, action).then((res) => {
        if (!res) {
          vscode.window.showWarningMessage("marketingX: asset review failed");
        } else if (action === "reject") {
          void vscode.window.showInformationMessage("marketingX: screenshot rejected — deleted after 24h", "undo").then((pick) => {
            if (pick === "undo") void undoRejectAsset(auth, id).then(() => void refreshInbox(false));
          });
        }
        void refreshInbox(false);
      });
    },
    onUndoRejectAsset: (id) => {
      void undoRejectAsset(auth, id).then(() => void refreshInbox(false));
    },
    // v9 candidate flow: approval means upload permission + use approval both — one action, no duplicate review.
    // discard means zero trace: no upload, no metadata, local file deleted.
    onApproveCandidate: (id) => {
      void (async () => {
        const read = candidates.read(id);
        if (!read) {
          refreshUi();
          return;
        }
        const cand = read.candidate;
        // before/after pairing: if the paired bug_context shot already uploaded, link its server asset id
        const uploadedMap = context.workspaceState.get<Record<string, string>>("uploadedCandidates", {});
        const pairedAssetId = cand.pairedCandidateId ? uploadedMap[cand.pairedCandidateId] : undefined;
        const res = await apiCall<{ ok: boolean; asset_id?: string }>(auth, "POST", "/api/assets", {
          project,
          image_base64: read.base64,
          width: cand.width,
          height: cand.height,
          visual_hash: cand.visualHash,
          capture_mode: "auto",
          capture_trigger: cand.trigger,
          capture_scope: cand.scope,
          candidate_approved: true,
          paired_asset_id: pairedAssetId,
        });
        const ok = !!res;
        if (ok && res?.asset_id) {
          uploadedMap[id] = res.asset_id;
          void context.workspaceState.update("uploadedCandidates", uploadedMap);
        }
        candidates.discard(id); // approved or failed — the local copy never lingers
        if (ok) {
          vscode.window.showInformationMessage("marketingX: candidate uploaded — vision qa running");
        } else {
          vscode.window.showWarningMessage("marketingX: candidate upload failed — server rejected or offline");
        }
        refreshUi();
        void refreshInbox(false);
      })();
    },
    onDiscardCandidate: (id) => {
      candidates.discard(id);
      refreshUi();
    },
    onChangeScreenshotMode: () => {
      void promptShotConsent();
    },
    onVisibilityChange: (visible) => {
      sidebarVisible = visible;
      if (visible) void refreshInbox(false);
    },
  }, vscode.Uri.file(candidatesDir()));

  // smart polling: only while the sidebar is visible — hidden means zero background traffic
  const inboxTimer = setInterval(() => {
    if (sidebarVisible && connected) void refreshInbox(true);
  }, 45_000);
  context.subscriptions.push({ dispose: () => clearInterval(inboxTimer) });

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider("marketingx.panel", sidebar, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  // ---------- status bar: compact dot + label ----------
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  statusBar.command = "marketingx.focus";
  statusBar.show();
  context.subscriptions.push(statusBar);

  const refreshUi = () => {
    const perm = permissions.current();
    const tracking = perm === "tracked" && !paused;
    const pending = queue.pendingCount();

    if (!connected) {
      statusBar!.text = "$(circle-outline) marketingX";
      statusBar!.tooltip = "marketingX: not connected — click to open";
    } else if (tracking) {
      statusBar!.text = "$(record) marketingX";
      statusBar!.tooltip = `marketingX: tracking "${project}"${pending > 0 ? ` — ${pending} queued` : ""}`;
    } else if (paused || perm === "paused") {
      statusBar!.text = "$(debug-pause) marketingX";
      statusBar!.tooltip = "marketingX: paused — click to open";
    } else {
      statusBar!.text = "$(circle-slash) marketingX";
      statusBar!.tooltip = `marketingX: ${perm} — click to open`;
    }

    const needsConsent = connected && perm === "unknown" && project !== null;
    sidebar.setBadge(needsConsent ? 1 : 0);
    sidebar.pushState();
  };

  // ---------- capture engine ----------
  const isCapturing = () => isCaptureAllowed(permissions.current(), paused) && root !== null;

  let fileTracker: FileTracker | null = null;
  let timeTracker: TimeTracker | null = null;
  let gitWatcher: GitWatcher | null = null;
  let errorWatcher: ErrorWatcher | null = null;
  let taskWatcher: TaskWatcher | null = null;
  let blockTimer: NodeJS.Timeout | null = null;

  const emitMoments = async (moments: Moment[]) => {
    for (const m of moments) {
      queue.push(m);
      recentMoments.push({ type: m.moment_type, at: m.at });
      if (recentMoments.length > 20) recentMoments.shift();
    }
    if (moments.length > 0) {
      const sent = await queue.flush(auth);
      if (sent > 0) lastSyncAt = new Date().toISOString();
      refreshUi();
      if (sent > 0) console.log(`marketingX: ${sent} moment(s) synced`);
      maybeAutoShot(moments);
    }
  };

  const startCapture = () => {
    if (fileTracker || !root) return;
    fileTracker = new FileTracker(root);
    timeTracker = new TimeTracker();
    errorWatcher = new ErrorWatcher();
    taskWatcher = new TaskWatcher();
    gitWatcher = new GitWatcher((message, stats) => {
      if (isCapturing()) aggregator.noteCommit(message, stats);
    });

    // v9 real-time trigger wiring — transitions as they happen, not at block close
    errorWatcher.onTransition = (t) => {
      const ev = classifyErrorTransition(t.type, t.count);
      if (ev) handleTrigger(ev);
    };
    taskWatcher.onRun = (run, recentFailSameTask) => {
      const ev = classifyTaskRun(run.kind, run.name, run.success, recentFailSameTask);
      if (ev) handleTrigger(ev);
    };
    taskWatcher.onStart = (name) => {
      const ev = classifyTaskStart(name);
      if (ev) handleTrigger(ev);
    };

    const blockMs = cfg().focusBlockMinutes * 60_000;
    blockTimer = setInterval(async () => {
      if (!isCapturing()) {
        fileTracker?.drain();
        timeTracker?.drain();
        errorWatcher?.drain();
        taskWatcher?.drain();
        return;
      }
      const files = fileTracker!.drain();
      const time = timeTracker!.drain();
      const errors = errorWatcher!.drain();
      const tasks = taskWatcher!.drain();
      const moments = aggregator.closeBlock(files, time.activeMinutes, time.blockMinutes, { errors, tasks });
      await emitMoments(moments);
    }, blockMs);

    const actTimer = setInterval(() => refreshUi(), 60_000);
    context.subscriptions.push({ dispose: () => clearInterval(actTimer) });
  };

  const stopCapture = () => {
    fileTracker?.dispose();
    timeTracker?.dispose();
    gitWatcher?.dispose();
    errorWatcher?.dispose();
    taskWatcher?.dispose();
    if (blockTimer) clearInterval(blockTimer);
    fileTracker = null;
    timeTracker = null;
    gitWatcher = null;
    errorWatcher = null;
    taskWatcher = null;
    blockTimer = null;
  };

  // v9 idle gate input — any edit or terminal interaction is user activity
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument(() => {
      lastUserActivity = Date.now();
    }),
    vscode.window.onDidChangeWindowState((st) => {
      if (st.focused) lastUserActivity = Date.now();
    })
  );

  permissions.onDidChange((state) => {
    if (state === "tracked") startCapture();
    else stopCapture();
    refreshUi();
  });
  if (permissions.current() === "tracked") startCapture();

  // ---------- commands ----------
  context.subscriptions.push(
    vscode.commands.registerCommand("marketingx.connect", () => void runSignIn()),
    vscode.commands.registerCommand("marketingx.focus", () => sidebar.reveal()),
    vscode.commands.registerCommand("marketingx.pause", () => {
      paused = !paused;
      vscode.window.showInformationMessage(paused ? "marketingX: paused — nothing is being captured" : "marketingX: resumed");
      refreshUi();
    }),
    vscode.commands.registerCommand("marketingx.projectPermission", () => void runConsent()),
    vscode.commands.registerCommand("marketingx.captureNote", () => void runNote()),
    vscode.commands.registerCommand("marketingx.openDashboard", () => {
      void vscode.env.openExternal(vscode.Uri.parse("https://marketingx.pages.dev"));
    }),
    vscode.commands.registerCommand("marketingx.captureScreenshot", () => void runScreenshot()),
    vscode.commands.registerCommand("marketingx.screenshotMode", () => void promptShotConsent())
  );

  // ---------- startup ----------
  const session = await auth.session();
  connected = !!session;
  email = await auth.email();
  if (connected) {
    // upsert local permission — server may have missed it if endpoints weren't live yet
    const localPerm = permissions.current();
    if (localPerm !== "unknown") {
      void permissions.setProject(localPerm as "tracked" | "never" | "paused").then(() => refreshUi());
    }
    void permissions.syncFromServer().then(() => refreshUi());
    void queue.flush(auth).then((sent) => {
      if (sent > 0) refreshUi();
    });
    // consent is asked once per project, centered — badge nudges if dismissed
    if (permissions.current() === "unknown" && project) {
      setTimeout(() => void runConsent(), 3000); // let the editor settle first
    }
    sendHeartbeat();
    // screenshot consent re-sync — if the server missed it (migration timing, offline at consent),
    // enforcement would silently reject captures. startup is the reliable retry point.
    if (shotModeAsked()) {
      const m = getShotMode();
      if (m) syncShotModeToServer(m);
    }
    void refreshInbox(false);
  }
  refreshUi();
}

export function deactivate() {
  statusBar?.dispose();
}
