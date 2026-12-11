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
Capture (CLI / git hook / automatic screenshot candidates / manual hotkey / note)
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
- **Koi global daily post cap nahi.** Hard cap sirf build-in-public original posts par hai: max **2/day**.
- Other categories quality gate pass karin to post ho sakti hain; unki category-level frequency guidelines neeche posting cadence plan mein hain.
- Replies, manual engagement aur reposts cap mein count nahi hote. Threads ek post count hoti hain.
- Har post ka intent link generate hota hai, lekin koi bhi link auto-open nahi hota.
- Post publish hone ke baad X ka URL dashboard mein paste karna optional hai (analytics ke liye).

## 3. Layers (MVP: 5 + future Radar)

| # | Layer | Kaam | Model / tool |
|---|---|---|---|
| 1 | Capture | git commits, test results, notes, screenshots collect karna | VS Code extension primary + Node CLI, git hooks, Devin CLI hooks |
| 2 | Understanding | post-worthy hai ya nahi, type, facts, confidence | Claude Haiku via OpenRouter (fallback: write model) |
| 3 | Content | 2 variants + optional poll, natural voice | GPT-5 mini via OpenRouter (fallback: Haiku) |
| 4 | Safety / verify | facts match, secret scan, risk score, quality gate | Deterministic regex scan + Haiku 5.5 |
| 5 | Review + handoff | queue, image attach, intent link generate, status track | Dashboard + VS Code micro review inbox + Supabase |
| 6 | Radar / intel (future) | public X research se patterns, competitor moves, pain points aur swipe file nikalna | Read-only intel provider + LLM analysis |

Later (Phase 2+): analytics layer, feedback/learning layer. Radar Phase 5 candidate hai, core MVP ka hissa nahi.

### Layer details

**1. Capture** — primary source VS Code extension hai (section 9.5), `devlog` CLI manual fallback:
- `devlog note "..."`: ek line ka context (manual quick notes — quality isi se aati hai)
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
  "category": "build_in_public | resource_growth | community_engagement | education_value | authority_opinion | skip",
  "format": "original | thread | quote",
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
- Dashboard full workspace hai; VS Code extension lightweight review inbox hai.
- Dono jagah same state: draft, facts, screenshot preview, character count, risk badge.
- Buttons/actions: Approve, Edit/Refine, Reject, asset review, Open in X.
- "Open in X" sirf intent URL banata hai aur new tab/browser window mein open karta hai; final Post/Schedule click hamesha user karta hai.

### Dashboard information architecture

Dashboard architecture do levels ki hogi:

1. **Layout shell (`AppShell`)** — khud ek content page nahi. Ye shared chrome provide karta hai:
   sidebar, header, auth state, theme toggle, posting cadence/BIP cap widget, keyboard shortcuts aur mobile navigation.
2. **Internal pages** — ye sab same shell ke `<Outlet />` ke andar render hoti hain. Har page ka apna focused job hota hai.

Top-level routes:

| Route | Page | Purpose |
|---|---|---|
| `/` | Overview dashboard | category-aware posting cadence, costs, recent activity, quick actions |
| `/posts` | Posts workspace | drafts review/edit/approve aur Open-in-X flow |
| `/gallery` | Gallery / assets | screenshots browse/search, related event/draft links, QA/redaction status |
| `/performance` | Performance | apni published posts ke metrics, type-wise learning aur content experiments |
| `/radar` | Radar home / digest | research intelligence ka daily actionable summary |
| `/costs` | Costs | LLM/model/provider spend aur budget guardrails |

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

### Posting cadence + cap policy

Core decision: **overall posts par koi fixed daily limit nahi**. Sirf build-in-public original posts par hard cap hai:
**max 2/day**. Baqi categories post ki ja sakti hain, lekin quality gate, anti-spam spacing aur category-level frequency guidelines follow karni hain.

#### 1. Category model

`type` aur `category` alag cheezein honi chahiye. `type` post ki shape batata hai; `category` cap/cadence decide karti hai.

| Category | Current/future types | Cap policy | Weekly guideline |
|---|---|---|---|
| `build_in_public` | `progress`, `bug_story`, `feature_shipped`, `lesson`, `decision`, `demo`, `failure`, `milestone`, `before_after` | **hard max 2/day** | 5-10/week; real progress na ho to skip |
| `resource_growth` | `resource_drop`, future freebie followups/case studies | soft max 1/day | 1-2/week; useful resource ho tabhi |
| `community_engagement` | `question_poll`, future discussion/shoutout/community posts | soft max 1/day | 1-3/week; genuine input chahiye ho tabhi |
| `education_value` | future tutorials, explainers, frameworks, checklists, mistake lessons | soft max 1/day | 2-4/week |
| `authority_opinion` | future industry takes, contrarian takes, comparisons, decision opinions | soft max 1/day | 1-3/week |

Notes:
- `lesson` agar apni real build experience se hai to `build_in_public` count hota hai. Agar generic educational rewrite hai to `education_value` ho sakta hai.
- `resource_drop` build-in-public product ke baare mein bhi ho sakta hai, lekin cap ke liye `resource_growth` count hoga kyunke uska primary purpose lead generation hai.
- Future types add karne se pehle unki category define karna mandatory hai.

#### 2. Kya cap mein count hota hai?

| Format | Counting rule |
|---|---|
| Original single post | category ke hisaab se count |
| Thread | ek original post count hoti hai |
| Quote post | added commentary ki category ke hisaab se count; sirf amplify ho to cap mein nahi |
| Reply/manual engagement | cap mein count nahi |
| Repost | cap mein count nahi |
| Scheduled post | scheduled date ki category count mein aati hai |

Server-side hard enforcement sirf is condition par honi chahiye:

```text
category = build_in_public
AND format in (original, thread)
AND same local posting date
AND existing count >= 2
```

Sirf `build_in_public` hard-enforced hai. `resource_growth` aur baqi categories ki frequency guidelines soft caps/dashboard warnings hain, hard blocks nahi.

#### 3. Weekly cadence plan

Ye targets hain, quotas nahi. Quality gate fail ho to skip karna better hai.

| Day | Primary focus | Optional secondary |
|---|---|---|
| Monday | `progress` ya week plan | education post |
| Tuesday | `bug_story` / `decision` | community question |
| Wednesday | `demo` / `before_after` | authority opinion |
| Thursday | `feature_shipped` / `milestone` | education post |
| Friday | `lesson` / weekly review | resource_drop |
| Weekend | light progress, failure/postmortem, ya skip | engage manually |

Typical volume:

- build-in-public: 5-10/week
- education/value: 2-4/week
- resource/growth: 1-2/week
- community/authority: 1-3/week combined

Typical total roughly 9-19 original posts/week ho sakta hai, lekin **total par hard cap nahi**. Agar ek din mein multiple strong posts ready hon to allowed hain; agar weak hain to skip.

#### 4. Anti-spam + quality guardrails

- Same category back-to-back tabhi jab genuinely new value ho.
- Original posts ke darmiyan ideal spacing 2-3 hours ho; back-to-back posting dashboard warning de.
- 4+ original posts/day par “high volume” warning ho, hard block nahi.
- `resource_drop` repeated CTA spam na bane; har baar new angle/value hona chahiye.
- Engagement posts sirf real decision/input ke liye; fake polls nahi.
- Build-in-public cap target nahi hai — real progress na ho to 0 bhi valid hai.
- Quality gate fail ya duplicate similarity high ho to category irrelevant hai, draft reject/skip.
- Manual replies aur conversation engagement unlimited nahi, lekin cap counted nahi; spammy repetitive replies avoid karni hain.

#### 5. Dashboard behavior

- Sidebar/daily widget ka naam “daily cap” se change karke **posting cadence** ya **BIP cap** hona chahiye.
- Widget dikhaye: `BIP originals today: X/2`, plus total originals count as informational only.
- Soft-cap exceed hone par warning badge, not error.
- Queue mein har draft par `category + type` badge ho.
- Calendar view category mix aur repetition warnings dikhaye.

#### 6. Data/model implications

Future schema/prompt output mein ye fields separate honi chahiye:

```json
{
  "category": "build_in_public | resource_growth | community_engagement | education_value | authority_opinion",
  "type": "progress | bug_story | resource_drop | ...",
  "format": "original | thread | quote | reply"
}
```

Cap enforcement `post_candidates.type` se nahi, normalized `category + format` se honi chahiye. Migration/implementation pending hai.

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
- main X account use nahi karna; agar kabhi legitimate separate research account use ho, wo bhi read-only/manual hona chahiye — evasion ya write automation ke liye nahi
- protected/private content collect nahi karna
- keyword monitoring sirf research ke liye; unsolicited outreach ke liye nahi
- external posts ko verbatim draft mein copy nahi karna; sirf structure/pattern inspiration lena hai
- provider ko `IntelProvider` interface ke peeche rakho taake manual import, third-party provider ya official API swap ho sakte hain

Rollout order:

1. **Radar v0 — manual swipe file**: paste URL/text, tags, notes, AI structure analysis. Koi external API nahi.
2. **Radar v1 — read-only ingestion**: 5-10 accounts, 3-5 keyword queries, daily fetch, dedupe, cost cap.
3. **Radar v2 — AI patterns**: hook/type/CTA extraction, pain clustering, weekly digest.
4. **Radar v3 — draft integration**: swipe item se `create angle`, lekin actual draft facts apne events/facts se hi aayen.

### Gallery / asset intelligence

Gallery screenshots ko browseable visual memory bank banati hai. Manual “recognition id” ki zaroorat nahi:
assets already relational chain se linked hain: `assets.event_id -> post_candidates.event_id -> drafts.candidate_id -> posts.draft_id`.
Stable identity ke liye `asset_fingerprint`/`content_hash` use karo.

`/gallery` page features:

- screenshot grid + preview
- project/source/date/status filters
- redacted, QA, secret-risk badges
- used vs unused assets
- related event/candidate/draft/post links
- OCR/vision summary aur visible-text search
- duplicate/similar screenshot detection
- actions: use in draft, open related draft, open source event, mark sensitive, re-run vision QA

Future vision analysis:

```json
{
  "asset_type": "ui | terminal | error | graph | code | document",
  "summary": "...",
  "visible_text": "...",
  "contains_secret": false,
  "readability_score": 0.0,
  "post_relevance": 0.0
}
```

Explicit many-to-many linking ke liye future table `draft_assets` add karo; ek draft multiple images use kar sakta hai aur ek image multiple drafts mein reuse ho sakti hai.

### Performance / own-account analytics

`/performance` ka purpose vanity metrics nahi, learning loop hai: kaunse post types, hooks, CTAs, media choices aur topics actual outcomes dete hain.

Important metrics:

- impressions, engagement rate, replies, bookmarks, reposts/quotes
- profile clicks, link clicks, follows
- `resource_drop` ke liye email signups / conversion
- cost per published post optional

MVP manual/semi-manual rahega:

1. publish ke baad X post URL paste karo
2. 24 hours / 7 days baad metrics manually enter karo ya analytics screenshot upload karo
3. vision model screenshot se metrics extract kare
4. system post type, hook, CTA, media aur time ke saath compare kare

Later official X API se owned-post analytics pull ho sakti hai, lekin auth, pricing, rate limits aur private metrics time-window ki wajah se automated integration Phase 6 feature hai. Private metrics snapshots regularly store karne honge.

Expected insights example:

```text
- bug_story posts got more bookmarks than progress posts
- screenshot posts produced more detail expands
- direct-link resource posts produced more email signups
- question hooks produced replies but fewer profile clicks
```

### Policy Watch / feature risk governance

X policy monitoring useful hai, lekin realtime continuous system early stage mein overkill hai. Pehle static feature risk register maintain karo; automation baad mein.

Risk register har new feature ke liye review kare:

```text
Feature:
Data access:
Read/write:
Human in loop?
Uses cookies?
Uses browser automation?
X policy sensitivity:
Account risk:
Decision: allowed / manual-only / blocked
```

Initial risk posture:

| Feature | Risk | Reason |
|---|---|---|
| Manual intent posting | Low | human final action karta hai |
| Screenshot cloud processing | Medium | privacy/secrets risk |
| Radar read-only public data | Medium | third-party/compliance dependency |
| Official analytics read | Low/Medium | legitimate read use case, but auth/cost complexity |
| Auto-reply | High | unsolicited automation risk |
| Auto-DM | Very high | spam/suspension risk |
| Browser automation | Very high | explicit non-goal |

Later `Policy Watch` official X Developer Policy, Automation Rules, API changelog, pricing/rate-limit updates aur developer announcements ko daily/weekly check kar sakta hai. Output human-review alert hona chahiye, automatic compliance decision nahi. Ye guarantee nahi de sakta ke account enforcement nahi hogi; ye sirf risk visibility improve karta hai.

### Additional high-value future features

Priority order:

1. **Voice / memory** — approved/rejected examples, banned phrases, tone preferences, feedback learning. Content quality ke liye sabse important.
2. **Content calendar / type balance** — weekly type mix, repetition warnings, next suggested type.
3. **Ideas backlog** — future freebies, pain points, launch ideas, lessons, customer objections.
4. **Experiments** — direct vs first-reply link, media vs no media, hook styles, CTA variants.
5. **Privacy center** — secret scan events, sensitive assets, redaction status, retention/deletion controls.
6. **Weekly review generator** — shipped work, best post, cost, lesson, next focus; ye khud build-in-public post ban sakta hai.
7. **Engagement workspace** — manually pasted comments/threads ke liye AI-assisted personalized reply drafts; auto-fetching later only.

Recommended primary nav ko cluttered mat karo. Long-term candidates: `/`, `/posts`, `/gallery`, `/performance`, `/radar`, `/costs`; baqi features nested ya phase-wise.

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
| X intel access | `IntelProvider` abstraction | Phase 5: manual import first; read-only third-party provider optional; write endpoints never |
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

## 6. Supabase schema

MVP tables:

```text
events          id, created_at, source (note|commit|test|snap), payload jsonb, project
assets          id, event_id, storage_path, redacted bool, width, height, created_at
post_candidates id, event_id, type, facts jsonb, confidence, status, created_at
drafts          id, candidate_id, text, variant, chars_weighted, risk, quality, status, created_at
posts           id, draft_id, intent_url, scheduled_for, x_post_url, status (manual_opened|scheduled|posted|rejected), updated_at
leads           id, email, resource, utm_source, utm_medium, utm_campaign, created_at
model_runs      id, stage, model, input_tokens, output_tokens, cost_usd, created_at
feedback        id, draft_id, action (approve|edit|reject), note, created_at
```

Posting cadence fields (next migration):

```text
post_candidates + category text null  -- build_in_public|resource_growth|community_engagement|education_value|authority_opinion
drafts          + category text null  -- denormalized for fast queue filtering/display
posts           + category text null, format text default 'original' -- original|thread|quote|reply
```

VS Code review inbox / asset lifecycle fields (next migration):

```text
assets           + review_status text default 'scan_pending' -- scan_pending|needs_review|approved|rejected|deletion_pending|deleted
                 + reviewed_at timestamptz null, deletion_due_at timestamptz null,
                   deleted_at timestamptz null, review_source text null -- extension|dashboard
refinement_requests id, draft_id, input_kind (fact_context|style_angle), note,
                 status (pending|processed|rejected), created_at, processed_at
```

Lifecycle notes:
- `feedback` approve/edit/reject summary ke liye rehne do; refinement detail ka source of truth `refinement_requests` hoga.
- asset deletion worker/cron `deletion_due_at` ke baad storage object remove kare aur row `deleted` mark kare.
- deleted asset binaries ko gallery/audit mein render nahi karna; metadata minimal retention ho sakti hai.
- `refinement_requests` user ke missing angle/context ko preserve karta hai taake regenerate same instructions ke saath ho.

Screenshot automation fields (v9 migration):

```text
tracked_projects + screenshot_mode text default 'off' -- off|candidate_review|auto_upload
assets           + capture_trigger text null, capture_mode text null,
                   consent_mode text null, paired_asset_id uuid null,
                   visual_hash text null
```

Notes:
- screenshot consent project-level hai; activity tracking consent reuse nahi hoti.
- `.marketingxignore` contents upload nahi hote; server ko sirf upload eligibility ka result milta hai.
- `visual_hash` duplicate detection/dedupe ke liye hai; raw screenshot analysis nahi.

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

Gallery / performance / policy tables (phase-wise):

```text
asset_analysis   id, asset_id, asset_type, summary, visible_text, contains_secret,
                 readability_score, post_relevance, fingerprint, created_at
draft_assets     id, draft_id, asset_id, role (primary|proof|before|after), sort_order
post_metrics     id, post_id, captured_at, source (manual|screenshot|api), impressions,
                 likes, replies, reposts, quotes, bookmarks, profile_clicks, url_clicks,
                 follows, extra jsonb
post_insights    id, period_start, period_end, summary jsonb, created_at
policy_sources   id, type, url, last_checked_at, content_hash
policy_changes   id, source_id, detected_at, summary, affected_features jsonb,
                 risk_level, human_reviewed bool
feature_reviews  id, feature, risk_level, decision, notes, created_at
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
| Official X API | pay-per-use (see 7.4) | automated publishing ya owned-post analytics automation chahiye ho to (abhi nahi) |
| Radar read-only intel provider | ~$1-2/month target cap | sirf Phase 5 mein; manual swipe file se start karna cheaper/default hai |

### 7.4 Official X API cost (agar future mein chahiye)

Official X API pay-per-use hai, credits pehle khareedne parte hain, subscription nahi.

| Action | Price per request |
|---|---:|
| Post create (plain) | $0.015 |
| Post create (with URL) | $0.200 |
| Post create (summoned reply) | $0.010 |

Monthly example (60 posts = roughly 2/day; ye cadence cap nahi, sirf cost calculation example hai):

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
- Read-only public research Phase 5 Radar ke liye optional hai, lekin pehla version manual swipe file hona chahiye.
- Third-party provider use karne se pehle uski compliance posture, data source aur terms verify karne hain; risk owner user hai.
- Provider direct use mat karo; `IntelProvider` interface ke peeche rakho taake manual import, third-party provider ya official X API swap ho sakte hain.
- Cost cap default **$2/month** rakho; `intel_fetch_runs` mein credits/cost log ho.
- Rough sizing (current public pricing ke hisaab se, implementation se pehle verify karna): 10 accounts × 10 posts/day plus 5 keyword queries × 20 posts/day ≈ 6,000 posts/month. Agar read cost ~$0.15/1k posts ho to data cost roughly **$0.90/month**, plus request/minimum-charge overhead aur LLM analysis cost.
- Ingestion realtime nahi hona chahiye: daily fetch, dedupe by `x_post_id`, 5-10 accounts aur 3-5 queries se start.

## 8. Decision: official API chahiye?

**Abhi nahi.** Intent link + native scheduler se manual review/posting volume ka kaam bina API cost ke ho jata hai.
Official API tab lo jab:
- automated publishing chahiye (aur review step ko bypass karna ho), ya
- analytics pull karni hon.

Us waqt bhi `PostPublisher` interface ke peeche `OfficialXApiProvider` add karna, default `ManualIntentProvider` rahe.

## 9. Devin integration

- **Devin Desktop / Devin CLI**: capture ke liye hooks + `devlog` CLI. Abhi ye sabse practical route hai.
- **VS Code extension**: primary capture layer — full plan section 9.5 mein.
- Browser extension (WXT): sirf screenshot hotkey aur note capture ke liye, koi X scripting nahi.

## 9.5 VS Code extension — primary capture + lightweight review engine (plan)

### Kyun extension, devlog CLI nahi?

`devlog` CLI manual hai — user ko yaad rakhna parta hai, is liye data random aur incomplete aata hai
(jaise abhi "Devin session activity: 1 commands, 13 edits" — count hai, story nahi).
Achhi posts ke liye **narrative context** chahiye: kya try kiya, kya fail hua, kya fix hua, kitna time laga.
Ye context sirf editor ke andar baith kar hi properly capture ho sakta hai.
CLI rahega lekin sirf quick manual notes ke liye — extension automatic context engine hai.

### Core principle: explicit permission, per-project

Extension **kuch bhi capture nahi karta jab tak user khud allow na kare**:

1. User extension install karta hai -> pehle run par sirf ek welcome view: "Connect account"
2. **Account connect**: Supabase Auth email login (same dashboard account) — token VS Code `secrets` storage mein
3. **Per-workspace opt-in**: har project folder ke liye ek dafa poochta hai:
   - `track this project` -> project allowlist mein jata hai, capture ON
   - `never` -> permanent ignore list (private client work, office repos etc.)
   - koi prompt accept nahi -> **zero capture**, extension idle hai
4. Project identity = repo remote ya folder name — dashboard mein project list dikhti hai, wahan se bhi revoke possible
5. Ye model guarantee karta hai ke capture **sirf usi project ka ho jo user ne choose kiya** — idhar udhar kuch nahi jata

### Kya track hota hai (signals)

| Signal | Kya capture | Post value |
|---|---|---|
| **File activity** | kaunsi files edit hui, kitni dafa, languages — content NAHI sirf paths/counts | "3 din se sirf ek file ke saath struggle" type context |
| **Error encounters** | Problems panel se error counts, pehli dafa error aaya/gaya (type error, lint) — message text truncated, paths redacted | bug_story ka raw material |
| **Terminal commands** | sirf allowlisted commands ke metadata (test/build/deploy) — generic shell spying NAHI | test pass/fail, deploy events |
| **Test runs** | pass/fail transitions (fail -> fail -> pass = story arc!) | "red to green" narrative |
| **Git commits** | message + diff stats (+x/-y lines, files count) — full diff NAHI | feature_shipped, progress |
| **Time-on-problem** | ek file/error cluster par kitna focused time laga | "2 ghante" wali specificity automatically! |
| **Debug sessions** | breakpoint hit count, session start/end | deep work signals |
| **Screenshots** | neeche detail mein | visual proof for posts |

### Moment detection — raw activity se meaningful events

Raw signals directly events nahi bante — pehle ek **session aggregator** locally (extension ke andar hi) cluster karta hai:

1. Activity ko 25-min focus blocks mein group karo
2. Block ke end par locally summarize karo: files edited, errors_fixed count, tests transition, duration_min
3. Significance rules (deterministic, no LLM locally):
   - error count high -> 0 ho gaya = `bug_fixed` moment
   - tests fail -> pass transition = `tests_green` moment
   - naya file + commits = `feature_progress`
   - deploy command success = `shipped` moment
   - 2+ hours same problem = `struggle` moment (honest build-in-public content!)
4. Sirf significant moments hi event banke API ko jate hain — noise filter ho jata hai pipeline se pehle
5. Har significant moment ke saath extension ek **optional one-line micro-prompt** dikha sakta hai (notification, non-blocking): "kya tricky tha?" — user ek line likhe to wo `user_note` event ke saath merge ho jata hai. Ye generic `write note` box nahi hai; moment-specific context capture hai aur skip karna normal hai.

### Screenshot capture — automatic candidates + privacy-first automation

Goal: user ko manually `Ctrl+Alt+S` yaad rakhna na pare. Extension meaningful moments par **raw screenshot candidates** capture kare jo baad mein visual proof ban sakte hain. Raw capture ka matlab post-ready asset nahi — har image pehle privacy, quality aur human review se guzregi.

Important correction: current v3 behavior (primary screen capture + 5-second cancel + upload) transitional hai. Expanded automatic triggers ke saath ye behavior enough nahi, kyunke full screen mein notifications, browser, personal apps ya unrelated private content aa sakta hai. v9 mein privacy model upgrade karna required hai.

#### Screenshot consent modes

Activity tracking consent aur screenshot consent alag honi chahiye. `track project` ka matlab automatic screenshots nahi.

| Mode | Behavior | Recommended use |
|---|---|---|
| `off` | koi automatic screenshot nahi; manual hotkey bhi user confirmation ke saath | private/client projects |
| `candidate_review` | trigger par screenshot locally capture ho, user explicit approve kare tabhi upload ho | default safe mode |
| `auto_upload` | trigger par editor-scoped screenshot upload ho sakta hai, lekin sirf strict privacy gates pass hon to | trusted personal projects only |

Rules:

- default `off`; first milestone par user se separate screenshot permission mango.
- `candidate_review` recommended default after opt-in.
- `auto_upload` sirf editor/window-scoped capture ke saath allow ho.
- full-screen fallback kabhi auto-upload na ho; us par explicit approve required hai.
- screenshot consent per-project store ho aur sidebar mein visible ho.
- existing `marketingx.autoScreenshots` boolean deprecated hogi. Migration safe side par: `true -> candidate_review`, `false -> off`; existing users ko kabhi silently `auto_upload` mat do.

`candidate_review` local cache rules:

- candidates workspace folder mein kabhi save na hon; extension-private temp storage use ho
- upload/reject ke baad local copy delete ho
- unreviewed candidates max 24 hours ke baad cleanup ho
- local candidate files cloud sync/backup location mein nahi hone chahiye
- cache privacy guarantee nahi hai; is liye sensitive gates capture se pehle strict hain

Candidate approval semantics:

- candidate approval ka matlab upload permission + asset use approval dono ho; user ko same image par duplicate approve UI nahi dikhana
- server upload ke waqt `candidate_approved=true` accept kar sakta hai, lekin image tab bhi vision QA pass kiye baghair render nahi hogi
- `auto_upload` mode mein captured assets `pending_review` rahenge kyunke user ne actual image abhi review nahi ki
- local candidate discard ho to kuch upload nahi hota; server par koi metadata ya image trace nahi banti

#### Automatic trigger taxonomy

| Trigger group | Examples | Capture purpose |
|---|---|---|
| `success_result` | tests green, build pass after failure, deploy success, preview/server ready | result/proof shot |
| `bug_context` | first error spike, failing tests, exception/stack trace visible, debugger breakpoint hit | before/context shot for bug_story |
| `resolution` | error count zero, red-to-green transition, fixed terminal output | after shot; before ke saath pair |
| `complex_struggle` | repeated failed tests, 90+ min same file/error cluster, difficult debugging session | honest struggle evidence — only at transition/end, random mid-work capture nahi |
| `visual_progress` | UI preview/webview visible after meaningful implementation, before/after visual state | demo/before_after proof |
| `manual` | user hotkey | fallback whenever user knows visual proof important hai |

Trigger quality rules:

- capture trigger ke 1-2 seconds baad ho taake terminal/UI final state render ho.
- error state capture ho aur baad mein resolution aaye to `before_after` asset pair suggest ho.
- har meaningful edit par screenshot nahi; sirf transition/result/complexity signals par.
- continuous recording, timed screenshots ya random interval capture kabhi nahi.

#### Capture eligibility gates

Auto capture tabhi ho jab sab conditions pass hon:

1. current project `tracked` ho
2. screenshot consent `candidate_review` ya `auto_upload` ho
3. VS Code/workspace window foreground ho
4. user last ~2 minutes mein active ho; locked/idle machine par skip
5. sensitive consent/login/privacy prompt active na ho
6. visible editors, terminal titles aur active file paths `.marketingxignore` + built-in denylist pass karen
7. editor/window-scoped capture available ho; agar sirf full-screen possible ho to candidate approval mandatory ho

Agar koi check uncertain ho to **fail closed**: capture skip, silent log/count only. Privacy convenience se pehle hai.

#### `.marketingxignore` — project-local privacy rules

Dedicated file ka naam `.marketingxignore` hona chahiye, generic `.ignore` nahi, taake other tools ke ignore files se conflict na ho. Ye project root mein hota hai aur gitignore-style patterns use karta hai.

Example:

```gitignore
.env
.env.*
secrets/**
**/private/**
**/*.pem
**/*.key
**/id_rsa
**/credentials*
```

Rules:

- extension file ko locally read/watch karta hai; contents kabhi upload nahi hote.
- built-in sensitive patterns hamesha apply hote hain, chahe user file na bhi banaye.
- built-in protections ko user negate/override nahi kar sakta.
- `.marketingxignore` parse/read fail ho jaye to auto capture fail closed ho.
- visible editor path match kare to capture skip.
- terminal title/cwd best-effort check ho; uncertain case skip.
- file ka purpose sirf screenshot/privacy filtering hai; normal file activity metadata filtering bhi same rules use kar sakti hai.

#### Capture pipeline

```text
meaningful trigger detected
  -> consent + foreground/activity gates
  -> .marketingxignore + built-in secret path checks
  -> editor/window-scoped capture preferred
  -> local perceptual hash duplicate check
  -> candidate_review approval ya auto_upload eligibility
  -> upload /api/assets with trigger metadata
  -> server vision QA + signed-url display gate
  -> approve/reject lifecycle in extension/dashboard
```

Upload payload metadata:

```json
{
  "capture_trigger": "tests_green | error_spike | errors_fixed | deploy_success | debug_session | visual_progress | manual",
  "capture_mode": "editor_window | full_screen_fallback",
  "consent_mode": "candidate_review | auto_upload",
  "trigger_event_id": "...",
  "paired_asset_id": null,
  "candidate_approved": false
}
```

#### Quality, dedupe aur cost controls

- per-trigger cooldown default 30 minutes
- global auto-capture budget default max 5 candidates/day/project (user configurable)
- same screen/visual hash repeat ho to skip
- blank, tiny, unreadable ya unchanged screenshot upload se pehle local discard ho sakta hai
- before/after pairs ko priority do; random single screenshots se zyada valuable hain
- auto screenshots ka purpose evidence collect karna hai, quantity nahi

#### v9 implementation phases

1. **v9a privacy engine**: `.marketingxignore` parser + built-in denylist + visible editor/path matching + fail-closed tests
2. **v9b consent model**: per-project screenshot mode (`off|candidate_review|auto_upload`), sidebar status, settings, first-use prompt
3. **v9c context gates**: VS Code foreground detection, idle/activity check, sensitive prompt suppression
4. **v9d capture scope spike**: Windows par editor/window-scoped capture investigate/implement; full-screen fallback ko auto-upload se block
5. **v9e trigger expansion**: success, bug context, resolution, complex struggle, visual progress triggers
6. **v9f candidate queue**: locally reviewable screenshot candidates, explicit approve-upload flow, discard/cleanup behavior
7. **v9f dedupe/pairs**: perceptual hash, cooldowns, capture budgets, before/after pairing metadata

Manual hotkey (`Ctrl+Alt+S`) hamesha fallback rahega, lekin primary UX automatic high-quality candidates hona chahiye.

### Data flow

Capture flow:

```text
VS Code extension (aggregated moment, project allowlisted)
   -> POST /api/events (Authorization: user JWT)   <- direct API, CLI ki zaroorat nahi
   -> existing pipeline: understand -> draft -> safety -> queue
```

Review flow:

```text
extension sidebar (visible)
   -> GET /api/review/inbox ya existing /api/drafts + /api/assets polling
   -> approve / reject / refine / regenerate / asset actions
   -> same Supabase state dashboard mein reflect hota hai
```

Offline behavior: net na ho ya API down ho to moments local queue file mein store hote hain, reconnect par flush. Kuch lose nahi hota. Review actions offline queue nahi karte — state conflict avoid karne ke liye approve/reject/refine sirf online mode mein allowed hain.

### VS Code UI — lightweight review inbox

Extension ka sidebar sirf capture panel nahi, ek **micro review inbox** hai. User ka flow: kaam karte hue AI-generated drafts aur screenshots yahin review kar sakta hai, bina dashboard kholle flow break kiye.

Layout sections:

1. **Tracking state card**
   - project tracking toggle: on/off/pause 1 hour
   - capture health: connected/offline/paused
   - privacy state: allowlisted project ya capture disabled
2. **Review inbox**
   - realtime/near-realtime new AI-generated drafts
   - type + category badge, risk badge, confidence, character count
   - variant A/B switcher
   - expandable “why this draft?” source facts
   - attached screenshots thumbnail strip
3. **Quick asset review**
   - new screenshots ke thumbnails
   - QA/redaction state visible
   - approve/reject asset actions
4. **Moments summary**
   - today ke captured moments small/dismissible list
   - pending sync/offline queue count

Primary actions per draft:

- **Approve** — selected variant approve/ready mark hota hai
- **Reject** — draft/candidate reject hota hai
- **Refine** — contextual note input khulta hai (neeche detail)
- **Regenerate** — optional; refinement facts/instructions ke saath naya draft
- **Snooze** — later review ke liye hide, reject nahi

Primary actions per screenshot:

- **Approve asset** — dashboard/gallery/draft attachment ke liye available
- **Reject asset** — dashboard/gallery se hide + deletion lifecycle start
- **Use in draft** — selected draft se attach

Important UI decision: **persistent “Open Dashboard” button remove karna hai.** Extension ka purpose hi dashboard dependency reduce karna hai. Agar kabhi deep-link chahiye to wo hidden secondary context-menu action ho sakta hai, primary UI mein nahi.

Refresh behavior:

- MVP mein visible sidebar par 20-30 sec polling enough hai; background polling off.
- Jab pipeline complete ho ya review action ho, UI optimistic update + refresh kare.
- Later Supabase Realtime/SSE use ho sakta hai, lekin polling simpler aur sufficient hai.
- Battery/API cost control: sidebar hidden ho to live refresh pause.

Status bar item: `mx: on` / `mx: paused` / `mx: offline` — click se quick menu (pause, resume, review inbox focus).

Commands:

- `marketingX: Review Inbox`
- `marketingX: Capture Screenshot`
- `marketingX: Pause Tracking`
- `marketingX: Add Context` (hidden/advanced command, primary button nahi)

### Extra useful extension functionality

Ye features extension ko genuinely helpful micro-copilot banate hain, bina dashboard replacement banaye:

1. **Smart notifications**
   - har raw moment par notification nahi — sirf jab reviewable draft ready ho
   - 3+ drafts pending hon to ek batched notification: “3 posts ready for review”
   - quiet hours / focus mode mein notifications mute, inbox silently update
2. **Triage mode**
   - one-card-at-a-time review: approve/reject/snooze/refine
   - inbox-zero style flow, kaam ke beech 2-minute review sessions ke liye
   - bulk select optional, lekin approve par confirmation required
3. **Open in X handoff**
   - draft approved/ready hone ke baad secondary action `Open in X` ho sakta hai
   - ye dashboard button nahi hai; existing intent-url flow hi use hoga
   - final Post/Schedule click hamesha X composer mein user karega
4. **Cost/regeneration guardrails**
   - regenerate button par count/cost hint
   - same draft par repeated regenerate limit warning (default 3) — cost spiral avoid
   - low-confidence draft reject karne par optional reason capture, voice learning ke liye
5. **Quality context**
   - duplicate/similarity warning chip
   - posting cadence chip: `BIP 1/2 today` ya soft-cap warning
   - type/category balance hint: “last 4 posts progress the; bug_story better next”
6. **Capture health panel**
   - offline queue count, last successful sync, auth expired state
   - tracking paused reason + resume shortcut
   - current project allowlist state visible
7. **Asset convenience**
   - retake screenshot action rejected/invalid capture ke liye
   - draft ke saath best-matching approved asset auto-suggest, final selection user kare
   - thumbnail par click se larger preview; scan-pending/secret-risk blocked placeholder
8. **Keyboard-first workflow**
   - webview focus mein shortcuts: `A` approve, `R` reject, `F` refine, `S` snooze, `V` variant switch
   - shortcuts optional/customizable; accidental destructive action avoid karne ke liye reject undo snackbar

### Note ka naya role — contextual refinement, generic capture nahi

Home screen par prominent “write note” button nahi hona chahiye. Automatic capture primary input hai. Note sirf tab use hota hai jab user kisi draft/moment ko refine karna chahta ho.

Use cases:

- AI ne project ka important angle miss kar diya ho
- user ko post ki framing thori change karni ho
- koi fact correct/add karna ho
- tone/audience clarify karni ho
- “ye bug actually cache invalidation ki wajah se tha” jaisa missing context dena ho

Refine input 2 types distinguish kare:

| Input kind | Meaning | Pipeline behavior |
|---|---|---|
| `fact_context` | verifiable project fact / missing detail | facts mein add karke regenerate; verifier check kare |
| `style_angle` | tone, framing, audience, emphasis instruction | facts change nahi; writing prompt constraint banega |

Example UI prompt:

```text
Add missing angle or correction…
Examples:
- actually the bug was caused by stale cache
- make it less promotional, more honest
- mention this took 3 debugging attempts
```

Important: refinement freeform ho sakti hai, lekin LLM usay blindly fact na samjhe. `fact_context` verifier ke through hi final draft mein include ho.

### Screenshot lifecycle — shared state, safe deletion

Screenshot review extension aur dashboard dono mein same state share karta hai. Duplicate/conflicting state nahi honi chahiye.

Lifecycle:

```text
local_candidate (not uploaded) -> approved_for_upload -> scan_pending -> approved
manual confirmed upload -> scan_pending -> approved
unreviewed auto_upload -> scan_pending -> needs_review -> approved | rejected
rejected -> deletion_pending -> deleted
```

Rules:

- `local_candidate` sirf extension-private temporary cache mein hota hai; approve/delete se pehle server par kuch upload nahi hota.
- `candidate_approved=true` asset ko final `approved` status mil sakta hai, lekin vision QA complete/secret-safe hone tak render blocked rahega.
- `scan_pending` ya secret-risk flagged image ko extension/dashboard render nahi karna; placeholder dikhao.
- `approved` asset gallery mein visible aur drafts mein attachable hai.
- `rejected` asset immediately gallery/draft options se hide ho.
- accidental rejection se bachne ke liye default 24-hour undo window hai; uske baad binary permanent delete. Immediate-delete setting future optional hai, current v7 mein skipped hai.
- dashboard ya extension — action kahin se bhi ho, dono jagah same status reflect ho.
- asset approval ka matlab post publish approval nahi; ye sirf image use permission hai.

Privacy guardrail: screenshots ko review ke liye dikhana zaroori hai, lekin raw secret-visible image kabhi render nahi honi chahiye. QA fail ho to delete/skip option hi ho.

### Kya capture NAHI hoga (hard rules)

- File contents kabhi nahi — sirf paths (redacted), counts, languages
- Password managers, `.env` files, `**/secrets/**` — path tak capture nahi hota
- `.marketingxignore` ya built-in denylist se match hone wale visible paths/screens kabhi capture nahi hote
- Never-listed projects mein extension bilkul dead hai
- Screenshot consent ke baghair automatic screenshot nahi; activity tracking consent screenshot consent nahi hoti
- VS Code foreground na ho, user idle ho, machine locked ho, ya sensitive prompt active ho to auto screenshot nahi
- Full-screen fallback kabhi auto-upload nahi hoga; explicit user approval required hai
- Koi continuous screen recording, timed capture ya random interval screenshot nahi — sirf meaningful triggers
- Terminal ka full scrollback kabhi nahi — sirf command metadata

### devlog CLI ka naya role

| Tool | Role |
|---|---|
| **VS Code extension** | automatic context engine — 90% data yahan se |
| `devlog note` | quick manual note jab editor band ho ya terminal mein ho |
| `devlog snap` | manual screenshot attach |
| `devlog commit`/`test` | non-VS-Code workflows (vim users etc.) |
| `devlog hook` | git post-commit for repos without VS Code |
| `devlog process` / `summary` / `voice` | unchanged — pipeline control |

### Migration/backend impact

Existing capture backend:

- `/api/events` endpoint pehle se hai — extension direct call karta hai
- `events.payload` shape: `{kind: "moment", moment_type, signals, duration_min, project}`
- Allowlist/neverlist user-settings table: `tracked_projects (user_id, project, status, created_at)`
- Extension auth: existing Supabase JWT — `/api/*` auth middleware already enforce hai

Screenshot automation backend additions (v9):

- `tracked_projects.screenshot_mode` server-side consent store: `off|candidate_review|auto_upload`
- `POST /api/assets` optional metadata accept kare: `capture_trigger`, `capture_mode`, `consent_mode`, `trigger_event_id`, `paired_asset_id`, `visual_hash`, `candidate_approved`
- server `screenshot_mode=off` projects ke non-manual asset uploads reject kare; manual hotkey upload sirf `capture_trigger=manual` + explicit approval ke saath accept ho
- `full_screen_fallback` uploads sirf `candidate_approved=true` ke saath accept hon; automatic full-screen upload server par bhi blocked ho
- `.marketingxignore` server par kabhi upload/read nahi hota; privacy filtering client-side hoti hai, server sirf final defense vision QA hai
- asset row mein pairing/dedupe metadata store ho taake gallery before/after suggestions de sake

Review inbox backend additions:

- `GET /api/review/inbox` recommended optimized endpoint: latest actionable drafts + variant data + type/category/risk + attached asset thumbnails + pending assets + sync counts. MVP fallback: existing `/api/drafts` + `/api/assets` parallel calls.
- Draft actions reuse existing endpoints:
  - `POST /api/drafts/:id/approve`
  - `POST /api/drafts/:id/reject`
- New/refined endpoints:
  - `POST /api/drafts/:id/refine` — `{input_kind, note}` save karke optional regenerate trigger kare
  - `POST /api/drafts/:id/regenerate` — refinement + original facts ke saath draft regenerate kare
  - `POST /api/assets/:id/review` — `{action: approve|reject, source: extension|dashboard}`
  - `POST /api/assets/:id/undo-reject` — deletion window ke andar undo
  - deletion worker/cron jo `deletion_due_at` expired assets ko storage se delete kare
- Response shape small rakho: extension sidebar mein full dashboard JSON nahi chahiye; thumbnails, badges, one-line facts enough hain.
- Security: signed URLs short-lived; scan-pending/secret-risk asset URLs return nahi hone chahiye.

Refinement pipeline contract:

```json
{
  "draft_id": "...",
  "input_kind": "fact_context | style_angle",
  "note": "actually the bug was caused by stale cache",
  "regenerate": true
}
```

`fact_context` ko facts mein merge karke verifier se validate karo. `style_angle` sirf writer prompt constraint ho; facts mutate na kare.

### Extension build order (mini-roadmap)

1. **v0 skeleton**: activation, Supabase login, per-workspace permission prompt, status bar
2. **v1 core signals**: file activity + git commits + time tracking -> moment aggregation -> POST /api/events
3. **v2 story signals**: error transitions, test fail->pass, deploy detection
4. **v3 screenshots**: milestone auto-capture + hotkey + preview-cancel window
5. **v4 polish**: offline queue, pause mode, settings UI — dashboard deep-links primary UI se remove
6. **v5 review inbox**: drafts polling, variant switcher, approve/reject/snooze, risk/type badges, attached asset strip
7. **v6 refinement loop**: contextual refine input, `fact_context`/`style_angle`, regenerate flow, correction feedback
8. **v7 asset review**: quick screenshots, approve/reject shared state, deletion lifecycle, use-in-draft
9. **v8 realtime/polish**: Supabase Realtime ya SSE, smart notifications, quiet hours, keyboard shortcuts, empty-state coaching
10. **v9 autonomous screenshots**: screenshot consent modes, `.marketingxignore`, editor-scoped capture, expanded triggers, candidate queue, dedupe/before-after pairing

Publish strategy: pehle private use (VSIX sideload), stable hone par marketplace. Extension host: `apps/vscode-ext` monorepo mein (TypeScript, esbuild bundle).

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
   - Gallery v1 (browse/filter assets, related event/draft links)
   - VS Code extension capture stabilization + lightweight review inbox
   - v9 autonomous screenshot privacy/consent hardening (`.marketingxignore`, editor-scoped capture, expanded triggers)
4. **Phase 4 (optional)**
   - Performance v0: manual metrics entry ya analytics screenshot import
   - voice/memory + feedback learning
   - content calendar / type balance
   - static feature risk register
   - official X API provider (only if needed)
5. **Phase 5 (future): Radar**
   - v0 manual swipe file
   - v1 read-only ingestion (`IntelProvider`, daily fetch, cost cap)
   - v2 AI pattern extraction + weekly digest
   - v3 draft integration via `create angle` (facts still apne events se)
6. **Phase 6 (future): intelligence automation**
   - official owned-post analytics integration
   - experiments dashboard
   - Policy Watch daily/weekly change detection + human-review alerts
   - engagement workspace for manually assisted replies

## 11. Safety checklist (har release se pehle)

- [x] `.env.local` gitignored — verified `git check-ignore`
- [x] Service role key sirf server side — dashboard anon+JWT use karta hai, service role worker/.dev.vars only
- [x] Raw repo ya terminal history cloud nahi — extension sirf redacted relative paths + counts bhejti hai, contents kabhi nahi
- [~] Screenshots: secrets-visible editor open ho to capture skip + 5s cancel window + vision secret-scan + gallery display gate — pixel-level pre-upload redaction architecturally possible nahi (OCR chahiye hota), accepted risk documented
- [x] v9 screenshot consent separation — activity consent ≠ screenshot consent; per-project mode server-enforced (shotConsent.ts)
- [x] v9 `.marketingxignore` privacy engine — built-in denylist non-overridable + project rules, fail-closed, contents local-only
- [x] v9 capture scope safety — window-scoped capture verified; fullscreen auto-upload blocked server+client
- [x] v9 context gates — foreground/activity/prompt gates implemented; uncertain = fail-closed skip
- [x] Intent link sirf user ke "Open in X" click par khulta hai — useEffect chain verified, popup-block fallback clipboard
- [x] Koi X cookies/password/2FA system mein nahi — design-level absence, intent links only
- [x] Category-aware cap enforcement — hard cap sirf `build_in_public` originals (2/day, format original/thread), baqi categories soft warnings — migration 0012 RUN PENDING
- [x] Duplicate draft detection — trigram similarity > 0.75 skip in pipeline on
- [x] LLM cost model_runs — pipeline + vision_qa + radar stages (migration 0010, RUN PENDING)
- [x] Radar read-only verified — provider sirf GET endpoints, codebase mein koi X write path nahi
- [x] Provider cost intel_fetch_runs mein — e2e verified ($0.006/run recorded)
- [x] Gallery display gate — scan-pending/secret-flagged images kabhi render nahi hote, blocked placeholder dikhta hai
- [x] Performance analytics manual/own-account only — competitor private data ka koi collection path nahi
- [x] Policy Watch: 2 official pages daily cron check, hash-diff, LLM summary, human-review alerts in /privacy — RUN PENDING migration 0011
- [ ] Extension review inbox security — JWT required, scan-pending/secret-flagged asset URLs kabhi return nahi hote, offline mode mein review actions disabled
- [ ] Asset deletion lifecycle — rejected assets hide, undo window expire hone par storage object delete, dashboard/extension state consistent

## 12. Timeline estimate (AI ke saath)

| Phase | Kaam | Active time |
|---|---|---|
| Phase 1 | npm workspace, x-intent + tests, Supabase schema, devlog CLI, basic dashboard | 1-2 din |
| Phase 2 | LLM pipeline (understand -> draft -> verify), secret scan, screenshot QA, cost tracking | 2-3 din |
| Phase 3 | Devin CLI hooks, end-of-day summary, polish, Gallery v1, VS Code review inbox foundation | 1-2 din |
| Phase 3c/v9 | autonomous screenshot hardening: consent, `.marketingxignore`, editor-scoped capture, triggers, candidate queue | 2-4 din part-time |
| Phase 4 (future) | Performance v0, voice/memory, content balance, risk register | 2-4 din part-time |
| Phase 5 (future) | Radar v0-v2: manual swipe, read-only ingestion, AI digest | 3-5 din part-time |
| Phase 6 (future) | analytics automation, experiments, Policy Watch, engagement workspace | 3-5 din part-time |
| **Total MVP usable** | | **~4-6 din part-time** (daily 2-3 ghante) |

### Phase difficulty ratings (production-quality, AI assistance ke saath)

| Phase | Difficulty / 100 | MVP-only difficulty / 100 | Main difficulty driver |
|---|---:|---:|---|
| Phase 4 | 55 | 40 | useful insights generation, UI/data modeling, limited initial performance data |
| Phase 5 | 68 | 50 | relevance scoring, noise filtering, pain clustering, cost control, copy-vs-inspiration boundary |
| Phase 6 | 82 | 60 | OAuth/official API, analytics correctness, experiment validity, compliance interpretation, automation risk |

Notes:
- v9 screenshot automation ka hardest part editor/window-scoped capture aur reliable foreground/idle detection hai; `.marketingxignore` aur consent model comparatively straightforward hain.
- Phase 4 mostly product/UI + database work hai; hardest part useful insights nikalna hai.
- Phase 5 ka simple version easy hai, lekin useful Radar difficult hai kyunke external data noisy hota hai.
- Phase 6 mein code se zyada correctness, compliance aur interpretation difficult hai.
- Recommended order: Phase 4 -> Radar v0 -> Phase 6 ke easy/manual parts -> Radar v1/v2 -> full Phase 6.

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
- [~] Voice profile: infra ready — `voice-profile.md` mein posts paste karo, pipeline auto-inject karti hai (`devlog voice` se check) — USER ka input pending
- [~] Voice tuning: loop live — tumhare edited drafts automatically style examples bante hain pipeline mein; real usage ke baad refine hoga
- [x] Post type templates v1: all 11 types in understand enum + per-type structure guidance in draft prompt (migration 0004 chahiye)
- [x] Extended post types — sab implemented in pipeline

### Phase 3: Automation + polish (1 din)
- [x] Devin CLI hooks — user-level config (`%APPDATA%/devin/config.json`), PostToolUse buffer + Stop flush, all projects auto-capture
- [x] Git post-commit hook — `devlog hook` se install, auto-captures commits
- [x] End-of-day summary — `devlog summary` command
- [x] Dashboard redesign: auth, queue w/ variant picking, editor, open-in-X flow, posts, costs, shortcuts, dark mode
- [x] Category-aware cap migration — server-side global cap replaced; hard cap sirf BIP originals (2/day), baqi categories soft warnings — migration 0012 RUN PENDING
- [x] Duplicate draft detection — trigram similarity > 0.75 skip in pipeline
- [x] Safety checklist (section 11) verify — sab pass (see notes below)
- [x] `resource_drop` workflow: editor mein checklist + first-reply copy block jab type resource_drop ho
- [x] Freebie landing page: `/freebie.html` + `/api/public/lead` endpoint + leads table (migration 0004) — RESOURCE_URL configure karna hai
- [x] Shared `AppShell` layout polish: nested internal pages, active nav states, mobile sidebar, responsive content width
- [x] Category-aware cadence UI: `BIP cap` widget (rename + per-category totals), category badges on draft cards, soft-cap/high-volume warnings in sidebar
- [x] Category migration + pipeline output: `category`/`format` fields in schema + understand layer (LLM override + deterministic type fallback), cap logic replaced
- [x] Gallery v1: `/gallery` grid, filters (qa_pass/pending/secret_risk/used/unused), preview modal, QA/redaction badges, related draft links — verified
- [x] Asset linking v2: asset_analysis + draft_assets (migration 0006 — RUN PENDING), use-in-draft flow in gallery, editor asset strip, rich vision analysis

### Phase 3b: VS Code extension — primary capture + lightweight review engine (section 9.5)
- [x] v0 skeleton: activation, Supabase login, per-workspace permission prompt, status bar
- [x] v1 core signals: file activity + commits + time tracking -> moment aggregation -> POST /api/events
- [x] v2 story signals: error transitions, test fail->pass, deploy detection
- [x] v3 screenshots (transitional): milestone auto-capture + hotkey (ctrl+alt+s) + 5s cancel window + secrets-visible skip (windows-only full-screen capture for now; v9 privacy model replace karega)
- [~] v4 polish: offline queue + pause mode done — settings UI partial (vscode settings only)
- [x] Backend: tracked_projects migration (0005) + POST /api/assets + understand prompt ko sab moment types sikha diye
- [x] UX refactor: write note + open dashboard ab chhote footer icons hain; capture state card + review inbox primary surface hai
- [x] v5 review inbox backend: `GET /api/review/inbox` — drafts+facts+refinement counts+duplicate flags, pending assets, cadence summary
- [x] v5 review inbox UI: drafts list grouped by candidate, variant A/B switcher, facts expander, approve/reject/snooze (snooze client-side 20h)
- [x] v6 refinement loop UI: per-draft refine expander with fact_context/style_angle kind switcher + guidance placeholders
- [x] v6 refinement backend: `POST /api/drafts/:id/refine` — refinement_requests persistence with validation + status flow
- [x] v6 regenerate backend: `POST /api/drafts/:id/regenerate` — facts+refinements se naya text, verifier pass required (fail=422), cost model_runs mein
- [x] v7 asset lifecycle migration: 0013 — review_status/reviewed_at/deletion_due_at/deleted_at/review_source + refinement_requests + regenerate stage — RUN PENDING in SQL editor
- [x] v7 asset review endpoints: review (24h undo window) + undo-reject; signed URLs ab scan-pending/secret-risk/rejected par 403/410 dete hain
- [x] v7 quick screenshots UI: thumbnails (signed urls, qa-passed only), QA state badges, approve/reject + undo
- [x] v7 deletion cron: daily purge — rejected assets 24h window ke baad storage se delete + status deleted. immediate-delete setting skipped (24h default enough for single user)
- [x] v7 dashboard shared state: gallery ab review badges + approve/reject/undo actions dikhati hai; default view se rejected hide — same backend state dono taraf
- [x] v8 realtime polish: visible-only smart polling (45s) — sidebar hidden = zero background traffic. Realtime/SSE skipped (polling sufficient for single user)
- [x] v8 smart notifications: batched draft-ready alert (ek notification chahe kitne drafts), quietHoursStart/End settings, moments par koi notification nahi
- [x] v8 triage mode: one-card-at-a-time + position counter + auto-advance; reject par native undo snackbar (server-side unreject endpoint)
- [x] v8 review-only inbox: extension pure review surface hai — approve/reject/refine; posting dashboard se hoti hai (open-in-X handoff dashboard-only, user workflow decision). pipeline ab drafts hamesha needs_review banati hai — ready strictly human approve hai
- [x] v8 quality guardrails: dupe badge, BIP cadence chip, type-balance hint (3+ same type), regen 2-tap confirm + cost notification + refinement count
- [x] v8 keyboard workflow: triage mode mein a/r/f/s/v + esc — sab marketingx.keys.* settings se configurable
- [x] v8 capture health UI: queue count, last sync relative time, auth-expired warning, paused reason — capture card mein
- [x] v9 rollout guard: triggers ab fully gated pipeline ke saath live hain — consent+ignore+capture-scope safety complete; manual hotkey fallback intact
- [x] v9a `.marketingxignore` parser: gitignore-style matching (`**`, `*`, `?`, anchored/basename rules), built-in denylist non-overridable, workspace-root watch/reload, visible editor + terminal-title filtering, unreadable file fail-closed (privacy.ts)
- [x] v9a privacy tests: 28/28 — env variants, secrets/pem/key/id_rsa, private folders, negation attempts blocked, malformed ignore fail-closed, outside-root denied, junk lines drop
- [x] v9b consent migration: 0015 — screenshot_mode default off + server enforcement pure function (shotConsent.ts): manual always allowed, auto needs mode, fullscreen kabhi auto-upload nahi — 5/5 tests
- [x] v9b consent UI: first-trigger modal prompt (candidate/auto/off), double-confirm scary copy for auto_upload, sidebar cam: mode chip, marketingx.screenshotMode command, autoScreenshots boolean deprecated with migration (true→candidate_review, false→off)
- [x] v9c context gates: window.state.focused + 2-min activity idle check (locked machine = idle by proxy) + sensitive prompt suppression (login/consent/shot-consent) + post-capture focus re-verify race close — uncertain = fail closed skip
- [x] v9d editor-scoped capture: foreground-window rect capture via user32 GetWindowRect — verified working (1550x830 window vs 1536x864 screen). full-screen sirf manual hotkey; auto full-screen impossible client+server dono par
- [x] v9e trigger expansion: real-time wiring — error spike/cleared (bug_context/resolution), test red-to-green + build/deploy success (success_result), failing tests (bug_context), dev-server start (visual_progress), struggle moment (complex_struggle)
- [x] v9e capture timing: 1.5s post-trigger delay, per-trigger cooldowns (15-60min), 12/day budget, 8x8 perceptual aHash dedupe (bitDistance<6 skip) — 13/13 trigger tests
- [x] v9f candidate queue: extension-private storage (workspace nahi), sidebar review section with thumbnails, approve=upload+use-approval one-step (server review_status approved), discard=zero trace, 24h auto-cleanup, offline=candidates persist locally / auto_upload failures drop
- [x] v9f before/after pairing: resolution candidates pair with last bug_context locally, server asset ids linked on upload (paired_asset_id), gallery before/after pair + trigger badges
- [x] v9 backend payload: full metadata validation (invalid values 400) + asset columns migration 0015 + candidate_approved=true sets review_status approved atomically
- [x] v9 safety verification: fullscreen-auto impossible tested client+server, ignore contents never leave machine (local-only design), scan-pending URLs 403 enforced (existing), purge cron regression covered by review lifecycle tests

### Phase 4: Optional (baad mein)
- [x] Performance v0: /performance page + manual metrics entry modal (migration 0007 — RUN PENDING)
- [x] Performance insights: engagement-rate by post type comparison (hook/CTA/media baad mein jab data ho)
- [x] Voice/memory page: approved/rejected/corrections transparent view + voice-profile.md guidance
- [x] Content calendar / type balance: dashboard widget — 14-day counts, repetition warning, next suggested type
- [x] Static feature risk register: spec section mein table + process documented
- [x] Ideas backlog: /ideas page — capture form, kind taxonomy, status workflow
- [x] Privacy center: /privacy page — protection layers, secret-risk flagged assets, qa status tiles
- [ ] Official X API provider (`OfficialXApiProvider` behind interface)
- [ ] VS Code extension marketplace publish / broader release hardening (private VSIX stable hone ke baad)

### Phase 5: Radar (future)
- [x] Radar v0 manual swipe file: paste URL/text, tags, notes, AI structure analysis (analyze endpoint live)
- [x] packages/intel — IntelProvider interface + manual import + analyzeWithOpenRouter (9/9 tests)
- [x] Radar routes: /radar/swipe functional, feed/accounts/patterns v1/v2 explainers
- [x] Supabase migration 0008: all 6 radar tables + RLS — RUN PENDING in SQL editor
- [x] Radar v1 read-only ingestion: sources CRUD, daily cron 06:00 UTC + manual fetch, dedupe, $2/month cap enforced — NEEDS INTEL_API_KEY secret (twitterapi.io)
- [x] Radar v2 AI patterns: deterministic hook/type/cta stats + weekly digest generation + /radar/patterns page
- [x] Radar v3 draft integration: swipe analyze → create angle (user facts) → pipeline event → voice-safe draft

### Phase 6: Intelligence automation (future)
- [x] Owned-post metrics snapshots — intel provider se public metrics (likes/reposts/replies/views/bookmarks), manual entry deep metrics ke liye; cost tracked (official X API excluded by decision)
- [x] Experiments: /performance experiments section — type/media/link/cta/length x engagement correlation, small-sample warning
- [x] Policy Watch: 2 official pages daily cron check, hash-diff, LLM summary, human-review alerts in /privacy — RUN PENDING migration 0011
- [x] Engagement workspace: /engage — paste thread, 3 voice-matched reply suggestions (approved-drafts style), used/dismissed tracking
- [x] Weekly review generator: dashboard card — moments/posts/cost stats → honest review + lesson + next focus

## 13. Open questions

1. ~~Post style: English, Roman Urdu, ya mixed?~~ **DECIDED: Roman Urdu/mixed** — pure English nahi, natural mixed voice (voice profile ke liye zaroori)
2. ~~Long posts (280+) chahiye ya nahi?~~ **DECIDED: X Premium (checkmark plan) liya jayega** — long posts allowed jab active ho. Tab tak 280 limit enforce rahegi
3. ~~Supabase Free pause ka risk~~ **DECIDED: Supabase Free** — pause risk accepted (7 din inactivity pe pause; weekly activity enough hai)
4. ~~Screenshots mein kaunsa project/repo visible ho sakta hai?~~ **DECIDED: sirf tracked projects jinke liye separate screenshot consent enabled ho.** `.marketingxignore` + built-in denylist enforce hogi; full-screen fallback auto-upload nahi hoga
5. ~~Vercel ya Cloudflare?~~ **DECIDED: Cloudflare** (Pages for dashboard + Workers for API/pipeline)
