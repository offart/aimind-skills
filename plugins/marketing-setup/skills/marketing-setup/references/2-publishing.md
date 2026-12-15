# Part 2. Publishing and comment replies

Two things: one post goes out to several networks from one place, and whoever comments a keyword gets a private message by themselves.

## Publishing with Postiz

Postiz is an open-source scheduler for Instagram, Facebook, LinkedIn, YouTube, TikTok and more. Once it is set up, Claude connects to it and prepares posts for the user to approve. There are two ways to run it. Offer the first; mention the second in one line as the simpler, paid option, and go with whatever they choose.

### Way 1 (main): Postiz on the user's own server

Free software, on a server they rent. It costs only the server, and nothing about it depends on a monthly plan. It needs more setup, and Claude does most of it.

**What they need, said in plain words before starting:**
- A server: 2 vCPU and at least 4 GB of memory, Ubuntu 24.04 (Postiz's docs list 2 GB as the minimum, but leave room for its other services). Any VPS provider; they open the account and pay themselves.
- A domain or subdomain they own, for example `postiz.their-domain.com`, pointed at the server (an A record). Postiz needs HTTPS for sign-in to work.
- About an hour, plus the developer apps below, which only they can create.
- For Instagram: a professional account (business or creator) linked to a Facebook Page. Postiz and Meta's automations both need it. If theirs is a personal account, guide them to switch it in Instagram's settings first (it is free and reversible).

**Renting the server, if they have none.** They open the account and pay; you guide and prepare.
1. **Choose.** Read the current plans on two or three well-known VPS providers' own pricing pages (for example Hetzner, Contabo, DigitalOcean) and propose the cheapest plan that has 2 vCPU, 4 GB of memory, Ubuntu 24.04 and a data center in Europe, with its monthly price as the page shows it today. Never quote a price from memory. They choose.
2. **A key for this computer.** Before they order, create an SSH key here: `ssh-keygen -t ed25519 -C "postiz-server" -f ~/.ssh/postiz_ed25519` (Windows 10 and later, macOS and Linux all have it). It asks for a passphrase: tell them it protects the key on this computer, that they may press Enter twice to skip it, and that if they set one they type it, never you. Show the public key with `cat ~/.ssh/postiz_ed25519.pub` (it is safe to share; the file without `.pub` never leaves the computer) to paste into the provider's "SSH key" field while ordering, so no server password is needed.
3. **Order, click by click.** Sign up, pick the plan, the location and Ubuntu 24.04, add the SSH key, create. Some providers verify identity or payment for new accounts; if they are asked to, that is normal and theirs to do.
4. **The address.** They copy the server's IP address from the provider's panel and give it to you.
5. **The domain.** If they own a domain, guide them in their registrar's DNS settings to add an A record, for example `postiz` pointing to the server's IP. If they have none, they can buy one at any registrar first. Check with `nslookup postiz.<their domain>` until it answers with the IP (minutes to a few hours).

**Steps.** Before every command that installs something or opens a port, show it, say in one line what it does, and run it on their yes.
1. **Access.** Connect with the key from this computer: `ssh -i ~/.ssh/postiz_ed25519 -o StrictHostKeyChecking=accept-new root@<IP>` (or the user the provider named; the option accepts the new server's fingerprint once instead of stopping on a yes/no prompt). Keep the number of separate SSH connections low and put several commands in one connection; many quick connections can trip a server's firewall and lock this computer out for a while.
2. **Check the server:** `lsb_release -a; nproc; free -h; df -h /; docker --version`. Install Docker from Docker's official guide if missing (https://docs.docker.com/engine/install/ubuntu/).
3. **Postiz:** follow the official guide, https://docs.postiz.com/installation/docker-compose: clone `https://github.com/gitroomhq/postiz-docker-compose`, set its settings (the main URL, frontend URL and backend URL on their domain; a long random JWT secret generated on the server, never typed in chat), and start it with `docker compose up -d`. Read the guide itself before running anything; it changes between versions.
4. **HTTPS:** put a reverse proxy with automatic certificates in front of it (Caddy is the simplest: one site block per domain, `reverse_proxy` to Postiz's port). It must pass the `/mcp` paths and streaming responses through, so Claude can connect later.
5. **First user:** they open `https://<their domain>`, create their own user, and then you turn off new sign-ups (the registration setting in the guide) so strangers cannot register.
6. **Developer apps, by them, one network at a time.** Each network asks for its own developer app before Postiz may post for them. Start with the network they use most. Walk them through it click by click from Postiz's provider page for that network (https://docs.postiz.com/providers/), and give them the callback address it asks for, which has the form `https://<their domain>/integrations/social/<network>`. Instagram and Facebook share one Meta app. Some networks review the app before posts become public; say so when it applies.
7. **Connect the accounts** inside Postiz ("add channel"); they sign in on the network's own site.
8. **Connect Claude to Postiz.** In Postiz, Settings, they create a Public API key. Then they run, themselves, in a terminal (the key stays out of the chat):
   `claude mcp add --scope user --transport http postiz https://<their domain>/mcp/<their API key>`
   Postiz's MCP lives on its backend at `/mcp/<key>`; the reverse proxy must forward `/mcp` there (https://docs.postiz.com/mcp/introduction, the self-hosted section). Restart Claude Code (in the desktop app, quit it fully and open it again), and check by listing their connected channels through Postiz. The same connection also gives each channel's numbers, which part 4's morning report uses.

### Way 2 (simpler, paid): Postiz Cloud

No server and no developer apps. They sign up at https://postiz.com, connect their networks there, and pay a monthly plan (on 15.12.2026 Postiz's plans page listed Standard at $29 a month for 5 channels, with a 7-day trial for most new accounts; check the current price on the site). Then they run, themselves:
`claude mcp add --scope user --transport http postiz https://mcp.postiz.com/mcp-oauth-dynamic`
and sign in to Postiz in the browser window that opens. If that address is refused, Postiz's setup page (https://docs.postiz.com/mcp/setup) lists the current ones.

### Preparing a post

1. List the Postiz tools you have and their connected channels, so you know what this version can do.
2. Ask what goes out, which networks and when. Write the text in their voice (`business.md`, or two of their past posts). A photo or video must be reachable by Postiz: a file they upload in Postiz, or a public link; check its media rules for each network through Postiz's schema tool.
3. Create it in Postiz as a **draft** and show them the exact text, media and networks. Note any network's own limits that apply (a TikTok app that is not yet reviewed posts privately only; YouTube needs a title).
4. Only on their yes to that draft, schedule it or publish it now, as they said.
5. After the time passes, check through Postiz that it went out on each network, and give them the links. If a network failed, show its error in plain Hebrew.

## A private message to whoever comments a keyword

For Instagram and Facebook this is built into Meta Business Suite and costs nothing. A reel that ends with "comment the word X and I'll send you Y" gets its Y sent by Meta.

You do not click inside Meta for them (see the rules in SKILL.md). Guide them click by click, and adapt when their screen differs:
1. On a computer (it is not offered on the phone app), open https://business.facebook.com and choose the business that owns their Page and Instagram account.
2. Inbox, then Automations (sometimes under the inbox's settings).
3. The "Comment to message" automation (it may sit under keyword or comment automations). Choose Instagram and/or Facebook.
4. Enter the keyword. Matching can be exact, so add the common spellings people will type (Hebrew and English, with and without a capital letter).
5. Write the private message: thanks, and the link to what was promised. Keep it to what they asked for; no sales pitch after it.
6. Save, then test it: they need a published post or reel and a second account (a friend's, or a second account of theirs) to comment the word from. The message should arrive within a minute or two.

Tell them two things in one line each: Meta's own description of this feature was not readable when this skill was written, so the menu names above come from guides and may have moved; and a link inside a public comment is not clickable on Instagram, which is why the link goes in the private message.

If they cannot find this automation at all (it may not be offered on their account or in their region yet), say so plainly and stop here. Do not suggest a paid third-party tool unless they ask for one.

Replies written by Claude to every comment are not part of this skill. If they ask, say it needs a service running on their server, and offer to plan it with them as a separate project.
