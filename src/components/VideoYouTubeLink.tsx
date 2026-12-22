"use client";

import { useState } from "react";

/**
 * "On YouTube · Open · Copy link" under a video, once that video has a
 * YouTube link. Renders nothing when it has none.
 */
export default function VideoYouTubeLink({ url, copyLabel = "Copy link" }: { url: string | null | undefined; /** What the copy button says. */ copyLabel?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!url) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url as string);
      setFailed(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="text-ink-700">On YouTube</span>
      <a href={url} target="_blank" rel="noopener noreferrer" className="font-medium text-accent-700 hover:text-accent-800 transition-colors duration-fast ease-quiet">
        Open
      </a>
      <button type="button" onClick={copy} className="font-medium text-accent-700 hover:text-accent-800 transition-colors duration-fast ease-quiet">
        {copied ? "Copied" : copyLabel}
      </button>
      {failed && <span className="text-danger-700 break-all">Couldn&apos;t copy. The link is {url}</span>}
    </div>
  );
}
