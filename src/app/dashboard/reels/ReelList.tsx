"use client";

import { useState } from "react";
import ShareFromPhone, { fetchVideoFile, useCanShareFromPhone } from "@/components/ShareFromPhone";

export type DeliveredReel = {
  id: string; boat: string; angle: string; caption: string; deliveredAt: string | null;
  playUrl: string | null; brokerName: string | null;
};

async function freshLinks(id: string): Promise<{ url: string; downloadUrl: string; filename: string }> {
  const res = await fetch(`/api/reel-service/jobs/${id}/url`, { cache: "no-store" });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.url) throw new Error(d?.error ?? "Couldn’t get a link to this reel.");
  return d;
}

function ReelCard({ reel }: { reel: DeliveredReel }) {
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const [caption, setCaption] = useState(reel.caption);
  const [rewriting, setRewriting] = useState(false);
  // Read after mount so the server's markup and the browser's agree. When the
  // phone can share the file, Share from my phone leads and Download steps back.
  const touch = useCanShareFromPhone();

  /** Desktop (or a phone that can't share files): a plain download. */
  async function download() {
    setErr("");
    try {
      const l = await freshLinks(reel.id);
      const a = document.createElement("a");
      a.href = l.downloadUrl;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Download failed.");
    }
  }

  /** Phone: a fresh link, then the MP4 itself for the share menu. */
  async function getFile(): Promise<File> {
    const l = await freshLinks(reel.id);
    return fetchVideoFile(l.url, l.filename);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(caption);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setErr("Couldn’t copy — select the caption and copy it by hand.");
    }
  }

  /** A fresh caption, saved on the reel — AI from the reel's photos, or the next templated one. */
  async function rewrite() {
    setErr("");
    setRewriting(true);
    try {
      const res = await fetch(`/api/reel-service/jobs/${reel.id}/caption`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "rewrite" }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || typeof d?.caption !== "string") throw new Error(d?.error ?? "Couldn’t rewrite the caption.");
      setCaption(d.caption);
      setCopied(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn’t rewrite the caption.");
    } finally {
      setRewriting(false);
    }
  }

  return (
    <li id={`reel-${reel.id}`} className="bg-white border border-hairline rounded-card shadow-elev-1 p-4 flex gap-4 flex-col sm:flex-row">
      <div className="sm:w-[200px] shrink-0 flex justify-center">
        {reel.playUrl ? (
          <video src={reel.playUrl} controls playsInline muted preload="metadata" className="rounded-sm bg-ink-950 w-full max-w-[200px]" style={{ aspectRatio: "9 / 16" }} />
        ) : (
          <div className="w-full max-w-[200px] bg-ink-100 rounded-sm flex items-center justify-center text-xs text-ink-400" style={{ aspectRatio: "9 / 16" }}>Preview unavailable</div>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-ink-900">{reel.boat}</p>
        <p className="text-xs text-ink-500 mt-0.5">
          {reel.angle}
          {reel.brokerName ? ` · ${reel.brokerName}` : ""}
          {reel.deliveredAt ? ` · ${new Date(reel.deliveredAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" })}` : ""}
        </p>
        <div className="flex gap-2 flex-wrap items-start mt-3">
          {/* The current caption, so a rewritten one is what gets copied. */}
          <ShareFromPhone getFile={getFile} caption={caption} />
          <button onClick={() => void download()}
            className={touch ? "text-sm font-medium px-4 py-2 rounded-ctl border border-hairline-strong text-ink-700" : "bg-accent-500 hover:bg-accent-400 text-ink-950 text-sm font-semibold px-4 py-2 rounded-ctl"}>
            Download
          </button>
        </div>
        {caption && (
          <div className="mt-4">
            <div className="flex items-center justify-between">
              <p className="label-caps text-ink-500">Caption</p>
              <div className="flex items-center gap-3">
                <button onClick={() => void rewrite()} disabled={rewriting}
                  title="Write a fresh caption for this reel"
                  className="text-xs font-semibold text-accent-700 hover:underline disabled:opacity-50 disabled:no-underline">
                  {rewriting ? "Writing…" : "Rewrite"}
                </button>
                <button onClick={() => void copy()} className="text-xs font-semibold text-accent-700 hover:underline">{copied ? "Copied" : "Copy"}</button>
              </div>
            </div>
            <p className="mt-1 text-sm text-ink-700 whitespace-pre-line bg-ink-50 rounded-ctl p-3 select-all">{caption}</p>
          </div>
        )}
        {err && <p className="mt-3 text-xs text-danger-700">{err}</p>}
      </div>
    </li>
  );
}

export default function ReelList({ reels }: { reels: DeliveredReel[] }) {
  if (reels.length === 0) {
    return <p className="mt-8 text-sm text-ink-500">No reels delivered yet. They&rsquo;ll appear here, newest first, as soon as they&rsquo;re ready.</p>;
  }
  return (
    <ul className="mt-6 space-y-4">
      {reels.map((r) => <ReelCard key={r.id} reel={r} />)}
    </ul>
  );
}
