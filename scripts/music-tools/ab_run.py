"""Render the A/B pairs (current packs vs v2 packs), level-match them, encode m4a, and measure.

  python3 -I ab_run.py render         # raw renders + per-bus solos into /tmp/ab
  python3 -I ab_run.py match          # level-matched wav + m4a into /home/claude/out/ab
  python3 -I ab_run.py measure        # JSON report → /home/claude/out/ab/measurements.json
"""
import json, os, subprocess, sys, re
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import soundfile as sf
sys.path.insert(0, "/home/claude/music-tools")
from mtlib import kweight

H = "/home/claude/music-harness"
RAW = os.environ.get("AB_RAW", "/tmp/ab")
OUT = os.environ.get("AB_OUT", "/home/claude/out/ab")
MOODS = os.environ.get("AB_MOODS", "calm,elegant,cinematic,upbeat,coastal").split(",")
ARGS = ["1", "30", "26.5", "4.2,8.7,13.1,17.6,22.0"]
BUSES = ["bed", "strings", "keys", "guitar", "bells", "bass", "kit", "perc", "pluck"]
ENG = {"current": ("main", "debug"), "v2": ("mainv2", "debugv2")}


def run(bundle, out, mood, env=None):
    e = dict(os.environ)
    e.update(env or {})
    r = subprocess.run(["node", f"{H}/dist/ab-{bundle}.cjs", out, mood] + ARGS, capture_output=True, text=True, env=e, cwd=H)
    if r.returncode:
        raise RuntimeError(r.stderr[-2000:])
    return json.loads(r.stdout.strip().splitlines()[-1])


def render():
    os.makedirs(RAW, exist_ok=True)
    jobs = []
    only = os.environ.get("ENGINES", "current,v2").split(",")
    for m in MOODS:
        for eng, (full, dbg) in ENG.items():
            if eng not in only:
                continue
            jobs.append((full, f"{RAW}/{m}_{eng}_raw.wav", m, None))
            jobs.append((dbg, f"{RAW}/{m}_{eng}_probe_all.wav", m, {"PROBE": "1"}))
            jobs.append((dbg, f"{RAW}/{m}_{eng}_probe_none.wav", m, {"PROBE": "1", "SOLO": "__none__"}))
            for b in BUSES:
                jobs.append((dbg, f"{RAW}/{m}_{eng}_probe_{b}.wav", m, {"PROBE": "1", "SOLO": b}))
    with ThreadPoolExecutor(2) as ex:
        res = list(ex.map(lambda j: (j[1], run(*j)), jobs))
    old = json.load(open(f"{RAW}/renders.json")) if os.path.exists(f"{RAW}/renders.json") else {}
    old.update({k: v for k, v in res})
    json.dump(old, open(f"{RAW}/renders.json", "w"), indent=0)
    print("rendered", len(res))


def ebur(path):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True)
    t = r.stderr[r.stderr.rfind("Summary:"):]
    i = float(re.search(r"I:\s+(-?[\d.]+) LUFS", t).group(1))
    p = float(re.search(r"Peak:\s+(-?[\d.inf]+) dBFS", t).group(1))
    lra = float(re.search(r"LRA:\s+(-?[\d.]+) LU", t).group(1))
    return i, p, lra


def match():
    os.makedirs(OUT, exist_ok=True)
    rows = {}
    for m in MOODS:
        a, sr = sf.read(f"{RAW}/{m}_current_raw.wav")
        b, _ = sf.read(f"{RAW}/{m}_v2_raw.wav")
        la, pa, _ = ebur(f"{RAW}/{m}_current_raw.wav")
        lb, pb, _ = ebur(f"{RAW}/{m}_v2_raw.wav")
        target = min(la, lb)  # bring the louder one down to the quieter one
        ga, gb = target - la, target - lb
        # True peak under -1 dBTP for both (same extra cut on both keeps them matched).
        extra = min(0.0, -1.2 - (pa + ga), -1.2 - (pb + gb))
        ga += extra
        gb += extra
        for tag, x, g in (("current", a, ga), ("v2", b, gb)):
            p = f"{OUT}/{m}_{tag}.wav"
            sf.write(p, x * 10 ** (g / 20), sr, subtype="PCM_24")
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", p, "-c:a", "aac", "-b:a", "256k", p[:-4] + ".m4a"], check=True)
        rows[m] = {"raw_lufs": {"current": la, "v2": lb}, "raw_tp": {"current": pa, "v2": pb}, "gain_db": {"current": round(ga, 2), "v2": round(gb, 2)}}
        print(m, rows[m])
    json.dump(rows, open(f"{OUT}/match.json", "w"), indent=1)


def kpow(path, minus=None):
    """K-weighted mean-square power; with `minus`, of the sample-wise difference
    (the probe renders are linear — no saturation, compressor or level pass — so
    solo(bus) − solo(nothing) is exactly that bus)."""
    x, sr = sf.read(path)
    if minus is not None:
        x = x - sf.read(minus)[0]
    if x.ndim == 1:
        x = x[:, None]
    p = 0.0
    for ch in range(x.shape[1]):
        y = kweight(x[:, ch], sr)
        p += float(np.mean(y * y))
    return p


def bands(path):
    x, sr = sf.read(path)
    m = x.mean(axis=1) if x.ndim > 1 else x
    n = 8192
    win = np.hanning(n)
    spec = np.zeros(n // 2 + 1)
    for i in range(0, len(m) - n, n // 2):
        f = np.fft.rfft(m[i:i + n] * win)
        spec += np.abs(f) ** 2
    freqs = np.fft.rfftfreq(n, 1 / sr)
    tot = spec[freqs >= 20].sum()
    cen = float((freqs * spec)[freqs >= 20].sum() / tot)
    edges = [(20, 120), (120, 500), (500, 2000), (2000, 6000), (6000, sr / 2)]
    share = [float(spec[(freqs >= lo) & (freqs < hi)].sum() / tot * 100) for lo, hi in edges]
    return round(cen, 0), [round(s, 1) for s in share]


def measure():
    rep = {"match": json.load(open(f"{OUT}/match.json")), "moods": {}}
    for m in MOODS:
        d = {}
        for eng in ENG:
            p = f"{OUT}/{m}_{eng}.wav"
            i, tp, lra = ebur(p)
            cen, sh = bands(p)
            allp = kpow(f"{RAW}/{m}_{eng}_probe_all.wav")
            nonep = kpow(f"{RAW}/{m}_{eng}_probe_none.wav")
            busdb = {}
            for b in BUSES:
                bp = kpow(f"{RAW}/{m}_{eng}_probe_{b}.wav", f"{RAW}/{m}_{eng}_probe_none.wav")
                if bp > allp * 1e-5:
                    busdb[b] = round(10 * np.log10(bp / allp), 1)
            busdb["(unbussed: sub, riser, synth voices)"] = round(10 * np.log10(nonep / allp), 1) if nonep > 0 else None
            d[eng + "_abs_bus_db"] = {b: round(10 * np.log10(kpow(f"{RAW}/{m}_{eng}_probe_{b}.wav", f"{RAW}/{m}_{eng}_probe_none.wav") + 1e-20), 1) for b in BUSES}
            d[eng] = {"lufs": i, "true_peak": tp, "lra": lra, "centroid_hz": cen, "band_share_pct": dict(zip(["<120", "120-500", "500-2k", "2k-6k", ">6k"], sh)), "bus_vs_mix_db": busdb}
        rep["moods"][m] = d
    json.dump(rep, open(f"{OUT}/measurements.json", "w"), indent=1)
    for m, d in rep["moods"].items():
        print("==", m)
        for eng, r in d.items():
            if eng.endswith("_abs_bus_db"):
                continue
            print(f"  {eng:8s} LUFS {r['lufs']:6.1f} TP {r['true_peak']:5.1f} LRA {r['lra']:4.1f} centroid {r['centroid_hz']:6.0f} bands {list(r['band_share_pct'].values())}")
            print(f"           buses {r['bus_vs_mix_db']}")


if __name__ == "__main__":
    {"render": render, "match": match, "measure": measure}[sys.argv[1]]()
