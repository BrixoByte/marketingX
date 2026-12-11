import * as vscode from "vscode";
import { execFile } from "node:child_process";

type GitExtension = {
  getAPI(version: 1): {
    repositories: {
      state: { HEAD?: { commit?: string } };
      rootUri: { fsPath: string };
      onDidChangeState: vscode.Event<void>;
    }[];
    onDidOpenRepository: vscode.Event<unknown>;
  };
};

function git(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, timeout: 10_000 }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout.trim());
    });
  });
}

/**
 * Watches the built-in VS Code git extension for new commits.
 * Captures message + diff stats only — never file contents.
 */
export class GitWatcher implements vscode.Disposable {
  private disposables: vscode.Disposable[] = [];
  private lastSeenCommit = new Map<string, string>();

  constructor(private onCommit: (message: string, stats: string) => void) {
    const ext = vscode.extensions.getExtension<GitExtension>("vscode.git");
    if (!ext) return;
    void ext.activate().then(() => {
      try {
        const api = ext.exports.getAPI(1);
        for (const repo of api.repositories) this.watchRepo(repo);
        this.disposables.push(
          api.onDidOpenRepository((r) => this.watchRepo(r as never))
        );
      } catch {
        /* git api unavailable — commit signal simply won't fire */
      }
    });
  }

  private watchRepo(repo: {
    state: { HEAD?: { commit?: string } };
    rootUri: { fsPath: string };
    onDidChangeState: vscode.Event<void>;
  }) {
    const root = repo.rootUri.fsPath;
    this.disposables.push(
      repo.onDidChangeState(() => {
        const head = repo.state.HEAD?.commit;
        if (!head) return;
        const seen = this.lastSeenCommit.get(root);
        if (seen === head) return;
        if (seen) {
          // head moved — a new commit happened (not just a checkout of same commit)
          void this.captureCommit(root, head);
        }
        this.lastSeenCommit.set(root, head);
      })
    );
  }

  private async captureCommit(root: string, hash: string) {
    try {
      const [msg, stat] = await Promise.all([
        git(["log", "-1", "--format=%s", hash], root),
        git(["diff", "--shortstat", `${hash}~1`, hash], root).catch(() => "first commit"),
      ]);
      // guard: never send anything that looks like a secret
      if (/api[_-]?key|secret|token|password/i.test(msg)) return;
      this.onCommit(msg.slice(0, 140), stat.slice(0, 80));
    } catch {
      /* git failed — skip silently */
    }
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
  }
}
