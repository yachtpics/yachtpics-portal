-- Dec 5, 2026 — after Supabase's "Disk IO budget" warning.
-- APPLIED Dec 5, 2026 by Claude (Charlie: "Fix them"). Checked afterwards:
-- the r2PhotoFinish lookup went from reading every photo (about 7,150 buffers)
-- to 8 buffers / 5 ms via a BitmapOr of the two partial indexes; cron history
-- 54,112 -> 10,108 rows; demo_readonly_gaps() empty.
-- One-off, not in this file (VACUUM can't run in a migration): `vacuum full
-- net._http_response` (26 MB -> 224 kB) and `vacuum full cron.job_run_details`
-- (28 MB -> 5 MB).

set local lock_timeout = '5s';

-- r2PhotoFinish (src/lib/jobs/photoMigration.ts) asks for photos where
-- derivatives_at IS NULL OR download_sizes IS NULL. Only the first half had a
-- partial index, so the OR forced a read of the whole table on every pass.
create index if not exists photos_sizes_missing_idx
  on public.photos (created_at)
  where download_sizes is null;

-- The every-minute job timer writes a row per run to cron.job_run_details and
-- nothing trimmed it. Keep a week, pruned daily at 04:23 UTC.
delete from cron.job_run_details where end_time < now() - interval '7 days';

select cron.schedule(
  'prune-cron-history',
  '23 4 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$
);
