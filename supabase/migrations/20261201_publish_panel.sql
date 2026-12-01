-- Dec 1, 2026 — The Publish panel (phase 1): one dialog that sends a reel or a
-- listing video to YouTube, a Facebook Page and/or Instagram.
--
-- APPLIED Dec 1, 2026 by Claude (Charlie: "apply it"). Checked: 8 new columns, both live channels still house (owner/brokerage null), no grants on youtube_*, page_token_enc not readable, demo_readonly_gaps() empty. Original note: run when the
-- panel is ready to grow past the YachtPics house channels. Until then the
-- code keeps working exactly as before (admin YouTube upload of listing
-- videos, admin Facebook / Instagram posting); only the NEW parts (YouTube
-- for reels, broker and office YouTube channels, office Facebook Pages)
-- answer "Publishing from here isn't set up yet."
--
-- Additive and re-runnable: add column if not exists, indexes if not exists,
-- constraints guarded by pg_constraint checks, drop constraint if exists.
--
--   youtube_channels  + owner_id     (null = a YachtPics house channel, as the
--                                     two existing rows are; else a broker's own)
--                     + brokerage_id (an office channel)
--                     unique(channel_id) becomes "once per owner scope" — see 1.
--   youtube_uploads   + broker_id, source_kind, source_id, video_path,
--                     storage_host — an upload can now be a Reel Service reel
--                     or a listing reel made in the browser, not only a
--                     public.videos row.
--   social_connections + brokerage_id (an office Page).
--
-- youtube_* stay service-role only: RLS on, NO policies, no grants to anon /
-- authenticated. Nothing here adds a policy or a grant to them.
--
-- social_connections keeps every existing policy and grant exactly as it is
-- ("admin all", "broker reads own", "broker deletes own"; column-level SELECT
-- without page_token_enc). An OFFICE connection's rows (brokerage_id set) are
-- meant to be read by the SERVER ONLY (service role, after checking the
-- viewer belongs to that brokerage). No new browser policy is added for them:
-- a browser session sees an office Page only if it is its own broker_id row
-- (the office admin who connected it), never via brokerage membership.

set local lock_timeout = '5s';

-- ─── 1. youtube_channels: who a channel belongs to ──────────────────────────
alter table public.youtube_channels
  add column if not exists owner_id uuid null references public.profiles(id) on delete cascade;
alter table public.youtube_channels
  add column if not exists brokerage_id uuid null references public.brokerages(id) on delete cascade;

comment on column public.youtube_channels.owner_id is
  'null = a YachtPics house channel (admin); else the broker who connected it as their own.';
comment on column public.youtube_channels.brokerage_id is
  'Set = an office channel, connected by an office admin for the whole brokerage.';

-- A channel is house, a broker''s own, or an office''s — never two at once.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'youtube_channels_one_scope') then
    alter table public.youtube_channels add constraint youtube_channels_one_scope
      check (owner_id is null or brokerage_id is null);
  end if;
end $$;

-- unique(channel_id) → unique per owner scope.
-- Why: the same YouTube channel can legitimately be connected by more than
-- one party — e.g. an office channel that one of its brokers also connects
-- as their own, or a broker's channel YachtPics also uploads to. Each scope
-- keeps its OWN sealed tokens, so disconnecting (or a 7-day expiry) in one
-- scope never breaks another. Within one scope, connecting the same channel
-- again updates the row (the callbacks look it up by channel_id + scope).
-- Coalescing to the zero uuid makes "house" (both null) one scope of its own.
alter table public.youtube_channels drop constraint if exists youtube_channels_channel_id_key;
create unique index if not exists youtube_channels_channel_per_scope
  on public.youtube_channels (
    channel_id,
    coalesce(owner_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(brokerage_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );
create index if not exists youtube_channels_owner_idx on public.youtube_channels (owner_id) where owner_id is not null;
create index if not exists youtube_channels_brokerage_idx on public.youtube_channels (brokerage_id) where brokerage_id is not null;

-- ─── 2. youtube_uploads: what an upload is of ───────────────────────────────
alter table public.youtube_uploads
  add column if not exists broker_id uuid null references public.profiles(id) on delete set null;
alter table public.youtube_uploads
  add column if not exists source_kind text not null default 'listing_video';
alter table public.youtube_uploads
  add column if not exists source_id uuid null;
alter table public.youtube_uploads
  add column if not exists video_path text null;
alter table public.youtube_uploads
  add column if not exists storage_host text null;

comment on column public.youtube_uploads.broker_id is 'Whose post this is (the listing''s / reel''s broker).';
comment on column public.youtube_uploads.source_kind is
  'listing_video: video_id is the public.videos row (as before). reel_service_job: source_id = reel_service_jobs.id. listing_reel: source_id = listings.id, the browser-made reel uploaded to social-uploads/.';
comment on column public.youtube_uploads.video_path is
  'Reels only: the file''s key in the private R2 video bucket (copied from the reel at upload time).';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'youtube_uploads_source_kind_check') then
    alter table public.youtube_uploads add constraint youtube_uploads_source_kind_check
      check (source_kind in ('listing_video', 'reel_service_job', 'listing_reel'));
  end if;
  -- A reel upload without a file could never run.
  if not exists (select 1 from pg_constraint where conname = 'youtube_uploads_reel_has_file') then
    alter table public.youtube_uploads add constraint youtube_uploads_reel_has_file
      check (source_kind = 'listing_video' or (source_id is not null and video_path is not null));
  end if;
end $$;

create index if not exists youtube_uploads_source_idx on public.youtube_uploads (source_kind, source_id);
create index if not exists youtube_uploads_broker_idx on public.youtube_uploads (broker_id, created_at desc) where broker_id is not null;

-- The existing youtube_uploads_one_active_per_video index (video_id, active,
-- video_id is not null) is untouched and keeps working: reel uploads have no
-- video_id, so it never sees them. Reels get their own: one active upload of
-- the same file to the same channel (catches a double click on Publish).
create unique index if not exists youtube_uploads_one_active_per_reel
  on public.youtube_uploads (channel_id, source_kind, source_id, video_path)
  where status in ('queued', 'uploading', 'processing') and video_id is null and source_id is not null;

-- ─── 3. social_connections: office Pages ────────────────────────────────────
alter table public.social_connections
  add column if not exists brokerage_id uuid null references public.brokerages(id) on delete cascade;

comment on column public.social_connections.brokerage_id is
  'Set = an office Page, connected by an office admin for the whole brokerage. Read by the server only (service role); no browser policy grants brokerage members these rows.';

create index if not exists social_connections_brokerage_idx
  on public.social_connections (brokerage_id) where brokerage_id is not null;

-- No grant changes: the browser roles keep their existing column-level
-- SELECT list (which never had page_token_enc and does not gain
-- brokerage_id). The Portal reads social_connections with the service role.

-- ─── 4. Keep youtube_* service-role only ────────────────────────────────────
alter table public.youtube_channels enable row level security;
alter table public.youtube_uploads enable row level security;
revoke all on table public.youtube_channels from anon, authenticated;
revoke all on table public.youtube_uploads from anon, authenticated;

-- ─── 5. Demo read-only policies (CLAUDE.md) ─────────────────────────────────
-- No new tables; this keeps demo_readonly_gaps() empty all the same. Nothing
-- is added to demo_rw_tables(): the filming account gets no exemption.
select public.demo_apply_readonly_policies();
-- Check afterwards — expect no rows:
-- select * from public.demo_readonly_gaps();
