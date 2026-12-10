-- Screenshot QA results (vision model): readability + secret visibility
alter table assets add column if not exists qa_readable boolean;
alter table assets add column if not exists qa_secrets boolean;
alter table assets add column if not exists qa_notes text;
alter table assets add column if not exists qa_at timestamptz;
