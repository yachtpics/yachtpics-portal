"use client";

import type { LoadedListing } from "./useBrokerListing";

/** Every email sent with Send to Client, and whether it was opened. */
export default function SentHistoryList({ m, emptyHint }: { m: LoadedListing; /** Where to find the button, when nothing has been sent. */ emptyHint: string }) {
  const { clientSends, viewTimestamps, TRACKED_SINCE } = m;
  return clientSends.length === 0 ? (
    <div className="px-6 py-10 text-center">
      <p className="text-ink-400 text-sm">No emails sent yet.</p>
      <p className="text-ink-300 text-xs mt-1">{emptyHint}</p>
    </div>
  ) : (
    <ul className="divide-y divide-hairline">
      {clientSends.map((send) => {
        const sentAt = new Date(send.sent_at);
        const viewsSince = viewTimestamps.filter(t => t >= sentAt);
        const lastViewed = viewsSince.length > 0 ? viewsSince[0] : null;
        return (
          <li key={send.id} className="px-6 py-4 flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink-900 truncate">
                {send.client_name ? <>{send.client_name} <span className="text-ink-400 font-normal">· {send.client_email}</span></> : send.client_email}
              </p>
              {send.message && (
                <p className="text-xs text-ink-400 mt-0.5 line-clamp-1 italic">&ldquo;{send.message}&rdquo;</p>
              )}
              <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                {send.included_slideshow && (
                  <span className="text-[10px] font-medium bg-accent-500/10 text-accent-700 px-2 py-0.5 rounded-full">Slideshow</span>
                )}
                {send.document_count > 0 && (
                  <span className="text-[10px] font-medium bg-ink-100 text-ink-500 px-2 py-0.5 rounded-full">
                    {send.document_count} doc{send.document_count !== 1 ? "s" : ""}
                  </span>
                )}
              </div>
              {send.bounced_at ? (
                <div className="mt-2 flex items-center gap-2 flex-wrap" title={send.bounce_reason || "It couldn't be delivered."}>
                  <span className="text-[10px] font-medium bg-danger-50 text-danger-700 px-2 py-0.5 rounded-full">Didn&rsquo;t deliver</span>
                  <span className="text-[11px] text-ink-500">{send.bounce_reason || "It couldn't be delivered."}</span>
                </div>
              ) : send.included_slideshow && (
                <div className="mt-2">
                  {(send.open_count ?? 0) > 0 ? (
                    <span className="flex items-center gap-1.5 text-[11px] text-success-600 font-medium">
                      <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                      {send.client_name ? send.client_name.split(" ")[0] : "They"} opened it {send.open_count} {send.open_count === 1 ? "time" : "times"}{send.last_opened_at ? ` · Last ${relativeTime(new Date(send.last_opened_at))}` : ""}
                    </span>
                  ) : sentAt >= TRACKED_SINCE ? (
                    <span className="text-[11px] text-ink-400">Not yet opened</span>
                  ) : lastViewed ? (
                    <span className="flex items-center gap-1.5 text-[11px] text-success-600 font-medium">
                      <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                      Gallery viewed {viewsSince.length} {viewsSince.length === 1 ? "time" : "times"} since · Last {relativeTime(lastViewed)}
                    </span>
                  ) : (
                    <span className="text-[11px] text-ink-400">Not yet opened</span>
                  )}
                </div>
              )}
            </div>
            <p className="text-xs text-ink-400 shrink-0 mt-0.5">
              {sentAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

// ─── Relative time helper ─────────────────────────────────────────────────────
export function relativeTime(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
