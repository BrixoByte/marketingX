# marketingX dashboard

React + Vite + Tailwind review UI. Deploys to Cloudflare Pages.

## Setup

```bash
cp .env.example .env.local   # fill in supabase url + publishable (anon) key
npm install                  # from repo root
npm run dev:dashboard        # vite on :5173 (proxies /api to :8787)
npm run dev:api              # wrangler dev on :8787
```

Env vars: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (publishable key — never the service role key), `VITE_API_BASE_URL`.

## Auth

Supabase email magic link. Browser uses anon key + user JWT only; RLS enforced server-side.

## Keyboard shortcuts

`j/k` move, `a` approve, `e` edit, `r` reject, `o` open in X, `g` queue, `?` help.

## Deploy to Cloudflare Pages

```bash
npm run build --workspace @marketingx/dashboard
npx wrangler pages deploy apps/dashboard/dist --project-name marketingx-dashboard
```

Set the same `VITE_*` vars in the Pages project settings (they are build-time, so use CI or rebuild after changing). Point `VITE_API_BASE_URL` at the deployed Workers URL.
