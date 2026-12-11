import * as vscode from "vscode";
import { Auth } from "./auth";
import { setProjectStatus, getProjectStatuses, type TrackedStatus } from "./api";
import { projectId } from "./config";

const LOCAL_KEY = "marketingx.projectStatus"; // per-workspace cache in workspaceState

export type PermissionState = "unknown" | TrackedStatus;

/**
 * Per-project permission model. Nothing is captured unless status === "tracked".
 * State lives server-side (tracked_projects) with a local cache for offline use.
 */
export class Permissions {
  private state: PermissionState = "unknown";
  private readonly emitter = new vscode.EventEmitter<PermissionState>();
  readonly onDidChange = this.emitter.event;

  constructor(
    private wsState: vscode.Memento,
    private auth: Auth
  ) {
    this.state = (wsState.get<PermissionState>(LOCAL_KEY)) ?? "unknown";
  }

  current(): PermissionState {
    return this.state;
  }

  private async setState(s: PermissionState) {
    this.state = s;
    await this.wsState.update(LOCAL_KEY, s);
    this.emitter.fire(s);
  }

  async setProject(status: TrackedStatus): Promise<void> {
    const project = projectId();
    if (!project) return;
    // optimistic local update — server sync in background, offline-safe
    await this.setState(status);
    try {
      await setProjectStatus(this.auth, project, status);
    } catch {
      // offline — local state is source of truth until next sync
    }
  }

  async syncFromServer(): Promise<void> {
    const project = projectId();
    if (!project) return;
    try {
      const statuses = await getProjectStatuses(this.auth);
      if (statuses && statuses[project] && statuses[project] !== this.state) {
        await this.setState(statuses[project]);
      }
    } catch {
      /* offline */
    }
  }

}
