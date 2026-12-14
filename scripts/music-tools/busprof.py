"""Per-bus profile of a mood render with a debug bundle: bus level vs mix, bus bands, wet (reverb+delay) share."""
import os, sys, json, subprocess, numpy as np, soundfile as sf
sys.path.insert(0, "/home/claude/music-tools")
from ab_run import kpow
H = "/home/claude/music-harness"; A = ["1", "30", "26.5", "4.2,8.7,13.1,17.6,22.0"]
BUSES = ["strings", "keys", "bass", "kit", "perc", "pluck", "bells", "guitar"]
def render(bundle, out, mood, env):
    e = dict(os.environ); e.update(env)
    subprocess.run(["node", f"{H}/dist/ab-{bundle}.cjs", out, mood] + A, check=True, capture_output=True, env=e, cwd=H)
def bands(x, sr):
    m = x.mean(1); n = 8192; w = np.hanning(n); spec = np.zeros(n // 2 + 1)
    for i in range(0, len(m) - n, n // 2): spec += np.abs(np.fft.rfft(m[i:i + n] * w)) ** 2
    f = np.fft.rfftfreq(n, 1 / sr)
    return [round(10 * np.log10(spec[(f >= a) & (f < b)].sum() + 1e-20), 1) for a, b in [(20, 120), (120, 250), (250, 500), (500, 2000), (2000, 6000), (6000, 24000)]]
def profile(bundle, mood, tag):
    d = f"/tmp/bp/{tag}"; os.makedirs(d, exist_ok=True)
    render(bundle, f"{d}/all.wav", mood, {"PROBE": "1"})
    render(bundle, f"{d}/none.wav", mood, {"PROBE": "1", "SOLO": "__none__"})
    render(bundle, f"{d}/dry.wav", mood, {"PROBE": "1", "NOFX": "1"})
    allp = kpow(f"{d}/all.wav")
    out = {"wet_vs_mix_db": round(10 * np.log10(kpow(f"{d}/all.wav", f"{d}/dry.wav") / allp), 1)}
    none, sr = sf.read(f"{d}/none.wav")
    for b in BUSES:
        render(bundle, f"{d}/{b}.wav", mood, {"PROBE": "1", "SOLO": b})
        x = sf.read(f"{d}/{b}.wav")[0] - none
        p = kpow(f"{d}/{b}.wav", f"{d}/none.wav")
        if p > allp * 1e-4: out[b] = {"vs_mix_db": round(10 * np.log10(p / allp), 1), "bands_db": bands(x, sr)}
    return out
if __name__ == "__main__":
    bundle, mood, tag = sys.argv[1:4]
    print(json.dumps(profile(bundle, mood, tag)))
