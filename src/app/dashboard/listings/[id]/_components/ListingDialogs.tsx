"use client";

import { createPortal } from "react-dom";
import ContentRightsModal from "@/components/ContentRightsModal";
import DownloadLicenseModal from "@/components/DownloadLicenseModal";
import ConfirmDeleteDialog from "@/components/ConfirmDeleteDialog";
import { DeletePhotosDialogs } from "@/components/listing-photos";
import SendToClientModal from "./SendToClientModal";
import type { LoadedListing } from "./useBrokerListing";

/** Every box that opens over the listing page. The same ones in both layouts. */
export default function ListingDialogs({ m }: { m: LoadedListing }) {
  const {
    mounted, photos, photoActions, pdfViewer, setPdfViewer, downloadDocument, pendingVideoDelete, setPendingVideoDelete, deletingVideoIds,
    deleteVideo, pendingDocDelete, setPendingDocDelete, deleteDocument, showRightsModal, handleRightsAccept, handleRightsCancel,
    showDownloadLicense, handleDownloadLicenseAccept, handleDownloadLicenseCancel,
  } = m;
  return (
    <>
      <SendToClientModal m={m} />

      {pdfViewer && mounted && createPortal(
        <div className="fixed inset-0 z-50 bg-black/80 flex flex-col">
          <div className="flex items-center justify-between bg-ink-950 px-4 py-3 shrink-0">
            <p className="text-white text-sm font-medium truncate max-w-xs">{pdfViewer.filename ?? "Document"}</p>
            <div className="flex items-center gap-3">
              <button
                onClick={() => downloadDocument(pdfViewer.storagePath, pdfViewer.filename)}
                className="text-accent-700 hover:text-accent-700 text-sm font-medium transition-colors"
              >
                Download
              </button>
              <button
                onClick={() => setPdfViewer(null)}
                className="text-ink-400 hover:text-white text-sm font-medium transition-colors ml-2"
              >
                ✕ Close
              </button>
            </div>
          </div>
          <iframe
            src={pdfViewer.url}
            className="flex-1 w-full border-0"
            title={pdfViewer.filename ?? "Document"}
          />
        </div>,
        window.document.body
      )}

      {/* Deleting media is permanent — the file leaves storage entirely. Each
          of these names what's going and says so, rather than a bare
          "Are you sure?" that people learn to click straight through. */}
      <ConfirmDeleteDialog
        open={pendingVideoDelete !== null}
        title="Delete this video?"
        body={
          <>
            <span className="font-medium text-ink-700 break-all">{pendingVideoDelete?.name}</span> will be
            permanently removed from this listing. This can&apos;t be undone, and anyone you&apos;ve already
            sent a video link to will no longer be able to download it.
          </>
        }
        confirmLabel="Delete video"
        busy={pendingVideoDelete ? deletingVideoIds.has(pendingVideoDelete.id) : false}
        onCancel={() => setPendingVideoDelete(null)}
        onConfirm={() => {
          if (!pendingVideoDelete) return;
          const target = pendingVideoDelete;
          setPendingVideoDelete(null);
          deleteVideo(target.id, target.storagePath);
        }}
      />

      <ConfirmDeleteDialog
        open={pendingDocDelete !== null}
        title="Delete this document?"
        body={
          <>
            <span className="font-medium text-ink-700 break-all">{pendingDocDelete?.name}</span> will be
            permanently removed from this listing. This can&apos;t be undone.
          </>
        }
        confirmLabel="Delete document"
        onCancel={() => setPendingDocDelete(null)}
        onConfirm={() => {
          if (!pendingDocDelete) return;
          const target = pendingDocDelete;
          setPendingDocDelete(null);
          deleteDocument(target.id, target.storagePath);
        }}
      />

      <DeletePhotosDialogs variant="broker" actions={photoActions} photoCount={photos.length} />

      {showRightsModal && (
        <ContentRightsModal
          onAccept={handleRightsAccept}
          onCancel={handleRightsCancel}
        />
      )}
      {showDownloadLicense && (
        <DownloadLicenseModal
          onAccept={handleDownloadLicenseAccept}
          onCancel={handleDownloadLicenseCancel}
        />
      )}
    </>
  );
}
