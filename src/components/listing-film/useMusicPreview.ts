"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { composePiece, type FilmMusicPlan } from "@/lib/listingFilm/music";
import { musicCanCompose } from "@/lib/reelMusic";

/** Plays the first piece of the film's own music (about a minute). */
export function useMusicPreview() {
  const [state, setState] = useState<"" | "composing" | "playing">("");
  const [note, setNote] = useState("");
  const ctx = useRef<AudioContext | null>(null);
  const token = useRef(0);

  const close = useCallback(() => {
    token.current++;
    const c = ctx.current;
    ctx.current = null;
    if (c) void c.close().catch(() => { /* already closed */ });
  }, []);
  const stop = useCallback(() => { close(); setState(""); }, [close]);
  useEffect(() => close, [close]);

  const play = useCallback(async (plan: FilmMusicPlan) => {
    stop();
    setNote("");
    if (typeof AudioContext === "undefined" || !musicCanCompose()) { setNote("This browser can\u2019t play the preview."); return; }
    const mine = ++token.current;
    try {
      // Made inside the tap, so Safari lets it play once the music is ready.
      const c = new AudioContext();
      ctx.current = c;
      void c.resume().catch(() => { /* resumed again below */ });
      setState("composing");
      const buffer = await composePiece(plan, 0);
      if (mine !== token.current) return;
      if (c.state === "suspended") await c.resume();
      if (mine !== token.current) return;
      const src = c.createBufferSource();
      src.buffer = buffer;
      src.connect(c.destination);
      src.onended = () => { if (mine === token.current) stop(); };
      src.start();
      setState("playing");
    } catch {
      if (mine === token.current) { stop(); setNote("Couldn\u2019t make the preview."); }
    }
  }, [stop]);

  return { state, note, play, stop };
}
