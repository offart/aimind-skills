#!/usr/bin/env node
/**
 * The marketing dashboard: one HTML page built from the numbers files the 9:00 task saves.
 *
 *   node dashboard.mjs <folder of numbers files> [--out <page.html>]
 *   node dashboard.mjs --example      the shape of one numbers file, with its rules
 *
 * Reads every YYYY-MM-DD.json in the folder (reports/data), keeps each post's newest numbers and
 * its views morning by morning, joins the days of ads and of site visits, and writes one page,
 * by default next to the folder (reports/dashboard.html). No network, no packages, no model:
 * Node 18+ only, and the page opens offline with a double-click. A file with a problem is trimmed
 * or skipped and the problem is printed, so one bad morning never blanks the page. Every
 * comparison on the page is arithmetic in this file; posts with few views are marked and kept
 * out of the lessons, so noise is not read as a lesson.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** Under this many views a share (still there at 3 s, actions per 100) moves by whole tens with one viewer. */
const MIN_VIEWS = 50
/** Ads and site visits on the page: the last this many days of what was saved. */
const WINDOW_DAYS = 30
/** Posts older than this, counted from the newest file, leave the page. */
const POST_DAYS = 180
const SOURCES = ['postiz', 'ads', 'clarity']
const SOURCE_NAMES = { postiz: 'postiz', ads: 'ads', meta: 'ads', 'meta ads': 'ads', clarity: 'clarity', site: 'clarity' }

const RULES = `One numbers file per morning: reports/data/YYYY-MM-DD.json, named by today's date.
Write only what a tool returned; leave a field out when it did not, never 0 for "unknown".
Numbers are plain numbers (no thousands commas, no currency signs). Shares are 0 to 1 (42% is 0.42).

posts: each post Postiz published in the last 28 days, newest first, at most 20.
  For each, Postiz's post analytics with 30 days. For each metric use its "total" when it has one;
  otherwise add up its points, but average them when the metric is marked "average", and take the
  last point when its aggregation is "latest".
  network: Postiz's platform name, lower case (instagram, facebook, youtube, tiktok, linkedin...).
  id: Postiz's post id. type: reel, post, carousel, video, story, short, image or text, when known.
  text: the post's first line. url: only a real link to the post on the network.
  views: the network's views (its impressions when it gives no views).
  avgWatchSec and skipRate: Instagram Reels give them. durationSec: only when known for sure.
channels: each connected channel's follower count today, when Postiz gives one.
ads: from Meta Ads, campaign level, one entry per day: yesterday, plus every day since the newest
  day already saved, at most 30 days back (the first file: the last 30 days, one call by day).
  Only campaigns that spent that day. result: what the campaign's results are, in a few Hebrew
  words, worded the same every day (for example "שיחות בהודעות" or "לידים").
  video: plays and how many watched 25%, 50%, 75% and 100%, for video ads only.
site: from Clarity, one entry per day: yesterday, plus missing days it still has (it keeps about 3).
  deadClicks, rageClicks, quickbacks: how many visits had one. pages: the top pages by visits.
failed: the sources that did not answer this morning, from "postiz", "ads", "clarity".

Then run: node <this skill's folder>/scripts/dashboard.mjs reports/data
If it prints problems in today's file, fix the file once and run it again.
`

const EXAMPLE = {
  date: '2026-12-15',
  posts: [
    {
      network: 'instagram', id: 'cm4k2x9a0001', publishedAt: '2026-12-10T18:30:00Z', type: 'reel',
      text: 'שלושה דברים לבדוק לפני שמזמינים מטבח', url: 'https://www.instagram.com/reel/XXXXXXXX/',
      views: 1840, reach: 1420, likes: 96, comments: 7, shares: 12, saves: 31, reposts: 2, follows: 5,
      avgWatchSec: 11.4, skipRate: 0.41,
    },
    { network: 'facebook', id: 'cm4k2x9a0002', publishedAt: '2026-12-10T18:30:00Z', type: 'video', text: 'שלושה דברים לבדוק לפני שמזמינים מטבח', views: 620, likes: 22, comments: 3, shares: 4 },
  ],
  channels: [
    { network: 'instagram', name: 'the.kitchen.place', followers: 2310 },
    { network: 'facebook', name: 'The Kitchen Place', followers: 1180 },
  ],
  ads: {
    currency: 'ILS',
    days: [
      {
        day: '2026-12-14',
        campaigns: [
          { id: '120210000000000', name: 'הודעות, דצמבר', status: 'ACTIVE', result: 'שיחות בהודעות', spend: 42.5, results: 6, impressions: 3900, clicks: 71, video: { plays: 2100, p25: 980, p50: 610, p75: 380, p100: 220 } },
        ],
      },
    ],
  },
  site: {
    days: [
      { day: '2026-12-14', sessions: 132, scrollDepth: 0.48, activeSec: 41, deadClicks: 9, rageClicks: 2, quickbacks: 14, pages: [{ url: '/', sessions: 88 }, { url: '/prices', sessions: 31 }] },
    ],
  },
  failed: [],
}

// ---------------------------------------------------------------- reading the files

const problems = []
/** Records a problem and returns undefined, so `return note(...)` drops the item it was about. */
const note = (where, what) => {
  problems.push(`${where}: ${what}`)
  return undefined
}
// A real calendar day: Date.parse rolls 2026-02-31 over to March instead of refusing it.
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
const dayMs = (d) => Date.parse(`${d}T12:00:00Z`)
const addDays = (d, n) => new Date(dayMs(d) + n * 86_400_000).toISOString().slice(0, 10)

function str(v, max) {
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v)
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined
}
function count(v, where) {
  if (v === undefined || v === null || v === '') return undefined
  const x = typeof v === 'string' ? Number(v.replace(/[,\s]/g, '')) : v
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) {
    note(where, `${JSON.stringify(v)} is not a number, left out`)
    return undefined
  }
  return x
}
function share(v, where) {
  if (typeof v === 'string' && /%\s*$/.test(v)) {
    const n = Number(v.replace(/[%\s]/g, ''))
    if (Number.isFinite(n)) v = n / 100
  }
  let x = count(v, where)
  if (x === undefined) return undefined
  if (x > 1 && x <= 100) {
    note(where, `${x} read as ${x}%; write shares as 0 to 1`)
    x /= 100
  }
  if (x > 1) {
    note(where, `${x} is not a share, left out`)
    return undefined
  }
  return x
}
const link = (v) => {
  const s = str(v, 600)
  return s && /^https?:\/\/[^\s"'<>]+$/i.test(s) ? s : undefined
}
const put = (o, k, v) => {
  if (v !== undefined) o[k] = v
}
const listOf = (v, where) => {
  if (v === undefined || v === null) return []
  if (Array.isArray(v)) return v
  note(where, 'is not a list, left out')
  return []
}

function cleanPost(p, where) {
  if (!p || typeof p !== 'object') return note(where, 'not an object, skipped')
  const network = str(p.network, 40)?.toLowerCase()
  const id = str(p.id, 200)
  if (!network || !id) return note(where, 'needs "network" and "id", skipped')
  const row = { network, id }
  const at = str(p.publishedAt, 40)
  if (at) {
    const t = Date.parse(at)
    if (Number.isNaN(t)) note(`${where}.publishedAt`, `${JSON.stringify(at)} is not a date, left out`)
    else row.publishedAt = new Date(t).toISOString()
  }
  put(row, 'type', str(p.type, 30)?.toLowerCase())
  put(row, 'text', str(p.text, 300))
  put(row, 'url', link(p.url))
  if (p.url !== undefined && !row.url) note(`${where}.url`, 'not an http(s) link, left out')
  for (const k of ['views', 'reach', 'likes', 'comments', 'shares', 'saves', 'reposts', 'follows', 'avgWatchSec', 'durationSec']) put(row, k, count(p[k], `${where}.${k}`))
  put(row, 'skipRate', share(p.skipRate, `${where}.skipRate`))
  return row
}

function cleanChannel(c, where) {
  if (!c || typeof c !== 'object') return note(where, 'not an object, skipped')
  const network = str(c.network, 40)?.toLowerCase()
  if (!network) return note(where, 'needs "network", skipped')
  const row = { network }
  put(row, 'name', str(c.name, 120))
  put(row, 'followers', count(c.followers, `${where}.followers`))
  return row
}

function cleanAds(a, f) {
  if (a === undefined || a === null) return undefined
  if (typeof a !== 'object') return note(`${f} ads`, 'not an object, left out')
  const out = { days: [] }
  const cur = str(a.currency, 10)?.toUpperCase()
  if (cur && /^[A-Z]{3}$/.test(cur)) out.currency = cur
  else if (cur) note(`${f} ads.currency`, `${cur} is not a 3-letter currency code, left out`)
  for (const [i, d] of listOf(a.days, `${f} ads.days`).entries()) {
    const w = `${f} ads.days[${i}]`
    if (!isDay(d?.day)) {
      note(w, 'needs "day" as YYYY-MM-DD, skipped')
      continue
    }
    const campaigns = []
    for (const [j, c] of listOf(d.campaigns, `${w}.campaigns`).entries()) {
      const cw = `${w}.campaigns[${j}]`
      const id = str(c?.id, 60)
      const name = str(c?.name, 120)
      if (!id && !name) {
        note(cw, 'needs "id" or "name", skipped')
        continue
      }
      const row = {}
      put(row, 'id', id)
      put(row, 'name', name)
      put(row, 'status', str(c.status, 30)?.toUpperCase())
      put(row, 'result', str(c.result, 60))
      for (const k of ['spend', 'results', 'impressions', 'clicks']) put(row, k, count(c[k], `${cw}.${k}`))
      if (c.video && typeof c.video === 'object') {
        const v = {}
        for (const k of ['plays', 'p25', 'p50', 'p75', 'p100']) put(v, k, count(c.video[k], `${cw}.video.${k}`))
        if (v.plays) row.video = v
      }
      campaigns.push(row)
    }
    out.days.push({ day: d.day, campaigns })
  }
  return out
}

function cleanSite(s, f) {
  if (s === undefined || s === null) return undefined
  if (typeof s !== 'object') return note(`${f} site`, 'not an object, left out')
  const out = { days: [] }
  for (const [i, d] of listOf(s.days, `${f} site.days`).entries()) {
    const w = `${f} site.days[${i}]`
    if (!isDay(d?.day)) {
      note(w, 'needs "day" as YYYY-MM-DD, skipped')
      continue
    }
    const row = { day: d.day }
    for (const k of ['sessions', 'activeSec', 'deadClicks', 'rageClicks', 'quickbacks']) put(row, k, count(d[k], `${w}.${k}`))
    put(row, 'scrollDepth', share(d.scrollDepth, `${w}.scrollDepth`))
    const pages = []
    for (const [j, p] of listOf(d.pages, `${w}.pages`).entries()) {
      const url = str(p?.url, 200)
      const sessions = count(p?.sessions, `${w}.pages[${j}].sessions`)
      if (url && sessions !== undefined) pages.push({ url, sessions })
    }
    if (pages.length) row.pages = pages
    out.days.push(row)
  }
  return out
}

function readFolder(dir) {
  const files = readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
  const snaps = []
  for (const f of files) {
    let raw
    try {
      raw = JSON.parse(readFileSync(join(dir, f), 'utf8').replace(/^﻿/, ''))
    } catch (e) {
      note(f, `not valid JSON (${e.message}), skipped`)
      continue
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      note(f, 'is not one JSON object, skipped')
      continue
    }
    const date = f.slice(0, 10)
    if (!isDay(date)) {
      note(f, 'the file name is not a real date, skipped')
      continue
    }
    if (raw.date !== undefined && raw.date !== date) note(f, `"date" says ${JSON.stringify(raw.date)}; the file name wins`)
    snaps.push({
      date,
      posts: listOf(raw.posts, `${f} posts`).map((p, i) => cleanPost(p, `${f} posts[${i}]`)).filter(Boolean),
      channels: listOf(raw.channels, `${f} channels`).map((c, i) => cleanChannel(c, `${f} channels[${i}]`)).filter(Boolean),
      ads: cleanAds(raw.ads, f),
      site: cleanSite(raw.site, f),
      failed: [...new Set(listOf(raw.failed, `${f} failed`).map((x) => SOURCE_NAMES[String(x).toLowerCase().trim()]).filter(Boolean))],
    })
  }
  return snaps
}

// ---------------------------------------------------------------- the model

const mean = (xs) => {
  const ok = xs.filter((x) => typeof x === 'number' && Number.isFinite(x))
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : undefined
}
const firstLine = (s) => (s ?? '').split('\n').map((l) => l.trim()).find((l) => l.length > 0)

function buildModel(snaps, now) {
  const lastDay = snaps[snaps.length - 1].date

  // Posts: the newest row of each, and its views on each morning it was read.
  const latest = new Map()
  const firstSeen = new Map()
  const history = new Map()
  for (const s of snaps)
    for (const p of s.posts) {
      const key = `${p.network}:${p.id}`
      latest.set(key, p)
      if (!firstSeen.has(key)) firstSeen.set(key, s.date)
      if (p.views !== undefined) {
        const h = history.get(key) ?? new Map()
        h.set(s.date, p.views)
        history.set(key, h)
      }
    }
  const oldest = addDays(lastDay, -POST_DAYS)
  const posts = []
  for (const [key, p] of latest) {
    const date = p.publishedAt ?? new Date(dayMs(firstSeen.get(key))).toISOString()
    if (date.slice(0, 10) < oldest) continue
    const views = p.views ?? 0
    const four = ['shares', 'saves', 'comments', 'reposts']
    const acted = four.some((k) => p[k] !== undefined)
    const acts = four.reduce((n, k) => n + (p[k] ?? 0), 0)
    const first = firstLine(p.text)
    posts.push({
      key,
      network: p.network,
      name: first ? (first.length > 70 ? `${first.slice(0, 70)}…` : first) : 'בלי טקסט',
      date,
      type: p.type,
      url: p.url,
      views,
      reach: p.reach,
      avgWatchSec: p.avgWatchSec,
      durationSec: p.durationSec,
      hold3: p.skipRate === undefined ? undefined : 1 - p.skipRate,
      watched: p.durationSec && p.avgWatchSec !== undefined ? Math.min(1, p.avgWatchSec / p.durationSec) : undefined,
      actRate: views > 0 && acted ? (acts / views) * 100 : undefined,
      actions: { shares: p.shares, saves: p.saves, comments: p.comments, reposts: p.reposts, likes: p.likes, follows: p.follows },
      daily: [...(history.get(key) ?? new Map())].sort((a, b) => a[0].localeCompare(b[0])),
      lowData: views < MIN_VIEWS,
    })
  }
  posts.sort((a, b) => b.date.localeCompare(a.date))
  const seen = posts.filter((p) => p.views > 0)
  const solid = posts.filter((p) => !p.lowData)
  const averages = {
    views: mean(seen.map((p) => p.views)),
    hold3: mean(solid.map((p) => p.hold3)),
    actRate: mean(solid.map((p) => p.actRate)),
    watched: mean(solid.map((p) => p.watched)),
  }

  // Followers per channel, morning by morning.
  const ch = new Map()
  for (const s of snaps)
    for (const c of s.channels) {
      if (c.followers === undefined) continue
      const k = `${c.network}|${c.name ?? ''}`
      const e = ch.get(k) ?? { network: c.network, name: c.name, series: [] }
      e.series.push([s.date, c.followers])
      ch.set(k, e)
    }
  const channels = [...ch.values()]

  // Ads: each day once, a later file's numbers for a day replacing an earlier file's (Meta revises them).
  let ads
  const adDays = new Map()
  let currency
  let adsSeen = false
  for (const s of snaps)
    if (s.ads) {
      adsSeen = true
      if (s.ads.currency) currency = s.ads.currency
      for (const d of s.ads.days) adDays.set(d.day, d.campaigns)
    }
  if (adsSeen) {
    const days = [...adDays.keys()].sort()
    const until = days[days.length - 1]
    const from = until ? addDays(until, -(WINDOW_DAYS - 1)) : undefined
    const win = days.filter((d) => d >= from)
    const camps = new Map()
    for (const d of win)
      for (const c of adDays.get(d)) {
        const key = c.id ?? `name:${c.name}`
        const a = camps.get(key) ?? { id: c.id, name: c.name, spend: 0, results: 0, impressions: 0, clicks: 0, video: { plays: 0, p25: 0, p50: 0, p75: 0, p100: 0 }, daily: [] }
        if (c.name) a.name = c.name
        if (c.status) a.status = c.status
        if (c.result) a.result = c.result
        a.spend += c.spend ?? 0
        a.results += c.results ?? 0
        a.impressions += c.impressions ?? 0
        a.clicks += c.clicks ?? 0
        if (c.video) for (const k of Object.keys(a.video)) a.video[k] += c.video[k] ?? 0
        a.daily.push([d, c.spend ?? 0, c.results ?? 0])
        camps.set(key, a)
      }
    const campaigns = [...camps.values()]
      .map((a) => ({
        ...a,
        name: a.name ?? a.id,
        video: a.video.plays > 0 ? a.video : undefined,
        cpr: a.results > 0 ? a.spend / a.results : undefined,
        ctr: a.impressions > 0 ? a.clicks / a.impressions : undefined,
      }))
      .sort((x, y) => y.spend - x.spend)
    // The result most of the money went to; results of different kinds are never added together.
    const byResult = new Map()
    for (const c of campaigns) byResult.set(c.result ?? '', (byResult.get(c.result ?? '') ?? 0) + c.spend)
    const mainResult = [...byResult].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
    ads = {
      currency,
      from: win[0],
      until,
      days: win.length,
      spend: campaigns.reduce((n, c) => n + c.spend, 0),
      clicks: campaigns.reduce((n, c) => n + c.clicks, 0),
      impressions: campaigns.reduce((n, c) => n + c.impressions, 0),
      mainResult,
      resultKinds: byResult.size,
      campaigns,
    }
  }

  // Site visits: each day once, the later file winning, the last WINDOW_DAYS days.
  let site
  const siteDays = new Map()
  let siteSeen = false
  for (const s of snaps)
    if (s.site) {
      siteSeen = true
      for (const d of s.site.days) siteDays.set(d.day, d)
    }
  if (siteSeen) {
    const days = [...siteDays.keys()].sort()
    const until = days[days.length - 1]
    site = { days: days.filter((d) => d >= addDays(until ?? lastDay, -(WINDOW_DAYS - 1))).map((d) => siteDays.get(d)) }
  }

  // Each source: the last morning it answered, and since when it has been failing, if it is.
  const has = { postiz: (s) => s.posts.length > 0 || s.channels.length > 0, ads: (s) => Boolean(s.ads), clarity: (s) => Boolean(s.site) }
  const sources = SOURCES.map((source) => {
    let lastOk
    for (const s of snaps) if (has[source](s) && !s.failed.includes(source)) lastOk = s.date
    let failingSince
    for (let i = snaps.length - 1; i >= 0 && snaps[i].failed.includes(source); i--) failingSince = snaps[i].date
    return { source, lastOk, failingSince }
  })

  return {
    builtAt: now.toISOString(),
    firstDay: snaps[0].date,
    lastDay,
    mornings: snaps.length,
    minViews: MIN_VIEWS,
    posts,
    averages,
    channels,
    ads,
    site,
    sources,
  }
}

// ---------------------------------------------------------------- the page

// The look is the videos dashboard approved on 13.12.2026: light, rounded and accessible, every value
// a business-core token name (--bc-*). Network colours were validated with the dataviz palette script
// (light surface, all pairs, colour-blind included); any other network is grey and always named.
const CSS = `
:root { color-scheme:light;
  --bc-bg:#f5f5f7; --bc-surface:#ffffff; --bc-surface-2:#f3f3f6; --bc-text:#18181b; --bc-text-muted:#5b5b66;
  --bc-border:#e4e4ea; --bc-divider:#ececf1; --bc-hover:#f0f0f4; --bc-selected:#e8e8f6;
  --bc-accent:#5352d6; --bc-accent-text:#4b4acb; --bc-accent-soft:#eeeefd; --bc-focus:#5352d6;
  --bc-success:#1d7f47; --bc-success-soft:#e8f6ee; --bc-danger:#c2372f; --bc-danger-soft:#fdeeed;
  --bc-shadow:0 1px 2px rgb(20 20 40 / .05), 0 4px 16px rgb(20 20 40 / .05);
  --bc-radius-s:10px; --bc-radius-m:16px; --bc-radius-l:24px; --bc-radius-full:999px;
  --bc-space-1:.25rem; --bc-space-2:.5rem; --bc-space-3:.75rem; --bc-space-4:1rem; --bc-space-5:1.5rem; --bc-space-6:2rem; --bc-space-7:3rem;
  --bc-font-sans:"Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,Roboto,"Noto Sans Hebrew",Arial,sans-serif;
  --bc-font-size-s:.9375rem; --bc-font-size-m:1.0625rem; --bc-font-size-l:1.25rem; --bc-font-size-xl:1.875rem;
  --bc-font-weight-regular:400; --bc-font-weight-strong:600; --bc-leading-tight:1.25; --bc-leading-body:1.55;
  --bc-content-max:68rem; --bc-touch-min:2.75rem;
  --net-instagram:#00b894; --net-facebook:#257de0; --net-youtube:#f47230; --net-tiktok:#d6336c; --line-other:#c9c9d3 }
* { box-sizing:border-box; min-width:0 }
body { margin:0; overflow-x:clip; background:var(--bc-bg); color:var(--bc-text); font:var(--bc-font-size-m)/var(--bc-leading-body) var(--bc-font-sans) }
main { max-width:var(--bc-content-max); margin:0 auto; padding:var(--bc-space-6) var(--bc-space-4) var(--bc-space-7); display:grid; gap:var(--bc-space-6) }
h1 { font-size:var(--bc-font-size-xl); line-height:var(--bc-leading-tight); margin:0 }
h2 { font-size:var(--bc-font-size-l); margin:0; display:flex; align-items:center }
p { margin:0 }
.muted { color:var(--bc-text-muted); font-size:var(--bc-font-size-s) }
.card { background:var(--bc-surface); border:1px solid var(--bc-border); border-radius:var(--bc-radius-l); box-shadow:var(--bc-shadow); padding:var(--bc-space-5) }
.stack { display:grid; gap:var(--bc-space-5) }
.head { display:flex; flex-direction:column; gap:var(--bc-space-2) }
.sect { display:grid; gap:var(--bc-space-4) }
.sect > header { display:flex; flex-direction:column; gap:var(--bc-space-1) }
.lessons { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(17rem,100%),1fr)); gap:var(--bc-space-4) }
.lesson { display:flex; flex-direction:column; gap:var(--bc-space-3) }
.tag { align-self:flex-start; background:var(--bc-accent-soft); color:var(--bc-accent-text); border-radius:var(--bc-radius-full); padding:2px var(--bc-space-3); font-size:var(--bc-font-size-s); font-weight:var(--bc-font-weight-strong) }
.lesson .say, .say { font-size:var(--bc-font-size-l); font-weight:var(--bc-font-weight-strong); line-height:1.35 }
.lesson svg { margin-top:auto }
.chartbox { position:relative }
svg { display:block; width:100%; height:auto; overflow:visible }
svg text { font-family:var(--bc-font-sans); fill:var(--bc-text-muted); font-size:13px }
svg .strong { fill:var(--bc-text); font-weight:600 }
.tip { position:absolute; pointer-events:none; background:var(--bc-text); color:#fff; border-radius:var(--bc-radius-s); padding:var(--bc-space-2) var(--bc-space-3); font-size:var(--bc-font-size-s); line-height:1.4; white-space:nowrap; transform:translate(-50%,-110%); opacity:0; transition:opacity .12s; z-index:2 }
.tip.on { opacity:1 }
.toolbar { display:flex; flex-wrap:wrap; gap:var(--bc-space-3) var(--bc-space-5); align-items:center; justify-content:space-between }
.toolbar:empty { display:none }
.seg { display:inline-flex; flex-wrap:wrap; gap:4px; padding:4px; background:var(--bc-surface-2); border-radius:var(--bc-radius-full) }
.seg button { all:unset; box-sizing:border-box; cursor:pointer; min-height:2.5rem; display:inline-flex; align-items:center; padding:0 var(--bc-space-4); border-radius:var(--bc-radius-full); font-size:var(--bc-font-size-s); color:var(--bc-text-muted) }
.seg button[aria-pressed="true"] { background:var(--bc-surface); color:var(--bc-text); font-weight:var(--bc-font-weight-strong); box-shadow:var(--bc-shadow) }
.legend { display:flex; flex-wrap:wrap; gap:var(--bc-space-2) var(--bc-space-4); font-size:var(--bc-font-size-s); color:var(--bc-text-muted) }
.legend span { display:inline-flex; align-items:center }
.list { display:grid; gap:var(--bc-space-1); align-content:start }
.row { all:unset; box-sizing:border-box; cursor:pointer; display:grid; grid-template-columns:minmax(0,1fr) auto; gap:2px var(--bc-space-4); align-items:center; padding:var(--bc-space-3) var(--bc-space-4); border-radius:var(--bc-radius-m); min-height:var(--bc-touch-min) }
.row:hover { background:var(--bc-hover) }
.row[aria-pressed="true"] { background:var(--bc-selected) }
.row:focus-visible, button:focus-visible, a:focus-visible { outline:3px solid var(--bc-focus); outline-offset:2px }
.row .name { font-weight:var(--bc-font-weight-strong); overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.row .meta { grid-column:1; color:var(--bc-text-muted); font-size:var(--bc-font-size-s) }
.row .bar { grid-column:2; grid-row:1 / span 2; width:8rem; display:flex; align-items:center; gap:var(--bc-space-2); font-size:var(--bc-font-size-s); font-variant-numeric:tabular-nums }
.bar .track { flex:1; height:8px; border-radius:var(--bc-radius-full); background:var(--bc-surface-2); overflow:hidden }
.bar .fill { display:block; height:100%; border-radius:var(--bc-radius-full); background:var(--bc-accent) }
.row.low .fill { background:var(--line-other) }
.tiles { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(10rem,100%),1fr)); gap:var(--bc-space-3) }
.tile { background:var(--bc-surface-2); border-radius:var(--bc-radius-m); padding:var(--bc-space-3) var(--bc-space-4); display:flex; flex-direction:column; gap:2px }
.tile b { font-size:var(--bc-font-size-xl); line-height:1.1; font-variant-numeric:tabular-nums }
.vs { font-size:var(--bc-font-size-s); font-weight:var(--bc-font-weight-strong) }
.vs.up { color:var(--bc-success) } .vs.down { color:var(--bc-danger) }
table { width:100%; border-collapse:collapse; font-size:var(--bc-font-size-s); font-variant-numeric:tabular-nums }
th, td { text-align:start; padding:var(--bc-space-2) var(--bc-space-3); border-bottom:1px solid var(--bc-divider); white-space:nowrap }
td.wrap { white-space:normal; min-width:10rem }
th { color:var(--bc-text-muted); font-weight:var(--bc-font-weight-regular) }
.tablewrap { overflow-x:auto }
a { color:var(--bc-accent-text) }
.dot { width:10px; height:10px; border-radius:50%; display:inline-block; margin-inline-end:var(--bc-space-2); flex:none }
.nets { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(14rem,100%),1fr)); gap:var(--bc-space-4) }
.net { display:flex; flex-direction:column; gap:var(--bc-space-2) }
.net b { font-size:var(--bc-font-size-xl); font-variant-numeric:tabular-nums; line-height:1.1 }
.pill { align-self:flex-start; border-radius:var(--bc-radius-full); padding:2px var(--bc-space-3); font-size:var(--bc-font-size-s); font-weight:var(--bc-font-weight-strong) }
.pill.ok { background:var(--bc-success-soft); color:var(--bc-success) } .pill.bad { background:var(--bc-danger-soft); color:var(--bc-danger) } .pill.off { background:var(--bc-surface-2); color:var(--bc-text-muted) }
.close { all:unset; cursor:pointer; color:var(--bc-accent-text); font-size:var(--bc-font-size-s); font-weight:var(--bc-font-weight-strong); padding:var(--bc-space-2) var(--bc-space-4); border-radius:var(--bc-radius-full); background:var(--bc-accent-soft); flex:none }
.dhead { display:flex; justify-content:space-between; align-items:flex-start; gap:var(--bc-space-4) }
.split { display:grid; gap:var(--bc-space-5) }
.split .list { grid-template-columns:repeat(auto-fill,minmax(min(24rem,100%),1fr)); border-top:1px solid var(--bc-divider); padding-top:var(--bc-space-4) }
@media (max-width:820px) { main { padding:var(--bc-space-5) var(--bc-space-3) var(--bc-space-7) } .card { padding:var(--bc-space-4); border-radius:var(--bc-radius-m) } .row { padding:var(--bc-space-3) } .row .bar { width:6rem } }
@media (prefers-reduced-motion:reduce) { .tip { transition:none } }
`

/** Runs in the page. It reads the embedded JSON and draws with textContent only: post texts come from the networks. */
function client() {
  const M = JSON.parse(document.getElementById('data').textContent)
  const NET = { instagram: 'אינסטגרם', facebook: 'פייסבוק', youtube: 'יוטיוב', tiktok: 'טיקטוק', linkedin: 'לינקדאין', threads: 'ת׳רדס', x: 'X', pinterest: 'פינטרסט' }
  const COLOR = { instagram: 'var(--net-instagram)', facebook: 'var(--net-facebook)', youtube: 'var(--net-youtube)', tiktok: 'var(--net-tiktok)' }
  const TYPE = { reel: 'רילס', post: 'פוסט', carousel: 'קרוסלה', video: 'סרטון', story: 'סטורי', short: 'שורטס', image: 'תמונה', text: 'טקסט' }
  const STATUS = { ACTIVE: 'פעיל', PAUSED: 'מושהה', CAMPAIGN_PAUSED: 'מושהה', ADSET_PAUSED: 'מושהה', ARCHIVED: 'בארכיון', DELETED: 'נמחק', IN_PROCESS: 'בבדיקה', WITH_ISSUES: 'יש בעיה', PENDING_REVIEW: 'בבדיקה', DISAPPROVED: 'נדחה' }
  const SRC = { postiz: 'הפוסטים, מ-Postiz', ads: 'המודעות, מ-Meta', clarity: 'האתר, מ-Clarity' }
  const SVGNS = 'http://www.w3.org/2000/svg'
  const app = document.getElementById('app')
  const PHONE = window.innerWidth < 600
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e }
  const sv = (tag, attrs, text) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) if (attrs[k] !== '' && attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; return e }
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x)
  const pct = (x) => (isNum(x) ? Math.round(x * 100) + '%' : '-')
  const pct1 = (x) => (isNum(x) ? (x * 100).toFixed(1) + '%' : '-')
  const num = (x) => (isNum(x) ? Math.round(x).toLocaleString('he-IL') : '-')
  const dayMs = (d) => Date.parse(d + 'T12:00:00Z')
  const addDays = (d, n) => new Date(dayMs(d) + n * 86400000).toISOString().slice(0, 10)
  const between = (a, b) => Math.round((dayMs(b) - dayMs(a)) / 86400000)
  const dmy = (iso) => { const d = new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso); return d.getDate() + '.' + (d.getMonth() + 1) }
  const clip = (t, n) => (t.length > n ? t.slice(0, n) + '…' : t)
  const mean = (xs) => { const ok = xs.filter(isNum); return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : undefined }
  const netName = (n) => NET[n] || n
  const netColor = (n) => COLOR[n] || 'var(--line-other)'
  const cur = M.ads && M.ads.currency
  const money = (x) => {
    if (!isNum(x)) return '-'
    const d = x < 100 ? 2 : 0
    if (!cur) return x.toLocaleString('he-IL', { minimumFractionDigits: d, maximumFractionDigits: d })
    try { return new Intl.NumberFormat('he-IL', { style: 'currency', currency: cur, minimumFractionDigits: d, maximumFractionDigits: d }).format(x) } catch (e) { return x.toFixed(d) + ' ' + cur }
  }
  const nice = (max, whole) => {
    if (!(max > 0)) return { ymax: 1, ticks: [0, 1] }
    const raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw)))
    let step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw)
    if (whole) step = Math.max(1, Math.ceil(step))
    const ymax = Math.ceil(max / step) * step, ticks = []
    for (let y = 0; y <= ymax + step / 1000; y += step) ticks.push(Math.round(y * 1e6) / 1e6)
    return { ymax, ticks }
  }
  const section = (title, sub) => { const s = el('section', 'sect'); const h = el('header'); h.append(el('h2', '', title)); if (sub) h.append(el('p', 'muted', sub)); s.append(h); return s }
  const dotName = (n, text) => { const h = el('h2'); const d = el('span', 'dot'); d.style.background = netColor(n); h.append(d, document.createTextNode(text)); return h }

  // ---- a line chart with a crosshair
  function lineChart(o) {
    // Room on the right for the names written at the lines' ends, so a long name stays inside the card.
    const endLen = Math.max(0, ...o.series.filter((s) => s.end).map((s) => s.end.length))
    const W = PHONE ? 400 : 720, H = 300, L = 64, T = 14, B = 34
    const R = Math.max(o.xunit ? 52 : 24, endLen ? Math.min(PHONE ? 120 : 170, 18 + endLen * 7.5) : 0)
    const xmax = Math.max(1, o.xmax), ymax = o.ymax, yfmt = o.yfmt || pct, xfmt = o.xfmt || String
    const yticks = o.yticks || [0, 0.25, 0.5, 0.75, 1].map((f) => f * ymax)
    const X = (s) => L + (s / xmax) * (W - L - R), Y = (y) => T + (1 - y / ymax) * (H - T - B)
    const box = el('div', 'chartbox'); box.dir = 'ltr'
    const svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': o.label })
    for (const y of yticks) {
      svg.append(sv('line', { x1: L, x2: W - R, y1: Y(y), y2: Y(y), stroke: y === 0 ? 'var(--bc-border)' : 'var(--bc-divider)' }))
      svg.append(sv('text', { x: L - 8, y: Y(y) + 4, 'text-anchor': 'end' }, yfmt(y)))
    }
    const auto = xmax <= 10 ? 1 : xmax <= 20 ? 2 : xmax <= 45 ? 5 : 10
    const step = o.xstep || (PHONE ? auto * 2 : auto)
    for (let s = 0; s <= xmax; s += step) svg.append(sv('text', { x: X(s), y: H - 12, 'text-anchor': 'middle' }, xfmt(s)))
    if (o.xunit) svg.append(sv('text', { x: W - R + 8, y: H - 12 }, o.xunit))
    for (const s of o.series) {
      if (!s.pts.length) continue
      const d = s.pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(Math.min(ymax, p[1])).toFixed(1)).join(' ')
      svg.append(sv('path', { d, fill: 'none', stroke: s.color, 'stroke-width': s.width || 2, 'stroke-dasharray': s.dash || '', 'stroke-linejoin': 'round', 'stroke-linecap': 'round', opacity: s.opacity === undefined ? 1 : s.opacity }))
      if (s.pts.length === 1) svg.append(sv('circle', { cx: X(s.pts[0][0]), cy: Y(Math.min(ymax, s.pts[0][1])), r: 4, fill: s.color }))
    }
    const ends = o.series.filter((s) => s.end && s.pts.length).map((s) => { const p = s.pts[s.pts.length - 1]; return { s, x: X(p[0]), y: Y(Math.min(ymax, p[1])) } }).sort((a, b) => a.y - b.y)
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 16) ends[i].y = ends[i - 1].y + 16
    for (const e of ends) svg.append(sv('text', { x: e.x + 6, y: e.y + 4, class: 'strong' }, e.s.end))
    const cross = sv('line', { y1: T, y2: H - B, stroke: 'var(--bc-text-muted)', 'stroke-width': 1, opacity: 0 })
    svg.append(cross)
    const hit = sv('rect', { x: L, y: T, width: W - L - R, height: H - T - B, fill: 'transparent' })
    svg.append(hit)
    const tip = el('div', 'tip'); tip.dir = 'rtl'
    box.append(svg, tip)
    const named = o.series.filter((s) => s.name && s.pts.length)
    const show = (ev) => {
      const r = svg.getBoundingClientRect(); const sx = ((ev.clientX - r.left) / r.width) * W
      const s = Math.max(0, Math.min(xmax, Math.round(((sx - L) / (W - L - R)) * xmax)))
      cross.setAttribute('x1', X(s)); cross.setAttribute('x2', X(s)); cross.setAttribute('opacity', 1)
      tip.textContent = ''
      tip.append(el('div', '', (o.xname ? o.xname + ' ' : '') + xfmt(s)))
      for (const n of named) { const p = n.pts.reduce((b, q) => (Math.abs(q[0] - s) < Math.abs(b[0] - s) ? q : b), n.pts[0]); if (Math.abs(p[0] - s) <= Math.max(1, xmax / 40)) tip.append(el('div', '', n.name + ': ' + yfmt(p[1]))) }
      tip.style.left = Math.max(80, Math.min(r.width - 80, (X(s) / W) * r.width)) + 'px'; tip.style.top = (T / H) * r.height + 8 + 'px'; tip.classList.add('on')
    }
    hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show)
    hit.addEventListener('pointerleave', () => { cross.setAttribute('opacity', 0); tip.classList.remove('on') })
    return box
  }

  // ---- horizontal bars with the value at the end
  function miniBars(items, label, fmt, wide) {
    const W = wide ? (PHONE ? 400 : 720) : 320, rowH = 34, H = items.length * rowH, L = wide ? (PHONE ? 190 : 320) : 132
    const max = Math.max(...items.map((i) => i.value)) || 1
    const svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': label })
    items.forEach((it, i) => {
      const y = i * rowH
      svg.append(sv('text', { x: W, y: y + 21, 'text-anchor': 'end', class: it.strong ? 'strong' : '' }, it.label))
      const w = Math.max(6, ((W - L - 72) * it.value) / max)
      svg.append(sv('rect', { x: W - L - w, y: y + 8, width: w, height: 18, rx: 9, fill: it.color || 'var(--bc-accent)', opacity: it.strong || it.color ? 1 : 0.4 }))
      svg.append(sv('text', { x: W - L - w - 8, y: y + 22, 'text-anchor': 'end', class: 'strong' }, fmt(it.value)))
    })
    const box = el('div'); box.dir = 'ltr'; box.append(svg); return box
  }

  // ---- a number on a tile, against the average when there is one
  function tile(label, value, x, avg, lowerIsBetter) {
    const t = el('div', 'tile'); t.append(el('span', 'muted', label), el('b', '', value))
    if (isNum(x) && isNum(avg) && avg > 0) {
      const r = x / avg - 1
      if (Math.abs(r) >= 0.1) t.append(el('span', 'vs ' + ((r > 0) !== Boolean(lowerIsBetter) ? 'up' : 'down'), (r > 0 ? '+' : '') + Math.round(r * 100) + '% מהממוצע'))
    }
    return t
  }

  const posts = M.posts
  const A = M.averages
  const solid = posts.filter((p) => !p.lowData)
  const hasPosts = posts.length > 0, hasAds = Boolean(M.ads), hasSite = Boolean(M.site && M.site.days.length)

  // ---- header
  const head = el('header', 'head')
  head.append(el('h1', '', 'מה עובד אצלכם'))
  head.append(el('p', 'muted', (M.mornings > 1 ? 'המספרים מ-' + M.mornings + ' בקרים, ' + dmy(M.firstDay) + ' עד ' + dmy(M.lastDay) : 'המספרים מהבוקר של ' + dmy(M.lastDay)) + '. העמוד נבנה מחדש כל בוקר.'))
  app.append(head)
  if (!hasPosts && !hasAds && !hasSite) app.append(el('p', 'card muted', 'עוד אין מספרים בקבצים. הם יגיעו מהדוח של הבוקר.'))

  // ---- 1. what we learned
  const lessons = []
  const byNet = {}
  for (const p of posts) byNet[p.network] = (byNet[p.network] || 0) + p.views
  const netTotal = Object.values(byNet).reduce((a, b) => a + b, 0)
  const ranked = Object.keys(byNet).filter((n) => byNet[n] > 0).sort((a, b) => byNet[b] - byNet[a])
  if (ranked.length >= 2) {
    const top = byNet[ranked[0]] / netTotal
    lessons.push({ say: (top >= 0.5 ? 'רוב הצפיות בפוסטים מגיעות מ' : 'הכי הרבה צפיות בפוסטים מגיעות מ') + netName(ranked[0]) + ', ' + pct(top) + ' מכולן.', basis: num(netTotal) + ' צפיות ב-' + posts.length + ' פוסטים.', chart: miniBars(ranked.map((n) => ({ label: netName(n), value: byNet[n], color: netColor(n), strong: n === ranked[0] })), 'צפיות לפי רשת', num) })
  }
  const byType = {}
  for (const p of posts) if (p.type && p.views > 0) (byType[p.type] = byType[p.type] || []).push(p)
  const typeRows = Object.entries(byType).filter(([, ps]) => ps.length >= 2).map(([t, ps]) => ({ label: TYPE[t] || t, n: ps.length, views: mean(ps.map((p) => p.views)) })).sort((a, b) => b.views - a.views)
  if (typeRows.length >= 2) lessons.push({ say: 'פוסטים מסוג ' + typeRows[0].label + ' קיבלו הכי הרבה צפיות: ' + num(typeRows[0].views) + ' לפוסט בממוצע.', basis: typeRows.map((r) => r.label + ' ' + r.n).join(', ') + ' פוסטים.', chart: miniBars(typeRows.map((r, i) => ({ label: r.label, value: r.views, strong: i === 0 })), 'צפיות בממוצע לפי סוג פוסט', num) })
  const held = solid.filter((p) => isNum(p.hold3)).sort((a, b) => b.hold3 - a.hold3)
  if (held.length >= 3) lessons.push({ say: 'בממוצע ' + pct(A.hold3) + ' מהצופים נשארים אחרי 3 השניות הראשונות. בפוסט הכי טוב ' + pct(held[0].hold3) + '.', basis: held.length + ' סרטונים עם ' + M.minViews + ' צפיות ומעלה.', chart: miniBars(held.slice(0, 5).map((p, i) => ({ label: clip(p.name, 13), value: p.hold3, strong: i === 0 })), 'כמה נשארו אחרי 3 שניות, בסרטונים הכי טובים', pct) })
  if (hasAds) {
    const same = M.ads.campaigns.filter((c) => (c.result || '') === M.ads.mainResult && c.results > 0 && c.spend > 0).sort((a, b) => a.cpr - b.cpr)
    if (same.length >= 2) lessons.push({ say: 'הקמפיין הכי משתלם: "' + clip(same[0].name, 32) + '", ' + money(same[0].cpr) + ' לכל תוצאה.', basis: same.length + ' קמפיינים עם אותה תוצאה (' + (M.ads.mainResult || 'תוצאות') + '), ' + num(same.reduce((n, c) => n + c.results, 0)) + ' תוצאות, ' + dmy(M.ads.from) + ' עד ' + dmy(M.ads.until) + '.', chart: miniBars(same.slice(0, 5).map((c, i) => ({ label: clip(c.name, 13), value: c.cpr, strong: i === 0 })), 'עלות לתוצאה לפי קמפיין', money) })
  }
  if (hasSite) {
    const D = M.site.days.filter((d) => isNum(d.sessions)), last = M.site.days[M.site.days.length - 1].day
    const wk = (a, b) => D.filter((d) => between(d.day, last) >= a && between(d.day, last) <= b)
    const w1 = wk(0, 6), w2 = wk(7, 13)
    if (w1.length >= 5 && w2.length >= 5) {
      const m1 = mean(w1.map((d) => d.sessions)), m2 = mean(w2.map((d) => d.sessions))
      if (m2 > 0) {
        const ch = m1 / m2 - 1
        lessons.push({ say: Math.abs(ch) < 0.05 ? 'הביקורים באתר יציבים: ' + num(m1) + ' ביום, בערך כמו בשבוע שלפני.' : 'הביקורים באתר ' + (ch > 0 ? 'עלו' : 'ירדו') + ' ב-' + pct(Math.abs(ch)) + ' בשבוע האחרון: ' + num(m1) + ' ביום, לעומת ' + num(m2) + '.', basis: 'ממוצע ליום, השבוע האחרון מול השבוע שלפניו.', chart: miniBars([{ label: 'השבוע שלפני', value: m2 }, { label: 'השבוע האחרון', value: m1, strong: true }], 'ביקורים ביום, שבוע מול שבוע', num) })
      }
    }
  }
  if (hasPosts || hasAds || hasSite) {
    const s1 = section('מה למדנו', 'מחושב מחדש כל בוקר מהמספרים. כשיש מעט נתונים, אלה כיוונים ולא חוקים.')
    if (lessons.length) {
      const lg = el('div', 'lessons')
      lessons.forEach((l, i) => { const c = el('article', 'card lesson'); c.append(el('span', 'tag', 'לקח ' + (i + 1)), el('p', 'say', l.say), el('p', 'muted', l.basis), l.chart); lg.append(c) })
      s1.append(lg)
    } else s1.append(el('p', 'card muted', 'עוד אין מספיק מספרים ללקחים. הם יופיעו אחרי כמה בקרים.'))
    app.append(s1)
  }

  // ---- 2. the map of posts, its list, and one post on click
  let selected = null
  let drawMap = () => {}, drawGrowth = () => {}
  const detail = el('section', 'card'); detail.hidden = true
  const METRICS = {
    hold3: { label: 'נשארו אחרי 3 שניות', share: true, fmt: pct, get: (p) => p.hold3, best: 'הכי נשארו' },
    act: { label: 'פעולות על כל 100 צפיות', share: false, fmt: (x) => x.toFixed(1), get: (p) => p.actRate, best: 'הכי הרבה פעולות' },
  }
  const plotted = (k) => posts.filter((p) => p.views > 0 && isNum(METRICS[k].get(p)))
  const avail = Object.keys(METRICS).filter((k) => plotted(k).length > 0)
  let metric = plotted('hold3').length >= 3 ? 'hold3' : avail.includes('act') ? 'act' : avail[0]
  if (hasPosts) {
    const s2 = section('מפת הפוסטים', metric ? 'כל נקודה היא פוסט. ימינה יותר צפיות, והגובה לפי ' + (avail.length > 1 ? 'הכפתור שבחרתם' : METRICS[metric].label) + '. לחיצה על נקודה או על שורה פותחת את הפוסט.' : 'כל שורה היא פוסט. לחיצה פותחת אותו.')
    const card = el('div', 'card stack'); const bar = el('div', 'toolbar'); const split = el('div', 'split')
    card.append(bar, split); s2.append(card); app.append(s2); app.append(detail)
    const nets = [...new Set(posts.map((p) => p.network))]
    function scatter() {
      const m = METRICS[metric], pts = plotted(metric)
      const W = PHONE ? 400 : 900, H = PHONE ? 340 : 400, L = 56, R = 16, T = 16, B = 44
      const lo = Math.log10(Math.max(1, Math.min(...pts.map((p) => p.views)) * 0.7)), hi = Math.max(lo + 0.5, Math.log10(Math.max(...pts.map((p) => p.views)) * 1.4))
      const top = Math.max(...pts.map(m.get))
      const ymax = m.share ? Math.min(1, Math.max(0.5, Math.ceil(top * 4) / 4)) : nice(top).ymax
      const ticks = m.share ? [0, 0.25, 0.5, 0.75, 1].filter((y) => y <= ymax + 1e-9) : nice(top).ticks
      const X = (v) => L + ((Math.log10(v) - lo) / (hi - lo)) * (W - L - R), Y = (y) => T + (1 - Math.min(y, ymax) / ymax) * (H - T - B)
      const box = el('div', 'chartbox'); box.dir = 'ltr'
      const svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'כל פוסט כנקודה, לפי צפיות ולפי ' + m.label })
      for (const y of ticks) { svg.append(sv('line', { x1: L, x2: W - R, y1: Y(y), y2: Y(y), stroke: y === 0 ? 'var(--bc-border)' : 'var(--bc-divider)' })); svg.append(sv('text', { x: L - 8, y: Y(y) + 4, 'text-anchor': 'end' }, m.fmt(y))) }
      for (const t of [1, 3, 10, 30, 100, 300, 1000, 3000, 10000, 30000, 100000, 300000, 1000000]) if (Math.log10(t) >= lo && Math.log10(t) <= hi) svg.append(sv('text', { x: X(t), y: H - 20, 'text-anchor': 'middle' }, num(t)))
      svg.append(sv('text', { x: (L + W - R) / 2, y: H - 2, 'text-anchor': 'middle' }, 'צפיות ←'))
      const avg = metric === 'hold3' ? A.hold3 : A.actRate
      if (isNum(avg)) { svg.append(sv('line', { x1: L, x2: W - R, y1: Y(avg), y2: Y(avg), stroke: 'var(--bc-accent)', 'stroke-dasharray': '5 5' })); svg.append(sv('text', { x: L + 4, y: Y(avg) - 6 }, 'ממוצע ' + m.fmt(avg))) }
      const tip = el('div', 'tip'); tip.dir = 'rtl'
      const best = solid.filter((p) => isNum(m.get(p))).sort((a, b) => m.get(b) - m.get(a))[0]
      const most = [...pts].sort((a, b) => b.views - a.views)[0]
      for (const p of pts) {
        const g = sv('g', { style: 'cursor:pointer' }), cx = X(p.views), cy = Y(m.get(p))
        g.append(sv('circle', { cx, cy, r: 18, fill: 'transparent' }))
        g.append(sv('circle', { cx, cy, r: p === selected ? 12 : 8, fill: p.lowData ? 'var(--bc-surface)' : netColor(p.network), stroke: p.lowData ? netColor(p.network) : 'var(--bc-surface)', 'stroke-width': 2 }))
        if (p === best || p === most) { const right = cx > W * 0.6; g.append(sv('text', { x: cx + (right ? -14 : 14), y: cy + 4, 'text-anchor': right ? 'end' : 'start', class: 'strong' }, p === best ? m.best : 'הכי הרבה צפיות')) }
        g.addEventListener('pointerenter', () => { const r = svg.getBoundingClientRect(); tip.textContent = clip(p.name, 40) + ' · ' + num(p.views) + ' צפיות · ' + m.fmt(m.get(p)); tip.style.left = Math.max(120, Math.min(r.width - 120, (cx / W) * r.width)) + 'px'; tip.style.top = (cy / H) * r.height - 10 + 'px'; tip.classList.add('on') })
        g.addEventListener('pointerleave', () => tip.classList.remove('on'))
        g.addEventListener('click', () => { tip.classList.remove('on'); select(p, true) })
        svg.append(g)
      }
      box.append(svg, tip)
      return box
    }
    function list() {
      const m = metric && METRICS[metric]
      const box = el('div', 'list'); box.setAttribute('aria-label', 'כל הפוסטים')
      const top = m ? Math.max(...posts.map((p) => m.get(p) || 0)) || 1 : 1
      for (const p of posts) {
        const b = el('button', 'row' + (p.lowData ? ' low' : '')); b.type = 'button'; b.setAttribute('aria-pressed', String(p === selected))
        b.append(el('span', 'name', p.name))
        if (m) { const v = m.get(p); const bar = el('span', 'bar'); const tr = el('span', 'track'); const f = el('span', 'fill'); f.style.width = (isNum(v) ? Math.min(100, Math.round((v / (m.share ? 1 : top)) * 100)) : 0) + '%'; tr.append(f); bar.append(tr, el('span', '', isNum(v) ? m.fmt(v) : '-')); b.append(bar) }
        b.append(el('span', 'meta', dmy(p.date) + ' · ' + netName(p.network) + (p.type ? ' · ' + (TYPE[p.type] || p.type) : '') + ' · ' + num(p.views) + ' צפיות' + (p.lowData ? ' · מעט נתונים' : '')))
        b.addEventListener('click', () => select(p, true))
        box.append(b)
      }
      return box
    }
    drawMap = () => {
      bar.textContent = ''; split.textContent = ''
      if (avail.length > 1) {
        const seg = el('div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'מה מראה הגובה במפה')
        for (const k of avail) { const b = el('button', '', METRICS[k].label); b.type = 'button'; b.setAttribute('aria-pressed', String(k === metric)); b.addEventListener('click', () => { metric = k; drawMap() }); seg.append(b) }
        bar.append(seg)
      }
      if (nets.length > 1) { const lg = el('div', 'legend'); for (const n of nets) { const i = el('span'); const d = el('span', 'dot'); d.style.background = netColor(n); i.append(d, document.createTextNode(netName(n))); lg.append(i) } bar.append(lg) }
      if (metric) split.append(scatter())
      split.append(list())
    }
    drawMap()
  }
  function growthPts(p) { return p.daily.map((q) => [Math.max(0, Math.round((dayMs(q[0]) - Date.parse(p.date)) / 86400000)), q[1]]) }
  function unselect() { detail.hidden = true; selected = null; drawMap(); drawGrowth() }
  function select(p, scroll) {
    selected = p
    drawMap(); drawGrowth()
    detail.hidden = false; detail.textContent = ''
    detail.className = 'card stack'
    const dh = el('div', 'dhead'); const tt = el('div', 'head'); tt.append(el('h2', '', p.name))
    tt.append(el('p', 'muted', dmy(p.date) + ' · ' + netName(p.network) + (p.type ? ' · ' + (TYPE[p.type] || p.type) : '') + (p.durationSec ? ' · ' + Math.round(p.durationSec) + ' שניות' : '')))
    const x = el('button', 'close', 'סגירה'); x.type = 'button'; x.addEventListener('click', unselect)
    dh.append(tt, x); detail.append(dh)
    if (p.lowData) detail.append(el('p', 'muted', 'יש לו עדיין פחות מ-' + M.minViews + ' צפיות, אז האחוזים כאן יכולים לזוז הרבה.'))
    const tiles = el('div', 'tiles')
    tiles.append(tile('צפיות', num(p.views), p.views, A.views))
    if (isNum(p.reach)) tiles.append(tile('הגיעו לאנשים', num(p.reach)))
    if (isNum(p.hold3)) tiles.append(tile('נשארו אחרי 3 שניות', pct(p.hold3), p.hold3, A.hold3))
    if (isNum(p.avgWatchSec)) tiles.append(tile('צפייה ממוצעת', p.avgWatchSec.toFixed(1) + ' ש׳'))
    if (isNum(p.watched)) tiles.append(tile('נצפה מהסרטון', pct(p.watched), p.watched, A.watched))
    if (isNum(p.actRate)) tiles.append(tile('פעולות על כל 100 צפיות', p.actRate.toFixed(1), p.actRate, A.actRate))
    detail.append(tiles)
    const at = el('div', 'tiles')
    for (const [label, k] of [['שיתופים', 'shares'], ['שמירות', 'saves'], ['תגובות', 'comments'], ['ריפוסטים', 'reposts'], ['לייקים', 'likes'], ['עוקבים חדשים', 'follows']]) if (isNum(p.actions[k])) at.append(tile(label, num(p.actions[k])))
    if (at.childElementCount) detail.append(at)
    if (p.daily.length >= 2) {
      const pts = growthPts(p), yt = nice(Math.max(...pts.map((q) => q[1])), true)
      const g = el('div'); g.append(el('p', 'muted', 'צפיות מצטברות, לפי ימים מאז שעלה.'))
      g.append(lineChart({ xmax: Math.max(3, pts[pts.length - 1][0]), ymax: yt.ymax, yticks: yt.ticks, yfmt: num, xunit: 'ימים', xname: 'יום', series: [{ pts, color: 'var(--bc-accent)', width: 3, name: 'צפיות' }], label: 'צפיות מצטברות של הפוסט לפי ימים' }))
      detail.append(g)
    }
    if (p.url) { const a = el('a', '', 'לפוסט ברשת'); a.href = p.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; const lp = el('p'); lp.append(a); detail.append(lp) }
    if (scroll) detail.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && selected) unselect() })

  // ---- 3. how each post grew
  const grown = posts.filter((p) => p.daily.length >= 2).slice(0, 20)
  if (grown.length) {
    const s3 = section('איך כל פוסט גדל', 'צפיות מצטברות, לפי ימים מאז שעלה. קו שנהיה שטוח הוא פוסט שהפסיק להתפזר.')
    const c3 = el('div', 'card'); s3.append(c3); app.append(s3)
    drawGrowth = () => {
      c3.textContent = ''
      const xmax = Math.max(7, ...grown.map((p) => growthPts(p).slice(-1)[0][0]))
      const yt = nice(Math.max(...grown.map((p) => p.daily[p.daily.length - 1][1])), true)
      const lead = [...grown].sort((a, b) => b.views - a.views).slice(0, 3)
      const series = grown.filter((p) => p !== selected).map((p) => ({ pts: growthPts(p), color: lead.includes(p) ? 'var(--bc-accent)' : 'var(--line-other)', width: lead.includes(p) ? 2.5 : 1.5, name: lead.includes(p) ? clip(p.name, 22) : undefined, end: lead.includes(p) ? clip(p.name, 14) : undefined }))
      if (selected && selected.daily.length >= 2) series.push({ pts: growthPts(selected), color: 'var(--bc-text)', width: 3, name: 'שבחרתם', end: 'שבחרתם' })
      c3.append(lineChart({ xmax, ymax: yt.ymax, yticks: yt.ticks, yfmt: num, xunit: 'ימים', xname: 'יום', series, label: 'צפיות מצטברות של כל פוסט, לפי ימים מאז שעלה' }))
    }
    drawGrowth()
  }

  // ---- 4. what people did with each post
  const actRate = (p) => (isNum(p.actRate) ? p.actRate : 0)
  const acted = posts.filter((p) => p.views >= 20 && actRate(p) > 0).sort((a, b) => actRate(b) - actRate(a)).slice(0, 15)
  if (acted.length) {
    const s4 = section('מה אנשים עשו עם הפוסט', 'שיתופים, שמירות, תגובות וריפוסטים על כל 100 צפיות. זה מה שהרשתות בודקות כשהן מחליטות אם להפיץ.')
    const c4 = el('div', 'card stack'); s4.append(c4); app.append(s4)
    c4.append(miniBars(acted.map((p, i) => ({ label: clip(p.name, PHONE ? 22 : 40), value: actRate(p), strong: i < 3 })), 'פעולות על כל 100 צפיות, לכל פוסט', (x) => x.toFixed(1), true))
    const none = posts.filter((p) => p.views >= 20 && isNum(p.actRate) && p.actRate === 0).length
    if (none) c4.append(el('p', 'muted', 'בעוד ' + none + ' פוסטים אין אף שיתוף, שמירה, תגובה או ריפוסט.'))
    const tot = { shares: 0, saves: 0, comments: 0, reposts: 0, likes: 0 }
    for (const p of posts) for (const k in tot) tot[k] += p.actions[k] || 0
    c4.append(el('p', 'muted', 'בסך הכל: ' + num(tot.shares) + ' שיתופים, ' + num(tot.saves) + ' שמירות, ' + num(tot.comments) + ' תגובות, ' + num(tot.reposts) + ' ריפוסטים, ' + num(tot.likes) + ' לייקים.'))
  }

  // ---- 5. the ads
  if (hasAds) {
    const AD = M.ads
    const s5 = section('המודעות', AD.days ? 'מ-Meta, ' + dmy(AD.from) + ' עד ' + dmy(AD.until) + '.' : 'מ-Meta.')
    const c5 = el('div', 'card stack'); s5.append(c5); app.append(s5)
    if (!AD.campaigns.length) c5.append(el('p', 'muted', 'לא הייתה הוצאה על מודעות בימים האלה.'))
    else {
      const main = AD.campaigns.filter((c) => (c.result || '') === AD.mainResult)
      const mr = main.reduce((n, c) => n + c.results, 0), ms = main.reduce((n, c) => n + c.spend, 0)
      const tiles = el('div', 'tiles')
      tiles.append(tile('הוצאה', money(AD.spend)))
      tiles.append(tile(AD.mainResult || 'תוצאות', num(mr)))
      tiles.append(tile('עלות לתוצאה', mr > 0 ? money(ms / mr) : '-'))
      if (AD.impressions > 0) tiles.append(tile('הקליקו מתוך מי שראה', pct1(AD.clicks / AD.impressions)))
      c5.append(tiles)
      if (AD.resultKinds > 1) c5.append(el('p', 'muted', 'יש כאן כמה סוגי תוצאות. האריחים מראים את "' + (AD.mainResult || 'תוצאות') + '", שעליה הוצא הכי הרבה, והטבלה מראה את כולן.'))
      const looks = [{ color: 'var(--bc-accent)', width: 3 }, { color: 'var(--bc-text-muted)', width: 2, dash: '6 6' }, { color: 'var(--line-other)', width: 2.5 }]
      const lines = main.filter((c) => c.results > 0).slice(0, 3).map((c, i) => {
        let s = 0, r = 0; const pts = []
        for (const q of c.daily) { s += q[1]; r += q[2]; if (r > 0) pts.push([between(AD.from, q[0]), s / r]) }
        return Object.assign({ pts, name: clip(c.name, 22), end: clip(c.name, 14) }, looks[i])
      }).filter((z) => z.pts.length >= 2)
      if (lines.length) {
        const yt = nice(Math.max(...lines.flatMap((z) => z.pts.map((q) => q[1]))))
        const g = el('div'); g.append(el('p', 'say', 'כמה עולה תוצאה, לאורך הזמן'), el('p', 'muted', 'המחיר לכל תוצאה מתחילת התקופה ועד כל יום. קו שיורד הוא קמפיין שנהיה זול יותר.'))
        g.append(lineChart({ xmax: between(AD.from, AD.until), ymax: yt.ymax, yticks: yt.ticks, yfmt: money, xfmt: (i) => dmy(addDays(AD.from, i)), series: lines, label: 'עלות מצטברת לכל תוצאה, לפי קמפיין' }))
        c5.append(g)
      }
      const tw = el('div', 'tablewrap'); const tb = el('table'); const hr = el('tr')
      for (const h of ['קמפיין', 'מצב', 'תוצאה', 'הוצאה', 'תוצאות', 'עלות לתוצאה', 'הקליקו']) hr.append(el('th', '', h))
      tb.append(hr)
      for (const c of AD.campaigns) {
        const tr = el('tr'); tr.append(el('td', 'wrap', c.name))
        for (const v of [STATUS[c.status] || c.status || '-', c.result || '-', money(c.spend), num(c.results), isNum(c.cpr) ? money(c.cpr) : '-', isNum(c.ctr) ? pct1(c.ctr) : '-']) tr.append(el('td', '', v))
        tb.append(tr)
      }
      tw.append(tb); c5.append(tw)
      const vids = AD.campaigns.filter((c) => c.video && c.video.plays > 0).sort((a, b) => b.video.plays - a.video.plays).slice(0, 3)
      if (vids.length) {
        const g = el('div'); g.append(el('p', 'say', 'איפה עוזבים את מודעות הווידאו'), el('p', 'muted', 'מכל מי שהתחיל לצפות, כמה עוד צפו ברבע, בחצי, בשלושה רבעים ועד הסוף.'))
        const series = vids.map((c, i) => Object.assign({ pts: [[0, 1], [25, c.video.p25], [50, c.video.p50], [75, c.video.p75], [100, c.video.p100]].filter((q) => isNum(q[1])).map((q) => [q[0], q[0] === 0 ? 1 : q[1] / c.video.plays]), name: clip(c.name, 22), end: clip(c.name, 14) }, looks[i]))
        g.append(lineChart({ xmax: 100, ymax: 1, xstep: 25, xfmt: (s) => s + '%', xname: 'עד', series, label: 'כמה צופים נשארו לאורך מודעת הווידאו, לפי קמפיין' }))
        c5.append(g)
      }
    }
  }

  // ---- 6. the site
  if (hasSite) {
    const D = M.site.days, Lst = D[D.length - 1], prev = D.slice(0, -1)
    const pv = (k) => mean(prev.map((d) => d[k]))
    const per = (d, k) => (isNum(d[k]) && d.sessions > 0 ? d[k] / d.sessions : undefined)
    const pvPer = (k) => mean(prev.map((d) => per(d, k)))
    const s6 = section('האתר', 'מ-Clarity. האריחים מראים את ' + dmy(Lst.day) + (prev.length ? ', מול הממוצע של הימים שלפניו.' : '.'))
    const c6 = el('div', 'card stack'); s6.append(c6); app.append(s6)
    const tiles = el('div', 'tiles')
    if (isNum(Lst.sessions)) tiles.append(tile('ביקורים', num(Lst.sessions), Lst.sessions, pv('sessions')))
    if (isNum(Lst.scrollDepth)) tiles.append(tile('כמה מהעמוד גללו', pct(Lst.scrollDepth), Lst.scrollDepth, pv('scrollDepth')))
    if (isNum(Lst.activeSec)) tiles.append(tile('זמן פעיל בביקור', Math.round(Lst.activeSec) + ' ש׳', Lst.activeSec, pv('activeSec')))
    for (const [label, k] of [['ביקורים עם לחיצה שלא הגיבה', 'deadClicks'], ['ביקורים עם לחיצות בעצבים', 'rageClicks'], ['ביקורים שחזרו מהר אחורה', 'quickbacks']]) { const v = per(Lst, k); if (isNum(v)) tiles.append(tile(label, pct(v), v, pvPer(k), true)) }
    c6.append(tiles)
    const sd = D.filter((d) => isNum(d.sessions))
    if (sd.length >= 2) {
      const x0 = sd[0].day, yt = nice(Math.max(...sd.map((d) => d.sessions)), true)
      c6.append(lineChart({ xmax: between(x0, sd[sd.length - 1].day), ymax: yt.ymax, yticks: yt.ticks, yfmt: num, xfmt: (i) => dmy(addDays(x0, i)), series: [{ pts: sd.map((d) => [between(x0, d.day), d.sessions]), color: 'var(--bc-accent)', width: 2.5, name: 'ביקורים' }], label: 'ביקורים באתר לפי יום' }))
    }
    if (Lst.pages && Lst.pages.length) {
      const tw = el('div', 'tablewrap'); const tb = el('table'); const hr = el('tr'); hr.append(el('th', '', 'העמודים הכי נצפים, ' + dmy(Lst.day)), el('th', '', 'ביקורים')); tb.append(hr)
      for (const pg of [...Lst.pages].sort((a, b) => b.sessions - a.sessions).slice(0, 10)) { const tr = el('tr'); const u = el('td', 'wrap', pg.url); u.dir = 'ltr'; u.style.textAlign = 'right'; tr.append(u, el('td', '', num(pg.sessions))); tb.append(tr) }
      tw.append(tb); c6.append(tw)
    }
  }

  // ---- 7. the networks
  const nets = [...new Set([...posts.map((p) => p.network), ...M.channels.map((c) => c.network)])]
  if (nets.length) {
    const s7 = section('הרשתות', 'צפיות בכל הפוסטים מכל רשת, ועוקבים.')
    const ng = el('div', 'nets')
    for (const n of nets) {
      const c = el('article', 'card net'); c.append(dotName(n, netName(n)))
      c.append(el('b', '', num(posts.filter((p) => p.network === n).reduce((a, p) => a + p.views, 0))), el('span', 'muted', 'צפיות בפוסטים'))
      const chs = M.channels.filter((x) => x.network === n)
      for (const ch of chs) {
        const first = ch.series[0], last = ch.series[ch.series.length - 1], d = last[1] - first[1]
        c.append(el('span', '', num(last[1]) + ' עוקבים' + (chs.length > 1 && ch.name ? ' ב-' + ch.name : '') + (ch.series.length > 1 && d !== 0 ? ', ' + (d > 0 ? 'עלה' : 'ירד') + ' ב-' + num(Math.abs(d)) + ' מאז ' + dmy(first[0]) : '')))
      }
      ng.append(c)
    }
    s7.append(ng); app.append(s7)
  }

  // ---- 8. where the numbers come from
  const s8 = section('מאיפה המספרים', 'הדוח של הבוקר קורא את שלושת המקורות. כשמקור לא עונה, מוצגים המספרים מהפעם האחרונה שענה.')
  const ng8 = el('div', 'nets')
  for (const src of M.sources) {
    const c = el('article', 'card net'); c.append(el('h2', '', SRC[src.source]))
    c.append(el('span', 'pill ' + (src.failingSince ? 'bad' : src.lastOk ? 'ok' : 'off'), src.failingSince ? 'לא עונה מאז ' + dmy(src.failingSince) : src.lastOk ? 'עובד' : 'לא מחובר'))
    c.append(el('span', 'muted', src.lastOk ? 'נקרא לאחרונה ב-' + dmy(src.lastOk) : 'עוד לא נקרא'))
    ng8.append(c)
  }
  s8.append(ng8); app.append(s8)
}

function renderPage(model) {
  // The data goes in as JSON and is drawn by the page with textContent only.
  const data = JSON.stringify(model).replace(/</g, '\\u003c')
  return `<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>מה עובד אצלכם</title>
<style>${CSS}</style>
</head>
<body>
<main id="app"></main>
<script type="application/json" id="data">${data}</script>
<script>
(${client.toString()})()
</script>
</body>
</html>
`
}

// ---------------------------------------------------------------- run

const args = process.argv.slice(2)
if (args.includes('--example')) {
  console.log(RULES)
  console.log(JSON.stringify(EXAMPLE, null, 2))
  process.exit(0)
}
const outAt = args.indexOf('--out')
const out = outAt >= 0 ? args[outAt + 1] : undefined
const dir = args.find((a, i) => !a.startsWith('--') && (outAt < 0 || i !== outAt + 1))
if (!dir || (outAt >= 0 && !out)) {
  console.error('Usage: node dashboard.mjs <folder of numbers files> [--out <page.html>]\n       node dashboard.mjs --example')
  process.exit(2)
}
if (!existsSync(dir) || !statSync(dir).isDirectory()) {
  console.error(`No folder at ${dir}. The morning task saves the numbers files there; run it once first.`)
  process.exit(1)
}
const snaps = readFolder(dir)
const printProblems = () => {
  if (!problems.length) return
  console.log(`${problems.length} problem(s) in the files:`)
  for (const p of problems.slice(0, 40)) console.log(`  ${p}`)
  if (problems.length > 40) console.log(`  ...and ${problems.length - 40} more`)
}
if (!snaps.length) {
  console.error(`No numbers files (YYYY-MM-DD.json) in ${dir} yet.`)
  printProblems()
  process.exit(1)
}
const model = buildModel(snaps, new Date())
const target = resolve(out ?? join(dir, '..', 'dashboard.html'))
writeFileSync(target, renderPage(model), 'utf8')
const parts = [`${model.mornings} morning(s), ${model.firstDay} to ${model.lastDay}`, `${model.posts.length} post(s)`]
if (model.ads) parts.push(`${model.ads.campaigns.length} campaign(s) over ${model.ads.days} day(s)`)
if (model.site) parts.push(`${model.site.days.length} site day(s)`)
console.log(`Built ${target}: ${parts.join(', ')}.`)
printProblems()
