-- DPDP Act 2023 / DPDP Rules 2025: record which privacy notice each account agreed to, and when.
-- Safe to run on a database that already has 0001–0009. Older accounts keep null until they
-- agree to the current notice.
alter table shops add column if not exists privacy_notice_version text;
alter table shops add column if not exists privacy_consent_at timestamptz;
alter table porters add column if not exists privacy_notice_version text;
alter table porters add column if not exists privacy_consent_at timestamptz;

-- The retention job deletes old bot logs and bill photos by date.
create index if not exists agent_runs_created_idx on agent_runs(created_at);
create index if not exists bills_created_idx on bills(created_at) where image_path is not null;
