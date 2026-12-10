# marketingX

A personal build-in-public copilot: it turns your development activity (notes, commits, tests, screenshots) into reviewed, ready-to-post X (Twitter) drafts — you always post manually, nothing is ever auto-posted.

## How it works

```
devlog CLI / Devin hooks  -->  events (Supabase)  -->  LLM pipeline (OpenRouter)
                                                            |
                                     understand -> draft -> verify -> secret scan
                                                            |
                                                    review dashboard
                                                            |
                                          you pick a variant, edit, approve
                                                            |
                                        "Open in X" (intent link, manual)
                                                            |
                                              you click Schedule/Post in X
```

**Hard rules:** no auto-posting, max 2 originals/day (enforced server-side), duplicate detection, pre-LLM secret scan, screenshots QA'd by a vision model before use.

## Monorepo layout

| Path | What |
|---|---|
| `packages/x-intent` | X intent-URL builder (pure function, tested) |
| `packages/core` | shared zod schemas, weighted char counter, similarity |
| `packages/safety` | deterministic secret scan (pre-LLM) |
| `packages/llm` | OpenRouter provider, understand/draft/verify pipeline, screenshot QA |
| `apps/cli` | `devlog` CLI — note/snap/commit/test/process/hook/summary |
| `apps/api` | Hono API on Cloudflare Workers |
| `apps/dashboard` | React + Vite + Tailwind review dashboard |
| `supabase/migrations` | database schema |

## Setup

1. **Supabase** — create project, run `supabase/migrations/*.sql` in SQL Editor, create a private storage bucket `assets`.
2. **OpenRouter** — get an API key.
3. Root `.env.local`:
   ```
   SUPABASE_URL=...
   SUPABASE_SERVICE_ROLE_KEY=...
   OPENROUTER_API_KEY=...
   ```
4. `apps/dashboard/.env.local`:
   ```
   VITE_SUPABASE_URL=...
   VITE_SUPABASE_ANON_KEY=...
   VITE_API_BASE_URL=https://marketingx-api.<you>.workers.dev
   ```
5. `npm install`

## Daily use

```bash
npm run dev -w apps/api         # local API (or use the deployed worker)
npm run dev -w apps/dashboard   # dashboard at localhost:5173

devlog note "shipped the queue redesign"   # capture a moment
devlog commit                              # capture last commit
devlog hook                                # auto-capture every commit (per repo)
devlog test "npm test"                     # capture test results
devlog process                             # run the LLM pipeline
devlog summary                             # today's best candidates
```

Then open the dashboard, pick a variant, edit if needed, approve, and **Open in X** — the composer opens prefilled; you schedule or post it yourself.

## Deployment

- **API**: `cd apps/api && npx wrangler deploy` (secrets via `wrangler secret put`)
- **Dashboard**: Cloudflare Pages connected to the GitHub repo — every push to `main` auto-deploys. Build: `npm run build --workspace=apps/dashboard`, output `apps/dashboard/dist`, env vars `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL`.

## Cost

Runs on free tiers (Supabase, Cloudflare) + OpenRouter usage — measured at roughly **$0.002 per drafted event**; the Costs page tracks spend against a $3/month budget.
