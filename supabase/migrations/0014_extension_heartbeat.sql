-- Extension heartbeat: connectivity is a liveness signal, not an event signal.
-- Moments can legitimately take 25+ min to close, so events alone can't mean "connected".
alter table tracked_projects add column if not exists last_seen_at timestamptz;
