import sys, json, numpy as np, soundfile as sf
sys.path.insert(0, "/home/claude/music-tools")
import voices
from clarity import metrics
def drops(notes_json):
    t = sorted(n["at"] for n in json.load(open(notes_json)) if n["i"] == "spic")
    wins = []; 
    for x in t:
        if wins and x - wins[-1][1] < 1.0: wins[-1][1] = x
        else: wins.append([x, x])
    return [(a, b + 0.3) for a, b in wins]
def cut(path, wins, out):
    x, sr = sf.read(path)
    sf.write(out, np.concatenate([x[int(a * sr):int(b * sr)] for a, b in wins]), sr)
if __name__ == "__main__":
    wins = drops(sys.argv[1]); print("drop windows", [(round(a, 2), round(b, 2)) for a, b in wins])
    for p in sys.argv[2:]:
        cut(p, wins, "/tmp/seg.wav"); m = metrics("/tmp/seg.wav"); m.pop("bands_pct"); print(p.split("/")[-1], json.dumps(m))
