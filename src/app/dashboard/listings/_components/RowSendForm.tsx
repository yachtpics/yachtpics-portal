"use client";

import { cx } from "@/components/ui";
import type { ListingRowState } from "./useListingRow";

/**
 * The short Send form under a boat's row, or its "Sent!" line. `v2`: the new
 * layout, where the page's one gold button is a download, so Send is ink and
 * the button and fields are finger-sized on a phone.
 */
export default function RowSendForm({ row, includesSlideshow, v2 = false }: { row: ListingRowState; includesSlideshow: boolean; v2?: boolean }) {
  const { sendDone, sendDoneText, handleSend, sendEmail, setSendEmail, sendMessage, setSendMessage, sendError, sending } = row;
  return sendDone ? (
    <div className="flex items-center gap-2 text-success-700 text-sm font-medium py-1">
      <svg className="w-4 h-4" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" /></svg>
      {sendDoneText}
    </div>
  ) : (
    <form onSubmit={handleSend}>
      <p className="text-xs font-semibold text-ink-700 mb-3">
        Send to client
        {includesSlideshow && (
          <span className="ml-1.5 text-accent-700 font-normal">· includes slideshow</span>
        )}
      </p>
      <input
        type="text"
        inputMode="email"
        autoCapitalize="none"
        autoCorrect="off"
        autoComplete="off"
        aria-label="Client email addresses"
        placeholder="client@email.com, another@email.com"
        value={sendEmail}
        onChange={(e) => setSendEmail(e.target.value)}
        className="w-full border border-hairline-strong rounded-ctl px-3 py-2 text-sm text-ink-900 placeholder-ink-400 focus:outline-none focus:ring-2 focus:ring-accent-500"
      />
      <p className="text-[11px] text-ink-400 mt-1 mb-2">Separate several with commas. Each gets their own email.</p>
      <textarea
        placeholder="Add a note (optional)"
        value={sendMessage}
        onChange={(e) => setSendMessage(e.target.value)}
        rows={2}
        className="w-full border border-hairline-strong rounded-ctl px-3 py-2 text-sm text-ink-900 placeholder-ink-400 focus:outline-none focus:ring-2 focus:ring-accent-500 mb-2 resize-none"
      />
      {sendError && (
        <p className="text-xs text-danger-600 mb-2">{sendError}</p>
      )}
      <button
        type="submit"
        disabled={sending || !sendEmail.trim()}
        className={cx("w-full", v2 ? "bg-ink-950 hover:bg-ink-800" : "bg-accent-500 hover:bg-accent-400", "disabled:opacity-40", v2 ? "text-white" : "text-ink-950", "text-sm font-semibold py-2 rounded-ctl transition-colors duration-fast ease-quiet")}
      >
        {sending ? "Sending…" : "Send"}
      </button>
    </form>
  );
}
