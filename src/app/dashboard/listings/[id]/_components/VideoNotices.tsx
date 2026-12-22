"use client";

import VideoCodecNotice from "@/components/VideoCodecNotice";
import type { LoadedListing } from "./useBrokerListing";

/** Upload progress and anything that went wrong with this listing's videos. */
export default function VideoNotices({ m, floating = false }: { m: LoadedListing; /** The layout shows a failed download / delete itself, wherever the person is. */ floating?: boolean }) {
  const {
    uploadingVideo, videoUploadProgress, videoDeleteError, setVideoDeleteError, videoCodecNotices, setVideoCodecNotices,
    videoUploadError, setVideoUploadError, videoOrderError, setVideoOrderError,
  } = m;
  return (
    <>
      {uploadingVideo && (
        <div className="mb-4">
          <div className="bg-ink-100 rounded-full h-2">
            <div className="bg-accent-500 h-2 rounded-full transition-all" style={{ width: `${videoUploadProgress}%` }} />
          </div>
          <p className="text-xs text-ink-400 mt-1">Uploading large files may take a moment…</p>
        </div>
      )}

      {videoDeleteError && !floating && (
        <div className="mb-4 bg-danger-50 border border-danger-200 text-danger-700 text-sm px-4 py-3 rounded-ctl flex items-start justify-between gap-3">
          <span>{videoDeleteError}</span>
          <button onClick={() => setVideoDeleteError(null)} className="shrink-0 font-bold text-danger-600 hover:text-danger-700" aria-label="Dismiss">×</button>
        </div>
      )}

      <VideoCodecNotice items={videoCodecNotices} onDismiss={(key) => setVideoCodecNotices(prev => prev.filter(n => n.key !== key))} />

      {videoUploadError && (
        <div className="mb-4 bg-danger-50 border border-danger-200 text-danger-700 text-sm px-4 py-3 rounded-ctl flex items-start justify-between gap-3">
          <span className="whitespace-pre-line">{videoUploadError}</span>
          <button onClick={() => setVideoUploadError(null)} className="shrink-0 font-bold text-danger-600 hover:text-danger-700" aria-label="Dismiss">×</button>
        </div>
      )}

      {videoOrderError && (
        <div className="mb-4 bg-danger-50 border border-danger-200 text-danger-700 text-sm px-4 py-3 rounded-ctl flex items-start justify-between gap-3">
          <span>{videoOrderError}</span>
          <button onClick={() => setVideoOrderError(null)} className="shrink-0 font-bold text-danger-600 hover:text-danger-700" aria-label="Dismiss">×</button>
        </div>
      )}
    </>
  );
}
