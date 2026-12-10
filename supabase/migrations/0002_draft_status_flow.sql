-- extend drafts.status for the full lifecycle:
-- needs_review -> ready -> manual_opened -> scheduled | posted (+ rejected)

alter table drafts drop constraint if exists drafts_status_check;

alter table drafts add constraint drafts_status_check
  check (status in ('needs_review', 'ready', 'manual_opened', 'scheduled', 'posted', 'rejected', 'regenerate'));
