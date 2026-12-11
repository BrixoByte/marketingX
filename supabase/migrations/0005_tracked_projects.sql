-- per-project tracking permissions for the VS Code extension
create table if not exists tracked_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  project text not null,
  status text not null check (status in ('tracked', 'never', 'paused')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, project)
);
alter table tracked_projects enable row level security;
create policy "users manage own tracked_projects" on tracked_projects
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
