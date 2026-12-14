// Optional note on the "ready" emails (notify-broker, notify-assistant,
// notify-brokerage-admin), typed by the admin on the admin listing page —
// e.g. "This is the drone video. The full listing video follows when it's
// finished." Safe to import from client and server: no server-only imports.

/** Longest note the admin page accepts and the routes keep. */
export const READY_NOTE_MAX = 600;

/**
 * The note as the routes use it: strings only, Windows line endings made
 * plain, control characters dropped, trimmed, no more than one blank line in
 * a row, cut to READY_NOTE_MAX. Anything else gives "".
 */
export function cleanReadyNote(input: unknown): string {
  if (typeof input !== "string") return "";
  let s = input
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .replace(/\n{3,}/g, "\n\n");
  if (s.length > READY_NOTE_MAX) {
    s = s.slice(0, READY_NOTE_MAX);
    // Never leave half of a two-part character (an emoji) at the cut.
    const last = s.charCodeAt(s.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) s = s.slice(0, -1);
    s = s.trim();
  }
  return s;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The note as an email block: a quiet tan panel with a gold left rule and a
 * small-caps label, matching the dock-card box (#f8f3ea) and the gold links
 * (#84662a) these emails already use. Every character is escaped; line breaks
 * become <br> (pre-wrap keeps runs of spaces). An empty note gives "", so an
 * email without one is byte-for-byte what it was before.
 */
export function readyNoteHtml(note: string): string {
  const text = cleanReadyNote(note);
  if (!text) return "";
  const body = escapeHtml(text).replace(/\n/g, "<br>");
  return `<div style="margin:0 0 32px;padding:16px 20px;background:#f8f3ea;border-left:3px solid #c39e4e;border-radius:0 8px 8px 0;"><p style="margin:0 0 6px;font-size:11px;font-weight:600;letter-spacing:1.2px;color:#84662a;">A NOTE FROM YACHTPICS</p><p style="margin:0;font-size:15px;color:#4a3d17;line-height:1.6;white-space:pre-wrap;">${body}</p></div>`;
}
