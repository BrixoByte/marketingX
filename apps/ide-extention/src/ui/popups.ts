// centered palette-style popups — vscode QuickPick/InputBox are the editor's own
// centered overlay surface (same as command palette / file search), keyboard-native
// and focus-trapped for free. nothing renders inside the sidebar.

import * as vscode from "vscode";
import { countNote, NOTE_MAX } from "./noteCounter";

// ---------- consent ----------
export type ConsentChoice = "tracked" | "never" | "notnow";

export async function promptConsent(project: string): Promise<ConsentChoice | null> {
  const pick = await vscode.window.showQuickPick(
    [
      {
        label: "$(check) track project",
        description: "recommended",
        detail: "file activity counts, commits and focus time become draft material — contents are never captured",
        choice: "tracked" as const,
      },
      {
        label: "$(circle-slash) not now",
        detail: "ask again later — nothing is captured until you choose",
        choice: "notnow" as const,
      },
      {
        label: "$(error) never track",
        detail: "permanently ignore this project (client work, private repos)",
        choice: "never" as const,
      },
    ],
    {
      title: `marketingX — track activity in "${project}"?`,
      placeHolder: "nothing is captured without your permission",
      ignoreFocusOut: true,
    }
  );
  return pick?.choice ?? null;
}

// ---------- write note ----------
export async function promptNote(): Promise<string | null> {
  const text = await vscode.window.showInputBox({
    title: "marketingX — write note",
    prompt: `one line of real context — kya tricky tha? (max ${NOTE_MAX} chars)`,
    placeHolder: "spent 2 hours on RLS because publishable key…",
    ignoreFocusOut: false,
    validateInput: (value) => {
      const c = countNote(value);
      if (c.state === "over")
        return { message: `${-c.remaining} characters over the ${NOTE_MAX} limit`, severity: vscode.InputBoxValidationSeverity.Error };
      if (c.state === "warning")
        return { message: `${c.remaining} characters left`, severity: vscode.InputBoxValidationSeverity.Warning };
      if (c.state === "ok") return { message: `${c.remaining} characters left`, severity: vscode.InputBoxValidationSeverity.Info };
      return null;
    },
  });
  if (!text || text.trim().length === 0) return null;
  return text.trim();
}

// ---------- login: magic-link otp ----------
export async function promptLoginEmail(): Promise<string | null> {
  const email = await vscode.window.showInputBox({
    title: "marketingX — sign in (1/2)",
    prompt: "your account email",
    placeHolder: "you@example.com",
    ignoreFocusOut: true,
    validateInput: (v) => (v.includes("@") && v.includes(".") ? null : "enter a valid email"),
  });
  return email?.trim() ?? null;
}

export async function promptLoginPassword(email: string): Promise<string | null> {
  const password = await vscode.window.showInputBox({
    title: "marketingX — sign in (2/2)",
    prompt: `password for ${email} — it goes straight to supabase, never stored anywhere`,
    placeHolder: "password",
    password: true,
    ignoreFocusOut: true,
    validateInput: (v) => (v.length >= 6 ? null : "password required"),
  });
  return password ?? null;
}
