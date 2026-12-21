"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Cormorant_Garamond } from "next/font/google";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useReelAllowance } from "@/components/ListingReadyStrip";
import { loadBitmap } from "@/lib/canvasText";
import { copyTextNow } from "@/lib/copyTextNow";
import { canShareFiles, saveFilesAsZip, sharePhotoFiles, shouldUseShareSheet } from "@/lib/photoSave";
import { BILLING_PATH, PLAN_GATE_LINE, PLAN_GATE_LINK, assistantPlanCopy, type AssistantPlanCopy } from "@/lib/planValue";
import {
  CAROUSEL_COVERS, CAROUSEL_LOOKS, CAROUSEL_MAX_SLIDES, CAROUSEL_MIN_SLIDES, CAROUSEL_PALETTE, SLIDE_H, SLIDE_JPEG_QUALITY, SLIDE_W,
  parseChoices, type CarouselChoices, type CarouselCover, type CarouselLook,
} from "@/lib/carousel/config";
import { CENTER_FOCUS, coverSlack, drawSlide, type CarouselSlide, type CoverFocus, type SlideFonts } from "@/lib/carousel/draw";
import {
  carouselZipName, coverName, draftCaption, hasContact, logoPlateColor, pickDefaultPhotos, slideFileName, slideLabel, specSegments,
} from "@/lib/carousel/logic";
import type { CarouselSource } from "@/lib/carousel/source";
import PhotoPicker from "./PhotoPicker";
import SlidePreview from "./SlidePreview";
import { usePhotoBitmaps } from "./usePhotoBitmaps";

/**
 * Carousel: the listing's photos as a set of finished Instagram slides and a
 * caption. Opens already made (src/lib/carousel/logic.ts picks the photos);
 * the broker changes what they like, then downloads or shares.
 *
 * Every slide is drawn in this browser (src/lib/carousel/draw.ts) and nothing
 * is saved on the server. Who may take slides away follows the reel
 * allowance, read (never spent) from GET /api/reels/claim.
 */

const serif = Cormorant_Garamond({ subsets: ["latin"], weight: ["600"], display: "swap" });

export type CarouselViewer = {
  isAdmin: boolean;
  isAssistant: boolean;
  /** The read-only demo: everything on screen, nothing to take away. */
  previewOnly: boolean;
  canWriteWithAi: boolean;
};

/** The look, the cover style and the contact card, remembered in this browser. Nothing else is. */
const STORE_KEY = "yp.carousel";
function readChoices(): CarouselChoices {
  try { return parseChoices(localStorage.getItem(STORE_KEY)); } catch { return parseChoices(null); /* storage blocked */ }
}

/** The writer is the reel's; this keeps it from calling the post a reel. */
const AI_DIRECTION = "This is a swipeable photo post, not a reel or a film. Don't call it either.";
const NUDGE = 0.1;
const BTN = "text-sm font-semibold px-5 py-2.5 rounded-ctl transition-colors disabled:opacity-40 disabled:cursor-not-allowed";
const SMALL = "text-xs font-medium text-ink-600 hover:text-ink-900 px-2 py-2 disabled:opacity-40";

export default function CarouselMaker({ listingId, source, viewer }: { listingId: string; source: CarouselSource; viewer: CarouselViewer }) {
  const { listing, photos, broker } = source;
  const contactPossible = hasContact(broker);

  // ── What's in the carousel ──────────────────────────────────────────────
  const [first] = useState(readChoices);
  const [look, setLook] = useState<CarouselLook>(first.look);
  const [cover, setCover] = useState<CarouselCover>(first.cover);
  const [wantContact, setWantContact] = useState(first.contact);
  const contactOn = wantContact && contactPossible;
  const [ids, setIds] = useState<string[]>(() => pickDefaultPhotos(photos, source.heroId));
  // Kept per photo, so a nudged cover is still nudged if it moves away and back.
  const [focus, setFocus] = useState<Record<string, CoverFocus>>({});
  const [picker, setPicker] = useState<{ swap: string | null } | null>(null);
  const total = ids.length + (contactOn ? 1 : 0);

  function remember(next: Partial<CarouselChoices>) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ look, cover, contact: wantContact, ...next })); } catch { /* storage blocked */ }
  }

  // ── Photos, logo, fonts ─────────────────────────────────────────────────
  const { status, bitmap, retry } = usePhotoBitmaps(photos, ids);
  const [logo, setLogo] = useState<{ image: ImageBitmap | null; plate: Record<CarouselLook, string | null>; settled: boolean }>(
    { image: null, plate: { dark: null, light: null }, settled: !broker.logoUrl });
  useEffect(() => {
    if (!broker.logoUrl) return;
    let live = true;
    loadBitmap(broker.logoUrl).then(
      (image) => {
        if (!live) { image.close(); return; }
        setLogo({ image, plate: { dark: plateFor(image, "dark"), light: plateFor(image, "light") }, settled: true });
      },
      // Without it the card carries the brokerage's name in type.
      () => { if (live) setLogo((l) => ({ ...l, settled: true })); }
    );
    return () => { live = false; };
  }, [broker.logoUrl]);

  const [fonts, setFonts] = useState<SlideFonts | null>(null);
  useEffect(() => {
    let live = true;
    const own = getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim();
    const f: SlideFonts = {
      serif: `${serif.style.fontFamily}, Georgia, serif`,
      sans: `${own ? `${own}, ` : ""}-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`,
    };
    // Loaded before anything is drawn: a canvas silently falls back otherwise.
    const loads = [document.fonts.load(`600 100px ${f.serif}`)].concat([400, 500, 600].map((w) => document.fonts.load(`${w} 40px ${f.sans}`)));
    Promise.all(loads).then(() => {}, () => {}).then(() => { if (live) setFonts(f); });
    return () => { live = false; };
  }, []);

  // ── The slides ──────────────────────────────────────────────────────────
  const slides = useMemo(() => ids.map((id, i): CarouselSlide | null => {
    const image = status[id] === "ready" ? bitmap(id) : null;
    if (!image) return null;
    if (i === 0) return { kind: "cover", style: cover, image, focus: focus[id] ?? CENTER_FOCUS, name: coverName(listing), spec: specSegments(listing) };
    return { kind: "photo", image, label: slideLabel(photos.filter((p) => p.id === id)[0]?.category) };
  }), [ids, status, bitmap, cover, focus, listing, photos]);
  const contactSlide = useMemo<CarouselSlide>(
    () => ({ kind: "contact", card: broker, logo: logo.image, logoPlate: logo.plate[look] }),
    [broker, logo, look]);

  const failedCount = ids.filter((id) => status[id] === "error").length;
  const loading = !fonts || (contactOn && !logo.settled) || slides.some((s, i) => !s && status[ids[i]] !== "error");

  // ── Who may take it away: the reel maker's rule ─────────────────────────
  const allowance = useReelAllowance(listingId);
  // A hiccup reading the allowance is not a lapsed plan (null = not locked).
  const locked = !viewer.isAdmin && !!allowance && !allowance.unlimited && (allowance.remaining ?? 0) <= 0;
  const canTake = !locked && !viewer.previewOnly;
  const [gate, setGate] = useState<AssistantPlanCopy | null>(viewer.isAssistant ? assistantPlanCopy(null) : null);
  useEffect(() => {
    if (!viewer.isAssistant) return;
    // An assistant's gate names the broker whose plan it is.
    fetch(`/api/subscription/status?brokerId=${source.brokerId}&listingId=${listingId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.brokerName) setGate(assistantPlanCopy(d.brokerName)); })
      .catch(() => {});
  }, [viewer.isAssistant, source.brokerId, listingId]);

  // ── Caption ─────────────────────────────────────────────────────────────
  const [caption, setCaption] = useState(() => draftCaption(listing, broker));
  const [writing, setWriting] = useState(false);
  const [captionNote, setCaptionNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function writeCaption() {
    setWriting(true);
    setCaptionNote(null);
    try {
      const res = await fetch(`/api/listings/${listingId}/reel-copy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoIds: ids, direction: AI_DIRECTION, fromStills: true, creditBrokerId: source.creditBrokerId }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? "Couldn\u2019t write the caption. Try again.");
      if (d.configured === false) throw new Error("Writing isn\u2019t switched on for this portal yet.");
      if (typeof d.caption !== "string" || !d.caption.trim()) throw new Error("Couldn\u2019t write the caption. Try again.");
      const tags = Array.isArray(d.hashtags) ? d.hashtags.join(" ") : "";
      setCaption([d.caption.trim(), tags].filter(Boolean).join("\n\n"));
    } catch (e) {
      setCaptionNote({ ok: false, text: e instanceof Error ? e.message : "Couldn\u2019t write the caption. Try again." });
    } finally {
      setWriting(false);
    }
  }

  /** Copies the caption and says so. Synchronous first, so a share menu opening next can't interrupt it. */
  function copyCaption(done: string) {
    const text = caption.trim();
    if (!text) return;
    const fail = () => setCaptionNote({ ok: false, text: "Couldn\u2019t copy the caption. Select it and copy it by hand." });
    if (copyTextNow(text)) setCaptionNote({ ok: true, text: done });
    else if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => setCaptionNote({ ok: true, text: done }), fail);
    else fail();
  }

  // ── Taking it away ──────────────────────────────────────────────────────
  const [busy, setBusy] = useState<"" | "zip" | "share">("");
  const [error, setError] = useState("");
  const [canShare, setCanShare] = useState(false);
  useEffect(() => { setCanShare(shouldUseShareSheet()); }, []);
  // Tap 1 makes the files, tap 2 opens the share menu (iOS only opens it from
  // a fresh tap; see ShareFromPhone). Any change to the slides starts over.
  const [ready, setReady] = useState<File[] | null>(null);
  const version = useRef(0);
  useEffect(() => { version.current++; setReady(null); }, [ids, focus, look, cover, contactOn]);

  const makeFiles = useCallback(async (): Promise<File[]> => {
    if (!fonts) throw new Error("Not ready yet.");
    const all = slides.concat(contactOn ? [contactSlide] : []);
    const canvas = document.createElement("canvas");
    canvas.width = SLIDE_W;
    canvas.height = SLIDE_H;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser can\u2019t draw the slides.");
    const files: File[] = [];
    for (let i = 0; i < all.length; i++) {
      const slide = all[i];
      if (!slide) throw new Error("A photo isn\u2019t ready.");
      drawSlide(ctx, slide, { look, fonts });
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", SLIDE_JPEG_QUALITY));
      if (!blob) throw new Error("A slide couldn\u2019t be made.");
      files.push(new File([blob], slideFileName(i), { type: "image/jpeg" }));
    }
    canvas.width = 0; canvas.height = 0;
    return files;
  }, [fonts, slides, contactOn, contactSlide, look]);

  async function downloadAll() {
    setBusy("zip");
    setError("");
    try {
      await saveFilesAsZip(await makeFiles(), carouselZipName(listing));
    } catch {
      setError("Couldn\u2019t make the slides. Try again.");
    } finally {
      setBusy("");
    }
  }

  async function prepareShare() {
    setBusy("share");
    setError("");
    const v = version.current;
    try {
      const files = await makeFiles();
      if (v !== version.current) return;
      if (canShareFiles(files)) setReady(files);
      else await saveFilesAsZip(files, carouselZipName(listing)); // can share a photo, but not this many
    } catch {
      setError("Couldn\u2019t make the slides. Try again.");
    } finally {
      setBusy("");
    }
  }

  async function share() {
    if (!ready) return;
    copyCaption("Caption copied. In the post, press and hold, then tap Paste.");
    const result = await sharePhotoFiles(ready); // nothing awaited before this
    if (result === "failed") setError("The share menu didn\u2019t open. Use Download all instead.");
    if (result !== "cancelled") setReady(null);
  }

  // ── Arranging ───────────────────────────────────────────────────────────
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    setIds((list) => arrayMove(list, list.indexOf(String(active.id)), list.indexOf(String(over.id))));
  }
  function pick(id: string) {
    const swap = picker?.swap ?? null;
    setIds((list) => (swap ? list.map((x) => (x === swap ? id : x)) : list.concat(id)));
    setPicker(null);
  }
  const closePicker = useCallback(() => setPicker(null), []);
  function nudge(id: string, dx: number, dy: number) {
    const hold = (n: number) => Math.min(1, Math.max(0, Math.round(n * 100) / 100));
    setFocus((f) => { const c = f[id] ?? CENTER_FOCUS; return { ...f, [id]: { x: hold(c.x + dx), y: hold(c.y + dy) } }; });
  }

  const name = coverName(listing) || "Listing";
  const pill = (on: boolean) =>
    `text-sm font-medium px-4 py-2 rounded-ctl border transition-colors ${on ? "bg-ink-950 text-white border-ink-950" : "bg-white text-ink-600 border-hairline-strong hover:border-ink-300"}`;

  if (photos.length === 0) {
    return (
      <div className="max-w-5xl">
        <Header listingId={listingId} name={name} />
        <p className="text-sm text-ink-500">This listing has no photos to show yet.</p>
      </div>
    );
  }

  const blocked = busy !== "" || loading || failedCount > 0 || total < CAROUSEL_MIN_SLIDES;
  const guard = canTake ? undefined : (e: React.MouseEvent) => e.preventDefault();

  return (
    <div className="max-w-5xl">
      <Header listingId={listingId} name={name} />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mb-5">
        <div className="flex gap-2" role="group" aria-label="Look">
          {CAROUSEL_LOOKS.map((l) => (
            <button key={l.key} type="button" aria-pressed={look === l.key} disabled={busy !== ""} onClick={() => { setLook(l.key); remember({ look: l.key }); }} className={pill(look === l.key)}>
              {l.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2" role="group" aria-label="Cover style">
          <span className="text-xs text-ink-500">Cover</span>
          {CAROUSEL_COVERS.map((c) => (
            <button key={c.key} type="button" aria-pressed={cover === c.key} disabled={busy !== ""} onClick={() => { setCover(c.key); remember({ cover: c.key }); }} className={pill(cover === c.key)}>
              {c.label}
            </button>
          ))}
        </div>
        {contactPossible && (
          <label className="inline-flex items-center gap-2 text-sm text-ink-700 cursor-pointer py-2">
            <input
              type="checkbox"
              checked={wantContact}
              disabled={busy !== "" || (!wantContact && ids.length >= CAROUSEL_MAX_SLIDES)}
              onChange={(e) => { setWantContact(e.target.checked); remember({ contact: e.target.checked }); }}
              className="h-4 w-4 rounded-sm border-hairline-strong text-ink-950 focus:ring-accent-500"
            />
            End with a contact card
          </label>
        )}
        <span className="text-xs text-ink-500">{total} of {CAROUSEL_MAX_SLIDES} slides</span>
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={rectSortingStrategy} disabled={busy !== ""}>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-4 gap-y-5" onContextMenu={guard}>
            {ids.map((id, i) => {
              const slide = slides[i];
              const slack = slide?.kind === "cover" && slide.style === "fill" ? coverSlack(slide.image) : null;
              const f = focus[id] ?? CENTER_FOCUS;
              const room = slide?.kind === "photo" ? slide.label : null;
              return (
                <SlideCard key={id} id={id} fixed={ids.length < 2} title={i === 0 ? "Cover" : `${i + 1}`}
                  face={slide
                    ? <SlidePreview slide={slide} look={look} fonts={fonts} marked={locked} label={i === 0 ? `Cover: ${name}` : `Slide ${i + 1}${room ? `: ${room.toLowerCase()}` : ""}`} />
                    : status[id] === "error"
                      ? <Notice>This photo couldn&rsquo;t be loaded.
                          <button type="button" onClick={() => retry(id)} className="block mx-auto mt-1 font-semibold underline py-2">Try again</button></Notice>
                      : <Notice>Loading&hellip;</Notice>}
                >
                  <button type="button" disabled={busy !== ""} onClick={() => setPicker({ swap: id })} className={SMALL}>Swap</button>
                  <button type="button" disabled={busy !== "" || ids.length < 2} onClick={() => setIds((l) => l.filter((x) => x !== id))} className={SMALL}>Remove</button>
                  {slack && (slack.x || slack.y) && (
                    <div className="basis-full flex items-center gap-1" role="group" aria-label="Move the cover photo in its frame">
                      <span className="text-xs text-ink-500 mr-1">Frame</span>
                      {slack.x && <Nudge label="Show more of the left" glyph="←" off={busy !== "" || f.x <= 0} onClick={() => nudge(id, -NUDGE, 0)} />}
                      {slack.x && <Nudge label="Show more of the right" glyph="→" off={busy !== "" || f.x >= 1} onClick={() => nudge(id, NUDGE, 0)} />}
                      {slack.y && <Nudge label="Show more of the top" glyph="↑" off={busy !== "" || f.y <= 0} onClick={() => nudge(id, 0, -NUDGE)} />}
                      {slack.y && <Nudge label="Show more of the bottom" glyph="↓" off={busy !== "" || f.y >= 1} onClick={() => nudge(id, 0, NUDGE)} />}
                    </div>
                  )}
                </SlideCard>
              );
            })}
            {contactOn && (
              <div>
                <div className="aspect-[4/5] overflow-hidden rounded-sm shadow-print bg-ink-100">
                  <SlidePreview slide={contactSlide} look={look} fonts={fonts} marked={locked} label="Contact card" />
                </div>
                <p className="text-xs text-ink-500 py-2 mt-1">Contact card, always last</p>
              </div>
            )}
            {total < CAROUSEL_MAX_SLIDES && ids.length < photos.length && (
              <button type="button" disabled={busy !== ""} onClick={() => setPicker({ swap: null })}
                className="aspect-[4/5] self-start rounded-sm border border-dashed border-ink-300 text-sm font-medium text-ink-600 hover:border-ink-500 hover:text-ink-900 disabled:opacity-40 transition-colors">
                Add a photo
              </button>
            )}
          </div>
        </SortableContext>
      </DndContext>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_auto] items-start">
        <div className="bg-white border border-hairline rounded-card shadow-elev-1 p-5">
          <div className="flex items-center justify-between gap-3 mb-2">
            <label htmlFor="carousel-caption" className="label-caps text-ink-500">Caption</label>
            <button type="button" disabled={!caption.trim()} onClick={() => copyCaption("Copied.")} className="text-xs font-semibold text-accent-700 hover:underline disabled:opacity-40 py-1">Copy</button>
          </div>
          <textarea
            id="carousel-caption"
            value={caption}
            onChange={(e) => { setCaption(e.target.value); setCaptionNote(null); }}
            rows={8}
            className="w-full text-sm border border-hairline-strong rounded-ctl px-3 py-2 focus:outline-none focus:border-accent-500 focus:ring-1 focus:ring-accent-500"
          />
          <div className="flex flex-wrap items-center gap-3 mt-2 min-h-[2.75rem]">
            {viewer.canWriteWithAi && (
              <button type="button" onClick={writeCaption} disabled={writing || busy !== ""} className={`${BTN} border border-hairline-strong text-ink-700 hover:border-ink-400`}>
                {writing ? "Reading the photos\u2026" : "Write with AI"}
              </button>
            )}
            {captionNote && <p role="status" className={`text-xs ${captionNote.ok ? "text-ink-500" : "text-danger-700"}`}>{captionNote.text}</p>}
          </div>
        </div>

        <div className="lg:w-72">
          {viewer.previewOnly ? (
            <p className="text-sm text-ink-500">Downloads are off in the demo.</p>
          ) : locked ? (
            <p className="text-sm text-ink-600">
              {gate ? `${gate.needs} to download.` : (
                <>{PLAN_GATE_LINE}{" "}<Link href={BILLING_PATH} className="text-accent-700 font-semibold hover:underline">{PLAN_GATE_LINK}</Link></>
              )}
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {canShare && (
                <button type="button" disabled={blocked} onClick={() => void (ready ? share() : prepareShare())} className={`${BTN} bg-accent-500 hover:bg-accent-400 text-ink-950`}>
                  {busy === "share" ? "Getting your slides ready\u2026" : ready ? "Ready. Tap to share" : "Share from my phone"}
                </button>
              )}
              <button type="button" disabled={blocked} onClick={() => void downloadAll()} className={`${BTN} bg-ink-950 hover:bg-ink-800 text-white`}>
                {busy === "zip" ? "Making your slides\u2026" : "Download all"}
              </button>
              <p className="text-xs text-ink-500 mt-1">
                {failedCount > 0 ? "Try the missing photo again, or swap or remove it."
                  : total < CAROUSEL_MIN_SLIDES ? "A carousel needs at least two slides."
                  : loading ? "Loading the photos\u2026"
                  : ready && caption.trim() ? "Your caption is copied when you share. In the post, press and hold, then tap Paste."
                  : "Post it as one carousel: choose every slide, in order."}
              </p>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-danger-700 mt-2">{error}</p>}
        </div>
      </div>

      {picker && (
        <PhotoPicker title={picker.swap ? "Swap this photo" : "Add a photo"} photos={photos} usedIds={ids} onPick={pick} onClose={closePicker} />
      )}
    </div>
  );
}

/** Does the logo need a plate on this look's matte? Read from a small copy. */
function plateFor(image: ImageBitmap, look: CarouselLook): string | null {
  const k = Math.min(1, 384 / Math.max(image.width, image.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(image.width * k));
  c.height = Math.max(1, Math.round(image.height * k));
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, c.width, c.height);
  return logoPlateColor(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, CAROUSEL_PALETTE[look].ground);
}

function Header({ listingId, name }: { listingId: string; name: string }) {
  return (
    <div className="mb-6">
      <Link href={`/dashboard/listings/${listingId}`} className="label-caps text-ink-400 hover:text-ink-600 transition-colors duration-fast">← {name}</Link>
      <h1 className="text-display text-ink-900 mt-2">Carousel</h1>
      <p className="text-sm text-ink-500 mt-1">A swipeable Instagram post from this boat&rsquo;s photos. Change anything, then download.</p>
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="w-full h-full flex items-center justify-center text-center text-xs text-ink-500 p-3"><div>{children}</div></div>;
}

function Nudge({ label, glyph, off, onClick }: { label: string; glyph: string; off: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={off} onClick={onClick}
      className="h-9 w-9 rounded-ctl border border-hairline-strong bg-white text-ink-700 hover:border-ink-400 disabled:opacity-40 transition-colors">
      {glyph}
    </button>
  );
}

/** One photo slide: the finished picture, its grip and its buttons. Only the grip drags, so a phone still scrolls. */
function SlideCard({ id, title, fixed, face, children }: { id: string; title: string; fixed: boolean; face: ReactNode; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={isDragging ? "relative z-10 opacity-80" : ""}>
      <div className="relative aspect-[4/5] overflow-hidden rounded-sm shadow-print bg-ink-100">
        {face}
        {!fixed && (
          <div {...attributes} {...listeners} title="Drag to reorder" aria-label={`Drag to reorder: ${title === "Cover" ? "cover" : `slide ${title}`}`}
            className="absolute top-1.5 right-1.5 h-10 w-10 flex items-center justify-center rounded-full bg-white/90 text-ink-700 shadow-elev-1 cursor-grab active:cursor-grabbing touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
            <svg className="w-4 h-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
              <path d="M7 4a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zm0 6a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zm-1.5 7.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM16 4a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zm-1.5 7.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM16 16a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z" />
            </svg>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center mt-1">
        <span className="text-xs font-semibold text-ink-800 mr-auto">{title}</span>
        {children}
      </div>
    </div>
  );
}
