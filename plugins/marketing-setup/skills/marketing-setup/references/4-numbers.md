# Part 4. Numbers: Clarity and the morning report

## Clarity: why people leave the site

Microsoft Clarity records how visitors use a website (scrolling, clicks, where they stop). Microsoft's official connector lets Claude ask it questions, such as "why do people leave the sign-up page" or "which page loses the most visitors".

**1. Clarity on the site (skip if they already have it).**
- They sign up at https://clarity.microsoft.com with a Microsoft, Google or Facebook account, and create a project for the site.
- In the project, Settings, then Setup. If their site runs on a platform the page lists (WordPress, Wix, Shopify, Squarespace and others), they follow that platform's button. Otherwise "Get tracking code", and the code goes inside the site's `<head>`. If the site's code is on this computer, offer to add it yourself, on their yes.
- Clarity's own page says it must not be used on sites aimed at children under 18; if their site is, stop here and say so.
- Data starts to arrive within minutes of the first visits, and the dashboard fills over a day or two.

**2. Connect Claude to Clarity.** Needs Node.js (see SKILL.md). Run, on their yes:
- Windows: `claude mcp add --scope user clarity -- cmd /c npx -y --prefer-online @microsoft/clarity-mcp-server@latest`
- macOS or Linux: `claude mcp add --scope user clarity -- npx -y --prefer-online @microsoft/clarity-mcp-server@latest`

Then restart Claude Code (in the desktop app, quit it fully and open it again). The first time a Clarity tool runs it asks them to sign in: call its login tool, show them the link it returns, and check its sign-in status until it is done. If they have more than one Clarity project, ask which one to use. Some versions accept a Data Export API token instead; signing in is simpler and is the way to choose. If the tool asks for a token anyway, they create it themselves in the Clarity project's Settings, Data Export, and type it where the tool says, never in the chat.

**3. First question.** Ask Clarity for the last 3 days: visits, how far people scroll, the pages they leave from, and dead or angry clicks. Answer in at most five Hebrew lines, the biggest leak first, with one concrete suggestion. Offer to look at a few session recordings of people who left that page, and describe what they did.

## The morning report at 9:00

A short report every morning, from whatever is connected:
- **Posts and reels** from Postiz (part 2): its analytics tool gives each connected channel's numbers, such as followers, reach, views, likes, comments, shares and saves, split by content type on Instagram. Postiz lists account numbers for Instagram, Facebook Pages, LinkedIn Pages, YouTube, TikTok and a few more, not for every network it posts to. It loads them from the network at most once an hour.
- **Ads** from Meta Ads (part 3). That connector shows ads only, not ordinary posts, which is why the posts come from Postiz.
- **The site** from Clarity (above).

If Postiz is not set up, the report covers ads and the site only; say so once.

**The simplest way, in the Claude desktop app** (it works only while the app is open and the computer is awake):
1. If you have a tool for scheduled tasks, create the task with it yourself. Otherwise guide them: in the desktop app's Code tab, the scheduled tasks screen, a new task (menu names may differ; ask what they see).
2. Daily, 9:00, on this computer, in the same folder you work in here.
3. The task's instructions (write them in for the user, filling in their accounts):

```
Morning marketing report, in Hebrew, at most 10 short lines, nothing invented.
Read only. Never create, change, publish, pause or turn on anything, in any tool.
1. Postiz: for each connected channel, the last 7 days against the 7 before (reach, views, followers gained), and the strongest content type.
2. Meta Ads: yesterday's spend, results and cost per result for each active campaign, and the change from the day before.
3. Clarity: yesterday's visits, the page people left from most, and any jump in dead or angry clicks.
4. One line: the single thing most worth doing today, based only on these numbers.
If a source did not answer, say which one, and go on with the rest.
Save it as reports/<date>.md.
```

4. Run it once now, and approve only the tools that read (Postiz analytics and channel list, Meta Ads reports, Clarity queries), choosing "always allow" for those, so the morning runs need no clicks. Never always-allow a tool that creates, publishes, activates or boosts. Show them that first report in the chat, and tell them where the reports are saved (`reports/` in this folder) and that the scheduled tasks screen shows each run.
5. Settings has "Keep computer awake". If the computer was asleep at 9:00, the task runs once when it wakes.

If they use only the terminal, without the desktop app, the report can run from the computer's own scheduler with `claude -p`, but every tool must be pre-allowed and the connectors signed in first. Offer that only if they ask, and set it up with them step by step.
