"use client";

import { createPortal } from "react-dom";
import { SEND_TO_CLIENT_MAX, parseRecipientEmails } from "@/lib/sendToClient";
import type { LoadedListing } from "./useBrokerListing";

/** Send to Client: one row per client, a note, and what to include. Same box in both layouts. */
export default function SendToClientModal({ m }: { m: LoadedListing }) {
  const {
    listing, mounted, documents, videos, sendModal, setSendModal, sendRecipients, setSendRecipients, setRecipientField, splitRecipientRow,
    sendRecipientCount, sendMessage, setSendMessage, sendSlideshow, setSendSlideshow, sendDocIds, setSendDocIds,
    sendVideoIds, setSendVideoIds, sending, sendSuccess, sendSuccessText, sendError, setSendError, sendToClient,
  } = m;
  if (!sendModal || !mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-hairline shrink-0">
          <div>
            <h2 className="text-base font-bold text-ink-900">Send to Client</h2>
            <p className="text-xs text-ink-400 mt-0.5">{listing.vessel_name ?? "This listing"}</p>
          </div>
          <button onClick={() => { setSendModal(false); setSendError(""); }} aria-label="Close" className="text-ink-400 hover:text-ink-600 text-xl leading-none transition-colors">✕</button>
        </div>

        <div className="overflow-y-auto flex-1 px-6 py-5 space-y-5">
          {/* Clients — one row each, so opens show up as "Mark opened it", not "someone" */}
          <div>
            <div className="hidden sm:grid sm:grid-cols-2 sm:gap-2 mb-1.5 pr-8">
              <span className="block text-xs font-semibold text-ink-600">Client Name <span className="text-ink-400 font-normal">(optional)</span></span>
              <span className="block text-xs font-semibold text-ink-600">Client Email <span className="text-danger-500">*</span></span>
            </div>
            <div className="space-y-3 sm:space-y-2">
              {sendRecipients.map((r, i) => (
                <div key={i} className="flex items-start gap-2">
                  <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label htmlFor={`send-name-${i}`} className="sm:sr-only block text-xs font-semibold text-ink-600 mb-1.5">Client Name <span className="text-ink-400 font-normal">(optional)</span></label>
                      <input
                        id={`send-name-${i}`}
                        type="text"
                        value={r.name}
                        onChange={(e) => setRecipientField(i, "name", e.target.value)}
                        placeholder="Mark Johnson"
                        autoComplete="off"
                        className="w-full bg-white border border-hairline-strong text-ink-900 placeholder-ink-300 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:border-accent-500 transition-colors"
                      />
                    </div>
                    <div>
                      <label htmlFor={`send-email-${i}`} className="sm:sr-only block text-xs font-semibold text-ink-600 mb-1.5">Client Email <span className="text-danger-500">*</span></label>
                      <input
                        id={`send-email-${i}`}
                        type="text"
                        inputMode="email"
                        autoCapitalize="none"
                        autoCorrect="off"
                        value={r.email}
                        onChange={(e) => setRecipientField(i, "email", e.target.value)}
                        onPaste={(e) => {
                          const text = e.clipboardData.getData("text");
                          if (parseRecipientEmails(text).length > 1) {
                            e.preventDefault();
                            splitRecipientRow(i, text);
                          }
                        }}
                        onBlur={(e) => { splitRecipientRow(i, e.target.value); }}
                        placeholder="client@example.com"
                        className="w-full bg-white border border-hairline-strong text-ink-900 placeholder-ink-300 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:border-accent-500 transition-colors"
                      />
                    </div>
                  </div>
                  {i > 0 ? (
                    <button
                      type="button"
                      onClick={() => setSendRecipients((prev) => prev.filter((_, j) => j !== i))}
                      aria-label={`Remove client ${i + 1}`}
                      className="shrink-0 w-6 h-10 mt-0 flex items-center justify-center text-ink-300 hover:text-ink-600 text-sm leading-none transition-colors"
                    >
                      ✕
                    </button>
                  ) : (
                    <span className="shrink-0 w-6" aria-hidden="true" />
                  )}
                </div>
              ))}
            </div>
            {sendRecipients.length < SEND_TO_CLIENT_MAX && (
              <button
                type="button"
                onClick={() => setSendRecipients((prev) => prev.concat([{ name: "", email: "" }]).slice(0, SEND_TO_CLIENT_MAX))}
                className="mt-2 text-xs font-medium text-ink-500 hover:text-ink-800 transition-colors"
              >
                + Add another client
              </button>
            )}
            <p className="text-[11px] text-ink-400 mt-1.5">Each client gets their own email and their own link, so you&rsquo;ll see who opened it. They don&rsquo;t see each other.</p>
          </div>

          {/* Personal message */}
          <div>
            <label className="block text-xs font-semibold text-ink-600 mb-1.5">Personal Message <span className="text-ink-400 font-normal">(optional)</span></label>
            <textarea
              value={sendMessage}
              onChange={(e) => setSendMessage(e.target.value)}
              placeholder="Add a personal note to your client…"
              rows={3}
              className="w-full bg-white border border-hairline-strong text-ink-900 placeholder-ink-300 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:border-accent-500 transition-colors resize-none"
            />
          </div>

          {/* What to include */}
          <div>
            <label className="block text-xs font-semibold text-ink-600 mb-2">Include in Email</label>
            <div className="space-y-2">
              {/* Slideshow */}
              <label className={`flex items-center gap-3 p-3 rounded-lg border transition-colors cursor-pointer ${
                !listing.slideshow_published ? "opacity-40 cursor-not-allowed" : sendSlideshow ? "border-accent-500 bg-accent-500/5" : "border-hairline-strong hover:border-ink-300"
              }`}>
                <input
                  type="checkbox"
                  checked={sendSlideshow}
                  disabled={!listing.slideshow_published}
                  onChange={(e) => setSendSlideshow(e.target.checked)}
                  className="accent-accent-600 w-4 h-4 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink-800">Photo Slideshow</p>
                  <p className="text-xs text-ink-400">{listing.slideshow_published ? "Published · clients can view online" : "Not published yet"}</p>
                </div>
              </label>

              {/* Documents */}
              {documents.length === 0 ? (
                <div className="flex items-center gap-3 p-3 rounded-lg border border-hairline-strong opacity-40">
                  <input type="checkbox" disabled className="w-4 h-4 shrink-0" />
                  <p className="text-sm text-ink-500">No documents uploaded yet</p>
                </div>
              ) : (
                documents.map(doc => (
                  <label key={doc.id} className={`flex items-center gap-3 p-3 rounded-lg border transition-colors cursor-pointer ${
                    sendDocIds.has(doc.id) ? "border-accent-500 bg-accent-500/5" : "border-hairline-strong hover:border-ink-300"
                  }`}>
                    <input
                      type="checkbox"
                      checked={sendDocIds.has(doc.id)}
                      onChange={(e) => {
                        setSendDocIds(prev => {
                          const next = new Set(Array.from(prev));
                          e.target.checked ? next.add(doc.id) : next.delete(doc.id);
                          return next;
                        });
                      }}
                      className="accent-accent-600 w-4 h-4 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink-800 truncate">{doc.filename ?? "document.pdf"}</p>
                      <p className="text-xs text-ink-400">PDF document</p>
                    </div>
                  </label>
                ))
              )}

              {/* Videos — sent as their own links, separate from the slideshow */}
              {videos.map(video => (
                <label key={video.id} className={`flex items-center gap-3 p-3 rounded-lg border transition-colors cursor-pointer ${
                  sendVideoIds.has(video.id) ? "border-accent-500 bg-accent-500/5" : "border-hairline-strong hover:border-ink-300"
                }`}>
                  <input
                    type="checkbox"
                    checked={sendVideoIds.has(video.id)}
                    onChange={(e) => {
                      setSendVideoIds(prev => {
                        const next = new Set(Array.from(prev));
                        e.target.checked ? next.add(video.id) : next.delete(video.id);
                        return next;
                      });
                    }}
                    className="accent-accent-600 w-4 h-4 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink-800 truncate">{video.filename ?? "video.mp4"}</p>
                    <p className="text-xs text-ink-400">Video · sent as a direct link{!video.in_slideshow ? " · hidden from slideshow" : ""}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-hairline shrink-0">
          {sendSuccess ? (
            <div className="flex items-center justify-center gap-2 py-2.5 text-success-600 font-semibold text-sm">
              <span>✓</span> {sendSuccessText || "Email sent successfully"}
            </div>
          ) : (
            <button
              onClick={sendToClient}
              disabled={sending || sendRecipientCount === 0 || (!sendSlideshow && sendDocIds.size === 0 && sendVideoIds.size === 0)}
              className="w-full bg-ink-950 hover:bg-ink-800 disabled:opacity-50 text-white text-sm font-semibold py-3 rounded-lg transition-colors"
            >
              {sending ? "Sending…" : sendRecipientCount > 1 ? `Send ${sendRecipientCount} Emails` : "Send Email"}
            </button>
          )}
          {sendError && !sendSuccess && (
            <p role="alert" className="mt-3 text-sm text-danger-600 bg-danger-50 border border-danger-200 rounded-ctl px-4 py-3">{sendError}</p>
          )}
          {!sendSlideshow && sendDocIds.size === 0 && sendVideoIds.size === 0 && !sendSuccess && (
            <p className="text-xs text-center text-ink-400 mt-2">Select at least one item to include</p>
          )}
        </div>
      </div>
    </div>,
    window.document.body
  );
}
