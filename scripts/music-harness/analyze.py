"""Analysis helpers for the harness renders.

  python3 analyze.py loud <wav>               ffmpeg ebur128 integrated + true peak
  python3 analyze.py notes <notes.json> <a> <b>  scheduled nylon notes/s in [a,b), drums in sections
  python3 analyze.py env <wav> [win]          RMS per window (dBFS)
  python3 analyze.py onsets <wav> <a> <b>     spectral-flux onsets/s in [a,b) and median decay
"""
import json, subprocess, sys, re
import numpy as np
from scipy.io import wavfile


def loud(path):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True)
    t = r.stderr
    summ = t[t.rfind("Summary:"):]
    i = re.search(r"I:\s+(-?[\d.]+) LUFS", summ)
    p = re.search(r"Peak:\s+(-?[\d.inf]+) dBFS", summ)
    return float(i.group(1)), float(p.group(1))


def read(path):
    sr, x = wavfile.read(path)
    x = x.astype(np.float64)
    if x.dtype != np.float32 and np.abs(x).max() > 2:
        x /= 2 ** 31 if np.abs(x).max() > 2 ** 24 else 2 ** 23
    return sr, x


def env(path, win=1.0):
    sr, x = read(path)
    m = x.mean(axis=1) if x.ndim > 1 else x
    n = int(sr * win)
    out = []
    for i in range(0, len(m) - n + 1, n):
        r = np.sqrt(np.mean(m[i:i + n] ** 2)) + 1e-12
        out.append(round(20 * np.log10(r), 1))
    return out


def onsets(path, a, b):
    sr, x = read(path)
    m = x.mean(axis=1) if x.ndim > 1 else x
    seg = m[int(a * sr):int(b * sr)]
    hop, nfft = 256, 1024
    frames = 1 + (len(seg) - nfft) // hop
    w = np.hanning(nfft)
    S = np.array([np.abs(np.fft.rfft(seg[i * hop:i * hop + nfft] * w)) for i in range(frames)])
    S = np.log1p(100 * S)
    flux = np.maximum(0, np.diff(S, axis=0)).sum(axis=1)
    thr = np.median(flux) + 1.0 * np.std(flux)
    peaks = [i for i in range(1, len(flux) - 1) if flux[i] > thr and flux[i] >= flux[i - 1] and flux[i] > flux[i + 1]]
    # merge peaks closer than 50 ms
    out = []
    for p in peaks:
        if not out or (p - out[-1]) * hop / sr > 0.05:
            out.append(p)
    return len(out) / (b - a)


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "loud":
        print(loud(sys.argv[2]))
    elif cmd == "env":
        print(env(sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 1.0))
    elif cmd == "onsets":
        print(round(onsets(sys.argv[2], float(sys.argv[3]), float(sys.argv[4])), 2))
    elif cmd == "notes":
        ns = json.load(open(sys.argv[2]))
        a, b = float(sys.argv[3]), float(sys.argv[4])
        by = {}
        for n in ns:
            if a <= n["at"] < b:
                by[n["i"]] = by.get(n["i"], 0) + 1
        print({k: round(v / (b - a), 2) for k, v in sorted(by.items())})
