/**
 * Prefilled title and description for "Upload to YouTube" (Nov 27, 2026).
 * Pure functions — no I/O — checked by scripts/youtube_upload_check.ts.
 *
 * Rules (Charlie): only fields that exist, never invent. The title is the
 * boat line (year, builder, model, length) plus the vessel name in quotes.
 * The description is that line, then "Offered by {broker}, {brokerage}"
 * (only the parts that exist), a blank line, and the YachtPics credit when
 * the video and the photos are ours (src/lib/photoCredit.ts).
 * Never a location, a price, the broker's own listing description, a phone
 * number or an email. The admin can edit both before uploading.
 */
import { YOUTUBE_DESCRIPTION_MAX, YOUTUBE_TAGS_MAX, YOUTUBE_TITLE_MAX } from "./config";
import { chosenAreOurs, photographerCredit, type MediaCredit } from "@/lib/photoCredit";

export type YouTubeListingFacts = {
  vessel_name?: string | null;
  year?: number | string | null;
  make?: string | null;
  model?: string | null;
  length_ft?: number | string | null;
};

export type YouTubeBrokerFacts = {
  first_name?: string | null;
  last_name?: string | null;
  brokerage_name?: string | null;
};

export const YACHTPICS_CREDIT = "Photos and video by YachtPics · yachtpics.com";

/**
 * The credit under a listing video, or null. The video itself must be a
 * YachtPics upload, and so must every photo buyers see on the listing.
 */
export function youtubeCredit(media: MediaCredit | null, videoId: string): string | null {
  if (!chosenAreOurs(media, [], [videoId]) || !media) return null;
  const words = photographerCredit({ photos: media.photos, videos: "ours" });
  return words ? `${words} · yachtpics.com` : null;
}

/** "Clean description": nothing of YachtPics in it (credit, site, "Every photo:" link). For YachtWorld and YATCO. */
export function cleanYouTubeDescription(text: string): string {
  return text.split("\n").filter((l) => !/yacht\s*pics/i.test(l) && !/^\s*every photo:/i.test(l)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The draft's own credit line, if it has one. */
export function creditLineOf(draft: string): string | null {
  return draft.split("\n").filter((l) => /by YachtPics/.test(l))[0] ?? null;
}

/** The tick, on or off: what the description box should now say. `draft` is the server's prefill. */
export function descriptionForTick(text: string, clean: boolean, draft: string): string {
  if (clean) return cleanYouTubeDescription(text);
  if (text === cleanYouTubeDescription(draft)) return draft;
  const credit = creditLineOf(draft);
  if (!credit || text.indexOf(credit) >= 0) return text;
  return text.trim() ? `${text.trim()}\n\n${credit}` : credit;
}

export const CLEAN_DESCRIPTION_LABEL = "Clean description (no YachtPics credit)";
export const CLEAN_DESCRIPTION_HELP = "For videos you will link on YachtWorld or YATCO.";

/** YouTube refuses "<" and ">" in titles and descriptions. */
function clean(s: string | null | undefined): string {
  return String(s ?? "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function lengthText(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === "") return "";
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return "";
  const rounded = Math.round(n * 10) / 10;
  return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}'`;
}

function yearText(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === "") return "";
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n >= 1800 && n <= 2200 ? String(Math.round(n)) : "";
}

/** "Everglades 365CC". A model typed as "Everglades 365CC" shouldn't read "Everglades Everglades 365CC". */
function makeModelText(l: YouTubeListingFacts): string {
  const make = clean(l.make);
  const model = clean(l.model);
  const makeShown = make && !(model && model.toLowerCase().indexOf(make.toLowerCase()) === 0) ? make : "";
  return [makeShown, model].filter(Boolean).join(" ");
}

/** "2021 Everglades 365CC 36'" — only the parts that exist. */
export function boatLine(l: YouTubeListingFacts): string {
  return [yearText(l.year), makeModelText(l), lengthText(l.length_ft)].filter(Boolean).join(" ");
}

/** Cut to `max` characters, at a word boundary when that keeps most of it. */
export function trimTo(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space >= max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s—\-–,·]+$/, "");
}

/** `2021 Everglades 365CC — "Everglade"`, trimmed to 100 characters. */
export function youtubeTitle(l: YouTubeListingFacts): string {
  const line = boatLine(l);
  const name = clean(l.vessel_name).replace(/^"+|"+$/g, "");
  const quoted = name ? `"${name}"` : "";
  const full = line && quoted ? `${line} — ${quoted}` : line || quoted || "Listing video";
  if (full.length <= YOUTUBE_TITLE_MAX) return full;
  // Too long: keep the vessel name whole if the boat line can give way.
  if (line && quoted && quoted.length + 3 < YOUTUBE_TITLE_MAX - 10) {
    const room = YOUTUBE_TITLE_MAX - quoted.length - 3;
    return `${trimTo(line, room)} — ${quoted}`;
  }
  return trimTo(full, YOUTUBE_TITLE_MAX);
}

/** "Offered by Kelly Sprigg, SYC Yachts" — or null when neither part exists. */
export function offeredByLine(b: YouTubeBrokerFacts | null | undefined): string | null {
  if (!b) return null;
  const name = clean([b.first_name, b.last_name].filter(Boolean).join(" "));
  const brokerage = clean(b.brokerage_name);
  const parts = [name, brokerage].filter(Boolean);
  return parts.length ? `Offered by ${parts.join(", ")}` : null;
}

export function youtubeDescription(l: YouTubeListingFacts, b: YouTubeBrokerFacts | null | undefined, credit: string | null): string {
  const lines: string[] = [];
  const first = youtubeTitle(l);
  if (first !== "Listing video") lines.push(first);
  const offered = offeredByLine(b);
  if (offered) lines.push(offered);
  if (credit) {
    if (lines.length) lines.push("");
    lines.push(credit);
  }
  return trimTo(lines.join("\n"), YOUTUBE_DESCRIPTION_MAX);
}

/** What the server accepts from the dialog: cleaned and capped. */
export function sanitizeTitle(raw: unknown): string {
  return trimTo(clean(typeof raw === "string" ? raw : ""), YOUTUBE_TITLE_MAX);
}

export function sanitizeDescription(raw: unknown): string {
  const s = String(typeof raw === "string" ? raw : "")
    .replace(/[<>]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
  return s.length > YOUTUBE_DESCRIPTION_MAX ? s.slice(0, YOUTUBE_DESCRIPTION_MAX) : s;
}

// ─── keywords (YouTube's "tags") ────────────────────────────────────────────

export type TagList = {
  tags: string[];
  /** Some were left out because YouTube's limit was reached. */
  dropped: boolean;
};

const STANDING_TAGS = ["yacht for sale", "boat for sale", "yacht walkthrough", "yacht tour"];

/** One tag: no angle brackets, quotes or commas, single spaces. */
function cleanTag(s: string): string {
  return clean(s.replace(/"/g, "").replace(/,/g, " "));
}

/**
 * How long YouTube says a list of tags is: joined by commas, and a tag with a
 * space in it counts two more, for the quotation marks YouTube puts around it.
 */
export function tagsLength(tags: string[]): number {
  return tags.reduce((n, t) => n + t.length + (t.indexOf(" ") >= 0 ? 2 : 0), Math.max(0, tags.length - 1));
}

/** Cleaned, without repeats (whatever the capitals), in the order given, stopping at YouTube's limit. */
function fitTags(list: string[]): TagList {
  const tags: string[] = [];
  const seen: Record<string, boolean> = {};
  for (let i = 0; i < list.length; i++) {
    const t = cleanTag(list[i]);
    const k = `=${t.toLowerCase()}`;
    if (!t || seen[k]) continue;
    if (tagsLength(tags.concat([t])) > YOUTUBE_TAGS_MAX) return { tags, dropped: true };
    seen[k] = true;
    tags.push(t);
  }
  return { tags, dropped: false };
}

/**
 * The prefilled keywords, for a video, a reel or a listing film. Only the facts
 * named here are ever read: never the location, the broker or brokerage, a HIN,
 * a stock number or the price. Nothing of YachtPics either.
 */
export function youtubeTags(l: YouTubeListingFacts & { vessel_type?: string | null }): string[] {
  const make = clean(l.make);
  const makeModel = makeModelText(l);
  const all = [make, clean(l.model), makeModel, makeModel ? [yearText(l.year), makeModel].filter(Boolean).join(" ") : "", clean(l.vessel_name), clean(l.vessel_type)]
    .concat(STANDING_TAGS, make ? [`${make} for sale`] : []);
  return fitTags(all.filter((t) => !/yacht\s*pics/i.test(t))).tags;
}

/** What a person typed in the Keywords box: separated by commas (or new lines). */
export function parseTags(text: string): TagList {
  return fitTags(text.split(/[,\n]/));
}

/** What the server accepts from the dialog: a list of texts, cleaned and capped the same way. */
export function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return fitTags(raw.slice(0, YOUTUBE_TAGS_MAX).filter((x): x is string => typeof x === "string").map((x) => x.slice(0, YOUTUBE_TAGS_MAX + 1))).tags;
}
