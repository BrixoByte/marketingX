import * as vscode from "vscode";
import { Auth } from "./auth";
import { Permissions } from "./permissions";
import { FileTracker, TimeTracker } from "./tracker";
import { ErrorWatcher, TaskWatcher } from "./signals";
import { Aggregator, MomentQueue, type Moment } from "./moments";
import { GitWatcher } from "./gitwatch";
import { SidebarProvider } from "./sidebar/view";
import { isCaptureAllowed, transition } from "./ui/consentMachine";
import { captureScreen, secretsVisibleNow, confirmUploadWindow } from "./screenshot";
import { apiCall } from "./api";
import { promptConsent, promptNote, promptLoginEmail, promptLoginPassword } from "./ui/popups";
import type { Snapshot } from "./ui/protocol";
import { cfg, projectId, workspaceRoot } from "./config";

let statusBar: vscode.StatusBarItem | undefined;

export async function activate(context: vscode.ExtensionContext) {
  const root = workspaceRoot();
  const project = projectId();

  const auth = new Auth(context.secrets);
  const permissions = new Permissions(context.workspaceState, auth);
  const aggregator = new Aggregator();
  const queue = new MomentQueue(context.globalStorageUri.fsPath);

  let paused = false;
  let connected = false;
  let email: string | null = null;
  let recentMoments: { type: string; at: string }[] = [];

  // ---------- sidebar webview (state rendering only — feedback is native notifications) ----------
  const snapshot = (): Snapshot => ({
    connected,
    email,
    project,
    permission: permissions.current(),
    paused,
    queuePending: queue.pendingCount(),
    filesActive: fileTracker?.peekCount() ?? 0,
    recentMoments,
  });

  // ---------- centered popup flows ----------
  const runSignIn = async () => {
    const em = await promptLoginEmail();
    if (!em) return;
    const pw = await promptLoginPassword(em);
    if (!pw) return;
    const ok = await auth.signIn(em, pw);
    if (!ok) {
      vscode.window.showErrorMessage("marketingX: login failed — check email/password or your connection");
      return;
    }
    connected = true;
    email = await auth.email();
    vscode.window.showInformationMessage("marketingX: signed in");
    if (permissions.current() === "unknown" && project) void runConsent();
    void queue.flush(auth).then((sent2) => {
      if (sent2 > 0) vscode.window.showInformationMessage(`marketingX: ${sent2} queued moment(s) synced`);
      refreshUi();
    });
    refreshUi();
  };

  const runConsent = async () => {
    if (!project) return;
    const choice = await promptConsent(project);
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

  // ---------- screenshots: manual hotkey + milestone auto-capture ----------
  let lastAutoShot = 0;
  const runScreenshot = async (trigger: "manual" | "auto") => {
    if (!isCapturing()) return;
    if (!project) return;
    if (secretsVisibleNow()) {
      if (trigger === "manual") {
        vscode.window.showWarningMessage("marketingX: a secrets/.env file is visible in the editor — screenshot skipped");
      }
      return;
    }
    try {
      const shot = await captureScreen();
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
      });
      if (res) {
        vscode.window.showInformationMessage("marketingX: screenshot saved — vision qa runs in the pipeline");
      } else {
        vscode.window.showWarningMessage("marketingX: screenshot upload failed — offline or server error");
      }
    } catch (e) {
      vscode.window.showErrorMessage(`marketingX: screenshot failed — ${(e as Error).message}`);
    }
  };

  const maybeAutoShot = (moments: Moment[]) => {
    if (!vscode.workspace.getConfiguration("marketingx").get<boolean>("autoScreenshots", true)) return;
    const milestone = moments.some((m) => ["tests_green", "shipped", "errors_fixed"].includes(m.moment_type));
    if (!milestone) return;
    if (Date.now() - lastAutoShot < 30 * 60_000) return; // one auto-shot per 30 min max
    lastAutoShot = Date.now();
    void runScreenshot("auto");
  };

  const sidebar = new SidebarProvider(context.extensionUri, {
    getSnapshot: snapshot,
    onTogglePause: () => {
      if (permissions.current() !== "tracked" && permissions.current() !== "paused") return;
      paused = !paused;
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
  });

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
    vscode.commands.registerCommand("marketingx.captureScreenshot", () => void runScreenshot("manual"))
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
  }
  refreshUi();
}

export function deactivate() {
  statusBar?.dispose();
}
