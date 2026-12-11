-- radar LLM stages in cost tracking
alter table model_runs drop constraint if exists model_runs_stage_check;
alter table model_runs add constraint model_runs_stage_check
  check (stage in ('understand', 'draft', 'verify', 'vision_qa', 'swipe_analysis', 'radar_digest', 'radar_angle'));
