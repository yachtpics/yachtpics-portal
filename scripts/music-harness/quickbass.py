"""Quick level check of a few buses (pre-level, pre-saturation) vs the whole mix over the full sections.
usage: python3 quickbass.py mood seed dur end cuts"""
import json, os, subprocess, sys
import numpy as np
from scipy.signal import lfilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import analyze
H = os.path.dirname(os.path.abspath(__file__))
mood, seed, dur, end, cuts = sys.argv[1:6]
def render(out, env):
    e = dict(os.environ); e.update(env)
    r = subprocess.run(["node", f"{H}/dist/render-{os.environ.get('BUNDLE', 'debug')}.cjs", out, mood, seed, dur, end, cuts], capture_output=True, text=True, env=e)
    return json.loads(r.stdout)
def kw(x):
    x = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], x, axis=0)
    return lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], x, axis=0)
d = render("/tmp/qb_all.wav", {"PROBE": "1"})
info = json.loads(d["debug"][0]); P = info["livePlan"]; E = info["E"]; bar = 240 / info["bpm"]
full = [(P["d1"], P["bk"]), (P["d2"], E - bar)]
sr, xa = analyze.read("/tmp/qb_all.wav")
def L(x):
    y = kw(x); ms = sum((y[int(a*sr):int(b*sr)] ** 2).sum() for a, b in full); n = sum(int(b*sr) - int(a*sr) for a, b in full)
    return -0.691 + 10 * np.log10(ms / n)
La = L(xa)
render("/tmp/qb_none.wav", {"PROBE": "1", "SOLO": "__none"}); _, xn = analyze.read("/tmp/qb_none.wav")
out = {"direct(sub)": round(L(xn) - La, 1)}
for b in sys.argv[6:] if len(sys.argv) > 6 else ["bass", "pluck", "perc", "kit", "keys"]:
    render(f"/tmp/qb_{b}.wav", {"PROBE": "1", "SOLO": b}); _, xb = analyze.read(f"/tmp/qb_{b}.wav")
    out[b] = round(L(xb - xn) - La, 1)
pk = 20 * np.log10(np.abs(xa).max() * 2)
m = xa.mean(axis=1); seg = np.concatenate([m[int(a*sr):int(b*sr)] for a, b in full])
S = np.abs(np.fft.rfft(seg)) ** 2; f = np.fft.rfftfreq(len(seg), 1 / sr); T = S.sum()
sh = lambda lo, hi: round(100 * S[(f >= lo) & (f < hi)].sum() / T, 1)
print(json.dumps(out), "peak into saturation", round(pk, 2), "| <120", sh(0, 120), "100-300", sh(100, 300), "120-300", sh(120, 300), "300-500", sh(300, 500), "500-2k", sh(500, 2000), "centroid", round(float((f * S).sum() / T)))
