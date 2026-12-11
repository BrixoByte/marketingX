-- asset intelligence + many-to-many draft<->asset linking

-- vision/analysis output per asset (written by pipeline vision qa)
create table if not exists asset_analysis (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets (id) on delete cascade,
  asset_type text check (asset_type in ('ui', 'terminal', 'error', 'graph', 'code', 'document', 'other')),
  summary text,
  visible_text text,
  contains_secret boolean,
  readability_score real,
  post_relevance real,
  fingerprint text,
  created_at timestamptz not null default now(),
  unique (asset_id)
);
alter table asset_analysis enable row level security;

-- a draft can use multiple images; an image can be reused across drafts
create table if not exists draft_assets (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references drafts (id) on delete cascade,
  asset_id uuid not null references assets (id) on delete cascade,
  role text not null default 'primary' check (role in ('primary', 'proof', 'before', 'after')),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (draft_id, asset_id, role)
);
alter table draft_assets enable row level security;

-- stable identity for duplicate detection
alter table assets add column if not exists content_hash text;
create index if not exists assets_content_hash_idx on assets (content_hash);
