"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Cormorant_Garamond } from "next/font/google";
import PublishDialog, { PublishSummary } from "@/components/PublishDialog";
import { Button, Card, buttonClasses } from "@/components/ui";
import { FILM_H, FILM_NO_BRANDING_NOTE, FILM_W, type FilmMode } from "@/lib/listingFilm/config";
import { planFilmMusic } from "@/lib/listingFilm/music";
import { clock, planListingFilm, type FilmItem } from "@/lib/listingFilm/plan";
import { FilmCancelled, renderListingFilm, type FilmProgress } from "@/lib/listingFilm/render";
import type { FilmSource } from "@/lib/listingFilm/source";
import { filmFileName, filmTitle, filmYouTubeDescription, filmYouTubeTitle } from "@/lib/listingFilm/words";
import { MUSIC_BLURB, MUSIC_LABEL, MUSIC_MOODS, nextMusicSeed, seedFromString, type MusicMood } from "@/lib/reelMusic";
import { uploadVideoToPrivateBucket } from "@/lib/uploadListingVideo";
import { useMusicPreview } from "./useMusicPreview";

/**
 * Listing film: a wide walk-through video of the boat for the broker's own
 * YouTube channel. The plan (src/lib/listingFilm/plan.ts) picks and orders the
 * photos; here the admin sees it, takes photos out, picks the music and makes
 * it. Rendered in this browser (src/lib/listingFilm/render.ts); it leaves the
 * page only by Download or Publish.
 */

const serif = Cormorant_Garamond({ subsets: ["latin"], weight: ["600"], display: "swap" });

export type FilmViewer = {
  isAdmin: boolean;
  /** The read-only demo: everything on screen, nothing to take away. */
  previewOnly: boolean;
};

type Result = { id: string; blob: Blob; url: string; seconds: number; notes: string[] };

const MODES: { key: FilmMode; label: string }[] = [
  { key: "tour", label: "Tour" },
  { key: "every", label: "Every photo" },
];

/** Neighbors in the same area, as one group in the strip. */
function groups(items: FilmItem[]): { area: string; items: FilmItem[] }[] {
  const out: { area: string; items: FilmItem[] }[] = [];
  items.forEach((it) => {
    const last = out[out.length - 1];
    if (last && last.area === it.area) last.items.push(it);
    else out.push({ area: it.area, items: [it] });
  });
  return out;
}

export default function ListingFilmMaker({ listingId, source, viewer }: { listingId: string; source: FilmSource; viewer: FilmViewer }) {
  const { boat, photos, heroId, manual, thumbs } = source;
  const title = useMemo(() => filmTitle(boat), [boat]);

  // ── What's in the film ──────────────────────────────────────────────────
  const [mode, setMode] = useState<FilmMode>("tour");
  const [removed, setRemoved] = useState<string[]>([]);
  const plans = useMemo(() => {
    const make = (m: FilmMode) => planListingFilm(photos, { mode: m, heroId, manual, removed });
    return { tour: make("tour"), every: make("every") };
  }, [photos, heroId, manual, removed]);
  const plan = plans[mode];
  const strip = useMemo(() => groups(plan.items), [plan]);
  const leftOut = (reason: string) => plan.leftOut.filter((x) => x.reason === reason).length;

  // ── Music ───────────────────────────────────────────────────────────────
  const [mood, setMood] = useState<MusicMood | "off">("elegant");
  const [seed, setSeed] = useState(() => seedFromString(listingId));
  const preview = useMusicPreview();
  const music = useMemo(
    () => (mood === "off" || plan.items.length === 0 ? null : planFilmMusic(plan.totalSec, plan.items.slice(1).map((i) => i.start), mood, seed)),
    [mood, seed, plan]);

  // ── Making it ───────────────────────────────────────────────────────────
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    import("mediabunny")
      .then((mb) => mb.getFirstEncodableVideoCodec(["avc"], { width: FILM_W, height: FILM_H }))
      .then((codec) => { if (live) setSupported(!!codec); }, () => { if (live) setSupported(false); });
    return () => { live = false; };
  }, []);

  const [progress, setProgress] = useState<FilmProgress | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const cancel = useRef(false);
  const busy = progress !== null;
  useEffect(() => () => { cancel.current = true; }, []);
  // Any change to the film makes the finished one out of date.
  useEffect(() => { setResult(null); setError(""); }, [plan, mood, seed]);
  useEffect(() => {
    const url = result?.url;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [result]);
  // Minutes of work: ask before the tab is closed on it.
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  async function make() {
    preview.stop();
    cancel.current = false;
    setError("");
    setResult(null);
    setPublishing(false);
    setProgress({ phase: music ? "music" : "film", pct: 0, secondsLeft: null });
    try {
      const own = getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim();
      const fonts = {
        serif: `${serif.style.fontFamily}, Georgia, serif`,
        sans: `${own ? `${own}, ` : ""}-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`,
      };
      // Loaded before anything is drawn: a canvas silently falls back otherwise.
      await Promise.all([document.fonts.load(`600 100px ${fonts.serif}`), document.fonts.load(`600 30px ${fonts.sans}`)]).catch(() => []);
      const r = await renderListingFilm({
        items: plan.items, totalSec: plan.totalSec, title, fonts, loadPhoto: source.load, music,
        onProgress: setProgress, cancelled: () => cancel.current,
      });
      if (cancel.current) return;
      setResult({ id: `${Date.now()}`, blob: r.blob, url: URL.createObjectURL(r.blob), seconds: r.seconds, notes: r.notes });
    } catch (e) {
      if (!(e instanceof FilmCancelled)) setError(e instanceof Error ? e.message : "Something went wrong while making the film.");
    } finally {
      setProgress(null);
    }
  }

  // ── Publish (admin) ─────────────────────────────────────────────────────
  const [publishing, setPublishing] = useState(false);
  const uploaded = useRef<{ id: string; path: string } | null>(null);
  async function upload(r: Result, onProgress: (pct: number) => void): Promise<string> {
    if (uploaded.current?.id === r.id) { onProgress(100); return uploaded.current.path; }
    const up = await uploadVideoToPrivateBucket({
      file: new File([r.blob], filmFileName(boat), { type: "video/mp4" }), target: { listingId, socialUpload: true }, onProgress,
    });
    if (!up.ok) throw new Error(up.error);
    uploaded.current = { id: r.id, path: up.path };
    return up.path;
  }

  const name = title.name || "Listing";
  const chip = (on: boolean) =>
    `text-xs font-medium px-3 py-2 rounded-ctl border transition-colors disabled:opacity-40 ${on ? "bg-accent-500 text-ink-950 border-accent-500" : "bg-white text-ink-600 border-hairline-strong hover:border-ink-300"}`;

  return (
    <div className="max-w-5xl">
      <div className="mb-6">
        <Link href={`/dashboard/listings/${listingId}`} className="label-caps text-ink-400 hover:text-ink-600 transition-colors duration-fast">← {name}</Link>
        <h1 className="text-display text-ink-900 mt-2">Listing film</h1>
        <p className="text-sm text-ink-500 mt-1">A wide walk-through video of this boat, made from its photos, for YouTube.</p>
      </div>

      {supported === false && (
        <div className="mb-5 px-4 py-3 rounded-ctl text-sm bg-warn-50 border border-warn-200 text-warn-700">
          This browser can&rsquo;t make video. Open the portal in <span className="font-semibold">Chrome, Edge, or Safari</span> on a computer or phone and try again.
        </div>
      )}

      {plan.items.length === 0 && removed.length === 0 ? (
        <p className="text-sm text-ink-500">This listing has no photos to show yet.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 mb-6" role="group" aria-label="Length">
            {MODES.map((m) => {
              const p = plans[m.key];
              const on = mode === m.key;
              return (
                <button key={m.key} type="button" aria-pressed={on} disabled={busy} onClick={() => setMode(m.key)}
                  className={`text-left rounded-card border bg-white p-4 transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${on ? "border-ink-950 ring-1 ring-ink-950" : "border-hairline-strong hover:border-ink-300"}`}>
                  <span className="block text-base font-semibold text-ink-900">{m.label}</span>
                  <span className="block text-sm text-ink-600 mt-0.5 tabular-nums">{p.items.length} {p.items.length === 1 ? "photo" : "photos"} &middot; {clock(p.totalSec)}</span>
                </button>
              );
            })}
          </div>

          <div className="mb-6">
            <p className="label-caps text-ink-500 mb-2">Music</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Music">
              {(["off"] as (MusicMood | "off")[]).concat(MUSIC_MOODS).map((m) => (
                <button key={m} type="button" aria-pressed={mood === m} disabled={busy} onClick={() => { preview.stop(); setMood(m); }} className={chip(mood === m)}>
                  {m === "off" ? "No music" : MUSIC_LABEL[m]}
                </button>
              ))}
            </div>
            {mood !== "off" && (
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <Button size="sm" variant="secondary" disabled={busy || !music} onClick={() => { if (preview.state) preview.stop(); else if (music) void preview.play(music); }}>
                  {preview.state === "composing" ? "Composing\u2026 (stop)" : preview.state === "playing" ? "Stop" : "Preview"}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => { preview.stop(); setSeed((s) => nextMusicSeed(s)); }}>Try another</Button>
                <span className="text-xs text-ink-500">{MUSIC_BLURB[mood]}. The preview plays the first minute.</span>
              </div>
            )}
            {preview.note && <p role="status" className="text-xs text-ink-600 mt-1.5">{preview.note}</p>}
          </div>

          <div className="mb-6">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-2">
              <p className="label-caps text-ink-500">The film, in order</p>
              {removed.length > 0 && (
                <button type="button" disabled={busy} onClick={() => setRemoved([])} className="text-xs font-semibold text-accent-700 hover:underline disabled:opacity-40">
                  Put back {removed.length} removed {removed.length === 1 ? "photo" : "photos"}
                </button>
              )}
            </div>
            <ol className="flex gap-4 overflow-x-auto pb-3">
              {strip.map((g) => (
                <li key={g.items[0].id} className="shrink-0">
                  <p className="text-xs font-medium text-ink-800 whitespace-nowrap mb-1">{g.area} <span className="text-ink-400 tabular-nums">{clock(g.items[0].start)}</span></p>
                  <div className="flex gap-1">
                    {g.items.map((it) => (
                      <div key={it.id} className="relative h-20 w-[7.5rem] shrink-0 overflow-hidden rounded-sm bg-ink-100">
                        {thumbs[it.id] && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={thumbs[it.id]} alt="" loading="lazy" className="h-full w-full object-cover" />
                        )}
                        <button type="button" disabled={busy} onClick={() => setRemoved((r) => r.concat(it.id))} title="Leave out of this film" aria-label={`Leave this ${it.area} photo out of the film`}
                          className="absolute top-1 right-1 h-7 w-7 rounded-full bg-white/90 text-ink-700 text-sm leading-none shadow-elev-1 hover:bg-white disabled:opacity-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
                          &times;
                        </button>
                      </div>
                    ))}
                  </div>
                </li>
              ))}
            </ol>
            <p className="text-xs text-ink-500">
              {[
                plan.capNote,
                mode === "tour" && plans.every.items.length > plan.items.length ? `Tour shows some of every area. Every photo adds ${plans.every.items.length - plan.items.length} more.` : null,
                leftOut("crew") > 0 ? "Crew and captain\u2019s areas are left out." : null,
                leftOut("hidden") > 0 ? "Hidden photos are left out." : null,
              ].filter(Boolean).join(" ")}
            </p>
          </div>

          {!result && (
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <Button disabled={busy || supported !== true || plan.items.length === 0} onClick={() => void make()}>{busy ? "Making the film\u2026" : "Make film"}</Button>
                {busy && <Button variant="ghost" onClick={() => { cancel.current = true; }}>Cancel</Button>}
              </div>
              {progress && (
                <div className="mt-3 max-w-md">
                  <div className="h-1.5 bg-ink-100 rounded-full overflow-hidden" role="progressbar" aria-valuenow={progress.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Making the film">
                    <div className="h-full bg-accent-500 transition-all" style={{ width: `${progress.pct}%` }} />
                  </div>
                  <p className="text-xs text-ink-600 mt-1.5 tabular-nums">
                    {progress.phase === "music" ? "Composing the music" : "Making the film"}: {progress.pct}%
                    {progress.secondsLeft !== null && ` \u00b7 ${progress.secondsLeft < 60 ? "less than a minute left" : `about ${Math.round(progress.secondsLeft / 60)} min left`}`}
                  </p>
                  <p className="text-xs text-ink-500 mt-0.5">Keep this page open until it&rsquo;s done.</p>
                </div>
              )}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-danger-700 mt-3">{error}</p>}
        </>
      )}

      {result && (
        <Card className="p-5">
          <video src={result.url} controls playsInline className="w-full rounded-sm shadow-print bg-ink-950" />
          <div className="flex flex-wrap items-center gap-3 mt-4">
            {viewer.previewOnly
              ? <p className="text-sm text-ink-500">Downloads are off in the demo.</p>
              : <a href={result.url} download={filmFileName(boat)} className={buttonClasses("primary")}>Download MP4</a>}
            {viewer.isAdmin && !viewer.previewOnly && <Button variant="secondary" onClick={() => setPublishing(true)}>Publish</Button>}
            <span className="text-xs text-ink-500 tabular-nums">{clock(result.seconds)} &middot; {Math.max(1, Math.round(result.blob.size / 1048576))} MB</span>
          </div>
          <p className="text-xs text-ink-500 mt-2">{FILM_NO_BRANDING_NOTE}</p>
          {result.notes.map((n) => <p key={n} className="text-xs text-warn-800 mt-1">{n}</p>)}
          {viewer.isAdmin && <PublishSummary kind="listing_reel" id={listingId} className="mt-3" />}
        </Card>
      )}

      {result && publishing && viewer.isAdmin && (
        <PublishDialog
          source={{
            kind: "listing_reel", id: listingId, wide: { youtubeTitle: filmYouTubeTitle(boat), unbranded: true },
            upload: (onProgress) => upload(result, onProgress),
            durationSec: result.seconds, width: FILM_W, height: FILM_H, blob: result.blob, renderId: result.id,
            // Only Facebook and Instagram use a cover, and they never take a wide video.
            uploadCover: () => Promise.reject(new Error("A listing film has no cover.")),
          }}
          title={`${name} \u00b7 Listing film \u00b7 ${clock(result.seconds)}`}
          defaultCaption={filmYouTubeDescription(boat)}
          onClose={() => setPublishing(false)}
        />
      )}
    </div>
  );
}
