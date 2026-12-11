-- policy watch: snapshots of official policy/changelog pages + alerts
create table if not exists policy_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  url text not null,
  content_hash text not null,
  excerpt text,
  fetched_at timestamptz not null default now()
);
create index if not exists idx_policy_snapshots_url on policy_snapshots (url, fetched_at desc);

create table if not exists policy_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  url text not null,
  diff_excerpt text,
  summary jsonb not null,
  reviewed boolean not null default false,
  created_at timestamptz not null default now()
);

-- engagement workspace: manually pasted comments/threads -> reply suggestions
create table if not exists engagement_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  input_text text not null,
  context text,
  suggestions jsonb,
  status text not null default 'new' check (status in ('new', 'used', 'dismissed')),
  created_at timestamptz not null default now()
);

alter table policy_snapshots enable row level security;
alter table policy_alerts enable row level security;
alter table engagement_items enable row level security;
create policy policy_snapshots_owner on policy_snapshots for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy policy_alerts_owner on policy_alerts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy engagement_items_owner on engagement_items for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- weekly reviews reuse intel_reports with kind='weekly_review' — no new table needed

-- phase 6 llm stages in cost tracking
alter table model_runs drop constraint if exists model_runs_stage_check;
alter table model_runs add constraint model_runs_stage_check
  check (stage in ('understand', 'draft', 'verify', 'vision_qa', 'swipe_analysis', 'radar_digest', 'radar_angle', 'engagement', 'weekly_review', 'policy_watch'));
