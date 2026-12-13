"""Transcribe a voice recording on this computer, free, with a time for every word.

    python transcribe.py <voice> [--lang he] [--script script.txt] [--against before.words.json]

Writes, next to the voice file:
  <voice>.words.json   every word with its start and end, in seconds
  <voice>.srt          captions, a few words per line, ready for any editor

--script   the script the speaker read (plain text). The heard words are matched
           to the script's words, and the captions use the script's spelling.
           Words of the script that were not heard are listed, so a word that
           was cut or swallowed shows up before the video is made.
--against  the .words.json of an earlier version of the same recording (before
           an edit). Lists every word that was there and is missing now, so an
           edit that cut a word is caught.

The exit code is 1 when more than 5% of the script's words were not heard or
when --against finds a missing word, so a check never passes silently.

Needs ffmpeg on the PATH and: pip install openai-whisper
The first run downloads the Whisper model once (about 1.6 GB for large-v3-turbo).
"""
import argparse, difflib, json, re, sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
norm = lambda s: re.sub(r"[.,:;?!\"'׳״\-]", "", s).lower()
sim = lambda x, y: difflib.SequenceMatcher(None, norm(x), norm(y)).ratio()


def align(tokens, heard):
    """Global alignment of the script's tokens to the heard words, scored on spelling similarity."""
    n, m, GAP = len(tokens), len(heard), -0.35
    S = [[0.0] * (m + 1) for _ in range(n + 1)]
    B = [[None] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1): S[i][0], B[i][0] = S[i - 1][0] + GAP, "u"
    for j in range(1, m + 1): S[0][j], B[0][j] = S[0][j - 1] + GAP, "l"
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            S[i][j], B[i][j] = max((S[i - 1][j - 1] + sim(tokens[i - 1], heard[j - 1]["word"]) * 2 - 0.6, "d"),
                                   (S[i - 1][j] + GAP, "u"), (S[i][j - 1] + GAP, "l"))
    pair, i, j = [None] * n, n, m
    while i > 0 and j > 0:
        b = B[i][j]
        if b == "d": pair[i - 1] = j - 1; i, j = i - 1, j - 1
        elif b == "u": i -= 1
        else: j -= 1
    return pair


def lost_words(before, now):
    """Words of the earlier version with no counterpart now. Whisper may spell a word a little differently
    on a second run, or hear one word as two, so a changed word counts as lost only when nothing in its
    place, alone or joined with its neighbour, is spelled like it."""
    sm = difflib.SequenceMatcher(None, [norm(w) for w in before], [norm(w) for w in now], autojunk=False)
    lost = []
    for tag, i0, i1, j0, j1 in sm.get_opcodes():
        if tag == "delete":
            lost += before[i0:i1]
        elif tag == "replace":
            cands = now[j0:j1] + [now[j] + now[j + 1] for j in range(j0, j1 - 1)]
            lost += [before[k] for k in range(i0, i1) if max(sim(before[k], c) for c in cands) < 0.5]
    return lost


def srt_time(t):
    ms = int(round(t * 1000))
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("voice")
    ap.add_argument("--lang", default="he")
    ap.add_argument("--script")
    ap.add_argument("--against")
    ap.add_argument("--model", default="large-v3-turbo")
    ap.add_argument("--words-per-line", type=int, default=4)
    a = ap.parse_args()

    voice = Path(a.voice)
    lines = [l for l in Path(a.script).read_text(encoding="utf-8").splitlines() if l.strip()] if a.script else []
    import whisper
    r = whisper.load_model(a.model).transcribe(str(voice), language=a.lang, word_timestamps=True,
                                               initial_prompt=" ".join(lines) or None)
    heard = [{"word": w["word"].strip(), "start": round(w["start"], 3), "end": round(w["end"], 3)}
             for s in r["segments"] for w in s["words"] if w["word"].strip()]
    failed = False

    words = heard
    if lines:
        tokens = " ".join(lines).split()
        pair = align(tokens, heard)
        words = [{"word": t, "start": heard[p]["start"] if p is not None else None,
                  "end": heard[p]["end"] if p is not None else None, "heard": p is not None}
                 for t, p in zip(tokens, pair)]
        missing = [k for k, w in enumerate(words) if w["start"] is None]
        for k in missing:  # an unheard word takes its time from its neighbours
            lo = next((words[q]["end"] for q in range(k - 1, -1, -1) if words[q]["end"] is not None), 0.0)
            hi = next((words[q]["start"] for q in range(k + 1, len(words)) if words[q]["start"] is not None), lo + 0.3)
            words[k]["start"], words[k]["end"] = round(lo, 3), round(hi, 3)
        if missing:
            print(f"Not heard ({len(missing)} of {len(tokens)}): " + " ".join(tokens[k] for k in missing))
        if len(missing) > 0.05 * len(tokens):
            print("More than 5% of the script was not heard. Check the recording or the script before making captions.")
            failed = True
        else:
            print(f"Script check: {len(tokens) - len(missing)} of {len(tokens)} words heard.")

    if a.against:
        # only words that were really heard count; with --script an unheard word keeps a place, marked heard: false
        before = [w["word"] for w in json.loads(Path(a.against).read_text(encoding="utf-8"))["words"] if w.get("heard", True)]
        now = [w["word"] for w in words if w.get("heard", True)]
        lost = lost_words(before, now)
        if lost:
            print(f"Missing compared with {a.against}: " + " ".join(lost))
            failed = True
        else:
            print(f"Compared with {a.against}: no word is missing.")

    out_json = voice.with_suffix(".words.json")
    out_json.write_text(json.dumps({"source": f"whisper {a.model}, {voice.name}", "words": words}, ensure_ascii=False, indent=1),
                        encoding="utf-8")
    cues, k = [], 0
    while k < len(words):
        chunk = words[k:k + a.words_per_line]
        cues.append(f"{len(cues) + 1}\n{srt_time(chunk[0]['start'])} --> {srt_time(chunk[-1]['end'])}\n"
                    + " ".join(w["word"] for w in chunk) + "\n")
        k += a.words_per_line
    voice.with_suffix(".srt").write_text("\n".join(cues), encoding="utf-8")
    print(f"{len(words)} words -> {out_json.name}, {voice.with_suffix('.srt').name}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
