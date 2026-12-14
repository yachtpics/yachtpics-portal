"""Build the v2 instrument packs for the reel composer (Dec 14, 2026 experiment).

NOT LIVE: the studio engine plays public/music/ (v1, FluidR3) unless
MUSIC_PACKS in src/lib/reelSampler.ts is switched to "v2". See
docs/where-we-are.md, "Music: better instrument packs experiment (v2)".

What it does
  Reads openly licensed instrument recordings (CC0 / CC-BY, cloned from
  GitHub — see SOURCES and the `license` block written into index.json) and
  writes, in the SAME container format the sampler already reads (one .bin per
  instrument = per-note MP3 files back to back, plus index.json):
    piano   — VCSL Steinway B, close mics, no pedal: every 2 semitones
              (A#1–C7), 2 velocity layers
    strings — VSCO 2 CE violin, viola and cello sections (sustain, vibrato),
              blended into one ensemble per note: every 2 semitones (C2–E6),
              2 velocity layers (the sections' p and f recordings)
    nylon   — FreePats Spanish classical guitar: every 2 semitones (E2–C6)
    bass    — Karoryfer Meatbass (upright bass) pizzicato: every 3 semitones
              (the source's own spacing, D#1–A3), 2 velocity layers
    drums   — Karoryfer Virtuosity Drums (kick, snare, cross-stick, hats,
              ride, crash, toms, shaker, tambourine) + a VCSL hand clap for
              "snap"; 2 velocity layers on kick, snare and hat
    epiano, pad — copied unchanged from public/music/ (no clearly better
              open source found).
  Every note: start trimmed to its onset, tuning corrected when more than
  4 cents off, a fade at its end, and its level set so each instrument (and
  each drum hit) measures the same K-weighted loudness as its v1 counterpart
  — so the existing mix sheet still fits — with every note of an instrument
  at that same level (velocity layers included: the velocity curve in the
  sampler makes soft notes quieter, the layer changes the tone).

Usage (from the portal root; sources under /home/claude/music-src by default):
  python3 -I scripts/build_music_packs_v2.py [--src DIR] [--out public/music-v2]
  python3 -I scripts/build_music_packs_v2.py --check   # re-decode the packs and
      check every note: pitch within ±10 cents, level within ±1.5 dB of its
      neighbors, no click at the start, at the end, or at the strings' loop.

Sources (shallow / sparse clones; only the files used are needed):
  git clone --filter=blob:none --no-checkout --depth 1 https://github.com/<repo>
  then `git sparse-checkout set --no-cone <paths>` + `git checkout` — paths in
  SOURCES below. Needs ffmpeg (libmp3lame), numpy, scipy, soundfile, librosa.
"""
import argparse
import glob
import json
import os
import re
import shutil
import subprocess
import sys

import numpy as np
import soundfile as sf
from scipy import signal

SR = 44100
V1 = "public/music"
# Build log and check report go here, NOT into the pack folder (which ships).
LOG_DIR = os.environ.get("MUSIC_V2_LOG_DIR", "/tmp/music-v2-build")

SOURCES = {
    "piano": {
        "name": "VCSL — Grand Piano, Steinway B (close mics, no pedal)",
        "author": "Versilian Studios LLC (Versilian Community Sample Library)",
        "license": "CC0 1.0",
        "url": "https://github.com/sgossner/VCSL",
        "paths": ["Chordophones/Zithers/Grand Piano, Steinway B/NoSus/JHPiano_NoSus_Close_*_vl[23]_rr1.wav"],
    },
    "strings": {
        "name": "VS Chamber Orchestra 2: Community Edition — Violin, Viola and Cello Sections, sustain with vibrato",
        "author": "Versilian Studios LLC / Sam Gossner & Simon Dalzell (Ivy Audio)",
        "license": "CC0 1.0 (the readme asks for credit and that the samples not be sold on their own)",
        "url": "https://github.com/sgossner/VSCO-2-CE",
        "paths": ["Strings/Violin Section/susVib/*", "Strings/Viola Section/susvib/*", "Strings/Cello Section/susvib/*"],
    },
    "nylon": {
        "name": "FreePats — Spanish Classical Guitar (2019-06-18)",
        "author": "roberto@zenvoid.org for the FreePats project",
        "license": "CC0 1.0",
        "url": "https://github.com/freepats/spanish-classical-guitar",
        "paths": ["samples/*.flac"],
    },
    "bass": {
        "name": "Karoryfer Meatbass — pizzicato (1958 Otto Rubner double bass)",
        "author": "Karoryfer Samples (Drogomir Smolken, Ludwik Zamenhof)",
        "license": "CC0 1.0",
        "url": "https://github.com/sfzinstruments/karoryfer.meatbass",
        "paths": ["Samples/pizz/*_vl[23]_rr1.wav"],
    },
    "drums": {
        "name": "Virtuosity Drums (Karoryfer; aux percussion from VSCO 2 Pro) + VCSL Claps",
        "author": "Karoryfer Samples, drummer Austin McMahon, Virtuosity Musical Instruments; Versilian Studios LLC (claps)",
        "license": "CC0 1.0",
        "url": "https://github.com/sfzinstruments/virtuosity_drums ; https://github.com/sgossner/VCSL",
        "paths": ["Samples/{mid,kickmic,snaremic}/...", "Samples/perc/mid/{shaker,tambourine}/*", "VCSL: Idiophones/Struck Idiophones/Claps/SoloClap_vl2.wav"],
    },
}

# Mix trims, set by measurement (Dec 14): each studio bus rendered solo with
# v1 and with v2 packs, before the level pass, same seed and cuts (calm,
# elegant, cinematic, upbeat, coastal). At equal note loudness the real piano
# sat 1.5–4 dB lower in four of the five mixes (it loses more to the sampler's
# velocity low-pass than the FluidR3 piano), and the hand percussion (shaker,
# hat, cross-stick, clap, tambourine, crash) 1.4–2.2 dB higher. The bass moved both
# ways (pizzicato decays: quieter under long notes, louder under short ones), so
# it is left alone. These live in the v2 pack only (index.json gainDb / levels).
PACK_TRIM_DB = {"piano": 1.5}
# The crash needed 2 dB less: matched on its first 0.25 s like every hit, the
# recorded crash then rings longer and fuller than the FluidR3 one, and a single
# soft crash was most of the percussion bus in three moods.
HIT_TRIM_DB = {"hat": -1.8, "hat_open": -1.8, "shaker": -1.8, "rim": -1.8, "snap": -1.8, "tamb": -1.8, "crash": -2.0}

# MP3 bitrate per pack (mono). v1 used 80k everywhere.
BITRATE = {"piano": "80k", "strings": "64k", "nylon": "80k", "bass": "80k", "drums": "96k"}


# ── Audio helpers ─────────────────────────────────────────────────────────

def load(path):
    """(stereo float64 at SR, as N×C)."""
    x, fsr = sf.read(path, dtype="float64", always_2d=True)
    if fsr != SR:
        g = np.gcd(int(fsr), SR)
        x = signal.resample_poly(x, SR // g, fsr // g, axis=0)
    return x


def aligned_mono(x, search_ms=3.0):
    """Mono from a stereo pair without comb filtering: the right channel is
    shifted by the lag (within ±search_ms) that best lines it up with the left
    on the attack, then the two are averaged."""
    if x.shape[1] == 1:
        return x[:, 0].copy()
    L, R = x[:, 0], x[:, 1]
    o = onset(L + R)
    a, b = o, min(len(L), o + int(0.08 * SR))
    lim = int(search_ms / 1000 * SR)
    seg = L[a:b]
    best, bl = -1e18, 0
    for lag in range(-lim, lim + 1):
        s = R[max(0, a + lag): max(0, a + lag) + len(seg)]
        if len(s) < len(seg):
            continue
        c = float(np.dot(seg, s))
        if c > best:
            best, bl = c, lag
    R2 = np.roll(R, -bl)
    if bl > 0:
        R2[-bl:] = 0
    elif bl < 0:
        R2[:-bl] = 0
    return 0.5 * (L + R2)


def kweight(x):
    """ITU-R BS.1770 K-weighting."""
    f0, G, Q = 1681.974450955533, 3.999843853973347, 0.7071752369554196
    K = np.tan(np.pi * f0 / SR)
    Vh = 10 ** (G / 20)
    Vb = Vh ** 0.4996667741545416
    a0 = 1 + K / Q + K * K
    b = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0]
    a = [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    y = signal.lfilter(b, a, x)
    f0, Q = 38.13547087602444, 0.5003270373238773
    K = np.tan(np.pi * f0 / SR)
    a0 = 1 + K / Q + K * K
    return signal.lfilter([1, -2, 1], [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0], y)


# Where each pack's level is measured, seconds after the onset: about how long
# the composer actually lets each kind of note sound (short piano, guitar and
# bass notes; the sustain of a held string chord; a drum hit's body).
MEASURE = {"piano": (0.0, 0.6), "nylon": (0.0, 0.5), "bass": (0.0, 0.35), "epiano": (0.0, 1.0), "strings": (0.5, 2.5), "pad": (0.5, 2.5), "drums": (0.0, 0.25)}


# K-weighting's 38 Hz high-pass would make the lowest bass notes measure far
# quieter than they sound (and get boosted far too much): bass is measured flat.
FLAT = {"bass"}


def level(x, inst):
    """K-weighted (bass: flat) RMS (dB) of a note in its pack's measuring window."""
    a, b = MEASURE[inst]
    o = onset(x)
    y = x[o:] if inst in FLAT else kweight(x[o:])
    s = y[int(a * SR): int(b * SR)]
    return 10 * np.log10(np.mean(s * s) + 1e-20) if len(s) else -120.0


def onset(x, rel_db=-40.0):
    """First sample within rel_db of the note's peak, less 1 ms."""
    pk = np.max(np.abs(x)) + 1e-12
    idx = np.nonzero(np.abs(x) > pk * 10 ** (rel_db / 20))[0]
    i = int(idx[0]) if len(idx) else 0
    return max(0, i - int(0.001 * SR))


def f0_near(x, midi, a=0.15, b=1.0):
    """Median YIN f0 over [a, b] s after the onset, searched within ±2.5 semitones of `midi`."""
    import librosa
    o = onset(x)
    seg = x[o + int(a * SR): o + int(b * SR)].astype(np.float32)
    ref = 440.0 * 2 ** ((midi - 69) / 12)
    fl = 2048
    while SR / (ref * 2 ** (-2.5 / 12)) * 2 > fl:
        fl *= 2
    if len(seg) < fl + 1:
        return float("nan")
    f = librosa.yin(seg, fmin=ref * 2 ** (-2.5 / 12), fmax=ref * 2 ** (2.5 / 12), sr=SR, frame_length=fl)
    f = f[np.isfinite(f)]
    return float(np.median(f)) if len(f) else float("nan")


def cents(f, midi):
    return 1200 * np.log2(f / (440.0 * 2 ** ((midi - 69) / 12)))


def shift(x, semis):
    """Re-pitch by resampling (what a sampler's playbackRate does)."""
    if abs(semis) < 1e-6:
        return x.copy()
    rate = 2 ** (semis / 12)
    n = int(len(x) / rate)
    return np.interp(np.arange(n) * rate, np.arange(len(x)), x)


def trim_fade(x, keep, fade_out, fade_in=0.0015):
    """From the onset, keep `keep` seconds, the last `fade_out` of them faded (cos²)."""
    o = onset(x)
    y = x[o: o + int(keep * SR)].copy()
    n = min(len(y), int(fade_in * SR))
    y[:n] *= np.linspace(0, 1, n)
    n = min(len(y), int(fade_out * SR))
    if n > 0:
        y[len(y) - n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    return y


def name_midi(name, c4=60):
    """'C#4' / 'Eb2' / 'gb1' → MIDI, with C4 = `c4`."""
    m = re.match(r"^([A-Ga-g])([#b]?)(-?\d+)$", name)
    if not m:
        raise ValueError(name)
    pc = {"c": 0, "d": 2, "e": 4, "f": 5, "g": 7, "a": 9, "b": 11}[m.group(1).lower()]
    pc += {"#": 1, "b": -1, "": 0}[m.group(2)]
    return pc + 12 * (int(m.group(3)) + 1) + (c4 - 60)


def tune(x, midi, a=0.15, b=1.0, log=None, tag=""):
    """Correct a recording's tuning when it is more than 4 cents off `midi`."""
    f = f0_near(x, midi, a, b)
    c = cents(f, midi) if np.isfinite(f) else float("nan")
    if log is not None:
        log.append({"note": tag, "midi": midi, "detected_cents": None if not np.isfinite(c) else round(float(c), 1)})
    if np.isfinite(c) and 4 < abs(c) < 60:
        return shift(x, -c / 100)
    return x


# ── v1 reference levels ───────────────────────────────────────────────────

def decode_mp3(data):
    r = subprocess.run(["ffmpeg", "-v", "error", "-f", "mp3", "-i", "pipe:0", "-f", "f32le", "-ac", "1", "-ar", str(SR), "pipe:1"],
                       input=data, capture_output=True, check=True)
    return np.frombuffer(r.stdout, dtype=np.float32).astype(np.float64)


def pack_notes(folder, inst):
    ix = json.load(open(os.path.join(folder, "index.json")))
    e = ix["instruments"][inst]
    blob = open(os.path.join(folder, e["file"]), "rb").read()
    return e, [(n, decode_mp3(blob[n["offset"]: n["offset"] + n["length"]])) for n in e["notes"]]


def v1_reference():
    """Median K-weighted level per v1 instrument, and per drum hit."""
    ref = {}
    for inst in ["piano", "strings", "nylon", "bass"]:
        _, notes = pack_notes(V1, inst)
        ref[inst] = float(np.median([level(x, inst) for _, x in notes]))
    _, notes = pack_notes(V1, "drums")
    ref["drums"] = {n["name"]: level(x, "drums") for n, x in notes}
    return ref


# ── The packs ─────────────────────────────────────────────────────────────

def norm_to(x, inst, target_db):
    return x * 10 ** ((target_db - level(x, inst)) / 20)


def build_piano(src, ref, log):
    d = os.path.join(src, "VCSL/Chordophones/Zithers/Grand Piano, Steinway B/NoSus")
    notes = []
    for f in sorted(glob.glob(os.path.join(d, "JHPiano_NoSus_Close_*_vl2_rr1.wav"))):
        nm = re.search(r"_Close_([A-G]#?\d)_vl", f).group(1)
        midi = name_midi(nm)  # VCSL names: C4 = middle C (checked by pitch)
        if not (34 <= midi <= 96):
            continue
        for vl, ceil in (("vl2", 0.55), ("vl3", 1.0)):
            x = aligned_mono(load(f.replace("_vl2_", f"_{vl}_")))
            x = tune(x, midi, log=log, tag=f"piano {nm} {vl}")
            # The composer never holds a piano note past ~4.5 s (key + release).
            keep = 5.0 if midi < 60 else 4.0 if midi < 78 else 3.0
            x = trim_fade(x, keep, 0.6)
            notes.append({"midi": midi, "vel": ceil, "x": norm_to(x, "piano", ref["piano"]), "src": os.path.basename(f.replace("_vl2_", f"_{vl}_"))})
    return {"hold": 4.0, "release": 1.0, "notes": notes}


STR_HOLD, STR_REL = 5.5, 1.0


def flatten_sustain(x, t0=0.9, t1=STR_HOLD, win=0.25):
    """Even out the slow swells of a bowed sustain after the attack (the
    sampler loops 1.5 s … hold-0.5 s; a level that drifts 5–9 dB across that
    span would pump at every loop). Vibrato (faster than `win`) is kept."""
    o = onset(x)
    n = int(win * SR)
    e = np.sqrt(np.convolve(x * x, np.ones(n) / n, mode="same") + 1e-12)
    a, b = o + int(t0 * SR), min(len(x), o + int(t1 * SR))
    target = float(np.median(e[a + int(0.6 * SR): b]))
    g = np.ones(len(x))
    g[a:b] = np.clip(target / e[a:b], 10 ** (-9 / 20), 10 ** (9 / 20))
    g[b:] = g[b - 1]
    ramp = int(0.4 * SR)  # ease the correction in after the attack
    g[a: a + ramp] = 1 + (g[a: a + ramp] - 1) * np.linspace(0, 1, ramp)
    return x * g


def build_strings(src, ref, log):
    base = os.path.join(src, "VSCO-2-CE/Strings")
    sections = {  # name → (folder, file pattern, (soft, loud) layer tags, weight curve)
        "cello": ("Cello Section/susvib", r"^susvib_([A-G]#?\d)_(v\d)_1\.wav$", ("v1", "v3")),
        "viola": ("Viola Section/susvib", r"^ViolaEns_susvib_([A-G]#?\d)_(v\d)_1\.wav$", ("v1", "v2")),
        "violin": ("Violin Section/susVib", r"^VlnEns_susVib_([A-G]#?\d)_(v\d)\.wav$", ("v1", "v2")),
    }
    have = {}  # section → layer index → {midi: path}
    for sec, (folder, pat, tags) in sections.items():
        have[sec] = {0: {}, 1: {}}
        for f in glob.glob(os.path.join(base, folder, "*.wav")):
            m = re.match(pat, os.path.basename(f))
            if not m or m.group(2) not in tags:
                continue
            # VSCO names are an octave low (C3 = middle C; checked by pitch).
            have[sec][tags.index(m.group(2))][name_midi(m.group(1), c4=72)] = f

    def weight(sec, m):
        if sec == "cello":
            return float(np.clip((72 - m) / 12, 0, 1))
        if sec == "viola":
            return float(min(np.clip((m - 46) / 6, 0, 1), np.clip((86 - m) / 10, 0, 1)))
        return float(np.clip((m - 53) / 7, 0, 1))

    cache = {}

    def section_note(path, sampled, m):
        if path not in cache:
            x = aligned_mono(load(path))
            cache[path] = tune(x, sampled, 0.5, 2.5, log=log, tag="strings " + os.path.basename(path))
        y = shift(cache[path], m - sampled)
        o = onset(y, -30)
        return y[o:]

    notes = []
    for m in range(36, 89, 2):
        for li, ceil in ((0, 0.55), (1, 1.0)):
            mix, used = None, []
            for sec in sections:
                w = weight(sec, m)
                if w <= 0:
                    continue
                cands = have[sec][li]
                if not cands:
                    continue
                sm = min(cands, key=lambda k: (abs(k - m), k < m))
                if abs(sm - m) > 4:
                    continue
                y = section_note(cands[sm], sm, m)
                y = y * 10 ** ((-20 - level(y, "strings")) / 20) * w
                used.append(f"{os.path.basename(cands[sm])}{'%+d' % (m - sm) if sm != m else ''}×{w:.2f}")
                n = int((STR_HOLD + STR_REL) * SR)
                y = np.pad(y, (0, max(0, n - len(y))))[:n]
                mix = y if mix is None else mix + y
            x = trim_fade(flatten_sustain(mix), STR_HOLD + STR_REL, STR_REL, fade_in=0.004)
            notes.append({"midi": m, "vel": ceil, "x": norm_to(x, "strings", ref["strings"]), "src": " + ".join(used)})
    return {"hold": STR_HOLD, "release": STR_REL, "notes": notes}


def build_nylon(src, ref, log):
    d = os.path.join(src, "spanish-classical-guitar/samples")
    have = {name_midi(os.path.basename(f)[:-5]): f for f in glob.glob(os.path.join(d, "*.flac"))}
    notes = []
    for m in range(40, 85, 2):
        sm = min(have, key=lambda k: (abs(k - m), k < m))
        x = load(have[sm])[:, 0]
        x = tune(x, sm, 0.1, 0.8, log=log, tag="nylon " + os.path.basename(have[sm]))
        x = shift(x, m - sm)
        x = trim_fade(x, 3.0, 0.8)
        notes.append({"midi": m, "x": norm_to(x, "nylon", ref["nylon"]), "src": os.path.basename(have[sm]) + ("%+d" % (m - sm) if sm != m else "")})
    return {"hold": 2.2, "release": 0.8, "notes": notes}


def build_bass(src, ref, log):
    d = os.path.join(src, "karoryfer.meatbass/Samples/pizz")
    notes = []
    for nm in ["eb1", "gb1", "a1", "c2", "eb2", "gb2", "a2", "c3", "eb3", "gb3", "a3"]:
        midi = name_midi(nm)  # Meatbass: c1 = MIDI 24 (its sfz's pitch_keycenter)
        for vl, ceil in (("vl2", 0.7), ("vl3", 1.0)):
            f = os.path.join(d, f"{nm}_{vl}_rr1.wav")
            x = load(f)[:, 0]
            x = tune(x, midi, 0.1, 0.8, log=log, tag=f"bass {nm} {vl}")
            x = trim_fade(x, 2.6, 0.6)
            notes.append({"midi": midi, "vel": ceil, "x": norm_to(x, "bass", ref["bass"]), "src": os.path.basename(f)})
    return {"hold": 2.0, "release": 0.6, "notes": notes}


def build_drums(src, ref, log):
    vd = os.path.join(src, "virtuosity_drums/Samples")

    def mic(*parts):
        """Mixed mono of (path, gain) pairs, each mic aligned on its own onset."""
        out = None
        for p, g in parts:
            x = aligned_mono(load(os.path.join(vd, p)))
            x = x[onset(x, -36):] * g
            out = x if out is None else np.pad(out, (0, max(0, len(x) - len(out)))) + np.pad(x, (0, max(0, len(out) - len(x))))
        return out

    def kick(vl, rr=1):
        return mic((f"kickmic/kick/kickmic_kick_snoff_{vl}_rr{rr}.flac", 1.0), (f"mid/kick/mid_kick_snoff_{vl}_rr{rr}.flac", 1.6))

    def snare(kind, vl):
        return mic((f"snaremic/snare/snaremic_snare_{kind}_{vl}.flac", 1.0), (f"mid/snare/mid_snare_{kind}_{vl}.flac", 1.4))

    hits = [  # name, [(vel ceiling, signal, keep s, fade s, source)]
        ("kick", [(0.75, kick("vl2"), 0.6, 0.25, "kick snoff vl2 (kick mic + mid pair)"), (1.0, kick("vl3"), 0.6, 0.25, "kick snoff vl3")]),
        ("kick2", [(None, kick("vl2", 2), 0.6, 0.25, "kick snoff vl2 rr2")]),
        ("snare", [(0.3, snare("center", "vl10"), 0.55, 0.25, "snare center vl10 (snare mic + mid pair)"), (1.0, snare("center", "vl20"), 0.55, 0.25, "snare center vl20")]),
        ("rim", [(None, snare("crossstick", "vl8"), 0.5, 0.2, "snare cross-stick vl8 (snare mic + mid pair)")]),
        ("snap", [(None, None, 0.4, 0.15, "VCSL SoloClap_vl2")]),
        ("hat", [(0.3, mic(("mid/hh/mid_hh_closed_vl2_rr1.flac", 1.0)), 0.3, 0.1, "hi-hat closed vl2"), (1.0, mic(("mid/hh/mid_hh_closed_vl3_rr1.flac", 1.0)), 0.3, 0.1, "hi-hat closed vl3")]),
        ("hat_open", [(None, mic(("mid/hh/mid_hh_open_vl2_rr1.flac", 1.0)), 1.6, 0.6, "hi-hat open vl2")]),
        ("shaker", [(None, mic(("perc/mid/shaker/LShaker_Shake1D_rr1_Mid.wav", 1.0)), 0.6, 0.2, "VSCO 2 Pro shaker (down)")]),
        ("ride", [(None, mic(("mid/ride/mid_ride_ride_vl2_rr1.flac", 1.0)), 2.0, 1.0, "ride vl2")]),
        ("tom_lo", [(None, mic(("mid/ltom/mid_ltom_center_vl8.flac", 1.0)), 1.2, 0.5, "low tom center vl8")]),
        ("tom_hi", [(None, mic(("mid/htom/mid_htom_center_vl8.flac", 1.0)), 1.0, 0.4, "high tom center vl8")]),
        ("crash", [(None, mic(("mid/crash/mid_crash_crash_vl2_rr1.flac", 1.0)), 3.0, 1.4, "crash vl2")]),
        ("tamb", [(None, mic(("perc/mid/tambourine/Tamb1_Shake_rr1_Mid.wav", 1.0)), 1.0, 0.4, "VSCO 2 Pro tambourine")]),
    ]
    gm = {"kick": 36, "kick2": 35, "snare": 38, "rim": 37, "snap": 39, "hat": 42, "hat_open": 46, "shaker": 82, "ride": 51, "tom_lo": 45, "tom_hi": 48, "crash": 49, "tamb": 54}
    notes = []
    for name, layers in hits:
        for ceil, x, keep, fo, what in layers:
            if name == "snap":
                x = aligned_mono(load(os.path.join(src, "VCSL/Idiophones/Struck Idiophones/Claps/SoloClap_vl2.wav")))
            x = trim_fade(x, keep, fo, fade_in=0.0005)
            x = norm_to(x, "drums", ref["drums"][name] + HIT_TRIM_DB.get(name, 0.0))
            n = {"name": name, "midi": gm[name], "x": x, "src": what}
            if ceil is not None:
                n["vel"] = ceil
            notes.append(n)
    return {"hold": 1.5, "release": 1.0, "notes": notes}


# ── Encoding ─────────────────────────────────────────────────────────────

def encode(x, br):
    pk = float(np.max(np.abs(x)))
    if pk > 0.98:
        raise SystemExit(f"note peaks at {20 * np.log10(pk):.1f} dBFS — lower the target")
    r = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "pipe:0",
                        "-codec:a", "libmp3lame", "-b:a", br, "-f", "mp3", "pipe:1"],
                       input=x.astype(np.float32).tobytes(), capture_output=True, check=True)
    return r.stdout


def write_pack(out, inst, pack):
    # Real recordings have sharper attacks than the v1 renders: at v1's
    # loudness some notes would clip. The whole pack is stored lower, by the
    # same amount for every note, and `gainDb` tells the sampler to add it back.
    pk = max(float(np.max(np.abs(n["x"]))) for n in pack["notes"])
    head = max(0.0, 20 * np.log10(pk) + 1.0)  # keep every note's peak ≤ -1 dBFS
    if head > 0:
        for n in pack["notes"]:
            n["x"] = n["x"] * 10 ** (-head / 20)
    blob, notes = bytearray(), []
    for n in sorted(pack["notes"], key=lambda n: (n["midi"], n.get("name", ""), n.get("vel", 0))):
        data = encode(n["x"], BITRATE[inst])
        e = {"midi": n["midi"], "offset": len(blob), "length": len(data), "seconds": round(len(n["x"]) / SR, 2)}
        if "name" in n:
            e = {"name": n["name"], **e}
        if "vel" in n:
            e["vel"] = n["vel"]
        notes.append(e)
        blob += data
    open(os.path.join(out, f"{inst}.bin"), "wb").write(blob)
    e = {"file": f"{inst}.bin", "hold": pack["hold"], "release": pack["release"], "notes": notes}
    gain = head + PACK_TRIM_DB.get(inst, 0.0)
    if abs(gain) > 1e-6:
        e["gainDb"] = round(gain, 2)
    return {**e,
            "sources": [n["src"] for n in sorted(pack["notes"], key=lambda n: (n["midi"], n.get("name", ""), n.get("vel", 0)))]}


def build(src, out):
    os.makedirs(out, exist_ok=True)
    ref = v1_reference()
    print("v1 reference levels (K-weighted dB):", json.dumps({k: (round(v, 1) if isinstance(v, float) else {a: round(b, 1) for a, b in v.items()}) for k, v in ref.items()}))
    v1 = json.load(open(os.path.join(V1, "index.json")))
    index = {
        "version": 2,
        "sampleRate": SR,
        "license": {
            "summary": "Built for YachtPics by scripts/build_music_packs_v2.py from openly licensed recordings. "
                       "piano, strings, nylon, bass, drums: CC0 1.0 (public domain dedication). "
                       "epiano, pad: rendered from FluidR3_GM.sf2 by Frank Wen (MIT), unchanged from v1.",
            "sources": [dict(instrument=k, **{a: b for a, b in v.items() if a != "paths"}) for k, v in SOURCES.items()]
            + [{"instrument": "epiano, pad", "name": "FluidR3_GM.sf2 (Electric Piano 1, Pad 2 warm), copied from public/music/", "author": "Frank Wen", "license": "MIT"}],
            "credit": "Instrument samples: Versilian Studios (VCSL, VS Chamber Orchestra 2 CE), Karoryfer Samples (Meatbass, Virtuosity Drums), FreePats (Spanish Classical Guitar), Frank Wen (FluidR3).",
        },
        "instruments": {},
    }
    log = []
    builders = {"piano": build_piano, "strings": build_strings, "nylon": build_nylon, "bass": build_bass, "drums": build_drums}
    sources_detail = {}
    for inst, fn in builders.items():
        pack = fn(src, ref, log)
        e = write_pack(out, inst, pack)
        sources_detail[inst] = e.pop("sources")
        index["instruments"][inst] = e
        print(f"{inst}: {len(e['notes'])} notes, {os.path.getsize(os.path.join(out, inst + '.bin')) / 1024:.0f} KB, gainDb {e.get('gainDb', 0):+.1f} (headroom + mix trim)")
    for inst in ["epiano", "pad"]:
        shutil.copyfile(os.path.join(V1, v1["instruments"][inst]["file"]), os.path.join(out, v1["instruments"][inst]["file"]))
        index["instruments"][inst] = v1["instruments"][inst]
    json.dump(index, open(os.path.join(out, "index.json"), "w"), separators=(",", ":"))
    os.makedirs(LOG_DIR, exist_ok=True)
    json.dump({"tuning": log, "sources": sources_detail}, open(os.path.join(LOG_DIR, "build-log.json"), "w"), indent=0)
    print(f"build log (per-note sources, detected tuning): {LOG_DIR}/build-log.json")
    total = sum(os.path.getsize(f) for f in glob.glob(os.path.join(out, "*")))
    print(f"total {total / 1e6:.2f} MB in {out}")


# ── Checks ───────────────────────────────────────────────────────────────

LOOP_FROM, LOOP_BEFORE_OFF, LOOP_XFADE = 1.5, 0.5, 0.3  # as in src/lib/reelSampler.ts


def sampler_onset(x):
    """reelSampler's findOnset: first |sample| > 0.002 in the first 60 ms, less 1 ms."""
    for i in range(min(len(x), int(SR * 0.06))):
        if abs(x[i]) > 0.002:
            return max(0, i - int(SR * 0.001))
    return 0


def click_score(x, i, w=64):
    """Sample-to-sample jump at i compared with the typical jump around it (≫ 1 means a click)."""
    d = np.abs(np.diff(x[max(0, i - w): i + w]))
    if len(d) < 4:
        return 0.0
    return float(np.abs(x[i] - x[i - 1]) / (np.median(d) + 1e-9)) if i > 0 else 0.0


def check(out):
    ix = json.load(open(os.path.join(out, "index.json")))
    bad, report = [], {}
    for inst, e in ix["instruments"].items():
        if inst in ("epiano", "pad"):
            continue
        _, notes = pack_notes(out, inst)
        rows = []
        for n, x in notes:
            o = sampler_onset(x)
            body = x[o:]
            r = {"midi": n["midi"], "name": n.get("name"), "vel": n.get("vel"), "seconds": round(len(x) / SR, 2),
                 "level": round(level(x, "drums" if inst == "drums" else inst), 2),
                 "peak_db": round(20 * np.log10(np.max(np.abs(x)) + 1e-12), 1),
                 "start_jump": round(float(np.max(np.abs(body[:3]))) if len(body) > 3 else 0.0, 4),
                 "end_level_db": round(20 * np.log10(np.max(np.abs(x[-int(0.01 * SR):])) + 1e-12), 1)}
            if inst != "drums":
                a, b = (0.5, 2.5) if inst == "strings" else (0.15, 1.0) if inst == "piano" else (0.1, 0.8)
                f = f0_near(x, n["midi"], a, b)
                r["cents"] = round(float(cents(f, n["midi"])), 1) if np.isfinite(f) else None
                if r["cents"] is None or abs(r["cents"]) > 10:
                    bad.append(f"{inst} {n['midi']} vel {n.get('vel')}: tuning {r['cents']} cents")
            if r["end_level_db"] > -50:
                bad.append(f"{inst} {n.get('name') or n['midi']}: ends at {r['end_level_db']} dBFS (cut off?)")
            if inst == "strings":
                hold = e["hold"]
                bsec = min(o / SR + hold - LOOP_BEFORE_OFF, len(x) / SR - 0.1)
                a_ = int((o / SR + LOOP_FROM) * SR)
                b_ = int(bsec * SR)
                xf = int(LOOP_XFADE * SR)
                y = x.copy()
                th = np.arange(xf) / xf * (np.pi / 2)
                y[b_ - xf: b_] = x[b_ - xf: b_] * np.cos(th) + x[a_ - xf: a_] * np.sin(th)
                wrap = np.concatenate([y[b_ - 256: b_], y[a_: a_ + 256]])
                r["loop_click"] = round(click_score(wrap, 256), 1)
                # The loop's crossfade moves from the level at loopEnd to the level at loopStart.
                rms_b = np.sqrt(np.mean(x[b_ - xf: b_] ** 2)); rms_a = np.sqrt(np.mean(x[a_ - xf: a_] ** 2))
                r["loop_level_step_db"] = round(float(20 * np.log10((rms_a + 1e-12) / (rms_b + 1e-12))), 2)
                if abs(r["loop_level_step_db"]) > 2:
                    bad.append(f"strings {n['midi']} vel {n.get('vel')}: level steps {r['loop_level_step_db']} dB at the loop")
                if r["loop_click"] > 8:
                    bad.append(f"strings {n['midi']} vel {n.get('vel')}: loop click score {r['loop_click']}")
            rows.append(r)
        # Level vs neighbors (same layer, same instrument).
        if inst != "drums":
            for layer in sorted(set(r["vel"] for r in rows), key=lambda v: (v is None, v)):
                rs = [r for r in rows if r["vel"] == layer]
                for k, r in enumerate(rs):
                    nb = [rs[j]["level"] for j in (k - 1, k + 1) if 0 <= j < len(rs)]
                    r["vs_neighbors_db"] = round(r["level"] - float(np.mean(nb)), 2)
                    if abs(r["vs_neighbors_db"]) > 1.5:
                        bad.append(f"{inst} {r['midi']} vel {layer}: {r['vs_neighbors_db']:+.2f} dB vs neighbors")
        report[inst] = rows
    os.makedirs(LOG_DIR, exist_ok=True)
    json.dump(report, open(os.path.join(LOG_DIR, "check-report.json"), "w"), indent=0)
    print(f"per-note report: {LOG_DIR}/check-report.json")
    for inst, rows in report.items():
        lv = [r["level"] for r in rows]
        cs = [abs(r["cents"]) for r in rows if r.get("cents") is not None]
        print(f"{inst}: {len(rows)} notes, level {min(lv):.1f}…{max(lv):.1f} dB" + (f", worst tuning {max(cs):.1f} cents" if cs else "")
              + (f", worst loop click score {max(r['loop_click'] for r in rows):.1f}" if inst == "strings" else ""))
    print("PROBLEMS:" if bad else "All notes pass.", *bad, sep="\n  ")
    return not bad


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default="/home/claude/music-src")
    ap.add_argument("--out", default="public/music-v2")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    if not os.path.exists(os.path.join(V1, "index.json")):
        sys.exit("Run from the portal root.")
    if a.check:
        sys.exit(0 if check(a.out) else 1)
    build(a.src, a.out)
