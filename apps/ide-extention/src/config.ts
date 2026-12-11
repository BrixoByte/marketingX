import * as vscode from "vscode";

export function cfg() {
  const c = vscode.workspace.getConfiguration("marketingx");
  return {
    apiBaseUrl: (c.get<string>("apiBaseUrl") ?? "").replace(/\/$/, ""),
    supabaseUrl: (c.get<string>("supabaseUrl") ?? "").replace(/\/$/, ""),
    supabaseAnonKey: c.get<string>("supabaseAnonKey") ?? "",
    focusBlockMinutes: c.get<number>("focusBlockMinutes") ?? 25,
  };
}

/** Project identity: git remote-ish folder name — stable across machines for same repo. */
export function projectId(): string | null {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) return null;
  return folder.name;
}

export function workspaceRoot(): string | null {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
}
