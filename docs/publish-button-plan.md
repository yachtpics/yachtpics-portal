# Next feature: one Publish button (YouTube, Facebook Page, Instagram)

Charlie's brief, Nov 29, 2026. **Not started.** Start when he is back in Palm Beach
(YouTube Google setup is Mon Nov 30; he will say "let's set up YouTube").

## Why
Brokers keep asking for one place to get their media out, Kelly Sprigg (SYC Yachts) most of
all. Charlie told her an app can only post to business pages, not personal profiles; she said
that alone is half her battle.

## What to build
- One **Publish** panel on a listing's video or reel. The broker ticks YouTube, Facebook Page
  and/or Instagram, writes one caption (with a per-channel tweak), presses Publish.
- Each channel shows its own status afterward: posted, failed and why, link to the post.
- Each broker connects their own accounts once in Settings. Office admins (Kelly for SYC) can
  connect the office's Page.
- Build the panel around YouTube first.

## Meta (Facebook + Instagram)
- Use the **"Charles Clark" business portfolio, ID 240338414048874** (owns the YachtPics Page).
  **Do NOT use the restricted YachtPics portfolio, 517609030333169.** The Meta app stalled at
  the portfolio step in October.
- Facebook: Pages only, including reels. Instagram: business or creator accounts only.
- Video must be at a public URL Meta can fetch (our R2 links).
- Posting to brokers' accounts needs Meta App Review and business verification: privacy policy
  page, data-deletion page, a screen recording of the flow. Expect weeks. Start early.
- Tokens stored encrypted; an expired token shows a clear "reconnect" message brokers can't miss.
- **Confirm all of the above against Meta's current docs before building.**

## Personal pages (no auto-posting possible) — added Nov 29
- Meta doesn't let apps post to personal Facebook profiles. **Do NOT build anything that logs
  in as the broker or automates their browser**: it breaks Meta's rules and can get their
  account shut down.
- Instead, a **"Share from my phone"** button next to Publish. On a phone it hands the finished
  video file to the phone's own share menu (Web Share API with files); the broker picks Facebook
  or Instagram, the app opens with the video loaded, and they post it themselves. Pre-copy the
  caption to the clipboard so they just paste. Fall back to a Download button on desktop or
  where sharing files isn't supported.
- In the Instagram connect step, tell brokers with a personal Instagram that switching to a free
  professional (creator or business) account takes a minute in Instagram settings, and then the
  Portal can post for them automatically. Short, plain how-to, no pressure.
- Build notes (Fable, Nov 29): the phone only opens its share menu straight after a tap, and the
  video has to be on the phone first. So the button is two beats: tap once, "Getting your video
  ready…" while it downloads, then it turns into "Share" for the tap that opens the menu. Check
  `navigator.canShare({ files })` before offering it. Needs no Meta or Google approval, so it
  can ship first, on its own. Broker-visible: Help page + PDF in the same change.

## Order
1. Panel + YouTube live, plus the Share from my phone button (it needs no Meta approval).
2. Meta app set up and tested on Charlie's own Page and @yachtpicscc in development mode.
3. Submit App Review.
4. Open to brokers once approved. **No marketing claims about Facebook/Instagram posting until then.**

## What already exists (build on it, don't start over)
- YouTube: admin-only upload, inert until env vars + migration `20261127_youtube_upload.sql`
  (`src/lib/youtube/*`, `/admin/youtube`, `docs/youtube-setup.md`). `YOUTUBE_APP_AUDITED = false`.
- Meta: admin-only posting of Reel Service reels to a Page + linked Instagram
  (`src/lib/meta/*`, `docs/meta-setup.md`, Meta app "YachtPics Portal" App ID 2089232371709558,
  development mode, `SOCIAL_PUBLISHING_FOR_BROKERS = false`). Privacy page and data-deletion
  callback already exist.

## Open points raised with Charlie (Nov 29)
- **Google has its own approval, like Meta's.** Until Google's API audit passes, uploads through
  the Portal are locked to private; until the sign-in screen is verified, connections expire
  every 7 days. So step 1 can be live for Charlie's two channels right away, but "YouTube for
  brokers" waits on Google. Submit Google's audit in the same week as Meta's paperwork.
- **Daily upload allowance** on a new Google project is small (10,000 units a day; check the
  current cost of one upload). Ask for more in the audit form.
- YouTube today is admin-only and per-admin; brokers connecting their own channels and office
  admins connecting an office channel is new work (tables, RLS, demoGuard, Help).

## Rules
- Step-by-step click instructions for Charlie; American spelling; mechanical work to Opus
  subagents; Help page + PDF updated in the change that opens it to brokers.
