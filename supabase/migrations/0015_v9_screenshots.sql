-- v9 autonomous screenshots: privacy-first consent + capture metadata.
-- activity consent is not screenshot consent — per-project mode, server-enforced.

alter table tracked_projects
  add column if not exists screenshot_mode text not null default 'off'
  check (screenshot_mode in ('off', 'candidate_review', 'auto_upload'));

-- capture provenance + pairing + dedupe metadata on assets
alter table assets add column if not exists capture_trigger text;   -- manual|success_result|bug_context|resolution|complex_struggle|visual_progress
alter table assets add column if not exists capture_mode text;      -- manual|auto
alter table assets add column if not exists capture_scope text;     -- window|fullscreen
alter table assets add column if not exists consent_mode text;      -- mode at capture time (audit)
alter table assets add column if not exists paired_asset_id uuid;   -- before/after pairing
alter table assets add column if not exists visual_hash text;       -- perceptual hash for dedupe
alter table assets add column if not exists candidate_approved boolean not null default false;
