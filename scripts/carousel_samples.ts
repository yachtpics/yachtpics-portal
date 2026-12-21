/**
 * Sample slides for review, drawn by the real drawing code
 * (src/lib/carousel/draw.ts) under Node. Run: npx tsx scripts/carousel_samples.ts
 * Writes to /tmp/carousel-samples/ (or the folder given as the first argument).
 *
 * The boats are STAND-INS (gradients and a simple hull), and so are the fonts:
 * the Portal's Cormorant Garamond and Manrope come from next/font in the
 * browser, so unless they are installed here Crimson Text and Inter stand in.
 * Spacing is right; letter shapes and widths differ a little in the Portal.
 *
 * The YachtPics logos are the real files in public/brand.
 *
 * Needs @napi-rs/canvas. It isn't a dependency of the Portal: set
 * CANVAS_MODULE to a folder that has it, or `npm install --no-save @napi-rs/canvas`.
 */
import { createRequire } from "module";
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { SLIDE_H, SLIDE_W, type CarouselCover, type CarouselLook } from "../src/lib/carousel/config";
import { CENTER_FOCUS, MARK_WIDTHS, drawSlide, halved, markGround, type CarouselSlide, type SlideImage } from "../src/lib/carousel/draw";
import { creditBlock, logoPlateColor, meanHex, slideLabel, specSegments, yachtpicsContact, yachtpicsMark, type CarouselListing } from "../src/lib/carousel/logic";
import { CAROUSEL_PALETTE } from "../src/lib/carousel/config";

type NodeCanvas = SlideImage & {
  getContext(t: "2d"): CanvasRenderingContext2D;
  toBuffer(mime: "image/jpeg", quality: number): Buffer;
};
type CanvasModule = {
  createCanvas(w: number, h: number): NodeCanvas;
  loadImage(path: string): Promise<SlideImage>;
  GlobalFonts: { loadSystemFonts?: () => number; has(name: string): boolean };
};

function loadCanvas(): CanvasModule {
  const tries = [process.env.CANVAS_MODULE, "@napi-rs/canvas", "/opt/npm-tools/node_modules/@napi-rs/canvas"];
  const req = createRequire(join(process.cwd(), "package.json"));
  for (const t of tries) {
    if (!t) continue;
    try { return req(t) as CanvasModule; } catch { /* next */ }
  }
  console.error("No @napi-rs/canvas here. Run: npm install --no-save @napi-rs/canvas");
  process.exit(1);
}

const { createCanvas, loadImage, GlobalFonts } = loadCanvas();
GlobalFonts.loadSystemFonts?.();
const font = (real: string, stand: string) => (GlobalFonts.has(real) ? `"${real}"` : `"${stand}"`);
const fonts = {
  serif: `${font("Cormorant Garamond", "Crimson Text")}, Georgia, serif`,
  sans: `${font("Manrope", "Inter")}, sans-serif`,
};

// ─── stand-in photographs ───────────────────────────────────────────────────

function boat(w: number, h: number, sky: [string, string], bright = false): NodeCanvas {
  const c = createCanvas(w, h), x = c.getContext("2d");
  const hz = h * 0.56;
  const s = x.createLinearGradient(0, 0, 0, hz); s.addColorStop(0, sky[0]); s.addColorStop(1, sky[1]);
  x.fillStyle = s; x.fillRect(0, 0, w, hz);
  const sea = x.createLinearGradient(0, hz, 0, h);
  sea.addColorStop(0, bright ? "#e8eef0" : "#2f7f97"); sea.addColorStop(1, bright ? "#ffffff" : "#0d3b52");
  x.fillStyle = sea; x.fillRect(0, hz, w, h - hz);
  // A simple hull, 60% of the frame wide, on the horizon.
  const L = w * 0.6, l = (w - L) / 2, y = hz + h * 0.05, u = L / 10;
  x.fillStyle = "#fbfbf9";
  x.beginPath(); x.moveTo(l, y - u * 0.9); x.lineTo(l + L, y - u * 1.3); x.lineTo(l + L * 0.88, y); x.lineTo(l + u * 0.3, y); x.closePath(); x.fill();
  x.beginPath(); x.moveTo(l + u * 1.6, y - u); x.lineTo(l + u * 2.2, y - u * 2.2); x.lineTo(l + u * 5.6, y - u * 2.2); x.lineTo(l + u * 7, y - u); x.closePath(); x.fill();
  x.fillStyle = "#26323d"; x.fillRect(l + u * 2.3, y - u * 1.9, u * 3.4, u * 0.5);
  return c;
}

function room(w: number, h: number): NodeCanvas {
  const c = createCanvas(w, h), x = c.getContext("2d");
  const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#d9cbb4"); g.addColorStop(1, "#7a5c3e");
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.fillStyle = "#5d8ea3"; x.fillRect(w * 0.12, h * 0.22, w * 0.76, h * 0.2);
  x.fillStyle = "#f0e9dd"; x.fillRect(w * 0.08, h * 0.62, w * 0.84, h * 0.2);
  x.fillStyle = "#3b2a1c"; x.fillRect(0, h * 0.86, w, h * 0.14);
  return c;
}

/** A pretend brokerage wordmark, transparent behind the letters. */
function logo(color: string): NodeCanvas {
  const c = createCanvas(900, 300), x = c.getContext("2d");
  x.fillStyle = color; x.textAlign = "center";
  x.font = `600 128px ${fonts.serif}`; x.fillText("HARBOR & CO", 450, 160);
  x.font = `500 40px ${fonts.sans}`; x.fillText("Y A C H T   B R O K E R A G E", 450, 240);
  return c;
}

// ─── the samples ────────────────────────────────────────────────────────────

const day: [string, string] = ["#4f8fc4", "#dbe9f0"];
const short: CarouselListing = { vessel_name: "Reel Joy", year: 2021, make: "Viking", model: "58 Convertible", length_ft: 58, location: null };
const long: CarouselListing = {
  vessel_name: "The Incomparable Lady Margaret of Palm Beach", year: 2023, make: "Hatteras",
  model: "105 Raised Pilothouse Motor Yacht", length_ft: 105.5, location: "Palm Beach Gardens, Florida",
};
const cover = (l: CarouselListing, image: SlideImage, style: CarouselCover): CarouselSlide =>
  ({ kind: "cover", style, image, focus: CENTER_FOCUS, name: l.vessel_name ?? "", spec: specSegments(l) });
const card = { name: "Eleanor Whitfield", brokerage: "Harbor & Co Yacht Brokerage", phone: "561-555-0142", email: "eleanor@harborandco.example" };

function contact(look: CarouselLook, mark: NodeCanvas | null, c: typeof card = card): CarouselSlide {
  const plate = mark
    ? logoPlateColor(mark.getContext("2d").getImageData(0, 0, mark.width, mark.height).data, mark.width, mark.height, CAROUSEL_PALETTE[look].ground)
    : null;
  return { kind: "contact", card: c, logo: mark, logoPlate: plate };
}

const ypCard = (marks: Marks, look: CarouselLook, c: typeof card): CarouselSlide =>
  ({ kind: "yachtpics", logo: halved(marks[yachtpicsMark(CAROUSEL_PALETTE[look].ground)], MARK_WIDTHS.card, createCanvas), contact: yachtpicsContact("charlie"), credit: creditBlock(c) });

/** Branded as YachtPics: the logo that reads on what's behind it, chosen as the tool chooses it. */
function branded(marks: Marks, look: CarouselLook, slide: CarouselSlide): CarouselSlide {
  if (slide.kind !== "cover") return slide;
  let ground = CAROUSEL_PALETTE[look].ground;
  if (slide.style === "fill") {
    const r = markGround(slide.image, slide.focus), c = createCanvas(32, 8), x = c.getContext("2d");
    x.drawImage(slide.image as unknown as CanvasImageSource, r.sx, r.sy, r.sw, r.sh, 0, 0, 32, 8);
    ground = meanHex(x.getImageData(0, 0, 32, 8).data);
  }
  const which = yachtpicsMark(ground);
  return { ...slide, mark: halved(marks[which], MARK_WIDTHS.cover, createCanvas), markIsWhite: which === "white" };
}
type Marks = Record<"white" | "dark", SlideImage>;

const longCard = {
  name: "Alexander Montgomery-Fitzwilliam III", brokerage: "Northern Palm Beach International Yacht Sales & Charter",
  phone: "+1 (561) 555-0142 ext. 2204", email: "alexander.montgomery-fitzwilliam@northernpalmbeachyachts.example",
};

async function main() {
const marks: Marks = {
  white: await loadImage(join(process.cwd(), "public/brand/yachtpics-logo-white.png")),
  dark: await loadImage(join(process.cwd(), "public/brand/yachtpics-logo-dark.png")),
};
const out = process.argv[2] ?? "/tmp/carousel-samples";
mkdirSync(out, { recursive: true });
const looks: CarouselLook[] = ["dark", "light"];
let wrote = 0;
looks.forEach((look) => {
  const slides: [string, CarouselSlide][] = [
    ["1-whole-cover-short-name", cover(short, boat(2000, 1333, day), "whole")],
    ["1-whole-cover-long-name", cover(long, boat(2000, 1333, ["#c9d6dd", "#ffffff"], true), "whole")],
    ["1-whole-cover-portrait", cover(short, boat(1333, 2000, day), "whole")],
    ["2-fill-cover-short-name", cover(short, boat(2000, 1333, day), "fill")],
    ["2-fill-cover-long-name", cover(long, boat(2000, 1333, ["#c9d6dd", "#ffffff"], true), "fill")],
    ["3-photo-landscape-label", { kind: "photo", image: boat(2000, 1333, day), label: slideLabel("Profiles Running") }],
    ["4-photo-portrait-label", { kind: "photo", image: room(1333, 2000), label: slideLabel("Fwd Starboard Guest Stateroom Head") }],
    ["5-photo-no-label", { kind: "photo", image: room(2000, 1333), label: slideLabel("Other") }],
    ["6-contact-logo-that-reads", contact(look, logo(look === "dark" ? "#ffffff" : "#13233c"))],
    ["7-contact-logo-on-plate", contact(look, logo(look === "dark" ? "#13233c" : "#ffffff"))],
    ["8-contact-no-logo", contact(look, null)],
    ["9-contact-long-email", contact(look, null, longCard)],
    ["yp-1-whole-cover", branded(marks, look, cover(short, boat(2000, 1333, day), "whole"))],
    ["yp-1-whole-cover-long-name", branded(marks, look, cover(long, boat(2000, 1333, day), "whole"))],
    ["yp-2-fill-cover-dark-photo", branded(marks, look, cover(short, boat(2000, 1333, ["#0d1b33", "#c4764a"]), "fill"))],
    ["yp-2-fill-cover-blue-sky", branded(marks, look, cover(short, boat(2000, 1333, day), "fill"))],
    ["yp-2-fill-cover-pale-photo", branded(marks, look, cover(long, boat(2000, 1333, ["#e4ecf0", "#ffffff"], true), "fill"))],
    ["yp-3-card", ypCard(marks, look, card)],
    ["yp-3-card-long-details", ypCard(marks, look, longCard)],
  ];
  slides.forEach(([name, slide]) => {
    const c = createCanvas(SLIDE_W, SLIDE_H);
    drawSlide(c.getContext("2d"), slide, { look, fonts });
    writeFileSync(join(out, `${look}-${name}.jpg`), c.toBuffer("image/jpeg", 90));
    wrote++;
  });
  // All of them at about phone size, side by side.
  const tw = 360, th = 450, gap = 24;
  const sheet = createCanvas((tw + gap) * 4 + gap, (th + gap) * 5 + gap), sx = sheet.getContext("2d");
  sx.fillStyle = "#8a9099"; sx.fillRect(0, 0, sheet.width, sheet.height);
  slides.forEach(([, slide], i) => {
    sx.save();
    sx.translate(gap + (i % 4) * (tw + gap), gap + Math.floor(i / 4) * (th + gap));
    const c = createCanvas(SLIDE_W, SLIDE_H);
    drawSlide(c.getContext("2d"), slide, { look, fonts });
    sx.imageSmoothingQuality = "high";
    sx.drawImage(halved(c, tw / 1.4, createCanvas) as unknown as CanvasImageSource, 0, 0, tw, th);
    sx.restore();
  });
  writeFileSync(join(out, `${look}-sheet.jpg`), sheet.toBuffer("image/jpeg", 90));
  wrote++;
});
console.log(`Wrote ${wrote} files to ${out}. Stand-in boats; fonts: ${fonts.serif} / ${fonts.sans}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
