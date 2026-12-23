/**
 * Where the finished video goes while it is being made: every piece becomes a
 * Blob straight away, which the browser keeps outside the page's memory (and
 * moves to disk when it is large). A ten-minute film is a few hundred MB, so
 * it is never held in one buffer.
 *
 * Pieces may overwrite earlier ones: the MP4's index is written last, at the front.
 */
export class BlobSink {
  /** In file order, never overlapping. */
  private parts: { from: number; to: number; blob: Blob }[] = [];

  write(position: number, data: Uint8Array<ArrayBuffer>): void {
    const from = position, to = position + data.byteLength;
    if (to === from) return;
    const next: { from: number; to: number; blob: Blob }[] = [];
    this.parts.forEach((p) => {
      if (p.to <= from || p.from >= to) { next.push(p); return; }
      if (p.from < from) next.push({ from: p.from, to: from, blob: p.blob.slice(0, from - p.from) });
      if (p.to > to) next.push({ from: to, to: p.to, blob: p.blob.slice(to - p.from) });
    });
    next.push({ from, to, blob: new Blob([data]) });
    this.parts = next.sort((a, b) => a.from - b.from);
  }

  finish(type: string): Blob {
    let at = 0;
    this.parts.forEach((p) => {
      if (p.from !== at) throw new Error("The video came back incomplete.");
      at = p.to;
    });
    if (at === 0) throw new Error("The video came back empty.");
    return new Blob(this.parts.map((p) => p.blob), { type });
  }
}
