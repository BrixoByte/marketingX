-- marketingX e2e fixture cleanup
-- Targets ONLY rows created by scripts/e2e/api-e2e.py (markers: '[e2e]' text, 'e2e-' project/storage prefixes,
-- 'e2e_' handles, 'e2e' intent urls). Real user data is not matched by these patterns.
--
-- Step 1: preview (safe, read-only). Run this first and check the counts.
-- Step 2: uncomment the DELETE block only after confirming the counts.
--
-- Not included on purpose:
--   intel_reports / policy_snapshots / model_runs: real generated outputs and cost history, keep.
--   Storage objects under bucket 'assets' with prefix 'e2e-*': delete via the Supabase Storage UI.

-- ---------- STEP 1: preview ----------
with e2e_events as (
  select id from events where project like 'e2e-%' or payload->>'text' like '[e2e]%'
), e2e_cands as (
  select id from post_candidates where event_id in (select id from e2e_events) or facts::text like '%[e2e]%'
), e2e_drafts as (
  select id from drafts where candidate_id in (select id from e2e_cands) or text like '[e2e]%'
)
select
  (select count(*) from e2e_events)                                                    as events,
  (select count(*) from e2e_cands)                                                     as candidates,
  (select count(*) from e2e_drafts)                                                    as drafts,
  (select count(*) from feedback where draft_id in (select id from e2e_drafts))        as feedback_rows,
  (select count(*) from posts where draft_id in (select id from e2e_drafts)
        or intent_url like 'https://x.com/intent/post?text=e2e%')                      as posts,
  (select count(*) from tracked_projects where project like 'e2e-%')                   as tracked_projects,
  (select count(*) from ideas where title like '[e2e]%')                               as ideas,
  (select count(*) from intel_items where external_id like 'e2e-%')                    as intel_items,
  (select count(*) from swipe_items where text like '[e2e]%' or url like '%/e2e_%')    as swipe_items,
  (select count(*) from engagement_items where input_text like '[e2e]%')               as engagement_items,
  (select count(*) from radar_angles where facts like '[e2e]%')                        as radar_angles,
  (select count(*) from intel_sources where handle like 'e2e\_%')                      as intel_sources,
  (select count(*) from assets where storage_path like 'e2e-%')                        as assets;

-- ---------- STEP 2: delete (run only after confirming the preview) ----------
-- begin;
-- with e2e_events as (
--   select id from events where project like 'e2e-%' or payload->>'text' like '[e2e]%'
-- ), e2e_cands as (
--   select id from post_candidates where event_id in (select id from e2e_events) or facts::text like '%[e2e]%'
-- ), e2e_drafts as (
--   select id from drafts where candidate_id in (select id from e2e_cands) or text like '[e2e]%'
-- )
-- delete from feedback        where draft_id in (select id from e2e_drafts);
-- delete from posts           where draft_id in (select id from e2e_drafts)
--                                or intent_url like 'https://x.com/intent/post?text=e2e%';
-- delete from drafts          where id in (select id from e2e_drafts);
-- delete from post_candidates where id in (select id from e2e_cands);
-- delete from events          where id in (select id from e2e_events);
-- delete from tracked_projects where project like 'e2e-%';
-- delete from ideas           where title like '[e2e]%';
-- delete from intel_items     where external_id like 'e2e-%';
-- delete from swipe_items     where text like '[e2e]%' or url like '%/e2e_%';
-- delete from engagement_items where input_text like '[e2e]%';
-- delete from radar_angles    where facts like '[e2e]%';
-- delete from intel_sources   where handle like 'e2e\_%';
-- delete from assets          where storage_path like 'e2e-%';
-- commit;
