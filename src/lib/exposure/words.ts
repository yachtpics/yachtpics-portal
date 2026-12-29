/** What "has anyone seen her?" is made of, and how it is said. Pure; safe in the browser. */

export const EXPOSURE_DAYS = 30;

export type BoatExposure = {
  /** Views in the last 30 days, by where she was seen. A visitor who opens two of these counts in both. */
  views: {
    /** Her slideshow, from the broker's own links. */
    slideshow: number;
    /** Her slideshow, from a link YachtPics shared (yachtpics.com, our social posts, dock cards). */
    yachtPicsLink: number;
    /** Her page on yachtpics.com. null = not counted there (yet). */
    website: number | null;
    /** Clicks on her in the brokers' weekly email. */
    digest: number;
    total: number;
  };
  /** Different visitors to her slideshow in the last 30 days. The other places keep nothing that could tell. */
  slideshowVisitors: number;
  inquiries30: number;
  inquiriesAll: number;
  /** Eastern day of her last view, YYYY-MM-DD. null = never. */
  lastViewOn: string | null;
  /** Is there anything a buyer could look at (and that we count)? */
  onShow: boolean;
};

const times = (n: number) => (n === 1 ? "once" : `${n.toLocaleString("en-US")} times`);
const inquiries = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "inquiry" : "inquiries"}`;

/** "Seen 214 times in 30 days · 2 inquiries". null = say nothing about this boat. */
export function seenLine(e: BoatExposure | null | undefined): string | null {
  if (!e || !e.onShow) return null;
  const seen = e.views.total > 0
    ? `Seen ${times(e.views.total)} in ${EXPOSURE_DAYS} days`
    : e.lastViewOn || e.inquiriesAll > 0 ? `Not seen in the last ${EXPOSURE_DAYS} days` : "Not seen yet";
  return e.inquiries30 > 0 ? `${seen} · ${inquiries(e.inquiries30)}` : seen;
}

/** The places she was seen, most views first. */
export function seenWhere(e: BoatExposure): { label: string; views: number }[] {
  return [
    { label: "Your slideshow links", views: e.views.slideshow },
    { label: "Links YachtPics shared", views: e.views.yachtPicsLink },
    { label: "Her page on yachtpics.com", views: e.views.website ?? 0 },
    { label: "Weekly email to brokers", views: e.views.digest },
  ].filter((r) => r.views > 0).sort((a, b) => b.views - a.views);
}
