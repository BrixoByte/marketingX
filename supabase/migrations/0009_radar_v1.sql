-- v1 ingestion support: item status/actions + unique external id index already exists
alter table intel_items add column if not exists status text not null default 'new'
  check (status in ('new', 'saved', 'ignored', 'pain', 'competitor'));
alter table intel_items add column if not exists fetched_at timestamptz not null default now();
create index if not exists idx_intel_items_status on intel_items (user_id, status, created_at desc);

-- angles created from swipe items (v3)
create table if not exists radar_angles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  swipe_item_id uuid references swipe_items(id) on delete cascade,
  facts text not null,
  angle text not null,
  event_id uuid references events(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table radar_angles enable row level security;
create policy radar_angles_owner on radar_angles for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
