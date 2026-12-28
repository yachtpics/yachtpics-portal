"use client";

import { useEffect, useState } from "react";
import { Button, Card, cx } from "@/components/ui";

/** Saved during this visit, so a page the browser kept from before the click doesn't bring the note back. */
let savedThisVisit = false;
const SEEN_KEY = "yp-new-layout-note-seen";

/** Says the layout changed, what it is for and how to go back. Who gets it: layoutChoice in src/lib/layoutV2/config.ts. */
export default function NewLayoutNote({ show, className }: { show: boolean; className?: string }) {
  const [hidden, setHidden] = useState(savedThisVisit);
  // This browser's own memory of "Got it": the fallback when the save to the
  // account doesn't go through, so the note doesn't come back on every page.
  useEffect(() => {
    try { if (window.localStorage.getItem(SEEN_KEY) === "1") setHidden(true); } catch { /* private mode: no memory */ }
  }, []);
  if (!show || hidden) return null;

  async function gotIt() {
    setHidden(true);
    try { window.localStorage.setItem(SEEN_KEY, "1"); } catch { /* private mode */ }
    // Not saved: it's gone from this page, and comes back on the next.
    const res = await fetch("/api/layout-preference", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seenNote: true }),
      keepalive: true,
    }).catch(() => null);
    if (res?.ok) savedThisVisit = true;
  }

  return (
    <Card role="note" className={cx("grid grid-cols-[1fr_auto] items-center gap-x-4 px-4 py-3 text-sm text-ink-600 sm:gap-x-6 sm:px-5", className)}>
      <p className="font-semibold text-ink-950">The Portal has a new layout</p>
      <div className="col-span-2 mt-1 space-y-1 text-[13px] leading-snug sm:col-span-1 sm:mt-0.5 sm:text-sm">
        <p>Your boats come first now. Your newest delivery is at the top with Download photos, every boat has Download photos and Send on its row, and the menu is shorter. Everything you used before is still here.</p>
        <p>Prefer the way it was? Use &quot;Switch back&quot; at the bottom of the page. It stays available through February 25.</p>
      </div>
      {/* On a phone, up beside the title: the card stays short and the boats stay in view. */}
      <Button variant="secondary" size="sm" onClick={gotIt} className="col-start-2 row-start-1 -my-1 min-h-11 sm:row-end-3 sm:my-0 sm:min-h-0">Got it</Button>
    </Card>
  );
}
