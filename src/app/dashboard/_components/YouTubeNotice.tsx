"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, cx } from "@/components/ui";
import { YOUTUBE_CONNECT_HREF, YOUTUBE_HELP_ID } from "@/lib/publish/release";

const SEEN_KEY = "yp-youtube-notice-closed";

/**
 * My Listings: publishing to YouTube is open to every broker. Who gets it, and
 * until when: youtubeNoticeLastDay (src/lib/publish/release.ts), asked on the
 * server. Closing it is remembered in this browser only.
 */
export default function YouTubeNotice({ lastDay, className }: { lastDay: string | null; className?: string }) {
  // Hidden until we know whether it was closed, so it never flashes.
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let closed = false;
    try { closed = window.localStorage.getItem(SEEN_KEY) === "1"; } catch { /* private mode: no memory */ }
    setVisible(!closed);
  }, []);
  if (!lastDay || !visible) return null;

  function close() {
    setVisible(false);
    try { window.localStorage.setItem(SEEN_KEY, "1"); } catch { /* private mode */ }
  }

  const link = "inline-flex min-h-11 sm:min-h-0 items-center font-medium text-accent-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded-sm";
  return (
    <Card role="note" className={cx("flex items-start gap-x-4 px-4 py-3 text-sm text-ink-600 sm:px-5", className)}>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink-950">New: publish to YouTube from the Portal</p>
        <p className="mt-0.5 text-[13px] leading-snug sm:text-sm">
          Send a listing video, or a film made from her photos, straight to your YouTube channel. Open to every broker through {lastDay}, then included with every Portal plan.
        </p>
        <div className="mt-1 flex flex-wrap gap-x-5">
          <Link href={YOUTUBE_CONNECT_HREF} className={link}>Connect your channel</Link>
          <Link href={`/dashboard/help#${YOUTUBE_HELP_ID}`} className={link}>How it works</Link>
        </div>
      </div>
      <button type="button" onClick={close} aria-label="Close this notice"
        className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-ctl text-lg leading-none text-ink-400 hover:text-ink-700 transition-colors duration-fast sm:h-8 sm:w-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
        &times;
      </button>
    </Card>
  );
}
