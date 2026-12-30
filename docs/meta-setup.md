# Facebook & Instagram posting — Meta app setup

The portal can post finished Reel Service reels to a Facebook Page and its
linked Instagram professional account. It is **admin only** until Meta approves
App Review (`SOCIAL_PUBLISHING_FOR_BROKERS = false` in `src/lib/meta/config.ts`).
Until the env vars below are set, the feature stays hidden or shows
"Facebook isn't configured".

Meta app: **YachtPics Portal**, App ID **2089232371709558** (development mode).
Graph API version used by the code: `GRAPH_VERSION` in `src/lib/meta/config.ts` (v23.0).

## 1. Meta App dashboard (developers.facebook.com → My Apps → YachtPics Portal)

**App settings → Basic**

| Field | Value |
| --- | --- |
| App Domains | `portal.yachtpics.com` |
| Privacy Policy URL | `https://portal.yachtpics.com/privacy` |
| User data deletion | choose **Data deletion callback URL** → `https://portal.yachtpics.com/api/meta/data-deletion` |
| Terms of Service URL (optional) | leave blank for now (the portal's license terms page is behind login) |
| App icon / Category | as you like (Business) |

Copy the **App Secret** from this page (click Show) — it goes into Vercel as
`META_APP_SECRET`. Never paste it anywhere else.

**Facebook Login for Business → Settings** (under Use cases → "Manage everything on your Page" → Customize, or Products)

| Field | Value |
| --- | --- |
| Valid OAuth Redirect URIs | `https://portal.yachtpics.com/api/meta/callback` |
| Client OAuth login | On |
| Web OAuth login | On |
| Enforce HTTPS | On |

To test on your own computer as well, add `http://localhost:3000/api/meta/callback`
(the portal builds the redirect URI from whatever address it's opened on).

**Permissions** (Use cases → each use case → Permissions): make sure these are added —
`pages_show_list`, `pages_read_engagement`, `pages_manage_posts`,
`instagram_basic`, `instagram_content_publish`, `business_management`.

**Login configuration (created Dec 30, 2026)**: Facebook Login for Business →
Configurations → "YachtPics Portal - Page and Instagram posting", ID
`1677463481065678`, user access token, exactly the six permissions above (never
`instagram_manage_messages`). The Connect button uses it (`metaLoginConfigId()`
in `src/lib/meta/config.ts`; `META_LOGIN_CONFIG_ID` in Vercel overrides, `off`
returns to the permission list).

**Roles**: in development mode only people with a role on the app (App Roles →
Roles) can connect. Charlie is admin, so he can test now.

## 2. Vercel environment variables

Vercel → the portal project → Settings → Environment Variables → add each for
**Production** (and Preview if you want it on preview deploys):

| Name | Value |
| --- | --- |
| `META_APP_ID` | `2089232371709558` |
| `NEXT_PUBLIC_META_APP_ID` | `2089232371709558` (optional — the server reads `META_APP_ID`) |
| `META_APP_SECRET` | the App Secret from App settings → Basic |
| `SOCIAL_TOKEN_KEY` | a new random 32-byte key, base64 (see below) |
| `META_LOGIN_CONFIG_ID` | optional, see above |

**Making `SOCIAL_TOKEN_KEY`** — open PowerShell in `C:\Users\charl\yachtpics-portal`
and type this one line, then press Enter:

```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Copy the output (44 characters ending in `=`) into the variable. Keep it safe:
it encrypts the stored Page tokens. If it ever changes, every connected Page
must be disconnected and connected again.

After adding the variables, redeploy (Vercel → Deployments → ⋯ → Redeploy) so
they take effect.

## 3. Database

Run `supabase/migrations/20261018_social_publishing.sql` in the Supabase SQL
editor (project xdrxuojdjhivlbgcsugx) before connecting a Page.

For posting **listing reels** (below), also run
`supabase/migrations/20261018b_social_listing_reels.sql` (adds
`social_posts.video_path`; additive, safe to run twice). Reel Service posting
keeps working without it; only listing-reel posts need it.

## 4. Try it

1. Open `https://portal.yachtpics.com/dashboard/profile` → **Social accounts** →
   **Connect Facebook & Instagram**. Allow your Page (and its Instagram account)
   when Facebook asks. You come back to Profile; tick the Page → **Connect selected**.
2. Admin → **Reel Service** → a ready or delivered reel → **Publish** (the Publish panel; it was "Post to Facebook / Instagram" before Dec 1).
   Under **Where to publish**, tick the Page's Facebook and/or Instagram row,
   check the caption, **Publish**. Facebook usually finishes inside the
   request; Instagram can take a minute — the status list at the bottom of the
   dialog moves on by itself and then shows **Open** and **Copy link**.

## Posting a listing reel (admin only)

Open a listing → **Reel** → make a **Reel (9:16)** → next to **Download MP4**,
**Publish** (shown only to admins, once Meta is configured
and a Page is connected). The dialog is the same one Reel Service uses; the
caption is drafted from the listing (name, year / make / model / length,
location, broker and brokerage) and ends "Powered by the YachtPics
Portal." — edit it before posting. On **Post now / Schedule** the MP4 uploads
first (progress shown) to the private video bucket at
`social-uploads/{listing_id}/{uuid}.mp4` (key chosen by the server, admin only);
the post stores that key in `social_posts.video_path` (`source_kind =
'listing_reel'`, `source_id` = the listing) and a fresh 2-hour signed link is
made whenever Meta needs to fetch it (at posting, or at the daily run for a
scheduled Instagram post). Films (16:9) and reels outside 3–90 s can't be
posted — the button is disabled with the reason. Uploads are swept after 35 days.

## How scheduling works (Vercel Hobby = one daily cron)

- **Facebook**: a scheduled reel is uploaded straight away and Facebook itself
  publishes it at the exact time (15 minutes to 29 days ahead). Cancel deletes it
  from Facebook.
- **Instagram** has no scheduling API, so a scheduled Instagram reel goes out at
  the portal's **daily run (13:00 UTC — 9am ET in summer, 8am in winter)** on or
  after the chosen time. "Post now" is the main path.
- The daily run (`/api/cron/social`, fired by `/api/cron/daily`) also finishes any
  Instagram reel still processing after "Post now".

## Opening it to brokers (after App Review)

Set `SOCIAL_PUBLISHING_FOR_BROKERS = true` in `src/lib/meta/config.ts`. Brokers
then see Profile → Social accounts and can post their own **delivered** reels
(the posting UI for brokers still has to be added to the broker Reels page).
Listing-reel posting stays admin only regardless — the publish route and the
upload target both check for admin.
**Update the broker Help page and rebuild the PDF in the same change** (CLAUDE.md, Help page rule).

## Meta review account (Dec 21, 2026)

**What it is.** The login we give Meta's App Review reviewers. They sign in to
the Portal, connect **their own** Facebook Page (and the Instagram professional
account linked to it), and publish a sample reel. Nothing else.

- Login `meta-review@yachtpics.com` (`REVIEW_ACCOUNTS`, `src/lib/demo.ts`),
  email + password at `/auth/login`. No inbox needed: the address is never
  emailed (out of every audience, already "welcomed"), and emailed sign-in
  links are refused for any demo account.
- It is a **read-only demo account** (`app_metadata { demo: true, meta_review: true }`,
  never `demo_rw`), registered in `demo_accounts` like the demo, so every demo
  rule applies unchanged: no emails, no billing, no uploads, no edits, left out
  of counts, audiences, the showcase and the website. Restrictive RLS still
  refuses every direct database write from its session.
- One narrow exception, `META_REVIEW_ALLOW` in `src/lib/demo.ts`, enforced in the
  middleware and opted into by each route (`allowReview: ["meta"]` on `socialViewer`, `publishViewer` and
  `demoGuard`; the default refuses):

  | Route | Methods | For |
  |---|---|---|
  | `/api/meta/connect` | GET | start Connect Facebook & Instagram |
  | `/api/meta/callback` | GET | Facebook's OAuth callback |
  | `/api/social/connections` | GET, POST, DELETE | list Pages, save the ticked Page(s), disconnect its own Page |
  | `/api/publish/targets` | GET | where to publish (its own Pages only) |
  | `/api/publish` | POST | publish its own sample reel, Post now only |
  | `/api/publish/status` | GET | the dialog's status poll |

- Where the reviewer goes: a banner on every page links to **Profile → Social
  accounts** and **Your reels**. Your reels shows the sample reel with a
  **Publish** button (shown only to this account), which opens the Publish
  panel.
- `SOCIAL_PUBLISHING_FOR_BROKERS` and `PUBLISH_FOR_BROKERS` stay `false`:
  brokers, admins, the demo and the filming account see no change.

**What it can do.** Connect / disconnect Facebook Pages it manages (rows saved
under its own id), publish its own delivered sample reel to those Pages and
their Instagram accounts, now. At most 20 posts in 24 hours.

**What it cannot do.** Schedule a post, use YouTube, post a listing reel or a
listing video, see or use anyone else's Page (including YachtPics' own and any
office's), see another broker's reel, edit or upload anything, send any email,
reach billing, or open the account through a `/demo/…` link.

**Seed it** (writes live data). The normal way is the Portal, which already has
every key:

1. Put a finished **vertical 9:16 MP4, 3–90 seconds** in the private R2 **video**
   bucket, e.g. `reel-service/samples/sample-yacht.mp4`.
2. Make sure the read-only demo exists (its sample boat's first photos are copied).
3. Signed in as an admin, open `https://portal.yachtpics.com/admin/meta-review`
   (it isn't in the menu; it holds both reviewer accounts, so use the **Meta
   review account** section). Type the sample reel file and a password for the
   reviewers (12+ characters), then press **Create or reset the account**. The
   page lists each step when it finishes. Pressing it again is safe: it resets
   the password, the claims, the profile and the reel. The password is only sent
   to Supabase Auth, which stores a hash; keep your own copy for Meta's form.
4. Sign in as the account once and check: the banner, Your reels → Publish,
   Profile → Social accounts → Connect.

The reel is filed under Reel Service month 2025-01, so it never shows on a
current month of Admin → Reel Service; it does show in an admin's own
Your reels list, as "Sample Yacht".

**Alternative: the script.** The same code (`src/lib/metaReview/seed.ts`), run by
hand from the portal root with Node 20.6+. With `NEXT_PUBLIC_SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`, the R2 keys (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY`, `R2_VIDEO_BUCKET`) and `META_REVIEW_PASSWORD` in
`.env.local` or the shell:

```
npx tsx --env-file=.env.local scripts/meta_review_seed.ts --reel-key=reel-service/samples/sample-yacht.mp4
```

`--check-inputs` checks the inputs without touching anything; `--sign-out` also
ends every session of the account.

**Remove it after approval.**

1. Sign in as the account and disconnect any Page still listed (this also
   revokes the app's permission on that Facebook account), or delete its
   `social_connections` rows.
2. In the Supabase SQL editor (replace the id: Supabase → Authentication → Users,
   `meta-review@yachtpics.com`; the script prints it too):
   ```sql
   select public.demo_revoke_sessions_for('<user id>');
   delete from public.social_posts       where broker_id = '<user id>';
   delete from public.social_connections where broker_id = '<user id>';
   delete from public.reel_service_jobs  where broker_id = '<user id>';
   delete from public.photos   where listing_id in (select id from public.listings where broker_id = '<user id>');
   delete from public.listings where broker_id = '<user id>';
   delete from public.demo_accounts where user_id = '<user id>';
   ```
3. Supabase → Authentication → Users → delete `meta-review@yachtpics.com`
   (profile, subscription and broker details go with it).
4. Its copied photos sit in `listing-photos` under `<user id>/` (a few files):
   delete that folder in Supabase Storage (or R2, if the demo's photos are there).
   The sample reel file in the video bucket can stay or go.

Note: `select public.demo_revoke_sessions();` (the "revoke a demo link" step)
signs this account out too; the reviewer just signs in again.

## Google review account (Dec 28, 2026)

**What it is.** The login we give Google's OAuth verification team, so they can
reach the real Google consent screen and use both YouTube permissions. It is
the Meta review account's twin: same code, its own flag, its own short list of
routes. Neither account can use the other's.

- Login `google-review@yachtpics.com`, email + password at `/auth/login`. The
  address is never emailed and needs no inbox.
- A **read-only demo account** (`app_metadata { demo: true, google_review: true }`,
  never `demo_rw`, never `meta_review`), role broker, never an admin.
- The permissions Google is asked for are the ones brokers will get
  (`YOUTUBE_SCOPES`, `src/lib/youtube/config.ts`), and no others:
  - `https://www.googleapis.com/auth/youtube.upload`
  - `https://www.googleapis.com/auth/youtube.readonly`
- Its one exception is `GOOGLE_REVIEW_ALLOW` in `src/lib/demo.ts`, enforced in the
  middleware and opted into by each route (`allowReview: ["google"]`):

  | Route | Methods | For |
  |---|---|---|
  | `/api/youtube/connect` | GET | start Connect a YouTube channel |
  | `/api/youtube/callback` | GET | Google's OAuth callback |
  | `/api/youtube/channels` | GET, DELETE | show its channel; disconnect it |
  | `/api/publish/targets` | GET | where to publish (its own channel only) |
  | `/api/publish` | POST | upload its own sample reel, now only |
  | `/api/publish/status` | GET | the dialog's status poll |

**What it can do.** Connect one YouTube channel at a time (saved under its own
id), upload its own sample reel to it (title, description, visibility; starts on
Unlisted), see the progress and the link, and disconnect, which also revokes
the permission at Google. At most 10 uploads in 24 hours, because they come out
of the whole Portal's daily YouTube allowance.

**What it cannot do.** Use Facebook or Instagram, schedule, see the YachtPics
channels or anyone else's, see another broker's boat or reel, edit or upload
anything else, send email, reach billing or any admin page.

**Before anyone uses it (one time, Google Cloud).** This account connects through
the broker address, not the admin one, so Google must know it. In Google Cloud →
project **Yachtpics Portal** → **Clients** → the Portal's web client →
**Authorized redirect URIs**, check that this line is there next to the admin one,
and add it if it isn't:

```
https://portal.yachtpics.com/api/youtube/callback
```

Without it, Google stops at "Error 400: redirect_uri_mismatch" instead of the
consent screen.

**Seed it** (writes live data). Same as the Meta account:

1. Signed in as an admin, open `https://portal.yachtpics.com/admin/meta-review`
   (it isn't in the menu) and use the **Google review account** section.
2. Type the sample reel file (the Meta account's file is fine) and a password
   (12+ characters), then press **Create or reset the account**. Keep your own
   copy of the password for the reply to Google.
3. Walk the click path below once yourself, then **Disconnect**.
   **Use a Google account that is NOT connected in Admin → YouTube.** Disconnect
   revokes the app's permission for that whole Google account, which could also
   cut off the YachtPics channels connected with it.

By hand instead: set `GOOGLE_REVIEW_PASSWORD` and add `--kind=google` to the
script command above.

### The reviewer's click path

Words in **bold** are exactly what the Portal's screens say (small headings such as
**YouTube** and **Where to publish** show in capitals).

1. Go to https://portal.yachtpics.com/auth/login. Type the email and password
   under **Email** and **Password**, then click **Sign In**.
2. The dark bar at the top of every page reads "Google review account. Connect a
   YouTube channel, then upload the sample reel to it." Click **Connect YouTube**
   in that bar. The **My Profile** page opens; scroll down to **Social accounts**.
3. Under **YouTube**, click **Connect a YouTube channel**. (If a channel from an
   earlier session is listed there, click **Disconnect** next to it first. The
   account connects one channel at a time.)
4. Google's sign-in opens. Choose a Google account that has a YouTube channel,
   and the channel if Google asks. Until verification is finished, Google may show
   "Google hasn't verified this app": click Advanced, then the link to continue
   to YachtPics Portal.
5. Google's consent screen lists the two YouTube permissions
   (`youtube.upload` and `youtube.readonly`). Allow both and continue.
6. Google returns to the **My Profile** page. **Social accounts** shows
   "YouTube channel connected." and the channel's picture, name and handle. This
   is `youtube.readonly` in use.
7. In the bar at the top, click **Your reels**. The page shows one sample reel,
   **Sample Yacht**. Click **Publish**.
8. In the **Publish** window, the connected channel is already ticked under
   **Where to publish**. Edit **YouTube title** and **Description** if you like,
   and leave the visibility on **Unlisted** (the choices are **Public**,
   **Unlisted** and **Private**). Click **Publish**.
9. Under **Where it's published**, the status goes from **Waiting** to
   **Posting**, **Processing** and then **Posted**, usually within a few minutes.
   The upload is `youtube.upload` in use; the processing check is
   `youtube.readonly`. When it says **Posted**, click **Open** to see the video on
   YouTube. Click **Close** to close the window.
10. To disconnect, click **Connect YouTube** in the bar at the top, scroll to
    **Social accounts**, click **Disconnect** next to the channel, and confirm.
    The page says "Disconnected" and the channel's name. The Portal deletes its
    stored tokens and asks Google to revoke the permission. The uploaded video
    stays on YouTube until it is deleted there.
11. To leave, click **Sign out →** at the right of the bar.

Good to know: reviewers share this one login, so a second reviewer sees the
channel and the upload status the first one left behind.

**Checks.** `npx tsx scripts/meta_review_check.ts` (both accounts' lists and
guards) and `npx tsx scripts/google_review_flow_check.ts` (the real routes against
a pretend database and a pretend Google). Neither contacts anything.

**Remove it after approval.**

1. Sign in as the account and disconnect any channel still listed.
2. In the Supabase SQL editor (the id is in Supabase → Authentication → Users,
   `google-review@yachtpics.com`):
   ```sql
   select public.demo_revoke_sessions_for('<user id>');
   delete from public.youtube_uploads   where started_by = '<user id>';
   delete from public.youtube_channels  where owner_id  = '<user id>';
   delete from public.reel_service_jobs where broker_id = '<user id>';
   delete from public.photos   where listing_id in (select id from public.listings where broker_id = '<user id>');
   delete from public.listings where broker_id = '<user id>';
   delete from public.demo_accounts where user_id = '<user id>';
   ```
3. Then steps 3 and 4 of the Meta account's list, for this login.
