// Find a creator's breakout reels: each reel's plays against the median of its 10 neighbours on the same
// account (5 before, 5 after, itself left out), so a big account's ordinary reel does not look like a hit.
//
// Usage: node outliers.mjs <creator>.tsv [--top 5]
// The file holds one reel per line, "<reel link or id>\t<plays as shown>", in the order of the profile's
// Reels tab (newest first). Plays may be written as 50.8K, 1.2M, 1,2M, 7,867, 12 אלף or a plain number. Pinned reels at
// the top of the tab are out of time order, so leave them out of the file.
// Prints the reels with the highest and lowest ratio; ratio 3 means three times the account's usual.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const file = process.argv[2];
if (!file) {
  console.error('usage: node outliers.mjs <creator>.tsv [--top 5]');
  process.exit(1);
}
const topAt = process.argv.indexOf('--top');
const top = topAt > 0 ? Number(process.argv[topAt + 1]) : 5;

function plays(s) {
  // "1,2M" (decimal comma) and "7,867" (thousands comma) both appear; Hebrew tiles say אלף / מיליון.
  let t = (s || '').trim().toUpperCase().replace(/\s+/g, '');
  let mult = 1;
  if (/(K|אלף)$/.test(t)) { mult = 1_000; t = t.replace(/(K|אלף)$/, ''); }
  else if (/(M|מיליון|מ׳|מ')$/.test(t)) { mult = 1_000_000; t = t.replace(/(M|מיליון|מ׳|מ')$/, ''); }
  if (mult > 1) t = t.replace(',', '.');          // 1,2M is 1.2M
  else t = t.replace(/,/g, '');                   // 7,867 is 7867
  if (t === '') return null;
  const n = Number(t) * mult;
  return Number.isFinite(n) ? Math.round(n) : null;
}

const median = (xs) => {
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

const rows = readFileSync(file, 'utf8').split(/\r?\n/)
  .filter((l) => l.includes('\t'))
  .map((l) => { const [id, v] = l.split('\t'); return { id: id.trim(), raw: (v || '').trim(), plays: plays(v) }; });
const bad = rows.filter((r) => r.plays === null);
if (bad.length) console.error(`Could not read the plays on ${bad.length} line(s), left out: ${bad.slice(0, 5).map((r) => `${r.id} "${r.raw}"`).join(', ')}`);
const good = rows.filter((r) => r.plays !== null);
if (good.length < 9) {
  console.error(`Only ${good.length} reels could be read; at least 9 are needed (3 newest are skipped, and each needs 6 neighbours). Read more reels and run again.`);
  process.exit(1);
}
rows.length = 0; rows.push(...good);

rows.forEach((r, i) => {
  const nb = [...rows.slice(Math.max(0, i - 5), i), ...rows.slice(i + 1, i + 6)].map((x) => x.plays);
  const base = nb.length >= 6 ? median(nb) : 0;
  r.ratio = base > 0 ? Math.round((r.plays / base) * 100) / 100 : null;
});

// The newest three reels are still collecting plays, so they are not judged yet.
const judged = rows.slice(3).filter((r) => r.ratio !== null);
const line = (r) => `  ${String(r.ratio).padStart(6)}x  ${r.plays.toLocaleString('en-US').padStart(10)}  ${r.id}`;
console.log(`${basename(file, '.tsv')}: ${rows.length} reels read, ${judged.length} judged (the 3 newest are left out)`);
console.log("\nBreakouts (ratio = plays against the account's usual):");
[...judged].sort((a, b) => b.ratio - a.ratio).slice(0, top).forEach((r) => console.log(line(r)));
console.log('\nWeakest:');
[...judged].sort((a, b) => a.ratio - b.ratio).slice(0, top).forEach((r) => console.log(line(r)));
