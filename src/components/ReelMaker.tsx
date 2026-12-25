"use client";

import { copyTextNow } from "@/lib/copyTextNow";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { BILLING_PATH, PLAN_GATE_LINE, PLAN_GATE_LINK, type AssistantPlanCopy } from "@/lib/planValue";
import { Cormorant_Garamond } from "next/font/google";
import { createClient } from "@/lib/supabase/client";
import { uploadListingVideo, uploadSocialCoverToPrivateBucket, uploadVideoToPrivateBucket } from "@/lib/uploadListingVideo";
import QRCode from "qrcode";
import {
  ease,
  fillTrackedCentered,
  fillTrackedLeft,
  loadBitmap,
  wrapTracked,
  wrapSegments,
} from "@/lib/canvasText";
import {
  REEL_STYLES, STYLE_ORDER, isMarquee, isReelOnly, isPhotoOnly, isExterior, roomLabel, applyBrand, dominantColor, rgba,
  type StyleKey, type BrandColors,
} from "@/lib/reelStyles";
import {
  LOGO_STACK_DEFAULTS, YP_LOGO_DARK, YP_LOGO_WHITE, drawLogoStackMiddle, logoStackBands, logoStackLine, logoStackPlate, plateIsLight, prepareLogo,
  type LogoStackOptions,
} from "@/lib/reelLogoStack";
import {
  BLUR_SCROLL_BG_CHOICES, BLUR_SCROLL_BLUR_PX, BLUR_SCROLL_DEFAULTS, backgroundCuts, blurScrollBackgrounds, buildBlurBackground, drawBlurScroll, layoutBlurScroll,
  type BlurScrollOptions, type ScrollLayout,
} from "@/lib/reelBlurScroll";
import {
  PORTAL_CREDIT, YACHTPICS_CARD, YACHTPICS_COLORS, YACHTPICS_PHONES,
  type BrokerCard, type YpPhone,
} from "@/lib/yachtpicsBrand";
import { reelPromoActive, reelPromoCountdown, reelPromoEndsOn } from "@/lib/reelPromo";
import { depthLooksOpenFor, msUntilDepthLooksOpenFor } from "@/lib/depthLooksRelease";
import { planStack, planSingles, planMarquee, planLogoStack, planBlurScroll, splitMarquee, addBookends, MARQUEE_HERO_MAX, MARQUEE_BOTTOM_XF, type MarqueeMove, rowState, SWAP_DUR, whipEase, flashAlpha, type StackEvent, type PlacedPhoto, type Timeline } from "@/lib/reelStack";
import { BOOKEND_CLOSE_SEC, BOOKEND_OPEN_SEC, bookendLogoRect, type LogoBookends } from "@/lib/logoBookends";
import { drawTransition, type Transition } from "@/lib/reelTransitions";
import { drawReelEndCard } from "@/lib/reelEndCard";
import RetryImg from "@/components/RetryImg";
import ReelClipTrimmer from "@/components/ReelClipTrimmer";
import PublishDialog, { PublishSummary } from "@/components/PublishDialog";
import { SHOWCASE_LOOKS, showcaseBoatForListing, type ShowcaseLook } from "@/content/showcase";
import { isFinishedMood } from "@/lib/finishedTracks";
import { allowedMusicChoice, composeReelMusic, isMusicChoice, moodForLook, musicCanCompose, nextMusicSeed, resolveMood, seedFromString, musicChoicesFor, MUSIC_BLURB, MUSIC_LABEL, MUSIC_SAMPLE_RATE, type ComposeOptions, type MusicChoice, type MusicMood } from "@/lib/reelMusic";
import {
  CLIP_MAX, CLIP_MAX_PHONE, CLIP_ID_PREFIX, isClipId, detectPhone, openClipReader, createClipInputPool,
  type ClipSource, type ClipLength, type ClipReader,
} from "@/lib/reelClips";
// Type only: the engine itself is loaded with a dynamic import inside
// render(), and only when a Walkthrough render starts.
import type { DepthMotion } from "@/lib/depthMotion";
import { fitSelectionToCap, liveMemory, type TrimMemory } from "@/lib/reelSelection";
import { chosenAreOurs, notOursNote, type MediaCredit } from "@/lib/photoCredit";

export type { ClipSource, ClipLength } from "@/lib/reelClips";

/**
 * A depth frame slower than this means software WebGL: use the flat zoom.
 * Software WebGL takes ~1s for one frame of the ray-marched shader (measured
 * headless, Oct 2), so it trips this by a wide margin; a real GPU does the
 * same frame in milliseconds. 120ms also caps what a slow-but-real GPU can
 * add to a 45-second reel (~1,350 frames) at under three minutes.
 */
const DEPTH_FRAME_BUDGET_MS = 120;

/**
 * The Reel Maker
 * --------------
 * The renderer behind both the Listing Reel (/dashboard/listings/[id]/reel)
 * and the admin Reel Studio (/admin/reel-studio). It is handed a ReelSource —
 * a boat, a list of photographs that can each produce a bitmap, and a broker
 * card — and knows nothing about where any of it came from.
 *
 * One tap turns those photographs — on a listing, already in walk-through
 * order with the broker's cover shot first — into a finished video:
 *
 *   • Reel  — 1080×1920 (9:16) for Instagram Reels / Stories / Facebook.
 *   • Film  — 1920×1080 (16:9) for Send to Client and the slideshow page.
 *
 * The whole thing renders in the broker's browser: frames are painted to a
 * canvas and encoded with WebCodecs (via mediabunny) straight to an MP4. No
 * server, no render service, no per-video cost. Reels are silent by default —
 * Instagram lets the broker add trending audio at post time, which also gets
 * the post more reach. Music (Oct 6) is the other option: original YachtPics
 * music composed in the browser for this reel and timed to its cuts
 * (src/lib/reelMusic.ts), baked into the MP4 as an AAC track — owned by us,
 * so it can be posted anywhere without a copyright claim.
 */

const serif = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "600"],
  // The Editorial lead-in is set in italic. Without the italic face loaded, the
  // browser fakes one by slanting the roman — visibly wrong at 44px.
  style: ["normal", "italic"],
  display: "swap",
});

type Format = "reel" | "film";
export type Fit = "fill" | "whole";
export type Length = "short" | "full" | "long";

const SPEC: Record<Format, {
  w: number; h: number; label: string; hint: string;
  maxPhotos: number; hold: number; fade: number; titleHold: number; endHold: number; defaultFit: Fit;
}> = {
  // The reel's hold and photo cap are never read from here: the Length choice
  // below sets the cap, and the hold is worked out from its time budget and
  // the number of photos chosen. What's here is everything else the reel
  // shares between lengths — the frame, the fade, the title and end holds.
  //
  // The reel shows the WHOLE photograph by default. Most of what we shoot is
  // horizontal, and a horizontal frame cropped to 9:16 loses roughly two-thirds
  // of itself — the sheer line, the beam, the water either side of the boat.
  // We are in the business of delivering the media, so the default delivers all
  // of it; the crop is there for anyone who wants it.
  reel: {
    w: 1080, h: 1920, label: "Reel (9:16)", hint: "Instagram Reels, Stories, Facebook",
    maxPhotos: 10, hold: 1.7, fade: 0.55, titleHold: 4.2, endHold: 3.0, defaultFit: "whole",
  },
  // The film is a different job — it goes to one buyer who already asked, not to
  // a feed, so it can breathe. Nothing distributes it, so it is free to run over
  // a minute: 24 photographs at a 2.6s hold is roughly seventy-two seconds.
  film: {
    w: 1920, h: 1080, label: "Film (16:9)", hint: "Send to Client, slideshow, YouTube",
    maxPhotos: 24, hold: 2.6, fade: 0.6, titleHold: 5.0, endHold: 3.0, defaultFit: "whole",
  },
};

/**
 * How long a reel runs.
 *
 * Instagram's own 2026 numbers (Socialinsider, 140,000 reels) put the highest
 * reach squarely in the 30–60 second band — long enough for the feed to read
 * the post as worth distributing, short enough to be finished. So Full is the
 * default.
 *
 * A reel is budgeted by TIME, not by hold. Each length has a running time it
 * aims for; the title and end card take their fixed share of it, and what's
 * left is divided between the photographs chosen. Up to a point the hold
 * simply stays at its ceiling — Full with eighteen photos or fewer holds 1.9s,
 * exactly as it always has, and lands at about forty seconds. Past that, each
 * photo added tightens the hold instead of lengthening the reel, down to a
 * floor of 1.25s, below which the brochure looks feel rushed. The cap is
 * where that floor is reached: anyone who needs more photographs than the cap
 * should make a second reel rather than a longer or a faster one.
 *
 * `target` is the time budget, in seconds (title and end card included). It
 * reads a little over the chip's round number because the title photo holds
 * for the title, not for a photo beat — so a reel lands at about `target`
 * less one hold. `holdMax` is the length's own ceiling: Short keeps its old,
 * slightly quicker 1.7s so a ten-photo teaser feels as it always did.
 *
 *   Short — about 20s, up to 12 photos (1.7s at ten, 1.45s at twelve)
 *   Full  — about 40s, up to 27 photos (1.9s to eighteen, ~1.27s at 27)
 *   Long  — about 55s, up to 40 photos (1.9s to twenty-six, 1.25s at 40)
 *
 * Only the reel offers the choice; the film's single timing is unchanged.
 */
const LENGTH: Record<Length, { target: number; maxPhotos: number; holdMax: number }> = {
  short: { target: 24.6, maxPhotos: 12, holdMax: 1.7 },
  full: { target: 41.5, maxPhotos: 27, holdMax: 1.9 },
  long: { target: 57, maxPhotos: 40, holdMax: 1.9 },
};

/** Today's Full hold — the ceiling, so a reel of eighteen feels unchanged. */
const HOLD_MAX = 1.9;
/** Below this the brochure looks feel rushed. */
const HOLD_MIN = 1.25;

/**
 * The per-photo hold for a reel of `n` photographs at this length: the time
 * budget left after the title and end card, shared between the photos, held
 * between the floor and the length's ceiling.
 */
function reelHold(length: Length, n: number, clipSeconds = 0) {
  const L = LENGTH[length];
  // Video clips play for their own length, so they come out of the budget
  // first and the photographs share what is left.
  const budget = L.target - SPEC.reel.titleHold - SPEC.reel.endHold - clipSeconds;
  return Math.min(Math.min(L.holdMax, HOLD_MAX), Math.max(HOLD_MIN, budget / Math.max(1, n)));
}

const DEFAULT_LENGTH: Length = "full";

/** The photo cap actually in force: the length's on a reel, the film's own. */
function capFor(format: Format, length: Length) {
  return format === "reel" ? LENGTH[length].maxPhotos : SPEC.film.maxPhotos;
}

const FPS = 30;

/** A punch look cuts hard — a whisker of overlap so it never flashes black. */
/**
 * Stack Underway's main band: the middle of Stack's three (0 top, 2 bottom) —
 * the centre of the frame, where the eye lands. Only this band (and the
 * full-frame photographs) moves in depth; the other two keep Stack's push.
 */
const STACK_MAIN_ROW = 1;

function fadeFor(fmt: Format, key: StyleKey) {
  return REEL_STYLES[key].cut === "punch" ? 0.08 : SPEC[fmt].fade;
}

// Palette now lives with each look in @/lib/reelStyles — a 2D context can't
// read Tailwind, and the six styles need genuinely different grounds.

export type ListingData = {
  vessel_name: string | null; year: number | null; make: string | null; model: string | null;
  vessel_type: string | null; length_ft: number | null; location: string | null; asking_price: number | null;
  staterooms: number | null; broker_id: string; hero_photo_id: string | null; photo_order_manual: boolean | null;
  /**
   * Studio only. "free" = not a boat: draw `vessel_name` as the headline and
   * the optional `subtitle` / `detail` lines beneath it; skip every vessel
   * field. Absent (the listing) or "vessel" is the path this renderer has
   * always taken, unchanged.
   */
  subject?: "vessel" | "free";
  subtitle?: string | null;
  detail?: string | null;
};

// The YachtPics card, palette and numbers now live in @/lib/yachtpicsBrand, so
// the Social Post page signs a graphic from exactly the same source.

function safeName(s: string | null | undefined) {
  return (s ?? "listing").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "listing";
}

function fmtPrice(n: number | null) {
  return n ? `$${Number(n).toLocaleString("en-US")}` : null;
}

/** Facebook and Instagram take API-published Reels of 3–90 seconds, 9:16. */
const SOCIAL_MIN_SEC = 3;
const SOCIAL_MAX_SEC = 90;

/**
 * The draft caption for posting a listing reel (admin): only what the listing
 * and the broker's card say — name, year / make / model / length, where she
 * lies, who presents her — and a quiet sign-off. Editable in the dialog.
 * PublishDialog then appends "Every photo: {YachtPics share link}?via=social"
 * when the boat has a published slideshow (Nov 1, src/lib/ypShare.ts).
 */
function socialCaption(listing: ListingData, broker: BrokerCard | null): string {
  const lines: string[] = [];
  if (listing.vessel_name) lines.push(listing.vessel_name);
  const len = listing.length_ft ? `${Math.round(Number(listing.length_ft) * 10) / 10}′` : "";
  const spec = [listing.year, listing.make, listing.model].filter(Boolean).join(" ");
  const specLine = [spec, len].filter(Boolean).join(" · ");
  if (specLine) lines.push(specLine);
  if (listing.location) lines.push(listing.location);
  if (broker?.name) lines.push(`Presented by ${broker.name}${broker.brokerage ? `, ${broker.brokerage}` : ""}.`);
  return (lines.length ? lines.join("\n") + "\n\n" : "") + `${PORTAL_CREDIT}.`;
}


/**
 * One photograph offered to the reel.
 *
 * Where it comes from is the source's business — the listing signs a
 * transformed URL out of Supabase storage, the Studio decodes a file off the
 * phone — so all the renderer asks for is a thumbnail to show in the picker
 * and a bitmap sized for the frame when it comes to render.
 */
export type ReelPhoto = {
  id: string;
  /** For the picker's thumbnails. */
  previewUrl: string;
  /** Sized for the frame: the long edge the renderer wants, in pixels. */
  loadBitmap: (longEdge: number) => Promise<ImageBitmap>;
  category?: string | null;
  filename?: string | null;
  /**
   * Set only on a VIDEO CLIP the broker added to the reel — never on a
   * listing photograph, whose path is unchanged. The renderer opens the clip
   * with `open` and plays `lengthSec` seconds from `inSec`, muted; the
   * `loadBitmap` above is then only the fallback still if the clip can't be
   * read at render time. `videoId` (a listing video) or `fileKey` (a file off
   * the device in the Studio) says which video it was cut from.
   */
  clip?: {
    open: () => Promise<ClipSource>;
    durationSec?: number | null;
    videoId?: string;
    fileKey?: string;
    inSec: number;
    lengthSec: ClipLength;
    /** Reel Service only: seconds decoded past the clip's turn, so it keeps moving through its crossfade out. */
    tailSec?: number;
  };
};

/**
 * A video the source offers as a clip. The listing hands over its own videos
 * (display order, with posters); `open` signs a fresh link to the file.
 */
export type ReelVideo = {
  id: string;
  title: string;
  posterUrl: string | null;
  open: () => Promise<ClipSource>;
};

/**
 * Everything the reel needs, whoever assembled it.
 *
 * The listing page builds one out of Supabase; the admin Reel Studio builds
 * one out of a form and a file picker. The renderer below can't tell the
 * difference, which is the point — one set of looks, one end card, one encoder.
 */
export type ReelSource = {
  listing: ListingData;
  photos: ReelPhoto[];
  /** The broker's card for the end card. Null in the Studio until one is picked. */
  broker: BrokerCard | null;
  /** Null when there's no listing behind the reel — the Studio. */
  listingId: string | null;
  isAdmin: boolean;
  /**
   * The listing broker is a subscriber (paid plan, office plan or comped —
   * isDepthLooksSubscriber in @/lib/depthLooksRelease). Opens the depth looks
   * from DEPTH_LOOKS_SUBSCRIBER_OPEN_AT instead of DEPTH_LOOKS_OPEN_AT. Worked
   * out by the page before ReelMaker mounts. Left out: not a subscriber.
   */
  isSubscriber?: boolean;
  /**
   * Set when the viewer is the listing broker's assistant (Nov 11). Wherever a
   * no-plan prompt would link to Billing, the assistant sees this wording,
   * naming the broker, as plain text instead. Left out: the broker's own copy.
   */
  assistantGate?: AssistantPlanCopy | null;
  isOwner: boolean;
  locked: boolean;
  /** The broker's remembered colors, where the source has them. */
  brand?: BrandColors;
  /**
   * The broker the reel credits (Nov 1): the owner, or the co-broker / the
   * assisted broker it was made under — src/lib/reelCredit.ts. The end card,
   * caption and brand colors are theirs; records are filed under them.
   * Left out (the Studio): the listing's broker_id.
   */
  creditBrokerId?: string;
  /** Admins only: who the reel can credit (owner + co-brokers), for the Credit chip. */
  creditOptions?: { id: string; name: string; isOwner: boolean }[] | null;
  /** Admins only: switch who the reel credits (the page swaps the card and colors). */
  onCreditChange?: (brokerId: string) => void;
  /** Videos already on the listing — the display order a new one takes. */
  videoCount?: number;
  /**
   * Logo bookends (Nov 25, src/lib/logoBookends.ts): the credited broker's
   * opening / closing logo frames (their office's when it has them on).
   * Absent or null: none, exactly as before. Never used on a reel branded as
   * YachtPics.
   */
  bookends?: LogoBookends | null;
  /**
   * Whether the reel starts branded as YachtPics. The Studio sets it from its
   * own branding picker — ours by default, the broker's once one is chosen.
   * Left out (the listing), the admin chip starts off, exactly as before.
   */
  defaultYpBrand?: boolean;
  /**
   * A device budget. A phone has neither the memory nor the patience for
   * forty 2200px bitmaps, so the Studio lowers both the photo cap and the
   * size each photograph is decoded at. It can only ever lower them.
   */
  budget?: { maxPhotos: number; longEdgeScale: number; maxClips?: number };
  /**
   * Who uploaded the listing's media (admins only; src/lib/photoCredit.ts): a
   * reel branded as YachtPics says "Photographed by" only over our own photos.
   * Null = couldn't be read, so it doesn't. Left out (the Studio: files off
   * the admin's own device) = ours.
   */
  mediaCredit?: MediaCredit | null;
  /** The listing's videos, offered as clips. Absent or empty: no listing clips. */
  videos?: ReelVideo[];
  /** The Studio: offer "Add clip" from a video file on this device. */
  localClips?: boolean;
};

/**
 * Programmatic render — the admin Reel Service batch (Oct 4).
 *
 * With `auto` set, ReelMaker shows no controls: it starts from these settings
 * (look, length, framing, the play order — photo ids and clips cut from the
 * source's videos), renders once as soon as the browser's encoder is
 * confirmed, and hands the MP4 to `onAutoDone`. It never claims against the
 * included-reel allowance, never watermarks and files no reel_events rows.
 * Without `auto`, nothing below changes the interactive Reel Maker.
 */
export type ReelAutoItem = string | { videoId: string; inSec: number; lengthSec: ClipLength };
export type ReelAutoConfig = {
  styleKey: StyleKey;
  length: Length;
  fit: Fit;
  order: ReelAutoItem[];
  showPrice?: boolean;
  showLocation?: boolean;
  /**
   * Video-led reels: let the order open on a clip (the title is drawn over
   * it, exactly as over a title photo) instead of moving the first photo
   * ahead of it. The interactive Reel Maker always keeps a photo first.
   */
  videoFirst?: boolean;
  /** Video-led: every photo beat holds exactly this long (seconds). */
  photoHold?: number;
  /**
   * Video-led: joins into, out of and between clips become a smooth crossfade
   * of this length (seconds) — whatever the look would have dealt there.
   */
  clipJoin?: number;
  /**
   * Video-led: video clips fill the 9:16 frame (cropped, centred across and a
   * little above centre down) instead of following the Framing choice. Only on
   * full-bleed looks (scrim); Cinematic keeps its letterbox window. Photos
   * keep their own framing.
   */
  clipFill?: boolean;
  /**
   * Original music baked into the reel (Reel Service: on by default). Absent,
   * or mood "off": silent, exactly as before.
   */
  music?: { mood: MusicChoice; seed: number } | null;
};
export type ReelAutoProgress = { phase: "loading" | "depth" | "rendering"; pct: number };
export type { StyleKey as ReelStyleKey };

/**
 * No broker behind the reel — the Studio, before one is picked. Every line of
 * the end card is optional, so a blank card simply draws nothing.
 */
/** An id for one finished render — what the allowance counts. */
function newRenderId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch { /* insecure context — fall through */ }
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Where the broker's Music choice is remembered (this browser only). */
/** "Tell it what you want" / "Change it": the most the writer accepts (the server enforces it too). */
const COPY_DIRECTION_MAX = 300;
/** One-tap starts for "Tell it what you want": they fill the box (the broker can edit), never send. */
const COPY_DIRECTION_CHIPS: { label: string; text: string }[] = [
  { label: "Just listed", text: "This is a new listing. Say she has just come to market." },
  { label: "Price improvement", text: "She has had a price improvement. Say so, without stating a figure." },
  { label: "Boat show", text: "She will be on display at a boat show. I'll add which one: " },
  { label: "Credit the broker", text: "Credit the listing broker by name." },
];

const MUSIC_STORE_KEY = "yp.reel.music";

const BLANK_CARD: BrokerCard = { name: "", brokerage: null, phone: null, email: null, website: null, logoUrl: null };

export default function ReelMaker({
  source,
  pendingClipFiles,
  onPendingClipsConsumed,
  auto,
  onAutoProgress,
  onAutoDone,
  onAutoError,
}: {
  source: ReelSource;
  /** Render once from these settings, with no controls (see ReelAutoConfig). */
  auto?: ReelAutoConfig;
  onAutoProgress?: (p: ReelAutoProgress) => void;
  onAutoDone?: (r: { blob: Blob; seconds: number; clipNote: string; musicNote?: string }) => void;
  onAutoError?: (message: string) => void;
  /**
   * The Studio: video files picked with its "Add photos & videos" button,
   * waiting for the trimmer. Only read when `source.localClips` is on. Each is
   * opened in turn through the same path as "Add clip" — one trimmer at a
   * time; the next opens once the last is added or cancelled.
   */
  pendingClipFiles?: File[];
  /** Called with how many files were taken off the front of `pendingClipFiles`. */
  onPendingClipsConsumed?: (n: number) => void;
}) {
  const supabase = createClient();
  const { listing, photos, broker, listingId, isAdmin, isOwner, locked, budget } = source;
  const isSubscriber = source.isSubscriber === true;
  const assistantGate = source.assistantGate ?? null;
  /** Studio only: this reel is of something that isn't a boat. */
  const freeSubject = listing.subject === "free";
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [videoCount, setVideoCount] = useState(source.videoCount ?? 0);

  const [format, setFormat] = useState<Format>("reel");
  // Reels only — the film keeps its single timing.
  const [length, setLength] = useState<Length>(auto?.length ?? DEFAULT_LENGTH);
  const [fit, setFit] = useState<Fit>(auto?.fit ?? SPEC.reel.defaultFit);
  const [styleKey, setStyleKey] = useState<StyleKey>(auto?.styleKey ?? "editorial");
  // Logo stack and Blur scroll options (Nov 7). Admins set them in the
  // builder; everyone else (and the Reel Service batch) gets the defaults.
  const [logoStackOpts, setLogoStackOpts] = useState<LogoStackOptions>(LOGO_STACK_DEFAULTS);
  const [blurScrollOpts, setBlurScrollOpts] = useState<BlurScrollOptions>(BLUR_SCROLL_DEFAULTS);
  // The broker's own colors, remembered on their profile. Null = the look's.
  const [brand, setBrand] = useState<BrandColors>(source.brand ?? {});
  const [matching, setMatching] = useState(false);
  const [brandError, setBrandError] = useState("");
  // Admins only: brand the reel as YachtPics itself — our logo, our contact,
  // our colors, "Book a shoot" — so any boat we've photographed becomes our
  // own advertising. Brokers never see the switch.
  const [ypBrand, setYpBrand] = useState(source.defaultYpBrand ?? false);
  const [ypPhone, setYpPhone] = useState<YpPhone>("charlie");
  const brandSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // An ORDERED list, not a set: the order the broker taps is the order the
  // reel plays. The number on each thumbnail is its place in the film.
  // Auto mode: the clips the settings ask for, cut from the source's own
  // videos exactly as "Add to reel" would, and the order as given.
  const autoStart = useMemo(() => {
    if (!auto) return null;
    const items: ReelPhoto[] = [];
    const ids: string[] = [];
    const photoIds = photos.map((p) => p.id);
    auto.order.forEach((it, n) => {
      if (typeof it === "string") {
        if (photoIds.indexOf(it) >= 0 && ids.indexOf(it) < 0) ids.push(it);
        return;
      }
      const v = (source.videos ?? []).find((x) => x.id === it.videoId);
      if (!v) return;
      const id = `${CLIP_ID_PREFIX}${v.id}:auto${n}`;
      const previewUrl = v.posterUrl ?? "";
      items.push({
        id,
        previewUrl,
        filename: v.title,
        category: null,
        loadBitmap: () => loadBitmap(previewUrl),
        clip: { open: v.open, durationSec: null, videoId: v.id, inSec: it.inSec, lengthSec: it.lengthSec, tailSec: auto.clipJoin ?? 0 },
      });
      ids.push(id);
    });
    return { items, ids };
    // Read once, at mount: an auto render is a fresh ReelMaker per job.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [chosen, setChosen] = useState<string[]>(autoStart?.ids ?? []);
  /**
   * The selection as it was before the last automatic trim (a shorter Length,
   * or Film's smaller cap), so a longer Length brings it back. See
   * `src/lib/reelSelection.ts` for the rule; any hand change drops it.
   */
  const trimMemoryRef = useRef<TrimMemory | null>(null);
  /**
   * Video clips the broker has cut and added, as picker items (a ReelPhoto
   * with `clip` set). Their ids start "clip:" and sit in `chosen` alongside
   * the photo ids, so a clip takes its place in the order like a photograph.
   */
  const [clipItems, setClipItems] = useState<ReelPhoto[]>(autoStart?.items ?? []);
  /** The trimmer, when open: which video, how to read it, what to preview. */
  const [trim, setTrim] = useState<{ video: ReelVideo; source: ClipSource; previewSrc: string; objectUrl: boolean } | null>(null);
  const [trimOpening, setTrimOpening] = useState<string | null>(null);
  const [clipError, setClipError] = useState("");
  /** Set after a render in which a clip couldn't be read and played as a still. */
  const [clipNote, setClipNote] = useState("");
  const [phoneLike, setPhoneLike] = useState(false);
  const localClipRef = useRef<HTMLInputElement>(null);
  /** Set when queued videos had to be skipped (the clip cap, or a full selection). */
  const [queueNote, setQueueNote] = useState("");
  /** Scroll the trimmer into view when the queue (not a tap here) opened it. */
  const trimBoxRef = useRef<HTMLDivElement>(null);
  const scrollToTrimRef = useRef(false);
  const lastTakenRef = useRef<File | null>(null);
  /**
   * Marquee looks: the photos the broker has pinned to the top band, in the
   * order they were pinned (the oldest is the one a fifth pin replaces). Empty
   * means automatic. Kept across look changes, so Marquee <-> Marquee Still
   * keeps the choice; pruned when a photo leaves the selection.
   */
  const [topIds, setTopIds] = useState<string[]>([]);
  const [showPrice, setShowPrice] = useState(auto?.showPrice ?? true);
  const [showLocation, setShowLocation] = useState(auto?.showLocation ?? true);
  // Room captions — the broker's call, off until they turn it on.
  const [showLabels, setShowLabels] = useState(false);

  // Words for the reel, written from the frames actually chosen. The headline
  // goes on the opening frame; the caption is the broker's to copy and post.
  const [headline, setHeadline] = useState("");
  const [useHeadline, setUseHeadline] = useState(false);
  const [caption, setCaption] = useState("");
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [writing, setWriting] = useState(false);
  const [copyError, setCopyError] = useState("");
  // "Tell it what you want" (sent with a fresh write) and "Change it" (a
  // text-only revision of the caption as it stands). Nov 29 2026.
  const [direction, setDirection] = useState("");
  const [changeReq, setChangeReq] = useState("");
  const [revising, setRevising] = useState(false);
  const [copied, setCopied] = useState(false);

  // "Send to my phone": the reel goes to the bucket for a day, comes back as a
  // link, and the link becomes a QR code on screen + an email as backup.
  const [phone, setPhone] = useState<{ qr: string; url: string; emailedTo: string | null } | null>(null);
  const [sendingPhone, setSendingPhone] = useState(false);
  const [phonePct, setPhonePct] = useState(0);
  const [phoneError, setPhoneError] = useState("");

  const [supported, setSupported] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<"idle" | "loading" | "rendering" | "done" | "error">("idle");
  const [progress, setProgress] = useState(0);
  // Walkthrough: true while the depth of each photograph is being read
  // (still phase "loading" — the status line just says what it is doing).
  const [depthReading, setDepthReading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  // posterSec (Nov 25): where a still for the saved video should be taken —
  // past the opening logo frame when the reel has bookends. Absent: the default.
  const [result, setResult] = useState<{ url: string; blob: Blob; format: Format; seconds: number; duration?: number; renderId: string; music?: string | null; posterSec?: number } | null>(null);
  /**
   * Admin: "Publish" (the Publish panel) from the listing. Shown once the
   * panel is open and has somewhere usable to publish (a Facebook Page, or a
   * YouTube channel once reels can go there). The upload is
   * remembered per render, so posting the same reel again doesn't re-upload.
   */
  const [socialReady, setSocialReady] = useState(false);
  const [socialOpen, setSocialOpen] = useState(false);
  const socialUploadRef = useRef<{ renderId: string; path: string } | null>(null);
  // The chosen cover frame's upload, remembered per render AND time — posting
  // the same reel again with the same cover doesn't upload it twice.
  const socialCoverRef = useRef<{ key: string; path: string } | null>(null);
  // Admin: "Save to showcase" (the public /see page's reels).
  const [showcaseMenu, setShowcaseMenu] = useState(false);
  const [showcaseBusy, setShowcaseBusy] = useState<{ look: ShowcaseLook; pct: number } | null>(null);
  const [showcaseNote, setShowcaseNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { setShowcaseNote(null); setShowcaseMenu(false); }, [result?.renderId]);
  const [adding, setAdding] = useState(false);

  /**
   * The included-reel allowance (from Oct 1 2026 ET): two reels per listing
   * for a broker who isn't subscribed; unlimited for subscribers, admins and
   * during the open house. The server (/api/reels/claim) decides — this is
   * only what it last told us. Null until it answers, and stays null if it
   * can't: an unknown allowance never blocks anything.
   */
  const [allowance, setAllowance] = useState<{ unlimited: boolean; used: number; remaining: number | null } | null>(null);
  /** Renders the server has accepted as taken — taking one again is free. */
  const [claimedIds, setClaimedIds] = useState<Record<string, true>>({});
  /** Set when a share sheet was refused because the claim ate the tap's activation. */
  const [shareAgain, setShareAgain] = useState(false);
  /** Share from my phone put the caption on the clipboard. */
  const [shareCaptionCopied, setShareCaptionCopied] = useState(false);
  const usedUp = !!allowance && !allowance.unlimited && allowance.remaining === 0;
  const [added, setAdded] = useState(false);
  const cancelRef = useRef(false);

  // ── Music (Oct 6) ─────────────────────────────────────────────────────────
  // Off by default for a broker's own reel (they add a trending sound in
  // Instagram); the choice is remembered per browser. Auto mode takes it from
  // the job. The seed starts from the listing, so the same boat gets the same
  // track until "Try another".
  const [pickedMusic, setMusicChoice] = useState<MusicChoice>(() => (auto?.music && auto.music.mood !== "off" ? auto.music.mood : "off"));
  // Everything below reads the choice from here, so however it was picked or
  // remembered, a viewer never gets music that isn't theirs to use.
  const musicChoice = allowedMusicChoice(pickedMusic, isAdmin);
  const finishedTrack = isFinishedMood(musicChoice);
  const [musicSeed, setMusicSeed] = useState<number>(() => (auto?.music ? auto.music.seed >>> 0 : seedFromString(listingId ?? listing?.vessel_name ?? "yachtpics")));
  const [musicNote, setMusicNote] = useState("");
  const [previewing, setPreviewing] = useState<"" | "composing" | "playing">("");
  /**
   * Admin A/B (Oct 23): the music is played on sampled instruments ("studio")
   * unless this is ticked, which plays the original oscillator sound
   * ("classic") — for the preview and the render alike.
   */
  const [classicSound, setClassicSound] = useState(false);
  /** Instrument download progress (0–100) while it's worth showing; null otherwise. */
  const [musicLoading, setMusicLoading] = useState<number | null>(null);
  /**
   * The preview that's playing (or composing): its context, its source, and a
   * backstop timer that ends it even if the browser never fires `ended`.
   */
  const previewRef = useRef<{ ctx: AudioContext; src: AudioBufferSourceNode | null; timer?: number } | null>(null);
  const previewTokenRef = useRef(0);
  useEffect(() => {
    if (auto) return;
    try {
      const v = window.localStorage.getItem(MUSIC_STORE_KEY);
      if (isMusicChoice(v)) setMusicChoice(v);
    } catch { /* private window / blocked storage: stays Off */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * A source that carries colors of its own — the listing broker's, or those
   * of the broker picked in the Studio — hands them over when they change. The
   * listing's are set once, so this never fights the color pickers below.
   */
  useEffect(() => {
    if (source.brand) setBrand(source.brand);
  }, [source.brand]);

  /** A different credited broker (admin's Credit chip): the finished film is out of date. */
  useEffect(() => {
    setResult(null);
    setPhase("idle");
  }, [source.creditBrokerId]);

  /**
   * The Studio's branding picker owns the YachtPics switch while it is set; the
   * listing never passes one, so the chip there is the admin's alone.
   */
  useEffect(() => {
    if (source.defaultYpBrand === undefined) return;
    setYpBrand(source.defaultYpBrand);
    setResult(null);
    setPhase("idle");
  }, [source.defaultYpBrand]);

  /**
   * The opening selection: the source's own order, up to the cap. On a listing
   * this runs once, with the photos the loader handed over — cover first, then
   * the walk-through. In the Studio it runs again each time photos are added,
   * so a new one joins the end of the selection rather than sitting unused.
   */
  useEffect(() => {
    // Auto mode plays exactly the order it was given.
    if (auto) return;
    setChosen((prev) => {
      const ids = photos.map((p) => p.id);
      // Clips aren't in `photos`; they stay where the broker put them.
      const kept = prev.filter((x) => ids.includes(x) || isClipId(x));
      const room = Math.min(capFor(format, length), budget?.maxPhotos ?? Infinity);
      if (kept.length >= room) return kept.slice(0, room);
      const add = photos.filter((p) => !kept.includes(p.id)).slice(0, room - kept.length).map((p) => p.id);
      return [...kept, ...add];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos]);

  // the previous one when a new result replaces it, and on leaving the page —
  // otherwise "Make it again" a few times quietly eats a few hundred MB.
  useEffect(() => {
    const url = result?.url;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [result]);

  // Admin on a listing: is the Publish panel open, with somewhere to publish
  // (a connected Facebook Page, or a YouTube channel once reels can go there)?
  useEffect(() => {
    if (!isAdmin || !listingId || auto) return;
    let gone = false;
    void (async () => {
      try {
        const res = await fetch(`/api/publish/targets?kind=listing_reel&id=${encodeURIComponent(listingId)}`, { cache: "no-store" });
        const d = await res.json().catch(() => ({}));
        const usable = Array.isArray(d?.targets) && d.targets.some((t: { connectionId?: string; reason?: string; needsReconnect?: boolean }) => !!t.connectionId && (!t.reason || t.needsReconnect));
        if (!gone) setSocialReady(res.ok && !!d?.open && usable);
      } catch { /* no button — the rest of the page is unaffected */ }
    })();
    return () => { gone = true; };
  }, [isAdmin, listingId, auto]);

  // Can this browser encode H.264 at all? (Chrome, Edge, Safari 16.4+; Firefox 130+.)
  useEffect(() => {
    (async () => {
      try {
        const mb = await import("mediabunny");
        const codec = await mb.getFirstEncodableVideoCodec(["avc"], { width: 1080, height: 1920 });
        setSupported(!!codec);
      } catch {
        setSupported(false);
      }
    })();
  }, []);

  /**
   * The numbers actually in force. On a reel the Length choice supplies the
   * photo cap and the time budget, and the hold comes out of that budget and
   * the number of photographs chosen — so it re-derives on every tap, and the
   * timeline and the seconds readout below follow it. Everything else — the
   * frame size, the fade, the title and end holds — comes from the format.
   * The film is untouched.
   */
  // A phone gets fewer clips (each one holds a video decoder open during the
  // render). Measured after mount, like the Studio's photo budget.
  // A big-memory phone (Chrome reports deviceMemory 8, e.g. the Z Fold) gets the
  // full three, same as a computer — Charlie's call, Sept 23; lower it again if
  // renders start dying on the phone.
  useEffect(() => { const d = detectPhone(); setPhoneLike(d.mobile && d.mem < 8); }, []);
  const maxClips = Math.min(budget?.maxClips ?? CLIP_MAX, phoneLike ? CLIP_MAX_PHONE : CLIP_MAX);

  /**
   * Stack builds its bands out of still photographs, whipping them in and
   * swapping them on the beat; a clip in a band would be a postage stamp of
   * motion. So on Stack the clips are left out of the reel (kept in the
   * selection, and back the moment another look is picked).
   */
  // Logo stack and Blur scroll (Nov 7) are built from photographs too.
  const clipsBlocked = isPhotoOnly(styleKey) && format === "reel";

  /**
   * What actually plays, in order: the chosen photographs and clips. The title
   * sits on the first item, and a title needs a photograph under it — so if
   * the order starts with a clip, the first photograph is moved ahead of it.
   */
  const selectedPhotos = useMemo(() => {
    const byId = new Map<string, ReelPhoto>();
    photos.forEach((p) => byId.set(p.id, p));
    clipItems.forEach((c) => byId.set(c.id, c));
    const out = chosen
      .map((pid) => byId.get(pid))
      .filter((p): p is ReelPhoto => !!p && !(clipsBlocked && !!p.clip));
    if (out.length > 0 && out[0].clip && !auto?.videoFirst) {
      let k = -1;
      for (let i = 0; i < out.length; i++) if (!out[i].clip) { k = i; break; }
      if (k > 0) { const first = out.splice(k, 1)[0]; out.unshift(first); }
    }
    return out;
  }, [photos, clipItems, chosen, clipsBlocked, auto?.videoFirst]);

  const photoCount = useMemo(() => selectedPhotos.filter((p) => !p.clip).length, [selectedPhotos]);
  /** Everything in this reel is a YachtPics upload, so our own ad may say we photographed her. */
  const photographedByUs = source.mediaCredit === undefined || chosenAreOurs(
    source.mediaCredit,
    selectedPhotos.filter((p) => !p.clip).map((p) => p.id),
    selectedPhotos.map((p) => p.clip?.videoId).filter((v): v is string => !!v)
  );
  const clipSeconds = useMemo(
    () => selectedPhotos.reduce((a, p) => a + (p.clip ? p.clip.lengthSec : 0), 0),
    [selectedPhotos],
  );
  /** Clips in the selection, whether or not the current look plays them. */
  const chosenClipCount = chosen.filter(isClipId).length;

  const s = useMemo(
    () => (format === "reel"
      ? { ...SPEC.reel, maxPhotos: LENGTH[length].maxPhotos, hold: reelHold(length, photoCount, clipSeconds) }
      : SPEC.film),
    [format, length, photoCount, clipSeconds],
  );

  /**
   * The photo cap actually in force. The format and the length decide it; a
   * device budget — a phone in the Studio — can only bring it down.
   */
  const cap = useMemo(
    () => Math.min(capFor(format, length), budget?.maxPhotos ?? Infinity),
    [format, length, budget],
  );

  /**
   * Stack rearranges the frame itself — two and three photographs held at
   * once — and that composition only reads on a vertical reel. On the wide
   * film there is nothing to stack against: the name crowds the frame and the
   * photographs fall back to singles, which is Energy under another name. So
   * Stack isn't offered on film until it has a layout of its own.
   *
   * Marquee is the same story: three bands stacked down a 9:16 frame. On a
   * 16:9 film each band would be a sliver, so it's reels only too — and so
   * is Marquee Still, the same bands with the top one held.
   */
  /**
   * The depth looks (every look with `motion: "depth"` — Walkthrough and
   * Underway): admins always; subscribers from DEPTH_LOOKS_SUBSCRIBER_OPEN_AT
   * (Mon Oct 5, 9:00 AM ET); every broker from DEPTH_LOOKS_OPEN_AT (Fri
   * Oct 9, 9:00 AM ET). Read after mount, not during render, so the server's
   * picker and the browser's can't disagree if the page is rendered either
   * side of the instant; and a page left open over the viewer's instant
   * picks them up about a second after it rather than at the next reload.
   */
  const [depthLooksReleased, setDepthLooksReleased] = useState(false);
  useEffect(() => {
    const who = { isAdmin, isSubscriber };
    if (depthLooksOpenFor(who)) { setDepthLooksReleased(true); return; }
    setDepthLooksReleased(false);
    const ms = msUntilDepthLooksOpenFor(who);
    // setTimeout can't wait past ~24.8 days; a page open that long reloads anyway.
    if (ms > 2_147_000_000) return;
    const timer = setTimeout(() => setDepthLooksReleased(true), ms + 1000);
    return () => clearTimeout(timer);
  }, [isAdmin, isSubscriber]);
  const depthLooksAllowed = isAdmin || depthLooksReleased;
  /**
   * Whether this viewer may use a look at all: an `adminOnly` look (Stack
   * Underway) is admins only, always; a depth look follows the release above.
   */
  const lookAllowed = (k: StyleKey) => {
    const stl = REEL_STYLES[k];
    if (stl.adminOnly && !isAdmin) return false;
    if (stl.motion === "depth" && !depthLooksAllowed) return false;
    return true;
  };
  const looks = useMemo(
    () => (format === "reel" ? STYLE_ORDER : STYLE_ORDER.filter((k) => !isReelOnly(k)))
      .filter(lookAllowed),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [format, depthLooksAllowed, isAdmin],
  );
  // A look not offered to this viewer (a depth look before their release, an
  // admin-only look for a broker): a selection that somehow holds one goes
  // back to the house look.
  useEffect(() => {
    if (!lookAllowed(styleKey)) setStyleKey("editorial");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleKey, depthLooksAllowed, isAdmin]);

  // When the format changes, reset the fit and trim the selection to the cap.
  function chooseFormat(f: Format) {
    setFormat(f);
    // Stack is a reel look. Switching to film falls back to Energy — the
    // nearest thing in pace — rather than leaving a look that can't run.
    if (f === "film" && REEL_STYLES[styleKey].layout === "stack") setStyleKey("energy");
    // Marquee (and Marquee Still) is reel-only too; its nearest on a film is
    // the house look — serif, dissolves, the same unhurried pace.
    if (f === "film" && isMarquee(styleKey)) setStyleKey("editorial");
    // Logo stack and Blur scroll are reels only as well (Nov 7).
    if (f === "film" && (REEL_STYLES[styleKey].layout === "logo_stack" || REEL_STYLES[styleKey].layout === "blur_scroll")) setStyleKey("editorial");
    setFit(SPEC[f].defaultFit);
    setResult(null);
    setPhase("idle");
    const nextCap = Math.min(capFor(f, length), budget?.maxPhotos ?? Infinity);
    // Keep the broker's order, just fitted to the new format's cap — and if an
    // earlier automatic trim is still in force, fit the selection from before
    // it, so photos the app (not the broker) took out come back.
    const fitted = fitSelectionToCap(chosen, nextCap, trimMemoryRef.current);
    if (fitted.chosen.length) {
      trimMemoryRef.current = fitted.memory;
      setChosen(fitted.chosen);
    } else {
      trimMemoryRef.current = null;
      setChosen(photos.slice(0, nextCap).map((p) => p.id));
    }
  }

  // Switching length changes the cap, so a selection made for the long version
  // is trimmed — in the broker's own order — rather than silently over-filling.
  // That trim is remembered: going back to a longer length restores the photos
  // it took out (up to the new cap), unless the broker has changed the
  // selection by hand since — then their selection stands (reelSelection.ts).
  function chooseLength(next: Length) {
    setLength(next);
    setResult(null);
    setPhase("idle");
    const nextCap = Math.min(capFor(format, next), budget?.maxPhotos ?? Infinity);
    const fitted = fitSelectionToCap(chosen, nextCap, trimMemoryRef.current);
    trimMemoryRef.current = fitted.memory;
    setChosen(fitted.chosen);
  }

  // ── Video clips ─────────────────────────────────────────────────────────
  const busy = phase === "loading" || phase === "rendering";
  const clipsOffered = (source.videos?.length ?? 0) > 0 || !!source.localClips;
  const clipsFull = chosenClipCount >= maxClips;
  const selectionFull = chosen.length >= cap;

  /** Open the trimmer on one video: sign a fresh link (or wrap the file) first. */
  async function openTrimmer(v: ReelVideo) {
    if (trimOpening) return;
    setClipError("");
    closeTrimmer();
    setTrimOpening(v.id);
    try {
      const src = await v.open();
      const objectUrl = !("url" in src);
      const previewSrc = "url" in src ? src.url : URL.createObjectURL(src.blob);
      setTrim({ video: v, source: src, previewSrc, objectUrl });
    } catch (err) {
      setClipError(err instanceof Error ? err.message : "Couldn\u2019t open that video.");
    } finally {
      setTrimOpening(null);
    }
  }

  function closeTrimmer() {
    setTrim((prev) => {
      if (prev?.objectUrl) URL.revokeObjectURL(prev.previewSrc);
      return null;
    });
  }

  // An object URL left open when the page goes away is a leaked file handle.
  const trimRef = useRef(trim);
  trimRef.current = trim;
  useEffect(() => () => {
    const t = trimRef.current;
    if (t?.objectUrl) URL.revokeObjectURL(t.previewSrc);
  }, []);

  /** The trimmer said yes (and the probe passed): the clip joins the end of the order. */
  function addClip(v: ReelVideo, c: { inSec: number; lengthSec: ClipLength; durationSec: number | null; posterUrl: string | null }) {
    if (chosenClipCount >= maxClips || chosen.length >= cap) return;
    const id = `${CLIP_ID_PREFIX}${v.id}:${Date.now().toString(36)}`;
    const previewUrl = c.posterUrl ?? v.posterUrl ?? "";
    const item: ReelPhoto = {
      id,
      previewUrl,
      filename: v.title,
      category: null,
      // Only ever the fallback still, if the clip can't be read at render time.
      loadBitmap: () => loadBitmap(previewUrl),
      clip: {
        open: v.open,
        durationSec: c.durationSec,
        ...(source.localClips ? { fileKey: v.id } : { videoId: v.id }),
        inSec: c.inSec,
        lengthSec: c.lengthSec,
      },
    };
    setClipItems((prev) => [...prev, item]);
    trimMemoryRef.current = null;
    setChosen((prev) => (prev.length >= cap ? prev : [...prev, id]));
    closeTrimmer();
    setResult(null);
    setPhase("idle");
  }

  /** The Studio: one video file off this device, into the trimmer. */
  function openLocalFile(file: File) {
    const key = `${file.name}-${file.size}-${file.lastModified}`;
    void openTrimmer({ id: key, title: file.name, posterUrl: null, open: async () => ({ blob: file }) });
  }

  /** The Studio: a video file off this device. */
  function onLocalClipFile(list: FileList | null) {
    const file = list && list.length > 0 ? list[0] : null;
    if (localClipRef.current) localClipRef.current.value = "";
    if (!file) return;
    setQueueNote("");
    openLocalFile(file);
  }

  /**
   * The Studio's queue: videos picked up top with the photos. Whenever no
   * trimmer is open (or opening) and nothing is rendering, the next queued
   * file goes through exactly the "Add clip" path above. Past the clip cap —
   * or with the selection full — whatever is left is dropped, with a note.
   * On Stack the queue simply waits: the trimmer comes back with another look.
   */
  const pendingCount = source.localClips ? pendingClipFiles?.length ?? 0 : 0;
  useEffect(() => {
    if (pendingCount === 0 || !pendingClipFiles || !onPendingClipsConsumed) return;
    if (trim || trimOpening || busy || clipsBlocked) return;
    if (clipsFull || selectionFull) {
      setQueueNote(clipsFull
        ? `Only ${maxClips} clips per reel \u2014 the rest were skipped.`
        : "The selection is full \u2014 the rest of the videos were skipped.");
      onPendingClipsConsumed(pendingCount);
      return;
    }
    const next = pendingClipFiles[0];
    // Already taken (an effect re-run before the parent's list caught up).
    if (lastTakenRef.current === next) return;
    lastTakenRef.current = next;
    onPendingClipsConsumed(1);
    scrollToTrimRef.current = true;
    openLocalFile(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCount, pendingClipFiles, trim, trimOpening, busy, clipsBlocked, clipsFull, selectionFull, maxClips]);

  useEffect(() => {
    if (!trim || !scrollToTrimRef.current) return;
    scrollToTrimRef.current = false;
    trimBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [trim]);

  function togglePhoto(pid: string) {
    // A hand change: this is now the broker's selection (no restore later).
    trimMemoryRef.current = null;
    setChosen((prev) => {
      // Tap to add at the end; tap again to remove and let the rest close up.
      if (prev.includes(pid)) return prev.filter((x) => x !== pid);
      if (prev.length >= cap) return prev;
      return [...prev, pid];
    });
    setResult(null);
    setPhase("idle");
  }

  // A clip out of the selection (Clear, a tap) is gone — cut it again to bring
  // it back. One left out only by an automatic length/format trim is kept
  // while that trim can still be undone, so a longer length restores it.
  useEffect(() => {
    const held = liveMemory(chosen, trimMemoryRef.current)?.before ?? [];
    setClipItems((prev) => {
      const next = prev.filter((c) => chosen.indexOf(c.id) >= 0 || held.indexOf(c.id) >= 0);
      return next.length === prev.length ? prev : next;
    });
  }, [chosen]);

  // A photo that leaves the selection (tap, Clear) leaves the top band with
  // it; one held back by an automatic trim keeps its pin until it returns.
  useEffect(() => {
    const held = liveMemory(chosen, trimMemoryRef.current)?.before ?? [];
    setTopIds((prev) => {
      const next = prev.filter((x) => chosen.indexOf(x) >= 0 || held.indexOf(x) >= 0);
      return next.length === prev.length ? prev : next;
    });
  }, [chosen]);

  /**
   * The Marquee split's inputs, built once and handed to both the renderer
   * (planMarquee, in `timeline`) and the picker's Top/Bottom badges
   * (`marqueeSplit`), so a badge can never disagree with the film.
   */
  const marqueeOn = isMarquee(styleKey) && format === "reel";
  const marqueeStill = !!REEL_STYLES[styleKey].heroStill;
  const marqueeCategories = useMemo(() => selectedPhotos.map((p) => p.category ?? null), [selectedPhotos]);
  /** Clip lengths by selection index (null for a photograph) — for the planners. */
  const clipLens = useMemo(() => selectedPhotos.map((p) => (p.clip ? p.clip.lengthSec : null)), [selectedPhotos]);
  const clipIndices = useMemo(() => {
    const out: number[] = [];
    selectedPhotos.forEach((p, i) => { if (p.clip) out.push(i); });
    return out;
  }, [selectedPhotos]);
  const marqueeTopIndices = useMemo(() => {
    const out: number[] = [];
    selectedPhotos.forEach((p, i) => { if (topIds.indexOf(p.id) >= 0) out.push(i); });
    return out;
  }, [selectedPhotos, topIds]);
  const marqueeSplit = useMemo(
    () => (marqueeOn ? splitMarquee(marqueeCategories, { still: marqueeStill, topIndices: marqueeTopIndices, clipIndices }) : null),
    [marqueeOn, marqueeCategories, marqueeStill, marqueeTopIndices, clipIndices],
  );
  const marqueeManual = marqueeTopIndices.length > 0;

  /**
   * Tap a badge: the photo moves to the other band. Automatic mode first
   * becomes the same choice made by hand, so only the tapped photo changes.
   * A fifth Top replaces the oldest pin; on Still the new one swaps in.
   */
  function toggleTop(pid: string) {
    if (!marqueeSplit) return;
    // A clip always plays in the bottom band.
    if (isClipId(pid)) return;
    const heroIds = marqueeSplit.hero.map((i) => selectedPhotos[i].id);
    const base = marqueeManual ? topIds.filter((x) => chosen.indexOf(x) >= 0) : heroIds;
    let next: string[];
    if (heroIds.indexOf(pid) >= 0) {
      // Still always holds one photo on top; with nothing pinned there is
      // nothing to take away — tap another photo's Bottom badge instead.
      if (marqueeStill && !marqueeManual) return;
      next = base.filter((x) => x !== pid);
    } else if (marqueeStill) {
      next = [pid];
    } else {
      next = base.filter((x) => x !== pid).concat(pid);
      if (next.length > MARQUEE_HERO_MAX) next = next.slice(next.length - MARQUEE_HERO_MAX);
    }
    setTopIds(next);
    setResult(null);
    setPhase("idle");
  }

  // Logo bookends (Nov 25): the credited broker's (or office's) opening and
  // closing logo frames — never on a reel branded as YachtPics.
  const bookends = source.bookends ?? null;
  const bookendsOn = !!bookends && !(ypBrand && isAdmin);
  const timeline = useMemo((): Timeline => {
    const base = ((): Timeline => {
      const look = REEL_STYLES[styleKey];
      const scale = look.holdScale;
      const n = selectedPhotos.length;
      // Same boat, same photos → the same deal of transitions every time.
      // Stack Underway is Stack with depth on top: it deals exactly Stack's
      // timeline and joins for the same photographs.
      const seed = n * 131 + (look.layout === "stack" ? "stack" : styleKey).length * 17;
      // Our own ad's card carries more (the broker credit, the portal, us) —
      // it holds a beat and a half longer so it can be read.
      const endHold = s.endHold + (ypBrand && isAdmin ? 1.5 : 0);

      // The Stack look has its own clock — hero, then movements on the beat,
      // every photo once. Only on a 9:16 reel; a film has no vertical to stack into.
      if (look.layout === "stack" && format === "reel") {
        return planStack(n, { heroHold: s.titleHold * scale, beat: s.hold * scale, endHold, seed });
      }
      // Logo stack: Stack's beat, two photo bands taking turns around the logo.
      if (look.layout === "logo_stack" && format === "reel") {
        return planLogoStack(n, { beat: s.hold * scale, endHold, seed });
      }
      // Blur scroll: one scrolling unit as long as the quiet single-photo reel.
      if (look.layout === "blur_scroll" && format === "reel") {
        return planBlurScroll(n, { titleHold: s.titleHold * scale, hold: s.hold * scale, endHold, seed, bgEvery: blurScrollOpts.bgEvery });
      }
      // The Marquee never cuts until the end card, but it runs exactly as long
      // as the quiet single-photo reel of the same photographs would — the
      // planner takes that length from planSingles and animates across it.
      if (look.layout === "marquee" && format === "reel") {
        return planMarquee(marqueeCategories, {
          titleHold: s.titleHold * scale,
          hold: s.hold * scale,
          endHold,
          dissolve: fadeFor(format, styleKey),
          seed,
          still: marqueeStill,
          topIndices: marqueeTopIndices,
          clipLens,
        });
      }
      // Every other look: one photograph at a time. Every photo after the
      // title holds for exactly the same beat — varying it per photo is the
      // thing that makes a slideshow feel restless. The quiet looks dissolve;
      // a look with a vocabulary deals its cuts.
      // A Stack look on a film has no vertical to stack into, so it runs as a
      // single-photo film — but it keeps Stack's manners. Charlie took the
      // strobe out of the Stack deliberately ("we are delivering photos to be
      // seen"), so the film version gets neither the flash burst nor the flash
      // cuts that Energy deals: same punch, no strobe.
      const isStack = look.layout === "stack";
      const single = planSingles(n, {
        titleHold: s.titleHold * scale,
        hold: auto?.photoHold ?? s.hold * scale,
        endHold,
        dissolve: fadeFor(format, styleKey),
        burst: look.hook === "burst" && !isStack,
        vocab: look.cut === "punch" ? (isStack ? "stack" : "energy") : null,
        // Reels only: three horizontal bands need the vertical a 9:16 frame has.
        thirds: format === "reel" ? look.thirds ?? null : null,
        seed,
        fixedHolds: clipLens,
      });
      // Reel Service video-led renders (auto.clipJoin): EVERY join — into and
      // out of video, between photo beats, into the end card — is a smooth
      // crossfade of clipJoin seconds. A crossfade plays at the start of the
      // incoming unit, so a photo beat or the end card would lose that much of
      // its hold to the fade: their slots are lengthened by the join, so they
      // stay fully on screen for their whole planned hold (photo beat 2–2.5 s)
      // and then fade out over the next unit's first clipJoin seconds. Clips
      // keep their own length (they keep moving through their fade out — see
      // tailSec).
      const clipJoin = auto?.clipJoin;
      if (!clipJoin) return single;
      const isClipUnit = (u: (typeof single.units)[number]) => u.kind === "photo" && !!selectedPhotos[u.index]?.clip;
      const transitions = single.transitions.map((tr) => ({ type: "dissolve" as const, dur: clipJoin, dir: tr.dir, timing: "smooth" as const }));
      const units = single.units.map((u, k) => (k > 0 && !isClipUnit(u) ? { ...u, hold: u.hold + clipJoin } : u));
      const starts: number[] = [];
      let tt = 0;
      units.forEach((u) => { starts.push(tt); tt += u.hold; });
      return { units, starts, transitions, total: tt, flashes: [] as number[] };
      // `s` carries the reel's hold — derived from the length's time budget and
      // the photo count — so the total redraws when Length or the selection changes.
    })();
    // The bookends go round whatever the look planned (after the Reel
    // Service's clipJoin rebuild too): photo caps, holds and budgets are
    // untouched; the reel runs open + close longer. Always a real dissolve,
    // even on punch-cut looks. The closing frame holds BOOKEND_CLOSE_SEC
    // solid after its dissolve in.
    if (!bookendsOn) return base;
    const F = SPEC[format].fade;
    return addBookends(base, { open: BOOKEND_OPEN_SEC, close: BOOKEND_CLOSE_SEC + F, fade: F });
  }, [selectedPhotos, s, format, styleKey, ypBrand, isAdmin, marqueeCategories, marqueeStill, marqueeTopIndices, clipLens, auto?.photoHold, auto?.clipJoin, blurScrollOpts.bgEvery, bookendsOn]);

  // ── Music ──────────────────────────────────────────────────────────────
  /**
   * What the composer needs for the reel as it stands: its running time,
   * every cut (unit joins, Stack band swaps, Marquee bottom-band turns) and
   * when the end card arrives. Null when music is Off.
   */
  function musicPlan(): { mood: MusicMood; opts: ComposeOptions } | null {
    const mood = resolveMood(musicChoice, styleKey);
    if (!mood) return null;
    const { units, starts, total } = timeline;
    const cuts: number[] = [];
    let endAt: number | null = null;
    for (let k = 0; k < units.length; k++) {
      const u = units[k];
      if (k > 0) cuts.push(starts[k]);
      if (u.kind === "end") endAt = starts[k];
      else if (u.kind === "stack") u.events.forEach((ev) => cuts.push(starts[k] + ev.at));
      else if (u.kind === "marquee") u.bottomStarts.forEach((b, i) => { if (i > 0) cuts.push(starts[k] + b); });
      else if (u.kind === "logostack") u.events.forEach((ev) => { if (ev.at > 0.2) cuts.push(starts[k] + ev.at); });
      else if (u.kind === "blurscroll") backgroundCuts(u.hold, blurScrollBackgrounds(selectedPhotos.map((p) => p.category ?? null)).length, u.bgEvery).forEach((c) => cuts.push(starts[k] + c));
    }
    const stackGrid = REEL_STYLES[styleKey].layout === "stack" && format === "reel";
    const engine = isAdmin && classicSound ? "classic" : "studio";
    return { mood, opts: { durationSec: total, cutTimesSec: cuts, mood, seed: musicSeed, endCardStartSec: endAt, bpm: stackGrid ? 120 : null, engine } };
  }

  /**
   * Progress for composeReelMusic's instrument download. It only surfaces
   * after ~300 ms: the instruments stay in memory after the first fetch (and
   * the service worker keeps them), so usually it never shows at all.
   */
  function instrumentProgress(): { onLoadProgress: (fraction: number) => void; done: () => void } {
    let last = 0;
    let shown = false;
    const timer = window.setTimeout(() => { shown = true; if (last < 1) setMusicLoading(Math.round(last * 100)); }, 300);
    return {
      onLoadProgress: (f) => { last = f; if (shown) setMusicLoading(f >= 1 ? null : Math.round(f * 100)); },
      done: () => { window.clearTimeout(timer); setMusicLoading(null); },
    };
  }

  function stopPreview() {
    previewTokenRef.current++;
    const pv = previewRef.current;
    previewRef.current = null;
    if (pv) {
      if (pv.timer !== undefined) window.clearTimeout(pv.timer);
      if (pv.src) { try { pv.src.onended = null; pv.src.stop(); } catch { /* not started */ } }
      // close() returns a promise that can reject (already closed): never let it surface.
      try { void pv.ctx.close().catch(() => { /* already closed */ }); } catch { /* already closed */ }
    }
    setPreviewing("");
    setMusicLoading(null);
  }

  /** Compose the track for the reel as it stands and play it here. */
  async function previewMusic() {
    stopPreview();
    const plan = musicPlan();
    if (!plan) return;
    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const AC = w.AudioContext ?? w.webkitAudioContext;
    if (!AC || !musicCanCompose()) { setMusicNote("This browser can\u2019t play the preview."); return; }
    // Made inside the tap, so Safari lets it play once the track is ready.
    // A browser that refuses a new context (too many open, audio blocked)
    // gets a note instead of an exception that leaves nothing changed.
    let ctx: AudioContext;
    try { ctx = new AC(); } catch { setMusicNote("This browser wouldn\u2019t start the audio. Reload the page and try again."); return; }
    try { void ctx.resume().catch(() => { /* resumed again before playing */ }); } catch { /* fine */ }
    const token = ++previewTokenRef.current;
    previewRef.current = { ctx, src: null };
    setPreviewing("composing");
    setMusicNote("");
    // The same options as the render (engine included), so what's heard is what's baked in.
    const prog = instrumentProgress();
    // A compose that never comes back (a stalled instrument download) must not
    // leave the button on "Composing…" for good.
    const watchdog = window.setTimeout(() => {
      if (token === previewTokenRef.current) { stopPreview(); setMusicNote("The preview took too long. Try again."); }
    }, 90_000);
    try {
      const buf = await composeReelMusic({ ...plan.opts, onLoadProgress: prog.onLoadProgress });
      window.clearTimeout(watchdog);
      prog.done();
      if (token !== previewTokenRef.current) return;
      // Some browsers park a context created seconds ago (or when the audio
      // device sleeps): wake it before playing, or nothing plays and `ended`
      // never comes.
      if (ctx.state === "suspended") { try { await ctx.resume(); } catch { /* play anyway */ } }
      if (token !== previewTokenRef.current) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.onended = () => { if (previewRef.current && previewRef.current.src === src) stopPreview(); };
      // The backstop: if `ended` never fires (the audio device went away
      // mid-track), the preview still ends — and the Preview button returns.
      const timer = window.setTimeout(() => {
        if (previewRef.current && previewRef.current.src === src) stopPreview();
      }, Math.ceil((buf.duration + 1.5) * 1000));
      previewRef.current = { ctx, src, timer };
      src.start();
      setPreviewing("playing");
    } catch {
      window.clearTimeout(watchdog);
      prog.done();
      if (token === previewTokenRef.current) { stopPreview(); setMusicNote("Couldn\u2019t make the preview."); }
    }
  }

  useEffect(() => () => {
    const pv = previewRef.current;
    previewRef.current = null;
    if (pv) {
      if (pv.timer !== undefined) window.clearTimeout(pv.timer);
      if (pv.src) { try { pv.src.stop(); } catch { /* not started */ } }
      try { void pv.ctx.close().catch(() => { /* already closed */ }); } catch { /* already closed */ }
    }
  }, []);

  function chooseMusic(v: MusicChoice) {
    stopPreview();
    setMusicChoice(v);
    setMusicNote("");
    try { window.localStorage.setItem(MUSIC_STORE_KEY, v); } catch { /* not remembered: fine */ }
    setResult(null);
    setPhase("idle");
  }

  function chooseClassicSound(on: boolean) {
    stopPreview();
    setClassicSound(on);
    setResult(null);
    setPhase("idle");
  }

  function tryAnotherMusic() {
    stopPreview();
    setMusicSeed((sd) => nextMusicSeed(sd));
    setResult(null);
    setPhase("idle");
  }

  // ── Render ──────────────────────────────────────────────────────────────
  /**
   * Metrics. The Reel went out to the whole portal as a two-week open house,
   * and the only honest measure of whether that landed is what got made — so
   * a row is filed when a film finishes, and another for each thing the broker
   * does with it afterwards. A render nobody downloads is a different signal
   * from one that got posted, and the gap between those two numbers is the
   * one worth watching.
   *
   * Deliberately fire-and-forget: no await, no error surfaced, no state. If
   * the beacon fails the broker must never know, because nothing they are
   * doing depends on it.
   */
  function track(kind: string, shape?: Record<string, unknown>) {
    // A Studio reel has no listing to file a row against, and the whole point
    // of the measure is what got made for which boat. So it files nothing.
    if (!listingId || auto) return;
    try {
      void fetch("/api/reel-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, listingId, shape, creditBrokerId: source.creditBrokerId ?? null }),
        keepalive: true,
      }).catch(() => {});
    } catch { /* tracking never breaks the page */ }
  }

  /** Ask the server what's left on this listing. Quiet on failure. */
  async function refreshAllowance() {
    if (!listingId || auto) return;
    try {
      const res = await fetch(`/api/reels/claim?listingId=${encodeURIComponent(listingId)}`, { cache: "no-store" });
      if (!res.ok) return;
      const d = await res.json();
      setAllowance({
        unlimited: d?.unlimited === true,
        used: typeof d?.used === "number" ? d.used : 0,
        remaining: typeof d?.remaining === "number" ? d.remaining : null,
      });
    } catch { /* unknown allowance: nothing is blocked */ }
  }

  useEffect(() => {
    void refreshAllowance();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listingId]);

  /**
   * Before a reel leaves the page — download, send to my phone, save to
   * camera roll, add to listing — it is claimed against the listing's
   * allowance. True means go ahead. False only on a real "both used" answer
   * (402); anything else — our outage, a network blip — lets the broker have
   * their reel, because they shouldn't pay for our failure.
   * The Studio (no listing) never claims.
   */
  async function claimReel(renderId: string): Promise<boolean> {
    if (!listingId) return true;
    if (claimedIds[renderId]) return true;
    try {
      const res = await fetch("/api/reels/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId, renderId, creditBrokerId: source.creditBrokerId ?? null }),
      });
      if (res.status === 402) {
        setAllowance((a) => ({ unlimited: false, used: Math.max(a?.used ?? 0, 2), remaining: 0 }));
        return false;
      }
      if (!res.ok) {
        console.warn("Reel claim failed; allowing the action.", res.status);
        return true;
      }
      const d = await res.json().catch(() => ({}));
      setClaimedIds((c) => ({ ...c, [renderId]: true }));
      if (d?.unlimited === true) {
        setAllowance((a) => a && a.unlimited ? a : { unlimited: true, used: 0, remaining: null });
      } else if (typeof d?.remaining === "number") {
        void refreshAllowance();
        setAllowance({ unlimited: false, used: Math.max(0, 2 - d.remaining), remaining: d.remaining });
      }
      return true;
    } catch (err) {
      console.warn("Reel claim unreachable; allowing the action.", err);
      return true;
    }
  }

  async function render() {
    // The broker card is optional: a Studio reel branded as YachtPics has no
    // broker behind it at all.
    // A reel needs at least one photograph — the title sits on it.
    if (!listing || selectedPhotos.length === 0 || photoCount === 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    cancelRef.current = false;
    const startedAt = Date.now();
    setResult(null);
    setAdded(false);
    setPhone(null);
    setPhoneError("");
    setErrorMsg("");
    setClipNote("");
    setMusicNote("");
    stopPreview();
    setPhase("loading");
    setProgress(0);

    // A listing whose two included reels are used still previews — with the
    // same watermark a lapsed plan used to get. Decided once, at the start.
    const watermark = !auto && (locked || usedUp);
    const renderId = newRenderId();
    setShareAgain(false);
    setShareCaptionCopied(false);

    // Whose film is this? The broker's, or — admin only — YachtPics' own ad.
    const yp = ypBrand && isAdmin;
    const card: BrokerCard = yp ? { ...YACHTPICS_CARD, phone: YACHTPICS_PHONES[ypPhone].phone } : broker ?? BLANK_CARD;
    const st = applyBrand(REEL_STYLES[styleKey], yp ? YACHTPICS_COLORS : brand);
    const fade = fadeFor(format, styleKey);
    // Letterbox is a vertical device — bars on an already-widescreen film just
    // shrink the picture, so the cinematic look keeps its type and its slow
    // motion there but drops back to a gradient.
    const backdrop = st.backdrop === "letterbox" && format === "film" ? "scrim" : st.backdrop;
    const W = s.w, H = s.h;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d", { alpha: false })!;

    // Everything the render decodes or builds, declared out here so the
    // finally below can release it however the render ends — finished,
    // cancelled or failed. Nothing is released mid-render: walls, Stack bands
    // and every transition read bitmaps after their own unit.
    const bitmaps: ImageBitmap[] = [];
    // One reader per video clip, by selection index (null for a photograph,
    // or a clip that couldn't be opened and plays as a still). Each holds an
    // mediabunny Input — released as soon as its clip has played, and in the
    // finally below whatever happens.
    const clipReaders: (ClipReader | null)[] = [];
    // Clips cut from the same video share one opened source (one Input, one
    // range cache) — a video-led reel can hold a dozen segments of one
    // walkthrough. Released segment by segment, and wholesale in the finally.
    const clipPool = createClipInputPool();
    let logo: ImageBitmap | null = null;
    // Logo bookends (Nov 25): the opening and closing logo images (null when
    // off, or when one couldn't be loaded — that frame then draws its color).
    let bookendOpenBmp: ImageBitmap | null = null;
    let bookendCloseBmp: ImageBitmap | null = null;
    // Logo stack (Nov 7): YachtPics' mark when the band uses ours, and the
    // recolored copy of a mark that would vanish on its plate.
    let lsYpLogo: ImageBitmap | null = null;
    let lsMarkCanvas: HTMLCanvasElement | null = null;
    // Blur scroll (Nov 7): the blurred backgrounds, a quarter of the frame each.
    const blurBgs: HTMLCanvasElement[] = [];
    // Walkthrough's depth engine, when the look asks for it and the browser
    // can run it. Null means every photograph uses the ordinary flat zoom.
    let depth: DepthMotion | null = null;
    const backdropCache = new Map<number, HTMLCanvasElement>();
    const backdropOrder: number[] = []; // oldest first
    // Underway's soft wipe composites two frames through a gradient and needs
    // a frame-sized canvas to do it: made on first use, released below.
    let joinScratch: HTMLCanvasElement | null = null;
    // Stack Underway's band swaps use the same soft wipe, on a canvas of
    // their own (a band swap can be drawn inside a whole-frame soft wipe,
    // which is still holding its outgoing frame in joinScratch).
    let bandScratch: HTMLCanvasElement | null = null;

    try {
      // Fonts first — otherwise the first frames silently fall back.
      const serifFamily = serif.style.fontFamily;
      // The portal's own sans (Manrope, self-hosted by the root layout as
      // --font-sans). It goes FIRST: a reel typeset in whatever the machine
      // happens to have — Segoe on Windows, Roboto on Android — looks like a
      // template. The system stack is only the fallback.
      const brandSans = getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim();
      const sans = `${brandSans ? `${brandSans}, ` : ""}Manrope, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
      try {
        await Promise.all([
          document.fonts.load(`600 100px ${serifFamily}`),
          document.fonts.load(`400 100px ${serifFamily}`),
          document.fonts.load(`italic 400 44px ${serifFamily}`),
          ...[300, 500, 600, 800].map((w) => document.fonts.load(`${w} 40px ${sans}`)),
        ]);
        await document.fonts.ready;
      } catch { /* older browser: fall through */ }

      // Photographs at a sensible size for the frame. Transform first (fast,
      // cheap on the wire); fall back to the original if transforms fail.
      // The photo caps above are also a memory budget: every chosen photo is
      // held as a ~2200px bitmap for the whole render. The blurred backdrops
      // are NOT — they're built lazily, a handful at a time (see getBackdrop),
      // which is what lets Long run to forty photos.
      const longEdge = Math.max(W, H) * 1.15 * (budget?.longEdgeScale ?? 1); // headroom for the drift
      // Video clips: the rectangle a clip is drawn into, and whether it fills
      // it (crop) or sits whole inside it — the same rule drawPhoto and the
      // Marquee's bottom band apply to a photograph. The decoder hands frames
      // back at exactly that size (never above the video's own).
      const clipsInMarquee = timeline.units.some((u) => u.kind === "marquee");
      const clipCover = clipsInMarquee
        ? fit === "fill"
        : backdrop === "letterbox" || (fit === "fill" && backdrop !== "inset");
      const clipScale = budget?.longEdgeScale ?? 1;
      // Reel Service video-led renders: clips arrive cropped to exactly the
      // 9:16 frame and are drawn edge to edge (see drawPhoto).
      const clipFillFrame = !!auto?.clipFill && !clipsInMarquee && backdrop === "scrim";
      const clipBox = clipFillFrame
        ? { w: Math.round(W * clipScale), h: Math.round(H * clipScale), cover: true, exact: true }
        : {
            w: Math.round(W * clipScale),
            h: Math.round((clipsInMarquee ? W / 1.5 : H) * clipScale),
            cover: clipCover,
          };
      let clipTrouble = 0;
      for (let i = 0; i < selectedPhotos.length; i++) {
        // Bail cleanly: leaving the phase as "loading" would keep the page in
        // its busy state with no way back but a reload.
        if (cancelRef.current) { setPhase("idle"); return; }
        const p = selectedPhotos[i];
        if (p.clip) {
          // A clip opens its video and decodes one frame now (the fallback
          // still, and the source of its blurred backdrop); the rest is
          // decoded frame by frame as the render reaches it. A clip that
          // can't be opened plays as a still rather than stopping the film.
          try {
            const clipKey = p.clip.videoId ?? p.clip.fileKey;
            const reader = await openClipReader(p.clip, clipBox, clipKey ? { pool: clipPool, key: clipKey } : undefined);
            clipReaders[i] = reader;
            bitmaps.push(reader.poster);
          } catch {
            clipReaders[i] = null;
            clipTrouble++;
            let still: ImageBitmap | null = null;
            try { if (p.previewUrl) still = await loadBitmap(p.previewUrl); } catch { still = null; }
            if (!still) {
              const c = document.createElement("canvas");
              c.width = 16; c.height = 9;
              const cx = c.getContext("2d")!;
              cx.fillStyle = st.ground;
              cx.fillRect(0, 0, 16, 9);
              still = await createImageBitmap(c);
            }
            bitmaps.push(still);
          }
        } else {
          clipReaders[i] = null;
          // The source decodes its own photograph at the size asked for — a
          // signed transform URL out of storage on a listing, a file off the
          // device in the Studio — and hands back a bitmap either way.
          const bmp = await p.loadBitmap(longEdge);
          bitmaps.push(bmp);
        }
        setProgress(Math.round(((i + 1) / selectedPhotos.length) * 100));
      }
      if (clipTrouble > 0) {
        setClipNote(clipTrouble === 1
          ? "One clip couldn\u2019t be read this time, so it plays as a still photograph. Remove it and add it again to check it."
          : `${clipTrouble} clips couldn\u2019t be read this time, so they play as still photographs. Remove them and add them again to check them.`);
      }

      // The depth looks: read the depth of every photograph before the
      // encoder starts — the model runs in a worker, one photograph at a
      // time, and its answer is kept for the session, so "Make it again" on
      // the same photographs skips straight past this — and choose each
      // photograph's camera move. Anything that goes wrong here (no WebGL2,
      // the model won't load, one photo fails) only means those photographs
      // get the ordinary flat zoom; the render never stops for it.
      // Stack Underway reads depth only for its main photographs — the
      // full-frame ones and whatever lands in the middle band of a run — in
      // the order they first play. Admins only (the look is admin-only); on a
      // film there is no Stack, so nothing to read.
      const stackMain: number[] = [];
      if (st.stackDepth === "main" && isAdmin && format === "reel") {
        const seenMain: Record<number, true> = {};
        const addMain = (i: number) => {
          if (seenMain[i] || !bitmaps[i] || selectedPhotos[i]?.clip) return;
          seenMain[i] = true;
          stackMain.push(i);
        };
        timeline.units.forEach((u) => {
          if (u.kind === "photo") addMain(u.index);
          else if (u.kind === "stack") {
            u.events
              .filter((e) => e.row === STACK_MAIN_ROW)
              .sort((a, b) => a.at - b.at)
              .forEach((e) => addMain(e.index));
          }
        });
      }
      if ((st.motion === "depth" && depthLooksAllowed) || stackMain.length > 0) {
        try {
          const dm = await import("@/lib/depthMotion");
          if (dm.depthMotionSupported()) {
            depth = await dm.createDepthMotion();
            setDepthReading(true);
            setProgress(0);
            // A phone reads a smaller image: a third less work per photograph.
            const phoneBudget = (budget?.longEdgeScale ?? 1) < 1 || phoneLike;
            let speedChecked = false;
            // In play order. A depth look is a single-photo film (no thirds,
            // no burst, no Stack or Marquee), so the timeline plays the
            // selection exactly in order — unit k is item k — and clips sit in
            // it like photographs. `turn` counts photographs only: it rotates
            // each one's list of moves and sets which way it drifts.
            //
            // Stack Underway: its main photographs only, in the order they
            // first play (worked out above). The top and bottom bands never
            // read depth — they keep Stack's push.
            const todo: number[] = [];
            if (stackMain.length > 0) stackMain.forEach((i) => todo.push(i));
            else selectedPhotos.forEach((p, i) => { if (!p.clip && bitmaps[i]) todo.push(i); });
            let lastMove: string | null = null;
            for (let n = 0; n < todo.length; n++) {
              if (cancelRef.current) { setPhase("idle"); return; }
              const i = todo[n];
              const ok = await depth.prepare(i, selectedPhotos[i].id, bitmaps[i], {
                inputShort: phoneBudget ? 308 : undefined,
                exterior: isExterior(selectedPhotos[i].category),
                // The move the photograph before this one got (a photograph
                // whose depth failed plays the flat zoom and doesn't count).
                lastMove,
                turn: n,
              });
              if (ok) lastMove = ok;
              // After the first photograph, time one frame. A machine drawing
              // WebGL in software takes about a second a frame — a reel would
              // take the best part of an hour — so it gets the flat zoom
              // for the whole reel instead (all or nothing: a reel that
              // changes kind of motion halfway reads as a mistake).
              if (ok && !speedChecked) {
                speedChecked = true;
                depth.frame(i, bitmaps[i], 0.5); // uploads the texture
                const t0 = performance.now();
                depth.frame(i, bitmaps[i], 0.6);
                const ms = performance.now() - t0;
                if (ms > DEPTH_FRAME_BUDGET_MS) throw new Error(`depth frame took ${Math.round(ms)}ms`);
              }
              setProgress(Math.round(((n + 1) / todo.length) * 100));
            }
            setDepthReading(false);
          }
        } catch (err) {
          console.warn("Depth motion unavailable; using the flat zoom.", err);
          if (depth) { try { depth.dispose(); } catch { /* already released */ } }
          depth = null;
          setDepthReading(false);
        }
      }

      /**
       * What to draw for item i right now: a clip's current frame, or the
       * photograph's bitmap (also a clip's still, before its first frame or
       * after it has been released).
       */
      const imgAt = (i: number): ImageBitmap | HTMLCanvasElement | OffscreenCanvas | undefined => {
        const r = clipReaders[i];
        const f = r ? r.frame() : null;
        return f ?? bitmaps[i];
      };
      const isClipAt = (i: number) => !!selectedPhotos[i]?.clip;

      if (card.logoUrl) { try { logo = await loadBitmap(card.logoUrl); } catch { logo = null; } }
      if (bookendsOn && bookends) {
        try { bookendOpenBmp = await loadBitmap(bookends.openUrl); } catch { bookendOpenBmp = null; }
        if (bookends.closeUrl === bookends.openUrl) bookendCloseBmp = null; // drawn from the opening bitmap
        else { try { bookendCloseBmp = await loadBitmap(bookends.closeUrl); } catch { bookendCloseBmp = null; } }
      }

      // The timeline: units (photos, stack runs, the end card) and the
      // transitions that join them.
      const { units, starts, transitions, total, flashes } = timeline;
      const stacked = units.some((u) => u.kind === "stack");

      const makeCanvas = (w: number, h: number) => {
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        return c;
      };

      // Logo stack (Nov 7): the bands, the plate, and the mark on it — the
      // end card's logo, or YachtPics' when the brokerage has none or the
      // admin chose ours (the white mark on a dark plate, the dark on a light).
      // Keep clear of social overlays (default on): the bands sit in the
      // 11%–79% block and the band color fills the frame around them.
      const lsBands = logoStackBands(W, H, logoStackOpts.middle, logoStackOpts.safeZone);
      const lsPlate = logoStackPlate(logoStackOpts.background, st.accent);
      let lsMark: (CanvasImageSource & { width: number; height: number }) | null = null;
      const lsLine = logoStackOpts.showName
        ? logoStackLine(listing.vessel_name, listing.subject === "free" ? null : listing.length_ft)
        : null;
      if (units.some((u) => u.kind === "logostack")) {
        let mark: ImageBitmap | null = logoStackOpts.logo === "yachtpics" ? null : logo;
        if (!mark) {
          try { lsYpLogo = await loadBitmap(plateIsLight(lsPlate) ? YP_LOGO_DARK : YP_LOGO_WHITE); } catch { lsYpLogo = null; }
          mark = lsYpLogo;
        }
        if (mark) {
          try {
            const ready = prepareLogo(mark, lsPlate, makeCanvas);
            if (ready !== mark) lsMarkCanvas = ready as HTMLCanvasElement;
            lsMark = ready;
          } catch { lsMark = mark; }
        }
      }

      // Blur scroll (Nov 7): the card layout (seeded from the listing and the
      // photographs chosen, so a re-render is identical) and the backgrounds.
      let bsLayout: ScrollLayout | null = null;
      const bsUnit = units.find((u) => u.kind === "blurscroll");
      if (bsUnit) {
        const seedStr = `${listingId ?? listing.vessel_name ?? ""}|${selectedPhotos.map((p) => p.id).join(",")}`;
        bsLayout = layoutBlurScroll({
          shapes: selectedPhotos.map((_, i) => (bitmaps[i] ? bitmaps[i].width / Math.max(1, bitmaps[i].height) : 1.5)),
          W, H, sc: Math.min(W, H) / 1080,
          speed: blurScrollOpts.speed, tilt: blurScrollOpts.tilt,
          hold: bsUnit.hold, seed: seedFromString(seedStr),
        });
        blurScrollBackgrounds(selectedPhotos.map((p) => p.category ?? null)).forEach((i) => {
          const b = bitmaps[i];
          if (b) blurBgs.push(buildBlurBackground(b, W, H, BLUR_SCROLL_BLUR_PX[blurScrollOpts.blur], makeCanvas));
        });
      }

      // Soft backdrops for "whole photo" mode — blurred once per photo, not per
      // frame, and only when that photo comes on screen. Only the full-bleed
      // "whole photo" mode floats on a blurred plate. The inset and letterbox
      // looks have their own ground — a blur painted over the Gallery page (on
      // a dark brand ground) wiped it out. The Stack's full-frame singles
      // always show the whole photograph on a plate, whatever the framing chip
      // says.
      //
      // Built lazily and kept in a small cache: a backdrop is only needed
      // while its unit is on screen, plus the neighbour in a crossfade — so
      // six is plenty. Building all of them up front cost a frame-sized canvas
      // per photo (~320MB at forty photos) on top of the bitmaps.
      // The Marquee's bottom band in "whole photo" mode floats each photograph
      // on the same blurred plate, cropped to the band.
      const marqueeWhole = fit === "whole" && units.some((u) => u.kind === "marquee");
      const wantsBackdrops = !st.light && ((backdrop === "scrim" && (fit === "whole" || stacked)) || marqueeWhole);
      const BACKDROP_CACHE = 6;
      const getBackdrop = (i: number): HTMLCanvasElement | null => {
        if (!wantsBackdrops) return null;
        const hit = backdropCache.get(i);
        if (hit) return hit;
        const bmp = bitmaps[i];
        if (!bmp) return null;
        const c = document.createElement("canvas");
        c.width = Math.round(W / 4); c.height = Math.round(H / 4);
        const bctx = c.getContext("2d")!;
        const scale = Math.max(c.width / bmp.width, c.height / bmp.height) * 1.1;
        const dw = bmp.width * scale, dh = bmp.height * scale;
        bctx.filter = "blur(14px) brightness(0.55) saturate(0.85)";
        bctx.drawImage(bmp, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
        bctx.filter = "none";
        backdropCache.set(i, c);
        backdropOrder.push(i);
        if (backdropOrder.length > BACKDROP_CACHE) {
          const old = backdropOrder.shift()!;
          const dead = backdropCache.get(old);
          // Zeroing the size releases the pixels now rather than at the next GC.
          if (dead) { dead.width = 0; dead.height = 0; }
          backdropCache.delete(old);
        }
        return c;
      };

      // ── The encoder ───────────────────────────────────────────────────
      const mb = await import("mediabunny");
      const codec = await mb.getFirstEncodableVideoCodec(["avc"], { width: W, height: H });
      if (!codec) throw new Error("This browser can't encode video. Use Chrome, Edge, or Safari.");

      // Music (only when chosen): composed now that the timeline is final —
      // its length and every cut are known — and encoded as AAC-LC
      // ('mp4a.40.2', what iPhone and Instagram expect in an MP4). A browser
      // that can't encode AAC renders silent, with a note. With music Off
      // none of this runs and the output is exactly what it always was.
      let music: AudioBuffer | null = null;
      let musicLabel: string | null = null;
      const plan = musicPlan();
      if (plan) {
        let aacOk = false;
        try {
          aacOk = await mb.canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: MUSIC_SAMPLE_RATE, quality: mb.QUALITY_HIGH });
        } catch { aacOk = false; }
        if (!aacOk || !musicCanCompose()) {
          setMusicNote("This browser can\u2019t add music to a video, so this one is silent. Chrome or Edge on a computer can.");
        } else {
          const prog = instrumentProgress();
          try {
            music = await composeReelMusic({ ...plan.opts, onLoadProgress: prog.onLoadProgress });
            musicLabel = MUSIC_LABEL[plan.mood];
          } catch (e) {
            console.warn("Reel music failed; rendering silent.", e);
            setMusicNote("The music couldn\u2019t be made, so this video is silent.");
          } finally {
            prog.done();
          }
        }
      }

      const makeOutput = (withAudio: boolean) => {
        const out = new mb.Output({
          format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }),
          target: new mb.BufferTarget(),
        });
        const vsrc = new mb.CanvasSource(canvas, { codec: "avc", quality: mb.QUALITY_HIGH, keyFrameInterval: 2 });
        out.addVideoTrack(vsrc, { frameRate: FPS });
        const asrc = withAudio ? new mb.AudioBufferSource({ codec: "aac", quality: mb.QUALITY_HIGH }) : null;
        if (asrc) out.addAudioTrack(asrc);
        return { out, vsrc, asrc };
      };
      let made = makeOutput(!!music);
      await made.out.start();
      if (made.asrc && music) {
        // The whole track goes in before the first frame: it is short, and an
        // encoder failure here can still fall back to a silent video.
        try {
          await made.asrc.add(music);
          made.asrc.close();
        } catch (e) {
          console.warn("Reel music couldn't be encoded; rendering silent.", e);
          try { await made.out.cancel(); } catch { /* already gone */ }
          made = makeOutput(false);
          await made.out.start();
          musicLabel = null;
          setMusicNote("This browser couldn\u2019t add the music, so this video is silent.");
        }
      }
      // Encoded (or dropped): let the samples go.
      music = null;
      const output = made.out;
      const source = made.vsrc;

      setPhase("rendering");
      setProgress(0);
      const totalFrames = Math.ceil(total * FPS);

      // Text prepared once.
      // A free subject is the Studio pointed at something that isn't a boat —
      // a product, a panel, an event. The headline is still `vessel_name`
      // (the Studio maps its Title field into it); everything under it comes
      // from `subtitle` and `detail`, and no vessel field is read at all.
      const free = listing.subject === "free";
      const name = listing.vessel_name ?? "Now Available";
      const builder = free
        ? (listing.subtitle ?? "").trim()
        : [listing.year, listing.make, listing.model].filter(Boolean).join(" ");
      // A written headline takes the line above the name; the builder doesn't
      // get dropped for it, it moves down into the spec row. The facts stay on
      // screen either way.
      // A YachtPics ad with no headline of its own leads with the byline.
      const usingHeadline = useHeadline && headline.trim().length > 0;
      const lead = usingHeadline ? headline.trim() : yp && photographedByUs ? "Photographed by YachtPics" : null;
      const maker = lead ?? builder;
      const specBits = (free ? [
        // The second line sits where the builder would, the detail where the
        // length/type/price row would. Either blank simply isn't there.
        lead && builder ? builder : null,
        (listing.detail ?? "").trim() || null,
      ] : [
        lead && builder ? builder : null,
        listing.length_ft ? `${listing.length_ft}′` : null,
        listing.vessel_type,
        listing.staterooms ? `${listing.staterooms} Staterooms` : null,
        showPrice ? fmtPrice(listing.asking_price) : null,
      ]).filter(Boolean) as string[];
      const spec = specBits.join("   ·   ");
      // No boat, no port of lying: the "where" line is a vessel field.
      const where = free ? null : showLocation ? listing.location : null;

      const sc = Math.min(W, H) / 1080; // scale off the short edge

      // The window the photograph lives in. Everything else — title, captions,
      // end card — positions itself against this box, so a style change moves
      // the whole composition together instead of piece by piece.
      // On a 9:16 reel, Instagram lays its own furniture over the top 14% and
      // the bottom 35% of the frame — profile row, caption, audio tag, the
      // action buttons. Type that lands there may as well not have been drawn.
      // So on reels the TYPE lives in the band just under the top edge and the
      // PICTURE sits below it; on a 16:9 film the type stays at the foot.
      const topType = format === "reel";
      const frame = (() => {
        if (backdrop === "letterbox") {
          // 1.66:1 — European widescreen. True 2.39 anamorphic leaves a 9:16
          // frame three-quarters black and 1.85 still shaved a 3:2 photograph
          // hard; this shows nearly the whole frame the photographer composed
          // while still reading unmistakably as a letterbox.
          const bh = Math.min(H * 0.60, W / 1.66);
          // The top bar holds the name; the window sits beneath it.
          return { x: 0, y: topType ? H * 0.42 : (H - bh) / 2 - H * 0.06, w: W, h: bh };
        }
        if (backdrop === "inset") {
          const m = 0.055 * W;
          if (topType) {
            // Name at the head of the page, the print below it.
            return { x: m, y: H * 0.42, w: W - m * 2, h: H * 0.44 };
          }
          // Film: the picture takes the top of the page and the type sits under
          // it for the WHOLE film, so the window has to leave the block real
          // room — it is not borrowing space back between photographs.
          // (0.45 was the reel's proportion carried over unchanged, which drew a
          // 3:2 photograph at a third of the frame width, marooned in cream.)
          //
          // A landscape photograph in a 16:9 window is limited by HEIGHT, never
          // width: at 0.54 a 3:2 frame drew 583px tall inside a window 1708
          // wide, so most of the page was cream either side of it. The block
          // below is now set tighter (see tightBlock) and the window takes what
          // that frees — a fifth larger on the long edge, better than a third
          // more picture, with the block's clearance unchanged.
          return { x: m, y: m * 0.45, w: W - m * 2, h: H * 0.63 };
        }
        return { x: 0, y: 0, w: W, h: H };
      })();

      // Where the photograph actually landed on the last drawPhoto call — the
      // window for a full-bleed crop, or the smaller rectangle a whole portrait
      // or landscape occupies inside it. The room caption anchors to this, so
      // it sits in the corner of the picture rather than the corner of the frame.
      let photoRect = { x: frame.x, y: frame.y, w: frame.w, h: frame.h };

      /**
       * The Marquee's three bands, fixed for the whole reel.
       *
       * The top photograph starts at 10%, under Instagram's header: the 14%
       * line is a rule for TYPE, and a picture behind the profile row loses
       * nothing that matters. The bottom band is tall enough that a 3:2
       * landscape shows WHOLE at full frame width (W / 1.5 — 720px on a 1080
       * reel), ending about 90% down (the type-safe rule governs type, not
       * pictures). The middle band carries the title; an ordinary block draws
       * about 300px, so it is set a little under full size by drawTitle's
       * shrink-to-fit (20px minimum gap to each photo), centred on its drawn
       * height so the gaps above and below are equal. On 1080×1920:
       *
       *   top band      192 →  710   (518px, ≈2.08:1) heroes, cover-cropped
       *   middle band   710 → 1010   (300px)          the title
       *   bottom band  1010 → 1730   (720px, 3:2)     the rest, one at a time
       */
      const marqueeOn = units.some((u) => u.kind === "marquee");
      const mq = {
        top: Math.round(H * 0.10),        // top photo starts here (under Instagram's header — fine for a picture)
        heroEnd: Math.round(H * 0.37),    // top photo ends, title band starts
        titleH: Math.round(300 * sc),     // title band height (the block shrinks to fit it)
        bottomH: Math.round(W / 1.5),     // bottom photo height: a 3:2 landscape whole at full width
        typeFloor: H * 0.65,              // no type below this (Instagram's caption and buttons)
        /** Title band ends, bottom photo starts. */
        get bottomTop() { return this.heroEnd + this.titleH; },
        /** Bottom photo ends. */
        get bottom() { return this.heroEnd + this.titleH + this.bottomH; },
      };
      /** Where drawTitle centres its block on a Marquee; null on every other look. */
      const titleBand = marqueeOn ? { top: mq.heroEnd, bottom: Math.min(mq.bottomTop, mq.typeFloor) } : null;

      /**
       * The band a placed photograph occupies: the top, middle or bottom
       * third of the frame, inset by a margin so the ground reads as a page
       * rather than a gap. Instagram's own furniture is not dodged here on
       * purpose — that rule governs TYPE, and a photograph behind the caption
       * row is no worse off than a full-bleed one.
       */
      const slotRect = (slot: number) => {
        const bandH = H / 3;
        const mx = 0.055 * W;
        const my = 0.085 * bandH;
        return { x: mx, y: slot * bandH + my, w: W - mx * 2, h: bandH - my * 2 };
      };

      /**
       * One photograph of a WALL, drawn in its third.
       *
       * `t` is how long it has been on screen — `Infinity` for one that has
       * already settled, so the arrival maths collapses to "in place". The
       * newest slides in along `move` and fades up over WALL_ARRIVE; the
       * others sit perfectly still, which is the whole point of a wall.
       */
      const drawPlaced = (pp: { slot: number; index: number; move: string; arrive: number }, t: number, alpha: number, move: string, arrive: number) => {
        const bmp = bitmaps[pp.index];
        if (!bmp) return;
        const b = slotRect(pp.slot);
        const p = Math.min(1, Math.max(0, t / arrive));
        const e = whipEase(p);
        const base = Math.min(b.w / bmp.width, b.h / bmp.height);
        const dw = bmp.width * base, dh = bmp.height * base;
        const px = b.x + (b.w - dw) / 2;
        const py = b.y + (b.h - dh) / 2;
        // How far it still has to travel, along its own move.
        const back = 1 - e;
        let ox = 0, oy = 0;
        if (move === "left") ox = W * back;
        else if (move === "right") ox = -W * back;
        else if (move === "up") oy = b.h * 1.6 * back;
        else if (move === "down") oy = -b.h * 1.6 * back;
        ctx.save();
        ctx.globalAlpha = alpha * (move === "fade" || move === "wipe" ? e : 1);
        if (move === "wipe") {
          // Revealed from the left rather than moved.
          ctx.beginPath();
          ctx.rect(b.x, b.y, b.w * e, b.h);
          ctx.clip();
        }
        ctx.shadowColor = st.light ? "rgba(20,26,33,0.20)" : "rgba(0,0,0,0.50)";
        ctx.shadowBlur = (st.light ? 30 : 44) * sc;
        ctx.shadowOffsetY = (st.light ? 10 : 14) * sc;
        ctx.drawImage(bmp, px + ox, py + oy, dw, dh);
        ctx.restore();
        photoRect = { x: px, y: py, w: dw, h: dh };
      };

      const drawPhoto = (i: number, localT: number, hold: number, alpha: number, wholeOverride?: boolean, slot?: number | null) => {
        let bmp = imgAt(i);
        if (!bmp) return;
        // The drift runs to the end of the outgoing transition, so the
        // photograph never freezes while a dissolve or dip carries it out.
        // Dealt transitions run up to 0.44s; the quiet looks' crossfade is `fade`.
        const outDur = st.cut === "punch" ? 0.45 : fade;
        const drift = ease(localT / (hold + outDur));
        ctx.save();
        ctx.globalAlpha = alpha;

        // Ground first — the bars, the plate, or the light page.
        if (backdrop !== "scrim") {
          ctx.fillStyle = st.ground;
          ctx.fillRect(0, 0, W, H);
        }

        // Exteriors pull out to reveal where she sits; interiors push in to draw
        // you aboard. The move answers the subject rather than rotating at
        // random — that difference is most of what separates a film from a
        // slideshow.
        const out = isExterior(selectedPhotos[i]?.category);
        let k: number;
        if (st.cut === "punch") {
          // The punch: land tight, snap back most of the way in a third of a
          // second, then drift the rest. Reads as a cut with impact rather
          // than a slide — the grammar of a fast boat.
          const snap = ease(Math.min(1, localT / 0.45));
          const settle = 1 + st.zoom * 0.35 * (1 - drift);
          k = (1 + st.zoom) + (settle - (1 + st.zoom)) * snap;
        } else {
          const from = out ? 1 + st.zoom : 1;
          const to = out ? 1 : 1 + st.zoom;
          k = from + (to - from) * drift;
        }
        // A video clip carries its own motion — no drift or zoom on top.
        if (isClipAt(i)) k = 1;
        // The depth looks: a camera moves through the photograph instead of
        // the photograph being enlarged, on the same drift clock. Which move,
        // which way and how far is the engine's call, photograph by
        // photograph (it chose them when the depth was read, interiors and
        // exteriors each with their own rotation), so only the progress is
        // passed. The move is already in the canvas the engine hands back, so
        // the zoom here stays at 1. If the engine can't draw this photograph,
        // it falls through to the zoom.
        if (depth && !isClipAt(i) && bitmaps[i]) {
          const moved = depth.frame(i, bitmaps[i], drift);
          if (moved) { bmp = moved; k = 1; }
        }

        // Reel Service video-led: a video clip fills the whole frame. Its
        // frames already come cropped to 9:16 (a fallback still is cropped
        // here the same way). The photographs either side keep their own
        // framing; a crossfade between the two is a plain blend of two
        // full-frame pictures.
        if (clipFillFrame && isClipAt(i)) {
          const base = Math.max(W / bmp.width, H / bmp.height);
          const dw = bmp.width * base, dh = bmp.height * base;
          ctx.drawImage(bmp, (W - dw) / 2, (H - dh) * 0.4, dw, dh);
          photoRect = { x: 0, y: 0, w: W, h: H };
          ctx.restore();
          return;
        }

        // An inset look always shows the complete photograph — cropping a
        // 121-footer to a square to fill the window loses her bow and stern,
        // which is the opposite of what a gallery is for.
        // The Stack's hero and burst are always full-bleed — the framing chips
        // are hidden for it, so a "whole photo" choice left over from another
        // look must not leak in.
        // A placed photograph: whole, complete, in its third of the frame,
        // with the look's own ground around it. One at a time — the empty
        // ground either side of it is the effect, not a shortfall.
        if (slot !== null && slot !== undefined) {
          const b = slotRect(slot);
          const base = Math.min(b.w / bmp.width, b.h / bmp.height);
          // A touch of the look's own motion, kept small: the photograph has
          // a border of ground to grow into and must never crop against it.
          const zoom = base * (1 + (k - 1) * 0.3);
          const dw = bmp.width * zoom, dh = bmp.height * zoom;
          ctx.shadowColor = st.light ? "rgba(20,26,33,0.20)" : "rgba(0,0,0,0.50)";
          ctx.shadowBlur = (st.light ? 30 : 44) * sc;
          ctx.shadowOffsetY = (st.light ? 10 : 14) * sc;
          const px = b.x + (b.w - dw) / 2;
          const py = b.y + (b.h - dh) / 2;
          ctx.drawImage(bmp, px, py, dw, dh);
          photoRect = { x: px, y: py, w: dw, h: dh };
          ctx.restore();
          return;
        }

        const showWhole = wholeOverride ?? (backdrop === "inset" || (fit === "whole" && backdrop !== "letterbox" && !stacked));
        if (!showWhole) {
          // Cover the window.
          const base = Math.max(frame.w / bmp.width, frame.h / bmp.height);
          const zoom = base * k;
          const dw = bmp.width * zoom, dh = bmp.height * zoom;
          ctx.save();
          if (backdrop !== "scrim") {
            ctx.beginPath();
            ctx.rect(frame.x, frame.y, frame.w, frame.h);
            ctx.clip();
          }
          ctx.drawImage(bmp, frame.x + (frame.w - dw) / 2, frame.y + (frame.h - dh) / 2, dw, dh);
          ctx.restore();
          photoRect = { x: frame.x, y: frame.y, w: frame.w, h: frame.h };
        } else {
          // The whole photograph, complete, floated in the window.
          const bd = getBackdrop(i);
          if (bd) ctx.drawImage(bd, 0, 0, W, H);
          // The inset window already carries its page margin; a second one
          // inside it shrank the photograph for nothing.
          const margin = backdrop === "inset" ? 0 : 0.055 * Math.min(frame.w, frame.h);
          // The title photo on a reel keeps the top band for the name: the
          // whole photograph sits below it, and a tall one is scaled to fit
          // the room that leaves.
          const titled = i === 0 && topType && backdrop === "scrim";
          const top = titled ? H * 0.40 : frame.y + margin;
          const availH = titled ? H - top - margin : frame.h - margin * 2;
          const base = Math.min((frame.w - margin * 2) / bmp.width, availH / bmp.height);
          const zoom = base * (1 + (k - 1) * 0.45);
          const dw = bmp.width * zoom, dh = bmp.height * zoom;
          ctx.shadowColor = st.light ? "rgba(20,26,33,0.20)" : "rgba(0,0,0,0.45)";
          ctx.shadowBlur = (st.light ? 30 : 40) * sc;
          ctx.shadowOffsetY = (st.light ? 10 : 12) * sc;
          const px = frame.x + (frame.w - dw) / 2;
          const py = titled ? top + (availH - dh) / 2 : frame.y + (frame.h - dh) / 2;
          ctx.drawImage(bmp, px, py, dw, dh);
          photoRect = { x: px, y: py, w: dw, h: dh };
        }
        ctx.restore();
      };

      /**
       * The room caption.
       *
       * Bottom-left corner, small, wide-tracked, and on screen for as long as
       * the photograph is — it arrives with the photo and leaves with it,
       * riding the same crossfade. Skipped on the title photo, which already
       * has a name on it.
       */
      const drawRoomLabel = (i: number, localT: number, _hold: number, alpha: number, placed = false) => {
        if (!showLabels || i === 0) return;
        const label = roomLabel(selectedPhotos[i]?.category);
        if (!label) return;
        const a = alpha;
        if (a <= 0.01) return;

        // Big enough to read on a phone held at arm's length — 25px was not.
        const size = 38 * sc;
        const r = photoRect;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.textBaseline = "alphabetic";

        if (backdrop === "letterbox" || backdrop === "inset") {
          // The looks whose photograph never carries type keep that promise
          // for the caption too: it sits in the ground beneath the picture,
          // centred under it like a plate under a print, in the look's own
          // quiet color. No shadow — there's nothing to lift it off.
          // On a reel it sits just ABOVE the picture, in the band the title
          // had — under the picture on a 9:16 frame is Instagram's caption,
          // not ours.
          ctx.fillStyle = st.soft;
          ctx.font = `500 ${size}px ${sans}`;
          fillTrackedCentered(ctx, label, r.x + r.w / 2, topType ? r.y - 44 * sc : r.y + r.h + 58 * sc, 8 * sc);
        } else {
          // Bottom-left corner of the PICTURE, wherever it landed — a portrait
          // floated in the frame gets its caption at its own foot, not the
          // frame's. A full-bleed reel puts it top-left instead, in the same
          // band the title uses: the foot of a reel is Instagram's, not ours.
          const fullBleed = fit === "fill";
          const x = r.x + 44 * sc;
          const y = placed
            // A placed photograph carries its caption at its own foot,
            // wherever in the frame it landed — a fixed band at the top would
            // leave the words stranded above a bottom-third picture.
            ? r.y + r.h - 34 * sc
            : topType
              ? H * 0.16 + size
              : fullBleed ? H - 78 * sc : r.y + r.h - 40 * sc;
          // Just the words, on a soft shadow — no panel, no gradient. A tint
          // fading in and out under every photo pulled the eye off the boat.
          ctx.shadowColor = "rgba(0,0,0,0.8)";
          ctx.shadowBlur = 14 * sc;
          ctx.shadowOffsetY = 3 * sc;
          ctx.fillStyle = "#ffffff";
          ctx.font = `600 ${size}px ${sans}`;
          fillTrackedLeft(ctx, label, x, y, 6 * sc);
        }
        ctx.restore();
      };

      /** A hairline — one line, or two with a hair between them. */
      const drawRule = (cx: number, y: number, width: number, alpha: number, leftAligned: boolean) => {
        if (st.rule === "none") return;
        const x = leftAligned ? cx : cx - width / 2;
        // 2px, not a hair: H.264 at phone bitrates ate the 1.4px version and
        // every look that had a rule showed nothing.
        const h = Math.max(1.5, 2.2 * sc);
        ctx.globalAlpha = alpha * 0.7;
        ctx.fillStyle = st.light ? st.text : "#ffffff";
        ctx.fillRect(x, y, width, h);
        if (st.rule === "double") ctx.fillRect(x, y + 7 * sc, width, h);
        ctx.globalAlpha = alpha;
      };

      /**
       * The title.
       *
       * It is an overlay on a moving photograph, never a card of its own — the
       * seconds that decide whether a reel gets watched are too expensive to
       * spend on a logo. The boat is on screen from the first frame; the name
       * fades up over it.
       *
       * Each style sets the name differently:
       *   editorial — an italic lowercase lead-in against the name in caps,
       *               closed with a full stop. Reads as a statement.
       *   cinematic — caps, very wide, very light, down in the bar.
       *   gallery   — sentence case in a tight sans, under the photograph.
       *   classic   — title case, lower-left, over a double hairline.
       */
      const drawTitle = (alpha: number) => {
        if (alpha <= 0) return;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.textBaseline = "alphabetic";

        const leftAligned = st.align === "left";
        const pad = (leftAligned ? 76 : 70) * sc;
        const anchor = leftAligned ? frame.x + pad : W / 2;
        const maxW = W - pad * 2;
        const capSize = 27 * sc;

        // Gallery on film is the one composition where the type and the
        // photograph compete for the same page. Everywhere else the block
        // either sits ON the picture (scrim), or inside a bar the letterbox
        // was always going to leave empty, or — on a reel — in the top band
        // Instagram covers anyway. Here it is on screen for the whole film,
        // below the picture, so every pixel it takes is a pixel the
        // photograph never gets back. On that one layout alone the type is set
        // smaller and the gaps close up.
        const tightBlock = backdrop === "inset" && !topType;

        // A free subject with neither second line nor detail is a headline and
        // nothing else. The gap that would have carried the spec row — and the
        // rule that sits halfway along it — collapses in BOTH passes, so the
        // block measures as short as it draws instead of leaving a hole where
        // the boat's facts used to be.
        const collapseTrail = free && !spec && !where;

        // The block is measured once and drawn once, in two separate passes,
        // and the two have to agree: shrink a gap in the measure pass only and
        // the block is anchored as if it were short while it still draws long
        // — which walks the location line off the foot of the frame. So every
        // gap that differs between tight and loose lives here, read by both.
        // For a loose block each value is exactly what was hard-coded before,
        // so nothing moves on the other five looks.
        const gapNameToSpec = (tightBlock ? 56 : 84) * sc;  // name baseline to spec baseline
        const gapSpecTrail  = (tightBlock ? 18 : 26) * sc;  // spec baseline to location baseline
        const gapLeadToName = (tightBlock ? 12 : 20) * sc;  // lead-in to name
        const padLead       = (tightBlock ? 8 : 14) * sc;   // measure-pass allowances
        const padSpec       = (tightBlock ? 10 : 18) * sc;
        const padWhere      = (tightBlock ? 40 : 49) * sc;
        const footMargin    = (tightBlock ? 44 : 64) * sc;  // frame foot to block bottom

        const headFamily = st.serifHeadline ? `${serifFamily}, Georgia, serif` : sans;
        const headWeight = st.serifHeadline ? (st.headline === "caps" ? 400 : 600) : (st.headWeight ?? 600);

        // Long names step down rather than wrap into a wall of type.
        const nameSize = (name.length > 26 ? 76 : name.length > 16 ? 94 : 116) * sc
          * (tightBlock ? 0.82 : 1);
        const headText =
          st.headline === "caps" || st.headline === "editorial" ? name.toUpperCase()
          : st.headline === "title" ? name.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
          : name;

        // Ground the type — only where it's actually sitting on a photograph.
        if (backdrop === "scrim") {
          // Tinted to the ground, so a navy brand gets a navy scrim and the
          // Classic look keeps its warmth without a special case. Runs from
          // whichever edge the type sits against.
          // On a Stack the whole photograph starts at 40%; the scrim stops
          // short of it so the print isn't tinted.
          const g = topType
            ? ctx.createLinearGradient(0, 0, 0, H * (stacked ? 0.39 : 0.52))
            : ctx.createLinearGradient(0, H * 0.42, 0, H);
          g.addColorStop(0, rgba(st.ground, topType ? 0.78 : 0));
          g.addColorStop(1, rgba(st.ground, topType ? 0 : 0.84));
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, W, H);
        }

        const put = (text: string, x: number, y: number, track: number) => {
          if (leftAligned) fillTrackedLeft(ctx, text, x, y, track);
          else fillTrackedCentered(ctx, text, x, y, track);
        };

        ctx.font = `${headWeight} ${nameSize}px ${headFamily}`;
        // Measured with its tracking — Cinematic's wide caps grow a good 150px
        // on the way from measure to draw. Editorial's closing full stop is
        // reserved for too.
        const nameRoom = maxW - (st.headline === "editorial" ? nameSize * 0.3 : 0);
        const lines = wrapTracked(ctx, headText, nameRoom, st.headTrack * sc);

        // The block is measured before it's drawn, then placed as a whole. On a
        // photograph it sits against the bottom; where the type lives off the
        // picture — in a letterbox bar or under an inset — it hangs from the
        // frame's lower edge. Measuring first is what keeps a two-line name from
        // climbing back into the photograph.
        // The lead-in wraps like everything else — measured with its own
        // tracking so a long builder line can't spill off the frame.
        const leadIsItalic = st.headline === "editorial";
        const leadSize = leadIsItalic ? 44 * sc : capSize;
        const leadTrack = leadIsItalic ? 1 * sc : 8 * sc;
        ctx.font = leadIsItalic ? `italic 400 ${leadSize}px ${serifFamily}, Georgia, serif` : `600 ${leadSize}px ${sans}`;
        const leadLines = maker ? wrapTracked(ctx, leadIsItalic ? maker : maker.toUpperCase(), maxW, leadTrack) : [];
        const leadLineH = (leadIsItalic ? 46 * sc : capSize) + (leadIsItalic ? 6 : 10) * sc;
        const leadH = maker ? leadLineH * leadLines.length + padLead : 0;
        const nameH = lines.length * nameSize * 0.94;
        // The same breath between the name and the spec row whether a look
        // draws a rule in it or not — Cinematic's spec was landing on the
        // name's baseline.
        const ruleH = collapseTrail ? 0 : gapNameToSpec;
        ctx.font = `600 ${capSize}px ${sans}`;
        // Breaks only between facts, never inside one — "Flybridge Motor
        // Yacht" stays on a line together.
        const specLines = spec ? wrapSegments(ctx, specBits.map((b) => b.toUpperCase()), "   ·   ", maxW, 6 * sc) : [];
        const specLineH = capSize + 12 * sc;
        const specH = spec ? specLineH * specLines.length + padSpec : 0;
        const whereH = where ? padWhere : 0;
        const blockH = leadH + nameH + ruleH + specH + whereH;
        const offFrame = backdrop === "letterbox" || backdrop === "inset";
        // Every branch gives the FIRST baseline: the lead-in's if there is one,
        // otherwise the name's. The step from lead-in to name happens once,
        // below — not here as well. Two placements:
        //   reel — the block sits in the band under the top edge, from 16%
        //          down (Instagram's own overlay ends at 14%). Same for every
        //          look: over the sky on a full-bleed photo, in the top bar of
        //          a letterbox, at the head of the Gallery page.
        //   film — the foot, as before: against the photograph's bottom for a
        //          scrim, or hanging from the picture's lower edge when the
        //          type lives off the picture.
        const firstAscent = maker ? leadSize * 0.78 : nameSize * 0.82;
        const under = backdrop === "inset" ? photoRect.y + photoRect.h : frame.y + frame.h;
        // On a reel the block may never run into the picture: a three-line
        // name or a long builder line slides the whole block up as far as
        // Instagram's top overlay allows, and no further.
        const topCeiling = H * 0.14 + firstAscent;
        const topWanted = H * 0.16 + firstAscent;
        const topFloor = offFrame ? frame.y - 56 * sc : H; // window top, or no limit
        const topStart = Math.max(topCeiling, Math.min(topWanted, topFloor - blockH + firstAscent));
        // On a film the off-frame block is anchored to the FOOT of the frame and
        // grows upward, rather than hanging from the picture's lower edge. Two
        // reasons: hanging from the picture let a two-line name over a three-line
        // spec row push the location clean off the bottom of the screen, and with
        // the block now persistent it would jump between photographs of different
        // heights. Anchored, it sits still and can never leave the frame.
        // The anchor is unconditional: staying inside the frame beats clearing
        // the picture, because a location line that falls off the screen is gone
        // while one that sits close to the photograph is merely close. The window
        // is sized so an ordinary block clears it with room; only an unusually
        // tall one (a three-line vessel name over a four-line spec row) reaches
        // up as far as the print.
        const filmFloor = H - footMargin - blockH + firstAscent;
        let y = topType
          ? topStart
          : offFrame
            ? filmFloor
            : H - 140 * sc - blockH + (maker ? 0 : nameSize * 0.82);

        // Every baseline in the block, as an offset from the FIRST baseline.
        // The draw below places each line at y + its offset, and the Marquee
        // measures the block from the same offsets, so the two can't disagree.
        // (Each is the step the draw has always taken, written out once.)
        const leadCapH = leadIsItalic ? 46 * sc : capSize;
        const offName = maker ? leadLineH * (leadLines.length - 1) + leadCapH + gapLeadToName + nameSize * 0.82 : 0;
        const offNameLast = offName + nameSize * 0.94 * (lines.length - 1);
        const offAfterName = offNameLast + (collapseTrail ? 0 : gapNameToSpec);
        const offSpecLast = offAfterName + (spec ? specLineH * (specLines.length - 1) : 0);
        const offWhere = offAfterName + (spec ? specLineH * (specLines.length - 1) + capSize + gapSpecTrail : 0);
        const leadFont = leadIsItalic ? `italic 400 ${leadSize}px ${serifFamily}, Georgia, serif` : `600 ${leadSize}px ${sans}`;
        const nameFont = `${headWeight} ${nameSize}px ${headFamily}`;
        const specFont = `600 ${capSize}px ${sans}`;
        const whereFont = `500 ${23 * sc}px ${sans}`;
        const nameLine = (li: number) =>
          st.headline === "editorial" && li === lines.length - 1 ? `${lines[li]}.` : lines[li];

        // The Marquee: the block is centred between the two photographs on its
        // DRAWN height — the first line's ink top to the last line's ink foot,
        // measured with the fonts the draw uses — so the gap from the top
        // photo to the type equals the gap from the type to the bottom photo,
        // and the hairlines on the photo edges sit at equal distances from it.
        // A block too tall for the band (a three-line name over a long spec
        // row) is scaled down about that centre rather than allowed to spill
        // onto the photographs. measureText ignores the transform.
        if (titleBand) {
          const minGap = 20 * sc;
          ctx.font = maker ? leadFont : nameFont;
          const firstText = maker && leadLines.length ? leadLines[0] : lines.length ? nameLine(0) : "";
          const inkTop = ctx.measureText(firstText).actualBoundingBoxAscent || firstAscent;
          let lastOff: number;
          let lastText: string;
          if (where) { ctx.font = whereFont; lastOff = offWhere; lastText = where.toUpperCase(); }
          else if (spec && specLines.length) { ctx.font = specFont; lastOff = offSpecLast; lastText = specLines[specLines.length - 1]; }
          else { ctx.font = nameFont; lastOff = offNameLast; lastText = lines.length ? nameLine(lines.length - 1) : ""; }
          const inkFoot = Math.max(0, ctx.measureText(lastText).actualBoundingBoxDescent || 0);
          const drawnH = inkTop + lastOff + inkFoot;
          const mid = (titleBand.top + titleBand.bottom) / 2;
          const room = Math.max(1, titleBand.bottom - titleBand.top - minGap * 2);
          const fitK = Math.min(1, room / Math.max(1, drawnH));
          if (fitK < 1) {
            ctx.translate(anchor, mid);
            ctx.scale(fitK, fitK);
            ctx.translate(-anchor, -mid);
          }
          y = mid - drawnH / 2 + inkTop;
        }

        if (maker) {
          // The lead-in above the name — italic for Editorial, tracked caps
          // for the rest — one line or several, never past the edge.
          ctx.fillStyle = st.accent;
          ctx.font = leadFont;
          leadLines.forEach((ln, li) => put(ln, anchor, y + li * leadLineH, leadTrack));
        }

        ctx.fillStyle = st.text;
        ctx.font = nameFont;
        // Editorial closes the name with a full stop — the detail that turns a
        // label into a statement.
        for (let li = 0; li < lines.length; li++) {
          put(nameLine(li), anchor, y + offName + li * nameSize * 0.94, st.headTrack * sc);
        }

        // The same distance from the name's baseline to the spec's, rule or no
        // rule — the rule sits halfway along it. Nothing follows a collapsed
        // free card, so it draws neither (and measured neither, above).
        if (!collapseTrail && st.rule !== "none") {
          drawRule(anchor, y + offNameLast + gapNameToSpec / 2, leftAligned ? 108 * sc : 96 * sc, alpha, leftAligned);
        }

        if (spec) {
          ctx.fillStyle = st.quiet;
          ctx.font = specFont;
          specLines.forEach((ln, li) => put(ln, anchor, y + offAfterName + li * specLineH, 6 * sc));
        }

        if (where) {
          ctx.fillStyle = st.soft;
          ctx.font = whereFont;
          put(where.toUpperCase(), anchor, y + offWhere, 5 * sc);
        }
        ctx.restore();
      };

      const drawEndCard = (alpha: number) => {
        // Shared with the admin In Review reel (src/lib/reelEndCard.ts).
        drawReelEndCard(ctx, { W, H, sc, alpha, st, serifFamily, sans, name, builder, logo, yp, photographed: photographedByUs, broker, card });
      };

      /**
       * Underway's join choice, between two photographs (`from` going out,
       * `to` coming in), keeping `tr`'s length so the timeline never moves:
       *  - outside ↔ inside the boat (either way): a dip to the ground;
       *  - out of a photograph whose camera glided: a soft wipe travelling
       *    the way it was gliding;
       *  - otherwise a dissolve (with the sample's smoothstep curve).
       * Without depth (the flat-zoom fallback) there is no glide, so it is a
       * dip or a dissolve. Shared by Underway's joins, Stack Underway's
       * joins and Stack Underway's band swaps (see `joinFor`, `drawStack`).
       */
      const variedJoin = (from: number, to: number, tr: Transition): Transition => {
        if (isExterior(selectedPhotos[from]?.category) !== isExterior(selectedPhotos[to]?.category)) {
          return { ...tr, type: "dip", timing: "smooth" };
        }
        const went = depth ? depth.info(from) : null;
        if (went && went.move === "glide") {
          return { ...tr, type: "softwipe", dir: went.sign > 0 ? "right" : "left", timing: "smooth" };
        }
        return { ...tr, type: "dissolve", timing: "smooth" };
      };

      /**
       * The Stack: three horizontal bands, one swapping per beat with a whip.
       *
       * The bands fill the whole height. There's no type in this phase, so
       * Instagram's safe zone doesn't apply — and three 1.7:1 bands show a
       * 3:2 photograph with only a sliver off the top and bottom, which is as
       * close to whole as a vertical frame can get three landscapes.
       */
      const stackTop = 0;
      const stackBottom = H;
      const stackGap = 6 * sc;
      const rowH = (stackBottom - stackTop - stackGap * 2) / 3;
      const rowRect = (r: number) => ({ x: 0, y: stackTop + r * (rowH + stackGap), w: W, h: rowH });

      /** The whole stack's opacity while a transition is carrying it in or out. */
      let stackAlpha = 1;

      type Rect = { x: number; y: number; w: number; h: number };

      /**
       * One photograph covering a band, shifted by (dx, dy), zoomed, at
       * `alpha`, optionally smeared along the axis it's moving on, and
       * optionally clipped to a sub-rectangle (for the wipe).
       */
      const drawBand = (
        index: number, r: Rect, dx: number, dy: number, zoom: number, alpha: number,
        smear: number, axis: "x" | "y", clip?: Rect, depthU?: number,
      ) => {
        const photo = bitmaps[index];
        if (!photo) return;
        let bmp: ImageBitmap | HTMLCanvasElement | OffscreenCanvas = photo;
        // Stack Underway's main band: the depth engine's frame of this
        // photograph at `depthU` along its move, in place of the push. The
        // frame is the photograph's own size and every pixel of it lies
        // inside the photograph (the engine's overscan), so covering the band
        // with it, exactly as the bitmap would, never shows past the
        // photograph's edge. Unprepared (depth unreadable) → the push.
        if (depth && depthU !== undefined) {
          const moved = depth.frame(index, photo, depthU);
          if (moved) { bmp = moved; zoom = 1; }
        }
        const base = Math.max(r.w / bmp.width, r.h / bmp.height) * zoom;
        const dw = bmp.width * base, dh = bmp.height * base;
        const x = r.x + (r.w - dw) / 2 + dx, y = r.y + (r.h - dh) / 2 + dy;
        ctx.save();
        ctx.beginPath();
        const c = clip ?? r;
        ctx.rect(Math.max(r.x, c.x), Math.max(r.y, c.y), Math.min(r.w, c.w), Math.min(r.h, c.h));
        ctx.clip();
        const a = stackAlpha * alpha;
        if (smear > 0.5) {
          // A directional smear — the frame is moving too fast to resolve.
          // Three copies spread along the motion axis; cheap and convincing.
          const sx = axis === "x" ? smear : 0, sy = axis === "y" ? smear : 0;
          ctx.globalAlpha = a * 0.36;
          ctx.drawImage(bmp, x - sx, y - sy, dw, dh);
          ctx.drawImage(bmp, x + sx, y + sy, dw, dh);
          ctx.globalAlpha = a * 0.5;
          ctx.drawImage(bmp, x, y, dw, dh);
        } else {
          ctx.globalAlpha = a;
          ctx.drawImage(bmp, x, y, dw, dh);
        }
        ctx.restore();
      };

      /**
       * One band of a Stack run (or a Logo stack, Nov 7) at `t` seconds into
       * the run: the photograph settled in `rect`, or the swap bringing the
       * next one in, in the move it was dealt. `main` is Stack Underway's main
       * band (depth and Underway's joins) — false everywhere else.
       */
      const drawStackRow = (events: StackEvent[], r: number, rect: Rect, runEnd: number, t: number, main: boolean) => {
        const state = rowState(events, r, t);
        if (!state) return;
        const p = state.progress;
        // Each band drifts in over its whole life — the same push every
        // time, finishing just as it leaves — so it reads as intent rather
        // than a shuffle.
        const life = Math.max(0.3, (state.until ?? runEnd) - state.since);
        const settle = Math.min(1, (t - state.since) / life);
        const zoom = 1 + 0.06 * settle;
        // Stack Underway: the main band's photographs take the depth move
        // on the same clock as the push (over the band's whole life); the
        // outgoing one holds where its move ended. Undefined elsewhere —
        // plain Stack, and the top and bottom bands, keep the push.
        const mainDepth = !!depth && st.stackDepth === "main" && main;
        const du = mainDepth ? ease(settle) : undefined;
        const duPrev = mainDepth ? 1 : undefined;
        if (p >= 1) {
          drawBand(state.index, rect, 0, 0, zoom, 1, 0, "x", undefined, du);
          return;
        }
        const prev = state.prevIndex;
        // Stack Underway's swaps take Underway's joins, clipped to the
        // band and on the swap's own clock (same length as Stack's swap):
        // the main band gets the full choice — a dip between outside and
        // inside, a soft wipe after a glide, else a dissolve; the top and
        // bottom bands (no depth, so no glide) dip between outside and
        // inside and otherwise keep the move Stack dealt them. The bands
        // filling in at the start of a run (nothing to swap from) keep
        // Stack's whip-in. Plain Stack never comes here.
        if (st.stackDepth === "main" && st.joins === "varied" && prev !== null) {
          const choice = variedJoin(prev, state.index, { type: "dissolve", dur: SWAP_DUR, dir: "left" });
          if (main || choice.type === "dip") {
            const bandIdx = state.index;
            if (choice.type === "softwipe" && !bandScratch) bandScratch = document.createElement("canvas");
            ctx.save();
            ctx.beginPath();
            ctx.rect(rect.x, rect.y, rect.w, rect.h);
            ctx.clip();
            ctx.globalAlpha = stackAlpha;
            drawTransition(
              ctx, W, H, choice, p, st.ground,
              (a) => drawBand(prev, rect, 0, 0, 1.06, a, 0, "x", undefined, duPrev),
              (a) => drawBand(bandIdx, rect, 0, 0, zoom, a, 0, "x", undefined, du),
              false, bandScratch,
            );
            ctx.restore();
            return;
          }
        }
        // The swap, in the move this event was dealt.
        const e = whipEase(p);
        switch (state.move) {
          case "fade": {
            if (prev !== null) drawBand(prev, rect, 0, 0, 1.06, 1, 0, "x", undefined, duPrev);
            drawBand(state.index, rect, 0, 0, zoom, ease(p), 0, "x", undefined, du);
            break;
          }
          case "wipe": {
            // A hard edge sweeping across the band, with a light seam.
            if (prev !== null) drawBand(prev, rect, 0, 0, 1.06, 1, 0, "x", undefined, duPrev);
            const wx = rect.w * ease(p);
            drawBand(state.index, rect, 0, 0, zoom, 1, 0, "x", { x: rect.x, y: rect.y, w: wx, h: rect.h }, du);
            if (p > 0.02 && p < 0.98) {
              ctx.save(); ctx.globalAlpha = stackAlpha * 0.6; ctx.fillStyle = "#ffffff";
              ctx.fillRect(rect.x + wx - 1.2 * sc, rect.y, 2.4 * sc, rect.h); ctx.restore();
            }
            break;
          }
          case "up":
          case "down": {
            // A vertical push inside the band — no smear, the band is short.
            const sign = state.move === "up" ? -1 : 1;
            if (prev !== null) drawBand(prev, rect, 0, sign * rect.h * e, 1.06, 1, 0, "y", undefined, duPrev);
            drawBand(state.index, rect, 0, sign * rect.h * (e - 1), zoom, 1, 0, "y", undefined, du);
            break;
          }
          default: {
            // The whip, left or right, under a motion smear.
            const sign = state.move === "left" ? -1 : 1;
            const smear = 90 * sc * Math.sin(Math.PI * p);
            if (prev !== null) drawBand(prev, rect, sign * W * e, 0, 1.06, 1, smear, "x", undefined, duPrev);
            drawBand(state.index, rect, sign * W * (e - 1), 0, zoom, 1, smear, "x", undefined, du);
          }
        }
      };

      /** A stack run at `t` seconds into the run; `runEnd` is its hold. */
      const drawStack = (events: StackEvent[], runEnd: number, t: number, alpha: number) => {
        stackAlpha = alpha;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = st.ground;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
        for (let r = 0; r < 3; r++) drawStackRow(events, r, rowRect(r), runEnd, t, r === STACK_MAIN_ROW);
        // Hairline seams between the bands — the ground shows through the gap,
        // and a thin light rule keeps the three from reading as one collage.
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = "rgba(255,255,255,0.10)";
        for (let r = 1; r < 3; r++) ctx.fillRect(0, rowRect(r).y - stackGap, W, stackGap);
        ctx.restore();
        stackAlpha = 1;
      };

      /**
       * Logo stack (Nov 7): Stack's band swaps in the top and bottom bands
       * (rows 0 and 1 of the unit's events), the logo band between them,
       * unchanging. No seams: the plate's own edge divides the frame. With
       * the safe zone on, the frame outside the bands is the band color too
       * (one framed composition, not a letterbox); every swap is clipped to
       * its band (drawBand), so nothing moves into the overlay areas.
       */
      const drawLogoStack = (events: StackEvent[], runEnd: number, t: number, alpha: number) => {
        stackAlpha = alpha;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = logoStackOpts.safeZone ? lsPlate : st.ground;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
        drawStackRow(events, 0, lsBands.top, runEnd, t, false);
        drawStackRow(events, 1, lsBands.bottom, runEnd, t, false);
        drawLogoStackMiddle(ctx, lsBands.mid, { W, sc, alpha, plate: lsPlate, logo: lsMark, text: lsLine, sans });
        stackAlpha = 1;
      };

      /**
       * The Marquee: a split screen that stays put while things move inside it.
       *
       * Top band — the hero photographs, one at a time, cropped to fill the
       * band, each held for an equal share of the reel under the same slow
       * drift the brochure looks use (exteriors pull out, interiors push in),
       * dissolving softly into the next. `still` (Marquee Still): the cover
       * alone, cropped the same way, with no drift, zoom or crossfade at all.
       *
       * Middle band — the ground, with the title block centred on it (drawn
       * by drawTitle, so the fonts, casing and brand colors are the look's
       * own) and an accent hairline on its top and bottom edges. Static; the
       * type fades up over the first 0.6s and stays.
       *
       * Bottom band — the rest of the boat, one photograph at a time, each
       * held for an equal share of the reel under a gentler drift than the top
       * band's. It follows the Framing chips: "whole" (the default) shows the
       * complete photograph, contained in the band on the same blurred
       * backdrop the other looks use (a 3:2 landscape fills it exactly); "fill"
       * crops it to cover the band. The top band is always cropped to fill. Each cut is the move the planner
       * dealt for it (`moves`: crossfade, push left, push up, wipe with an
       * accent line on its edge, or zoom-dissolve), about 0.6s, and everything
       * is clipped to the band so nothing spills into the title.
       */
      const MQ_HERO_FADE = 1.0;
      /** The bottom band's drift, as a share of the look's zoom — gentler than the top's. */
      const MQ_BOTTOM_DRIFT = 0.4;
      /** Zoom-dissolve: the incoming photograph starts this much larger. */
      const MQ_ZOOM_FROM = 1.08;
      const mqBottomH = mq.bottomH;

      const drawMarquee = (
        hero: number[], bottom: number[], moves: MarqueeMove[], hold: number, local: number, alpha: number, still: boolean,
        bStarts: number[], bLens: number[],
      ) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = st.ground;
        ctx.fillRect(0, 0, W, H);

        // Top band.
        const bandH = mq.heroEnd - mq.top;
        const hN = hero.length;
        if (hN > 0 && bandH > 0) {
          const seg = hold / hN;
          const xf = Math.min(MQ_HERO_FADE, seg * 0.4);
          const drawHero = (slot: number, a: number) => {
            const i = hero[slot];
            const bmp = bitmaps[i];
            if (!bmp || a <= 0) return;
            // The drift runs on through the next dissolve, so the photograph
            // never freezes while it is being carried out. A still band has
            // no drift: the cover sits at its plain cover crop throughout.
            let k = 1;
            if (!still) {
              const drift = ease((local - slot * seg) / (seg + xf));
              const out = isExterior(selectedPhotos[i]?.category);
              const from = out ? 1 + st.zoom : 1;
              const to = out ? 1 : 1 + st.zoom;
              k = from + (to - from) * drift;
            }
            // Cover the band; the source rectangle does the cropping and the
            // zoom, so nothing needs a clip.
            const scale = Math.max(W / bmp.width, bandH / bmp.height) * k;
            const sw = W / scale, sh = bandH / scale;
            ctx.globalAlpha = alpha * a;
            ctx.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, mq.top, W, bandH);
          };
          const j = still ? 0 : Math.min(hN - 1, Math.max(0, Math.floor(local / seg)));
          const into = local - j * seg;
          if (!still && j > 0 && into < xf) {
            drawHero(j - 1, 1);
            drawHero(j, ease(into / xf));
          } else {
            drawHero(j, 1);
          }
        }

        // Bottom band.
        const bN = bottom.length;
        if (bN > 0 && mqBottomH > 0) {
          // Each turn's start and length come from the planner: equal shares,
          // except a video clip's turn, which is exactly its own length.
          const startOf = (slot: number) => bStarts[slot] ?? (hold / bN) * slot;
          const lenOf = (slot: number) => bLens[slot] ?? hold / bN;
          let j = 0;
          for (let q = 1; q < bN; q++) if (local >= startOf(q)) j = q;
          const xf = Math.min(MARQUEE_BOTTOM_XF, lenOf(j) * 0.4);
          const bz = st.zoom * MQ_BOTTOM_DRIFT;
          const whole = fit === "whole";
          /**
           * One bottom photograph in the band, offset by (dx, dy), scaled by
           * `extra` on top of its drift. Fill: cover-cropped. Whole: its
           * blurred backdrop cover-cropped to the band, the complete photograph
           * contained on it — the drift damped as the other looks damp it, and
           * scaled so it never grows past the band (a 3:2 frame stays whole).
           */
          const drawBottom = (slot: number, a: number, dx: number, dy: number, extra: number) => {
            const i = bottom[slot];
            const bmp = imgAt(i);
            if (!bmp || a <= 0) return;
            const drift = ease((local - startOf(slot)) / (lenOf(slot) + xf));
            const out = isExterior(selectedPhotos[i]?.category);
            const from = out ? 1 + bz : 1;
            const to = out ? 1 : 1 + bz;
            // A video clip carries its own motion — no drift on top.
            const k = isClipAt(i) ? 1 : from + (to - from) * drift;
            const y0 = mq.bottomTop + dy;
            ctx.globalAlpha = alpha * a;
            if (!whole) {
              const scale = Math.max(W / bmp.width, mqBottomH / bmp.height) * k * extra;
              const sw = W / scale, sh = mqBottomH / scale;
              ctx.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, dx, y0, W, mqBottomH);
              return;
            }
            const bd = getBackdrop(i);
            if (bd) {
              const bs = Math.max(W / bd.width, mqBottomH / bd.height);
              const bw = W / bs, bh = mqBottomH / bs;
              ctx.drawImage(bd, (bd.width - bw) / 2, (bd.height - bh) / 2, bw, bh, dx, y0, W, mqBottomH);
            }
            const damp = 0.45;
            const kw = ((1 + (k - 1) * damp) / (1 + bz * damp)) * extra;
            const scale = Math.min(W / bmp.width, mqBottomH / bmp.height) * kw;
            const dw = bmp.width * scale, dh = bmp.height * scale;
            ctx.drawImage(bmp, dx + (W - dw) / 2, y0 + (mqBottomH - dh) / 2, dw, dh);
          };
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, mq.bottomTop, W, mqBottomH);
          ctx.clip();
          const into = local - startOf(j);
          if (j > 0 && into < xf) {
            const p = ease(into / xf);
            const move = moves[j - 1] ?? "crossfade";
            if (move === "push-left") {
              drawBottom(j - 1, 1, -W * p, 0, 1);
              drawBottom(j, 1, W * (1 - p), 0, 1);
            } else if (move === "push-up") {
              drawBottom(j - 1, 1, 0, -mqBottomH * p, 1);
              drawBottom(j, 1, 0, mqBottomH * (1 - p), 1);
            } else if (move === "wipe") {
              // A hard edge sweeping left to right, the new photograph behind
              // it, a thin accent line riding the edge.
              const edge = W * p;
              drawBottom(j - 1, 1, 0, 0, 1);
              ctx.save();
              ctx.beginPath();
              ctx.rect(0, mq.bottomTop, edge, mqBottomH);
              ctx.clip();
              drawBottom(j, 1, 0, 0, 1);
              ctx.restore();
              const lw = Math.max(2, 4 * sc);
              ctx.globalAlpha = alpha;
              ctx.fillStyle = st.accent;
              ctx.fillRect(edge - lw / 2, mq.bottomTop, lw, mqBottomH);
            } else if (move === "zoom") {
              drawBottom(j - 1, 1, 0, 0, 1);
              drawBottom(j, p, 0, 0, MQ_ZOOM_FROM + (1 - MQ_ZOOM_FROM) * p);
            } else {
              drawBottom(j - 1, 1, 0, 0, 1);
              drawBottom(j, p, 0, 0, 1);
            }
          } else {
            drawBottom(j, 1, 0, 0, 1);
          }
          ctx.restore();
        }

        // The middle band's edges: accent hairlines at the title's rule
        // weight, so they survive the encode.
        const hl = Math.max(1.5, 2.2 * sc);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = st.accent;
        ctx.fillRect(0, mq.heroEnd - hl / 2, W, hl);
        ctx.fillRect(0, mq.bottomTop - hl / 2, W, hl);
        ctx.restore();

        drawTitle(alpha * ease(local / 0.6));
      };

      const drawWatermark = () => {
        ctx.save();
        ctx.translate(W / 2, H / 2);
        ctx.rotate(-Math.PI / 6);
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = st.light ? "rgba(20,26,33,0.26)" : "rgba(255,255,255,0.30)";
        ctx.font = `600 ${120 * sc}px ${serifFamily}, Georgia, serif`;
        ctx.fillText("Preview", 0, -24 * sc);
        ctx.font = `500 ${30 * sc}px ${sans}`;
        ctx.fillText("Included with every Portal plan", 0, 48 * sc);
        ctx.restore();
      };

      // The title: up quickly over the opening push, then held — a name
      // that's only legible for a second reads as a glitch, not a title.
      // Gone just before the cut. A punch look brings it in faster.
      const titleAlpha = (local: number, hold: number) => {
        const quick = st.cut === "punch";
        const tIn = ease((local - (quick ? 0.15 : 0.3)) / (quick ? 0.35 : 0.6));
        const tOut = 1 - ease((local - (hold - (quick ? 0.35 : 0.7))) / (quick ? 0.3 : 0.6));
        return Math.min(tIn, tOut);
      };

      /**
       * Logo bookends (Nov 25): the logo centred on its own color, nothing
       * else. If its image couldn't be loaded the frame is the color alone.
       */
      const bookendGround = bookends?.ground ?? st.ground;
      const drawBookend = (side: "open" | "close", alpha: number) => {
        const img = side === "open" || (bookends && bookends.closeUrl === bookends.openUrl) ? bookendOpenBmp : bookendCloseBmp;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = bookendGround;
        ctx.fillRect(0, 0, W, H);
        if (img && img.width > 0 && img.height > 0) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          const r = bookendLogoRect(W, H, img.width, img.height);
          ctx.drawImage(img, r.x, r.y, r.w, r.h);
        }
        ctx.restore();
      };
      // The first CONTENT unit — where the title lives. Unit 0 is the opening
      // bookend when bookends are on.
      const titleK = units[0]?.kind === "bookend" ? 1 : 0;

      /**
       * One unit of the film, whole-frame, at the opacity it's given. Every
       * transition is built from two of these — the outgoing and the incoming
       * — so a stack run, a photograph and the end card all cut the same way.
       */
      const drawUnit = (k: number, alpha: number, t: number) => {
        const u = units[k];
        const local = t - starts[k];
        if (u.kind === "bookend") {
          drawBookend(u.side, alpha);
          return;
        }
        if (u.kind === "photo") {
          // In a Stack, every full-frame photograph — hero included — is
          // shown whole: a horizontal floats complete on a soft plate, a
          // vertical fills the frame.
          const whole = stacked && !u.burst ? true : undefined;
          if (u.placed && u.placed.length > 0) {
            // A wall: every photograph that has landed so far stays put, and
            // only the newest one moves. Drawn oldest first so the arriving
            // one passes over the settled ones, never under.
            u.placed.forEach((pp: PlacedPhoto, idx: number) => {
              const arriving = idx === u.placed!.length - 1;
              drawPlaced(pp, arriving ? local : Infinity, alpha, arriving ? pp.move : "fade", pp.arrive);
            });
          } else {
            drawPhoto(u.index, local, u.hold, alpha, whole, u.slot);
          }
          // Where the type lives off the picture — Gallery's page, Cinematic's
          // bar — it stays up for the whole reel: every frame a captioned
          // print, rather than a name that leaves and a page left empty.
          // On a full-bleed look it belongs to the opening frame only.
          // Wherever the type lives OFF the picture — Gallery's page, Cinematic's
          // bar — it stays up for the whole film, on a reel and on a film alike.
          // It used to be reels only, which left a Gallery film showing its name
          // on frame one and then a third of the page empty for the rest.
          const persistent = backdrop === "inset" || backdrop === "letterbox";
          if (k === titleK) {
            const a = persistent ? ease((local - 0.3) / 0.6) : titleAlpha(local, u.hold);
            drawTitle(a * alpha);
          } else if (persistent) {
            drawTitle(alpha);
          }
          // Burst frames are too quick to read a caption on.
          // A wall has three photographs on screen; one caption could only be
          // ambiguous, so the wall goes uncaptioned.
          else if (!u.burst && !stacked && !u.placed) drawRoomLabel(u.index, local, u.hold, alpha, u.slot !== null && u.slot !== undefined);
        } else if (u.kind === "stack") {
          drawStack(u.events, u.hold, local, alpha);
        } else if (u.kind === "marquee") {
          drawMarquee(u.hero, u.bottom, u.moves, u.hold, local, alpha, !!u.still, u.bottomStarts, u.bottomLens);
        } else if (u.kind === "logostack") {
          drawLogoStack(u.events, u.hold, local, alpha);
        } else if (u.kind === "blurscroll") {
          if (bsLayout) {
            drawBlurScroll(ctx, {
              W, H, sc, local, hold: u.hold, alpha, ground: st.ground,
              layout: bsLayout, images: bitmaps, backgrounds: blurBgs, bgEvery: u.bgEvery,
            });
          }
        } else {
          drawEndCard(alpha);
        }
      };

      /**
       * When each clip plays: its unit's start on a single-photo look, its
       * bottom-band turn on a Marquee. Before each frame is drawn, every clip
       * on screen is moved to the frame for this instant (awaited here, since
       * drawing is synchronous); a clip still on screen after its turn — being
       * carried out by a transition — holds its last frame. A second and a
       * half after its turn it's released: decoder, cache and canvases.
       */
      const clipSpans: { i: number; start: number; len: number; tail?: number }[] = [];
      units.forEach((u, k) => {
        if (u.kind === "photo" && clipReaders[u.index]) clipSpans.push({ i: u.index, start: starts[k], len: u.hold, tail: selectedPhotos[u.index]?.clip?.tailSec ?? 0 });
        if (u.kind === "marquee") {
          u.bottom.forEach((i, slot) => {
            if (clipReaders[i]) clipSpans.push({ i, start: starts[k] + u.bottomStarts[slot], len: u.bottomLens[slot] });
          });
        }
      });
      const CLIP_RELEASE_AFTER = 1.5;

      /**
       * Underway's joins. The planner gave every join the same dissolve
       * length; what KIND of join it is gets decided here, as it is drawn,
       * because the wipe depends on the move the engine chose for the
       * outgoing photograph. Between two full-frame photographs only, by
       * `variedJoin` (dip between outside and inside, soft wipe after a
       * glide, else dissolve). A join into or out of a video clip, and into
       * the end card, keeps the look's ordinary dissolve. The title
       * photograph is a photograph like any other here — its own title
       * timing is unchanged.
       *
       * Stack Underway: every join between two units takes the same choice,
       * keeping the length Stack dealt it (so the timeline is Stack's). A
       * stack run is judged by its main (middle) band — the photograph it
       * opens on coming in, the one it ends on going out. Into or out of the
       * end card, an ordinary dissolve. Plain Stack and every other look get
       * `tr` back untouched.
       */
      const mainOf = (u: (typeof units)[number], end: "in" | "out"): number | null => {
        if (u.kind === "photo") return u.index;
        if (u.kind !== "stack") return null;
        let found: number | null = null;
        for (let i = 0; i < u.events.length; i++) {
          if (u.events[i].row !== STACK_MAIN_ROW) continue;
          found = u.events[i].index;
          if (end === "in") break;
        }
        return found;
      };
      const joinFor = (k: number, tr: Transition): Transition => {
        // Reel Service video-led: every join is the planned smooth crossfade —
        // no dips or soft wipes from Underway's varied joins.
        const ua = units[k - 1], ub = units[k];
        // Logo bookends: always the plain dissolve they were planned with,
        // whatever the look (like a join into the end card).
        if (ua.kind === "bookend" || ub.kind === "bookend") return { ...tr, type: "dissolve", timing: undefined };
        if (auto?.clipJoin) return tr;
        if (st.joins !== "varied") return tr;
        if (st.stackDepth === "main") {
          if (ua.kind === "end" || ub.kind === "end") return { ...tr, type: "dissolve", timing: undefined };
          const from = mainOf(ua, "out"), to = mainOf(ub, "in");
          if (from === null || to === null) return { ...tr, type: "dissolve", timing: "smooth" };
          return variedJoin(from, to, tr);
        }
        if (ua.kind !== "photo" || ub.kind !== "photo") return tr;
        if (ua.burst || ub.burst || (ua.placed && ua.placed.length > 0) || (ub.placed && ub.placed.length > 0)) return tr;
        if ((ua.slot !== null && ua.slot !== undefined) || (ub.slot !== null && ub.slot !== undefined)) return tr;
        if (isClipAt(ua.index) || isClipAt(ub.index)) return tr;
        return variedJoin(ua.index, ub.index, tr);
      };

      for (let f = 0; f < totalFrames; f++) {
        if (cancelRef.current) { await output.cancel(); setPhase("idle"); return; }
        const t = f / FPS;
        for (let c = 0; c < clipSpans.length; c++) {
          const sp = clipSpans[c];
          const r = clipReaders[sp.i];
          if (!r) continue;
          // `tail` (Reel Service only): keep it moving through its crossfade out.
          if (t >= sp.start - 1e-6 && t <= sp.start + sp.len + (sp.tail ?? 0) + 1e-6) await r.advance(t - sp.start);
          else if (t > sp.start + sp.len + Math.max(CLIP_RELEASE_AFTER, (sp.tail ?? 0) + 0.5)) r.release();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = st.ground;
        ctx.fillRect(0, 0, W, H);

        // Which unit owns this instant — and are we inside the transition
        // that brought it in?
        let k = units.length - 1;
        while (k > 0 && t < starts[k]) k--;
        const tr = k > 0 ? transitions[k - 1] : null;
        if (tr && tr.dur > 0 && t < starts[k] + tr.dur) {
          const p = (t - starts[k]) / tr.dur;
          // Do the two frames cover the same pixels? A photograph placed in a
          // third does not, and the dissolve has to fade both at once when so.
          const placedAt = (j: number) => {
            const u = units[j];
            if (u.kind !== "photo") return false;
            if (u.placed && u.placed.length > 0) return true;
            return u.slot !== null && u.slot !== undefined;
          };
          // A logo bookend fades against the ground too: the frame next to it
          // may not cover every pixel (a whole photo on a plain ground, an
          // inset page), and its own color must not linger round the edges.
          const disjoint = placedAt(k) || placedAt(k - 1) || units[k].kind === "bookend" || units[k - 1].kind === "bookend";
          const join = joinFor(k, tr);
          if (join.type === "softwipe" && !joinScratch) joinScratch = document.createElement("canvas");
          drawTransition(ctx, W, H, join, p, st.ground, (a) => drawUnit(k - 1, a, t), (a) => drawUnit(k, a, t), disjoint, joinScratch);
        } else {
          drawUnit(k, 1, t);
        }

        // The flash on a hard cut — white, a tenth of a second, gone.
        const flash = flashAlpha(t, flashes);
        if (flash > 0) {
          ctx.save();
          ctx.globalAlpha = flash;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, W, H);
          ctx.restore();
        }
        if (watermark) drawWatermark();

        await source.add(t, 1 / FPS);
        if (f % 6 === 0) setProgress(Math.round((f / totalFrames) * 100));
      }

      await output.finalize();
      const buffer = (output.target as InstanceType<typeof mb.BufferTarget>).buffer;
      if (!buffer) throw new Error("The video came back empty.");
      const blob = new Blob([buffer], { type: "video/mp4" });
      const url = URL.createObjectURL(blob);
      // With bookends, the saved video's still is taken a second into the
      // first photograph, not on the logo.
      const posterSec = units[0]?.kind === "bookend" ? BOOKEND_OPEN_SEC + SPEC[format].fade + 1.0 : undefined;
      setResult({ url, blob, format, seconds: Math.round(total), duration: total, renderId, music: musicLabel, posterSec });
      setProgress(100);
      setPhase("done");
      // What was made, not what was selected: the look, the shape and the
      // running time of the film that actually exists.
      track("render", {
        format,
        look: styleKey,
        reelLength: format === "reel" ? length : null,
        fit,
        // Photographs only — clips aren't photos. (A clip count would need
        // a new reel_events column; see where-we-are.)
        photoCount: selectedPhotos.filter((p) => !p.clip).length,
        seconds: Math.round(total),
        ypBrand,
        renderMs: Date.now() - startedAt,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Something went wrong while rendering.");
      setPhase("error");
    } finally {
      // The render is over — the blob exists, or it was cancelled or failed.
      // Release the decoded photographs, the logo and the backdrop plates now
      // rather than whenever the collector gets round to half a gigabyte.
      // Clip readers first (their decoders and range-request caches), then
      // every bitmap — a clip's still is in `bitmaps` too.
      for (let i = 0; i < clipReaders.length; i++) {
        const r = clipReaders[i];
        if (r) { try { r.release(); } catch { /* already released */ } }
      }
      clipReaders.length = 0;
      clipPool.disposeAll();
      for (let i = 0; i < bitmaps.length; i++) {
        try { bitmaps[i].close(); } catch { /* already released */ }
      }
      bitmaps.length = 0;
      if (logo) { try { logo.close(); } catch { /* already released */ } logo = null; }
      const bko = bookendOpenBmp as ImageBitmap | null;
      if (bko) { try { bko.close(); } catch { /* already released */ } bookendOpenBmp = null; }
      const bkc = bookendCloseBmp as ImageBitmap | null;
      if (bkc) { try { bkc.close(); } catch { /* already released */ } bookendCloseBmp = null; }
      const ypl = lsYpLogo as ImageBitmap | null;
      if (ypl) { try { ypl.close(); } catch { /* already released */ } lsYpLogo = null; }
      const lmc = lsMarkCanvas as HTMLCanvasElement | null;
      if (lmc) { lmc.width = 0; lmc.height = 0; lsMarkCanvas = null; }
      for (let i = 0; i < blurBgs.length; i++) { blurBgs[i].width = 0; blurBgs[i].height = 0; }
      blurBgs.length = 0;
      for (let i = 0; i < backdropOrder.length; i++) {
        const c = backdropCache.get(backdropOrder[i]);
        if (c) { c.width = 0; c.height = 0; }
      }
      backdropCache.clear();
      backdropOrder.length = 0;
      if (joinScratch) { joinScratch.width = 0; joinScratch.height = 0; joinScratch = null; }
      // (Assigned only inside drawStack, so TypeScript would read it as always null here.)
      const bs = bandScratch as HTMLCanvasElement | null;
      if (bs) { bs.width = 0; bs.height = 0; bandScratch = null; }
      // The depth engine's textures and canvases. Its worker and the depth
      // maps it has read stay for the session, so a re-render is quick.
      if (depth) { try { depth.dispose(); } catch { /* already released */ } depth = null; }
      setDepthReading(false);
    }
  }

  /**
   * Brand colors: applied to the preview at once, saved to the broker's
   * profile a moment later so every future reel on every listing remembers
   * them. Saving is best-effort — a viewer without rights to the row (an admin
   * on a broker's boat) still gets the colors for this session.
   */
  function setBrandColor(next: BrandColors) {
    setBrand(next);
    setResult(null);
    setPhase("idle");
    // Only the broker's own hand writes to their profile.
    // (isOwner = the credited broker is the one signed in — a co-broker's
    // colors go on the co-broker's own profile.)
    if (!listing || !isOwner) return;
    if (brandSaveRef.current) clearTimeout(brandSaveRef.current);
    brandSaveRef.current = setTimeout(() => {
      supabase.from("broker_details")
        .update({ brand_accent: next.accent ?? null, brand_ground: next.ground ?? null })
        .eq("id", source.creditBrokerId ?? listing.broker_id)
        .then(() => { /* best effort */ });
    }, 600);
  }

  /** Pull the brand color out of the logo itself. */
  async function matchLogo() {
    if (!broker?.logoUrl) return;
    setMatching(true);
    try {
      const bmp = await loadBitmap(broker.logoUrl);
      const hex = dominantColor(bmp);
      if (!hex) throw new Error("Couldn't find a strong color in the logo — it may be mostly black, white or grey. Pick one by hand instead.");
      setBrandColor({ ...brand, accent: hex });
      setBrandError("");
    } catch (err) {
      setBrandError(err instanceof Error ? err.message : "Couldn't read the logo.");
    } finally {
      setMatching(false);
    }
  }

  /** Ask the model to write from the frames actually chosen. */
  async function writeCopy() {
    if (!listingId || selectedPhotos.length === 0) return;
    setWriting(true);
    setCopyError("");
    try {
      const res = await fetch(`/api/listings/${listingId}/reel-copy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          photoIds: selectedPhotos.filter((p) => !p.clip).map((p) => p.id),
          direction: direction.trim().slice(0, COPY_DIRECTION_MAX),
          look: styleKey,
          // What actually plays: no clips in it means every frame is a still photograph.
          fromStills: selectedPhotos.every((p) => !p.clip),
          hasMusic: musicChoice !== "off",
          creditBrokerId: source.creditBrokerId ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Couldn't write the copy (${res.status}).`);
      if (data.configured === false) {
        setCopyError("Writing isn't switched on for this portal yet — ask YachtPics to enable it.");
        return;
      }
      setHeadline(data.headline ?? "");
      setCaption(data.caption ?? "");
      setHashtags(Array.isArray(data.hashtags) ? data.hashtags : []);
      // A headline only reaches the film once the broker has actually looked at
      // it — nothing goes out under their name that they haven't seen.
      setUseHeadline(false);
    } catch (err) {
      setCopyError(err instanceof Error ? err.message : "Couldn't write the copy.");
    } finally {
      setWriting(false);
    }
  }

  /**
   * "Change it": revise the caption as it stands now (the broker's edits
   * included) with a short request. Text only — no photographs are sent. The
   * headline, its tick and the finished film are left exactly as they are.
   */
  async function reviseCopy() {
    const change = changeReq.trim().slice(0, COPY_DIRECTION_MAX);
    if (!listingId || !change || !caption.trim()) return;
    setRevising(true);
    setCopyError("");
    try {
      const res = await fetch(`/api/listings/${listingId}/reel-copy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "revise",
          caption,
          headline,
          hashtags,
          change,
          fromStills: selectedPhotos.every((p) => !p.clip),
          creditBrokerId: source.creditBrokerId ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Couldn't change the caption (${res.status}).`);
      if (data.configured === false) {
        setCopyError("Writing isn't switched on for this portal yet — ask YachtPics to enable it.");
        return;
      }
      if (typeof data.caption !== "string" || !data.caption.trim()) throw new Error("Couldn't change the caption — try again.");
      setCaption(data.caption);
      if (Array.isArray(data.hashtags)) setHashtags(data.hashtags);
      setChangeReq("");
      setCopied(false);
    } catch (err) {
      setCopyError(err instanceof Error ? err.message : "Couldn't change the caption.");
    } finally {
      setRevising(false);
    }
  }

  async function copyCaption() {
    const text = [caption, hashtags.join(" ")].filter(Boolean).join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      track("copy_caption");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked — the text is on screen to select */ }
  }

  /**
   * Admin: put this render in the private bucket for Facebook / Instagram
   * (social-uploads/{listing}/{uuid}.mp4, key chosen by the server) and
   * return the key. Once per render.
   */
  async function uploadForSocial(onProgress: (pct: number) => void): Promise<string> {
    if (!result || !listingId) throw new Error("Make the reel first.");
    const r = result;
    if (socialUploadRef.current?.renderId === r.renderId) { onProgress(100); return socialUploadRef.current.path; }
    if (!(await claimReel(r.renderId))) throw new Error("This reel can't leave the page.");
    const file = new File([r.blob], `${safeName(listing.vessel_name)}-reel.mp4`, { type: "video/mp4" });
    const up = await uploadVideoToPrivateBucket({ file, target: { listingId, socialUpload: true }, onProgress });
    if (!up.ok) throw new Error(up.error);
    socialUploadRef.current = { renderId: r.renderId, path: up.path };
    return up.path;
  }

  /**
   * Admin: the cover frame picked in the post dialog, as a JPEG next to the
   * reel (social-uploads/{listing}/{uuid}.jpg, key chosen by the server).
   * Once per render and chosen time.
   */
  async function uploadCoverForSocial(cover: Blob, atSec: number, onProgress: (pct: number) => void): Promise<string> {
    if (!result || !listingId) throw new Error("Make the reel first.");
    const key = `${result.renderId}@${atSec.toFixed(2)}`;
    if (socialCoverRef.current?.key === key) { onProgress(100); return socialCoverRef.current.path; }
    const file = new File([cover], `${safeName(listing.vessel_name)}-cover.jpg`, { type: "image/jpeg" });
    const up = await uploadSocialCoverToPrivateBucket({ file, listingId, onProgress });
    if (!up.ok) throw new Error(up.error);
    socialCoverRef.current = { key, path: up.path };
    return up.path;
  }

  /**
   * Admin: save this render as one of the /see page's showcase reels. Uploads
   * through the same private-bucket path as Facebook / Instagram (reused if
   * already uploaded for this render), then the server copies it to the fixed
   * key showcase/{boat}/{look}.mp4 — re-saving replaces it.
   */
  async function saveToShowcase(look: ShowcaseLook) {
    setShowcaseMenu(false);
    if (!listingId || showcaseBusy) return;
    setShowcaseNote(null);
    setShowcaseBusy({ look, pct: 0 });
    try {
      const path = await uploadForSocial((pct) => setShowcaseBusy({ look, pct }));
      const res = await fetch("/api/admin/showcase/reel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId, look, path }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(String(d?.error ?? `Couldn't save (error ${res.status}).`));
      const label = SHOWCASE_LOOKS.find((l) => l.look === look)?.label ?? look;
      setShowcaseNote({ ok: true, text: `Saved as the ${label} showcase reel. The See page picks it up within the hour.` });
    } catch (e) {
      setShowcaseNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't save to the showcase." });
    } finally {
      setShowcaseBusy(null);
    }
  }

  /**
   * Get the finished reel onto the phone it'll be posted from. Uploads the
   * rendered file to the private bucket under a short-lived prefix, signs a
   * 24-hour link, shows it as a QR code and emails it as a backup.
   */
  async function sendToPhone() {
    if (!result || locked || !listing || !listingId) return;
    setSendingPhone(true);
    setPhoneError("");
    setPhone(null);
    setPhonePct(0);
    if (!(await claimReel(result.renderId))) { setSendingPhone(false); return; }
    try {
      const filename = `${safeName(listing.vessel_name)}-${result.format}.mp4`;
      const file = new File([result.blob], filename, { type: "video/mp4" });
      const up = await uploadVideoToPrivateBucket({
        file,
        target: { listingId, share: true },
        onProgress: setPhonePct,
      });
      if (!up.ok) throw new Error(up.error);

      const res = await fetch(`/api/listings/${listingId}/reel-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: up.path, filename, email: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error ?? "Couldn't make the link.");

      // A signed link is ~700 characters — a dense code. Lowest error correction
      // keeps the module count down so a phone can read it from arm's length.
      const qr = await QRCode.toDataURL(data.url, {
        width: 640, margin: 2, errorCorrectionLevel: "L",
        color: { dark: "#050b14", light: "#ffffff" },
      });
      setPhone({ qr, url: data.url, emailedTo: data.emailedTo ?? null });
      track("send_to_phone");
    } catch (err) {
      setPhoneError(err instanceof Error ? err.message : "Couldn't send it to your phone.");
    } finally {
      setSendingPhone(false);
    }
  }

  /**
   * Share from my phone (it was "Save to camera roll"): the share sheet,
   * which offers Instagram, Facebook, Messages and Save Video.
   *
   * A web page cannot write to the photo library, but the share sheet can:
   * on iOS, navigator.share with a video file offers "Save Video", which is
   * how a reel made on a phone gets onto the phone it will be posted from.
   * Feature-detected — on a desktop browser that can't share a file the
   * button never appears and Download does the job.
   */
  async function saveToCameraRoll() {
    if (!result || locked) return;
    // The caption goes on the clipboard first, so the broker just pastes it in
    // Instagram or Facebook. Nothing is awaited: an await here could cost the
    // tap the share sheet needs. A failed copy only skips the note.
    const shareText = [caption, hashtags.join(" ")].filter(Boolean).join("\n\n");
    if (shareText) {
      // copyTextNow is done before it returns, so the share sheet opening
      // next can't take focus away mid-copy (navigator.clipboard lost the
      // caption that way on iOS). The later-finishing write is the fallback.
      if (copyTextNow(shareText)) setShareCaptionCopied(true);
      else if (typeof navigator !== "undefined" && navigator.clipboard) {
        navigator.clipboard.writeText(shareText).then(() => setShareCaptionCopied(true), () => {});
      }
    }
    const filename = `${safeName(listing.vessel_name)}-${result.format}.mp4`;
    // The share sheet only opens inside the tap that asked for it, and Safari
    // counts an awaited network call as the tap being over. So when the claim
    // is already settled (this render was taken before, or the listing is
    // unlimited) the sheet opens first and the claim goes alongside it; only
    // a first take on a metered listing waits for the server — and if that
    // costs the sheet, the button asks for one more tap (the claim is then
    // settled, so the second opens at once).
    const settled = !listingId || !!claimedIds[result.renderId] || allowance?.unlimited === true;
    if (settled) {
      void claimReel(result.renderId);
    } else if (!(await claimReel(result.renderId))) {
      return;
    }
    try {
      await navigator.share({
        files: [new File([result.blob], filename, { type: result.blob.type || "video/mp4" })],
        title: listing.vessel_name ?? "Reel",
      });
      setShareAgain(false);
      track("save_to_camera_roll");
    } catch (err) {
      // Dismissed — nothing to report. Refused for want of a fresh tap — say so.
      if (!settled && err instanceof Error && err.name === "NotAllowedError") setShareAgain(true);
    }
  }

  async function download() {
    if (!result || locked) return;
    if (!(await claimReel(result.renderId))) return;
    const a = document.createElement("a");
    a.href = result.url;
    a.download = `${safeName(listing?.vessel_name)}-${result.format}.mp4`;
    a.click();
    track("download");
  }

  async function addToListing() {
    if (!result || locked || !listing || !listingId) return;
    setAdding(true);
    if (!(await claimReel(result.renderId))) { setAdding(false); return; }
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not signed in.");
      const file = new File([result.blob], `${safeName(listing.vessel_name)}-film.mp4`, { type: "video/mp4" });
      const res = await uploadListingVideo({ supabase, file, listingId, uploadedBy: user.id, displayOrder: videoCount, posterSeekSec: result.posterSec });
      if (!res.ok) throw new Error(res.error);
      await supabase.from("videos").update({ title: `${listing.vessel_name ?? "Listing"} — The Film` }).eq("id", res.video.id);
      setVideoCount((n) => n + 1);
      setAdded(true);
      track("added_to_listing");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Couldn't add the film to the listing.");
    } finally {
      setAdding(false);
    }
  }

  // ── UI ──────────────────────────────────────────────────────────────────

  // Whether this browser can hand a video file to the share sheet at all.
  const canSaveToCameraRoll =
    !!result && typeof navigator !== "undefined" && typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [new File([result.blob], "reel.mp4", { type: "video/mp4" })] });
  const seconds = Math.round(timeline.total);
  const promoOn = reelPromoActive();
  // This render can't leave the page: both included reels are used and it
  // isn't one of them. (A render already claimed stays takeable.)
  const allowanceSpent = !!result && usedUp && !claimedIds[result.renderId];
  // Admin posting from the listing: why Meta would refuse this reel, if it would.
  // A film (16:9) opens the panel for YouTube; Facebook and Instagram say why not there.
  const socialSeconds = result ? (result.duration ?? result.seconds) : 0;
  const socialBlocked = !result || result.format !== "reel" ? null
    : socialSeconds > SOCIAL_MAX_SEC ? `Facebook Reels must be ${SOCIAL_MAX_SEC} seconds or less \u2014 pick a shorter length.`
    : socialSeconds < SOCIAL_MIN_SEC ? `Reels must be at least ${SOCIAL_MIN_SEC} seconds long.`
    : null;
  const showSocial = isAdmin && !!listingId && socialReady && !auto;
  // Same admin gate as posting, minus the Meta connection (not needed here),
  // and only on a listing set up in src/content/showcase.ts.
  const showShowcase = isAdmin && !!listingId && !auto && !!showcaseBoatForListing(listingId);
  // A listing on the allowance (a non-subscriber's, after the open house).
  const metered = !!listingId && !!allowance && !allowance.unlimited;
  // "N of 2 left" — non-subscribers only, only after the open house.
  const showAllowanceLine = !!listingId && !promoOn && !!allowance && !allowance.unlimited
    && typeof allowance.remaining === "number" && allowance.remaining > 0;
  const style = applyBrand(REEL_STYLES[styleKey], brand);
  const brandOn = !!(brand.accent || brand.ground);
  // Nothing to caption if the photos were never categorised.
  const labelsPossible = selectedPhotos.some((p, i) => i > 0 && !!roomLabel(p.category));

  /**
   * Which looks can carry a room caption on a 9:16 reel.
   *
   * Cinematic and Gallery keep type off the photograph, so their caption
   * belongs in the ground — and on a reel that band is already holding the
   * title for the whole film (the picture's foot is Instagram's caption, not
   * ours). Two pieces of type, one band. Until that's resolved the honest
   * thing is to say so rather than show a switch that does nothing.
   *
   * Stack moves too fast to read one at all. Marquee (and Marquee Still) has
   * several photographs on screen and most of them moving, so a caption
   * couldn't say which.
   */
  const labelsUnavailable: string | null =
    format !== "reel"
      ? null
      : REEL_STYLES[styleKey].layout === "stack"
        ? `${REEL_STYLES[styleKey].name} moves too fast for room labels.`
        : isMarquee(styleKey) || REEL_STYLES[styleKey].layout === "logo_stack" || REEL_STYLES[styleKey].layout === "blur_scroll"
          ? `${REEL_STYLES[styleKey].name} keeps several photographs moving at once, so there are no room labels.`
        : styleKey === "cinematic" || styleKey === "gallery"
          ? `${REEL_STYLES[styleKey].name} keeps all type off the photograph, and on a reel that band is holding the title — so no room labels here.`
          : null;

  // ── Auto mode (Reel Service batch) ─────────────────────────────────────
  const autoStartedRef = useRef(false);
  const autoReportedRef = useRef(false);
  useEffect(() => {
    if (!auto || autoStartedRef.current) return;
    if (supported === false) {
      autoStartedRef.current = true;
      autoReportedRef.current = true;
      onAutoError?.("This browser can\u2019t encode H.264 video. Use Chrome or Edge on a computer.");
      return;
    }
    if (supported !== true) return;
    autoStartedRef.current = true;
    if (photoCount === 0) {
      autoReportedRef.current = true;
      onAutoError?.("None of the planned photos are on the listing any more. Re-plan this reel.");
      return;
    }
    void render();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, supported]);
  useEffect(() => {
    if (!auto || !autoStartedRef.current || autoReportedRef.current) return;
    if (phase === "loading" || phase === "rendering") {
      onAutoProgress?.({ phase: phase === "rendering" ? "rendering" : depthReading ? "depth" : "loading", pct: progress });
    } else if (phase === "done" && result) {
      autoReportedRef.current = true;
      onAutoDone?.({ blob: result.blob, seconds: result.seconds, clipNote, musicNote: result.music ? `music: ${result.music.toLowerCase()}` : musicNote });
    } else if (phase === "error") {
      autoReportedRef.current = true;
      onAutoError?.(errorMsg || "The render failed.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, phase, progress, depthReading, result, errorMsg]);

  function pick<T>(setter: (v: T) => void) {
    return (v: T) => { setter(v); setResult(null); setPhase("idle"); };
  }
  const chooseStyle = pick<StyleKey>(setStyleKey);

  const pill = (active: boolean) =>
    `text-sm font-medium px-4 py-2 rounded-ctl border transition-colors ${active ? "bg-ink-950 text-white border-ink-950" : "bg-white text-ink-600 border-hairline-strong hover:border-ink-300"}`;
  const chip = (active: boolean) =>
    `text-xs font-medium px-3 py-1.5 rounded-ctl border transition-colors ${active ? "bg-accent-500 text-ink-950 border-accent-500" : "bg-white text-ink-600 border-hairline-strong hover:border-ink-300"}`;

  if (auto) {
    // No controls: the working canvas doubles as a small live preview.
    return (
      <div className="flex justify-center">
        <canvas ref={canvasRef} className="rounded-sm shadow-print w-full" style={{ maxWidth: format === "reel" ? 135 : 240, aspectRatio: `${s.w} / ${s.h}`, background: "#050b14" }} />
      </div>
    );
  }

  return (
    <div className="px-6 py-8 max-w-3xl mx-auto">
      {/* The listing's own heading. The Studio writes its own above this. */}
      {listingId && (
        <div className="mb-6">
          <Link href={`/dashboard/listings/${listingId}`} className="text-ink-400 hover:text-ink-600 text-sm transition-colors">← Back to Listing</Link>
          <h1 className="text-display text-ink-900 mt-1">Listing Reel</h1>
          <p className="text-ink-500 mt-1 text-sm">
            Turn this listing&rsquo;s photos into a finished video — a vertical reel for Instagram and Facebook, or a widescreen film to send to a buyer. Nothing to edit.
          </p>
        </div>
      )}

      {locked && (
        <div className="mb-5 px-4 py-3 rounded-ctl text-sm bg-danger-50 border border-danger-200 text-danger-700">
          <span className="font-semibold">This is a preview.</span>{" "}
          Unlimited reels in a dozen looks, with original music you can post anywhere, downloaded without the preview mark.{" "}
          {assistantGate
            ? <span className="font-semibold">{assistantGate.needs}.</span>
            : <>{PLAN_GATE_LINE}{" "}<Link href={BILLING_PATH} className="font-semibold underline">{PLAN_GATE_LINK} →</Link></>}
        </div>
      )}

      {promoOn && listingId && (
        <div className="mb-5 px-4 py-3 rounded-ctl text-sm bg-accent-50 border border-accent-200 text-ink-800">
          <span className="font-semibold">The Reel is open to everyone until {reelPromoEndsOn()}.</span>{" "}
          Make as many as you like, for any listing — yours to download and post, no watermark.
          <span className="text-ink-500"> · {reelPromoCountdown()}</span>
        </div>
      )}

      {supported === false && (
        <div className="mb-5 px-4 py-3 rounded-ctl text-sm bg-warn-50 border border-warn-200 text-warn-700">
          This browser can&rsquo;t make video. Open the portal in <span className="font-semibold">Chrome, Edge, or Safari</span> on a computer or phone and try again.
        </div>
      )}

      {/* Format */}
      <div className="flex gap-2 mb-2">
        {(["reel", "film"] as Format[]).map((f) => (
          <button key={f} onClick={() => chooseFormat(f)} disabled={busy} className={pill(format === f)}>{SPEC[f].label}</button>
        ))}
      </div>
      <p className="text-xs text-ink-400 mb-5">{s.hint} · up to {cap} photos{clipsOffered ? " and clips" : ""} · about {seconds} seconds{clipSeconds > 0 ? ` (clips ${clipSeconds}s)` : ""}</p>
      {format === "reel" && length === "full" && seconds < 30 && chosen.length < cap && (
        <p className="text-xs text-ink-400 -mt-4 mb-5">Reels reach furthest between 30 and 60 seconds — add a few more photos, or switch to Short.</p>
      )}

      {/* Look — complete points of view, not color swaps. Ten on a reel,
          five on a film (Stack, Marquee, Marquee Still, Logo stack and Blur
          scroll are reel-only), plus
          Walkthrough and Underway on both — admins always, subscribers from
          DEPTH_LOOKS_SUBSCRIBER_OPEN_AT (Mon Oct 5 2026, 9:00 AM ET), every
          broker from DEPTH_LOOKS_OPEN_AT (Fri Oct 9) — and Stack Underway on
          reels for admins only. */}
      <div className="mb-5">
        <p className="label-caps text-ink-500 mb-2">Look</p>
        <div className={`grid grid-cols-2 sm:grid-cols-3 gap-2 ${looks.length >= 7 ? "lg:grid-cols-4" : looks.length === 6 ? "lg:grid-cols-6" : "lg:grid-cols-5"}`}>
          {looks.map((k) => {
            const stl = REEL_STYLES[k];
            const on = styleKey === k;
            return (
              <button
                key={k}
                onClick={() => chooseStyle(k)}
                disabled={busy}
                className={`text-left rounded-ctl border p-3 transition-colors ${on ? "border-accent-500 bg-accent-50" : "border-hairline-strong bg-white hover:border-ink-300"}`}
              >
                {/* A swatch of the actual ground and accent — you can see the
                    difference before you spend a minute rendering it. */}
                <span className="flex items-center gap-1.5 mb-1.5">
                  <span className="h-4 w-4 rounded-sm border border-black/10" style={{ background: stl.ground }} />
                  <span className="h-4 w-4 rounded-sm border border-black/10" style={{ background: stl.accent }} />
                </span>
                <span className={`block text-sm font-semibold ${on ? "text-ink-900" : "text-ink-700"}`}>{stl.name}</span>
                <span className="block text-[11px] text-ink-500 leading-snug mt-0.5">{stl.blurb}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Logo stack / Blur scroll options (Nov 7) — admins only, so Samantha
          can settle the final look; brokers and the Reel Service batch get
          the defaults (LOGO_STACK_DEFAULTS, BLUR_SCROLL_DEFAULTS). */}
      {isAdmin && !auto && format === "reel" && REEL_STYLES[styleKey].layout === "logo_stack" && (
        <div className="mb-5 rounded-card border border-hairline-strong p-3">
          <p className="label-caps text-ink-500 mb-2">Logo stack options <span className="normal-case font-normal text-ink-400">(admin)</span></p>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-ink-500 w-28">Logo band</span>
              {([["third", "1/3"], ["quarter", "1/4"], ["fifth", "1/5"]] as [LogoStackOptions["middle"], string][]).map(([v, label]) => (
                <button key={v} onClick={() => { setLogoStackOpts({ ...logoStackOpts, middle: v }); setResult(null); setPhase("idle"); }} disabled={busy} className={chip(logoStackOpts.middle === v)}>{label}</button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-ink-500 w-28">Band color</span>
              {([["navy", "Dark navy"], ["white", "White"], ["accent", "Accent"]] as [LogoStackOptions["background"], string][]).map(([v, label]) => (
                <button key={v} onClick={() => { setLogoStackOpts({ ...logoStackOpts, background: v }); setResult(null); setPhase("idle"); }} disabled={busy} className={chip(logoStackOpts.background === v)}>{label}</button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-ink-500 w-28">Logo</span>
              {([["brokerage", "Brokerage"], ["yachtpics", "YachtPics"]] as [LogoStackOptions["logo"], string][]).map(([v, label]) => (
                <button key={v} onClick={() => { setLogoStackOpts({ ...logoStackOpts, logo: v }); setResult(null); setPhase("idle"); }} disabled={busy} className={chip(logoStackOpts.logo === v)}>{label}</button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs text-ink-600 cursor-pointer">
              <input
                type="checkbox"
                checked={logoStackOpts.showName}
                disabled={busy}
                onChange={(e) => { setLogoStackOpts({ ...logoStackOpts, showName: e.target.checked }); setResult(null); setPhase("idle"); }}
                className="h-4 w-4 rounded border-hairline-strong text-accent-600 focus:ring-accent-500"
              />
              Boat name and length under the logo
            </label>
            <label className="flex items-center gap-2 text-xs text-ink-600 cursor-pointer">
              <input
                type="checkbox"
                checked={logoStackOpts.safeZone}
                disabled={busy}
                onChange={(e) => { setLogoStackOpts({ ...logoStackOpts, safeZone: e.target.checked }); setResult(null); setPhase("idle"); }}
                className="h-4 w-4 rounded border-hairline-strong text-accent-600 focus:ring-accent-500"
              />
              Keep clear of Instagram/Facebook overlays
            </label>
          </div>
          <p className="text-xs text-ink-400 mt-2">The logo is the end card&rsquo;s; with no brokerage logo, YachtPics&rsquo; is used. Accent is the look&rsquo;s accent, or the broker&rsquo;s color when set.</p>
        </div>
      )}
      {isAdmin && !auto && format === "reel" && REEL_STYLES[styleKey].layout === "blur_scroll" && (
        <div className="mb-5 rounded-card border border-hairline-strong p-3">
          <p className="label-caps text-ink-500 mb-2">Blur scroll options <span className="normal-case font-normal text-ink-400">(admin)</span></p>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-ink-500 w-28">Tilt</span>
              {([["none", "None"], ["slight", "Slight"], ["more", "More"]] as [BlurScrollOptions["tilt"], string][]).map(([v, label]) => (
                <button key={v} onClick={() => { setBlurScrollOpts({ ...blurScrollOpts, tilt: v }); setResult(null); setPhase("idle"); }} disabled={busy} className={chip(blurScrollOpts.tilt === v)}>{label}</button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-ink-500 w-28">Blur</span>
              {([["low", "Low"], ["medium", "Medium"], ["high", "High"]] as [BlurScrollOptions["blur"], string][]).map(([v, label]) => (
                <button key={v} onClick={() => { setBlurScrollOpts({ ...blurScrollOpts, blur: v }); setResult(null); setPhase("idle"); }} disabled={busy} className={chip(blurScrollOpts.blur === v)}>{label}</button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-ink-500 w-28">Scroll speed</span>
              {([["slow", "Slow"], ["normal", "Normal"], ["fast", "Fast"]] as [BlurScrollOptions["speed"], string][]).map(([v, label]) => (
                <button key={v} onClick={() => { setBlurScrollOpts({ ...blurScrollOpts, speed: v }); setResult(null); setPhase("idle"); }} disabled={busy} className={chip(blurScrollOpts.speed === v)}>{label}</button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-ink-500 w-28">Background every</span>
              {BLUR_SCROLL_BG_CHOICES.map((v) => (
                <button key={v} onClick={() => { setBlurScrollOpts({ ...blurScrollOpts, bgEvery: v }); setResult(null); setPhase("idle"); }} disabled={busy} className={chip(blurScrollOpts.bgEvery === v)}>{v}s</button>
              ))}
            </div>
          </div>
          <p className="text-xs text-ink-400 mt-2">Normal keeps each photo on screen about 4.5 seconds (slow 6, fast 3.2). Every photo shows before any repeats; the layout is the same every time for the same photos.</p>
        </div>
      )}

      {/* Brand colors — the look's palette, or the broker's own. */}
      <div className="mb-5">
        <p className="label-caps text-ink-500 mb-2">Your colors</p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-sm text-ink-700 cursor-pointer">
            <input
              type="color"
              value={brand.accent ?? REEL_STYLES[styleKey].accent}
              onChange={(e) => setBrandColor({ ...brand, accent: e.target.value })}
              disabled={busy}
              className="h-8 w-10 rounded-sm border border-hairline-strong bg-white cursor-pointer"
            />
            Accent
          </label>
          <label className="inline-flex items-center gap-2 text-sm text-ink-700 cursor-pointer">
            <input
              type="color"
              value={brand.ground ?? REEL_STYLES[styleKey].ground}
              onChange={(e) => setBrandColor({ ...brand, ground: e.target.value })}
              disabled={busy}
              className="h-8 w-10 rounded-sm border border-hairline-strong bg-white cursor-pointer"
            />
            Background
          </label>
          {broker?.logoUrl && (
            <button onClick={matchLogo} disabled={busy || matching} className={chip(false)}>
              {matching ? "Reading logo…" : "Match my logo"}
            </button>
          )}
          {brandOn && (
            <button onClick={() => setBrandColor({})} disabled={busy} className="text-xs font-semibold text-ink-400 hover:underline">
              Back to the look&rsquo;s colors
            </button>
          )}
        </div>
        <p className="text-xs text-ink-400 mt-1.5">
          Accent is the fine lines and the lead-in; background is the bars, the end card and the page behind the photo.
          {broker?.logoUrl ? " Match my logo pulls the main color out of your logo." : ""}
          {isOwner ? " Your choice is remembered for every listing." : " Colors chosen here apply to this session only — the broker's own settings are untouched."}
        </p>
        {brandError && <p className="mt-1.5 text-xs text-danger-700">{brandError}</p>}
      </div>

      {/* Admin only: who the reel is for — the owner or a co-broker (Nov 1). */}
      {isAdmin && source.onCreditChange && source.creditOptions && source.creditOptions.length > 1 && (
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <p className="label-caps text-ink-500 mr-1">Credit</p>
          {source.creditOptions.map((o) => (
            <button
              key={o.id}
              onClick={() => { if (o.id !== source.creditBrokerId) source.onCreditChange?.(o.id); }}
              disabled={busy}
              className={chip(o.id === source.creditBrokerId)}
            >
              {o.name}{o.isOwner ? "" : " \u00b7 co-broker"}
            </button>
          ))}
          <span className="text-xs text-ink-400">The end card, caption and colors follow who you pick.</span>
        </div>
      )}

      {/* Admin only: brand the film as YachtPics — our own advertising. */}
      {isAdmin && (
        <div className="mb-5 rounded-card border border-accent-500/40 bg-accent-500/5 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <p className="label-caps text-ink-500">YachtPics ad</p>
            <button
              onClick={() => { setYpBrand((v) => !v); setResult(null); setPhase("idle"); }}
              disabled={busy}
              className={chip(ypBrand)}
            >
              {ypBrand ? "Branded as YachtPics" : "Brand as YachtPics"}
            </button>
            {ypBrand && (
              <>
                <span className="text-xs text-ink-400">Number on the card:</span>
                {(Object.keys(YACHTPICS_PHONES) as YpPhone[]).map((k) => (
                  <button
                    key={k}
                    onClick={() => { setYpPhone(k); setResult(null); setPhase("idle"); }}
                    disabled={busy}
                    className={chip(ypPhone === k)}
                  >
                    {YACHTPICS_PHONES[k].label} · {YACHTPICS_PHONES[k].phone}
                  </button>
                ))}
              </>
            )}
          </div>
          <p className="text-xs text-ink-400 mt-1.5">
            Our logo and colors; &ldquo;Photographed by YachtPics&rdquo; over the opening frame when the photos are ours, unless you write a headline. The end card credits the broker first — name, brokerage, phone, email — then &ldquo;{PORTAL_CREDIT}&rdquo;, the number you pick, and &ldquo;Your listings, delivered like this.&rdquo; For our own Instagram and Facebook — download it or send it to your phone; it can&rsquo;t be added to the listing.
          </p>
          {ypBrand && !photographedByUs && selectedPhotos.length > 0 && (
            <p className="text-xs text-warn-800 mt-1.5">{notOursNote(source.mediaCredit ?? null)}</p>
          )}
        </div>
      )}

      {/* Options */}
      <div className="grid sm:grid-cols-2 gap-4 mb-5">
        {/* Length — the reel's call alone; the film has one timing. */}
        {format === "reel" && (
          <div>
            <p className="label-caps text-ink-500 mb-2">Length</p>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => chooseLength("full")} disabled={busy} className={chip(length === "full")}>Full — about 40s, up to 27 photos</button>
              <button onClick={() => chooseLength("long")} disabled={busy} className={chip(length === "long")}>Long — about 55s, up to 40 photos</button>
              <button onClick={() => chooseLength("short")} disabled={busy} className={chip(length === "short")}>Short — about 20s, up to 12 photos</button>
            </div>
            <p className="text-xs text-ink-400 mt-1.5">Reels between 30 and 60 seconds reach the furthest. Short suits a quick teaser.</p>
            {bookendsOn && <p className="text-xs text-ink-400 mt-1">Opens and closes with your logo.</p>}
          </div>
        )}
        {format !== "reel" && bookendsOn && (
          <p className="text-xs text-ink-400 sm:col-span-2">Opens and closes with your logo.</p>
        )}
        {/* Music — original YachtPics music, or Off to add a trending sound in Instagram. */}
        <div>
          <p className="label-caps text-ink-500 mb-2">Music</p>
          <div className="flex flex-wrap gap-2">
            {musicChoicesFor(isAdmin).map((m) => (
              <button key={m} onClick={() => chooseMusic(m)} disabled={busy} className={chip(musicChoice === m)}
                title={m === "off" ? "Silent — add a sound in Instagram" : MUSIC_BLURB[m === "auto" ? moodForLook(styleKey) : m]}>
                {m === "auto" ? `Auto \u00b7 ${MUSIC_LABEL[moodForLook(styleKey)]}` : MUSIC_LABEL[m]}
              </button>
            ))}
          </div>
          {musicChoice === "off" ? (
            <p className="text-xs text-ink-400 mt-1.5">Leave off to add a trending sound when you post.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2 mt-2">
                {previewing ? (
                  <button onClick={stopPreview} className="text-xs font-semibold px-3 py-1.5 rounded-ctl border border-ink-900 bg-ink-900 text-white">
                    {previewing === "composing" ? (musicLoading !== null ? `Loading ${finishedTrack ? "track" : "instruments"}\u2026 ${musicLoading}% (stop)` : "Composing\u2026 (stop)") : "\u25a0 Stop"}
                  </button>
                ) : (
                  <button onClick={() => void previewMusic()} disabled={busy || photoCount === 0}
                    title={busy ? "Preview is off while the video is being made \u2014 Cancel it to preview" : photoCount === 0 ? "Pick at least one photo to preview the music" : undefined}
                    className="text-xs font-semibold px-3 py-1.5 rounded-ctl border border-hairline-strong bg-white text-ink-800 hover:border-ink-400 disabled:opacity-40">
                    &#9654; Preview
                  </button>
                )}
                {!finishedTrack && (
                  <button onClick={tryAnotherMusic} disabled={busy} className="text-xs font-medium px-3 py-1.5 rounded-ctl border border-hairline-strong bg-white text-ink-600 hover:border-ink-400 disabled:opacity-40">
                    Try another
                  </button>
                )}
              </div>
              {(() => {
                const shown = resolveMood(musicChoice, styleKey);
                return shown ? <p className="text-xs text-ink-600 mt-1.5">{MUSIC_LABEL[shown]} &mdash; {MUSIC_BLURB[shown]}.</p> : null;
              })()}
              <p className="text-xs text-ink-400 mt-1">
                {finishedTrack
                  ? <>A finished recording, edited to this reel&rsquo;s length but not timed to its cuts. Admins only: not yet cleared for brokers.</>
                  : <>Original YachtPics music, made for this reel and timed to its cuts &mdash; free to post anywhere, no copyright claims.</>}
              </p>
              {/* Admin only: A/B the sampled instruments against the original synth sound. */}
              {isAdmin && !finishedTrack && (
                <label className="mt-2 flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={classicSound}
                    disabled={busy}
                    onChange={(e) => chooseClassicSound(e.target.checked)}
                    className="h-4 w-4 rounded border-hairline-strong text-accent-600 focus:ring-accent-500 disabled:opacity-40"
                  />
                  <span className="text-xs text-ink-500">Classic sound (oscillators)</span>
                </label>
              )}
            </>
          )}
          {musicNote && <p className="text-xs text-ink-600 mt-1.5">{musicNote}</p>}
        </div>
        <div>
          <p className="label-caps text-ink-500 mb-2">Framing</p>
          {styleKey === "cinematic" && format === "reel" ? (
            // The letterbox IS the framing — the band is always filled.
            <p className="text-xs text-ink-400">Cinematic fills its letterbox band; there&rsquo;s nothing to choose here.</p>
          ) : REEL_STYLES[styleKey].layout === "stack" && format === "reel" ? (
            <p className="text-xs text-ink-400">{REEL_STYLES[styleKey].name} fills three bands, each with a whole photograph — nothing to choose here.</p>
          ) : REEL_STYLES[styleKey].layout === "logo_stack" && format === "reel" ? (
            <p className="text-xs text-ink-400">Logo stack fills its two photo bands edge to edge, the way Stack does — nothing to choose here.</p>
          ) : REEL_STYLES[styleKey].layout === "blur_scroll" && format === "reel" ? (
            <p className="text-xs text-ink-400">Blur scroll crops each card to 3:2 or 4:5 over a blurred background — nothing to choose here.</p>
          ) : styleKey === "gallery" ? (
            // The inset always shows the complete photograph.
            <p className="text-xs text-ink-400">Gallery shows every photograph complete, with a margin — nothing is cropped.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => { setFit("whole"); setResult(null); setPhase("idle"); }} disabled={busy} className={chip(fit === "whole")}>Show the whole photo</button>
                <button onClick={() => { setFit("fill"); setResult(null); setPhase("idle"); }} disabled={busy} className={chip(fit === "fill")}>Fill the frame</button>
              </div>
              <p className="text-xs text-ink-400 mt-1.5">
                {isMarquee(styleKey) && format === "reel"
                  ? fit === "whole"
                    ? "The bottom band shows each photograph complete, on a soft backdrop \u2014 a horizontal fills it edge to edge. The top band is always cropped to fill."
                    : "The bottom band crops each photograph to fill it. The top band is always cropped to fill."
                  : fit === "whole"
                  ? "Every photograph shown complete, on a soft backdrop \u2014 nothing cropped away."
                  : format === "reel"
                    ? "Cinematic crop with a slow push-in. On a vertical reel this cuts most of a horizontal frame."
                    : "Cinematic crop with a slow push-in."}
              </p>
            </>
          )}
        </div>
        <div>
          <p className="label-caps text-ink-500 mb-2">On the title card</p>
          <div className="flex flex-wrap gap-2">
            {/* Price and location are vessel fields — a free subject has neither. */}
            {!freeSubject && (
              <>
                <button onClick={() => { setShowPrice((v) => !v); setResult(null); setPhase("idle"); }} disabled={busy || !listing.asking_price} className={chip(showPrice && !!listing.asking_price)}>
                  {listing.asking_price ? `Price ${showPrice ? "on" : "off"}` : "No price set"}
                </button>
                <button onClick={() => { setShowLocation((v) => !v); setResult(null); setPhase("idle"); }} disabled={busy || !listing.location} className={chip(showLocation && !!listing.location)}>
                  {listing.location ? `Location ${showLocation ? "on" : "off"}` : "No location set"}
                </button>
              </>
            )}
            {!labelsUnavailable && (
              <button onClick={() => { setShowLabels((v) => !v); setResult(null); setPhase("idle"); }} disabled={busy || !labelsPossible} className={chip(showLabels && labelsPossible)}>
                {labelsPossible ? `Room labels ${showLabels ? "on" : "off"}` : "No categories set"}
              </button>
            )}
          </div>
          <p className="text-xs text-ink-400 mt-1.5">
            {freeSubject
              ? "The title and the two lines under it come from the form above."
              : "Year, builder, length and staterooms always appear when they\u2019re filled in."}
            {labelsPossible && !labelsUnavailable && " Room labels name each space in the corner of its photo."}
            {labelsUnavailable && ` ${labelsUnavailable}`}
          </p>
        </div>
      </div>

      {/* Video clips — a few seconds of the boat moving, alongside the photos.
          Offered when the source has any: the listing's own videos, or (in the
          Studio) a video file off this device. */}
      {clipsOffered && (
        <div className="mb-5">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
            <p className="label-caps text-ink-500">Video clips · {chosenClipCount} of {maxClips}</p>
            {source.localClips && (
              <>
                <button
                  onClick={() => localClipRef.current?.click()}
                  disabled={busy || clipsBlocked || clipsFull || selectionFull || !!trimOpening}
                  className="text-xs font-semibold text-accent-700 hover:underline disabled:opacity-40 disabled:no-underline"
                >
                  {trimOpening ? "Opening\u2026" : "Add clip"}
                </button>
                <input
                  ref={localClipRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => onLocalClipFile(e.target.files)}
                />
              </>
            )}
          </div>
          {clipsBlocked ? (
            <p className="text-xs text-ink-400">
              {REEL_STYLES[styleKey].name} builds its bands from photographs, so it can&rsquo;t take video clips &mdash; pick another look to use them.
              {pendingCount > 0 && ` ${pendingCount === 1 ? "Your video is" : `${pendingCount} videos are`} waiting for the trimmer.`}
            </p>
          ) : (
            <>
              {(source.videos?.length ?? 0) > 0 && (
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                  {source.videos!.map((v) => {
                    const opening = trimOpening === v.id;
                    const open = trim?.video.id === v.id;
                    return (
                      <button
                        key={v.id}
                        onClick={() => { void openTrimmer(v); }}
                        disabled={busy || clipsFull || selectionFull || !!trimOpening}
                        title={v.title}
                        className={`relative block w-full aspect-video overflow-hidden rounded-sm border-2 bg-ink-100 transition-colors disabled:opacity-40 ${open ? "border-accent-500" : "border-transparent hover:border-ink-300"}`}
                      >
                        {v.posterUrl && <RetryImg src={v.posterUrl} alt="" loading="lazy" className="w-full h-full object-cover" />}
                        <span className="absolute inset-0 flex items-center justify-center">
                          <span className="h-7 w-7 rounded-full bg-ink-950/70 text-white text-[11px] flex items-center justify-center">{opening ? "\u2026" : "\u25B6"}</span>
                        </span>
                        <span className="absolute bottom-0 inset-x-0 text-[10px] text-white bg-ink-950/60 px-1 py-0.5 truncate text-left">{v.title}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="text-xs text-ink-400 mt-1.5">
                {source.localClips ? "Add a video from this device, then" : "Tap a video, then"} choose 2, 3 or 4 seconds of it. Clips are silent and play in the order like a photo; each counts toward the {cap}-photo limit. Up to {maxClips}{phoneLike ? " on a phone" : ""}.
                {marqueeOn && " On Marquee, clips always play in the bottom band."}
                {clipsFull && " That\u2019s the most clips for one reel \u2014 remove one to add another."}
                {!clipsFull && selectionFull && " The selection is full \u2014 remove a photo to make room for a clip."}
              </p>
            </>
          )}
          {trim && !clipsBlocked && (
            <div ref={trimBoxRef}>
            {pendingCount > 0 && (
              <p className="mt-2 text-xs text-ink-400">
                {pendingCount === 1 ? "One more video" : `${pendingCount} more videos`} after this one.
              </p>
            )}
            <ReelClipTrimmer
              key={trim.video.id}
              title={trim.video.title}
              source={trim.source}
              previewSrc={trim.previewSrc}
              onAdd={(c) => addClip(trim.video, c)}
              onCancel={closeTrimmer}
            />
            </div>
          )}
          {clipError && <p className="mt-2 text-xs text-danger-700">{clipError}</p>}
          {queueNote && <p className="mt-2 text-xs text-warn-700">{queueNote}</p>}
        </div>
      )}

      {/* Photo picker */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <p className="label-caps text-ink-500">Photos · {chosen.length} of {cap}</p>
          <div className="flex gap-3">
            <button onClick={() => {
              // Clips already cut stay in, at the end; photographs fill the rest.
              const clipIds = chosen.filter(isClipId);
              trimMemoryRef.current = null;
              setChosen(photos.slice(0, Math.max(0, cap - clipIds.length)).map((p) => p.id).concat(clipIds));
              setResult(null); setPhase("idle");
            }} disabled={busy} className="text-xs font-semibold text-accent-700 hover:underline">First {cap}</button>
            <button onClick={() => { trimMemoryRef.current = null; setChosen([]); setResult(null); setPhase("idle"); }} disabled={busy} className="text-xs font-semibold text-ink-400 hover:underline">Clear</button>
          </div>
        </div>
        {clipsBlocked && chosenClipCount > 0 && (
          <p className="text-xs text-warn-700 mb-2">
            {REEL_STYLES[styleKey].name} uses photographs only, so your {chosenClipCount === 1 ? "clip is" : `${chosenClipCount} clips are`} left out of this reel. {chosenClipCount === 1 ? "It comes" : "They come"} back when you pick another look.
          </p>
        )}
        <p className="text-xs text-ink-400 mt-1.5 mb-2">Tap photos in the order you want them to play — the number shows each one&rsquo;s place, and the first gets the title. Tap again to remove one. &ldquo;First {cap}&rdquo; takes them in slideshow order, cover first.</p>
        {/* Marquee looks: where each picked photo lands. The badges read the
            same split the renderer uses (marqueeSplit ↔ planMarquee). */}
        {marqueeSplit && (
          <div className="mb-2">
            <p className="text-xs text-ink-600">
              {marqueeManual
                ? "Top: the photos marked Top. The rest play along the bottom, one at a time."
                : marqueeStill
                  ? "Top: your first pick, held still. The rest play along the bottom, one at a time. Tap a badge to choose a different one."
                  : "Top: your first pick plus any Profile, Running or Aerial shots. The rest play along the bottom, one at a time. Tap a badge to choose yourself."}
              {marqueeManual && (
                <>
                  {" "}
                  <button onClick={() => { setTopIds([]); setResult(null); setPhase("idle"); }} disabled={busy} className="text-xs font-semibold text-accent-700 hover:underline">Back to automatic</button>
                </>
              )}
            </p>
            {selectedPhotos.length > 0 && (
              <p className="text-xs text-ink-400 mt-0.5">
                Top {marqueeSplit.hero.length} · Bottom {marqueeSplit.bottom.length}
                {marqueeSplit.hero.some((i) => marqueeSplit.bottom.indexOf(i) >= 0) && " — with this few photos the top ones play in the bottom band too"}
              </p>
            )}
          </div>
        )}
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
          {photos.map((p) => {
            const on = chosen.includes(p.id);
            const idx = selectedPhotos.findIndex((q) => q.id === p.id);
            const isTop = !!marqueeSplit && idx >= 0 && marqueeSplit.hero.indexOf(idx) >= 0;
            return (
              <div key={p.id} className="relative">
                <button onClick={() => togglePhoto(p.id)} disabled={busy} title={p.category ?? p.filename ?? ""}
                  className={`relative block w-full aspect-square overflow-hidden rounded-sm border-2 transition-colors bg-ink-100 ${on ? "border-accent-500" : "border-transparent"}`}>
                  {p.previewUrl && <RetryImg src={p.previewUrl} alt="" loading="lazy" className="w-full h-full object-cover" />}
                  {on && <span className="absolute top-1 left-1 text-xs font-semibold bg-ink-950/80 text-white rounded px-1.5 py-0.5">{idx + 1}</span>}
                </button>
                {/* A sibling, not nested — a button can't hold a button. The
                    hit area is 28px square in the bottom-right corner, clear of
                    the order number top-left; the pill inside is smaller. */}
                {on && marqueeSplit && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); toggleTop(p.id); }}
                    disabled={busy}
                    aria-label={isTop ? `Photo ${idx + 1} is in the top band. Move it to the bottom band.` : `Photo ${idx + 1} is in the bottom band. Move it to the top band.`}
                    title={isTop
                      ? (marqueeStill && !marqueeManual ? "On top. Tap another photo\u2019s Bottom badge to put that one on top instead." : "On top. Tap to move to the bottom band.")
                      : "In the bottom band. Tap to move to the top."}
                    className="absolute bottom-0 right-0 min-w-[28px] min-h-[28px] flex items-end justify-end p-[3px]"
                  >
                    <span className={`text-[10px] font-semibold leading-none rounded px-1 py-[3px] ${isTop ? "bg-accent-500 text-ink-950 border border-accent-500" : "bg-white/90 text-ink-600 border border-ink-300"}`}>
                      {isTop ? "Top" : "Bottom"}
                    </span>
                  </button>
                )}
              </div>
            );
          })}
          {/* Clips the broker has cut: numbered in the order like a photo.
              Tap to remove. */}
          {clipItems.map((c) => {
            const idx = selectedPhotos.findIndex((q) => q.id === c.id);
            const playing = idx >= 0;
            return (
              <div key={c.id} className="relative">
                <button
                  onClick={() => togglePhoto(c.id)}
                  disabled={busy}
                  title={`${c.filename ?? "Clip"} \u2014 tap to remove`}
                  aria-label={`Video clip${playing ? `, number ${idx + 1}` : ""}. Tap to remove it.`}
                  className={`relative block w-full aspect-square overflow-hidden rounded-sm border-2 transition-colors bg-ink-100 ${playing ? "border-accent-500" : "border-hairline-strong opacity-55"}`}
                >
                  {c.previewUrl && <RetryImg src={c.previewUrl} alt="" loading="lazy" className="w-full h-full object-cover" />}
                  {playing && <span className="absolute top-0.5 left-0.5 text-[10px] font-semibold bg-ink-950/80 text-white rounded px-1">{idx + 1}</span>}
                  <span className="absolute bottom-0.5 left-0.5 text-[10px] font-semibold bg-accent-500 text-ink-950 rounded px-1">Clip {c.clip?.lengthSec ?? 3}s</span>
                  <span className="absolute top-0.5 right-0.5 h-4 w-4 rounded-full bg-ink-950/80 text-white text-[10px] leading-none flex items-center justify-center">&times;</span>
                </button>
                {playing && marqueeSplit && (
                  <span className="absolute bottom-0 right-0 p-[3px] pointer-events-none">
                    <span className="text-[10px] font-semibold leading-none rounded px-1 py-[3px] bg-white/90 text-ink-600 border border-ink-300 inline-block">Bottom</span>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Words — written from the frames actually chosen. Both the writing and
          the caption come from the listing's own copy service, so a Studio reel
          — which has no listing behind it — does without them. */}
      {listingId && (
      <div className="bg-white border border-hairline rounded-card shadow-elev-1 p-5 mb-6">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <p className="text-sm font-semibold text-ink-900">Generate your headline &amp; caption</p>
            <p className="text-xs text-ink-400 mt-0.5">
              Click the button and we&rsquo;ll look at the photos you picked and write a headline for the opening frame plus a caption and hashtags for your post. Edit anything, then copy and go.
            </p>
          </div>
        </div>

        <div className="mt-4">
          <label htmlFor="reel-copy-direction" className="label-caps text-ink-500 block mb-1.5">Tell it what you want (optional)</label>
          <textarea
            id="reel-copy-direction"
            value={direction}
            onChange={(e) => setDirection(e.target.value.slice(0, COPY_DIRECTION_MAX))}
            maxLength={COPY_DIRECTION_MAX}
            rows={2}
            placeholder="e.g. Credit the listing broker. Mention she just had a price improvement."
            className="w-full text-sm border border-hairline-strong rounded-ctl px-3 py-2 focus:outline-none focus:border-accent-500 focus:ring-1 focus:ring-accent-500"
          />
          <div className="mt-2 flex flex-wrap gap-2">
            {COPY_DIRECTION_CHIPS.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => {
                  setDirection(c.text);
                  // Caret to the end, so "Boat show" can be finished straight away.
                  requestAnimationFrame(() => {
                    const el = document.getElementById("reel-copy-direction") as HTMLTextAreaElement | null;
                    if (el) { el.focus(); el.setSelectionRange(c.text.length, c.text.length); }
                  });
                }}
                className="text-xs font-medium px-3 py-1 rounded-full border border-hairline-strong bg-white text-ink-600 hover:border-ink-400 transition-colors"
              >
                {c.label}
              </button>
            ))}
          </div>
          <div className="mt-3">
            <button
              onClick={writeCopy}
              disabled={writing || revising || busy || selectedPhotos.length === 0}
              className="text-sm font-semibold px-5 py-2.5 rounded-ctl border border-hairline-strong text-ink-700 hover:border-ink-400 disabled:opacity-40 transition-colors"
            >
              {writing ? "Reading the photos…" : caption ? "Write it again" : "Write with AI"}
            </button>
          </div>
        </div>

        {copyError && <p className="mt-3 text-sm text-danger-700">{copyError}</p>}

        {(caption || headline) && (
          <div className="mt-4 space-y-4">
            <div>
              <label className="label-caps text-ink-500 block mb-1.5">Headline on the opening frame</label>
              <input
                value={headline}
                onChange={(e) => { setHeadline(e.target.value); setResult(null); setPhase("idle"); }}
                placeholder="(none)"
                className="w-full text-sm border border-hairline-strong rounded-ctl px-3 py-2 focus:outline-none focus:border-accent-500 focus:ring-1 focus:ring-accent-500"
              />
              <label className="mt-2 flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useHeadline}
                  disabled={!headline.trim()}
                  onChange={(e) => { setUseHeadline(e.target.checked); setResult(null); setPhase("idle"); }}
                  className="mt-0.5 h-4 w-4 rounded border-hairline-strong text-accent-600 focus:ring-accent-500 disabled:opacity-40"
                />
                <span className="text-xs text-ink-600">
                  Put this on the film. The year and builder move down to the spec line, so nothing is lost —
                  <span className="text-ink-400"> read it first; it goes out under your name.</span>
                </span>
              </label>
            </div>

            {caption && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="label-caps text-ink-500">Caption</span>
                  <button onClick={copyCaption} className="text-xs font-semibold text-accent-700 hover:underline">
                    {copied ? "Copied" : "Copy caption + hashtags"}
                  </button>
                </div>
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  rows={4}
                  className="w-full text-sm border border-hairline-strong rounded-ctl px-3 py-2 focus:outline-none focus:border-accent-500 focus:ring-1 focus:ring-accent-500"
                />
                {hashtags.length > 0 && (
                  <p className="text-xs text-ink-500 mt-1.5 break-words">{hashtags.join(" ")}</p>
                )}
                <div className="mt-3">
                  <label htmlFor="reel-copy-change" className="label-caps text-ink-500 block mb-1.5">Change it</label>
                  <div className="flex gap-2">
                    <input
                      id="reel-copy-change"
                      value={changeReq}
                      onChange={(e) => setChangeReq(e.target.value.slice(0, COPY_DIRECTION_MAX))}
                      onKeyDown={(e) => { if (e.key === "Enter" && changeReq.trim() && !revising && !writing) { e.preventDefault(); void reviseCopy(); } }}
                      maxLength={COPY_DIRECTION_MAX}
                      placeholder="e.g. Shorter. Warmer. Add that she's fully serviced."
                      className="flex-1 min-w-0 text-sm border border-hairline-strong rounded-ctl px-3 py-2 focus:outline-none focus:border-accent-500 focus:ring-1 focus:ring-accent-500"
                    />
                    <button
                      onClick={() => void reviseCopy()}
                      disabled={!changeReq.trim() || revising || writing}
                      className="text-xs font-medium px-3 py-1.5 rounded-ctl border border-hairline-strong bg-white text-ink-600 hover:border-ink-400 disabled:opacity-40 transition-colors shrink-0"
                    >
                      {revising ? "Rewriting…" : "Rewrite"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {/* Render + preview */}
      <div className="bg-white border border-hairline rounded-card shadow-elev-1 p-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <p className="text-sm font-semibold text-ink-900">{result ? "Your video is ready" : phase === "rendering" ? "Rendering…" : phase === "loading" ? (musicLoading !== null ? "Loading instruments…" : depthReading ? "Reading depth…" : "Loading photos…") : "Ready to make"}</p>
            <p className="text-xs text-ink-400 mt-0.5">
              {result ? `${SPEC[result.format].label} · ${result.seconds}s · ${result.music ? finishedTrack ? `finished track (${result.music})` : `original YachtPics music (${result.music}) \u2014 free to post anywhere` : "silent (add trending audio when you post)"}` : "Renders right here in your browser — usually under a minute."}
            </p>
          </div>
          <div className="flex gap-2">
            {busy ? (
              <button onClick={() => { cancelRef.current = true; }} className="text-sm font-medium px-4 py-2.5 rounded-ctl border border-hairline-strong text-ink-600 hover:border-ink-400 transition-colors">Cancel</button>
            ) : (
              <button onClick={render} disabled={photoCount === 0 || supported === false}
                className="bg-accent-500 hover:bg-accent-400 disabled:opacity-40 text-ink-950 text-sm font-semibold px-5 py-2.5 rounded-ctl transition-colors">
                {result ? "Make it again" : `Make the ${format === "reel" ? "reel" : "film"}`}
              </button>
            )}
          </div>
        </div>

        {busy && (
          <div className="mt-4">
            <div className="h-1.5 w-full bg-ink-100 rounded-full overflow-hidden">
              <div className="h-full bg-accent-500 transition-[width] duration-200" style={{ width: `${musicLoading ?? progress}%` }} />
            </div>
            <p className="text-xs text-ink-400 mt-1.5">{musicLoading !== null ? "Loading instruments" : phase === "loading" ? (depthReading ? "Reading depth" : "Loading photos") : "Encoding frames"} · {musicLoading ?? progress}%</p>
          </div>
        )}

        {phase === "error" && errorMsg && (
          <p className="mt-4 text-sm text-danger-700">{errorMsg}</p>
        )}
        {clipNote && <p className="mt-4 text-sm text-warn-700">{clipNote}</p>}
        {!busy && photoCount === 0 && chosenClipCount > 0 && (
          <p className="mt-4 text-xs text-ink-500">Add at least one photo &mdash; the title sits on a photograph.</p>
        )}

        {/* The working canvas doubles as the live preview while rendering. */}
        <div className={`mt-5 flex justify-center ${result ? "hidden" : ""}`}>
          <canvas ref={canvasRef} className="rounded-sm shadow-print w-full" style={{ maxWidth: format === "reel" ? 300 : 560, aspectRatio: `${s.w} / ${s.h}`, background: style.ground }} />
        </div>

        {result && (
          <>
            <div className="mt-5 flex justify-center">
              {/* On a metered listing the player's own Download menu and the
                  right-click "Save video as" would take a reel off the page
                  without a claim, so both are switched off there. (Not a lock —
                  a determined user can still dig the blob out; it keeps the
                  honest path the obvious one.) */}
              <video src={result.url} controls playsInline className="rounded-sm shadow-print bg-ink-950 w-full" style={{ maxWidth: result.format === "reel" ? 300 : 560 }}
                controlsList={metered ? "nodownload" : undefined}
                onContextMenu={metered ? (e) => e.preventDefault() : undefined} />
            </div>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {locked && assistantGate ? (
                <p className="text-sm text-ink-500 text-center max-w-md">{assistantGate.needs} to download.</p>
              ) : locked ? (
                <Link href={BILLING_PATH} className="bg-accent-500 hover:bg-accent-400 text-ink-950 text-sm font-semibold px-6 py-2.5 rounded-ctl transition-colors">{PLAN_GATE_LINK} to download</Link>
              ) : allowanceSpent && assistantGate ? (
                <p className="text-sm text-ink-500 text-center max-w-md">
                  The two reels included with this listing have been used. More reels are off {assistantGate.untilPlan}.
                </p>
              ) : allowanceSpent ? (
                <p className="text-sm text-ink-500 text-center max-w-md">
                  The two reels included with this listing have been used. Unlimited reels, with original music you can post anywhere: {PLAN_GATE_LINE.charAt(0).toLowerCase() + PLAN_GATE_LINE.slice(1)}{" "}
                  <Link href={BILLING_PATH} className="text-accent-700 font-semibold hover:underline">{PLAN_GATE_LINK}</Link>
                </p>
              ) : (
                <>
                  <button onClick={download} className="bg-ink-950 hover:bg-ink-800 text-white text-sm font-semibold px-6 py-2.5 rounded-ctl transition-colors">⬇ Download MP4</button>
                  {/* Admin only: the Publish panel (YouTube, Facebook Page, Instagram). */}
                  {showSocial && (
                    <button onClick={() => setSocialOpen(true)} disabled={!!socialBlocked} title={socialBlocked ?? undefined}
                      className="bg-white border border-hairline-strong hover:border-ink-400 disabled:opacity-50 disabled:cursor-not-allowed text-ink-800 text-sm font-semibold px-6 py-2.5 rounded-ctl transition-colors">
                      Publish
                    </button>
                  )}
                  {/* Admin only: one of the public /see page's two reels. */}
                  {showShowcase && result.format === "reel" && (
                    <div className="relative">
                      <button onClick={() => setShowcaseMenu((o) => !o)} disabled={!!showcaseBusy} aria-haspopup="menu" aria-expanded={showcaseMenu}
                        className="bg-white border border-hairline-strong hover:border-ink-400 disabled:opacity-50 text-ink-800 text-sm font-semibold px-6 py-2.5 rounded-ctl transition-colors">
                        {showcaseBusy ? `Saving… ${showcaseBusy.pct}%` : "Save to showcase ▾"}
                      </button>
                      {showcaseMenu && (
                        <div role="menu" className="absolute left-1/2 -translate-x-1/2 mt-1 z-20 w-48 bg-white border border-hairline-strong rounded-ctl shadow-elev-2 py-1">
                          {SHOWCASE_LOOKS.map((l) => (
                            <button key={l.look} role="menuitem" onClick={() => saveToShowcase(l.look)}
                              className="block w-full text-left px-4 py-2.5 text-sm text-ink-800 hover:bg-ink-50">
                              {l.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {/* Already on the phone that made it: the share sheet is the
                      only door to the camera roll and the phone's apps. */}
                  {canSaveToCameraRoll && (
                    <button onClick={saveToCameraRoll}
                      title="Opens your phone's share menu: Instagram, Facebook, Messages, or Save Video to your camera roll"
                      className="bg-accent-500 hover:bg-accent-400 text-ink-950 text-sm font-semibold px-6 py-2.5 rounded-ctl transition-colors">
                      📲 Share from my phone
                    </button>
                  )}
                  {/* The pickup link is signed against the listing, so it only
                      exists where there is one. */}
                  {listingId && (
                    <button onClick={sendToPhone} disabled={sendingPhone}
                      className="bg-accent-500 hover:bg-accent-400 disabled:opacity-50 text-ink-950 text-sm font-semibold px-6 py-2.5 rounded-ctl transition-colors">
                      {sendingPhone ? `Sending… ${phonePct}%` : "📱 Send to my phone"}
                    </button>
                  )}
                  {listingId && result.format === "film" && !ypBrand && (
                    <button onClick={addToListing} disabled={adding || added}
                      className="text-sm font-semibold px-6 py-2.5 rounded-ctl border border-hairline-strong text-ink-700 hover:border-ink-400 disabled:opacity-50 transition-colors">
                      {added ? "✓ Added to this listing" : adding ? "Adding…" : "Add film to this listing"}
                    </button>
                  )}
                </>
              )}
            </div>
            {showAllowanceLine && (
              <p className="text-xs text-ink-400 text-center mt-2">Included with this listing: {allowance!.remaining} of 2 left.</p>
            )}
            {shareAgain && !allowanceSpent && (
              <p className="text-xs text-ink-500 text-center mt-2">Tap <span className="font-semibold">Share from my phone</span> once more to open the share menu.</p>
            )}
            {/* Said before the share menu opens: the caption never fills in by itself. */}
            {canSaveToCameraRoll && !shareCaptionCopied && !!caption.trim() && !locked && !allowanceSpent && (
              <p className="text-xs text-ink-500 text-center mt-2">Share from my phone copies your caption. In the post, press and hold, then tap Paste.</p>
            )}
            {canSaveToCameraRoll && shareCaptionCopied && !locked && !allowanceSpent && (
              <p className="text-xs text-ink-500 text-center mt-2">Caption copied. Press and hold in the post, then tap Paste.</p>
            )}
            {phoneError && <p className="mt-3 text-sm text-danger-700 text-center">{phoneError}</p>}
            {showcaseNote && (
              <p className={`mt-3 text-sm text-center ${showcaseNote.ok ? "text-success-700" : "text-danger-700"}`}>{showcaseNote.text}</p>
            )}
            {showSocial && socialBlocked && !locked && !allowanceSpent && (
              <p className="mt-2 text-xs text-warn-800 text-center">{socialBlocked}</p>
            )}
            {showSocial && listingId && (
              <PublishSummary kind="listing_reel" id={listingId} className="justify-center mt-2" />
            )}
            {socialOpen && showSocial && listingId && !socialBlocked && (
              <PublishDialog
                source={{
                  kind: "listing_reel", id: listingId, upload: uploadForSocial,
                  durationSec: socialSeconds, width: SPEC[result.format].w, height: SPEC[result.format].h,
                  blob: result.blob, renderId: result.renderId, uploadCover: uploadCoverForSocial,
                  creditBrokerId: source.creditBrokerId,
                  wide: result.format === "reel" ? undefined : {},
                }}
                title={`${listing.vessel_name ?? "Listing"} \u00b7 ${result.format === "reel" ? "Reel" : "Film"} \u00b7 ${result.seconds}s`}
                defaultCaption={socialCaption(listing, broker)}
                onClose={() => setSocialOpen(false)}
              />
            )}

            {phone && (
              <div className="mt-5 bg-ink-50 border border-hairline rounded-ctl p-5 flex flex-col sm:flex-row items-center gap-5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={phone.qr} alt="Scan to save the reel" className="w-56 h-56 sm:w-64 sm:h-64 rounded-sm border border-hairline-strong bg-white shrink-0" />
                <div className="text-sm text-ink-700">
                  <p className="font-semibold text-ink-900">Point your phone&rsquo;s camera at the code</p>
                  <p className="text-ink-600 mt-1">Tap the link that pops up and the reel saves to your camera roll. Then open Instagram, choose it, add your audio and caption.</p>
                  <p className="text-xs text-ink-400 mt-2">
                    {phone.emailedTo ? `Also emailed to ${phone.emailedTo} as a backup. ` : ""}This pickup link works for 24 hours — once the reel is on your phone it&rsquo;s yours to keep, and you can make it again here any time.
                    {" "}<a href={phone.url} className="text-accent-700 font-semibold hover:underline" target="_blank" rel="noopener noreferrer">Open it here</a>
                  </p>
                </div>
              </div>
            )}

            {listingId && result.format === "film" && !added && !locked && !allowanceSpent && (
              <p className="text-xs text-ink-400 text-center mt-2">Adding it puts the film on the Video tab of your client slideshow and in Send to Client.</p>
            )}
            {result.format === "reel" && (
              <p className="text-xs text-ink-400 text-center mt-2">Post it from your phone: save the file, open Instagram → Reel, pick it, then add audio and your caption.</p>
            )}
          </>
        )}
      </div>

      {/* Caption helper — reuse the Social Post caption on the same listing */}
      {listingId && (
        <p className="text-xs text-ink-400 mt-4">
          Need a caption? <Link href={`/dashboard/listings/${listingId}/social`} className="text-accent-700 font-semibold hover:underline">Social Post</Link> writes one with hashtags for this listing.
        </p>
      )}
    </div>
  );
}