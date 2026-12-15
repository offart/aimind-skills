# Part 3. Ads in Meta

Meta has an official connector for Claude (Meta Ads, at `https://mcp.facebook.com/ads`). Through it Claude reads the ad account, builds campaigns, and searches the public Ad Library. Meta's docs say new campaigns, ad sets and ads are created paused, and nothing spends money until someone turns them on.

## Connect it, once

**Requirements:** an ad account in Meta Business Suite that they can manage, with a payment method if they will run ads.

Guide them click by click; they click:
1. Open https://claude.ai, then Settings, then Connectors.
2. "Add custom connector". Name: `Meta Ads`. URL: `https://mcp.facebook.com/ads`. Add.
3. Connect. A Facebook window opens; they sign in and approve the business and ad account it asks about.
4. Claude Code signed in with the same Claude account sees connectors added on claude.ai. If claude.ai does not let them add a custom connector (it depends on their plan, and on a team plan an owner may have to add it), use the direct way below. Restart Claude Code (or start a new session) and check that Meta Ads tools are listed.

If the connector does not appear in Claude Code, they can still use it in the Claude desktop app or on claude.ai, or add it to Claude Code directly with `claude mcp add --scope user --transport http meta-ads https://mcp.facebook.com/ads` and sign in through `/mcp`. Meta's developer page also shows a variant with `--client-id` for people with their own Meta developer app; a business owner does not need it.

**First check, read only:** list their ad accounts and the campaigns in the main one, with spend and results for the last 30 days. Show it in a few lines. This proves the connection before anything is created.

## Build a campaign

1. **Ask, in one message:** the goal (messages, leads, sales, traffic to the site, video views), the daily or total budget in their currency, the dates, who it is for (place, age, interests, or "people who already watched my reels"), and which post or video to use, or the image, text and link.
2. **Build it paused.** Create the campaign, ad set and ad, each with its status set to paused when the tool allows it. Re-read each one through the connector and check that its status says PAUSED; if anything is active, pause it at once and tell them. Then show a short summary: goal, budget, dates, audience, placements, the ad's text and link, and any warning Meta returned.
3. **Turn it on only on their explicit yes to that summary**, with the budget named in their yes. If anything changes after the yes (budget, audience, dates), ask again. The same goes for every tool that spends money: activating, boosting a post, raising a budget. Never call one without that yes.
4. **Offer a safety cap** in one line: Meta Business Suite has rules for the Ads connector (for example a ceiling on budget changes). Meta lists them as limited availability, so they may not see the option yet.

If Meta refuses an action (permissions, a missing payment method, an ad policy), show its message in plain Hebrew and what they can do in Ads Manager themselves.

## Competitors' ads

The connector searches Meta's public Ad Library.
1. Ask for the words their competitors would use (their service, in Hebrew and English) and the country.
2. Search the active ads. In a test on 15.12.2026 each result gave the page name, the headline, the date the ad started and a link to view it, without the body text or the video.
3. Show the 10 most relevant, grouped by advertiser, with the start date and the link. Ads that have run for many weeks are worth opening first, since advertisers rarely keep paying for an ad that loses; say that this is a rule of thumb, not data.
4. If they want the full text or video of an ad, give them the link to open it; do not invent what it says.
