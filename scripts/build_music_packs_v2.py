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
    pad     — copied unchanged from public/music/ (no clearly better open
              source found).
  Round two (Dec 15): epiano — a real Rhodes (jRhodes3d, CC BY 4.0: credit
  required); ebass — a real electric bass (Growlybass); spic — short bowed
  strings; alternate takes on the drums and harder toms; and new colors no
  mood loads yet: violin, cello, horn, harp, upright, eguitar, timpani, hand.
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
        "paths": ["Samples/{mid,kickmic,snaremic,oh}/...", "Samples/perc/mid/{shaker,tambourine}/*", "VCSL: Idiophones/Struck Idiophones/Claps/SoloClap_vl*.wav"],
    },
    # Dec 15 (round two)
    "ebass": {
        "name": "Karoryfer Growlybass — sustained notes (Squier Jazz Bass, fingers, direct)",
        "author": "Karoryfer Samples",
        "license": "CC0 1.0",
        "url": "https://github.com/sfzinstruments/karoryfer.growlybass",
        "paths": ["sustain/*_{p,f}_rr1.wav"],
    },
    "epiano": {
        "name": "jRhodes3d — 1977 Rhodes Mark I Stage 73, mono",
        "author": "Jeff Learman",
        "license": "CC BY 4.0 for the samples when distributed (credit required); CC0 for music made with them",
        "url": "https://github.com/sfzinstruments/jlearman.jRhodes3d",
        "credit": "Electric piano samples from jRhodes3d - https://github.com/sfzinstruments/jlearman.jRhodes3d",
        "paths": ["jRhodes3d-mono/A_*_{2,4}.flac"],
    },
    "spic, violin, cello, horn, harp, timpani": {
        "name": "VS Chamber Orchestra 2: Community Edition — string sections spiccato, solo violin (arco vibrato), cello section, French horn sustain, concert harp, timpani",
        "author": "Versilian Studios LLC / Sam Gossner & Simon Dalzell (Ivy Audio)",
        "license": "CC0 1.0 (the readme asks for credit and that the samples not be sold on their own)",
        "url": "https://github.com/sgossner/VSCO-2-CE",
        "paths": ["Strings/{Cello,Viola,Violin} Section/{spic,Spic}/*", "Strings/Solo Violin/Arco Vib/*", "Strings/Harp/*", "Brass/F Horn/sus/*", "Percussion/Timpani/*"],
    },
    "upright": {
        "name": "FreePats — Upright Piano KW (2022-02-21)",
        "author": "Gonzalo and Roberto (roberto@zenvoid.org) for the FreePats project",
        "license": "CC0 1.0",
        "url": "https://github.com/freepats/upright-piano-kw",
        "paths": ["samples/*v{L,H}.flac"],
    },
    "eguitar": {
        "name": "Karoryfer Emilyguitar — clean electric guitar (flatwounds, direct)",
        "author": "Karoryfer Samples (D. Smolken)",
        "license": "CC0 1.0",
        "url": "https://github.com/sfzinstruments/karoryfer.emilyguitar",
        "paths": ["notes/*_{mp,f}_rr1.wav"],
    },
    "hand": {
        "name": "VCSL — congas, bongos, cajon, Tambourine 2, Bass Drum 1, Suspended Cymbal 1",
        "author": "Versilian Studios LLC",
        "license": "CC0 1.0",
        "url": "https://github.com/sgossner/VCSL",
        "paths": ["Membranophones/Struck Membranophones/{Conga,Bongos,Bass Drum 1}/*", "Idiophones/Struck Idiophones/{Cajon,Tambourine 2,Suspended Cymbal 1}/*"],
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
BITRATE = {"piano": "80k", "strings": "64k", "nylon": "80k", "bass": "80k", "ebass": "80k", "epiano": "80k", "spic": "64k", "drums": "96k",
           "violin": "64k", "cello": "64k", "horn": "64k", "harp": "80k", "upright": "80k", "eguitar": "80k", "timpani": "80k", "hand": "96k"}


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
MEASURE = {"piano": (0.0, 0.6), "nylon": (0.0, 0.5), "bass": (0.0, 0.35), "epiano": (0.0, 1.0), "strings": (0.5, 2.5), "pad": (0.5, 2.5), "drums": (0.0, 0.25), "ebass": (0.0, 0.35), "spic": (0.0, 0.25)}


# K-weighting's 38 Hz high-pass would make the lowest bass notes measure far
# quieter than they sound (and get boosted far too much): bass is measured flat.
FLAT = {"bass", "ebass"}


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
    for inst in ["piano", "strings", "nylon", "bass", "epiano"]:
        _, notes = pack_notes(V1, inst)
        ref[inst] = float(np.median([level(x, inst) for _, x in notes]))
    # Short strings: as loud, over their first quarter second, as v1's strings are over theirs.
    _, notes = pack_notes(V1, "strings")
    ref["spic"] = float(np.median([level(x, "spic") for _, x in notes]))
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
        # Two layers. A third (vl4, the source's loudest) was tried Dec 15: +1.3 MB
        # on every piano mood, which put Groove's first reel over 9 MB, for the
        # few notes above velocity 0.8. Left out.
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


def build_spic(src, ref, log):
    """Short bowed strings (spiccato) — cello, viola and violin sections blended as in build_strings, with
    the source's two alternate bowings. For fast string figures (Cinematic's 8th-note ostinato on v2): a
    sustain sample cut short has a soft bow attack and smears; a spiccato note starts and stops."""
    base = os.path.join(src, "VSCO-2-CE/Strings")
    sections = {
        "cello": ("Cello Section/spic", r"^spic_([A-G]#?\d)_(v\d)_RR(\d)\.wav$"),
        "viola": ("Viola Section/spic", r"^Violas_spic_([A-G]#?\d)_(v\d)_rr(\d)\.wav$"),
        "violin": ("Violin Section/Spic", r"^VlnEns_Spic_([A-G]#?\d)_(v\d)_rr(\d)\.wav$"),
    }
    have = {}  # (section, layer tag, rr) → {midi: path}
    for sec, (folder, pat) in sections.items():
        for f in glob.glob(os.path.join(base, folder, "*.wav")):
            m = re.match(pat, os.path.basename(f))
            if m:
                have.setdefault((sec, m.group(2), int(m.group(3))), {})[name_midi(m.group(1), c4=72)] = f

    def weight(sec, m):
        if sec == "cello":
            return float(np.clip((72 - m) / 12, 0, 1))
        if sec == "viola":
            return float(min(np.clip((m - 46) / 6, 0, 1), np.clip((86 - m) / 10, 0, 1)))
        return float(np.clip((m - 53) / 7, 0, 1))

    notes = []
    for m in range(40, 79, 2):
        for tag, ceil in (("v1", 0.5), ("v2", 1.0)):
            for rr in (1, 2):
                mix, used = None, []
                for sec in sections:
                    w = weight(sec, m)
                    cands = have.get((sec, tag, rr), {})
                    if w <= 0 or not cands:
                        continue
                    sm = min(cands, key=lambda k: (abs(k - m), k < m))
                    if abs(sm - m) > 4:
                        continue
                    x = aligned_mono(load(cands[sm]))
                    x = tune(x, sm, 0.05, 0.3, log=log, tag="spic " + os.path.basename(cands[sm]))
                    y = shift(x, m - sm)
                    y = y[onset(y, -30):]
                    y = y * 10 ** ((-20 - level(y, "spic")) / 20) * w
                    used.append(f"{os.path.basename(cands[sm])}{'%+d' % (m - sm) if sm != m else ''}×{w:.2f}")
                    n = int(0.9 * SR)
                    y = np.pad(y, (0, max(0, n - len(y))))[:n]
                    mix = y if mix is None else mix + y
                x = trim_fade(mix, 0.9, 0.4, fade_in=0.002)
                notes.append({"midi": m, "vel": ceil, "rr": rr - 1, "x": norm_to(x, "spic", ref["spic"]), "src": " + ".join(used)})
    return {"hold": 0.5, "release": 0.4, "notes": notes}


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


def build_ebass(src, ref, log):
    """A real electric bass (Squier Jazz Bass, fingers, direct) beside the upright: moods choose (reelMusic V2_SWAP)."""
    d = os.path.join(src, "karoryfer.growlybass/sustain")
    notes = []
    for nm in ["e2", "gb2", "a2", "c3", "eb3", "gb3", "a3", "c4", "eb4", "gb4", "a4", "c5"]:
        midi = name_midi(nm) - 12  # Growlybass names are an octave above sounding pitch (checked by pitch)
        for layer, ceil in (("p", 0.7), ("f", 1.0)):
            f = os.path.join(d, f"{nm}_{layer}_rr1.wav")
            x = load(f)[:, 0]
            x = tune(x, midi, 0.15, 1.0, log=log, tag=f"ebass {nm} {layer}")
            x = trim_fade(x, 2.6, 0.6)
            notes.append({"midi": midi, "vel": ceil, "x": norm_to(x, "bass", ref["bass"]), "src": os.path.basename(f)})
    return {"hold": 2.0, "release": 0.6, "notes": notes}


def build_epiano(src, ref, log):
    """A real Rhodes (1977 Mark I Stage 73, jRhodes3d mono) for the FluidR3 electric piano."""
    d = os.path.join(src, "jlearman.jRhodes3d/jRhodes3d-mono")
    notes = []
    for f in sorted(glob.glob(os.path.join(d, "A_*_2.flac"))):
        midi = int(os.path.basename(f)[2:5])
        if midi < 35:
            continue
        for layer, ceil in (("2", 0.55), ("4", 1.0)):
            g = f[:-7] + f"_{layer}.flac"
            x = load(g)[:, 0]
            x = tune(x, midi, 0.1, 0.8, log=log, tag="epiano " + os.path.basename(g))
            x = trim_fade(x, 4.0, 0.8)
            notes.append({"midi": midi, "vel": ceil, "x": norm_to(x, "epiano", ref["epiano"]), "src": os.path.basename(g)})
    return {"hold": 3.0, "release": 1.0, "notes": notes}


# ── New colors (Dec 15): packs no current mood loads; they cost nothing until a mood uses them ──
# No v1 counterpart to match, so each is set to one fixed K-weighted level (sustained instruments
# over their sustain, plucked/struck ones over their first 0.6 s, hits over 0.25 s), close to the
# v2 piano's and strings' stored levels, so a future mood starts from a sensible balance.
COLOR_LEVEL = {"sustain": -15.0, "pluck": -16.0, "hit": -18.0}
MEASURE_OF = {"sustain": "strings", "pluck": "piano", "hit": "drums"}


def pitched(name, items, kind, keep, fade, log, sustain=False, mono=aligned_mono, tune_win=(0.15, 1.0), hold=STR_HOLD):
    """items: [(midi, vel ceiling or None, path)] → pack notes at one level, tuned, trimmed, faded."""
    notes = []
    for midi, ceil, path in items:
        x = mono(load(path))
        x = tune(x, midi, *tune_win, log=log, tag=f"{name} {os.path.basename(path)}")
        if sustain:
            x = trim_fade(flatten_sustain(x, t1=hold), hold + STR_REL, STR_REL, fade_in=0.004)
        else:
            x = trim_fade(x, keep, fade)
        x = x * 10 ** ((COLOR_LEVEL[kind] - level(x, MEASURE_OF[kind])) / 20)
        n = {"midi": midi, "x": x, "src": os.path.basename(path)}
        if ceil is not None:
            n["vel"] = ceil
        notes.append(n)
    return notes


def build_violin(src, ref, log):
    """Solo violin, sustain with vibrato (VSCO 2 CE), p and f."""
    d = os.path.join(src, "VSCO-2-CE/Strings/Solo Violin/Arco Vib")
    items = []
    for f in sorted(glob.glob(os.path.join(d, "LLVln_ArcoVib_*_p.wav"))):
        nm = re.search(r"_([A-G]#?\d)_p\.wav$", f).group(1)
        items += [(name_midi(nm), 0.55, f), (name_midi(nm), 1.0, f.replace("_p.wav", "_f.wav"))]
    return {"hold": STR_HOLD, "release": STR_REL, "notes": pitched("violin", items, "sustain", 0, 0, log, sustain=True, tune_win=(0.5, 2.5))}


def build_cello(src, ref, log):
    """The cello section alone (VSCO 2 CE; no CC0 solo cello was found), p and f — a darker line than the ensemble."""
    d = os.path.join(src, "VSCO-2-CE/Strings/Cello Section/susvib")
    items = []
    for f in sorted(glob.glob(os.path.join(d, "susvib_*_v1_1.wav"))):
        nm = re.search(r"susvib_([A-G]#?\d)_v1_1\.wav$", f).group(1)
        items += [(name_midi(nm, c4=72), 0.55, f), (name_midi(nm, c4=72), 1.0, f.replace("_v1_1", "_v3_1"))]
    return {"hold": STR_HOLD, "release": STR_REL, "notes": pitched("cello", items, "sustain", 0, 0, log, sustain=True, tune_win=(0.5, 2.5))}


HORN_HOLD = 3.0


def build_horn(src, ref, log):
    """French horn, sustain (VSCO 2 CE), soft (v1) and loud (v3) — C2 to C4, every 3 semitones."""
    d = os.path.join(src, "VSCO-2-CE/Brass/F Horn/sus")
    items = []
    for nm in ["C1", "D#1", "G1", "A#1", "D2", "F2", "A2", "C3"]:
        m = name_midi(nm, c4=72)  # VSCO names are an octave low (checked by pitch: C1 = MIDI 36)
        items += [(m, 0.55, os.path.join(d, f"MOHorn_sus_{nm}_v1_1.wav")), (m, 1.0, os.path.join(d, f"MOHorn_sus_{nm}_v3_1.wav"))]
    # Some loud low notes are only ~4.5 s long: a shorter hold (the loop runs 1.5–2.5 s in).
    return {"hold": HORN_HOLD, "release": STR_REL, "notes": pitched("horn", items, "sustain", 0, 0, log, sustain=True, tune_win=(0.5, 2.0), hold=HORN_HOLD)}


def build_harp(src, ref, log):
    """Concert harp (VSCO 2 CE), one layer, B1–A6."""
    d = os.path.join(src, "VSCO-2-CE/Strings/Harp")
    items = []
    for f in sorted(glob.glob(os.path.join(d, "KSHarp_*.wav"))):
        m = name_midi(re.search(r"KSHarp_([A-G]#?\d)_", f).group(1))
        if 34 <= m <= 94:
            items.append((m, None, f))
    items.sort()
    return {"hold": 3.0, "release": 1.0, "notes": pitched("harp", items, "pluck", 4.0, 1.0, log, tune_win=(0.05, 0.5))}


def build_upright(src, ref, log):
    """A soft upright piano (FreePats Upright Piano KW: a Kawai in a living room), soft and hard layers, A1–C7."""
    d = os.path.join(src, "upright-piano-kw/samples")
    items = []
    for f in sorted(glob.glob(os.path.join(d, "*vL.flac"))):
        m = name_midi(os.path.basename(f)[:-7])
        if 33 <= m <= 96 and os.path.exists(f.replace("vL.flac", "vH.flac")):
            items += [(m, 0.55, f), (m, 1.0, f.replace("vL.flac", "vH.flac"))]
    items.sort()
    return {"hold": 3.0, "release": 1.0, "notes": pitched("upright", items, "pluck", 4.0, 0.8, log, tune_win=(0.1, 0.8))}


def build_eguitar(src, ref, log):
    """Clean electric guitar (Karoryfer Emilyguitar, flatwounds, direct), mp and f, E2–D6."""
    d = os.path.join(src, "karoryfer.emilyguitar/notes")
    items = []
    for f in sorted(glob.glob(os.path.join(d, "*_mp_rr1.wav"))):
        m = name_midi(os.path.basename(f).split("_")[0])
        if m >= 40:
            items += [(m, 0.55, f), (m, 1.0, f.replace("_mp_", "_f_"))]
    items.sort()
    return {"hold": 2.5, "release": 0.8, "notes": pitched("eguitar", items, "pluck", 3.0, 0.8, log, mono=lambda x: x[:, 0], tune_win=(0.1, 0.8))}


def loudest(x, win=0.5):
    """K-weighted level (dB) of the loudest `win` seconds (for swells, which start from silence)."""
    y = kweight(x)
    n = int(win * SR)
    e = np.convolve(y * y, np.ones(n) / n, mode="valid")
    return 10 * np.log10(float(e.max()) + 1e-20)


def hit_pack(entries, log):
    """entries: [(name, midi, [paths: alternates], keep, fade)] → named hits at one level, alternates as rr.
    Swells (names with "swell") are leveled on their loudest half second instead of their start."""
    notes = []
    for name, midi, paths, keep, fade in entries:
        for k, p in enumerate(paths):
            x = trim_fade(aligned_mono(load(p)), keep, fade, fade_in=0.0005)
            have = loudest(x) if "swell" in name else level(x, "drums")
            x = x * 10 ** ((COLOR_LEVEL["hit"] - have) / 20)
            n = {"name": name, "midi": midi, "x": x, "src": os.path.basename(p)}
            if len(paths) > 1:
                n["rr"] = k
            notes.append(n)
    return notes


def build_timpani(src, ref, log):
    """Timpani (VSCO 2 CE): three drums, two alternates each, and a roll — for cinematic hits."""
    d = os.path.join(src, "VSCO-2-CE/Percussion/Timpani")
    e = [("timp_lo", 30, [f"{d}/Timpani2_Hit_v3_rr1_Sum.wav", f"{d}/Timpani2_Hit_v3_rr2_Sum.wav"], 4.0, 1.5),
         ("timp_mid", 35, [f"{d}/Timpani5_Hit_v3_rr1_Sum.wav", f"{d}/Timpani5_Hit_v3_rr2_Sum.wav"], 4.0, 1.5),
         ("timp_hi", 40, [f"{d}/Timpani4_Hit_v3_rr1_Sum.wav", f"{d}/Timpani4_Hit_v3_rr2_Sum.wav"], 4.0, 1.5),
         ("timp_roll", 37, [f"{d}/Rolls/Timpani3_Roll_v3_rr1_Sum.wav"], 5.0, 1.5)]
    return {"hold": 1.5, "release": 1.0, "notes": hit_pack(e, log)}


def build_hand(src, ref, log):
    """Hand and orchestral percussion (VCSL): congas, bongos, cajon, a second tambourine, a concert bass drum, cymbal swells."""
    v = os.path.join(src, "VCSL")
    M, I = f"{v}/Membranophones/Struck Membranophones", f"{v}/Idiophones/Struck Idiophones"
    e = [("conga_hi", 62, [f"{M}/Conga/Quinto_HitN_v2_rr1_Sum.wav", f"{M}/Conga/Quinto_HitN_v2_rr2_Sum.wav"], 0.8, 0.3),
         ("conga", 63, [f"{M}/Conga/Conga_HitN_v2_rr1_Sum.wav", f"{M}/Conga/Conga_HitN_v2_rr2_Sum.wav"], 0.8, 0.3),
         ("conga_lo", 64, [f"{M}/Conga/Tumba_HitN_v2_rr1_Sum.wav", f"{M}/Conga/Tumba_HitN_v2_rr2_Sum.wav"], 0.9, 0.3),
         ("bongo_hi", 60, [f"{M}/Bongos/BongoH_Hit1_v2_rr1_Mid.wav", f"{M}/Bongos/BongoH_Hit1_v2_rr2_Mid.wav"], 0.5, 0.2),
         ("bongo_lo", 61, [f"{M}/Bongos/BongoL_Hit1_v2_rr1_Mid.wav", f"{M}/Bongos/BongoL_Hit1_v2_rr2_Mid.wav"], 0.6, 0.2),
         ("cajon_bass", 35, [f"{I}/Cajon/Cajon_hit1_mp_rr1.wav", f"{I}/Cajon/Cajon_hit1_mp_rr2.wav"], 0.6, 0.2),
         ("cajon_slap", 38, [f"{I}/Cajon/Cajon_hit3_mp_rr1.wav", f"{I}/Cajon/Cajon_hit3_mp_rr2.wav"], 0.5, 0.2),
         ("tamb2", 54, [f"{I}/Tambourine 2/Tamb2_Hit_v1_rr1_Mid.wav", f"{I}/Tambourine 2/Tamb2_Hit_v2_rr2_Mid.wav"], 0.8, 0.3),
         ("bass_drum", 36, [f"{M}/Bass Drum 1/BDrumNew_hit_v5_rr1_Sum.wav", f"{M}/Bass Drum 1/BDrumNew_hit_v5_rr2_Sum.wav"], 3.0, 1.2),
         ("cymbal_swell", 52, [f"{I}/Suspended Cymbal 1/susCymb1_cresc_2s.wav"], 3.5, 1.2),
         ("cymbal_swell_long", 57, [f"{I}/Suspended Cymbal 1/susCymb1_cresc_4s.wav"], 6.0, 1.5)]
    return {"hold": 1.5, "release": 1.0, "notes": hit_pack(e, log)}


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

    def hh(kind, vl, rr):
        return mic((f"mid/hh/mid_hh_{kind}_{vl}_rr{rr}.flac", 1.0))

    def clap(vl):
        return aligned_mono(load(os.path.join(src, f"VCSL/Idiophones/Struck Idiophones/Claps/SoloClap_{vl}.wav")))

    def perc(p):
        return mic((f"perc/mid/{p}", 1.0))

    # name → [(vel ceiling, [alternates…], keep s, fade s, source)]. The first
    # alternate of each layer is the hit of the first v2 build (Dec 14) — what
    # Charlie heard; the others take turns after it (Dec 15, "no machine gun").
    hits = [
        ("kick", [(0.75, [kick("vl2", r) for r in (1, 2, 3, 4)], 0.6, 0.25, "kick snoff vl2 rr1-4 (kick mic + mid pair)"),
                  (1.0, [kick("vl3", r) for r in (1, 2, 3, 4)], 0.6, 0.25, "kick snoff vl3 rr1-4")]),
        ("kick2", [(None, [kick("vl2", 2)], 0.6, 0.25, "kick snoff vl2 rr2")]),
        ("snare", [(0.3, [snare("center", v) for v in ("vl10", "vl9", "vl11")], 0.55, 0.25, "snare center vl10/9/11 (snare mic + mid pair)"),
                   (1.0, [snare("center", v) for v in ("vl20", "vl19", "vl21")], 0.55, 0.25, "snare center vl20/19/21")]),
        ("rim", [(None, [snare("crossstick", v) for v in ("vl8", "vl7", "vl9")], 0.5, 0.2, "snare cross-stick vl8/7/9")]),
        ("snap", [(None, [clap(v) for v in ("vl2", "vl3", "vl1")], 0.4, 0.15, "VCSL SoloClap vl2/3/1")]),
        ("hat", [(0.3, [hh("closed", "vl2", r) for r in (1, 2, 3, 4)], 0.3, 0.1, "hi-hat closed vl2 rr1-4"),
                 (1.0, [hh("closed", "vl3", r) for r in (1, 2, 3, 4)], 0.3, 0.1, "hi-hat closed vl3 rr1-4")]),
        ("hat_open", [(None, [hh("open", "vl2", 1)], 1.6, 0.6, "hi-hat open vl2")]),
        # A shaker's strokes alternate down / up.
        ("shaker", [(None, [perc(f"shaker/LShaker_Shake1{d}_rr{r}_Mid.wav") for r, d in ((1, "D"), (1, "U"), (2, "D"), (2, "U"))], 0.6, 0.2, "VSCO 2 Pro shaker, down/up strokes")]),
        ("ride", [(None, [mic(("mid/ride/mid_ride_ride_vl2_rr1.flac", 1.0))], 2.0, 1.0, "ride vl2")]),
        ("tom_lo", [(None, [mic(("mid/ltom/mid_ltom_center_vl8.flac", 1.0))], 1.2, 0.5, "low tom center vl8")]),
        ("tom_hi", [(None, [mic(("mid/htom/mid_htom_center_vl8.flac", 1.0))], 1.0, 0.4, "high tom center vl8")]),
        ("crash", [(None, [mic(("mid/crash/mid_crash_crash_vl2_rr1.flac", 1.0))], 3.0, 1.4, "crash vl2")]),
        ("tamb", [(None, [perc(f"tambourine/Tamb1_Shake_rr{r}_Mid.wav") for r in (1, 2, 3, 4)], 1.0, 0.4, "VSCO 2 Pro tambourine rr1-4")]),
        # Harder toms, mid pair + overheads (Dec 15) — for Cinematic's tom drive on v2 (reelMusic
        # V2_MIX hitSwap): the vl8 mid-pair toms above have 13 dB less 2–6 kHz than v1's GM toms,
        # and the drive lost its edge. Same level as tom_lo / tom_hi.
        ("tom_lo_hard", [(None, [mic((f"mid/ltom/mid_ltom_center_{v}.flac", 1.0), (f"oh/ltom/oh_ltom_center_{v}.flac", 1.0)) for v in ("vl13", "vl12", "vl14")], 1.2, 0.5, "low tom center vl13/12/14 (mid pair + overheads)")]),
        ("tom_hi_hard", [(None, [mic((f"mid/htom/mid_htom_center_{v}.flac", 1.0), (f"oh/htom/oh_htom_center_{v}.flac", 1.0)) for v in ("vl13", "vl12", "vl14")], 1.0, 0.4, "high tom center vl13/12/14 (mid pair + overheads)")]),
    ]
    gm = {"kick": 36, "kick2": 35, "snare": 38, "rim": 37, "snap": 39, "hat": 42, "hat_open": 46, "shaker": 82, "ride": 51, "tom_lo": 45, "tom_hi": 48, "crash": 49, "tamb": 54,
          "tom_lo_hard": 45, "tom_hi_hard": 48}
    notes = []
    for name, layers in hits:
        for ceil, alts, keep, fo, what in layers:
            for k, x in enumerate(alts):
                x = trim_fade(x, keep, fo, fade_in=0.0005)
                x = norm_to(x, "drums", ref["drums"][name.replace("_hard", "")] + HIT_TRIM_DB.get(name, 0.0))
                n = {"name": name, "midi": gm[name], "x": x, "src": f"{what} [{k + 1}/{len(alts)}]"}
                if ceil is not None:
                    n["vel"] = ceil
                if len(alts) > 1:
                    n["rr"] = k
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


def SORT(n):
    """Index order: by pitch/name, then layer, then alternate (the sampler takes the first match)."""
    return (n["midi"], n.get("name", ""), n.get("vel", 0), n.get("rr", 0))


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
    for n in sorted(pack["notes"], key=SORT):
        data = encode(n["x"], BITRATE[inst])
        e = {"midi": n["midi"], "offset": len(blob), "length": len(data), "seconds": round(len(n["x"]) / SR, 2)}
        if "name" in n:
            e = {"name": n["name"], **e}
        if "vel" in n:
            e["vel"] = n["vel"]
        if "rr" in n:
            e["rr"] = n["rr"]
        notes.append(e)
        blob += data
    open(os.path.join(out, f"{inst}.bin"), "wb").write(blob)
    e = {"file": f"{inst}.bin", "hold": pack["hold"], "release": pack["release"], "notes": notes}
    gain = head + PACK_TRIM_DB.get(inst, 0.0)
    if abs(gain) > 1e-6:
        e["gainDb"] = round(gain, 2)
    return {**e,
            "sources": [n["src"] for n in sorted(pack["notes"], key=SORT)]}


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
                       "Every pack is CC0 1.0 (public domain dedication) except: epiano — jRhodes3d samples, CC BY 4.0 "
                       "when the samples are distributed (credit below required; music made with them is CC0); "
                       "pad — rendered from FluidR3_GM.sf2 by Frank Wen (MIT), unchanged from v1.",
            "sources": [dict(instrument=k, **{a: b for a, b in v.items() if a != "paths"}) for k, v in SOURCES.items()]
            + [{"instrument": "pad", "name": "FluidR3_GM.sf2 (Pad 2 warm), copied from public/music/", "author": "Frank Wen", "license": "MIT"}],
            "credit": "Instrument samples: Versilian Studios (VCSL, VS Chamber Orchestra 2 CE), Karoryfer Samples (Meatbass, Growlybass, "
                      "Emilyguitar, Virtuosity Drums), FreePats (Spanish Classical Guitar, Upright Piano KW), Frank Wen (FluidR3). "
                      "Electric piano samples from jRhodes3d - https://github.com/sfzinstruments/jlearman.jRhodes3d",
            "credit_required": ["jRhodes3d (CC BY 4.0): the epiano pack — the credit line above, wherever the Portal shows credits"],
        },
        "instruments": {},
    }
    log = []
    builders = {"piano": build_piano, "strings": build_strings, "nylon": build_nylon, "bass": build_bass, "ebass": build_ebass,
                "epiano": build_epiano, "spic": build_spic, "drums": build_drums,
                # New colors — no current mood loads these.
                "violin": build_violin, "cello": build_cello, "horn": build_horn, "harp": build_harp,
                "upright": build_upright, "eguitar": build_eguitar, "timpani": build_timpani, "hand": build_hand}
    sources_detail = {}
    for inst, fn in builders.items():
        pack = fn(src, ref, log)
        e = write_pack(out, inst, pack)
        sources_detail[inst] = e.pop("sources")
        index["instruments"][inst] = e
        print(f"{inst}: {len(e['notes'])} notes, {os.path.getsize(os.path.join(out, inst + '.bin')) / 1024:.0f} KB, gainDb {e.get('gainDb', 0):+.1f} (headroom + mix trim)")
    for inst in ["pad"]:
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


# How each pack is checked: hit kits (no pitch), looped sustains (loop checks), the rest by pitch.
HIT_PACKS = {"drums", "timpani", "hand"}
LOOP_PACKS = {"strings", "violin", "cello", "horn"}
# Which measuring window each pack's level is checked with.
CHECK_MEASURE = {"violin": "strings", "cello": "strings", "horn": "strings", "harp": "piano", "upright": "piano", "eguitar": "piano", "timpani": "drums", "hand": "drums"}
# Pitch window (s after onset) for the tuning check.
PITCH_WIN = {"strings": (0.5, 2.5), "violin": (0.5, 2.5), "cello": (0.5, 2.5), "horn": (0.5, 2.0), "piano": (0.15, 1.0), "spic": (0.05, 0.3), "harp": (0.05, 0.5)}


def check(out):
    ix = json.load(open(os.path.join(out, "index.json")))
    bad, report = [], {}
    for inst, e in ix["instruments"].items():
        if inst == "pad":
            continue
        _, notes = pack_notes(out, inst)
        rows = []
        for n, x in notes:
            o = sampler_onset(x)
            body = x[o:]
            r = {"midi": n["midi"], "name": n.get("name"), "vel": n.get("vel"), "seconds": round(len(x) / SR, 2),
                 "level": round(level(x, CHECK_MEASURE.get(inst, inst)), 2),
                 "peak_db": round(20 * np.log10(np.max(np.abs(x)) + 1e-12), 1),
                 "start_jump": round(float(np.max(np.abs(body[:3]))) if len(body) > 3 else 0.0, 4),
                 "end_level_db": round(20 * np.log10(np.max(np.abs(x[-int(0.01 * SR):])) + 1e-12), 1)}
            if inst not in HIT_PACKS:
                a, b = PITCH_WIN.get(inst, (0.1, 0.8))
                f = f0_near(x, n["midi"], a, b)
                r["cents"] = round(float(cents(f, n["midi"])), 1) if np.isfinite(f) else None
                if r["cents"] is None or abs(r["cents"]) > 10:
                    bad.append(f"{inst} {n['midi']} vel {n.get('vel')}: tuning {r['cents']} cents")
            if r["end_level_db"] > -50:
                bad.append(f"{inst} {n.get('name') or n['midi']}: ends at {r['end_level_db']} dBFS (cut off?)")
            if inst in LOOP_PACKS:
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
                    bad.append(f"{inst} {n['midi']} vel {n.get('vel')}: level steps {r['loop_level_step_db']} dB at the loop")
                if r["loop_click"] > 8:
                    bad.append(f"{inst} {n['midi']} vel {n.get('vel')}: loop click score {r['loop_click']}")
            rows.append(r)
        # Level vs neighbors (same layer, same instrument).
        if inst not in HIT_PACKS:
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
              + (f", worst loop click score {max(r['loop_click'] for r in rows):.1f}" if inst in LOOP_PACKS else ""))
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
