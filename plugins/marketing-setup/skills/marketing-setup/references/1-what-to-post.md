# Part 1. What to post

Two steps: learn from the creators who already win in the user's field, then pick between the user's ideas before they film.

## Step A. Read the leading creators

**Why this way.** A big account's ordinary reel gets more plays than a small account's best one, so raw plays mislead. What tells you a reel broke out is its plays against the same account's usual, and that is what `scripts/outliers.mjs` computes.

1. **Which creators.** The field comes from `business.md` (what the business sells and to whom). Ask for 3 to 5 Instagram accounts in that field, or close to it, that they think are doing well. If they have none, find the leaders yourself: search the web and Instagram for the field's words in the user's language and in English, open the strongest candidates' profiles, and propose 5 with their follower count and one line on why each fits. They choose. Prefer accounts whose audience looks like the user's customers and that post reels often; a creator with ten times the followers is fine.
2. **Read each Reels tab.** This needs a browser tool you can drive (Claude in Chrome, or the desktop app's built-in browser), in the user's own browser where they are signed in to Instagram. Signed out, Instagram shows only the first 12 reels and then asks to log in (checked 15.12.2026), which is too few, so check the sign-in first; in the desktop app's built-in browser they sign in once on the Instagram page there. Claude in Chrome is a Chrome extension; if they want it, send them to https://claude.ai/chrome to add it, and they turn it on in Claude's settings. If no browser tool is available, ask them to open `https://www.instagram.com/<handle>/reels/`, scroll down, and send screenshots of the tiles in order; read each reel's plays from them, and use its position as its id.
   - Open `https://www.instagram.com/<handle>/reels/` and scroll slowly, a few seconds between scrolls. Read only; never like, follow or comment.
   - For each reel, in the order shown (newest first), write its link or id and the play count shown on its tile. Skip pinned reels at the top (they carry a pin mark and break the time order). 40 to 60 reels per creator is enough.
   - Save to `creators/<handle>.tsv`, one reel per line: `<link or id><TAB><plays as shown>`.
3. **Find the breakouts.** Run `node <this skill's folder>/scripts/outliers.mjs creators/<handle>.tsv`. It prints the five reels furthest above and below the account's usual.
4. **Look at them.** Open the top 5 and the bottom 5 of each creator. For each, note the topic in one flat line, the first sentence or first on-screen text, the format (talking head, screen recording, carousel, list), the length, and what the viewer is asked to do at the end. Read the caption. If you cannot hear the audio, say so, and judge by the caption and what is on screen.
5. **What winners share.** Compare winners with losers across all the creators, not inside one. Write `creators/insights.md` in Hebrew: at most five lines on what the winners have and the losers lack, each with two or three real examples and their ratio. Say plainly that this is a reading of a few dozen reels, not a proven rule; a pattern seen in one creator only is a hint at most.
6. **Show the user** the five lines and the top three reels with links. Then offer step B with ideas built on what won.

If step A could not be done at all, step B still works on ideas the user brings.

A pattern worth checking first, from a test on 62 blind pairs of reels by 12 AI creators on Instagram, most of them Israeli (2026): an everyday topic that a broad audience meets in their own life beat a narrow or industry topic in about 7 of 10 pairs. It may not hold in the user's field; their own creators' winners outrank it.

## Step B. Pick the idea that will win

**What this is.** A blind judge that compares two reel options and picks the one likely to get more plays. On 62 sealed pairs of other creators' reels (same account, same month, the winner had at least 4 times the plays), a judge reading the full text picked the winner about 80% of the time; reading only a one-line topic, about 68%. It was never measured in the user's field, so one pick in five may be wrong.

1. **Take the options as the user wrote them.** Two or three ideas or scripts. Do not rewrite, improve or shorten them. Label them A, B (and C). Decide the kind: `script` (what is said, plus the caption if given) or `topic` (an idea in a line or two). If they have no ideas, offer three built on `creators/insights.md` when it exists, or on `business.md` and their past posts when it does not, and let them edit before judging.
2. **Pairs only.** Three options means three pairs (A-B, A-C, B-C).
3. **Each pair twice, in both orders, by two separate subagents.** Give each only the prompt below with the two options filled in, never which one the user prefers. If you cannot start subagents, run the two orders as two separate, fresh model calls. If the two orders disagree, the answer for that pair is "אין הכרעה". That is a real answer, not a failure.
4. **Answer in Hebrew, short:** the pick, how sure (both orders agreed, and their confidence), the one-line reason, and the measured accuracy for the kind (about 80% for scripts, 68% for topics). With three options, the pick is the one that won both its pairs. If no option did, or a pair of two had no decision, say so, show what each pair said, and let the user choose; the part ends with their chosen idea either way.
5. **Keep a log** in `creators/picks.tsv` (create it with the header if missing), one row per pair: `date	kind	A	B	pick	agreed	confidence	filmed	plays_A	plays_B`. Leave the last three empty. Tell the user once that filling in the plays after they post is the only way to learn whether the judge works on their account.

### Judge prompt (keep the words, change only the bracketed parts)

```
You are a blind judge. Below are two Instagram reels planned for the same account in the same week, given as [full scripts: what is said and the caption | one topic line each]. When such pairs are published, one usually gets far more plays than the other (at least 4 times as many).
Using your own judgement of [the whole thing (topic, hook, writing, offer, anything in it) | the topic alone], pick the reel that will get more plays: A or B. Always pick one. Give confidence high / medium / low.

A:
[option]

B:
[option]

Answer with one line only: pick<TAB>confidence<TAB>reason (reason at most 15 words).
```

### Limits to say when relevant

- It compares; it does not say whether a reel will succeed.
- It reads text only, not the video, the face or the edit.
