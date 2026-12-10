# marketingX: Personal Build-in-Public Copilot

Last reviewed: 2026-12-10

## 1. Goal

Ek personal tool jo development activity se post-worthy moments pakad kar X ke liye
draft banaye, screenshots ke saath review queue mein rakhe, aur har approved post ko
X ke **prefilled composer link** se open kare. Final **Post / Schedule** click hamesha
insaan karega.

### Non-goals (ye kabhi nahi banana)

- X par automatic posting (API ya browser automation dono nahi)
- Chrome extension jo X website par click, type ya scroll kare
- X cookies (`auth_token`, `ct0`), password ya 2FA secret kisi third-party ko dena
- Auto-like, auto-follow, auto-reply, auto-DM
- Competitor/account scraping ke liye apna main X account use karna

Wajah: X ki automation rules ke mutabiq website scripting "may result in the permanent
suspension of your account" tak le ja sakti hai, aur account ki zimmedari account owner par hai.

## 2. Final workflow

```text
Capture (CLI / git hook / screenshot hotkey / note)
   -> Supabase: events + assets
   -> LLM pipeline (extract -> draft -> verify)
   -> Supabase: drafts (status: needs_review | rejected | ready)
   -> Dashboard: review, edit, attach image
   -> "Open in X" button -> https://x.com/intent/post?text=...
   -> X composer opens prefilled
   -> You attach image, pick time in X calendar icon, click Schedule
   -> Supabase: status = scheduled (manual mark)
```

Rules:
- Ek din mein max **2 original posts**. Target 40-55 posts/month, lekin quality gate pass na ho to skip.
- Har post ka intent link generate hota hai, lekin koi bhi link auto-open nahi hota.
- Post publish hone ke baad X ka URL dashboard mein paste karna optional hai (analytics ke liye).

## 3. Layers (MVP: 5)

| # | Layer | Kaam | Model / tool |
|---|---|---|---|
| 1 | Capture | git commits, test results, notes, screenshots collect karna | Node CLI, git hooks, Devin CLI hooks |
| 2 | Understanding | post-worthy hai ya nahi, type, facts, confidence | Claude Haiku via OpenRouter (fallback: write model) |
| 3 | Content | 2 variants + optional poll, natural voice | GPT-5 mini via OpenRouter (fallback: Haiku) |
| 4 | Safety / verify | facts match, secret scan, risk score, quality gate | Deterministic regex scan + Haiku 5.5 |
| 5 | Review + handoff | queue, image attach, intent link generate, status track | Dashboard (React + Vite, cloud hosted) + Supabase |
| 6 | Radar / intel (future) | public X research se patterns, competitor moves, pain points aur swipe file nikalna | Read-only intel provider + LLM analysis |

Later (Phase 2+): analytics layer, feedback/learning layer. Radar Phase 5 candidate hai, core MVP ka hissa nahi.

### Layer details

**1. Capture**
- `devlog note "..."`: ek line ka context (sabse important input, quality isi se aati hai)
- `devlog snap`: screenshot file ko `assets/raw/` mein le, phir redaction ke baad upload
- `devlog commit`: last commit ka focused diff (full repo kabhi nahi)
- `devlog test`: test command chalaye, pass/fail summary save kare
- Git hook (`post-commit`): sirf metadata + one-line prompt "kya tricky tha?"
- Devin CLI hooks (`.devin/hooks.v1.json`): `PostToolUse` / `Stop` par session summary event bhej sakte ho.
  Hooks command type ke hain aur stdin par JSON milta hai, is liye CLI command ko hook se call karna asaan hai.

**2. Understanding**
Output JSON (schema Zod se validate):
```json
{
  "postworthy": true,
  "type": "progress | bug_story | feature_shipped | lesson | decision | demo | failure | milestone | question_poll | before_after | resource_drop | skip",
  "facts": ["..."],
  "user_impact": "...",
  "uncertainty": "...",
  "confidence": 0.0
}
```

**3. Content**
- Input sirf verified facts hon, raw diff nahi.
- Voice profile (20-30 apne purane posts) prompt mein examples ke taur par.
- Banned phrases: "excited to announce", "game changer", "thrilled", motivational closing lines.
- Output: 2 variants, har ek X ke 280 weighted characters ke andar.

**4. Safety / verify**
- Pehle deterministic checks (LLM se pehle):
  - secret regex: API keys, `.env` patterns, tokens, emails, private paths
  - file path filter (`C:\Users\...`, repo names jo private hain)
- Phir LLM verifier: draft ke har claim ka source fact se match.
- Screenshot QA (vision model): readable, crop theek, koi secret visible nahi.
- Final decision: `ready` | `needs_review` | `regenerate` | `reject`.

**5. Review + handoff**
- Dashboard par: draft, facts, screenshot preview, character count, risk badge.
- Buttons: Approve, Edit, Reject, Open in X.
- "Open in X" sirf intent URL banata hai aur new tab mein open karta hai.

### Dashboard information architecture

Dashboard do tarah ke pages ka system hoga:

1. **Layout shell (`AppShell`)** — khud ek content page nahi. Ye shared chrome provide karta hai:
   sidebar, header, auth state, theme toggle, daily cap, keyboard shortcuts aur mobile navigation.
2. **Internal pages** — ye sab same shell ke `<Outlet />` ke andar render hoti hain. Har page ka apna focused job hota hai.

Top-level routes:

| Route | Page | Purpose |
|---|---|---|
| `/` | Overview dashboard | daily posting state, costs, recent activity, quick actions |
| `/posts` | Posts workspace | drafts review/edit/approve aur Open-in-X flow |
| `/radar` | Radar home / digest | research intelligence ka daily actionable summary |

Radar nested routes (same `AppShell` ke andar):

| Route | Internal page | Covers |
|---|---|---|
| `/radar` | Today / digest | top opportunities, competitor moves, pain-point highlights, suggested angles |
| `/radar/feed` | Research feed | watched accounts + keyword/query results, save/ignore/analyze actions |
| `/radar/accounts` | Accounts / watchlist | competitors, creators, audience accounts, per-account movement |
| `/radar/patterns` | Patterns / insights | proven post patterns, audience pain mining, content gaps, positioning insights |
| `/radar/swipe` | Swipe file | saved posts with notes, tags, hook/type/CTA analysis |

Important mapping: “Proven post patterns”, “Competitor movement”, aur “Audience pain mining” alag-alag top-level pages nahi hain.
Ye Radar ke insight categories hain: patterns mostly `/radar/patterns` mein, competitor movement `/radar/accounts` + digest mein,
aur pain mining `/radar/patterns` + filtered feed mein surface hoti hai. Swipe file ka dedicated page `/radar/swipe` hai.

### Post type system

Random ya ek hi repeated format ke bajaye typed post formats use karne hain. Types consistency dete hain,
lekin har type ke andar wording/angle vary karna zaroori hai taake account robotic na lage.

| Type | Purpose | Required facts / asset | Notes |
|---|---|---|---|
| `progress` | regular build-in-public update | kya progress hui, kya blocked hai, next step | "Day X" use kar sakte ho, lekin har din exact same structure nahi |
| `bug_story` | problem → wrong assumption → root cause → fix | bug, impact, root cause, fix | aksar strongest type hota hai kyunke story hoti hai |
| `feature_shipped` | completed feature announce karna | feature, user benefit, context | sirf changelog nahi; kyun important hai explain karo |
| `lesson` | generalizable learning | situation, wrong belief, lesson | broad advice se zyada personal experience better hai |
| `decision` | technical/product tradeoff explain karna | options, chosen decision, reason | audience ko reasoning pasand hoti hai |
| `demo` | visual proof | screenshot/video almost mandatory | text simple rakho, media hero ho |
| `failure` | mistake/postmortem share karna | kya break hua, cost/time, lesson | authenticity build karta hai; overdramatize mat karo |
| `milestone` | measurable progress | metric/number, baseline, meaning | first working pipeline, first user, cost target etc. |
| `question_poll` | real audience input lena | actual open decision, 2-4 options | engagement farming ke liye fake poll mat chalao |
| `before_after` | improvement/refactor dikhana | before state, after state, measurable difference | screenshots/metrics ke saath best |
| `resource_drop` | freebie/lead magnet | resource, audience, benefit, delivery method | neeche dedicated workflow follow karo |
| `skip` | post-worthy nahi | — | low-quality filler post se better hai skip |

MVP prompting ke liye pehle 5 strong types enough hain: `progress`, `bug_story`, `feature_shipped`, `lesson`, `demo`.
Baqi types baad mein add hone chahiye. `resource_drop` marketing ke liye important hai is liye iska playbook pehle se defined hai.

Cadence guideline:

- same type back-to-back tabhi jab real event ho
- week mein mix rakho: progress + bug/feature + lesson/demo
- `question_poll` occasional rakho
- `resource_drop` week mein max 1-2 baar; useful resource ho tabhi

### Freebie / `resource_drop` workflow

Decision: forced comments ya unique one-time/device-locked links nahi. Freebie public ho sakta hai, lekin access ke liye
**landing page par email mandatory** hogi. Ye comment-count hack se zyada durable lead capture hai.

Recommended flow:

1. Main post mein hook + concrete benefit + kis audience ke liye hai.
2. Link **first reply/comment** mein manually add karo (main post clean rehta hai).
3. Link landing page par jata hai; resource access ke liye email mandatory hai.
4. Email capture honest ho: kya milega, kitni emails aayengi, unsubscribe ka option.
5. Comments access requirement nahi hote. Comments ke liye meaningful question poocho, e.g. "what are you building?" ya "which template would help most?"
6. Personalized replies manually karo. AI draft suggestions de sakti hai, lekin final edit/send insaan karega.
7. Fixed daily time block (15-30 min) rakho jismein comments review karke customized replies diye jayen.
8. Exact same reply repeatedly paste mat karo; repetitive replies spammy lagti hain.
9. Agar kisi ne sirf keyword/one-word comment kiya ho to har low-effort comment par long personalized reply zaroori nahi.
10. DM promise default CTA mat banao. Agar kabhi "I'll DM it" likha hi jaye, phir manually deliver karna mandatory hai.

What not to do:

- one-time links per commenter
- device-valid links
- forced comment-before-access logic
- unsolicited auto-DM
- keyword-search auto-replies
- browser automation se reply/DM

Tracking:

- per-post UTM-tagged landing page URL use karo; per-user unique URL ki zaroorat nahi.
- success metrics: profile visits, link clicks, email signups, follows, bookmarks/reposts — sirf comments nahi.
- future testing variants: direct link vs first-reply link vs small-scale comment-keyword manual replies.

### Radar / intel (Phase 5 candidate)

Radar ka purpose public X research ko **actionable content intelligence** mein convert karna hai.
Ye infinite scrolling feed ya competitor-copying tool nahi hona chahiye. Har research item ka end result
`save`, `ignore`, `insight`, ya `content angle` hona chahiye.

Core inputs:

- watched accounts: competitors, creators, indie hackers, devtool founders, potential customers
- keyword/query groups: audience pains, competitor complaints, resource posts, build-in-public examples
- manual pasted post URLs/text (v0 fallback; API se pehle bhi useful)

Core outputs:

1. **Proven post patterns** — kaunse hooks, structures, CTAs aur proof types repeatedly kaam kar rahe hain
2. **Competitor movement** — launches, pricing/positioning changes, repeated messaging, feature emphasis
3. **Audience pain mining** — public complaints, feature requests, “looking for”, “alternative to”, pricing/friction posts
4. **Swipe file** — useful posts saved with notes and structural analysis, copy karne ke liye nahi
5. **Content angles** — apne real product facts ke saath use karne ke liye ideas; external text verbatim copy nahi

Recommended query groups:

| Group | Example intent |
|---|---|
| Pain discovery | “looking for”, “I wish”, “why is it so hard”, niche-specific problems |
| Competitor friction | competitor name + `pricing`, `bug`, `alternative`, `wish`, `hate` |
| Resource examples | “free template”, “free checklist”, “prompt pack”, “swipe file” |
| Build-in-public patterns | `#buildinpublic`, launches, bug stories, milestones, demos |

Feed item actions:

| Action | Meaning |
|---|---|
| Save to swipe | inspiration library mein rakho |
| Ignore | future relevance scoring improve karne ke liye noise mark karo |
| Analyze structure | hook/type/CTA/proof/reason extract karo |
| Create angle | apne product context mein possible angle suggest karo |
| Mark competitor move | launch/pricing/positioning change ke taur par tag karo |
| Mark pain point | future content/freebie/feature input ke taur par tag karo |

AI analysis output (per relevant post):

```json
{
  "topic": "...",
  "post_type": "progress | bug_story | feature_shipped | lesson | decision | demo | failure | milestone | question_poll | before_after | resource_drop",
  "hook_type": "curiosity | number | contrarian | pain | result | question",
  "structure": "...",
  "cta_type": "link | comment | question | none",
  "proof_type": "screenshot | metric | demo | testimonial | none",
  "why_it_worked": "...",
  "adaptation_angle": "...",
  "relevance_score": 0.0
}
```

Digest design:

- realtime feed mat banao; daily ya twice-daily digest enough hai
- `/radar` home par sirf top 5-10 actionable items dikhao
- weekly pattern report: repeated hooks, pain clusters, competitor moves, content gaps
- noise control: low-relevance items default hide, user `ignore` feedback se scoring improve ho

Hard boundaries:

- sirf public posts/data
- read-only ingestion; write/action endpoints kabhi nahi
- auto-like, auto-reply, auto-DM, follow ya engagement automation nahi
- X cookies/password/2FA kabhi third-party ko nahi
- main X account ya evasion ke liye separate/fake account use nahi karna
- protected/private content collect nahi karna
- keyword monitoring sirf research ke liye; unsolicited outreach ke liye nahi
- external posts ko verbatim draft mein copy nahi karna; sirf structure/pattern inspiration lena hai
- provider ko `IntelProvider` interface ke peeche rakho taake manual import, third-party provider ya official API swap ho sakte hain

Rollout order:

1. **Radar v0 — manual swipe file**: paste URL/text, tags, notes, AI structure analysis. Koi external API nahi.
2. **Radar v1 — read-only ingestion**: 5-10 accounts, 3-5 keyword queries, daily fetch, dedupe, cost cap.
3. **Radar v2 — AI patterns**: hook/type/CTA extraction, pain clustering, weekly digest.
4. **Radar v3 — draft integration**: swipe item se `create angle`, lekin actual draft facts apne events/facts se hi aayen.

## 4. Intent link (prefilled composer)

```text
https://x.com/intent/post?text=<encoded text>&hashtags=<comma list without #>
```

- `text` ko `encodeURIComponent()` se encode karna zaroori hai. Line break `%0A` banta hai.
- Hashtags raw `#` ke saath URL mein mat dalna; `hashtags` param mein bina `#` ke likho.
- Intent sirf **text, url, hashtags, via, in_reply_to** prefill karta hai.
  - Image attach nahi hoti: tum X composer mein manually attach karoge.
  - Schedule date/time prefill nahi hota: tum calendar icon se khud select karoge.
- Undocumented params (`schedule`, `media`) par depend mat karna.
- Character limit: link 23 characters count hota hai, text + hashtags + link <= 280 weighted.

Implementation: `packages/x-intent/src/intent.ts` ek pure function hai, koi network call nahi.

## 5. Tech stack (npm, not pnpm)

| Area | Choice | Note |
|---|---|---|
| Language | TypeScript | strict mode |
| Package manager | **npm workspaces** | `package-lock.json` commit karna |
| Runtime | Node.js 24 (local) | `.nvmrc` ya `engines` field set karna |
| DB + storage | **Supabase** (Postgres + Storage) | free tier se start |
| DB access | `@supabase/supabase-js` ya Drizzle ORM | MVP ke liye supabase-js kaafi; Drizzle baad mein |
| Local API | Hono on Node (`@hono/node-server`) | dashboard ke liye |
| Validation | Zod | LLM output aur API inputs |
| Dashboard | React + Vite + Tailwind | Cloudflare Pages par deploy |
| CLI | commander + simple-git + execa | `devlog` command |
| LLM access | **OpenRouter** (ek key, sab models) | direct Anthropic/OpenAI APIs nahi; model ids env se configurable |
| Secret scan | gitleaks (binary) + custom regex | pre-LLM |
| Tests | Vitest | intent encoder, secret scanner, pipeline fixtures |
| Browser tests | Playwright (optional) | dashboard flows |
| Hosting | **Cloudflare** (decided) | dashboard = Cloudflare Pages, API + pipeline = Workers; sirf `devlog` CLI + X posting manual/local hai |

Rule: naya dependency add karne se pehle `npm view <pkg> time --json` se check karo ke version
kam az kam 7 din purana ho.

### Folder structure

```text
marketingX/
  package.json              # npm workspaces
  package-lock.json
  .env.local                # gitignored: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OPENROUTER_API_KEY
  .gitignore
  supabase/
    migrations/             # SQL schema
  apps/
    dashboard/              # React + Vite review UI
    api/                    # Hono local server
    cli/                    # devlog command
  packages/
    core/                   # types, zod schemas, pipeline orchestration
    llm/                    # provider router + prompts
    x-intent/               # intent URL builder (pure)
    safety/                 # secret scan + path filters
    intel/                  # Phase 5: Radar providers, ingestion, analysis (read-only)
```

## 6. Supabase schema (MVP)

```text
events          id, created_at, source (note|commit|test|snap), payload jsonb, project
assets          id, event_id, storage_path, redacted bool, width, height, created_at
post_candidates id, event_id, type, facts jsonb, confidence, status, created_at
drafts          id, candidate_id, text, variant, chars_weighted, risk, quality, status, created_at
posts           id, draft_id, intent_url, scheduled_for, x_post_url, status (manual_opened|scheduled|posted|rejected), updated_at
model_runs      id, stage, model, input_tokens, output_tokens, cost_usd, created_at
feedback        id, draft_id, action (approve|edit|reject), note, created_at
```

Radar schema (Phase 5, separate migration):

```text
intel_sources    id, type (account|keyword|query), value, active, created_at
intel_items      id, source_id, x_post_id, author_handle, text, url, metrics jsonb, media_type, published_at, fetched_at
intel_analysis   id, item_id, topic, post_type, hook_type, cta_type, proof_type, relevance_score,
                 why_it_worked, adaptation_angle, created_at
swipe_items      id, item_id, note, tags jsonb, created_at
intel_reports    id, period_start, period_end, summary jsonb, created_at
intel_fetch_runs id, provider, endpoint, credits, cost_usd, items_returned, created_at
```

Notes:
- Dashboard internet par host hota hai, is liye **Supabase Auth (email magic link) + RLS day 1 se on**.
  Service role key sirf server side (API) mein, browser mein kabhi nahi.
- Storage bucket `assets` private rakho; preview signed URL se.
- `model_runs` table se cost tracking hoti hai, budget guard isi se banega.

## 7. Cost breakdown

### 7.1 Monthly minimum (recommended setup)

| Item | Cost | Notes |
|---|---:|---|
| X account (free) | $0 | native composer scheduler, login only |
| Supabase Free | $0 | 500 MB DB, 1 GB storage, 2 active projects. 1 hafta inactive par pause |
| Hosting (Cloudflare Pages + Workers) | $0 | free tier: 100k req/day Workers + unlimited static Pages |
| LLM (see 7.2) | ~$1-3 | usage ke mutabiq |
| X API | $0 | is design mein istemal nahi |
| **Total** | **~$1-3/month** | |

### 7.2 LLM cost estimate

Assumptions: ~150 candidate events/month (zyada tar reject honge), har candidate par ~4 calls,
har call ~4k input + ~1k output tokens, plus screenshots.

| Model | Price (per 1M in / out) | Per call (4k in, 1k out) | Per month (~600 calls) |
|---|---|---:|---:|
| Claude Haiku 5.5 | $0.10 / $0.50 | ~$0.0009 | ~$0.55 |
| GPT-5 mini | $0.25 / $2.00 | ~$0.003 | ~$1.80 (sirf writing ke liye 150 calls: ~$0.45) |

Mixed setup (Haiku extraction/verify + GPT-5 mini writing) realistic total: **~$1-2/month**.
Screenshot calls thoda zyada cost karenge (image tokens). Ye estimate hai; `model_runs` table se
actual cost check karo aur 1-2 hafte baad adjust karo.

### 7.3 Optional upgrades

| Item | Cost | Kab zaroori hai |
|---|---:|---|
| X Premium | ~$8/month (web, third-party reported; verify on x.com) | 280 se zyada characters wali long posts chahiye to |
| Supabase Pro | $25/month (first project) | agar projects pause hona problem ho, ya 500 MB se zyada DB ho |
| Official X API | pay-per-use (see 7.4) | sirf jab automated publishing chahiye (abhi nahi) |
| Radar read-only intel provider | ~$1-2/month target cap | sirf Phase 5 mein; manual swipe file se start karna cheaper/default hai |

### 7.4 Official X API cost (agar future mein chahiye)

Official X API pay-per-use hai, credits pehle khareedne parte hain, subscription nahi.

| Action | Price per request |
|---|---:|
| Post create (plain) | $0.015 |
| Post create (with URL) | $0.200 |
| Post create (summoned reply) | $0.010 |

Monthly (60 posts = 2/day):

| Mix | Monthly cost |
|---|---:|
| 60 plain | $0.90 |
| 30 plain + 30 with link | $6.45 |
| 60 with link | $12.00 |

Note: ye prices third-party pages (opentweet, buzzyx, lobstr) se confirm hue hain, jo official
pricing page ko quote karte hain. Official console (developer.x.com) par final price check karna.

### 7.5 twitterapi.io / third-party intel providers (decision: sirf read-only Radar ke liye)

- Posting/action endpoints (`post`, `like`, `retweet`, `follow`, `DM`, upload, login/proxy workflows) **kabhi use nahi karne**.
- X cookies, password, 2FA ya main account access kabhi third-party ko nahi dena.
- Read-only public research Phase 5 Radar ke liye allowed ho sakti hai, lekin pehla version manual swipe file hona chahiye.
- Provider direct use mat karo; `IntelProvider` interface ke peeche rakho taake manual import, third-party provider ya official X API swap ho sakte hain.
- Cost cap default **$2/month** rakho; `intel_fetch_runs` mein credits/cost log ho.
- Rough sizing (current public pricing ke hisaab se, implementation se pehle verify karna): 10 accounts × 10 posts/day plus 5 keyword queries × 20 posts/day ≈ 6,000 posts/month. Agar read cost ~$0.15/1k posts ho to data cost roughly **$0.90/month**, plus request/minimum-charge overhead aur LLM analysis cost.
- Ingestion realtime nahi hona chahiye: daily fetch, dedupe by `x_post_id`, 5-10 accounts aur 3-5 queries se start.

## 8. Decision: official API chahiye?

**Abhi nahi.** Intent link + native scheduler se 2 posts/day ka kaam bina API cost ke ho jata hai.
Official API tab lo jab:
- automated publishing chahiye (aur review step ko bypass karna ho), ya
- analytics pull karni hon.

Us waqt bhi `PostPublisher` interface ke peeche `OfficialXApiProvider` add karna, default `ManualIntentProvider` rahe.

## 9. Devin integration

- **Devin Desktop / Devin CLI**: capture ke liye hooks + `devlog` CLI. Abhi ye sabse practical route hai.
- **VS Code extension**: docs mein mujhe is ka koi confirmed Devin VS Code extension API nahi mila.
  VS Code extension ek alag project hoga (VS Code extension API se). Isay Phase 3 mein rakho.
- Browser extension (WXT): sirf screenshot hotkey aur note capture ke liye, koi X scripting nahi.

## 10. Build order

1. **Phase 1 (1 weekend)**
   - npm workspace setup, `packages/x-intent` + tests
   - Supabase schema migration
   - `devlog note` + `devlog snap` + `devlog commit`
   - Dashboard: list, edit, "Open in X" + Cloudflare Pages deploy + Workers API deploy + Supabase Auth magic link
2. **Phase 2**
   - LLM pipeline (understand -> draft -> verify)
   - secret scan + path filter
   - screenshot QA
   - `model_runs` cost tracking
3. **Phase 3**
   - Devin CLI hooks integration
   - end-of-day summary (3-5 candidates)
   - optional VS Code extension
4. **Phase 4 (optional)**
   - analytics, feedback learning
   - official X API provider (only if needed)
5. **Phase 5 (future): Radar**
   - v0 manual swipe file
   - v1 read-only ingestion (`IntelProvider`, daily fetch, cost cap)
   - v2 AI pattern extraction + weekly digest
   - v3 draft integration via `create angle` (facts still apne events se)

## 11. Safety checklist (har release se pehle)

- [ ] `.env.local` gitignored, koi key repo mein nahi
- [ ] Service role key sirf server side
- [ ] Raw repo ya full terminal history cloud par nahi jata
- [ ] Screenshots redaction ke baad hi upload
- [ ] Intent link auto-open nahi hota
- [ ] Koi X cookies, password ya 2FA secret system mein nahi
- [ ] Daily cap 2 posts enforce hota hai
- [x] Duplicate draft detection — trigram similarity > 0.75 skip in pipeline on
- [ ] LLM cost `model_runs` mein record ho raha hai
- [ ] Agar Radar enabled ho: sirf public read-only ingestion, koi write/action endpoint nahi
- [ ] Agar Radar enabled ho: provider credits/cost `intel_fetch_runs` mein record ho raha hai

## 12. Timeline estimate (AI ke saath)

| Phase | Kaam | Active time |
|---|---|---|
| Phase 1 | npm workspace, x-intent + tests, Supabase schema, devlog CLI, basic dashboard | 1-2 din |
| Phase 2 | LLM pipeline (understand -> draft -> verify), secret scan, screenshot QA, cost tracking | 2-3 din |
| Phase 3 | Devin CLI hooks, end-of-day summary, polish | 1 din |
| **Total MVP usable** | | **~4-6 din part-time** (daily 2-3 ghante) |

Honest notes:
- Boilerplate fast banta hai, lekin **voice tuning sabse zyada time legi** (drafts robotic na lagen) — 2-3 din trial-error possible.
- Supabase signup + keys manual step hai (30-60 min, khud karna hoga).
- Perfect polish tak realistic total: **~1 hafta working MVP, ~2 hafte polished**.
- Real bugs tabhi niklengi jab khud daily use karoge — pehle hafte ke baad adjust karna.

## 12.5 Todo checklist

### Phase 0: Manual setup (khud karna hai)
- [x] Supabase account banao (free) + new project
- [x] `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` copy karo
- [x] OpenRouter account + credits + API key banao (openrouter.ai)
- [x] `.env.local` mein keys daalo

### Phase 1: Foundation (1-2 din)
- [x] npm workspace init (`package.json`, `.nvmrc`/engines Node 24, `.gitignore`)
- [x] `packages/x-intent` — intent URL builder (pure function) + Vitest tests
- [x] `supabase/migrations/` — schema SQL (events, assets, post_candidates, drafts, posts, model_runs, feedback)
- [x] `packages/core` — types + zod schemas
- [x] `apps/cli` — `devlog note`, `devlog snap`, `devlog commit` commands
- [x] `apps/api` — Hono server (drafts list/approve/reject endpoints)
- [x] `apps/dashboard` — React+Vite+Tailwind: draft list, edit, "Open in X" button (Cloudflare Pages)
- [x] `apps/api` — Cloudflare Workers deploy done (marketingx-api.mentariq-app.workers.dev) + Supabase email/password auth live
- [x] End-to-end test: note -> DB -> pipeline (4 drafts, $0.0069) -> dashboard live (local, pointed at production API)

### Phase 2: AI pipeline (2-3 din)
- [x] `packages/llm` — provider router (OpenRouter, cross-model fallback logic)
- [x] Understanding layer (claude-haiku-4.5 via OpenRouter): postworthy/type/facts extraction, zod validate
- [x] `packages/safety` — secret regex scan + private path filter (pre-LLM)
- [x] Content layer (GPT-5 mini): 2 variants, voice profile, banned phrases, 280 chars
- [x] Verify layer (haiku via OpenRouter): claim-fact matching, final decision
- [x] Screenshot QA (vision model): readability + secret visibility — `devlog process` ab un-QA'd assets vision-check karta hai (migration 0003 chahiye)
- [x] `model_runs` cost logging har call par
- [ ] Voice profile: 20-30 purane posts collect karke prompt examples banao
- [ ] Voice tuning: real drafts review karke prompt adjust (2-3 rounds)
- [ ] Post type templates v1: `progress`, `bug_story`, `feature_shipped`, `lesson`, `demo`
- [ ] Extended post types: `decision`, `failure`, `milestone`, `question_poll`, `before_after`, `resource_drop`

### Phase 3: Automation + polish (1 din)
- [x] Devin CLI hooks — user-level config (`%APPDATA%/devin/config.json`), PostToolUse buffer + Stop flush, all projects auto-capture
- [x] Git post-commit hook — `devlog hook` se install, auto-captures commits
- [x] End-of-day summary — `devlog summary` command
- [x] Dashboard redesign: auth, queue w/ variant picking, editor, open-in-X flow, posts, costs, shortcuts, dark mode
- [x] Daily cap 2 posts enforcement — server-side, intent creation par 429
- [x] Duplicate draft detection — trigram similarity > 0.75 skip in pipeline
- [x] Safety checklist (section 11) verify — sab pass (see notes below)
- [ ] `resource_drop` review workflow: first-reply copy block + manual personalized reply suggestions
- [ ] Freebie landing page: mandatory email capture + UTM-tagged links per post

### Phase 4: Optional (baad mein)
- [ ] Analytics layer, feedback learning
- [ ] Official X API provider (`OfficialXApiProvider` behind interface)
- [ ] VS Code extension (alag project)

## 13. Open questions

1. Post style: English, Roman Urdu, ya mixed? (voice profile ke liye zaroori)
2. Long posts (280+) chahiye ya nahi? (Premium decision)
3. Supabase Free pause ka risk accept karte ho ya Pro lena hai?
4. Screenshots mein kaunsa project/repo visible ho sakta hai? (privacy rules)
5. ~~Vercel ya Cloudflare?~~ **DECIDED: Cloudflare** (Pages for dashboard + Workers for API/pipeline)
