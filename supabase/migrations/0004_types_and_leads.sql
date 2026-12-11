-- extended post types + leads table for freebie landing page
alter table post_candidates drop constraint if exists post_candidates_type_check;
alter table post_candidates add constraint post_candidates_type_check
  check (type in ('progress', 'bug_story', 'feature_shipped', 'lesson', 'decision', 'demo', 'failure', 'milestone', 'question_poll', 'before_after', 'resource_drop', 'skip'));

create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  resource text not null default 'default',
  utm_source text,
  utm_medium text,
  utm_campaign text,
  created_at timestamptz not null default now()
);
alter table leads enable row level security;
