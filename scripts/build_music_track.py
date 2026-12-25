"""Prepare a finished music track for the Portal.

A finished track is a recording, so the Portal can't rewrite it to a length
the way the composer does. Instead this finds, once, the places where the
track can jump from one bar line to another without it being heard, and the
Portal picks among them when it needs a length (src/lib/finishedTracks.ts).

  python3 scripts/build_music_track.py <in.wav> <slug>

Writes public/music-tracks/<slug>.mp3 and public/music-tracks/<slug>.json.
Needs ffmpeg, numpy, librosa and soundfile. The analysis runs on the MP3 as a
browser will decode it, so the times in the manifest are the MP3's own.
"""
import json, os, subprocess, sys, tempfile
import numpy as np
import librosa, soundfile as sf

src, slug = sys.argv[1], sys.argv[2]
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "music-tracks")
os.makedirs(root, exist_ok=True)
mp3 = os.path.join(root, slug + ".mp3")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", src, "-ar", "48000", "-ac", "2",
                "-c:a", "libmp3lame", "-b:a", "192k", "-map_metadata", "-1", mp3], check=True)
with tempfile.TemporaryDirectory() as td:
    back = os.path.join(td, "back.wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", mp3, back], check=True)
    y, sr = sf.read(back, always_2d=True)
mono = y.mean(axis=1).astype(np.float32)
dur = len(mono) / sr

sra, hop = 22050, 512
ya = librosa.resample(mono, orig_sr=sr, target_sr=sra)
onset = librosa.onset.onset_strength(y=ya, sr=sra, hop_length=hop)
tempo, beats = librosa.beat.beat_track(onset_envelope=onset, sr=sra, hop_length=hop, units="frames")
tempo = float(np.atleast_1d(tempo)[0])
bt = librosa.frames_to_time(beats, sr=sra, hop_length=hop)

rms = librosa.feature.rms(y=ya, frame_length=2048, hop_length=hop)[0]
db = 20 * np.log10(np.maximum(rms, 1e-9) / rms.max())
music_end = min(dur, librosa.frames_to_time(np.where(db > -45)[0][-1], sr=sra, hop_length=hop) + 0.25)

chroma = librosa.feature.chroma_cqt(y=ya, sr=sra, hop_length=hop)
mfcc = librosa.feature.mfcc(y=ya, sr=sra, hop_length=hop, n_mfcc=13)
def sync(f):
    return librosa.util.sync(f, beats, aggregate=np.mean)[:, 1:len(beats)]
C = sync(chroma); M = sync(mfcc); L = sync(db[None, :])
C = C / (np.linalg.norm(C, axis=0, keepdims=True) + 1e-9)
M = (M - M.mean(axis=1, keepdims=True)) / (M.std(axis=1, keepdims=True) + 1e-9)
nb = C.shape[1]
phase = int(np.argmax([onset[beats[:nb]][p::4].mean() for p in range(4)]))

W = 4
def cost(i, j):
    a = slice(i - W, i + W); b = slice(j - W, j + W)
    dc = 1 - float((C[:, a] * C[:, b]).sum(axis=0).mean())
    dm = float(np.sqrt(((M[:, a] - M[:, b]) ** 2).mean()))
    dl = float(np.abs(L[:, a] - L[:, b]).mean()) / 12.0
    return dc * 2.0 + dm * 0.6 + dl

bars = [k for k in range(W, nb - W) if (k - phase) % 4 == 0]
# Forward jumps (shorten): the best three for each half-second of resulting length.
fwd = {}
for i in bars:
    for j in bars:
        if j < i + 8:
            continue
        length = bt[i] + (music_end - bt[j])
        fwd.setdefault(int(length * 2), []).append((cost(i, j), float(bt[i]), float(bt[j])))
cuts = []
for k in sorted(fwd):
    for c, a, b in sorted(fwd[k])[:3]:
        cuts.append({"leave": round(a, 4), "land": round(b, 4), "cost": round(c, 3)})
# Backward jumps (lengthen): repeat at least ~16 s of the middle.
loops = []
for i in bars:
    for j in bars:
        if bt[i] - bt[j] < 16 or bt[j] < 8 or music_end - bt[i] < 12:
            continue
        loops.append((cost(i, j), float(bt[i]), float(bt[j])))
loops = [{"leave": round(a, 4), "land": round(b, 4), "cost": round(c, 3)} for c, a, b in sorted(loops)[:24]]

manifest = {
    "slug": slug, "file": slug + ".mp3", "sampleRate": 48000,
    "duration": round(dur, 4), "musicEnd": round(float(music_end), 4),
    "bpm": round(tempo, 2), "crossfade": round(min(0.12, 60.0 / tempo / 2), 4),
    "cuts": cuts, "loops": loops,
}
with open(os.path.join(root, slug + ".json"), "w") as f:
    json.dump(manifest, f, separators=(",", ":"))
print(slug, "duration", manifest["duration"], "ends", manifest["musicEnd"], "bpm", manifest["bpm"],
      "cuts", len(cuts), "loops", len(loops), "mp3 bytes", os.path.getsize(mp3))
