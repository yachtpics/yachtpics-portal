"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { pagePicture } from "./SocialAccounts";
import ShareFromPhone, { fetchVideoFile, useCanShareFromPhone } from "./ShareFromPhone";
import { withSlideshowLine } from "@/lib/ypShare";
import {
  CHANNEL_LABEL, PERSONAL_PROFILE_LINE, PUBLISH_CAPTION_MAX, anyInFlight,
  type ChannelType, type PublishState, type PublishStatus, type PublishTarget,
} from "@/lib/publish/config";
import { YOUTUBE_DESCRIPTION_MAX, YOUTUBE_PRIVATE_UNTIL_AUDIT_NOTE, YOUTUBE_TITLE_MAX, type YouTubePrivacy } from "@/lib/youtube/config";
import { CLEAN_DESCRIPTION_HELP, CLEAN_DESCRIPTION_LABEL, cleanYouTubeDescription, descriptionForTick, parseTags } from "@/lib/youtube/metadata";

/**
 * The Publish panel (Dec 1, 2026) — ONE dialog for a reel or a listing video:
 * tick YouTube, a Facebook Page and/or Instagram, write one caption (or a
 * different one for each), press Publish, then watch each channel's own
 * status (posted with a link, in progress, failed and why, needs reconnect).
 * It replaces "Post to Facebook / Instagram" (SocialPostDialog) and keeps
 * everything that did: the cover picker, scheduling, and the upload-first
 * step for a reel made in the browser.
 *
 * Admins have all of it. A broker, once it is open to them
 * (src/lib/publish/release.ts), has YouTube only: nothing here then mentions
 * Facebook or Instagram. To anyone else the server answers { open: false }, and
 * the dialog says so in one line. Personal Facebook profiles and personal Instagram can't be
 * posted to by any app; "Share from my phone" (on a phone) covers them.
 *
 * Listing reels also get a Cover row: eight frames pulled from the rendered
 * MP4 right here in the browser, tap one (and fine-tune it with the slider).
 * On Publish the chosen frame is grabbed at full size, uploaded next to the
 * reel, and sent to Meta — otherwise Facebook picks the cover itself and
 * often lands on a fade. A cover that fails never stops the post.
 *
 * YouTube also gets a thumbnail (one of the boat's photos, the listing's cover
 * unless another is chosen) and keywords. Neither ever stops the upload.
 */

/**
 * What's being published.
 *  - listing_video: a listing's video (`id` = videos.id). YouTube only.
 *  - reel_service_job: a stored Reel Service reel (`id` = job id).
 *  - listing_reel: a reel rendered in the browser for listing `id`. `upload`
 *    puts the MP4 in the private bucket and resolves to its key (it may
 *    remember the key per render, so a second publish doesn't upload again);
 *    the duration and frame size go to the server for its own check.
 *    `blob` is the rendered MP4 the cover frames are pulled from, and
 *    `uploadCover` puts the chosen frame (a JPEG) next to it and resolves to
 *    its key — remembered per render and time, so re-posting doesn't re-upload.
 */
export type PublishSource =
  | { kind: "listing_video"; id: string }
  | { kind: "reel_service_job"; id: string }
  | {
      kind: "listing_reel"; id: string;
      upload: (onProgress: (pct: number) => void) => Promise<string>;
      durationSec: number; width: number; height: number;
      blob: Blob; renderId: string;
      uploadCover: (cover: Blob, atSec: number, onProgress: (pct: number) => void) => Promise<string>;
      /** Who the reel credits (owner or a co-broker) — "Listed by @handle" follows it. */
      creditBrokerId?: string;
      /**
       * Set on a 16:9 render (the Film format, a Listing film): YouTube only,
       * with Facebook and Instagram shown as unavailable. `youtubeTitle`
       * replaces the server's draft title; `unbranded` keeps the "Every
       * photo:" YachtPics link out of the description.
       */
      wide?: { youtubeTitle?: string; unbranded?: boolean };
    };

type TargetsAnswer = {
  open: boolean;
  targets: PublishTarget[];
  youtube: {
    title: string; description: string; listingHasLink: boolean; privateUntilAudit: boolean;
    tags: string[]; photos: { id: string; url: string }[]; thumbnailPhotoId: string | null;
  } | null;
  canSchedule: boolean;
  /** Google review account: YouTube is the only place this can go. */
  youtubeOnly?: boolean;
  /** Set for a broker: YouTube and nothing else. */
  broker?: { locked: boolean };
  error?: string;
};

/** Dialog → summaries on the page: "this source changed, read it again". */
export const PUBLISH_EVENT = "yp:publish";
function announce(kind: string, id: string) {
  try { window.dispatchEvent(new CustomEvent(PUBLISH_EVENT, { detail: { kind, id } })); } catch { /* old browser: summaries catch up on their next poll */ }
}

const POLL_MS = 5000;
const LAST_YT_CHANNEL_KEY = "yp_youtube_last_channel";

const STATE_LABEL: Record<PublishState, string> = {
  queued: "Waiting",
  posting: "Posting",
  processing: "Processing",
  posted: "Posted",
  failed: "Didn't post",
  needs_reconnect: "Connect again",
};
const STATE_STYLE: Record<PublishState, string> = {
  queued: "bg-accent-100 text-accent-800",
  posting: "bg-warn-50 text-warn-800",
  processing: "bg-warn-50 text-warn-800",
  posted: "bg-success-50 text-success-700",
  failed: "bg-danger-50 text-danger-700",
  needs_reconnect: "bg-danger-600 text-white",
};
const SCOPE_LABEL: Record<PublishTarget["scope"], string> = {
  mine: "Yours",
  office: "Your office",
  yachtpics: "YachtPics",
  broker: "Broker's",
};

const keyOf = (t: { type: ChannelType; connectionId: string }) => `${t.type}:${t.connectionId}`;

// ─── cover picker helpers (from SocialPostDialog) ───────────────────────────

/** Cover picker: how many frames to offer, and the thumbnail's pixel width (2× its 56 px on screen). */
const COVER_SAMPLES = 8;
const COVER_THUMB_W = 112;
/** Skip the opening fade-in and the closing card, which make poor covers. */
const COVER_SKIP_START = 0.6;
const COVER_SKIP_END = 1;
/** Facebook's thumbnail limit is 10 MB; re-encode lighter above this. */
const COVER_MAX_BYTES = 9.5 * 1024 * 1024;

/** Wait for one event on a media element, or fail after `ms` (a browser that can't decode it never fires). */
function onceEvent(el: HTMLMediaElement, name: string, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (ok: boolean) => {
      clearTimeout(t);
      el.removeEventListener(name, onOk);
      el.removeEventListener("error", onErr);
      if (ok) resolve(); else reject(new Error("This browser couldn't read the reel's frames."));
    };
    const onOk = () => done(true);
    const onErr = () => done(false);
    const t = setTimeout(() => done(false), ms);
    el.addEventListener(name, onOk);
    el.addEventListener("error", onErr);
  });
}

/** Seek the (hidden) video to `t` seconds and draw that frame as a JPEG at w×h. */
async function grabFrame(v: HTMLVideoElement, t: number, w: number, h: number, quality: number): Promise<Blob> {
  // Setting the same time again fires no 'seeked', so only wait when it moves.
  if (Math.abs(v.currentTime - t) > 0.001) {
    const seeked = onceEvent(v, "seeked", 8000);
    v.currentTime = t;
    await seeked;
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't draw the reel's frames.");
  ctx.drawImage(v, 0, 0, w, h);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't make the cover image."))), "image/jpeg", quality);
  });
}

/** "2026-10-20T09:00" in the viewer's local time, for <input type="datetime-local">. */
function localInputValue(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function readLast(): string | null {
  try { return window.localStorage.getItem(LAST_YT_CHANNEL_KEY); } catch { return null; }
}
function writeLast(id: string) {
  try { window.localStorage.setItem(LAST_YT_CHANNEL_KEY, id); } catch { /* private mode */ }
}

// ─── status hook, shared by the dialog and the compact summary ──────────────

export function usePublishStatus(kind: string, id: string, enabled = true) {
  const [status, setStatus] = useState<PublishStatus[] | null>(null);
  const alive = useRef(true);
  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/publish/status?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`, { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (alive.current && res.ok) setStatus((d?.status ?? []) as PublishStatus[]);
    } catch { /* keep what's on screen */ }
  }, [kind, id]);
  useEffect(() => {
    alive.current = true;
    if (enabled) void refresh();
    return () => { alive.current = false; };
  }, [refresh, enabled]);
  useEffect(() => {
    if (!enabled) return;
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail as { kind?: string; id?: string } | undefined;
      if (!d || (d.kind === kind && d.id === id)) void refresh();
    };
    window.addEventListener(PUBLISH_EVENT, on);
    return () => window.removeEventListener(PUBLISH_EVENT, on);
  }, [kind, id, enabled, refresh]);
  const moving = !!status && anyInFlight(status);
  useEffect(() => {
    if (!enabled || !moving) return;
    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void refresh();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [enabled, moving, refresh]);
  return { status, setStatus, refresh };
}

function CopyLink({ url, className }: { url: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={className ?? "font-semibold text-accent-700 hover:underline"}
      onClick={() => {
        navigator.clipboard?.writeText(url).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); }, () => window.prompt("Copy the link:", url));
      }}
    >
      {done ? "Copied" : "Copy link"}
    </button>
  );
}

/**
 * The compact, always-visible line where the dialog was opened from: one chip
 * per channel, Open / Copy link when posted, and a can't-miss red "Connect
 * again" when a channel's permission ran out. Renders nothing until there is
 * something to show (and nothing for viewers the panel isn't open to).
 */
export function PublishSummary({ kind, id, className }: { kind: PublishSource["kind"]; id: string; className?: string }) {
  const { status } = usePublishStatus(kind, id);
  if (!status || status.length === 0) return null;
  return (
    <ul className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs ${className ?? ""}`} aria-label="Where this has been published">
      {status.map((s) => (
        <li key={keyOf(s)} className={`flex items-center gap-1.5${s.note ? " flex-wrap" : ""}`}>
          <span className="text-ink-700 font-medium">{s.type === "youtube" ? "YouTube" : s.label}</span>
          <span className={`font-semibold px-2 py-0.5 rounded-full ${STATE_STYLE[s.state]}`}>
            {s.state === "posting" && typeof s.pct === "number" ? `${s.pct}%` : STATE_LABEL[s.state]}
          </span>
          {s.state === "posted" && s.link && (
            <>
              <a href={s.link} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-700 hover:underline">Open</a>
              <CopyLink url={s.link} />
            </>
          )}
          {s.state === "needs_reconnect" && s.connectHref && (
            <a href={s.connectHref} className="font-semibold text-danger-700 hover:underline">Connect again</a>
          )}
          {s.note && <span className="min-w-0 text-ink-500">{s.note}</span>}
        </li>
      ))}
    </ul>
  );
}

// ─── the dialog ─────────────────────────────────────────────────────────────

export default function PublishDialog({ source, title, defaultCaption, brokerId, listingId, getShareFile, onClose }: {
  source: PublishSource;
  title: string;
  defaultCaption: string;
  /** Reel Service: the reel's broker — their own Page is ticked first. */
  brokerId?: string;
  /** The boat the reel is of (Reel Service jobs; a listing reel's id already is it) — for the "Every photo:" line. */
  listingId?: string;
  /** For Share from my phone; built in for reels. */
  getShareFile?: () => Promise<File>;
  onClose: () => void;
}) {
  const sourceId = source.id;
  const isListingReel = source.kind === "listing_reel";
  const wide = source.kind === "listing_reel" ? source.wide : undefined;
  // YouTube is where these go, so it comes ticked and the caption is its description.
  const forYouTube = source.kind === "listing_video" || !!wide;
  const [t, setT] = useState<TargetsAnswer | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [caption, setCaption] = useState(defaultCaption);
  const [each, setEach] = useState(false);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  // Listing videos: no YachtPics credit, for YachtWorld / YATCO. Off every time.
  const [clean, setClean] = useState(false);
  const [ytTitle, setYtTitle] = useState("");
  const [privacy, setPrivacy] = useState<YouTubePrivacy>("public");
  const [setLink, setSetLink] = useState(false);
  const [tagsText, setTagsText] = useState("");
  // The photo for YouTube's thumbnail; null = YouTube chooses.
  const [thumbId, setThumbId] = useState<string | null>(null);
  const [choosingThumb, setChoosingThumb] = useState(false);
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState(() => {
    const d = new Date(Date.now() + 24 * 3600 * 1000);
    d.setHours(9, 0, 0, 0);
    return localInputValue(d);
  });
  const [busy, setBusy] = useState("");
  const [uploadPct, setUploadPct] = useState(0);
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [rowErr, setRowErr] = useState<Record<string, string>>({});
  const { status, setStatus, refresh } = usePublishStatus(source.kind, sourceId, !!t?.open);
  const canShare = useCanShareFromPhone();

  // "Every photo: {YachtPics share link}?via=social" as the caption's last
  // line (Nov 1, src/lib/ypShare.ts) when the boat has a published slideshow
  // and the link is on. Admin-only route; anyone else gets nothing appended.
  // Reels only — a listing video's caption is its YouTube description.
  const shareListingId = wide?.unbranded ? undefined : source.kind === "listing_reel" ? source.id : source.kind === "reel_service_job" ? listingId : undefined;
  useEffect(() => {
    if (!shareListingId) return;
    let cancelled = false;
    fetch(`/api/admin/listings/${encodeURIComponent(shareListingId)}/yp-share`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { socialUrl?: string | null } | null) => {
        if (!cancelled && d?.socialUrl) setCaption((c) => withSlideshowLine(c, d.socialUrl));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [shareListingId]);

  // Where to publish.
  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const res = await fetch(`/api/publish/targets?kind=${encodeURIComponent(source.kind)}&id=${encodeURIComponent(sourceId)}${wide ? "&wide=1" : ""}`, { cache: "no-store" });
        const d = (await res.json().catch(() => ({}))) as TargetsAnswer;
        if (gone) return;
        if (!res.ok) { setT({ open: true, targets: [], youtube: null, canSchedule: false, error: d?.error ?? "Couldn't load where to publish." }); return; }
        setT(d);
        if (d.youtubeOnly) setPrivacy("unlisted");
        if (d.youtube) {
          setYtTitle(wide?.youtubeTitle || d.youtube.title);
          setSetLink(!d.youtube.listingHasLink);
          setTagsText(d.youtube.tags.join(", "));
          setThumbId(d.youtube.thumbnailPhotoId);
          if (source.kind === "listing_video" && d.youtube.description && !defaultCaption) setCaption(d.youtube.description);
        }
        // First ticks: a listing video or a wide render → the last YouTube channel used (or the
        // first); a reel → the reel's broker's own Page (else the first) on
        // Facebook and Instagram, as the old dialog did. YouTube for reels is
        // opt-in.
        const ok = d.targets.filter((x) => x.connectionId && !x.reason);
        const first: Record<string, boolean> = {};
        if (forYouTube || d.youtubeOnly) {
          const yts = ok.filter((x) => x.type === "youtube");
          const last = readLast();
          const pick = yts.filter((x) => x.connectionId === last)[0] ?? yts[0];
          if (pick) first[keyOf(pick)] = true;
        } else {
          const fbs = ok.filter((x) => x.type === "facebook");
          // The reel's broker's own Page (no broker given: the viewer's own), else the first.
          const pref = brokerId ? fbs.filter((x) => x.preferred)[0] : undefined;
          const own = fbs.filter((x) => x.scope === "yachtpics" || x.scope === "mine")[0];
          const page = pref ?? own ?? fbs[0];
          if (page) {
            first[keyOf(page)] = true;
            const ig = ok.filter((x) => x.type === "instagram" && x.connectionId === page.connectionId)[0];
            if (ig) first[keyOf(ig)] = true;
          }
        }
        setPicked(first);
      } catch {
        if (!gone) setT({ open: true, targets: [], youtube: null, canSchedule: false, error: "Couldn't reach the Portal. Check the connection and try again." });
      }
    })();
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.kind, sourceId, brokerId]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === "Escape" && !busy) onClose(); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  // ── Cover picker (listing reels) ───────────────────────────────────────────
  // baseTimes: where the eight samples sit (fixed); picks: each sample's time
  // after any fine-tuning; thumbs: their pictures (object URLs).
  const reelBlob = source.kind === "listing_reel" && !wide ? source.blob : null; // a wide video has no cover to pick
  const reelW = source.kind === "listing_reel" ? source.width : 0;
  const reelH = source.kind === "listing_reel" ? source.height : 0;
  const [coverState, setCoverState] = useState<"loading" | "ready" | "unsupported">("loading");
  const [baseTimes, setBaseTimes] = useState<number[]>([]);
  const [picks, setPicks] = useState<number[]>([]);
  const [thumbs, setThumbs] = useState<(string | null)[]>([]);
  const [sel, setSel] = useState(0);
  const [coverNote, setCoverNote] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // One seek at a time: frames are grabbed from a single hidden <video>.
  const grabChain = useRef<Promise<unknown>>(Promise.resolve());
  const thumbUrls = useRef<string[]>([]);
  const tuned = useRef(false);
  const thumbH = reelW > 0 ? Math.round((COVER_THUMB_W * reelH) / reelW) : 200;

  const grab = useCallback((tm: number, w: number, h: number, quality: number): Promise<Blob> => {
    const run = grabChain.current.catch(() => undefined).then(() => {
      const v = videoRef.current;
      if (!v) throw new Error("The reel isn't loaded.");
      return grabFrame(v, tm, w, h, quality);
    });
    grabChain.current = run;
    return run;
  }, []);

  const keepThumb = useCallback((blob: Blob): string => {
    const url = URL.createObjectURL(blob);
    thumbUrls.current.push(url);
    return url;
  }, []);

  // Load the rendered MP4 into a hidden <video> and pull the eight samples.
  useEffect(() => {
    if (!reelBlob) return;
    let cancelled = false;
    const url = URL.createObjectURL(reelBlob);
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.src = url;
    videoRef.current = v;
    void (async () => {
      try {
        if (v.readyState < 2) await onceEvent(v, "loadeddata", 15000);
        const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
        if (!dur) throw new Error("No duration.");
        const lo = Math.min(COVER_SKIP_START, dur / 4);
        const hi = Math.max(lo, dur - COVER_SKIP_END);
        const times = Array.from({ length: COVER_SAMPLES }, (_, i) => lo + ((hi - lo) * i) / (COVER_SAMPLES - 1));
        if (cancelled) return;
        setBaseTimes(times);
        setPicks(times);
        setThumbs(times.map(() => null));
        setSel(0);
        for (let i = 0; i < times.length; i++) {
          const b = await grab(times[i], COVER_THUMB_W, thumbH, 0.85);
          if (cancelled) return;
          const tu = keepThumb(b);
          setThumbs((prev) => { const next = prev.slice(); next[i] = tu; return next; });
        }
        if (!cancelled) setCoverState("ready");
      } catch {
        if (!cancelled) setCoverState("unsupported");
      }
    })();
    return () => {
      cancelled = true;
      videoRef.current = null;
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
    };
  }, [reelBlob, thumbH, grab, keepThumb]);

  // Thumbnails are freed when the dialog closes.
  useEffect(() => () => { thumbUrls.current.forEach((u) => URL.revokeObjectURL(u)); thumbUrls.current = []; }, []);

  // Fine-tuning: re-grab the selected sample's picture once the slider settles.
  const selTime = picks[sel];
  useEffect(() => {
    if (!tuned.current || coverState !== "ready" || selTime === undefined) return;
    const tm = setTimeout(() => {
      tuned.current = false;
      const atIdx = sel;
      grab(selTime, COVER_THUMB_W, thumbH, 0.85).then((b) => {
        const u = keepThumb(b);
        setThumbs((prev) => { const next = prev.slice(); next[atIdx] = u; return next; });
      }).catch(() => { /* the old picture stays; the time is still what gets used */ });
    }, 200);
    return () => clearTimeout(tm);
  }, [sel, selTime, coverState, grab, keepThumb, thumbH]);

  // The slider moves within half a gap either side of the chosen sample.
  const gap = baseTimes.length > 1 ? baseTimes[1] - baseTimes[0] : 1;
  const tuneMin = baseTimes.length ? Math.max(baseTimes[0], baseTimes[sel] - gap / 2) : 0;
  const tuneMax = baseTimes.length ? Math.min(baseTimes[baseTimes.length - 1], baseTimes[sel] + gap / 2) : 0;

  // ── what's ticked ──────────────────────────────────────────────────────────
  const targets = t?.targets ?? [];
  const chosen = targets.filter((x) => x.connectionId && !x.reason && picked[keyOf(x)]);
  const ytChosen = chosen.some((x) => x.type === "youtube");
  const metaChosen = chosen.some((x) => x.type !== "youtube");
  const captionMax = metaChosen ? PUBLISH_CAPTION_MAX : YOUTUBE_DESCRIPTION_MAX;
  // Per-channel captions only count while they're on screen (two or more ticked).
  const perChannel = each && chosen.length > 1;
  const captionOf = (x: PublishTarget) => (perChannel && captions[keyOf(x)] !== undefined ? captions[keyOf(x)] : caption);
  const tooLong = chosen.some((x) => captionOf(x).length > (x.type === "youtube" ? YOUTUBE_DESCRIPTION_MAX : PUBLISH_CAPTION_MAX));
  const thumbPhoto = t?.youtube?.photos.filter((p) => p.id === thumbId)[0] ?? null;
  const scheduleBlocked = when === "later" && ytChosen;

  function toggle(x: PublishTarget, on: boolean) {
    setPicked((p) => ({ ...p, [keyOf(x)]: on }));
    if (on && each && captions[keyOf(x)] === undefined) setCaptions((c) => ({ ...c, [keyOf(x)]: caption }));
  }

  function toggleEach(on: boolean) {
    setEach(on);
    if (on) {
      const next: Record<string, string> = { ...captions };
      chosen.forEach((x) => { if (next[keyOf(x)] === undefined) next[keyOf(x)] = caption; });
      setCaptions(next);
    }
  }

  function toggleClean(on: boolean) {
    const draft = t?.youtube?.description ?? "";
    setClean(on);
    setCaption((c) => descriptionForTick(c, on, draft));
    setCaptions((all) => {
      const next: Record<string, string> = {};
      Object.keys(all).forEach((k) => { next[k] = descriptionForTick(all[k], on, draft); });
      return next;
    });
  }

  /**
   * Listing reels: put the MP4 (and the chosen cover) in the private bucket
   * first — the browser holds the only copy — and return what the server
   * needs. Only Facebook / Instagram use the cover.
   */
  async function reelPayload(withCover: boolean): Promise<Record<string, unknown> | undefined> {
    if (source.kind !== "listing_reel") return undefined;
    setBusy("upload"); setUploadPct(0);
    const videoPath = await source.upload(setUploadPct);
    let coverPath: string | undefined;
    setCoverNote(null);
    if (withCover && coverState === "ready" && selTime !== undefined) {
      setBusy("cover");
      try {
        let jpeg = await grab(selTime, source.width, source.height, 0.9);
        if (jpeg.size > COVER_MAX_BYTES) jpeg = await grab(selTime, source.width, source.height, 0.75);
        if (jpeg.size > COVER_MAX_BYTES) throw new Error("the frame is over 10 MB");
        coverPath = await source.uploadCover(jpeg, selTime, () => {});
      } catch (e) {
        setCoverNote(`Couldn’t use the chosen cover (${e instanceof Error ? e.message : "unknown error"}) — posting with Facebook’s own pick.`);
      }
    } else if (withCover && coverState === "loading") {
      setCoverNote("The cover frames weren’t ready yet — posting with Facebook’s own pick.");
    }
    return {
      videoPath, coverPath, durationSec: source.durationSec, width: source.width, height: source.height,
      creditBrokerId: source.creditBrokerId ?? null,
    };
  }

  async function send(list: PublishTarget[], opts: { scheduled: boolean }) {
    const withMeta = list.some((x) => x.type !== "youtube");
    const reel = await reelPayload(withMeta);
    // Ticked: also whatever was typed after the tick.
    const words = (s: string) => (clean ? cleanYouTubeDescription(s) : s);
    setBusy("post");
    const res = await fetch("/api/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: { kind: source.kind, id: sourceId },
        caption: words(caption),
        targets: list.map((x) => ({ type: x.type, connectionId: x.connectionId, caption: perChannel ? words(captionOf(x)) : undefined })),
        youtube: list.some((x) => x.type === "youtube") ? { title: ytTitle, privacy, setListingLink: setLink, tags: parseTags(tagsText).tags, thumbnailPhotoId: thumbId } : undefined,
        reel,
        scheduledFor: opts.scheduled ? new Date(at).toISOString() : undefined,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d?.error ?? `Failed (${res.status}).`);
    if (Array.isArray(d.status)) setStatus(d.status as PublishStatus[]);
    announce(source.kind, sourceId);
    return (d.results ?? []) as { type: ChannelType; connectionId: string; ok: boolean; error?: string; note?: string }[];
  }

  async function submit() {
    if (chosen.length === 0) { setMsg({ type: "error", text: "Tick at least one place to publish." }); return; }
    if (when === "later" && isNaN(new Date(at).getTime())) { setMsg({ type: "error", text: "Pick a date and time." }); return; }
    setMsg(null); setRowErr({});
    try {
      const results = await send(chosen, { scheduled: when === "later" });
      const failed = results.filter((r) => !r.ok);
      const errs: Record<string, string> = {};
      failed.forEach((r) => { errs[keyOf(r)] = r.error ?? "Didn't post."; });
      setRowErr(errs);
      const yt = results.filter((r) => r.ok && r.type === "youtube").map((r) => r.connectionId);
      if (yt.length) writeLast(yt[0]);
      if (failed.length === results.length) setMsg({ type: "error", text: failed.length === 1 ? failed[0].error ?? "Didn't post." : "Nothing was published. The reason is next to each channel below." });
      else if (failed.length) setMsg({ type: "error", text: "Some channels didn't take it. The reason is next to each one below." });
      else if (when === "later") setMsg({ type: "success", text: "Scheduled." });
      else {
        const note = results.map((r) => r.note).filter(Boolean)[0];
        setMsg({ type: "success", text: `On its way. Each channel's status is below; you can close this and it carries on.${note ? ` ${note}` : ""}` });
      }
    } catch (e) {
      setMsg({ type: "error", text: e instanceof Error ? e.message : "Something went wrong." });
    } finally { setBusy(""); }
  }

  /** Try again for one channel only (its caption as it is now). */
  async function retry(s: PublishStatus) {
    const x = targets.filter((y) => y.type === s.type && y.connectionId === s.connectionId && !y.reason)[0];
    if (!x) { setMsg({ type: "error", text: "That channel can't be used right now." }); return; }
    setMsg(null);
    try {
      const r = await send([x], { scheduled: false });
      if (r[0] && !r[0].ok) setRowErr((e) => ({ ...e, [keyOf(x)]: r[0].error ?? "Didn't post." }));
    } catch (e) {
      setMsg({ type: "error", text: e instanceof Error ? e.message : "Something went wrong." });
    } finally { setBusy(""); }
  }

  async function cancelScheduled(s: PublishStatus) {
    if (!s.postId) return;
    if (!window.confirm(`Cancel the scheduled ${CHANNEL_LABEL[s.type]} post?`)) return;
    setBusy(`cancel:${s.postId}`); setMsg(null);
    try {
      const res = await fetch("/api/social/posts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel", id: s.postId }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error ?? "Couldn’t cancel.");
      await refresh();
      announce(source.kind, sourceId);
    } catch (e) {
      setMsg({ type: "error", text: e instanceof Error ? e.message : "Couldn’t cancel." });
    } finally { setBusy(""); }
  }

  // Share from my phone: the finished file, straight to the phone's share menu.
  const shareFile = getShareFile ?? (source.kind === "listing_reel"
    ? async () => new File([source.blob], "reel.mp4", { type: "video/mp4" })
    : source.kind === "reel_service_job"
      ? async () => {
          const r = await fetch(`/api/reel-service/jobs/${encodeURIComponent(sourceId)}/url`, { cache: "no-store" });
          const d = await r.json().catch(() => ({}));
          if (!r.ok || !d?.url) throw new Error(d?.error ?? "Couldn't get the reel.");
          return fetchVideoFile(d.url as string, (d.filename as string) || "reel.mp4");
        }
      : undefined);

  const box = "w-full border border-hairline-strong rounded-ctl px-3 py-2 text-sm text-ink-900 focus:outline-none focus:ring-2 focus:ring-accent-500";
  const groups: { type: ChannelType; heading: string }[] = [
    { type: "youtube", heading: "YouTube" },
    { type: "facebook", heading: "Facebook Page" },
    { type: "instagram", heading: "Instagram" },
  ];
  const posting = busy === "post" || busy === "upload" || busy === "cover";

  return (
    <div className="fixed inset-0 z-50 bg-ink-950/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Publish"
      onClick={() => { if (!busy) onClose(); }}>
      <div className="bg-white rounded-card p-6 max-w-lg w-full shadow-elev-3 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-h2 text-ink-900">{t?.broker ? "Publish to YouTube" : "Publish"}</h3>
        <p className="text-xs text-ink-500 mt-0.5 mb-4">{title}</p>

        {msg && (
          <div className={`mb-4 px-3 py-2 rounded-ctl border text-sm ${msg.type === "success" ? "bg-success-50 border-success-200 text-success-700" : "bg-danger-50 border-danger-200 text-danger-600"}`}>{msg.text}</div>
        )}

        {/* Needs reconnect: impossible to miss, above everything else. */}
        {targets.filter((x) => x.needsReconnect).map((x) => (
          <div key={`re-${keyOf(x)}`} className="mb-3 px-3 py-2 rounded-ctl border border-danger-300 bg-danger-50 text-sm text-danger-700 flex items-center gap-3">
            <span className="flex-1">{x.reason}</span>
            {x.connectHref && <a href={x.connectHref} className="shrink-0 font-semibold underline">Connect again</a>}
          </div>
        ))}

        {t === null ? (
          <p className="text-sm text-ink-500">Loading&hellip;</p>
        ) : !t.open ? (
          <p className="text-sm text-ink-600">Publishing from the Portal isn&rsquo;t open yet.</p>
        ) : t.error ? (
          <p className="text-sm text-danger-700">{t.error}</p>
        ) : (
          <div className="space-y-4">
            <div>
              <p className="label-caps mb-1.5">Where to publish</p>
              {targets.length === 0 && <p className="text-sm text-ink-500">Nothing is connected yet.</p>}
              <div className="space-y-3">
                {groups.map((g) => {
                  const rows = targets.filter((x) => x.type === g.type);
                  if (!rows.length) return null;
                  return (
                    <div key={g.type}>
                      <p className="text-xs font-semibold text-ink-700 mb-1">{g.heading}</p>
                      <ul className="space-y-1">
                        {rows.map((x) => {
                          const usable = !!x.connectionId && !x.reason;
                          const err = rowErr[keyOf(x)];
                          return (
                            <li key={keyOf(x) + (x.reason ?? "")}>
                              <label className={`flex items-center gap-2.5 text-sm ${usable ? "text-ink-800" : x.needsReconnect ? "text-danger-700" : "text-ink-400"}`}>
                                <input type="checkbox" className="h-4 w-4 accent-accent-500" disabled={!usable || posting}
                                  checked={usable && !!picked[keyOf(x)]} onChange={(e) => toggle(x, e.target.checked)} />
                                {x.type === "facebook" && x.pageId && (
                                  // A Page's public picture (no token).
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={pagePicture(x.pageId)} alt="" className="h-6 w-6 rounded-full bg-ink-100 object-cover shrink-0" />
                                )}
                                <span className="truncate">{x.label}</span>
                                <span className="shrink-0 text-[11px] font-semibold px-1.5 py-0.5 rounded-full bg-ink-100 text-ink-600">
                                  {x.scope === "broker" && x.ownerName ? x.ownerName : SCOPE_LABEL[x.scope]}
                                </span>
                                {x.needsReconnect && x.connectHref && (
                                  <a href={x.connectHref} className="ml-auto shrink-0 text-xs font-semibold text-danger-700 hover:underline">Connect again</a>
                                )}
                              </label>
                              {x.reason && !x.needsReconnect && (
                                <p className="text-xs text-ink-500 ml-[26px]">
                                  {x.reason}{" "}
                                  {x.connectHref && <a href={x.connectHref} {...(t.broker ? { target: "_blank", rel: "noopener" } : {})} className="font-semibold text-accent-700 hover:underline">Connect</a>}
                                </p>
                              )}
                              {err && <p className="text-xs text-danger-700 ml-[26px]">{err}</p>}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>

            {ytChosen && t.youtube && (
              <div className="space-y-2">
                <div>
                  <label className="label-caps mb-1.5 block" htmlFor="pub-yt-title">YouTube title</label>
                  <input id="pub-yt-title" value={ytTitle} maxLength={YOUTUBE_TITLE_MAX} onChange={(e) => setYtTitle(e.target.value)} className={box} />
                </div>
                {t.youtube.photos.length > 0 && (
                  <div>
                    <p className="label-caps mb-1.5">Thumbnail</p>
                    <div className="flex items-center gap-3">
                      <div className="w-40 shrink-0 aspect-video rounded-md overflow-hidden bg-ink-100 flex items-center justify-center">
                        {thumbPhoto ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={thumbPhoto.url} alt="The video's thumbnail" className="h-full w-full object-cover" />
                        ) : (
                          <span className="px-2 text-center text-xs text-ink-500">YouTube will choose a frame from the video.</span>
                        )}
                      </div>
                      <div className="flex flex-col items-start gap-1.5 text-sm">
                        <button type="button" disabled={posting} aria-expanded={choosingThumb} onClick={() => setChoosingThumb((o) => !o)}
                          className="font-semibold text-accent-700 hover:underline disabled:opacity-50">
                          {choosingThumb ? "Close photos" : thumbPhoto ? "Choose another photo" : "Choose a photo"}
                        </button>
                        {thumbPhoto && (
                          <button type="button" disabled={posting} onClick={() => { setThumbId(null); setChoosingThumb(false); }}
                            className="text-ink-600 hover:underline disabled:opacity-50">
                            Let YouTube choose
                          </button>
                        )}
                      </div>
                    </div>
                    {choosingThumb && (
                      <div className="mt-2 max-h-64 overflow-y-auto rounded-md border border-hairline p-1.5">
                        <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                          {t.youtube.photos.map((p, i) => (
                            <button key={p.id} type="button" disabled={posting} aria-label={`Photo ${i + 1}`} aria-pressed={p.id === thumbId}
                              onClick={() => { setThumbId(p.id); setChoosingThumb(false); }}
                              className={`aspect-video overflow-hidden rounded-sm bg-ink-100 ring-2 ${p.id === thumbId ? "ring-accent-500" : "ring-transparent"} focus-visible:outline-none focus-visible:ring-accent-500`}>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={p.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-4">
                  {(["public", "unlisted", "private"] as YouTubePrivacy[]).map((p) => (
                    <label key={p} className="flex items-center gap-1.5 text-sm text-ink-800">
                      <input type="radio" name="pub-privacy" checked={privacy === p} onChange={() => setPrivacy(p)} className="accent-accent-500" />
                      {p === "public" ? "Public" : p === "unlisted" ? "Unlisted" : "Private"}
                    </label>
                  ))}
                </div>
                {source.kind === "listing_video" && (
                  <label className="flex items-start gap-2 text-sm text-ink-800">
                    <input type="checkbox" className="mt-0.5 accent-accent-500" checked={setLink} onChange={(e) => setSetLink(e.target.checked)} />
                    {t.youtube.listingHasLink ? "Replace the listing’s YouTube link" : "Put the YouTube link on this listing"}
                  </label>
                )}
                {t.youtube.privateUntilAudit && <p className="text-xs text-ink-500">{YOUTUBE_PRIVATE_UNTIL_AUDIT_NOTE}</p>}
              </div>
            )}

            {isListingReel && metaChosen && (
              <div>
                <p className="label-caps mb-1.5">Cover</p>
                {coverState === "unsupported" ? (
                  <p className="text-xs text-ink-500">This browser can&rsquo;t read frames from the reel, so Facebook and Instagram will pick the cover.</p>
                ) : (
                  <>
                    <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" role="listbox" aria-label="Cover frame">
                      {(thumbs.length ? thumbs : Array.from({ length: COVER_SAMPLES }, () => null)).map((tb, i) => (
                        <button key={i} type="button" role="option" aria-selected={i === sel} disabled={!!busy || !tb}
                          onClick={() => setSel(i)}
                          className={`shrink-0 w-14 aspect-[9/16] rounded-md overflow-hidden bg-ink-100 ring-2 ring-offset-1 ${i === sel ? "ring-accent-500" : "ring-transparent"} ${tb ? "" : "animate-pulse"}`}>
                          {tb && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={tb} alt={`Frame at ${(picks[i] ?? 0).toFixed(1)} s`} className="h-full w-full object-cover" />
                          )}
                        </button>
                      ))}
                    </div>
                    {coverState === "ready" && selTime !== undefined && (
                      <div className="flex items-center gap-3 mt-2">
                        <input type="range" min={tuneMin} max={tuneMax} step={0.04} value={selTime} disabled={!!busy}
                          onChange={(e) => {
                            const tm = Number(e.target.value);
                            tuned.current = true;
                            setPicks((prev) => { const next = prev.slice(); next[sel] = tm; return next; });
                          }}
                          className="flex-1 accent-accent-500" aria-label="Fine-tune the cover frame" />
                        <span className="text-xs text-ink-500 tabular-nums w-12 text-right">{selTime.toFixed(1)} s</span>
                      </div>
                    )}
                    <p className="text-xs text-ink-400 mt-1">The picture Facebook and Instagram show before anyone taps the reel.</p>
                  </>
                )}
                {coverNote && <p className="text-xs text-warn-800 mt-1">{coverNote}</p>}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <p className="label-caps">{forYouTube || t.youtubeOnly ? "Description" : "Caption"}</p>
                {chosen.length > 1 && (
                  <label className="flex items-center gap-1.5 text-xs text-ink-600">
                    <input type="checkbox" className="h-3.5 w-3.5 accent-accent-500" checked={each} onChange={(e) => toggleEach(e.target.checked)} />
                    Different caption for each
                  </label>
                )}
              </div>
              <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={5} className={box + " resize-y"} />
              <p className={`text-xs mt-1 ${caption.length > captionMax ? "text-danger-700" : "text-ink-400"}`}>{caption.length} / {captionMax}</p>
              {source.kind === "listing_video" && (
                <label className="mt-2 flex items-start gap-2 text-sm text-ink-800">
                  <input type="checkbox" className="mt-0.5 accent-accent-500" checked={clean} disabled={posting} onChange={(e) => toggleClean(e.target.checked)} />
                  <span>{CLEAN_DESCRIPTION_LABEL}<span className="block text-xs text-ink-500">{CLEAN_DESCRIPTION_HELP}</span></span>
                </label>
              )}
              {perChannel && (
                <div className="space-y-3 mt-2">
                  {chosen.map((x) => {
                    const k = keyOf(x);
                    const v = captions[k] ?? caption;
                    const max = x.type === "youtube" ? YOUTUBE_DESCRIPTION_MAX : PUBLISH_CAPTION_MAX;
                    return (
                      <div key={k}>
                        <p className="text-xs font-semibold text-ink-700 mb-1">{CHANNEL_LABEL[x.type]} &middot; {x.label}</p>
                        <textarea value={v} onChange={(e) => setCaptions((c) => ({ ...c, [k]: e.target.value }))} rows={3} className={box + " resize-y"} />
                        <p className={`text-xs mt-0.5 ${v.length > max ? "text-danger-700" : "text-ink-400"}`}>{v.length} / {max}</p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {ytChosen && t.youtube && (
              <div>
                <label className="label-caps mb-1.5 block" htmlFor="pub-yt-tags">Keywords</label>
                <textarea id="pub-yt-tags" value={tagsText} onChange={(e) => setTagsText(e.target.value)} rows={3} className={box + " resize-y"} />
                <p className="text-xs mt-1 text-ink-400">Separated by commas. They help people who misspell the name find the video.</p>
                {parseTags(tagsText).dropped && (
                  <p className="text-xs mt-1 text-warn-800" role="status">YouTube allows 500 characters of keywords; the last ones were left out.</p>
                )}
              </div>
            )}

            {t.canSchedule && (
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm text-ink-800">
                  <input type="radio" name="pub-when" checked={when === "now"} onChange={() => setWhen("now")} className="accent-accent-500" /> Publish now
                </label>
                <label className="flex items-center gap-2 text-sm text-ink-800 flex-wrap">
                  <input type="radio" name="pub-when" checked={when === "later"} onChange={() => setWhen("later")} className="accent-accent-500" /> Schedule for
                  <input type="datetime-local" value={at} onChange={(e) => { setAt(e.target.value); setWhen("later"); }}
                    className="border border-hairline-strong rounded-ctl px-2 py-1 text-sm" />
                </label>
                {when === "later" && (
                  <p className="text-xs text-ink-500">
                    Facebook publishes at exactly this time. Instagram has no scheduling, so it goes out at the portal&rsquo;s daily run (9am ET in summer, 8am in winter) on or after this time.
                  </p>
                )}
                {scheduleBlocked && <p className="text-xs text-warn-800">YouTube goes up right away. Untick YouTube to schedule, or choose Publish now.</p>}
              </div>
            )}

            <div className="flex gap-3 pt-1">
              <button onClick={onClose} disabled={posting}
                className="flex-1 bg-white border border-hairline-strong hover:bg-ink-50 disabled:opacity-50 text-ink-700 text-sm font-medium py-2.5 rounded-ctl">
                Close
              </button>
              <button onClick={() => void submit()} disabled={!!busy || chosen.length === 0 || tooLong || caption.length > captionMax || scheduleBlocked || (ytChosen && !ytTitle.trim())}
                className="flex-1 bg-accent-500 hover:bg-accent-400 disabled:opacity-50 text-ink-950 text-sm font-semibold py-2.5 rounded-ctl">
                {busy === "upload" ? `Uploading… ${uploadPct}%` : busy === "cover" ? "Preparing cover…" : busy === "post" ? (when === "now" ? "Publishing… (up to a minute)" : "Scheduling…") : when === "now" ? "Publish" : "Schedule"}
              </button>
            </div>
            {busy === "upload" && (
              <div className="h-1.5 bg-ink-100 rounded-full overflow-hidden" role="progressbar" aria-valuenow={uploadPct} aria-valuemin={0} aria-valuemax={100} aria-label="Uploading the reel">
                <div className="h-full bg-accent-500 transition-all" style={{ width: `${uploadPct}%` }} />
              </div>
            )}
            {/* Never for a broker: it names Facebook and Instagram, and a film without a plan may not be taken away. */}
            {shareFile && canShare && !t.broker && (
              <div className="flex flex-col items-start gap-1">
                <ShareFromPhone getFile={shareFile} caption={caption} variant="compact" />
                <p className="text-xs text-ink-500">{PERSONAL_PROFILE_LINE}</p>
              </div>
            )}
            {isListingReel && !busy && (
              <p className="text-xs text-ink-400">{wide ? "The video uploads to the portal\u2019s private storage first; YouTube fetches it from there." : <>The reel uploads to the portal&rsquo;s private storage first; YouTube, Facebook and Instagram fetch it from there.</>}</p>
            )}
          </div>
        )}

        {status && status.length > 0 && (
          <div className="mt-6 border-t border-hairline pt-4">
            <p className="label-caps mb-2">{isListingReel && !t?.broker ? "This listing’s reels" : "Where it’s published"}</p>
            <ul className="divide-y divide-hairline">
              {status.map((s) => (
                <li key={keyOf(s)} className="py-2 flex items-center gap-2 flex-wrap text-xs">
                  <span className="font-semibold text-ink-800">{s.type === "youtube" ? "YouTube" : CHANNEL_LABEL[s.type]}</span>
                  <span className="text-ink-500 truncate max-w-[10rem]">{s.label}</span>
                  <span className={`font-semibold px-2 py-0.5 rounded-full ${STATE_STYLE[s.state]}`}>{STATE_LABEL[s.state]}</span>
                  {s.state === "posting" && typeof s.pct === "number" && (
                    <span className="inline-block w-20 h-1.5 bg-ink-100 rounded-full overflow-hidden align-middle">
                      <span className="block h-full bg-accent-500" style={{ width: `${s.pct}%` }} />
                    </span>
                  )}
                  {s.state === "posted" && s.link && (
                    <>
                      <a href={s.link} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-700 hover:underline">Open</a>
                      <CopyLink url={s.link} />
                    </>
                  )}
                  {s.scheduledFor && s.postId && (
                    <button onClick={() => void cancelScheduled(s)} disabled={!!busy} className="ml-auto text-danger-600 hover:text-danger-700 disabled:opacity-50">
                      {busy === `cancel:${s.postId}` ? "Cancelling…" : "Cancel"}
                    </button>
                  )}
                  {s.state === "failed" && (
                    <button onClick={() => void retry(s)} disabled={!!busy} className="ml-auto font-semibold text-accent-700 hover:underline disabled:opacity-50">Try again</button>
                  )}
                  {s.state === "needs_reconnect" && s.connectHref && (
                    <a href={s.connectHref} className="ml-auto font-semibold text-danger-700 hover:underline">Connect again</a>
                  )}
                  {s.note && <span className="w-full text-ink-500">{s.note}</span>}
                  {s.detail && (
                    <span className={`w-full ${s.state === "failed" || s.state === "needs_reconnect" ? "text-danger-700" : "text-ink-500"}`}>{s.detail}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
