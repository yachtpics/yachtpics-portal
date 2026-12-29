/**
 * The public side of yachtpics.com boat pages: what the page's script sends
 * and what the two endpoints accept. No database and no server-only imports.
 */

export const SITE_ORIGINS = ["https://www.yachtpics.com", "https://yachtpics.com"];
export const SITE_API = "https://portal.yachtpics.com/api/site";

/** Least time between opening the page and sending the form. A person needs longer; a script doesn't. */
export const MIN_FILL_MS = 3000;
export const INQUIRY_MAX_BODY = 8 * 1024;
export const VIEW_MAX_BODY = 1024;
/** A field no person sees. Anything in it means a script filled in the form. */
export const HONEYPOT_FIELD = "company_website";
export const INQUIRY_SOURCE = "website";

export const DIGEST_SRC = "broker_digest";

/** A folder or page name as boatSlug() and site_pages write them. */
export function cleanSlug(v: unknown): string | null {
  return typeof v === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(v) ? v : null;
}

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** One line: a name or an address goes into a subject line and an email header. */
const line = (v: unknown, max: number) => clip(typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ") : v, max);

export type InquiryFields = { page: string; slug: string; name: string; email: string; phone: string; message: string };
export type ParsedInquiry =
  | { ok: true; fields: InquiryFields }
  /** Filled in by a script: answer as if it had worked. */
  | { ok: false; bot: true }
  | { ok: false; bot?: undefined; error: string };

export function parseInquiry(body: Record<string, unknown>): ParsedInquiry {
  if (clip(body[HONEYPOT_FIELD], 200)) return { ok: false, bot: true };
  const page = cleanSlug(body.page), slug = cleanSlug(body.slug);
  if (!page || !slug) return { ok: false, error: "Something went wrong. Please try again." };
  const ms = Number(body.ms);
  if (!Number.isFinite(ms) || ms < MIN_FILL_MS) return { ok: false, error: "That was quick. Please wait a few seconds and press Send again." };
  const name = line(body.name, 120), email = line(body.email, 160), phone = line(body.phone, 40), message = clip(body.message, 2000);
  if (!name) return { ok: false, error: "Please add your name." };
  if (!/^[^@\s<>",;]+@[^@\s<>",;]+\.[^@\s<>",;]+$/.test(email)) return { ok: false, error: "Please enter a valid email address." };
  if (!message) return { ok: false, error: "Please write a short message." };
  return { ok: true, fields: { page, slug, name, email, phone, message } };
}

export type RefClass = "search" | "social" | "email" | "direct" | "other";
export const REF_CLASSES: RefClass[] = ["search", "social", "email", "direct", "other"];

const EMAIL_HOST = /(^|\.)(mail\.google\.com|outlook\.(live|office|office365)\.com|mail\.yahoo\.com|mail\.aol\.com|mail\.proton\.me|com\.google\.android\.gm)$/;
const SOCIAL_HOST = /(^|\.)(facebook\.com|instagram\.com|linkedin\.com|lnkd\.in|t\.co|twitter\.com|x\.com|youtube\.com|youtu\.be|pinterest\.com|tiktok\.com|threads\.net|threads\.com|reddit\.com)$/;
const SEARCH_HOST = /(^|\.)(google\.[a-z]{2,3}(\.[a-z]{2})?|bing\.com|duckduckgo\.com|search\.yahoo\.com|yahoo\.com|ecosia\.org|search\.brave\.com|yandex\.[a-z]{2,3}|baidu\.com|com\.google\.android\.googlequicksearchbox)$/;

/** Where a visitor came from, in one word. `host` is the referring page's host name, "" for none. */
export function refClass(host: unknown): RefClass {
  if (typeof host !== "string" || !host.trim()) return "direct";
  const h = host.trim().toLowerCase().slice(0, 200);
  if (EMAIL_HOST.test(h)) return "email";
  if (SOCIAL_HOST.test(h)) return "social";
  if (SEARCH_HOST.test(h)) return "search";
  return "other";
}

/** Robots that run a page's script but that isBotUa (written for email links) doesn't name. */
export const PAGE_BOT_UA = /googlebot|bingbot|facebookexternalhit|lighthouse|pagespeed|pingdom|uptime|gtmetrix|puppeteer|playwright|phantomjs/i;
