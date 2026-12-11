# marketingX — VS Code / Devin extension

Captures real dev activity (file activity counts, commits, focus time, your one-line notes)
in projects you explicitly allow, aggregates it into meaningful "moments", and sends them
to your marketingX pipeline — where a human (you) reviews drafts before anything reaches X.

## Privacy model

- **Zero capture until explicit consent.** First run in each workspace shows an in-sidebar
  consent card: track / never / not now. Dismissing it means nothing is captured.
- **Never-list is permanent** per project and enforced server-side too (403).
- File contents are never captured — only redacted paths, counts, languages.
- `.env`, secrets, keys: even their paths are excluded.
- Session token lives in the editor's SecretStorage — never settings.json or plain files.
- The extension never talks to X. No auto-posting, ever.

## Install

```bash
npm install   # at repo root
cd apps/ide-extention
npm run package   # produces marketingx.vsix
```

Then install the `.vsix` into your editor
(`Extensions: Install from VSIX…` or `devin-desktop --install-extension marketingx.vsix`).

## Develop

- `npm run build` — bundle extension host + webview client
- `npx vitest run` — unit tests (protocol, consent machine, note counter)
- F5 with the included launch config for a dev host

## Architecture

```
src/
  extension.ts        wiring only
  auth.ts             supabase session in SecretStorage
  permissions.ts      per-project consent state (server-synced)
  tracker.ts          file activity + focus time signals
  gitwatch.ts         commit detection via vscode.git api
  moments.ts          aggregation + significance rules + offline queue
  sidebar/view.ts     WebviewView provider, CSP, message handling
  sidebar/client.ts   webview app (vanilla ts, bundled to media/sidebar.js)
  ui/protocol.ts      typed host<->webview messages + validators (pure)
  ui/consentMachine.ts  consent transitions (pure)
  ui/noteCounter.ts   280-char counter logic (pure)
media/sidebar.css     design tokens — dark first, light via body.vscode-light
```

## Known limitations

- **Login is magic-link OTP** — no password is ever typed into or stored by the extension.
  Supabase emails a 6-digit code; the user pastes it into the centered input.
  Requires the Supabase magic-link email template to include the `{{ .Token }}` code
  (default templates do).
- **Popups (login, note, consent) use the editor's own centered palette surface**
  (QuickPick/InputBox) — the same surface as the command palette, keyboard-native
  with focus trapping for free. The sidebar itself never renders forms.
- **"Open dashboard" shows the editor's built-in trusted-domain confirmation once** —
  that prompt belongs to the editor's security model and intentionally cannot be restyled
  or bypassed. After trusting the domain once it stops asking.
- Consent lives in the sidebar; if the sidebar is collapsed the activity-bar badge (1)
  signals that input is needed.
