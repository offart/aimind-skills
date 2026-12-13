"""Lower the breaths in a voice recording without cutting them.

    python soft_breaths.py <clean.wav> <output.wav> [--db 14] [--lang he]

Cutting breaths to silence and shortening pauses makes speech sound chopped.
This lowers each breath by --db (14 by default) and leaves the timeline exactly
as it was, so the rhythm stays natural and nothing goes out of sync.

Where the breaths are: pauses quieter than -26 dB lasting 120 ms or more, plus
gaps of 120 ms or more between words as Whisper hears them (that catches
louder breaths). A region never runs past the quiet pause it belongs to, so a
soft first letter of the next word is not lowered. 60 ms after the last word and
50 ms before the next are kept, with smooth 25 ms and 60 ms ramps.

After this step, transcribe the output again (transcribe.py --against) to check
that no word was lowered by mistake.

Needs ffmpeg on the PATH and: pip install numpy openai-whisper
"""
import argparse, subprocess, sys
import numpy as np

sys.stdout.reconfigure(encoding="utf-8")
SR = 48000


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--db", type=float, default=14.0, help="how much to lower each breath")
    ap.add_argument("--lang", default="he")
    ap.add_argument("--model", default="large-v3-turbo")
    a = ap.parse_args()

    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", a.input, "-vn", "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768
    hop, win = 480, 1440
    n = (len(x) - win) // hop
    db = np.array([20 * np.log10(np.sqrt(np.mean(x[i * hop:i * hop + win] ** 2)) + 1e-9) for i in range(n)])
    db -= np.percentile(db, 99)

    # 1. quiet pauses (under -26 dB, at least 120 ms)
    egaps, s = [], None
    loud = np.where(db >= -26)[0]
    for i in range(loud[0], loud[-1] + 1):
        if db[i] < -26:
            s = i if s is None else s
        elif s is not None:
            if (i - s) * 0.01 >= 0.12:
                egaps.append((s * 0.01 + 0.015, i * 0.01 + 0.015))
            s = None

    # 2. gaps between the words Whisper hears (at least 120 ms)
    import whisper
    r = whisper.load_model(a.model).transcribe(a.input, language=a.lang, word_timestamps=True)
    words = [w for sg in r["segments"] for w in sg["words"]]
    gaps = list(egaps) + [(p["end"], q["start"]) for p, q in zip(words, words[1:]) if q["start"] - p["end"] >= 0.12]
    gaps.sort()
    merged = []
    for g0, g1 in gaps:
        if merged and g0 <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(g1, merged[-1][1]))
        else:
            merged.append((g0, g1))

    KO, KI, RIN, ROUT = 0.06, 0.05, 0.025, 0.06
    regions = []
    for g0, g1 in merged:
        inner = [e for e in egaps if e[0] < g1 and e[1] > g0]
        if inner:
            g1 = min(g1, max(e[1] for e in inner))
        if (g1 - KI) - (g0 + KO) >= RIN + ROUT:
            regions.append((g0 + KO, g1 - KI))

    g = np.ones(len(x), dtype=np.float32)
    low = 10 ** (-a.db / 20)
    ri, ro = int(RIN * SR), int(ROUT * SR)
    for r0, r1 in regions:
        i0, i1 = int(r0 * SR), int(r1 * SR)
        g[i0:i1] = low
        g[i0:i0 + ri] = low + (1 - low) * 0.5 * (1 + np.cos(np.linspace(0, np.pi, ri)))
        g[i1 - ro:i1] = low + (1 - low) * 0.5 * (1 - np.cos(np.linspace(0, np.pi, ro)))
    y = (np.clip(x * g, -1, 1) * 32767).astype(np.int16).tobytes()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-", "-c:a", "pcm_s16le", a.output],
                   input=y, check=True)
    print(f"lowered {len(regions)} breaths and pauses by {a.db:g} dB, timeline unchanged ({len(x) / SR:.2f} s) -> {a.output}")


if __name__ == "__main__":
    main()
