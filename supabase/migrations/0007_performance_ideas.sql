-- Phase 4: performance analytics + ideas backlog

-- manual/screenshot-imported metrics snapshots for published posts
create table if not exists post_metrics (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts (id) on delete cascade,
  captured_at timestamptz not null default now(),
  source text not null default 'manual' check (source in ('manual', 'screenshot', 'api')),
  impressions int,
  likes int,
  replies int,
  reposts int,
  quotes int,
  bookmarks int,
  profile_clicks int,
  url_clicks int,
  follows int,
  extra jsonb not null default '{}'
);
alter table post_metrics enable row level security;
create index if not exists post_metrics_post_idx on post_metrics (post_id, captured_at desc);

-- ideas backlog: freebies, pain points, launch ideas, lessons, objections
create table if not exists ideas (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('freebie', 'pain_point', 'launch', 'lesson', 'objection', 'other')),
  title text not null,
  detail text,
  status text not null default 'open' check (status in ('open', 'in_progress', 'done', 'dropped')),
  created_event_id uuid references events (id) on delete set null
);
alter table ideas enable row level security;
