"use client";

import Link from "next/link";
import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import RetryImg from "@/components/RetryImg";
import { useProgressivePhotoUrls, type ClientPhotoUrls } from "@/lib/useSelfRefreshingUrls";
import { photoAlt } from "@/lib/photoAlt";
import PresentedThrough from "@/components/PresentedThrough";
import VideoStack, { videoLabel } from "@/components/VideoStack";
import { BookendFrame, BookendOpener } from "@/components/SlideshowBookends";
import type { LogoBookends } from "@/lib/logoBookends";
import { askLabel, inquiryForm } from "@/lib/knownClient";

interface Photo {
  id: string;
  /** Main-slide size (2000px box). */
  url: string | null;
  /** Filmstrip / grid size (600px box). */
  thumbUrl?: string | null;
  category: string | null;
  filename: string | null;
}

interface Video {
  id: string;
  url: string | null;
  filename: string | null;
  title?: string | null;
  posterUrl?: string | null;
}

interface Listing {
  vessel_name: string | null;
  vessel_type: string | null;
  year: number | null;
  length_ft: number | null;
  make: string | null;
  model: string | null;
  asking_price: number | null;
  location: string | null;
  description?: string | null;
  beam_ft?: number | null;
  draft_ft?: number | null;
  staterooms?: number | null;
  heads?: number | null;
  engines?: string | null;
  engine_hours?: number | null;
  fuel_type?: string | null;
  cruising_speed_kn?: number | null;
  max_speed_kn?: number | null;
  hull_material?: string | null;
}

interface BrokerInfo {
  name: string;
  firstName?: string | null;
  brokerage: string | null;
  phone: string | null;
  website: string | null;
  logoUrl: string | null;
}

interface Props {
  listingId: string;
  slug: string;
  listing: Listing;
  broker: BrokerInfo;
  photos: Photo[];
  videos?: Video[];
  brokerId?: string;
  source?: string;
  /** Token from a tracked Send-to-Client link — attributes this visit to a named recipient. */
  sendToken?: string | null;
  /** That link was sent to one known client: offer the message-only form (src/lib/knownClient.ts). */
  knownClient?: boolean;
  /** Matterport / VRCloud / Kuula etc. Opens in a new tab. */
  tourUrl?: string | null;
  /** Signed URL of the deck plan image, if the broker uploaded one. */
  deckPlanUrl?: string | null;
  /**
   * Broker Websites (Oct 26): the same viewer inside a broker's site at
   * /b/{site}/yachts/{boat}. `urlsEndpoint` is the site-scoped link-refresh
   * route (default /api/s/{slug}/urls); `embedded` drops the viewer's own
   * page chrome (vessel title, broker footer, Request Info, YachtPics credit —
   * the site page provides its own) and the full-screen height; `site` is the
   * site's slug, sent with views/events so they're accepted for a boat whose
   * slideshow isn't published.
   */
  urlsEndpoint?: string;
  embedded?: boolean;
  site?: string | null;
  /**
   * The owner (or their team / an admin) previewing while the owner has no
   * plan (Oct 29): a slim dismissible bar says this is what the buyer sees,
   * and nothing is recorded as a buyer view or event.
   */
  ownerPreview?: boolean;
  /**
   * With ownerPreview, when the viewer is the broker's assistant (Nov 11):
   * the line to show instead of the "Choose a plan" pitch (no Billing link).
   */
  ownerPreviewNote?: string | null;
  /** The owner's side looking while the link is live through its first-send window: a normal page, nothing recorded. */
  uncounted?: boolean;
  /**
   * Logo bookends (Nov 25, src/lib/logoBookends.ts): the broker's (or their
   * office's) opening logo shown over the page as it loads, and the closing
   * logo as a final slide after the last photo. Never on a broker website
   * (`embedded`). Absent or null: none, exactly as before.
   */
  bookends?: LogoBookends | null;
}

type EventKind = "dwell" | "favorite" | "unfavorite" | "video_play" | "tour_click" | "deck_plan_view" | "details_view";

/** A per-visit id — random, kept for this tab only, never a cookie. */
function getSessionId(slug: string): string {
  const key = `ss_session_${slug}`;
  try {
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const fresh = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    sessionStorage.setItem(key, fresh);
    return fresh;
  } catch {
    return Math.random().toString(36).slice(2, 10);
  }
}

/** Favorites live in the viewer's browser so they survive a reload. */
function loadFavorites(slug: string): Set<string> {
  try {
    const raw = localStorage.getItem(`ss_fav_${slug}`);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}
function saveFavorites(slug: string, favs: Set<string>) {
  try { localStorage.setItem(`ss_fav_${slug}`, JSON.stringify(Array.from(favs))); } catch { /* private mode */ }
}

/**
 * A photograph that reveals itself only once it has decoded — no pop-in,
 * no layout shift. The parent supplies a `relative` box with a reserved
 * aspect ratio; until the image arrives, a quiet paper shimmer holds its place.
 *
 * These are time-limited signed Supabase URLs, so they intentionally stay
 * raw <img> (never next/image — the optimizer would cache expiring URLs).
 * They're resized by Supabase on first request, which can answer 429 when a
 * lot render at once — RetryImg re-requests with backoff; onError also lets
 * the viewer re-sign links that have expired.
 */
function FadePhoto({
  src,
  alt,
  eager = false,
  className = "",
  fadeMs = 160,
  retries = 4,
  onLoad,
  onError,
}: {
  src: string;
  alt: string;
  eager?: boolean;
  className?: string;
  fadeMs?: number;
  retries?: number;
  onLoad?: (e: React.SyntheticEvent<HTMLImageElement>) => void;
  onError?: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const el = imgRef.current;
    // Neighbours are preloaded, so the incoming image is usually already
    // cached — left alone it paints at full opacity on its first frame, which
    // reads as a hard cut. Paint one frame at opacity 0, then flip on the next
    // frame so the opacity transition actually runs (a real crossfade).
    if (el && el.complete && el.naturalWidth > 0) {
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setLoaded(true));
      });
      return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); };
    }
  }, [src]);

  return (
    <>
      <RetryImg
        ref={imgRef}
        src={src}
        alt={alt}
        retries={retries}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        onLoad={(e) => {
          setLoaded(true);
          onLoad?.(e);
        }}
        onError={() => onError?.()}
        style={{
          opacity: loaded ? 1 : 0,
          transition: `opacity ${fadeMs}ms cubic-bezier(0.25, 0, 0.15, 1)`,
        }}
        className={className}
      />
    </>
  );
}

export default function SlideshowViewer({ listingId, slug, listing, broker: initialBroker, photos: initialPhotos, videos: initialVideos = [], brokerId, source = "link", sendToken = null, knownClient = false, tourUrl = null, deckPlanUrl: initialDeckPlanUrl = null, urlsEndpoint, embedded = false, site = null, ownerPreview = false, ownerPreviewNote = null, uncounted = false, bookends = null }: Props) {
  // The page signs only the opening photo + first dozen tiles. The rest of
  // the display links arrive in chunks from /api/s/[slug]/urls as they're
  // about to be needed, and everything is re-signed when a tab returns after
  // the two-hour links have gone stale — see useProgressivePhotoUrls.
  const initialPhotoUrls = useMemo(() => {
    const map: ClientPhotoUrls = {};
    initialPhotos.forEach((p) => {
      if (p.url || p.thumbUrl) map[p.id] = { thumb: p.thumbUrl ?? null, full: p.url };
    });
    return map;
  }, [initialPhotos]);
  const initialExtras = useMemo(() => {
    const videoMap: Record<string, { url: string | null; posterUrl: string | null }> = {};
    initialVideos.forEach((v) => { videoMap[v.id] = { url: v.url, posterUrl: v.posterUrl ?? null }; });
    return { videos: videoMap, deckPlanUrl: initialDeckPlanUrl };
  }, [initialVideos, initialDeckPlanUrl]);
  const { photos: livePhotos, extras: liveUrls, want, onMediaError } = useProgressivePhotoUrls({
    endpoint: urlsEndpoint ?? `/api/s/${slug}/urls`,
    initialPhotos: initialPhotoUrls,
    initialExtras,
  });
  const photos = useMemo<Photo[]>(
    () => initialPhotos.map((p) => {
      const u = livePhotos[p.id];
      return { ...p, url: u?.full ?? null, thumbUrl: u?.thumb ?? null };
    }),
    [initialPhotos, livePhotos]
  );
  const videos = useMemo<Video[]>(
    () => initialVideos.map((v) => {
      const u = liveUrls.videos?.[v.id];
      return u ? { ...v, url: u.url ?? v.url, posterUrl: u.posterUrl ?? v.posterUrl ?? null } : v;
    }),
    [initialVideos, liveUrls]
  );
  const deckPlanUrl = liveUrls.deckPlanUrl ?? initialDeckPlanUrl;
  const altFor = (category: string | null) => photoAlt(category, listing.vessel_name);

  // The slideshow and All Photos are photographs only; videos live on their
  // own Video tab (Oct 19) so the slideshow reads as a slideshow.
  const slides = photos;
  const playableVideos = useMemo(() => videos.filter((v) => !!v.url), [videos]);
  const hasVideo = playableVideos.length > 0;

  const [view, setView] = useState<"slideshow" | "grid" | "details" | "video">(
    initialPhotos.length === 0 && initialVideos.some((v) => v.url) ? "video" : "slideshow"
  );
  const [current, setCurrent] = useState(0);
  // Logo bookends: the opener is up from the very first paint (SSR included)
  // while the stage loads the first photo underneath; the closing frame is a
  // final slide at index slides.length — never a photo, never counted.
  const [openerUp, setOpenerUp] = useState(!!bookends && !embedded && initialPhotos.length > 0);
  const closeOn = !!bookends && !embedded && slides.length > 0;
  const lastIndex = closeOn ? slides.length : slides.length - 1;
  const [outgoing, setOutgoing] = useState<number | null>(null);
  const [incomingReady, setIncomingReady] = useState(true);
  // Filmstrip: null = not chosen yet, which means open on a phone held
  // upright (fills the space under the photo) and closed on wider screens.
  // The default is CSS-driven so there's no jump after the page loads.
  const [showThumbs, setShowThumbs] = useState<boolean | null>(null);
  const [isPhone, setIsPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setIsPhone(mq.matches);
    update();
    // Safari before 14 only has the older addListener API.
    if (mq.addEventListener) {
      mq.addEventListener("change", update);
      return () => mq.removeEventListener("change", update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);
  const thumbsOpen = showThumbs ?? isPhone;
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [broker, setBroker] = useState<BrokerInfo>(initialBroker);
  const [verticalIds, setVerticalIds] = useState<Set<string>>(new Set());

  // ── Engagement (anonymous) ─────────────────────────────────────────────
  // What the viewer lingers on and saves is what the broker most wants to
  // know. Events queue up and flush every few seconds, and on the way out
  // via sendBeacon so the last dwell isn't lost.
  const sessionIdRef = useRef<string>("");
  const queueRef = useRef<{ kind: EventKind; photoId?: string; videoId?: string; value?: number; source?: string }[]>([]);
  const startedAtRef = useRef<number>(0);
  const seenRef = useRef<Set<string>>(new Set());
  const slideEnteredAtRef = useRef<number>(0);
  // The opener is gone: the first photo's dwell starts now, so the logo's
  // time is never counted as time on a photo.
  const dismissOpener = useCallback(() => {
    setOpenerUp(false);
    slideEnteredAtRef.current = Date.now();
  }, []);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [favPulse, setFavPulse] = useState<string | null>(null);

  const flush = useCallback((final = false) => {
    if (ownerPreview || uncounted) { queueRef.current = []; return; }
    const events = queueRef.current.splice(0, 60);
    const durationS = startedAtRef.current ? Math.round((Date.now() - startedAtRef.current) / 1000) : 0;
    if (!events.length && !final) return;
    const payload = JSON.stringify({
      listingId,
      slug,
      sessionId: sessionIdRef.current,
      sendToken,
      ...(site ? { site } : {}),
      events,
      session: { durationS, photosSeen: seenRef.current.size },
    });
    try {
      if (final && typeof navigator !== "undefined" && "sendBeacon" in navigator) {
        navigator.sendBeacon("/api/slideshow/event", new Blob([payload], { type: "application/json" }));
        return;
      }
    } catch { /* fall through to fetch */ }
    fetch("/api/slideshow/event", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true }).catch(() => {});
  }, [listingId, slug, sendToken, site, ownerPreview, uncounted]);

  // Every event carries where the visit came from when it isn't a plain link
  // (e.g. "flibs26" from a boat-show dock card), so each one is attributable.
  const eventSource = source && source !== "link" ? source : undefined;
  const track = useCallback((e: { kind: EventKind; photoId?: string; videoId?: string; value?: number }) => {
    queueRef.current.push(eventSource ? { ...e, source: eventSource } : e);
    if (queueRef.current.length >= 20) flush();
  }, [flush, eventSource]);

  useEffect(() => {
    sessionIdRef.current = getSessionId(slug);
    startedAtRef.current = Date.now();
    slideEnteredAtRef.current = Date.now();
    setFavorites(loadFavorites(slug));
    const timer = setInterval(() => flush(), 8000);
    const onHide = () => { if (document.visibilityState === "hidden") flush(true); };
    const onPageHide = () => flush(true);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [slug, flush]);

  function toggleFavorite(photoId: string) {
    const next = new Set(favorites);
    const on = !next.has(photoId);
    if (on) next.add(photoId); else next.delete(photoId);
    saveFavorites(slug, next);
    setFavorites(next);
    track({ kind: on ? "favorite" : "unfavorite", photoId });
    if (on) { setFavPulse(photoId); setTimeout(() => setFavPulse(null), 600); }
  }

  // Inquiry form
  // Owner-preview bar: dismissible for this browser session only.
  const [previewBarHidden, setPreviewBarHidden] = useState(true);
  useEffect(() => {
    if (!ownerPreview) return;
    let hidden = false;
    try { hidden = sessionStorage.getItem(`yp_owner_preview_bar_${slug}`) === "1"; } catch { /* storage blocked */ }
    setPreviewBarHidden(hidden);
  }, [ownerPreview, slug]);
  const hidePreviewBar = () => {
    try { sessionStorage.setItem(`yp_owner_preview_bar_${slug}`, "1"); } catch { /* storage blocked */ }
    setPreviewBarHidden(true);
  };

  const [inquireOpen, setInquireOpen] = useState(false);
  const [inq, setInq] = useState({ name: "", email: "", phone: "", message: "" });
  const [inqBusy, setInqBusy] = useState(false);
  const [inqSent, setInqSent] = useState(false);
  const [inqError, setInqError] = useState("");
  // A link sent to one client asks only for a message. Who it will be sent as
  // is fetched when the form opens; if that can't be shown, or the reader says
  // it isn't them, they get the full form.
  const [notMe, setNotMe] = useState(false);
  const [sendAs, setSendAs] = useState<string | null>(null);
  const askOnly = inquiryForm(knownClient, notMe) === "ask";
  const askText = askLabel(broker.firstName);

  function openInquiry() {
    setInquireOpen(true);
    setInqSent(false);
    setInqError("");
    if (!askOnly || sendAs) return;
    fetch(`/api/s/${slug}/inquire?t=${encodeURIComponent(sendToken ?? "")}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (d && typeof d.as === "string" && d.as) setSendAs(d.as); else setNotMe(true); })
      .catch(() => setNotMe(true));
  }

  async function submitInquiry(e: React.FormEvent) {
    e.preventDefault();
    if (askOnly ? !sendAs || !inq.message.trim() : !inq.name.trim() || !inq.email.trim()) return;
    setInqBusy(true);
    setInqError("");
    try {
      const res = await fetch(`/api/s/${slug}/inquire`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(askOnly ? { ask: true, sendToken, message: inq.message } : { ...inq, source }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.needDetails) setNotMe(true);
        throw new Error(data.error ?? "Something went wrong.");
      }
      setInqSent(true);
    } catch (err) {
      setInqError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setInqBusy(false);
    }
  }

  function handleImgLoad(e: React.SyntheticEvent<HTMLImageElement>, id: string) {
    const img = e.currentTarget;
    if (img.naturalHeight > img.naturalWidth) {
      setVerticalIds((prev) => { const next = new Set(prev); next.add(id); return next; });
    }
  }

  // "…/s/slug#video" opens straight on the Video tab — for "watch the video" links.
  useEffect(() => {
    if (window.location.hash.toLowerCase() === "#video" && hasVideo) { setView("video"); setOpenerUp(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track view once per session
  useEffect(() => {
    const key = `viewed_${slug}`;
    if (ownerPreview || uncounted) return; // an owner preview is not a buyer view
    if (typeof sessionStorage !== "undefined" && !sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1");
      fetch("/api/slideshow/view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId, slug, source, sendToken, sessionId: getSessionId(slug), referrer: document.referrer || undefined, ...(site ? { site } : {}) }),
      }).catch(() => {});
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listingId, slug]);

  useEffect(() => {
    if (!brokerId) return;
    fetch(`/api/broker-details?id=${brokerId}`)
      .then((r) => r.json())
      .then((d) => {
        if (d && !d.error) {
          setBroker((prev) => ({
            ...prev,
            brokerage: d.brokerage_name ?? prev.brokerage,
            website: d.brokerage_website ?? prev.website,
            logoUrl: d.logo_url ?? prev.logoUrl,
          }));
        }
      })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brokerId]);

  const goTo = useCallback((idx: number) => {
    if (idx === current || idx < 0 || idx > lastIndex) return;
    // How long did they sit on the slide they're leaving? Under 1.5s is a
    // flick-past, not a look — don't count it.
    const leaving = slides[current];
    const dwellMs = Date.now() - slideEnteredAtRef.current;
    if (leaving && dwellMs >= 1500) {
      track({ kind: "dwell", photoId: leaving.id, value: Math.round(dwellMs / 1000) });
    }
    slideEnteredAtRef.current = Date.now();
    const arriving = slides[idx];
    if (arriving) seenRef.current.add(arriving.id);
    if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    setOutgoing(current);
    setIncomingReady(false);
    setCurrent(idx);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setIncomingReady(true);
      });
    });
    fadeTimerRef.current = setTimeout(() => setOutgoing(null), 1300);
  }, [current, slides, track, lastIndex]);

  const prev = useCallback(() => goTo(current - 1), [goTo, current]);
  const next = useCallback(() => goTo(current + 1), [goTo, current]);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (view !== "slideshow") return;
      if (e.key === "ArrowLeft") prev();
      if (e.key === "ArrowRight") next();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [view, prev, next]);

  // Ask for slide-size links just ahead of the viewer (3 back, 8 ahead), so
  // paging never waits and the route sees one call per few slides.
  useEffect(() => {
    const ids: string[] = [];
    for (let i = Math.max(0, current - 3); i <= Math.min(slides.length - 1, current + 8); i++) {
      const s = slides[i];
      if (s) ids.push(s.id);
    }
    if (ids.length) want(ids, "full");
  }, [current, slides, want]);

  // Tile links for the filmstrip / grid once either is opened: chunks of 60,
  // in show order, one after another (the first dozen came with the page).
  const allPhotoIds = useMemo(() => initialPhotos.map((p) => p.id), [initialPhotos]);
  useEffect(() => {
    if (view === "grid" || thumbsOpen) want(allPhotoIds, "thumb");
  }, [view, thumbsOpen, allPhotoIds, want]);

  // Warm the neighbouring photographs so paging feels instant.
  useEffect(() => {
    [current - 1, current + 1].forEach((i) => {
      const s = slides[i];
      if (s && s.url) {
        const img = new window.Image();
        img.decoding = "async";
        // A neighbour failing on old links re-signs before the viewer gets there.
        img.onerror = () => onMediaError();
        img.src = s.url;
      }
    });
  }, [current, slides, onMediaError]);

  useEffect(() => {
    const first = slides[0];
    if (first) seenRef.current.add(first.id);
  }, [slides]);

  const vesselTitle = [listing.year, listing.make, listing.model, listing.vessel_name]
    .filter(Boolean)
    .join(" ");
  const vesselDetails = [
    listing.vessel_type,
    listing.length_ft ? `${listing.length_ft}′` : null,
    listing.location,
    listing.asking_price
      ? `$${listing.asking_price.toLocaleString("en-US")}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const specRows: [string, string][] = [];
  const addSpec = (label: string, val: unknown, suffix = "") => {
    if (val !== null && val !== undefined && val !== "") specRows.push([label, `${val}${suffix}`]);
  };
  addSpec("Year", listing.year);
  addSpec("Length", listing.length_ft, "′");
  addSpec("Beam", listing.beam_ft, "′");
  addSpec("Draft", listing.draft_ft, "′");
  addSpec("Staterooms", listing.staterooms);
  addSpec("Heads", listing.heads);
  addSpec("Engines", listing.engines);
  addSpec("Engine Hours", listing.engine_hours != null ? Number(listing.engine_hours).toLocaleString("en-US") : null);
  addSpec("Fuel", listing.fuel_type);
  addSpec("Cruising", listing.cruising_speed_kn, " kn");
  addSpec("Max Speed", listing.max_speed_kn, " kn");
  addSpec("Hull", listing.hull_material);
  addSpec("Location", listing.location);
  const hasDetails = specRows.length > 0 || !!listing.description || !!deckPlanUrl;

  if (slides.length === 0 && !hasVideo) {
    return (
      <div className="min-h-screen bg-ink-50 flex items-center justify-center">
        <p className="label-caps text-ink-600">No photos available</p>
      </div>
    );
  }

  const currentSlide = slides[current] as Photo | undefined;
  // The closing logo frame (a slide after the last photo, not a photo).
  const atClose = closeOn && current === slides.length;
  const outgoingSlide = outgoing !== null ? slides[outgoing] : null;
  const caption = currentSlide?.category ?? "";

  const tabClass = (active: boolean) =>
    `flex-1 shrink-0 whitespace-nowrap text-center px-2 sm:flex-none sm:px-3 text-xs font-medium min-h-[44px] sm:min-h-0 sm:py-1.5 rounded-[6px] transition-colors duration-base ease-quiet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
      active ? "bg-ink-950 text-white" : "text-ink-500 hover:text-ink-900"
    }`;

  const arrowClass =
    "absolute top-1/2 -translate-y-1/2 z-[2] hidden sm:flex h-11 w-11 items-center justify-center rounded-full " +
    "border border-hairline bg-white text-ink-700 text-2xl leading-none shadow-elev-1 " +
    "hover:bg-ink-50 hover:text-ink-950 transition-colors duration-base ease-quiet " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500";

  // Phone only: plain chevrons in the controls row under the photo. Greyed and
  // inert at either end, where the on-photo arrows simply don't show.
  const phoneArrowClass =
    "flex sm:hidden h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-800 " +
    "hover:text-ink-950 transition-colors duration-base ease-quiet disabled:text-ink-300 disabled:pointer-events-none " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500";

  return (
    <div className={embedded ? "bg-ink-50 flex flex-col" : "min-h-screen bg-ink-50 flex flex-col"}>
      {openerUp && bookends && <BookendOpener ground={bookends.ground} src={bookends.openUrl} onDone={dismissOpener} />}
      {ownerPreview && !previewBarHidden && (
        <div role="status" className="bg-ink-950 text-white/85 text-xs sm:text-[0.8125rem] px-4 sm:px-6 py-2 flex items-center justify-between gap-3">
          {ownerPreviewNote ? (
            <p className="min-w-0 leading-snug">{ownerPreviewNote}</p>
          ) : (
            <p className="min-w-0 leading-snug">
              This is what your buyer sees. Sending it and the share link come with a Portal plan.{" "}
              <Link href="/dashboard/billing" className="text-accent-300 hover:text-accent-200 font-medium whitespace-nowrap">Choose a plan &rarr;</Link>
            </p>
          )}
          <button type="button" onClick={hidePreviewBar} aria-label="Dismiss" className="shrink-0 w-8 h-8 inline-flex items-center justify-center text-white/50 hover:text-white text-lg leading-none">&times;</button>
        </div>
      )}
      {/* Header — one hairline between the vessel and its photographs */}
      {/* Phone held upright: the vessel gets its own full-width line(s) and the
          tabs a row of their own beneath. sm and up (and short landscape
          phones) keep the single row: title left, tabs right. */}
      <div className={`flex flex-col items-stretch gap-3 sm:flex-row sm:items-center [@media(orientation:landscape)_and_(max-height:499px)]:flex-row [@media(orientation:landscape)_and_(max-height:499px)]:items-center ${embedded ? "sm:justify-end [@media(orientation:landscape)_and_(max-height:499px)]:justify-end" : "sm:justify-between [@media(orientation:landscape)_and_(max-height:499px)]:justify-between"} px-4 sm:px-6 py-3 sm:py-3.5 border-b border-hairline sm:gap-4 sm:overflow-x-auto`}>
        {!embedded && <div className="min-w-0">
          <h1 className="text-ink-900 font-semibold text-base sm:text-lg sm:truncate [@media(orientation:landscape)_and_(max-height:499px)]:truncate">
            {vesselTitle || "Vessel"}
          </h1>
          {vesselDetails && (
            <p className="text-ink-600 text-xs sm:text-sm mt-0.5 sm:truncate [@media(orientation:landscape)_and_(max-height:499px)]:truncate">{vesselDetails}</p>
          )}
        </div>}
        <div className="flex items-center gap-0.5 sm:gap-1 w-full sm:w-auto [@media(orientation:landscape)_and_(max-height:499px)]:w-auto overflow-x-auto scrollbar-hide sm:overflow-visible shrink-0 rounded-ctl border border-hairline bg-white p-1 shadow-elev-1">
          {slides.length > 0 && (
            <>
              <button onClick={() => setView("slideshow")} className={tabClass(view === "slideshow")}>
                Slideshow
              </button>
              <button onClick={() => setView("grid")} className={tabClass(view === "grid")}>
                All Photos
              </button>
            </>
          )}
          {hasVideo && (
            <button onClick={() => setView("video")} className={tabClass(view === "video")}>
              Video
            </button>
          )}
          {hasDetails && (
            <button
              onClick={() => {
                setView("details");
                track({ kind: "details_view" });
                if (deckPlanUrl) track({ kind: "deck_plan_view" });
              }}
              className={tabClass(view === "details")}
            >
              Details
            </button>
          )}
          {tourUrl && (
            <a
              href={tourUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => { track({ kind: "tour_click" }); flush(); }}
              className={`${tabClass(false)} inline-flex items-center gap-1.5 text-accent-700 hover:text-accent-600`}
              title="Open the 360° virtual tour"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18" strokeLinecap="round" />
              </svg>
              360° Tour
            </a>
          )}
        </div>
      </div>

      {view === "video" ? (
        <VideoStack
          videos={playableVideos.map((v) => ({ key: v.id, url: v.url!, posterUrl: v.posterUrl ?? null, label: videoLabel(v.title, v.filename) }))}
          onPlay={(id) => track({ kind: "video_play", videoId: id })}
          onError={onMediaError}
        />
      ) : view === "slideshow" && (currentSlide || atClose) ? (
        <>
          {/* Main slide — a print on paper: the photograph claims the stage, lifted by its shadow */}
          {/* Phone: the stage sits right under the header, full width less the
              page margin, sized to the photo (3:2, or 62vh for an upright
              shot) so there are no empty bands. sm and up: unchanged. */}
          <div
            className={`relative select-none overflow-visible mx-4 mt-3 ${
              currentSlide && verticalIds.has(currentSlide.id) ? "h-[max(35vh,min(62vh,calc(100vh-360px)))]" : "aspect-[3/2] max-h-[62vh]"
            } sm:mx-0 sm:mt-0 sm:flex-1 sm:overflow-hidden sm:h-auto sm:aspect-auto sm:max-h-none sm:min-h-[calc(100vh-240px)]`}
            onTouchStart={(e) => setTouchStart(e.touches[0].clientX)}
            onTouchEnd={(e) => {
              if (touchStart === null) return;
              const diff = touchStart - e.changedTouches[0].clientX;
              if (Math.abs(diff) > 50) diff > 0 ? next() : prev();
              setTouchStart(null);
            }}
          >
            {/* Outgoing photo. It fades OUT as the incoming fades in — a true crossfade — so a
                wider outgoing shot doesn't leave its edges hanging when the
                incoming is a different shape (e.g. horizontal → vertical). */}
            {closeOn && bookends && outgoing === slides.length && (
              <div
                key={`out-${outgoing}`}
                className="absolute inset-0 sm:p-5"
                style={{ zIndex: 0, opacity: incomingReady ? 0 : 1, transition: "opacity 1200ms cubic-bezier(0.25, 0, 0.15, 1)" }}
              >
                <div className="relative w-full h-full shadow-print">
                  <BookendFrame ground={bookends.ground} src={bookends.closeUrl} />
                </div>
              </div>
            )}
            {outgoingSlide && (outgoingSlide.url ?? outgoingSlide.thumbUrl) && (
              <div
                key={`out-${outgoing}`}
                className="absolute inset-0 flex items-start justify-center sm:items-center sm:p-5"
                style={{
                  zIndex: 0,
                  opacity: incomingReady ? 0 : 1,
                  // A true cross-dissolve: both photos move together over the same
                  // window. Holding this one opaque only reads right when the shots
                  // are the same shape — follow a wide shot with a tall one and the
                  // wide one's wings sit either side of the new photo, then wink
                  // out. Fading both at once dissolves the wings with the frame.
                  // The flash this stagger was added to fix turned out to be the
                  // unpainted element + loading placeholder, both since fixed.
                  transition: "opacity 1200ms cubic-bezier(0.25, 0, 0.15, 1)",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={(outgoingSlide.url ?? outgoingSlide.thumbUrl)!}
                  alt=""
                  decoding="sync"
                  className="max-h-full max-w-full object-contain rounded-[2px] shadow-print"
                />
              </div>
            )}

            {/* Current slide */}
            {/* A photo whose slide-size link is still on its way shows its tile
                copy meanwhile (when we have one); FadePhoto swaps in place. */}
            {atClose && bookends && (
              <div
                key={`in-${current}`}
                className="absolute inset-0 sm:p-5"
                style={{ zIndex: 1, opacity: incomingReady ? 1 : 0, transition: "opacity 1200ms cubic-bezier(0.25, 0, 0.15, 1)" }}
              >
                <div className="relative w-full h-full shadow-print">
                  <BookendFrame ground={bookends.ground} src={bookends.closeUrl} />
                </div>
              </div>
            )}
            {currentSlide && (currentSlide.url ?? currentSlide.thumbUrl) && (
              <div
                key={`in-${current}`}
                className="absolute inset-0 flex items-start justify-center sm:items-center sm:p-5"
                style={{ zIndex: 1 }}
              >
                <FadePhoto
                  src={(currentSlide.url ?? currentSlide.thumbUrl)!}
                  alt={altFor(currentSlide.category)}
                  eager
                  fadeMs={1200}
                  retries={3}
                  onError={onMediaError}
                  onLoad={(e) => handleImgLoad(e, currentSlide.id)}
                  className="max-h-full max-w-full object-contain rounded-[2px] shadow-print"
                />
              </div>
            )}

            {/* Save this photo — a quiet heart, bottom-right of the stage */}
            {currentSlide && <button
              onClick={() => toggleFavorite(currentSlide.id)}
              aria-label={favorites.has(currentSlide.id) ? "Remove from saved photos" : "Save this photo"}
              aria-pressed={favorites.has(currentSlide.id)}
              className={`absolute bottom-3 right-3 z-[3] hidden sm:flex h-11 w-11 items-center justify-center rounded-full border border-hairline bg-white shadow-elev-1 transition-all duration-base ease-quiet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                favorites.has(currentSlide.id) ? "text-accent-600" : "text-ink-400 hover:text-ink-700"
              } ${favPulse === currentSlide.id ? "scale-110" : ""}`}
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill={favorites.has(currentSlide.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 21s-7.5-4.6-9.5-9.2C1.2 8.6 3.4 5 7 5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.6 0 5.8 3.6 4.5 6.8C19.5 16.4 12 21 12 21z" />
              </svg>
            </button>}

            {/* Prev */}
            {current > 0 && (
              <button onClick={prev} aria-label="Previous photo" className={`${arrowClass} left-3`}>
                ‹
              </button>
            )}

            {/* Next */}
            {current < lastIndex && (
              <button onClick={next} aria-label="Next photo" className={`${arrowClass} right-3`}>
                ›
              </button>
            )}
          </div>

          {/* Caption + counter, with a filmstrip toggle. On a phone this is the
              controls row: heart · ‹ counter › · filmstrip — nothing sits on the photo. */}
          <div className="flex items-center justify-between gap-0 pt-1 px-2 sm:justify-center sm:gap-3 sm:pt-2 sm:pb-1.5 sm:px-4">
            {currentSlide ? <button
              onClick={() => toggleFavorite(currentSlide.id)}
              aria-label={favorites.has(currentSlide.id) ? "Remove from saved photos" : "Save this photo"}
              aria-pressed={favorites.has(currentSlide.id)}
              className={`flex sm:hidden h-11 w-11 shrink-0 items-center justify-center rounded-full transition-all duration-base ease-quiet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                favorites.has(currentSlide.id) ? "text-accent-600" : "text-ink-500 hover:text-ink-800"
              } ${favPulse === currentSlide.id ? "scale-110" : ""}`}
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill={favorites.has(currentSlide.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 21s-7.5-4.6-9.5-9.2C1.2 8.6 3.4 5 7 5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.6 0 5.8 3.6 4.5 6.8C19.5 16.4 12 21 12 21z" />
              </svg>
            </button> : <span className="flex sm:hidden h-11 w-11 shrink-0" aria-hidden="true" />}
            <button
              onClick={prev}
              disabled={current === 0}
              aria-label="Previous photo"
              className={phoneArrowClass}
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 5l-7 7 7 7" />
              </svg>
            </button>
            <p className="label-caps text-ink-600 flex-1 min-w-0 text-center sm:flex-none">
              {atClose ? (
                // The closing frame isn't a photo: no caption, no counter.
                <span aria-hidden="true">&nbsp;</span>
              ) : (
                <>
                  {caption ? `${caption} · ` : ""}
                  <span className="whitespace-nowrap">{current + 1} / {slides.length}</span>
                  {favorites.size > 0 && <span className="text-accent-700 whitespace-nowrap"> · {favorites.size} saved</span>}
                </>
              )}
            </p>
            <button
              onClick={next}
              disabled={current >= lastIndex}
              aria-label="Next photo"
              className={phoneArrowClass}
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
            <button
              onClick={() => setShowThumbs(!thumbsOpen)}
              aria-label={thumbsOpen ? "Hide thumbnails" : "Show thumbnails"}
              aria-pressed={thumbsOpen}
              className={`flex h-11 w-11 shrink-0 sm:h-6 sm:w-6 items-center justify-center rounded transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${thumbsOpen ? "text-ink-800" : "text-ink-400 hover:text-ink-700"}`}
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                <rect x="2" y="6" width="4" height="8" rx="1" />
                <rect x="8" y="6" width="4" height="8" rx="1" />
                <rect x="14" y="6" width="4" height="8" rx="1" />
              </svg>
            </button>
          </div>

          {/* Thumbnail strip — open by default on a phone (fills the space under
              the photo), hidden by default on wider screens; the toggle decides after that */}
          {showThumbs !== false && (
          <div className={`${showThumbs === null ? "flex sm:hidden" : "flex"} gap-1.5 px-4 pb-3 overflow-x-auto scrollbar-hide`}>
            {slides.map((slide, i) => (
              <button
                key={slide.id}
                onClick={() => goTo(i)}
                aria-label={`Go to slide ${i + 1}`}
                aria-current={i === current}
                className={`shrink-0 overflow-hidden transition-opacity duration-base ease-quiet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                  i === current
                    ? "opacity-100 ring-1 ring-accent-500"
                    : "opacity-50 hover:opacity-100"
                }`}
              >
                {!(slide.thumbUrl ?? slide.url) ? (
                  // Link still on its way — a quiet paper square, not a broken image.
                  <div className="w-[70px] h-11 bg-ink-100" />
                ) : (
                  <RetryImg
                    src={(slide.thumbUrl ?? slide.url)!}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    onError={onMediaError}
                    className="w-[70px] h-11 object-cover"
                  />
                )}
              </button>
            ))}
          </div>
          )}
          {/* Phone: the stage no longer stretches, so this keeps the broker
              footer at the bottom of the screen as before. */}
          <div className="flex-1 sm:hidden" aria-hidden="true" />
        </>
      ) : view === "grid" && slides.length > 0 ? (
        /* Grid view — a gallery wall on paper: large prints on white mats, lifted by their shadows */
        <div className="flex-1 px-3 sm:px-5 py-4 overflow-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
            {photos.map((photo, i) => (
              <button
                key={photo.id}
                type="button"
                onClick={() => {
                  setCurrent(i);
                  setView("slideshow");
                }}
                aria-label={`Open photo ${i + 1}${photo.category ? ` — ${photo.category}` : ""}`}
                className={`group relative w-full overflow-hidden rounded-[2px] bg-white shadow-print focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-50 ${
                  verticalIds.has(photo.id) ? "aspect-[3/4]" : "aspect-[4/3]"
                }`}
              >
                {(photo.thumbUrl ?? photo.url) && (
                  <FadePhoto
                    src={(photo.thumbUrl ?? photo.url)!}
                    alt={altFor(photo.category)}
                    eager={i < 3}
                    retries={6}
                    onError={onMediaError}
                    onLoad={(e) => handleImgLoad(e, photo.id)}
                    className="absolute inset-0 h-full w-full object-contain"
                  />
                )}
                {favorites.has(photo.id) && (
                  <span className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-accent-600 shadow-elev-1" aria-label="Saved">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M12 21s-7.5-4.6-9.5-9.2C1.2 8.6 3.4 5 7 5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.6 0 5.8 3.6 4.5 6.8C19.5 16.4 12 21 12 21z" />
                    </svg>
                  </span>
                )}
                {/* Caption on demand — the resting state is just the photograph */}
                <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end px-3 pb-2.5 pt-10 bg-gradient-to-t from-ink-950/80 to-transparent opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-base ease-quiet">
                  <span className="label-caps-inverse">
                    {String(i + 1).padStart(2, "0")} · {photo.category ?? "Other"}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        /* Details view */
        <div className="flex-1 px-5 sm:px-8 py-8 overflow-auto">
          <div className="max-w-2xl mx-auto">
            {specRows.length > 0 && (
              <>
                <h2 className="label-caps text-ink-600 mb-5">Specifications</h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-5 mb-10">
                  {specRows.map(([label, val]) => (
                    <div key={label} className="border-t border-hairline pt-2.5">
                      <p className="label-caps text-ink-600">{label}</p>
                      <p className="text-sm text-ink-900 font-medium mt-1">{val}</p>
                    </div>
                  ))}
                </div>
              </>
            )}
            {listing.description && (
              <>
                <h2 className="label-caps text-ink-600 mb-3">About this yacht</h2>
                <p className="text-sm text-ink-700 leading-relaxed whitespace-pre-wrap">{listing.description}</p>
              </>
            )}
            {deckPlanUrl && (
              <div className={listing.description || specRows.length > 0 ? "mt-10" : ""}>
                <h2 className="label-caps text-ink-600 mb-3">Deck plan</h2>
                <a href={deckPlanUrl} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-[2px] bg-white shadow-print">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={deckPlanUrl} alt="Deck plan" className="w-full h-auto" />
                </a>
                <p className="text-xs text-ink-400 mt-2">Tap to open full size.</p>
              </div>
            )}
            {tourUrl && (
              <a href={tourUrl} target="_blank" rel="noopener noreferrer" onClick={() => { track({ kind: "tour_click" }); flush(); }}
                className="mt-8 inline-flex items-center gap-2 bg-ink-950 hover:bg-ink-800 text-white text-sm font-semibold px-5 py-2.5 rounded-ctl transition-colors duration-base ease-quiet">
                Open the 360° virtual tour →
              </a>
            )}
          </div>
        </div>
      )}

      {/* Broker footer (the site page has its own when embedded) */}
      {!embedded && <div className="border-t border-hairline px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {broker.logoUrl && (
            <div className="shrink-0 h-10 w-24 bg-white border border-hairline rounded-ctl flex items-center justify-center p-1.5 overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={broker.logoUrl}
                alt={broker.brokerage ?? broker.name}
                className="max-h-full max-w-full object-contain"
                onError={(e) => { (e.target as HTMLImageElement).parentElement!.style.display = "none"; }}
              />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-ink-900 text-sm font-semibold truncate">{broker.name}</p>
            {broker.brokerage && (
              <p className="text-ink-600 text-xs mt-0.5 truncate">{broker.brokerage}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={openInquiry}
            className={`${askOnly ? "max-w-[7.5rem] sm:max-w-none leading-tight" : "whitespace-nowrap"} bg-accent-500 hover:bg-accent-400 text-ink-950 text-sm font-semibold px-4 py-2.5 min-h-[44px] rounded-ctl transition-colors duration-base ease-quiet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-50`}
          >
            {askOnly ? askText : "Request Info"}
          </button>
          <div className="text-right">
            {broker.phone && (
              <a
                href={`tel:${broker.phone}`}
                className="text-accent-700 text-sm font-medium block hover:text-accent-600 transition-colors duration-base ease-quiet"
              >
                {broker.phone}
              </a>
            )}
            {broker.website && (
              <a
                href={broker.website.startsWith("http") ? broker.website : `https://${broker.website}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink-600 text-xs hover:text-ink-900 transition-colors duration-base ease-quiet"
              >
                {broker.website.replace(/^https?:\/\//, "")}
              </a>
            )}
          </div>
        </div>
      </div>}

      {/* YachtPics credit — below the broker's footer, never above it */}
      {!embedded && <PresentedThrough className="pb-4" />}

      {/* Inquiry modal */}
      {inquireOpen && !embedded && (
        <div className="fixed inset-0 z-50 bg-ink-950/80 flex items-center justify-center p-4" onClick={() => setInquireOpen(false)}>
          <div className="bg-white rounded-surface shadow-elev-3 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 pt-6 pb-3 border-b border-hairline">
              <div>
                <h2 className="text-h2 text-ink-900">{askOnly ? askText : "Request information"}</h2>
                <p className="text-xs text-ink-400 mt-0.5">{listing.vessel_name ?? "This listing"}</p>
              </div>
              <button
                onClick={() => setInquireOpen(false)}
                aria-label="Close"
                className="flex h-11 w-11 -mr-2 items-center justify-center text-ink-400 hover:text-ink-600 text-xl leading-none transition-colors duration-fast"
              >
                ✕
              </button>
            </div>
            {inqSent ? (
              <div className="px-6 py-10 text-center">
                <p className="text-success-600 text-2xl mb-2">✓</p>
                <p className="text-ink-900 font-semibold text-sm">Thanks — your message is on its way.</p>
                <p className="text-ink-500 text-xs mt-1">{broker.name} will be in touch shortly.</p>
                <button onClick={() => setInquireOpen(false)} className="mt-5 text-sm text-ink-500 hover:text-ink-700 min-h-[44px] px-4">Close</button>
              </div>
            ) : (
              <form onSubmit={submitInquiry} className="px-6 py-5 space-y-3">
                {!askOnly && <>
                <input value={inq.name} onChange={(e) => setInq({ ...inq, name: e.target.value })} required placeholder="Your name"
                  className="w-full border border-hairline-strong rounded-ctl px-3 py-2.5 min-h-[44px] text-sm text-ink-900 placeholder-ink-400 focus:outline-none focus:border-accent-500 transition-colors duration-fast" />
                <input type="email" value={inq.email} onChange={(e) => setInq({ ...inq, email: e.target.value })} required placeholder="Email"
                  className="w-full border border-hairline-strong rounded-ctl px-3 py-2.5 min-h-[44px] text-sm text-ink-900 placeholder-ink-400 focus:outline-none focus:border-accent-500 transition-colors duration-fast" />
                <input value={inq.phone} onChange={(e) => setInq({ ...inq, phone: e.target.value })} placeholder="Phone (optional)"
                  className="w-full border border-hairline-strong rounded-ctl px-3 py-2.5 min-h-[44px] text-sm text-ink-900 placeholder-ink-400 focus:outline-none focus:border-accent-500 transition-colors duration-fast" />
                </>}
                <textarea value={inq.message} onChange={(e) => setInq({ ...inq, message: e.target.value })} rows={askOnly ? 4 : 3} required={askOnly} aria-label="Your message" placeholder={askOnly ? "Your question" : `I'm interested in ${listing.vessel_name ?? "this yacht"}…`}
                  className="w-full border border-hairline-strong rounded-ctl px-3 py-2.5 text-sm text-ink-900 placeholder-ink-400 focus:outline-none focus:border-accent-500 transition-colors duration-fast resize-none" />
                {askOnly && (
                  <p className="text-xs text-ink-500">
                    {sendAs ? `Sending as ${sendAs}. ` : ""}
                    <button type="button" onClick={() => { setNotMe(true); setInqError(""); }} className="py-2 text-accent-700 hover:text-accent-600 underline underline-offset-2">
                      Not you? Tell us who you are
                    </button>
                  </p>
                )}
                {inqError && <p className="text-xs text-danger-600">{inqError}</p>}
                <button type="submit" disabled={inqBusy || (askOnly ? !sendAs || !inq.message.trim() : !inq.name.trim() || !inq.email.trim())}
                  className="w-full bg-accent-500 hover:bg-accent-400 disabled:opacity-40 text-ink-950 text-sm font-semibold py-2.5 min-h-[44px] rounded-ctl transition-colors duration-base ease-quiet">
                  {inqBusy ? "Sending…" : "Send to broker"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
