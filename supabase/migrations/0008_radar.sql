-- Phase 5 Radar schema

create table if not exists intel_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null check (kind in ('account', 'query', 'manual')),
  handle text,
  query text,
  label text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists intel_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  source_id uuid references intel_sources(id) on delete set null,
  external_id text,
  author_handle text,
  url text,
  text text not null,
  posted_at timestamptz,
  metrics jsonb default '{}'::jsonb,
  raw jsonb default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, external_id)
);
create index if not exists idx_intel_items_user on intel_items (user_id, created_at desc);

create table if not exists intel_analysis (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  intel_item_id uuid references intel_items(id) on delete cascade,
  swipe_item_id uuid,
  analysis jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists swipe_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  intel_item_id uuid references intel_items(id) on delete set null,
  url text,
  text text not null,
  author_handle text,
  tags text[] not null default '{}',
  notes text,
  status text not null default 'saved' check (status in ('saved', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_swipe_items_user on swipe_items (user_id, created_at desc);

create table if not exists intel_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null default 'weekly_digest',
  period_start date,
  period_end date,
  report jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists intel_fetch_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  items_fetched int not null default 0,
  cost_usd numeric(10,4) not null default 0,
  status text not null default 'running' check (status in ('running', 'ok', 'error')),
  error text
);

alter table intel_analysis add constraint fk_intel_analysis_swipe
  foreign key (swipe_item_id) references swipe_items(id) on delete cascade;

alter table intel_sources enable row level security;
alter table intel_items enable row level security;
alter table intel_analysis enable row level security;
alter table swipe_items enable row level security;
alter table intel_reports enable row level security;
alter table intel_fetch_runs enable row level security;

create policy intel_sources_owner on intel_sources for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy intel_items_owner on intel_items for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy intel_analysis_owner on intel_analysis for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy swipe_items_owner on swipe_items for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy intel_reports_owner on intel_reports for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy intel_fetch_runs_owner on intel_fetch_runs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
