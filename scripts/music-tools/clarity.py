"""Clarity numbers for a rendered mix: bands, centroid, crest, 1–4 kHz onset strength, late/early energy."""
import sys, json, numpy as np, soundfile as sf
from scipy import signal

def metrics(path):
    x, sr = sf.read(path); m = x.mean(1) if x.ndim > 1 else x
    n = 4096; hop = 1024; win = np.hanning(n)
    frames = np.array([np.abs(np.fft.rfft(m[i:i+n]*win))**2 for i in range(0, len(m)-n, hop)])
    f = np.fft.rfftfreq(n, 1/sr)
    spec = frames.sum(0); tot = spec[f >= 20].sum()
    def share(a, b): return float(spec[(f >= a) & (f < b)].sum() / tot * 100)
    bands = {k: round(share(a, b), 1) for k, (a, b) in {"<120": (20, 120), "120-500": (120, 500), "500-2k": (500, 2000), "2k-6k": (2000, 6000), ">6k": (6000, sr/2), "200-400": (200, 400)}.items()}
    cen = float((f * spec)[f >= 20].sum() / tot)
    # crest: peak/RMS per 1 s window, median (dB)
    w = sr; cr = [20*np.log10(np.abs(m[i:i+w]).max() / (np.sqrt(np.mean(m[i:i+w]**2)) + 1e-12) + 1e-12) for i in range(0, len(m)-w, w//2)]
    # 1–4 kHz onset strength: positive band-energy flux (dB), mean of the top 10% frames
    band = frames[:, (f >= 1000) & (f < 4000)].sum(1) + 1e-12
    db = 10*np.log10(band); flux = np.maximum(0, np.diff(db))
    os_top = float(np.mean(np.sort(flux)[-max(1, len(flux)//10):]))
    # articulation: how much the 1–4 kHz level moves note to note — the dB envelope (23 ms frames)
    # with its slow trend (< ~2.7 Hz) removed, RMS. Higher = more defined attacks.
    fps = sr / hop
    k = int(fps / 2.7) | 1
    trend = np.convolve(db, np.ones(k) / k, mode="same")
    art = float(np.sqrt(np.mean((db - trend)[k:-k] ** 2)))
    # late/early: at broadband onsets, energy 200–600 ms after vs 0–100 ms after (dB, median)
    bb = 10*np.log10(frames.sum(1) + 1e-12); fl = np.maximum(0, np.diff(bb))
    peaks, _ = signal.find_peaks(fl, height=np.percentile(fl, 90), distance=int(0.25*sr/hop))
    le = []
    for p in peaks:
        s0 = (p+1)*hop
        e = np.mean(m[s0:s0+int(0.1*sr)]**2); l = np.mean(m[s0+int(0.2*sr):s0+int(0.6*sr)]**2)
        if e > 0 and l > 0 and s0+int(0.6*sr) < len(m): le.append(10*np.log10(l/e))
    # spectral contrast (peaks vs valleys, dB) in the octaves 200 Hz–3.2 kHz: a "wall" of
    # overlapping sustained voices fills the valleys between partials (lower = more washed out).
    import librosa
    S = np.abs(librosa.stft(m.astype(np.float32), n_fft=4096, hop_length=1024))
    con = librosa.feature.spectral_contrast(S=S, sr=sr, fmin=200.0, n_bands=4)
    contrast = float(np.mean(con[:4]))
    return {"contrast_200_3k2_db": round(contrast, 2), "bands_pct": bands, "centroid_hz": round(cen), "crest_db_median": round(float(np.median(cr)), 2),
            "onset_1_4k_db": round(os_top, 2), "articulation_1_4k_db": round(art, 2), "late_vs_early_db": round(float(np.median(le)), 2), "onsets": len(le)}

if __name__ == "__main__":
    for p in sys.argv[1:]:
        print(p.split("/")[-1], json.dumps(metrics(p)))
