"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Cormorant_Garamond } from "next/font/google";
import CoverSlotNotice from "@/components/CoverSlotNotice";
import PublishDialog, { PublishSummary } from "@/components/PublishDialog";
import PublishToYouTube, { YouTubeLines } from "@/components/PublishToYouTube";
import { Button, Card, buttonClasses } from "@/components/ui";
import { loadBitmap } from "@/lib/canvasText";
import { halved, type SlideImage } from "@/lib/carousel/draw";
import { YACHTPICS_MARK_URL, creditBlock, creditChoices, hasContact } from "@/lib/carousel/logic";
import { FILM_LOGO_W } from "@/lib/listingFilm/cards";
import {
  FILM_BRANDINGS, FILM_H, FILM_HOUSE_CHANNEL_NOTE, FILM_MOTIONS, FILM_TRANSITIONS, FILM_W, brandingNote, filmBrandingsFor, filmDownload,
  type FilmBranding, type FilmMode, type FilmMotion, type FilmTransitions,
} from "@/lib/listingFilm/config";
import { planFilmMusic } from "@/lib/listingFilm/music";
import { clock, filmCuts, planListingFilm, type FilmItem } from "@/lib/listingFilm/plan";
import { FilmCancelled, renderListingFilm, type FilmProgress } from "@/lib/listingFilm/render";
import type { FilmSource } from "@/lib/listingFilm/source";
import { filmFileName, filmScreen, filmTitle, filmYouTubeDescription, filmYouTubeTitle, type FilmBrand } from "@/lib/listingFilm/words";
import { chosenAreOurs, fetchMediaCredit, notOursNote, type MediaCredit } from "@/lib/photoCredit";
import { isFinishedMood } from "@/lib/finishedTracks";
import { BILLING_PATH, PLAN_GATE_LINE, PLAN_GATE_LINK, type AssistantPlanCopy } from "@/lib/planValue";
import type { BrokerYouTube } from "@/lib/publish/release";
import { MUSIC_BLURB, MUSIC_LABEL, musicMoodsFor, nextMusicSeed, seedFromString, type MusicMood } from "@/lib/reelMusic";
import { uploadVideoToPrivateBucket } from "@/lib/uploadListingVideo";
import { useCoverSlot, type ListingSlotInfo } from "@/lib/useCoverSlot";
import { YACHTPICS_PHONES, type YpPhone } from "@/lib/yachtpicsBrand";
import { useMusicPreview } from "./useMusicPreview";

/**
 * Listing film: a wide listing video of the boat for the broker's own YouTube
 * channel. The plan (src/lib/listingFilm/plan.ts) picks and orders the
 * photos; here they see it, take photos out, pick the music, the motion
 * and whose branding it carries, and make it. Rendered in this browser (src/lib/listingFilm/render.ts); it leaves the
 * page only by Download (a plan) or Publish to YouTube (admins; brokers by the
 * rule in src/lib/publish/release.ts).
 */

const serif = Cormorant_Garamond({ subsets: ["latin"], weight: ["400", "600"], style: ["normal", "italic"], display: "swap" });

export type FilmViewer = {
  isAdmin: boolean;
  /** The read-only demo: everything on screen, nothing to take away. */
  previewOnly: boolean;
  /** This boat has a plan, trial or cover (always true for admins). */
  hasPlan: boolean;
  /** Not the boat's own broker: the plan gate names whose plan it is, with no Billing link. */
  gate: AssistantPlanCopy | null;
  /** Office cover slots (src/lib/useCoverSlot.ts). Null for admins. */
  slot: ListingSlotInfo | null;
  /** A broker's Publish to YouTube, as the server answered it. null: none (admins have their own). */
  youtube: BrokerYouTube | null;
};

type Result = { id: string; blob: Blob; url: string; seconds: number; notes: string[] };

const MODES: { key: FilmMode; label: string }[] = [
  { key: "tour", label: "Tour" },
  { key: "every", label: "Every photo" },
];

/** A logo at the two sizes a film uses, shrunk gently so fine lettering holds. */
async function loadLogo(url: string) {
  const canvas = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const file = await loadBitmap(url);
  const large = halved(file, FILM_LOGO_W.large, canvas);
  if (large !== file) file.close();
  const small = halved(large, FILM_LOGO_W.small, canvas);
  type Drawable = SlideImage & CanvasImageSource;
  return { large: large as Drawable, small: small as Drawable };
}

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

export default function ListingFilmMaker({ listingId, source, viewer, onCreditChange }: {
  listingId: string;
  source: FilmSource;
  viewer: FilmViewer;
  /** Admin's Credit chip; false = it couldn't be changed. */
  onCreditChange: (brokerId: string) => Promise<boolean>;
}) {
  const { boat, photos, heroId, manual, thumbs, broker, creditBrokerId, pageUrl } = source;

  // ── Who may take it away ────────────────────────────────────────────────
  const [slotLocked, setSlotLocked] = useState(false);
  const coverSlot = useCoverSlot(listingId, { onLocked: () => setSlotLocked(true) });
  const { setInfo: setSlotInfo } = coverSlot;
  useEffect(() => { setSlotInfo(viewer.slot); }, [viewer.slot, setSlotInfo]);
  const locked = slotLocked || filmDownload(viewer) === "locked";
  // While YouTube is open to every broker, a film made without a plan is clean:
  // it may be published, and still can't be downloaded.
  const clean = locked && viewer.youtube?.trial === true;
  const canTake = !slotLocked && filmDownload(viewer) === "open";

  // ── Whose film it is ────────────────────────────────────────────────────
  // None every time the page opens: the version that is safe to put anywhere.
  const [branding, setBranding] = useState<FilmBranding>("none");
  const [creditOff, setCreditOff] = useState(false);
  const [phone, setPhone] = useState<YpPhone>("charlie");
  const brokerReady = hasContact(broker);
  // Our name goes on the photography only when we uploaded every photo in the
  // film. undefined: still being read; null: couldn't be, so nothing is claimed.
  const [media, setMedia] = useState<MediaCredit | null | undefined>(undefined);
  useEffect(() => {
    if (!viewer.isAdmin) return;
    let live = true;
    void fetchMediaCredit(listingId).then((m) => { if (live) setMedia(m); });
    return () => { live = false; };
  }, [viewer.isAdmin, listingId]);
  const brandFor = useCallback((photographed: boolean): FilmBrand => {
    // The list this viewer may use is the gate, not the button.
    if (filmBrandingsFor(viewer).indexOf(branding) < 0) return { kind: "none" };
    if (branding === "broker" && brokerReady) return { kind: "broker", card: broker };
    if (branding === "yachtpics") return { kind: "yachtpics", photographed, credit: creditOff ? null : broker, phone, pageUrl };
    return { kind: "none" };
  }, [viewer, branding, broker, brokerReady, creditOff, phone, pageUrl]);
  const [crediting, setCrediting] = useState(false);
  const [creditError, setCreditError] = useState("");
  async function credit(id: string) {
    setCreditError("");
    if (id !== creditBrokerId) {
      setCrediting(true);
      const ok = await onCreditChange(id).catch(() => false);
      setCrediting(false);
      if (!ok) { setCreditError("Couldn\u2019t change the credit. Try again."); return; }
    }
    setCreditOff(false);
  }

  // ── What's in the film ──────────────────────────────────────────────────
  const [mode, setMode] = useState<FilmMode>("tour");
  const [removed, setRemoved] = useState<string[]>([]);
  const [motion, setMotion] = useState<FilmMotion>("gentle");
  const [transitions, setTransitions] = useState<FilmTransitions>("mixed");
  // The listing decides the moves and transitions, so making it again gives the same film.
  const filmSeed = useMemo(() => seedFromString(listingId), [listingId]);
  const plans = useMemo(() => {
    const make = (m: FilmMode) => {
      const picks = { mode: m, heroId, manual, removed, transitions, seed: filmSeed };
      // Which photos play never depends on the branding; what the branding may say depends on which photos play.
      const photographed = chosenAreOurs(media ?? null, planListingFilm(photos, picks).items.map((i) => i.id));
      const brand = brandFor(photographed), screen = filmScreen(boat, brand);
      return { ...planListingFilm(photos, { ...picks, credit: !!screen.credit, card: !!screen.card }), photographed, brand, screen };
    };
    return { tour: make("tour"), every: make("every") };
  }, [photos, heroId, manual, removed, transitions, filmSeed, media, brandFor, boat]);
  const plan = plans[mode];
  const { brand, screen } = plan;
  const checking = brand.kind === "yachtpics" && media === undefined;
  const strip = useMemo(() => groups(plan.items), [plan]);
  const leftOut = (reason: string) => plan.leftOut.filter((x) => x.reason === reason).length;

  // ── Music ───────────────────────────────────────────────────────────────
  const [mood, setMood] = useState<MusicMood | "off">("elegant");
  const [seed, setSeed] = useState(() => seedFromString(listingId));
  const preview = useMusicPreview();
  const music = useMemo(
    () => (mood === "off" || plan.items.length === 0 ? null : planFilmMusic(plan.totalSec, filmCuts(plan), mood, seed)),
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
  useEffect(() => { setResult(null); setError(""); }, [plan, mood, seed, motion]);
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
      await Promise.all([document.fonts.load(`600 100px ${fonts.serif}`), document.fonts.load(`italic 400 54px ${fonts.serif}`)]
        .concat([400, 500, 600].map((w) => document.fonts.load(`${w} 34px ${fonts.sans}`)))).catch(() => []);
      const logoUrl = brand.kind === "yachtpics" ? YACHTPICS_MARK_URL.white : brand.kind === "broker" ? broker.logoUrl : null;
      const logo = logoUrl ? await loadLogo(logoUrl).catch(() => null) : null;
      if (cancel.current) return;
      if (logoUrl && !logo && brand.kind === "yachtpics") throw new Error("Couldn\u2019t load the YachtPics logo. Try again.");
      const r = await renderListingFilm({
        items: plan.items, photosSec: plan.photosSec, totalSec: plan.totalSec, motion, screen, logo, fonts, loadPhoto: source.load, music, previewMark: locked && !clean,
        onProgress: setProgress, cancelled: () => cancel.current,
      });
      if (cancel.current) return;
      setResult({ id: `${Date.now()}`, blob: r.blob, url: URL.createObjectURL(r.blob), seconds: r.seconds, notes: logoUrl && !logo ? r.notes.concat("The brokerage\u2019s logo couldn\u2019t be loaded, so the closing card has none.") : r.notes });
    } catch (e) {
      if (!(e instanceof FilmCancelled)) setError(e instanceof Error ? e.message : "Something went wrong while making the film.");
    } finally {
      setProgress(null);
    }
  }

  async function download(r: Result) {
    if (!canTake || !(await coverSlot.ensure())) return;
    const a = document.createElement("a");
    a.href = r.url;
    a.download = filmFileName(boat, brand.kind);
    a.click();
  }

  // ── Publish to YouTube: an admin to a YachtPics channel, a broker to their own ──
  const [publishing, setPublishing] = useState(false);
  async function publishAsBroker() {
    // A plan feature, so it counts like a download; not while it's open to everyone.
    if (viewer.youtube && !viewer.youtube.trial && !(await coverSlot.ensure())) return;
    setPublishing(true);
  }
  const uploaded = useRef<{ id: string; path: string } | null>(null);
  async function upload(r: Result, onProgress: (pct: number) => void): Promise<string> {
    if (uploaded.current?.id === r.id) { onProgress(100); return uploaded.current.path; }
    const up = await uploadVideoToPrivateBucket({
      file: new File([r.blob], filmFileName(boat, brand.kind), { type: "video/mp4" }), target: { listingId, socialUpload: true }, onProgress,
    });
    if (!up.ok) throw new Error(up.error);
    uploaded.current = { id: r.id, path: up.path };
    return up.path;
  }

  const choices = creditChoices(viewer, source.creditOptions);
  const name = filmTitle(boat).name || "Listing";
  const chip = (on: boolean) =>
    `text-xs font-medium px-3 py-2 rounded-ctl border transition-colors disabled:opacity-40 ${on ? "bg-accent-500 text-ink-950 border-accent-500" : "bg-white text-ink-600 border-hairline-strong hover:border-ink-300"}`;

  return (
    <div className="max-w-5xl">
      <div className="mb-6">
        <Link href={`/dashboard/listings/${listingId}`} className="label-caps text-ink-400 hover:text-ink-600 transition-colors duration-fast">← {name}</Link>
        <h1 className="text-display text-ink-900 mt-2">Listing film</h1>
        <p className="text-sm text-ink-500 mt-1">A wide listing video of this boat, made from its photos, for YouTube.</p>
      </div>

      <CoverSlotNotice info={coverSlot.info} error={coverSlot.error} onDismissError={coverSlot.dismissError} />
      {locked && (
        <div className={`mb-5 px-4 py-3 rounded-ctl text-sm border ${clean ? "bg-white border-hairline-strong text-ink-700" : "bg-danger-50 border-danger-200 text-danger-700"}`}>
          {clean
            ? <><span className="font-semibold">Ready for YouTube.</span> Films you make through {viewer.youtube?.lastDay} have no preview mark and can go straight to your channel. Downloads come with a plan.{" "}</>
            : <><span className="font-semibold">This is a preview.</span> Listing films, ready to download without the preview mark.{" "}</>}
          {viewer.gate
            ? <span className="font-semibold">{viewer.gate.needs}.</span>
            : <>{PLAN_GATE_LINE}{" "}<Link href={BILLING_PATH} className="font-semibold underline">{PLAN_GATE_LINK} →</Link></>}
        </div>
      )}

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
              {(["off"] as (MusicMood | "off")[]).concat(musicMoodsFor(viewer.isAdmin)).map((m) => (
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
                {!isFinishedMood(mood) && <Button size="sm" variant="ghost" disabled={busy} onClick={() => { preview.stop(); setSeed((s) => nextMusicSeed(s)); }}>Try another</Button>}
                <span className="text-xs text-ink-500">{MUSIC_BLURB[mood]}. The preview plays the first minute.</span>
              </div>
            )}
            {preview.note && <p role="status" className="text-xs text-ink-600 mt-1.5">{preview.note}</p>}
          </div>

          <div className="mb-6 flex flex-wrap gap-x-10 gap-y-6">
            <div>
              <p className="label-caps text-ink-500 mb-2">Motion</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Motion">
                {FILM_MOTIONS.map((m) => (
                  <button key={m.key} type="button" aria-pressed={motion === m.key} disabled={busy} onClick={() => setMotion(m.key)} className={chip(motion === m.key)}>{m.label}</button>
                ))}
              </div>
            </div>
            <div>
              <p className="label-caps text-ink-500 mb-2">Transitions</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Transitions">
                {FILM_TRANSITIONS.map((x) => (
                  <button key={x.key} type="button" aria-pressed={transitions === x.key} disabled={busy} onClick={() => setTransitions(x.key)} className={chip(transitions === x.key)}>{x.label}</button>
                ))}
              </div>
            </div>
          </div>

          <div className="mb-6">
            <p className="label-caps text-ink-500 mb-2">Branding</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Branding">
              {FILM_BRANDINGS.filter((b) => filmBrandingsFor(viewer).indexOf(b.key) >= 0).map((b) => (
                <button key={b.key} type="button" aria-pressed={branding === b.key} disabled={busy || crediting || (b.key === "broker" && !brokerReady)}
                  onClick={() => { setCreditError(""); setBranding(b.key); }} className={chip(branding === b.key)}>{b.label}</button>
              ))}
            </div>
            {viewer.isAdmin && branding !== "none" && (branding === "yachtpics" || choices.length > 0) && (
              <div className="flex flex-wrap items-center gap-2 mt-3" role="group" aria-label="Credit">
                <span className="text-xs text-ink-500">{branding !== "yachtpics" ? "Whose film:" : plan.photographed || checking ? "Photographed for:" : "Broker on the card:"}</span>
                {choices.map((o) => {
                  const on = o.id === creditBrokerId && !(branding === "yachtpics" && creditOff);
                  return (
                    <button key={o.id} type="button" aria-pressed={on} disabled={busy || crediting} onClick={() => void credit(o.id)} className={chip(on)}>
                      {o.name}{o.isOwner ? "" : " \u00b7 co-broker"}
                    </button>
                  );
                })}
                {branding === "yachtpics" && choices.length === 0 && creditBlock(broker) && (
                  <button type="button" aria-pressed={!creditOff} disabled={busy} onClick={() => setCreditOff(false)} className={chip(!creditOff)}>{broker.name || broker.brokerage}</button>
                )}
                {branding === "yachtpics" && (
                  <button type="button" aria-pressed={creditOff || !creditBlock(broker)} disabled={busy || crediting} onClick={() => { setCreditError(""); setCreditOff(true); }} className={chip(creditOff || !creditBlock(broker))}>No credit</button>
                )}
              </div>
            )}
            {branding === "yachtpics" && (
              <div className="flex flex-wrap items-center gap-2 mt-2" role="group" aria-label="Number on the card">
                <span className="text-xs text-ink-500">Number on the card:</span>
                {(Object.keys(YACHTPICS_PHONES) as YpPhone[]).map((k) => (
                  <button key={k} type="button" aria-pressed={phone === k} disabled={busy} onClick={() => setPhone(k)} className={chip(phone === k)}>
                    {YACHTPICS_PHONES[k].label} &middot; {YACHTPICS_PHONES[k].phone}
                  </button>
                ))}
              </div>
            )}
            {branding === "yachtpics" && !checking && !plan.photographed && <p className="text-xs text-warn-800 mt-2">{notOursNote(media ?? null)}</p>}
            {creditError && <p role="alert" className="text-xs text-danger-700 mt-1.5">{creditError}</p>}
            <p className="text-xs text-ink-500 mt-2">
              {!brokerReady && brand.kind === "none" ? `${viewer.isAdmin || viewer.gate ? "This broker\u2019s" : "Your"} profile has no contact details yet, so there is no broker version. ` : ""}{brandingNote(brand.kind)}
            </p>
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
                <Button disabled={busy || crediting || checking || supported !== true || plan.items.length === 0} onClick={() => void make()}>{busy ? "Making the film\u2026" : "Make film"}</Button>
                {busy && <Button variant="ghost" onClick={() => { cancel.current = true; }}>Cancel</Button>}
              </div>
              {/* Said before the minutes of work, not after. */}
              {viewer.youtube && !viewer.youtube.locked && !viewer.youtube.hasChannel && <YouTubeLines youtube={viewer.youtube} gate={viewer.gate} />}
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
          {/* As on the reel page: no Download in the player's own menu when there is none beside it. */}
          <video src={result.url} controls playsInline className="w-full rounded-sm shadow-print bg-ink-950"
            controlsList={canTake ? undefined : "nodownload"} onContextMenu={canTake ? undefined : (e) => e.preventDefault()} />
          <div className="flex flex-wrap items-center gap-3 mt-4">
            {viewer.previewOnly
              ? <p className="text-sm text-ink-500">Downloads are off in the demo.</p>
              : locked && viewer.gate ? <p className="text-sm text-ink-500">{viewer.gate.needs} to download.</p>
              : locked ? <Link href={BILLING_PATH} className={buttonClasses("primary")}>{PLAN_GATE_LINK} to download</Link>
              : <Button onClick={() => void download(result)}>Download MP4</Button>}
            {viewer.isAdmin && !viewer.previewOnly && <Button variant="secondary" onClick={() => setPublishing(true)}>Publish to YouTube</Button>}
            <span className="text-xs text-ink-500 tabular-nums">{clock(result.seconds)} &middot; {Math.max(1, Math.round(result.blob.size / 1048576))} MB</span>
          </div>
          <p className="text-xs text-ink-500 mt-2">{brandingNote(brand.kind)}</p>
          {viewer.isAdmin && !viewer.previewOnly && brand.kind !== "yachtpics" && <p className="text-xs text-ink-500 mt-1">{FILM_HOUSE_CHANNEL_NOTE}</p>}
          {result.notes.map((n) => <p key={n} className="text-xs text-warn-800 mt-1">{n}</p>)}
          {viewer.youtube && <PublishToYouTube youtube={viewer.youtube} gate={viewer.gate} size="md" className="mt-4" onPublish={() => void publishAsBroker()} />}
          {viewer.isAdmin && <PublishSummary kind="listing_reel" id={listingId} className="mt-3" />}
        </Card>
      )}

      {/* A broker finds an earlier film's link here without making it again. */}
      {viewer.youtube && <PublishSummary kind="listing_reel" id={listingId} className="mt-4" />}

      {result && publishing && (viewer.isAdmin || viewer.youtube) && (
        <PublishDialog
          source={{
            kind: "listing_reel", id: listingId, // Only our own film's description may carry a YachtPics link.
            wide: { youtubeTitle: filmYouTubeTitle(boat), unbranded: brand.kind !== "yachtpics" },
            creditBrokerId: brand.kind === "broker" || (brand.kind === "yachtpics" && brand.credit) ? creditBrokerId : undefined,
            upload: (onProgress) => upload(result, onProgress),
            durationSec: result.seconds, width: FILM_W, height: FILM_H, blob: result.blob, renderId: result.id,
            // Only Facebook and Instagram use a cover, and they never take a wide video.
            uploadCover: () => Promise.reject(new Error("A listing film has no cover.")),
          }}
          title={`${name} \u00b7 Listing film \u00b7 ${clock(result.seconds)}`}
          defaultCaption={filmYouTubeDescription(boat, brand)}
          onClose={() => setPublishing(false)}
        />
      )}
    </div>
  );
}
