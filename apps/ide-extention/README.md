# marketingX

**Build-in-public copilot for developers**

Turns your dev progress into X post drafts. You approve every post, nothing is shared without consent.

## Overview

Your best build-in-public content already happens in your editor: a bug finally fixed, a test suite turning green, or a feature taking shape. The problem is finding time to write about it.

marketingX watches permitted projects for meaningful development moments and turns them into draft posts for X. You review every draft, edit it if needed, and publish it yourself. The extension never posts for you.

## Features

- **Consent-first tracking.** Tracking stays off in every project until you explicitly allow it.
- **Persistent "Never track" choice.** Exclude client, work, or private projects with one decision.
- **Privacy by default.** File contents are never captured. Only redacted paths, counts, languages, and activity metadata are used.
- **Automatic secret protection.** `.env` files, keys, and secret-like paths are excluded before anything leaves your editor.
- **Secure sign-in.** Your session stays in VS Code's secure storage, not in settings or plain-text files.
- **Human-in-the-loop publishing.** The extension never posts to X, and every draft requires your review and manual action.

## Your data, your control

- Nothing is captured until you allow a project.
- You can pause or stop tracking at any time from the sidebar.
- `.env` files, secrets, keys, and sensitive paths are excluded by default.
- Projects you mark **Never track** remain untracked until you explicitly change their permission.
- Optional milestone screenshots include a short cancel window before upload. You can turn them off in settings.
- Sign out to remove your session from this editor.

## How to use

1. Install marketingX from the Marketplace.
2. Select the marketingX icon in the Activity Bar and sign in with your marketingX account email and password.
3. Open a project and choose **Track project** when asked. You can also choose **Not now** or **Never track**.
4. Use **Write note** to add context yourself, or let marketingX find moments as you work. Review drafts in the dashboard.

## Requirements

- VS Code 1.96.0 or newer
- A marketingX account
- An internet connection for sign-in, sync, and draft generation

## Known limitations

- Sign-in uses your account email and password. The password is sent directly to the authentication service and is never stored by the extension.
- The first time you open the dashboard, VS Code asks you to confirm the link. This editor security step cannot be disabled by the extension.
- Sign-in, note, and consent prompts use VS Code's command-palette style and follow your editor theme.
- Automatic screenshots are currently available on Windows only. You can turn them off in settings.

## Support

- Open the [marketingX dashboard](https://marketingx.pages.dev) for account and product access.
- Report extension issues on [GitHub](https://github.com/BrixoByte/marketingX/issues).

## Changelog

### 0.5.1

- Polished the review inbox layout and screenshot controls.
- Simplified the capture status card.
- Added per-project extension status in the dashboard.

### 0.5.0

- Added a review inbox for approving, rejecting, refining, and snoozing drafts.
- Added screenshot review with approve, reject, and undo actions.
- Added draft refinement and regeneration controls.
- Added quiet hours and configurable review shortcuts.
