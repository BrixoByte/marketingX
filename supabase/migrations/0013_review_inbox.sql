-- 0013: review inbox — asset lifecycle + refinement requests

-- asset review lifecycle: scan_pending -> pending_review -> approved|rejected -> deletion_pending -> deleted
alter table assets add column if not exists review_status text not null default 'pending_review'
  check (review_status in ('pending_review', 'approved', 'rejected', 'deletion_pending', 'deleted'));
alter table assets add column if not exists reviewed_at timestamptz;
alter table assets add column if not exists deletion_due_at timestamptz;
alter table assets add column if not exists deleted_at timestamptz;
alter table assets add column if not exists review_source text check (review_source in ('extension', 'dashboard'));

-- draft refinement requests: user corrections/angles before regenerate
create table if not exists refinement_requests (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references drafts (id) on delete cascade,
  kind text not null check (kind in ('fact_context', 'style_angle')),
  text text not null check (char_length(text) between 3 and 500),
  status text not null default 'pending' check (status in ('pending', 'applied', 'dismissed')),
  created_at timestamptz not null default now()
);
alter table refinement_requests enable row level security;
create index if not exists refinement_requests_draft_idx on refinement_requests (draft_id, status);

-- regenerate stage in cost tracking
alter table model_runs drop constraint if exists model_runs_stage_check;
alter table model_runs add constraint model_runs_stage_check
  check (stage in ('understand', 'draft', 'verify', 'vision_qa', 'swipe_analysis', 'radar_digest', 'radar_angle', 'regenerate'));
