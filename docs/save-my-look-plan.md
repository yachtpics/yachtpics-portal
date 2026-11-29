# Planned: "Save as my look" (reel maker)

Agreed with Charlie Nov 29, 2026. **Not started.** Build AFTER the Publish button
(`docs/publish-button-plan.md`). Needs a database change: get Charlie's go-ahead before the migration.

## What it is
A broker saves the reel settings they like under their own name, then reuses them in one tap:
"Pat's look" → pick photos → Make the reel.

A saved look bundles: the look (Editorial, Walkthrough, Marquee…), length, music, colors,
logo open and close, and a standing caption direction (e.g. "Always credit me by name").

## What it is NOT (decided)
- **No full reel builder.** No broker-chosen fonts, transitions, pacing or title layouts. The
  built-in looks are YachtPics' eye; a builder lets an ugly reel go out as "made with YachtPics",
  brokers aren't asking to design, and it is the most expensive thing to build and support.
- **No per-look dials** (pace, title style) for now. Possible later if saved looks aren't enough.

## Open point to confirm with Charlie before building
- **Office house look**: an office admin (e.g. Kelly for SYC Yachts) saves one look that every
  broker in the office can pick, the natural next step after the office logo frames. Charlie said
  "Just the save my look", which rules out the builder and the dials; ask whether the office
  version is in or out of the first build.

## Notes for the build
- Today the reel maker remembers only colors (broker profile) and music (this browser).
- Broker-visible: Help page + PDF in the same change. New table: run
  `select public.demo_apply_readonly_policies();` after the migration; new write route needs demoGuard.
- Keep it to a short list per broker (a handful of saved looks), with rename and delete.
