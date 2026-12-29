// Static page templates for yachtpics.com. These mirror the live site's markup
// exactly (see waterfront_yacht_brokerage.html) so generated pages are
// indistinguishable from the hand-built ones: same head, nav, page-hero, footer.
//
// The boat page carries a static port of the portal slideshow — the same
// no-crop-on-paper look and staggered crossfade — so new boats get the portal
// slideshow while the old Juicebox galleries stay exactly where they are.

import { photoAlt, oneLine, customMetaDescription, descriptionParagraphs } from "./siteAltText";
import { WEBSITE_INQUIRY_ON_BOAT_PAGES } from "./exposure/config";
import { ASK_CSS, askBlock, askScript } from "./exposure/boatPageBlock";

const GA_ID = "G-5FZT6F7ES3";
const SITE = "https://www.yachtpics.com";

/**
 * JSON for inside a <script> element. JSON.stringify alone lets a "</script>"
 * in a description (or a vessel name) end the script early; "<" as < is
 * the same string to JSON and to JavaScript.
 */
function scriptJson(v: unknown): string {
  return JSON.stringify(v).replace(/</g, "\\u003c");
}

export function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Slug matching the existing archive: 52_prestige_simmer_down, 41_valhalla_41820.
 * Derived from the label so hull-number boats don't stutter in the URL too
 * ("25 Sportsman Open 252 28276" → 25_sportsman_open_252_28276, not
 * 25_sportsman_25_sportsman_open_252_28276).
 */
export function boatSlug(opts: { lengthFt?: string | null; make?: string | null; vesselName?: string | null }): string {
  return boatLabel(opts)
    .toLowerCase()
    .replace(/["'’]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Display label, matching the convention the hand-built archive already uses:
 *
 *   Named boat      52 Prestige "Simmer Down"     — length, make, name in quotes
 *   Unnamed boat    41 Valhalla 41820             — hull number, verbatim, no quotes
 *                   40 Novamarine BS 120
 *
 * New boats often have no name, so brokers identify them by hull number — and
 * they type the whole thing into the name field ("25 Sportsman Open 252 28276").
 * Blindly quoting that and prefixing length+make gives
 * `25 Sportsman "25 Sportsman Open 252 28276"`, which stutters. So: if the name
 * already carries the make AND a number, it's a hull/model descriptor — use it
 * as-is. Otherwise it's a real name, and it gets the quotes.
 */
export function boatLabel(opts: { lengthFt?: string | null; make?: string | null; vesselName?: string | null }): string {
  const head = [opts.lengthFt, opts.make].filter(Boolean).join(" ");
  const name = opts.vesselName?.trim();
  if (!name) return head;

  const make = opts.make?.trim().toLowerCase();
  const isDescriptor = Boolean(make && name.toLowerCase().includes(make) && /\d/.test(name));

  return isDescriptor ? name : `${head} "${name}"`.trim();
}

function head(opts: { title: string; description: string; canonical: string; depth: number }): string {
  const base = opts.depth > 0 ? "../".repeat(opts.depth) : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600&family=Inter:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${base}styles.css">
<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_ID}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA_ID}');</script>
<title>${esc(opts.title)}</title>
<meta name="description" content="${esc(opts.description)}">
<link rel="canonical" href="${opts.canonical}">
</head>
<body>`;
}

// Must match the <nav> on the hand-written yachtpics.com pages exactly: every
// publish rewrites boat/brokerage pages and yacht-photos.html with this menu.
// Nov 2: "Boats" → "Boats for sale"; Portal goes straight to the Portal
// (portal.html stays up, linked from the home page's Portal band).
function nav(depth: number): string {
  const b = depth > 0 ? "../".repeat(depth) : "";
  return `<header>
  <div class="wrap nav">
    <a class="brand" href="${b}index.html">Yacht<span>Pics</span></a>
    <button class="menu-btn" aria-label="Menu" onclick="document.querySelector('nav ul').classList.toggle('open')">&#9776;</button>
    <nav aria-label="Main">
      <ul>
        <li><a href="${b}index.html">Home</a></li>
        <li><a href="${b}gallery.html">Gallery</a></li>
        <li><a href="${b}video.html">Video</a></li>
        <li><a href="${b}yacht-photos.html">Boats we've shot</a></li>
        <li><a href="${b}team.html">Team</a></li>
        <li><a href="${b}marine-news.php">Marine Blog</a></li>
        <li><a href="https://portal.yachtpics.com">Portal</a></li>
        <li><a href="${b}contact.html">Contact</a></li>
      </ul>
    </nav>
  </div>
</header>`;
}

function foot(): string {
  return `<footer>
  <div class="wrap foot">
    <div>&copy; ${new Date().getFullYear()} YachtPics.com &middot; Yacht Photography &amp; Video &middot; South Florida &amp; Worldwide</div>
    <div class="foot-nav">
      <a href="tel:+15616029710">561 602 9710</a>
      <a href="mailto:charlie@yachtpics.com">charlie@yachtpics.com</a>
      <a href="https://www.youtube.com/@yachtpics" rel="noopener">YouTube</a>
      <a href="https://twitter.com/yachtpics" rel="noopener">X / Twitter</a>
    </div>
  </div>
</footer>
</body>
</html>`;
}

/**
 * Display names. The portal's brokerage label and a boat's "make" are stored
 * as entered; these map them to how they should read on the public site.
 *
 * Valhalla is two things: Valhalla Boatworks (the builder, Viking's center
 * console line) and Valhalla Yacht Sales (the brokerage — legally Valhalla Boat
 * Sales, but "Yacht Sales" is what's on the building and what they go by).
 */
const BROKERAGE_DISPLAY: Record<string, string> = {
  valhalla_boat_sales: "Valhalla Yacht Sales",
};
const BROKERAGE_NOTE: Record<string, string> = {
  valhalla_boat_sales:
    "Valhalla Yacht Sales (legally Valhalla Boat Sales) is part of the Viking Yachts family.",
};

export function brokerageDisplayName(sitePage: string, label: string): string {
  return BROKERAGE_DISPLAY[sitePage] ?? label;
}

export function displayMake(make: string | null): string | null {
  return make && /^valhalla$/i.test(make.trim()) ? "Valhalla Boatworks" : make;
}

export type BoatPageData = {
  label: string;
  slug: string;
  sitePage: string;
  brokerageName: string;
  vesselName: string;
  year: number | null;
  make: string | null;
  model: string | null;
  lengthFt: string | null;
  vesselType: string | null;
  location: string | null;
  brokerName: string | null;
  brokerEmail: string | null;
  brokerPhone: string | null;
  photos: string[];
  /**
   * Per photo, same order as `photos`: its Portal category and original file
   * name — what the alt text is written from. Missing = "yacht photo".
   */
  photoInfo?: ({ category: string | null; filename: string | null } | null)[];
  /**
   * listings.site_description — YachtPics' own text for this page, separate
   * from the broker's listing description (which never reaches the website).
   * When filled in it is the page's intro and its Google description; empty =
   * the generated sentence, as before.
   */
  siteDescription?: string | null;
  /** Video published to the public site. Empty for photo-only boats. */
  videos: SiteVideo[];
  /**
   * The YachtPics share link (?via=site) when the boat has a published
   * slideshow — "View the full slideshow →" near the top. Null = no button.
   */
  slideshowUrl?: string | null;
  /**
   * False when any photo or video on the page is the broker's own upload: no
   * photographer credit, no copyright claim. A safety net: the publisher only
   * puts YachtPics uploads on a page (sitePublish.ts, loadSiteGate).
   */
  photographedByUs?: boolean;
};

/** One video on a boat page, already copied to the public media host. */
export type SiteVideo = {
  url: string;
  /**
   * Frame shown before play. Prefers the boat's chosen cover photo over a still
   * grabbed from the video — a frame a second into a clip can be a lens flare
   * or half a dock, and on a photography brand's page that shouldn't be the
   * first thing a buyer sees.
   */
  poster: string | null;
  /** What this video is: "Aerial Drone Footage", "Sea Trial". Not every video is a walkthrough. */
  title: string | null;
  description: string | null;
  filename: string | null;
};

/** One boat: the portal slideshow, rendered static, inside the website's chrome. */
export function boatPage(d: BoatPageData, opts: { /** "Ask about this boat" and the view count. */ ask: boolean } = { ask: WEBSITE_INQUIRY_ON_BOAT_PAGES }): string {
  const ours = d.photographedByUs !== false;
  const make = displayMake(d.make);
  const specs = [
    d.year ? String(d.year) : null,
    make,
    d.model,
    d.lengthFt ? `${d.lengthFt}′` : null,
    d.vesselType,
    d.location,
  ].filter(Boolean);

  // A labeled spec list + a real descriptive paragraph. Search engines read a
  // gallery-only page as near-empty ("Crawled – not indexed"); this gives every
  // boat page genuine, keyword-relevant text so it's worth indexing.
  const specPairs = ([
    d.year ? ["Year", String(d.year)] : null,
    make ? ["Builder", make] : null,
    d.model ? ["Model", d.model] : null,
    d.lengthFt ? ["Length", `${d.lengthFt}′`] : null,
    d.vesselType ? ["Type", d.vesselType] : null,
    d.location ? ["Location", d.location] : null,
  ].filter(Boolean)) as [string, string][];

  const nameish = [d.year ? String(d.year) : null, make, d.model].filter(Boolean).join(" ");
  const nPhotos = d.photos.length;
  const vt = (d.vesselType ?? "").toLowerCase();
  const coverage =
    /center console|open|walkaround|bay/.test(vt)
      ? "from the helm and leaning post to the cockpit, rigging and engine package"
      : /sportfish|convertible|express fish/.test(vt)
        ? "covering the cockpit, tower and helm, and the interior"
        : /motor|yacht|trawler|cruiser|explor|expedition|flybridge|sedan|express/.test(vt)
          ? "from the exterior lines through the helm, salon, galley and accommodations"
          : "covering the exterior and the spaces that matter to a buyer";
  const bodyText =
    (nameish ? `${nameish} ` : "") + `"${d.vesselName}"` +
    (d.lengthFt ? `, ${d.lengthFt} feet` : "") +
    (ours
      ? `${d.location ? `, photographed in ${d.location}` : ", photographed"} for ${d.brokerageName}. `
      : `${d.location ? `, in ${d.location}` : ""}, listed for sale with ${d.brokerageName}. `) +
    `${nPhotos} image${nPhotos !== 1 ? "s" : ""} ${coverage}.`;

  // Video is worth saying out loud in the page text — it's a differentiator for
  // the broker and it gives the page something to be indexed on beyond photos.
  const hasVideo = d.videos.length > 0;
  const hasPhotos = nPhotos > 0;
  // Name the videos rather than assuming they're walkthroughs — this text is
  // what search engines read, so it should describe what's actually there.
  const videoTitles = d.videos.map((v) => v.title?.trim()).filter(Boolean) as string[];
  const videoLine = !hasVideo
    ? ""
    : videoTitles.length
      ? `This page includes ${videoTitles.length === 1 ? "" : "video: "}${videoTitles.join(", ").toLowerCase()}${videoTitles.length === 1 ? " video" : ""} of ${d.vesselName}.`
      : `Video of ${d.vesselName} is included on this page.`;
  const pageText = hasPhotos ? (hasVideo ? `${bodyText} ${videoLine}` : bodyText) : videoLine
    ? `${ours ? "YachtPics produced professional video" : "Video"} of ${d.vesselName}` +
      (nameish ? `, ${nameish}` : "") +
      (d.location ? ` based in ${d.location}` : "") +
      `, listed for sale with ${d.brokerageName}. ${videoLine}`
    : bodyText;

  // YachtPics' website text (listings.site_description — NOT the broker's
  // listing description), when there is one: the intro paragraph(s) and the
  // Google description. The generated sentence above stays as the fallback.
  // Text written when she was thought to be our shoot says so: not used over a broker's own photos.
  const written = (d.siteDescription ?? "").trim();
  const custom = !ours && /by YachtPics/i.test(written) ? "" : written;
  const customLine = custom ? oneLine(custom) : "";
  const introHtml = custom
    ? descriptionParagraphs(custom)
        .map((p) => `<p>${esc(p).replace(/[ \t]*\n[ \t]*/g, "<br>")}</p>`)
        .join("\n        ")
    : `<p>${esc(bodyText)}</p>`;
  const ldText = customLine || pageText;

  const title = `${d.label} — ${d.brokerageName} | YachtPics`;
  const description = customLine
    ? customMetaDescription(customLine, d.location)
    : pageText.length > 155 ? pageText.slice(0, 152).trimEnd() + "…" : pageText;

  const pageUrl = `${SITE}/${d.sitePage}/${d.slug}/index.html`;

  // Alt text per photo: "64′ Viking Reel Weapon — Cockpit" (src/lib/siteAltText.ts).
  const altBoat = { lengthFt: d.lengthFt, make: d.make, displayMake: make, vesselName: d.vesselName };
  const alts = d.photos.map((_, i) => photoAlt(altBoat, d.photoInfo?.[i] ?? null));

  const ld = {
    "@context": "https://schema.org",
    "@type": "ImageGallery",
    name: `${d.label} — ${d.brokerageName}`,
    description: ldText,
    url: pageUrl,
    provider: { "@type": "Organization", name: "YachtPics", url: SITE },
    image: d.photos.map((url, i) => ({
      "@type": "ImageObject",
      contentUrl: url,
      name: alts[i],
      caption: alts[i],
      ...(ours
        ? { creator: { "@type": "Organization", name: "YachtPics", url: SITE }, creditText: "YachtPics", copyrightNotice: "© YachtPics" }
        : {}),
    })),
  };

  // A separate VideoObject per video. This is what lets Google show the page as
  // a video result — a real second route in, which matters given how many boat
  // pages sit crawled-but-not-indexed on photos alone.
  const videoLd = d.videos.map((v) => ({
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: v.title?.trim() ? `${d.label} — ${v.title.trim()}` : `${d.label} — video`,
    description: v.description?.trim() || ldText,
    contentUrl: v.url,
    ...(v.poster ? { thumbnailUrl: [v.poster] } : {}),
    uploadDate: new Date().toISOString().slice(0, 10),
    embedUrl: pageUrl,
  }));

  const ldScript = [ld, ...videoLd]
    .map((o) => `<script type="application/ld+json">${scriptJson(o)}</script>`)
    .join("\n");

  // Video sits above the photographs: it's the thing a broker most wants seen,
  // and on a video-only boat it's the whole page.
  //
  // preload="none" is deliberate — without it every visitor downloads the start
  // of a 300MB file whether or not they press play. The poster frame carries the
  // page until they do.
  const videoBlock = hasVideo
    ? `<section style="padding:40px 0 ${hasPhotos ? "8px" : "24px"}">
    <div class="wrap">
      ${d.videos
        .map(
          (v) => `<figure class="yp-videowrap">
        <figcaption class="yp-videocap">
          <p class="kicker" style="color:var(--gold)">${esc(v.title?.trim() || "Video")}</p>
          ${v.description?.trim() ? `<p class="yp-videodesc">${esc(v.description.trim())}</p>` : ""}
        </figcaption>
        <video class="yp-video" controls preload="none" playsinline${v.poster ? ` poster="${v.poster}"` : ""}>
          <source src="${v.url}" type="video/mp4">
          Your browser can't play this video. <a href="${v.url}">Download it instead</a>.
        </video>
      </figure>`
        )
        .join("\n      ")}
    </div>
  </section>`
    : "";

  const thumbs = d.photos
    .map(
      (p, i) =>
        `<button class="yp-thumb" data-i="${i}" aria-label="Photo ${i + 1}"><img src="${p}" alt="${esc(alts[i])}" loading="lazy" decoding="async"></button>`
    )
    .join("");

  return `${head({ title, description, canonical: `${SITE}/${d.sitePage}/${d.slug}/index.html`, depth: 2 })}
${ldScript}
${nav(2)}
<main>
  <div class="page-hero">
    <div class="wrap">
      <p class="kicker">${esc(d.brokerageName)}</p>
      <h1>${esc(d.label)}</h1>
      ${specs.length ? `<p>${esc(specs.join(" · "))}</p>` : ""}
      ${d.slideshowUrl ? `<p class="yp-showwrap"><a class="yp-showbtn" href="${esc(d.slideshowUrl)}" target="_blank" rel="noopener">View the full slideshow &rarr;</a></p>` : ""}
    </div>
  </div>

  ${videoBlock}

  ${hasPhotos ? `<section style="padding:40px 0 24px">
    <div class="wrap">
      <div class="yp-stage" id="ypStage">
        <img class="yp-layer" id="ypA" alt="${esc(alts[0] ?? "")}" decoding="sync">
        <img class="yp-layer" id="ypB" alt="" decoding="sync">
        <button class="yp-arrow yp-prev" id="ypPrev" aria-label="Previous photo">&lsaquo;</button>
        <button class="yp-arrow yp-next" id="ypNext" aria-label="Next photo">&rsaquo;</button>
      </div>

      <div class="yp-bar">
        <span class="yp-count" id="ypCount"></span>
        <button class="yp-toggle" id="ypToggle" aria-label="Show thumbnails" aria-pressed="false">
          <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <rect x="2" y="6" width="4" height="8" rx="1"></rect>
            <rect x="8" y="6" width="4" height="8" rx="1"></rect>
            <rect x="14" y="6" width="4" height="8" rx="1"></rect>
          </svg>
        </button>
      </div>
      <div class="yp-thumbs" id="ypThumbs" hidden>${thumbs}</div>
    </div>
  </section>` : ""}

  <section style="padding:0 0 96px">
    <div class="wrap">
      <div class="yp-broker">
        <div>
          <p class="kicker" style="color:var(--gold)">Listed by</p>
          ${d.brokerName ? `<h3 style="font-size:24px">${esc(d.brokerName)}</h3>` : ""}
          <p style="color:var(--ink-soft)">${esc(d.brokerageName)}</p>
        </div>
        <div class="yp-contact">
          ${d.brokerPhone ? `<a href="tel:${esc(d.brokerPhone)}">${esc(d.brokerPhone)}</a>` : ""}
          ${d.brokerEmail && !opts.ask ? `<a href="mailto:${esc(d.brokerEmail)}">${esc(d.brokerEmail)}</a>` : ""}
        </div>
      </div>${opts.ask ? askBlock({ hasGalleryLink: !!d.slideshowUrl, hasPhone: !!d.brokerPhone }) : ""}
      <div class="yp-about">
        ${introHtml}
        ${specPairs.length ? `<dl class="yp-specs">${specPairs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
      </div>
      <p style="margin-top:40px">
        <a href="../../${d.sitePage}.html" style="border-bottom:1px solid var(--gold)">&larr; All ${esc(d.brokerageName)} yachts</a>
        &nbsp;&middot;&nbsp;
        <a href="../../contact.html" style="border-bottom:1px solid var(--gold)">Book a shoot</a>
      </p>
    </div>
  </section>
</main>

<style>
.yp-showwrap{margin-top:22px}
.yp-showbtn{display:inline-block;padding:12px 22px;background:var(--gold);color:#fff;font-size:13px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;text-decoration:none;border:1px solid var(--gold);transition:background .2s,color .2s}
.yp-showbtn:hover{background:transparent;color:var(--gold)}
.yp-videowrap{margin:0}
.yp-videowrap + .yp-videowrap{margin-top:36px}
.yp-videocap{margin:0 0 12px}
.yp-videodesc{color:var(--ink-soft);line-height:1.6;font-size:15px;margin:6px 0 0;max-width:760px}
.yp-video{width:100%;max-height:min(74vh,760px);background:#0c1420;display:block;box-shadow:0 1px 2px rgba(12,20,32,.10),0 8px 24px rgba(12,20,32,.14),0 24px 60px rgba(12,20,32,.10)}
.yp-video + .yp-video{margin-top:16px}
.yp-stage{position:relative;height:min(74vh,760px);background:var(--paper);overflow:hidden;display:flex;align-items:center;justify-content:center}
.yp-layer{position:absolute;inset:0;margin:auto;max-width:calc(100% - 24px);max-height:calc(100% - 24px);width:auto;height:auto;object-fit:contain;opacity:0;box-shadow:0 1px 2px rgba(12,20,32,.10),0 8px 24px rgba(12,20,32,.14),0 24px 60px rgba(12,20,32,.10)}
.yp-arrow{position:absolute;top:50%;transform:translateY(-50%);z-index:3;width:44px;height:44px;border-radius:50%;border:1px solid var(--line);background:var(--white);color:var(--ink);font-size:24px;line-height:1;cursor:pointer;transition:background .2s}
.yp-arrow:hover{background:var(--paper)}
.yp-prev{left:12px}.yp-next{right:12px}
.yp-bar{display:flex;align-items:center;justify-content:center;gap:14px;padding:14px 0 4px}
.yp-count{font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:var(--ink-soft)}
.yp-toggle{background:none;border:0;color:#9aa5b1;cursor:pointer;display:flex;padding:4px;transition:color .15s}
.yp-toggle[aria-pressed="true"],.yp-toggle:hover{color:var(--ink)}
.yp-thumbs{display:flex;gap:6px;overflow-x:auto;padding:8px 0 4px}
/* An author display rule beats the UA stylesheet's [hidden]{display:none},
   so the strip stays visible without this. Thumbnails are hidden by default —
   the photograph gets the space, exactly as in the portal. */
.yp-thumbs[hidden]{display:none}
.yp-thumb{flex:0 0 auto;border:0;padding:0;background:none;cursor:pointer;opacity:.5;transition:opacity .2s}
.yp-thumb:hover,.yp-thumb[aria-current="true"]{opacity:1}
.yp-thumb[aria-current="true"]{outline:1px solid var(--gold)}
.yp-thumb img{width:82px;height:54px;object-fit:cover}
.yp-about{margin-top:36px;max-width:760px}
.yp-about p{color:var(--ink-soft);line-height:1.7;font-size:16px}
.yp-specs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 32px;margin-top:22px;border-top:1px solid var(--line)}
.yp-specs>div{display:flex;justify-content:space-between;gap:16px;padding:11px 0;border-bottom:1px solid var(--line)}
.yp-specs dt{color:var(--ink-soft);text-transform:uppercase;letter-spacing:.1em;font-size:12px}
.yp-specs dd{margin:0;color:var(--ink);font-weight:600;font-size:14px;text-align:right}
@media(max-width:560px){.yp-specs{grid-template-columns:1fr}}
.yp-broker{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:28px;margin-top:40px}
.yp-contact{display:flex;flex-direction:column;gap:4px;font-size:15px}
.yp-contact a{border-bottom:1px solid var(--gold-soft)}
@media(max-width:560px){.yp-stage{height:56vh}}
${opts.ask ? ASK_CSS : ""}</style>

<script>
(function(){
  var photos = ${scriptJson(d.photos)};
  var alts = ${scriptJson(alts)};
  if(!photos.length) return;
  var A = document.getElementById('ypA'), B = document.getElementById('ypB');
  var layers = [A, B], front = 0, cur = 0, busy = false;
  var FADE = 1200, EASE = 'cubic-bezier(.25,0,.15,1)';
  var countEl = document.getElementById('ypCount');
  var thumbsEl = document.getElementById('ypThumbs');
  var toggleEl = document.getElementById('ypToggle');

  function label(){ countEl.textContent = (cur+1) + ' / ' + photos.length; }
  function marks(){
    var ts = thumbsEl.querySelectorAll('.yp-thumb');
    for(var i=0;i<ts.length;i++) ts[i].setAttribute('aria-current', i===cur ? 'true':'false');
  }
  function preload(i){
    [i-1, i+1].forEach(function(n){
      var k = (n + photos.length) % photos.length;
      var im = new Image(); im.decoding='async'; im.src = photos[k];
    });
  }

  // Crossfade: the incoming photo fades in ON TOP of the outgoing one, which is
  // held fully opaque underneath for the whole fade — so the paper background is
  // never exposed mid-transition (that bleed-through is what reads as a flash).
  // Only once the new photo is solid does the old one clear.
  function show(i, instant){
    if(busy || i===cur) return;
    i = (i + photos.length) % photos.length;
    var back = layers[1-front], fore = layers[front];
    busy = true;
    back.src = photos[i];
    back.alt = alts[i] || '';
    var go = function(){
      back.style.zIndex = 2; fore.style.zIndex = 1;
      // A true cross-dissolve: both photos move together across the same window.
      // Holding the old one opaque (as the portal does) only reads correctly when
      // consecutive shots are the same shape — follow a wide shot with a tall one
      // and the wide one's wings sit either side of the new photo for the whole
      // fade, then wink out. Fading both at once dissolves those wings away with
      // the rest of the frame. Safe here because decode() has already run, so
      // there's no paint gap to expose the paper underneath.
      back.style.transition = instant ? 'none' : 'opacity ' + FADE + 'ms ' + EASE;
      fore.style.transition = instant ? 'none' : 'opacity ' + FADE + 'ms ' + EASE;
      back.style.opacity = 1;
      fore.style.opacity = 0;
      setTimeout(function(){
        fore.alt = '';
        front = 1 - front; cur = i; busy = false;
        label(); marks(); preload(i);
      }, instant ? 0 : FADE);
    };
    if(back.decode){ back.decode().then(go).catch(go); } else { back.onload = go; }
  }

  A.src = photos[0]; A.style.zIndex = 2; A.style.opacity = 1;
  label(); preload(0);

  document.getElementById('ypPrev').onclick = function(){ show(cur-1); };
  document.getElementById('ypNext').onclick = function(){ show(cur+1); };
  document.addEventListener('keydown', function(e){
    if(e.key==='ArrowRight') show(cur+1);
    else if(e.key==='ArrowLeft') show(cur-1);
  });
  toggleEl.onclick = function(){
    var open = thumbsEl.hasAttribute('hidden');
    if(open){ thumbsEl.removeAttribute('hidden'); } else { thumbsEl.setAttribute('hidden',''); }
    toggleEl.setAttribute('aria-pressed', open ? 'true':'false');
    if(open) marks();
  };
  thumbsEl.addEventListener('click', function(e){
    var b = e.target.closest('.yp-thumb'); if(!b) return;
    show(parseInt(b.getAttribute('data-i'),10));
  });
  var sx = null;
  var stage = document.getElementById('ypStage');
  stage.addEventListener('touchstart', function(e){ sx = e.touches[0].clientX; }, {passive:true});
  stage.addEventListener('touchend', function(e){
    if(sx===null) return;
    var d = sx - e.changedTouches[0].clientX;
    if(Math.abs(d) > 50) show(cur + (d>0 ? 1 : -1));
    sx = null;
  }, {passive:true});
})();
</script>
${opts.ask ? askScript({ page: d.sitePage, slug: d.slug }) : ""}${foot()}`;
}

/**
 * The Boats index (yacht-photos.html) — the front door that links to every
 * brokerage page. Generated from the site_pages taxonomy so a new brokerage
 * appears automatically instead of needing a hand-edited HTML file. This is the
 * piece that had kept the site frozen at ~85 brokerages for 18 months.
 */
export function boatsIndexPage(pages: { label: string; filename: string }[]): string {
  const title = "Boats We’ve Shot, Brokerage by Brokerage | YachtPics";
  const description =
    "Browse listing slideshows by brokerage — Fraser Yachts, Denison, HMY, " +
    "Northrop & Johnson, MarineMax, Hinckley, Galati and more. Over four " +
    "thousand boats photographed by YachtPics since 2000.";

  const list = pages
    .map((p) => `<li><a href="${p.filename}.html">${esc(p.label)}</a></li>`)
    .join("");

  return `${head({ title, description, canonical: `${SITE}/yacht-photos.html`, depth: 0 })}
${nav(0)}
<main>
  <div class="page-hero">
    <div class="wrap">
      <p class="kicker">Boats</p>
      <h1>Boats we&rsquo;ve shot, brokerage by brokerage</h1>
      <p>Over four thousand boats photographed to date. Pick a brokerage to see its slideshows.</p>
    </div>
  </div>
  <section>
    <div class="wrap">
      <ul class="client-cols">
        ${list}
      </ul>
      <p style="margin-top:44px"><a class="btn dark" href="contact.html">Join Them &mdash; Book a Shoot</a></p>
    </div>
  </section>
</main>
${foot()}`;
}

export type BrokeragePageData = {
  sitePage: string;
  brokerageName: string;
  /** Portal-published boats, newest first. */
  boats: { label: string; slug: string }[];
  /** Existing Juicebox galleries — these stay forever. */
  archive: { label: string; href: string }[];
};

/** A brokerage page: new portal boats up top, the Juicebox archive below. */
export function brokeragePage(d: BrokeragePageData): string {
  const total = d.boats.length + d.archive.length;
  const title = `Yacht Photography for ${d.brokerageName} | YachtPics`;
  const description = `Listing photography slideshows produced by YachtPics for ${d.brokerageName} — ${total} yacht shoots delivered.`;

  // A real intro paragraph so the page carries indexable text, not just a list
  // of links (which reads as thin content and gets "Crawled – not indexed").
  const introText =
    `YachtPics produces professional listing photography for ${d.brokerageName}` +
    (total ? `, with ${total} yacht photo shoot${total === 1 ? "" : "s"} delivered to date` : "") +
    `. Each gallery below is a full shoot for one vessel, photographed to the standard the yacht ` +
    `brokerage market expects. Browse ${d.brokerageName}'s boats below, or get in touch to book a shoot.` +
    (BROKERAGE_NOTE[d.sitePage] ? ` ${BROKERAGE_NOTE[d.sitePage]}` : "");

  const newList = d.boats.length
    ? `<ul class="client-cols">
${d.boats.map((b) => `        <li><a href="${d.sitePage}/${b.slug}/index.html">${esc(b.label)}</a></li>`).join("\n")}
      </ul>`
    : "";

  const archiveList = d.archive.length
    ? `<ul class="client-cols">
${d.archive.map((a) => `        <li><a href="${a.href}">${esc(a.label)}</a></li>`).join("\n")}
      </ul>`
    : "";

  // Only show section headings once both halves exist — a brokerage with no
  // published boats yet should look exactly like it does today.
  const heads = d.boats.length > 0 && d.archive.length > 0;

  return `${head({ title, description, canonical: `${SITE}/${d.sitePage}.html`, depth: 0 })}
${nav(0)}
<main>
  <div class="page-hero">
    <div class="wrap">
      <p class="kicker">Boats</p>
      <h1>${esc(d.brokerageName)}</h1>
      <p>${total} listing shoot${total === 1 ? "" : "s"} delivered by YachtPics. Select a yacht to view its slideshow.</p>
    </div>
  </div>
  <section>
    <div class="wrap">
      <p style="max-width:760px;color:var(--ink-soft);line-height:1.7;margin-bottom:36px">${esc(introText)}</p>
      ${heads ? `<h2 style="font-size:26px;margin-bottom:18px">Recent shoots</h2>` : ""}
      ${newList}
      ${heads ? `<h2 style="font-size:26px;margin:56px 0 18px">Archive</h2>` : ""}
      ${archiveList}
      <p style="margin-top:44px"><a href="yacht-photos.html" style="border-bottom:1px solid var(--gold)">&larr; All boats</a> &nbsp;&middot;&nbsp; <a href="contact.html" style="border-bottom:1px solid var(--gold)">Book a shoot</a></p>
    </div>
  </section>
</main>
${foot()}`;
}
