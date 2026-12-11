import * as vscode from "vscode";
import type { PermissionState } from "./permissions";

export type PanelSnapshot = {
  permission: PermissionState;
  paused: boolean;
  pendingQueue: number;
  recentMoments: { type: string; at: string }[];
  filesActive: number;
  connected: boolean;
};

/** Simple tree view for the activity-bar panel. */
export class PanelProvider implements vscode.TreeDataProvider<PanelItem> {
  private snapshot: PanelSnapshot = {
    permission: "unknown",
    paused: false,
    pendingQueue: 0,
    recentMoments: [],
    filesActive: 0,
    connected: false,
  };
  private readonly emitter = new vscode.EventEmitter<PanelItem | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;

  update(patch: Partial<PanelSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.emitter.fire(undefined);
  }

  getTreeItem(element: PanelItem): vscode.TreeItem {
    return element;
  }

  getChildren(): PanelItem[] {
    const s = this.snapshot;
    const items: PanelItem[] = [];

    // not logged in — nothing else matters, this is the one action
    if (!s.connected) {
      items.push(
        new PanelItem("connect account →", "plug", "marketingx.connect", "login with your marketingX account — nothing works before this")
      );
      return items;
    }

    const statusIcon = s.paused ? "debug-pause" : s.permission === "tracked" ? "record" : "circle-slash";
    items.push(
      new PanelItem(
        s.paused ? "paused" : `tracking: ${s.permission}`,
        statusIcon,
        "marketingx.projectPermission",
        s.permission === "tracked" ? "click to change permission" : "click to enable tracking"
      )
    );

    items.push(
      new PanelItem(`queue: ${s.pendingQueue} pending`, "cloud-upload", undefined, "offline moments waiting to sync")
    );
    items.push(
      new PanelItem(`active files this block: ${s.filesActive}`, "files", undefined)
    );

    if (s.recentMoments.length > 0) {
      items.push(new PanelItem("— recent moments —", "history", undefined));
      for (const m of s.recentMoments.slice(-5).reverse()) {
        items.push(
          new PanelItem(
            `${m.type} · ${new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
            "circle-small-filled",
            undefined
          )
        );
      }
    }

    items.push(new PanelItem("write note…", "edit", "marketingx.captureNote", "the one-line context that makes posts good"));
    items.push(new PanelItem("open dashboard", "link-external", "marketingx.openDashboard"));
    return items;
  }
}

class PanelItem extends vscode.TreeItem {
  constructor(
    label: string,
    icon: string,
    commandId?: string,
    tooltip?: string
  ) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.iconPath = new vscode.ThemeIcon(icon);
    if (commandId) this.command = { command: commandId, title: label };
    if (tooltip) this.tooltip = tooltip;
  }
}
