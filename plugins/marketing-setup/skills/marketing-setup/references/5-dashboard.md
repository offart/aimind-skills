# Part 5. The dashboard

One page on their computer, `reports/dashboard.html`, that shows what works across their posts, ads and site. The 9:00 morning task (part 4) saves the day's numbers to a file, and the skill's script turns all the saved mornings into the page. It runs offline with a double-click: no account, no cost, no model call. The script is the same every day, so the page looks the same every day.

## What it shows, and what it cannot

Tell them in at most four Hebrew lines, the first one being what they get:
- **Posts** (from Postiz): what we learned, with small charts; a map of the posts by views; how each post grew morning by morning; shares, saves and comments per 100 views; followers.
- **Ads** (from Meta Ads): spend, results and the cost of a result over time, each campaign, and for video ads how many watched a quarter, half, three quarters and all of it.
- **The site** (from Clarity): visits by day, how far people scroll, clicks that did nothing, angry clicks, quick backs, the top pages.
- **It cannot show** a second-by-second drop-off graph for posts (Postiz gives only the average seconds watched and the share who left in the first 3 seconds, and only for Instagram Reels), or where viewers came from. If they ask for one of these, say so in one line.

The page fills over days. Growth lines need two mornings, and the lessons need enough posts. Until then it says so on the page.

## Set it up

1. **The morning report first.** This part adds two steps to part 4's morning task. If that task does not exist yet, set it up first (`references/4-numbers.md`, "The morning report at 9:00"), then come back here.
2. **Node.js** 18 or later (see SKILL.md, "Before anything").
3. **Add two steps to the morning task.** Through your scheduled tasks tool, or guide them in the scheduled tasks screen to edit the task. Add these lines before the line that saves the report, and write in the full path of this skill's folder, the folder that holds this file's SKILL.md:

```
5. Numbers file. Run: node "<this skill's folder>/scripts/dashboard.mjs" --example
   It prints the shape of the file and its rules. Save today's numbers in that shape as
   reports/data/<date>.json, from the reads above plus Postiz's analytics for each post.
6. Dashboard. Run: node "<this skill's folder>/scripts/dashboard.mjs" reports/data
   If it prints problems in today's file, fix the file once and run it again.
   If the page could not be built, add one line saying so to the report.
```

4. **Run the task once now.** This first time the file takes more history: the posts of the last 28 days, the ads by day for the last 30 days (one call with a daily breakdown), and the days Clarity still has. Approve only what reads or writes in this folder, choosing "always allow": Postiz's post list and post analytics (its post analytics tool is not marked read-only, so some apps ask before each call; it only reads), Meta Ads reports, Clarity queries, writing files under `reports/`, and the `node` command that runs the dashboard script. As in part 4, never always-allow a tool that creates, publishes, activates or boosts.
5. **Open the page.** Offer to open it on their yes: Windows `start "" "reports\dashboard.html"`, macOS `open reports/dashboard.html`. Or they double-click `dashboard.html` in the `reports` folder. Tell them in two lines that it updates every morning after 9:00 (reload the page to see it), and that it stays on their computer: it holds their numbers, so it is not for publishing.

## Things to know

- **Postiz's limits.** Its public API allows 30 requests an hour, so the morning file takes at most 20 posts, newest first. A post older than 28 days keeps the numbers it had the last time it was read. Postiz returns each metric as points by day: the file takes the metric's `total` when there is one, otherwise adds up the points, averages them for a metric marked `average`, or takes the last point when its aggregation is `latest` (the script's `--example` says the same).
- **A missed morning** (the computer was asleep) is filled in on the next run for ads (the days since the newest saved day) and for the site (Clarity keeps about 3 days). Posts need no filling: each file holds their totals so far.
- **When the page looks wrong or empty**, run `node "<this skill's folder>/scripts/dashboard.mjs" reports/data` yourself and read what it prints: it names each file and field it could not use.
- **Changing the page** (a section they do not want, another number) means changing the script. Do it with them, on their yes, and keep the numbers file's shape, so the saved mornings still work.
