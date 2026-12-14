"""Side-by-side numbers for a lively mood render (Sunlit vs Sail).

  python3 compare.py <mood> <seed> <dur> <endCard> <cuts>

Renders with the debug bundle (notes logged; buses soloed with pre-level,
pre-saturation PROBE renders) and prints JSON.
"""
import json, os, subprocess, sys
import numpy as np
from scipy.signal import lfilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import analyze

H = os.path.dirname(os.path.abspath(__file__))
NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']


def render(mood, seed, dur, end, cuts, out, env=None):
    e = dict(os.environ)
    e.update(env or {})
    r = subprocess.run(["node", f"{H}/dist/render-debug.cjs", out, mood, str(seed), str(dur), str(end), cuts], capture_output=True, text=True, env=e)
    if r.returncode:
        raise SystemExit(r.stderr)
    return json.loads(r.stdout)


def kweight(x, sr):
    b1 = [1.53512485958697, -2.69169618940638, 1.19839281085285]; a1 = [1, -1.69065929318241, 0.73248077421585]
    b2 = [1, -2, 1]; a2 = [1, -1.99004745483398, 0.99007225036621]
    return lfilter(b2, a2, lfilter(b1, a1, x, axis=0), axis=0)


def lufs(x, sr, wins):
    y = kweight(x, sr)
    ms = 0.0; n = 0
    for a, b in wins:
        seg = y[int(a * sr):int(b * sr)]
        ms += (seg ** 2).sum(axis=0).sum(); n += len(seg)
    return -0.691 + 10 * np.log10(max(ms / max(n, 1), 1e-12))


def roman(root, pad, minor):
    if minor:
        t = {0: 'i', 2: 'ii°', 3: 'III', 5: 'iv', 7: 'v', 8: 'VI', 10: 'VII'}
    else:
        t = {0: 'I', 2: 'ii', 4: 'iii', 5: 'IV', 7: 'V', 9: 'vi', 10: 'bVII'}
    r = t.get(root, f'?{root}')
    q = {'3-7-10-14': '9', '4-7-11-14': 'maj9', '4-7-14': 'add9', '5-7-10-14': '9sus', '3-7-10': '7', '4-7-11': 'maj7', '3-7': '', '4-7': ''}.get(pad, '(' + pad + ')')
    if r.endswith('sus') or (minor and root == 10 and pad.startswith('5')):
        pass
    return r + q


def main():
    mood, seed, dur, end, cuts = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), sys.argv[5]
    tmp = f"/tmp/cmp_{mood}_{seed}"
    notes_file = tmp + "_notes.json"
    d = render(mood, seed, dur, end, cuts, tmp + ".wav", {"NOTES_OUT": notes_file})
    info = json.loads(d["debug"][0])
    ns = json.load(open(notes_file))
    P = info["livePlan"]; E = info["E"]
    bar = 240 / info["bpm"]
    full = [(P["d1"], P["bk"]), (P["d2"], E - bar)]
    full = [(a, b) for a, b in full if b - a > 0.5]
    minor = mood in ("sunlit",)
    I, TP = analyze.loud(tmp + ".wav")
    # chords
    segs = info["segs"]
    seq = [roman(s["root"], s["pad"], minor) for s in segs]
    # plain major triads from I/IV/V (in the relative-major sense for a minor key)
    def plain_major(s):
        return s["pad"] in ("4-7", "4-7-12")
    bars = {}
    for s in segs[:-1]:
        b = int(np.floor((s["t"] - info["firstBar"]) / bar + 1e-6))
        bars.setdefault(b, []).append(s)
    both_plain = sum(1 for v in bars.values() if len(v) >= 2 and all(plain_major(s) for s in v[:2]))
    # buses (pre-level, pre-saturation), relative to the whole mix, over the full sections
    probe_all = render(mood, seed, dur, end, cuts, tmp + "_all.wav", {"PROBE": "1"})
    sr, xall = analyze.read(tmp + "_all.wav")
    Lall = lufs(xall, sr, full)
    buses = {}
    # Soloing a bus leaves what goes straight to the master (the sine sub / 808,
    # the noise risers): render that alone and subtract it (the PROBE path is linear).
    render(mood, seed, dur, end, cuts, tmp + "_none.wav", {"PROBE": "1", "SOLO": "__none"})
    _, xnone = analyze.read(tmp + "_none.wav")
    buses["direct (sine sub, risers)"] = round(lufs(xnone, sr, full) - Lall, 1)
    names = {"strings": "strings bus (pad + strings)", "keys": "keys bus (chords)", "pluck": "pluck bus (hook)"}
    for bus in ["pluck", "keys", "strings", "guitar", "bass", "kit", "perc", "bells"]:
        render(mood, seed, dur, end, cuts, tmp + f"_{bus}.wav", {"PROBE": "1", "SOLO": bus})
        _, xb = analyze.read(tmp + f"_{bus}.wav")
        xb = xb - xnone
        if np.abs(xb).max() < 1e-6:
            continue
        buses[names.get(bus, bus)] = round(lufs(xb, sr, full) - Lall, 1)
    # spectrum of the final mix over the full sections
    _, x = analyze.read(tmp + ".wav")
    m = x.mean(axis=1)
    seg = np.concatenate([m[int(a * sr):int(b * sr)] for a, b in full])
    nfft = 8192; w = np.hanning(nfft); acc = np.zeros(nfft // 2 + 1)
    for i in range(0, len(seg) - nfft, nfft // 2):
        acc += np.abs(np.fft.rfft(seg[i:i + nfft] * w)) ** 2
    f = np.fft.rfftfreq(nfft, 1 / sr)
    tot = acc.sum()
    bands = {"<120": (0, 120), "120-500": (120, 500), "500-2k": (500, 2000), "2k-6k": (2000, 6000), ">6k": (6000, 1e9)}
    spec = {k: round(100 * acc[(f >= lo) & (f < hi)].sum() / tot, 1) for k, (lo, hi) in bands.items()}
    centroid = round(float((f * acc).sum() / tot))
    # lead and piano
    lead_name = "pluck" if any(n["i"] == "pluck" for n in ns) else "synthlead"
    lead = sorted([n for n in ns if n["i"] == lead_name], key=lambda n: n["at"])
    def stats(lst, wins):
        ms = [n["m"] for n in lst]
        if not ms:
            return None
        inwin = sum(1 for n in lst if any(a <= n["at"] < b for a, b in wins))
        span = sum(b - a for a, b in wins)
        return {"lowest": min(ms), "highest": max(ms), "median": float(np.median(ms)), "notes_per_s_full": round(inwin / span, 2), "count": len(ms)}
    piano = [n for n in ns if n["i"] == "piano"]
    # runs of 5+ in one direction, steps all <=2 (scale) or all 3-4 (triad), notes < 0.5 s apart
    runs = 0
    def check(seq):
        nonlocal runs
        i = 0
        while i < len(seq) - 4:
            j = i
            dirn = 0; kind = None
            while j + 1 < len(seq):
                dm = seq[j + 1]["m"] - seq[j]["m"]
                if seq[j + 1]["at"] - seq[j]["at"] > 0.5 or dm == 0:
                    break
                k = "scale" if abs(dm) <= 2 else "triad" if abs(dm) <= 4 else None
                s = np.sign(dm)
                if k is None or (dirn and s != dirn) or (kind and k != kind):
                    break
                dirn = s; kind = k; j += 1
            if j - i + 1 >= 5:
                runs += 1; i = j
            else:
                i += 1
    check(lead)
    out = {
        "mood": mood, "seed": seed, "LUFS": I, "truePeak_dBTP": TP, "bpm": info["bpm"],
        "key": NAMES[info["tonicPc"]] + (" minor" if minor else " major"),
        "sections": {k: round(v, 2) for k, v in P.items()}, "fullWindows": [(round(a, 2), round(b, 2)) for a, b in full],
        "chords": " ".join(seq),
        "busesVsMix_LU": buses, "spectrum_pct": spec, "centroid_Hz": centroid,
        "lead": stats(lead, full), "leadVoice": lead_name, "piano": stats(piano, full),
        "nursery": {
            "lead_above_C5_pct": round(100 * sum(1 for n in lead if n["m"] > 72) / max(1, len(lead)), 1),
            "bars_both_plain_major_triads": f"{both_plain}/{len(bars)}",
            "runs_5plus": runs,
        },
    }
    print(json.dumps(out, indent=1))


main()
