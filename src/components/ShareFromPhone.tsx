"use client";

import { useEffect, useState } from "react";
import { canShareFiles, isTouchDevice, saveBlob } from "@/lib/photoSave";
import { copyTextNow } from "@/lib/copyTextNow";

/**
 * "Share from my phone" — hands a finished video FILE to the phone's own
 * share menu (Instagram, Facebook, Messages, Save Video…). The broker picks
 * the app and posts it themselves; nothing here signs in as them or posts on
 * their behalf. That is the only way a video reaches a personal Facebook
 * profile or a personal Instagram: Meta lets no app post to those.
 *
 * Two beats, on purpose. iOS only opens the share menu inside a fresh tap,
 * and fetching the file uses up the first one — so tap 1 fetches the file
 * ("Getting your video ready…"), tap 2 ("Ready. Tap to share") opens the menu
 * with nothing slow awaited before it. If there's a caption, tap 2 also puts
 * it on the clipboard so the broker just pastes.
 *
 * Renders nothing on a computer or on a phone browser that can't share
 * files — Download covers those. Read only: no write route is involved.
 */

/**
 * Largest video we'll pull into a phone's memory to share. Bigger files can
 * crash a mobile browser outright, so above this the broker uses Download.
 */
export const SHARE_FROM_PHONE_MAX_BYTES = 150 * 1024 * 1024;

const TOO_LARGE = "This video is too large to share from the browser. Download it instead.";
const PASTE_HINT = "Your caption is copied. In the post, press and hold, then tap Paste.";
const COPIED = "Caption copied. Press and hold in the post, then tap Paste.";
const NOT_COPIED = "Couldn't copy the caption. Copy it by hand before you post.";
const FETCH_FAILED = "Couldn't get the video. Check your connection and try again.";

/** An error whose message is already fit to show a broker. */
export class ShareFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShareFileError";
  }
}

/**
 * Fetch a video as a File, refusing anything over the size cap. Checks the
 * Content-Length before reading the body, and counts bytes as they arrive in
 * case the header is missing, so an oversized file never fills the phone's
 * memory. The URL must allow a cross-origin GET (Supabase signed URLs do; the
 * R2 bucket's CORS rule allows GET from the portal).
 */
export async function fetchVideoFile(
  url: string,
  filename: string,
  maxBytes: number = SHARE_FROM_PHONE_MAX_BYTES,
): Promise<File> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store" });
  } catch {
    throw new ShareFileError(FETCH_FAILED);
  }
  if (!res.ok) throw new ShareFileError(FETCH_FAILED);

  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    try { await res.body?.cancel(); } catch { /* nothing to cancel */ }
    throw new ShareFileError(TOO_LARGE);
  }

  // Listing videos can be MOV as well as MP4; share menus check the type.
  const ext = (/\.([a-z0-9]+)$/i.exec(filename)?.[1] ?? "").toLowerCase();
  const served = res.headers.get("content-type") ?? "";
  const type = ext === "mov" ? "video/quicktime"
    : ext === "mp4" || ext === "m4v" ? "video/mp4"
    : served.indexOf("video/") === 0 ? served.split(";")[0]
    : "video/mp4";
  try {
    const reader = res.body?.getReader();
    if (!reader) {
      const blob = await res.blob();
      if (blob.size > maxBytes) throw new ShareFileError(TOO_LARGE);
      return new File([blob], filename, { type });
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch { /* already closed */ }
          throw new ShareFileError(TOO_LARGE);
        }
        chunks.push(value);
      }
    }
    return new File(chunks as BlobPart[], filename, { type });
  } catch (e) {
    if (e instanceof ShareFileError) throw e;
    throw new ShareFileError(FETCH_FAILED);
  }
}

/**
 * True once mounted on a touch device whose browser can share a video file.
 * False during server render and the first client render, so the markup the
 * server sends and the browser's first paint agree.
 */
export function useCanShareFromPhone(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (!isTouchDevice()) return;
    // A 1-byte stand-in; canShare only looks at the type.
    const probe = new File([new Uint8Array(1)], "probe.mp4", { type: "video/mp4" });
    setOk(canShareFiles([probe]));
  }, []);
  return ok;
}

type Props = {
  /** Fetch the video. Throw a ShareFileError to show its message as is. */
  getFile: () => Promise<File>;
  /** Copied to the clipboard on the share tap. Empty or missing: nothing is copied. */
  caption?: string;
  onShared?: () => void;
  /** primary: the accent button. compact: a text link that fits a row of links. */
  variant?: "primary" | "compact";
  /** Applied to the wrapper. */
  className?: string;
  disabled?: boolean;
};

const BUTTON: Record<"primary" | "compact", string> = {
  primary: "bg-accent-500 hover:bg-accent-400 disabled:opacity-40 text-ink-950 text-sm font-semibold px-4 py-2 rounded-ctl",
  compact: "text-xs font-semibold text-accent-700 hover:underline disabled:opacity-50 disabled:no-underline",
};

export default function ShareFromPhone({ getFile, caption, onShared, variant = "primary", className, disabled }: Props) {
  const canShare = useCanShareFromPhone();
  const [state, setState] = useState<"" | "working" | "ready">("");
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");

  if (!canShare) return null;

  /** Beat 1: fetch the file. This spends the tap, so the menu waits for beat 2. */
  async function prepare() {
    setErr("");
    setNote("");
    // First chance at the caption: this tap has nothing else competing for it.
    const early = (caption ?? "").trim();
    if (early) copyTextNow(early);
    setState("working");
    try {
      const f = await getFile();
      if (!canShareFiles([f])) {
        // This browser can share some files but not this one: save it instead.
        saveBlob(f, f.name);
        setState("");
        return;
      }
      setFile(f);
      setState("ready");
    } catch (e) {
      setState("");
      setErr(e instanceof ShareFileError ? e.message : FETCH_FAILED);
    }
  }

  /** Beat 2: copy the caption, then open the share menu, inside this one tap. */
  async function share() {
    if (!file) return;
    const text = (caption ?? "").trim();
    if (text) {
      // The caption is copied with copyTextNow, which has finished by the
      // time it returns, so the share menu opening on the next line cannot
      // take the page's focus away mid-copy (that is what lost the caption
      // on iOS with navigator.clipboard). Nothing is awaited, so the tap is
      // still fresh for navigator.share. Only if that refuses do we start the
      // later-finishing clipboard write as a second chance.
      if (copyTextNow(text)) {
        setNote(COPIED);
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(text).then(() => setNote(COPIED), () => setNote(NOT_COPIED));
      } else {
        setNote(NOT_COPIED);
      }
    }
    try {
      await navigator.share({ files: [file] } as ShareData);
      setState("");
      setFile(null);
      onShared?.();
    } catch (e) {
      const name = (e as { name?: string } | null)?.name;
      if (name === "AbortError") return; // Closed the menu: stay ready for another try.
      saveBlob(file, file.name);
      setState("");
      setFile(null);
    }
  }

  const label = state === "working" ? "Getting your video ready…" : state === "ready" ? "Ready. Tap to share" : "Share from my phone";
  const small = variant === "compact";

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => void (state === "ready" ? share() : prepare())}
        disabled={disabled || state === "working"}
        title="Opens your phone's share menu: Instagram, Facebook, Messages or Save Video"
        className={BUTTON[variant]}
      >
        {label}
      </button>
      {/* Said BEFORE the share menu opens: once they are in Facebook or
          Instagram this page is out of sight, and the caption never fills in
          by itself (Charlie, Nov 29: "Didn't realize I had to hit paste"). */}
      {state === "ready" && !note && (caption ?? "").trim() && (
        <p className={`${small ? "text-[11px]" : "text-xs"} text-ink-500 mt-1`}>{PASTE_HINT}</p>
      )}
      {note && <p className={`${small ? "text-[11px]" : "text-xs"} text-ink-500 mt-1`}>{note}</p>}
      {err && <p className={`${small ? "text-[11px]" : "text-xs"} text-danger-700 mt-1`}>{err}</p>}
    </div>
  );
}
