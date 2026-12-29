"use client";

/**
 * The spec sheet's on-screen controls (never printed). "Back to the listing"
 * is here because the sheet opens in a new tab in a browser, but in the
 * installed app (and on a phone's home-screen app) it takes over the only
 * window, with no browser Back button to get out.
 */
export default function PrintButton({ backHref }: { backHref: string }) {
  return (
    <div className="print:hidden fixed bottom-5 right-5 z-50 flex gap-2">
      <a
        href={backHref}
        className="bg-white hover:bg-ink-50 text-ink-900 text-sm font-semibold px-5 py-3 rounded-ctl shadow-elev-2 border border-ink-200 transition-colors"
      >
        ← Back to the listing
      </a>
      <button
        onClick={() => window.print()}
        className="bg-accent-500 hover:bg-accent-400 text-ink-950 text-sm font-semibold px-5 py-3 rounded-ctl shadow-elev-2 transition-colors"
      >
        ⬇ Print / Save as PDF
      </button>
    </div>
  );
}
