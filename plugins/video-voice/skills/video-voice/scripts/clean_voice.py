"""Clean a voice recorded on a phone, for a short video.

    python clean_voice.py <input> <output.wav> [--voice male|female] [--start SECONDS] [--top-boost DB]

--top-boost caps the boost above 3 kHz (default 6 dB). Lower it, to 3 or 2, when the
result sounds fizzy or noisy on "s" sounds: on a phone recording the top of the
voice carries the phone's own compression noise, and a boost brings it up too.

What it does, in order:
1. Takes any audio or video file, keeps one channel, cuts rumble under 70 Hz and
   lowers steady background noise (hum, fan, air conditioner).
2. Measures the voice's long-term spectrum and compares it with studio voices
   (reference.json, built from the VCTK corpus, CC BY 4.0). The EQ is 70% of the
   difference, octave-smoothed so the speaker still sounds like themself, capped
   at +-6 dB, no boost under 120 Hz (room hum) and no boost above 12 kHz (hiss).
   A phone often saves the voice at a low rate, with nothing above 8 kHz. The
   script finds where the recording really ends and boosts nothing in the last
   third of an octave below that edge or above it: a boost there would only make
   the hiss louder, there is no voice in it to bring back.
   The reference, male or female, is the one closer to the voice unless --voice
   is given.
3. Softens harsh "s" sounds, then sets an even loudness of -14 LUFS, measured,
   with a fast limiter keeping the peaks around -1.5 dB.
It prints how far the voice is from the studio shape before and after, so the
result is measured, not assumed.

Needs ffmpeg on the PATH and: pip install numpy scipy soundfile
"""
import argparse, json, subprocess, sys, tempfile, os
from pathlib import Path
import numpy as np, soundfile as sf
from scipy.signal import welch

sys.stdout.reconfigure(encoding="utf-8")
SR = 48000
HERE = Path(__file__).resolve().parent


def ffmpeg(*args, capture=False):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", *args], capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("ffmpeg failed:\n" + r.stderr[-2000:])
    return r.stderr if capture else None


def read_mono(path):
    y, sr = sf.read(path, always_2d=True)
    return y.mean(axis=1), sr


def active(y, frame=2048, hop=1024, below_peak_db=35.0):
    """Speech frames only: within 35 dB of the loudest frames (drops pauses and room tone)."""
    n = 1 + (len(y) - frame) // hop
    if n < 10:
        return y
    idx = np.arange(frame)[None, :] + hop * np.arange(n)[:, None]
    fr = y[idx]
    rms = 10 * np.log10(np.mean(fr ** 2, axis=1) + 1e-12)
    keep = rms > (np.percentile(rms, 95) - below_peak_db)
    return np.concatenate([fr[i, :hop] for i in np.where(keep)[0]])


def ltas(y, centers):
    f, p = welch(active(y), fs=SR, nperseg=8192, noverlap=6144, window="hann")
    out = []
    for c in centers:
        lo, hi = c * 2 ** (-1 / 6), c * 2 ** (1 / 6)
        m = (f >= lo) & (f < hi)
        out.append(10 * np.log10(np.mean(p[m]) + 1e-20) if m.any() else np.nan)
    L = np.array(out)
    ref_band = (centers >= 500) & (centers <= 2000)
    return L - np.nanmean(L[ref_band])


def smooth(L, w=1):
    return np.array([np.nanmean(L[max(0, i - w): i + w + 1]) for i in range(len(L))])


def bandwidth(y, sr_in):
    """Where the recording really ends: the highest third-octave of the speech that is still within
    45 dB of its 1-4 kHz level, and never above half the file's own sample rate."""
    f, p = welch(active(y), fs=SR, nperseg=8192, noverlap=6144, window="hann")
    ref = 10 * np.log10(np.mean(p[(f >= 1000) & (f <= 4000)]) + 1e-20)
    edge = 1000.0
    for c in 1000 * 2 ** (np.arange(1, 25) / 3):
        if c >= min(sr_in / 2, SR / 2):
            break
        m = (f >= c * 2 ** (-1 / 6)) & (f < c * 2 ** (1 / 6))
        if 10 * np.log10(np.mean(p[m]) + 1e-20) > ref - 45:
            edge = c * 2 ** (1 / 6)
    return float(min(edge, sr_in / 2))


def distance(L, R, centers, top=10000):
    band = (centers >= 100) & (centers <= min(10000, top))
    return float(np.nanmean(np.abs(L - R)[band]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--voice", choices=["male", "female"])
    ap.add_argument("--start", type=float, default=0.0, help="seconds to cut from the start")
    ap.add_argument("--top-boost", type=float, default=6.0, help="largest boost above 3 kHz, in dB")
    a = ap.parse_args()

    ref = json.loads((HERE / "reference.json").read_text(encoding="utf-8"))
    centers = np.array(ref["centers"])
    tmp = tempfile.mkdtemp()
    pre = os.path.join(tmp, "pre.wav")

    probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate",
                            "-of", "csv=p=0", a.input], capture_output=True, text=True).stdout.strip()
    sr_in = float(probe) if probe.replace(".", "").isdigit() else SR
    base = f"atrim=start={a.start},asetpts=PTS-STARTPTS,highpass=f=70:poles=2,afftdn=nr=10:nf=-40:tn=1"
    ffmpeg("-y", "-v", "error", "-i", a.input, "-vn", "-ac", "1", "-ar", str(SR), "-af", base, "-c:a", "pcm_s16le", pre)
    y, _ = read_mono(pre)
    if len(y) < SR * 3:
        sys.exit("The recording is shorter than 3 seconds; there is not enough voice to measure.")

    edge = bandwidth(y, sr_in)
    top = edge * 2 ** (-1 / 3)  # no boost in the last third of an octave below the edge, nor above it
    H = ltas(y, centers)
    refs = {k: np.array(ref[k]) for k in ("male", "female")}
    voice = a.voice or min(refs, key=lambda k: distance(H, refs[k], centers, top))
    R = refs[voice]

    gain = np.clip(0.7 * smooth(R - H, 1), -6, 6)
    gain[centers < 80] = 0.0
    gain[(centers < 120) & (gain > 0)] = 0.0
    hi = centers > 12000
    gain[hi] = np.minimum(np.clip(0.7 * (R - H), -6, 0)[hi], 0.0)
    gain[(centers > top) & (gain > 0)] = 0.0
    gain[centers >= 3000] = np.minimum(gain[centers >= 3000], a.top_boost)
    gain = np.nan_to_num(gain)
    eq = ";".join(f"entry({c:.0f},{g:.2f})" for c, g in zip(centers, gain)) + ";entry(20000,0)"

    cut = f",lowpass=f={edge:.0f}:poles=2" if edge < SR / 2 - 500 else ""  # nothing but noise lives above the edge
    chain = f"firequalizer=gain_entry='{eq}'{cut},deesser=i=0.35,afade=t=in:d=0.06"
    # Loudness: measure, raise to -14 LUFS, and catch the few peaks with a fast limiter
    # (a plain linear gain would stop short of -14 when the EQ made peaks louder).
    lufs = lambda log: float(log[log.rindex("I:"):].split()[1])
    gain_db = -14.0 - lufs(ffmpeg("-nostats", "-i", pre, "-af", f"{chain},ebur128", "-f", "null", "-", capture=True))
    final = f"{chain},volume={gain_db:.2f}dB,aresample=192000,alimiter=limit=0.82:attack=1:release=60:level=disabled,aresample={SR}"
    for _ in range(4):  # the limiter takes some loudness; correction passes bring it back to -14
        ffmpeg("-y", "-v", "error", "-i", pre, "-af", final, "-c:a", "pcm_s16le", a.output)
        log = ffmpeg("-nostats", "-i", a.output, "-af", "ebur128=peak=true", "-f", "null", "-", capture=True)
        miss = -14.0 - lufs(log)
        if abs(miss) < 0.3:
            break
        gain_db += miss
        final = f"{chain},volume={gain_db:.2f}dB,aresample=192000,alimiter=limit=0.82:attack=1:release=60:level=disabled,aresample={SR}"
    true_peak = float(log[log.rindex("Peak:"):].split()[1])

    out, _ = read_mono(a.output)
    before, after = distance(H, R, centers, top), distance(ltas(out, centers), R, centers, top)
    shown = {f"{c:.0f} Hz": round(float(g), 1) for c, g in zip(centers, gain) if abs(g) >= 1.0}
    print(json.dumps({
        "output": a.output,
        "reference": voice,
        "recording_ends_at_hz": round(edge),
        "top_boost_db": a.top_boost,
        "distance_to_studio_db": {"before": round(before, 2), "after": round(after, 2)},
        "eq_db": shown,
        "loudness_lufs": round(lufs(log), 1),
        "true_peak_dbtp": true_peak,
        "seconds": round(len(out) / SR, 2),
    }, ensure_ascii=False, indent=1))
    if after >= before:
        print("WARNING: the EQ did not bring the voice closer to the studio shape. Listen before using it.")


if __name__ == "__main__":
    main()
