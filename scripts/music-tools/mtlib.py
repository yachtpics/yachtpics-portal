"""Shared helpers for the v2 music pack build and its checks (no repo imports)."""
import numpy as np
import soundfile as sf
from scipy import signal

SR = 44100


def load(path, sr=SR, mono="mid"):
    """Read a sample as float64; resample to `sr`; return (mono, stereo) arrays."""
    x, fsr = sf.read(path, dtype="float64", always_2d=True)
    if fsr != sr:
        g = np.gcd(int(fsr), int(sr))
        x = signal.resample_poly(x, sr // g, fsr // g, axis=0)
    if x.shape[1] == 1:
        m = x[:, 0]
    elif mono == "left":
        m = x[:, 0]
    elif mono == "right":
        m = x[:, 1]
    else:
        m = x.mean(axis=1)
    return m, x


def kweight(x, sr=SR):
    """ITU-R BS.1770 K-weighting (shelf + RLB high-pass), any sample rate."""
    # Stage 1: high shelf (+4 dB, ~1.68 kHz)
    f0, G, Q = 1681.974450955533, 3.999843853973347, 0.7071752369554196
    K = np.tan(np.pi * f0 / sr)
    Vh = 10 ** (G / 20)
    Vb = Vh ** 0.4996667741545416
    a0 = 1 + K / Q + K * K
    b = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0]
    a = [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    y = signal.lfilter(b, a, x)
    # Stage 2: high-pass ~38 Hz
    f0, Q = 38.13547087602444, 0.5003270373238773
    K = np.tan(np.pi * f0 / sr)
    a0 = 1 + K / Q + K * K
    b = [1, -2, 1]
    a = [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    return signal.lfilter(b, a, y)


def kdb(x, sr=SR, a=0.0, b=1.0):
    """K-weighted RMS level (dB) of x[a:b] seconds (weighting run over the whole thing)."""
    y = kweight(x, sr)
    s = y[int(a * sr): int(b * sr)]
    if len(s) == 0:
        return -120.0
    return 10 * np.log10(np.mean(s * s) + 1e-20)


def onset(x, sr=SR, thr_db=-40.0):
    """First sample within thr_db of the peak (rel.), backed off 2 ms."""
    pk = np.max(np.abs(x)) + 1e-12
    thr = pk * 10 ** (thr_db / 20)
    idx = np.nonzero(np.abs(x) > thr)[0]
    i = idx[0] if len(idx) else 0
    return max(0, i - int(0.002 * sr))


def yin_f0(x, sr=SR, fmin=25.0, fmax=2200.0):
    """Median YIN f0 over frames (simple, robust enough for single notes)."""
    import librosa
    f = librosa.yin(x.astype(np.float32), fmin=fmin, fmax=fmax, sr=sr, frame_length=8192 if fmin < 50 else 4096)
    f = f[np.isfinite(f)]
    return float(np.median(f)) if len(f) else float("nan")


def cents_off(f, midi):
    return 1200 * np.log2(f / (440.0 * 2 ** ((midi - 69) / 12)))


def midi_of(f):
    return 69 + 12 * np.log2(f / 440.0)


def pitch_shift_resample(x, semis):
    """Shift by resampling (changes length), like a sampler's playbackRate."""
    if abs(semis) < 1e-9:
        return x.copy()
    rate = 2 ** (semis / 12)
    n = int(round(len(x) / rate))
    t = np.arange(n) * rate
    return np.interp(t, np.arange(len(x)), x)


def fade(x, sr, fin=0.0, fout=0.0):
    y = x.copy()
    if fin > 0:
        n = min(len(y), int(fin * sr))
        y[:n] *= np.linspace(0, 1, n)
    if fout > 0:
        n = min(len(y), int(fout * sr))
        y[len(y) - n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    return y


NAMES = {"C": 0, "C#": 1, "DB": 1, "D": 2, "D#": 3, "EB": 3, "E": 4, "F": 5, "F#": 6, "GB": 6, "G": 7, "G#": 8, "AB": 8, "A": 9, "A#": 10, "BB": 10, "B": 11}


def name_to_midi(name, c4=60):
    import re
    m = re.match(r"^([A-Ga-g])([#b]?)(-?\d+)$", name)
    if not m:
        raise ValueError(name)
    pc = NAMES[(m.group(1) + m.group(2)).upper().replace("B", "B") if m.group(2) != "b" else m.group(1).upper() + "B"]
    octv = int(m.group(3))
    return pc + 12 * (octv + 1) + (c4 - 60)
