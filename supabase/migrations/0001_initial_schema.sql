-- marketingX MVP schema
-- Run in Supabase SQL editor or via supabase db push

create extension if not exists "pgcrypto";

-- Raw captured events from devlog CLI
create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  source text not null check (source in ('note', 'commit', 'test', 'snap')),
  payload jsonb not null default '{}',
  project text
);

create index if not exists events_created_at_idx on events (created_at desc);
create index if not exists events_project_idx on events (project);

-- Screenshot / image assets (stored in Supabase Storage, metadata here)
create table if not exists assets (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references events (id) on delete cascade,
  storage_path text not null,
  redacted boolean not null default false,
  width int,
  height int,
  created_at timestamptz not null default now()
);

-- Output of understanding layer: is this post-worthy?
create table if not exists post_candidates (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  type text not null check (type in ('bug_story', 'feature', 'lesson', 'poll', 'demo', 'skip')),
  facts jsonb not null default '[]',
  confidence real not null default 0,
  status text not null default 'pending' check (status in ('pending', 'drafted', 'rejected')),
  created_at timestamptz not null default now()
);

create index if not exists post_candidates_status_idx on post_candidates (status);

-- Generated draft posts (2 variants per candidate)
create table if not exists drafts (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references post_candidates (id) on delete cascade,
  text text not null,
  variant int not null check (variant in (1, 2)),
  chars_weighted int not null,
  risk text not null default 'low' check (risk in ('low', 'medium', 'high')),
  quality real,
  status text not null default 'needs_review' check (status in ('needs_review', 'ready', 'rejected', 'regenerate')),
  created_at timestamptz not null default now()
);

create index if not exists drafts_status_idx on drafts (status);

-- Handoff tracking: intent link opened -> scheduled -> posted
create table if not exists posts (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references drafts (id) on delete cascade,
  intent_url text not null,
  scheduled_for timestamptz,
  x_post_url text,
  status text not null default 'manual_opened' check (status in ('manual_opened', 'scheduled', 'posted', 'rejected')),
  updated_at timestamptz not null default now()
);

-- LLM cost tracking (budget guard)
create table if not exists model_runs (
  id uuid primary key default gen_random_uuid(),
  stage text not null check (stage in ('understand', 'draft', 'verify', 'vision_qa')),
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_usd numeric(10, 6) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists model_runs_created_at_idx on model_runs (created_at desc);

-- Human feedback for learning loop
create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references drafts (id) on delete cascade,
  action text not null check (action in ('approve', 'edit', 'reject')),
  note text,
  created_at timestamptz not null default now()
);

-- Monthly cost helper view
create or replace view monthly_cost as
select date_trunc('month', created_at) as month,
       stage,
       model,
       sum(cost_usd) as total_cost_usd,
       count(*) as calls
from model_runs
group by 1, 2, 3
order by 1 desc;

-- Row Level Security: enable on all tables.
-- Personal use with magic-link auth: owner-only policies.
alter table events enable row level security;
alter table assets enable row level security;
alter table post_candidates enable row level security;
alter table drafts enable row level security;
alter table posts enable row level security;
alter table model_runs enable row level security;
alter table feedback enable row level security;

-- Authenticated users (you, via magic link) can do everything on their data.
-- Service role bypasses RLS automatically (server side only).
create policy "owner full access" on events for all to authenticated using (true) with check (true);
create policy "owner full access" on assets for all to authenticated using (true) with check (true);
create policy "owner full access" on post_candidates for all to authenticated using (true) with check (true);
create policy "owner full access" on drafts for all to authenticated using (true) with check (true);
create policy "owner full access" on posts for all to authenticated using (true) with check (true);
create policy "owner full access" on model_runs for all to authenticated using (true) with check (true);
create policy "owner full access" on feedback for all to authenticated using (true) with check (true);

-- Private storage bucket for screenshots
insert into storage.buckets (id, name, public)
values ('assets', 'assets', false)
on conflict (id) do nothing;

create policy "owner read assets" on storage.objects
  for select to authenticated
  using (bucket_id = 'assets');

create policy "owner write assets" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'assets');
