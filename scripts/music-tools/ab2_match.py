"""Level-match a set of renders to the quietest (same integrated LUFS), true peak under -1 dBTP; wav 24-bit + m4a 256k."""
import sys, subprocess, json, soundfile as sf
sys.path.insert(0, "/home/claude/music-tools")
from ab_run import ebur
def match(pairs):  # [(src, dst_without_ext)]
    L = [ebur(s) for s, _ in pairs]
    target = min(l[0] for l in L)
    gains = [target - l[0] for l in L]
    extra = min([0.0] + [-1.2 - (l[1] + g) for l, g in zip(L, gains)])
    out = {}
    for (s, d), g in zip(pairs, gains):
        x, sr = sf.read(s); g += extra
        sf.write(d + ".wav", x * 10 ** (g / 20), sr, subtype="PCM_24")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", d + ".wav", "-c:a", "aac", "-b:a", "256k", d + ".m4a"], check=True)
        out[d.split("/")[-1]] = {"gain_db": round(g, 2), "after": ebur(d + ".wav"), "m4a": ebur(d + ".m4a")}
    return out
if __name__ == "__main__":
    args = sys.argv[1:]
    print(json.dumps(match(list(zip(args[0::2], args[1::2])))))
