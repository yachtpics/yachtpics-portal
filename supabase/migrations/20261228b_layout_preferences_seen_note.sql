-- Dec 28, 2026 — "Got it" on the new-layout note (src/app/dashboard/_components/NewLayoutNote.tsx).
-- NOT APPLIED. Additive and safe to run more than once. Runs after
-- 20261228_layout_preferences.sql. Until it is applied the note shows to
-- everyone it is for, and "Got it" hides it for that page view only.
--
-- seen_note_at = when the person clicked "Got it". Empty = not yet.
-- No policy change: the table's policies are per row (each person reads and
-- writes only their own), so they already cover this column. Not a new table,
-- so the demo's read-only policies stay as they are too.

alter table public.layout_preferences add column if not exists seen_note_at timestamptz;

comment on column public.layout_preferences.seen_note_at is
  'When this person dismissed the "The Portal has a new layout" note. Null = not dismissed.';
