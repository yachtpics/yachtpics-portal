"use client";

import { useEffect, useRef, useState } from "react";

type Phase = "idle" | "recording" | "done";

/** First format this browser can record, best first. */
function pickFormat(): { mime: string; ext: string } {
  const options = [
    { mime: "video/mp4;codecs=avc1", ext: "mp4" },
    { mime: "video/webm;codecs=vp9", ext: "webm" },
    { mime: "video/webm;codecs=vp8", ext: "webm" },
    { mime: "video/webm", ext: "webm" },
  ];
  for (let i = 0; i < options.length; i++) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(options[i].mime)) return options[i];
  }
  return { mime: "", ext: "webm" };
}

export default function ScreenRecorder() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<{ url: string; name: string; mb: string } | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);

  // The clock reads the time each tick, so it stays right while this tab is in the background.
  useEffect(() => {
    if (phase !== "recording") return;
    const t = window.setInterval(() => setSeconds(Math.floor((Date.now() - startedAt.current) / 1000)), 500);
    return () => window.clearInterval(t);
  }, [phase]);

  useEffect(() => () => { if (stream.current) stream.current.getTracks().forEach((t) => t.stop()); }, []);

  async function start() {
    setError(null);
    if (file) { URL.revokeObjectURL(file.url); setFile(null); }
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
      stream.current = s;
      const format = pickFormat();
      const r = new MediaRecorder(s, format.mime ? { mimeType: format.mime, videoBitsPerSecond: 6_000_000 } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.current.push(e.data); };
      r.onstop = () => {
        s.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks.current, { type: format.mime ? format.mime.split(";")[0] : "video/webm" });
        const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
        setFile({ url: URL.createObjectURL(blob), name: `yachtpics-portal-screen-${stamp}.${format.ext}`, mb: (blob.size / 1048576).toFixed(1) });
        setPhase("done");
      };
      // "Stop sharing" in the browser's own bar ends the recording too.
      s.getVideoTracks()[0].addEventListener("ended", () => { if (r.state !== "inactive") r.stop(); });
      r.start(1000);
      recorder.current = r;
      startedAt.current = Date.now();
      setSeconds(0);
      setPhase("recording");
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      setError(name === "NotAllowedError" ? "Nothing was chosen to record. Press Start and pick a window." : "This browser couldn't start a recording. Try Edge or Chrome on a computer.");
    }
  }

  function stop() {
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
  }

  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <div className="rounded-card border border-hairline bg-white p-5 space-y-4">
      <ol className="list-decimal pl-5 text-sm text-ink-700 space-y-1.5">
        <li>Keep this page in its own browser window, apart from the window you want to record.</li>
        <li>Press <strong>Start recording</strong>. In the box that opens, choose <strong>Window</strong>, pick the other browser window, and press <strong>Share</strong>.</li>
        <li>Do what you want filmed in that window. Its address bar is recorded too.</li>
        <li>Come back here and press <strong>Stop</strong>, then <strong>Save the video</strong>.</li>
      </ol>

      {phase !== "recording" && (
        <button type="button" onClick={start} className="rounded-ctl bg-ink-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-ink-800">
          {phase === "done" ? "Record again" : "Start recording"}
        </button>
      )}

      {phase === "recording" && (
        <div className="flex items-center gap-4">
          <button type="button" onClick={stop} className="rounded-ctl bg-danger-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-danger-600">
            Stop
          </button>
          <span className="text-sm text-ink-800" role="status">Recording · {clock}</span>
        </div>
      )}

      {error && <p className="text-sm text-danger-700" role="alert">{error}</p>}

      {phase === "done" && file && (
        <div className="space-y-3 border-t border-hairline pt-4">
          <video src={file.url} controls className="w-full rounded-sm bg-ink-950" />
          <a href={file.url} download={file.name} className="inline-block rounded-ctl bg-accent-500 px-4 py-2.5 text-sm font-semibold text-ink-950 hover:bg-accent-400">
            Save the video ({file.mb} MB)
          </a>
          <p className="text-xs text-ink-500">It saves to your Downloads folder as {file.name}. Closing this page before saving loses it.</p>
        </div>
      )}
    </div>
  );
}
