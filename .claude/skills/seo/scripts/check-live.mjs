#!/usr/bin/env node
// Deterministic SEO checks against a running copy of the site.
// Usage: node check-live.mjs [baseUrl]   (default https://adamslaker.dev)
// Host redirect checks only run against production. Exits 1 if any check fails.

const PRODUCTION = 'https://adamslaker.dev'
const base = (process.argv[2] ?? PRODUCTION).replace(/\/$/, '')
const AI_AGENTS = ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'GPTBot', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot']

let failures = 0
const report = (ok, name, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const get = (url, init = {}) => fetch(url, { redirect: 'manual', ...init })
const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim())
// Sitemaps and feeds name production URLs; fetch them from the copy under test.
const local = (url) => url.replace(PRODUCTION, base)
const path = (url) => new URL(url).pathname
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"')

async function sitemapUrls(url, seen = new Set()) {
  if (seen.has(url)) return []
  seen.add(url)
  const res = await get(local(url))
  if (res.status !== 200) return []
  const xml = await res.text()
  if (!xml.includes('<sitemapindex')) return locs(xml)
  return (await Promise.all(locs(xml).map((child) => sitemapUrls(child, seen)))).flat()
}

if (base === PRODUCTION) {
  console.log('\n# Hosts')
  for (const host of ['http://adamslaker.dev', 'https://www.adamslaker.dev', 'https://adamslaker.com', 'https://www.adamslaker.com']) {
    for (const p of ['/', '/blog']) {
      const res = await get(host + p)
      const to = res.headers.get('location') ?? ''
      report(res.status === 301 && to.startsWith(PRODUCTION), `${host}${p} redirects to ${PRODUCTION}`, `${res.status} ${to}`)
    }
  }
}

console.log('\n# Discovery')
const robots = await (await get(`${base}/robots.txt`)).text()
const declared = [...robots.matchAll(/^sitemap:\s*(\S+)/gim)].map((m) => m[1])
report(declared.length > 0, 'robots.txt declares a sitemap', declared.join(' '))
const listed = (await Promise.all(declared.map((u) => sitemapUrls(u)))).flat()
const listedPaths = new Set(listed.map(path))

const rss = await (await get(`${base}/rss.xml`)).text()
const posts = [...rss.matchAll(/<item>[\s\S]*?<link>([^<]+)<\/link>/g)].map((m) => m[1])
const trim = (p) => p.replace(/(.)\/$/, '$1')
const listedTrimmed = new Set([...listedPaths].map(trim))
for (const post of posts) report(listedTrimmed.has(trim(path(post))), `sitemap lists ${path(post)}`)
report(![...listedPaths].some((p) => p.startsWith('/_emdash')), 'sitemap has no admin URLs')
report(posts.every((p) => listedPaths.has(path(p))), 'RSS and sitemap agree on trailing slashes')

console.log('\n# Pages')
const paths = new Set(['/', '/blog', ...[...listedPaths, ...posts.map(path)].filter((p) => !p.startsWith('/_emdash')).map(trim)])
const titles = new Map()
for (const p of paths) {
  const res = await get(base + p)
  if (res.status !== 200) {
    report(false, `${p} returns 200`, String(res.status))
    continue
  }
  const html = await res.text()
  const title = decode(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '')
  const description = decode(html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '')
  const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? ''
  const h1 = (html.match(/<h1[\s>]/g) ?? []).length
  const types = []
  const collect = (node) => {
    if (Array.isArray(node)) return node.forEach(collect)
    if (node && typeof node === 'object') {
      if (node['@type']) types.push(...[node['@type']].flat())
      Object.values(node).forEach(collect)
    }
  }
  let badJson = false
  for (const m of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      collect(JSON.parse(m[1]))
    } catch {
      badJson = true
    }
  }
  titles.set(title, [...(titles.get(title) ?? []), p])
  report(title.length > 0 && title.length <= 70, `${p} title 1-70 chars`, `${title.length}`)
  report(description.length >= 50 && description.length <= 170 && !/\n/.test(description), `${p} description 50-170 chars, one line`, `${description.length}`)
  report(canonical !== '' && trim(path(canonical)) === p, `${p} canonical points at itself`, canonical || 'missing')
  report(h1 === 1, `${p} has one h1`, String(h1))
  report(types.length > 0 && !badJson, `${p} has valid JSON-LD`, [...new Set(types)].join(',') || (badJson ? 'parse error' : 'none'))
  report(/property="og:image"/.test(html), `${p} has og:image`)
  if (p === '/') {
    report(/href="\/blog\/?"/.test(html), 'home HTML links to /blog without JavaScript')
    report(/Madison/.test(html), 'home HTML names Madison')
  }
}
for (const [title, pages] of titles) if (pages.length > 1) report(false, `title is unique: ${title}`, pages.join(' '))

console.log('\n# Crawler access')
for (const agent of AI_AGENTS) {
  const res = await get(`${base}/`, { headers: { 'user-agent': `Mozilla/5.0 (compatible; ${agent}/1.0)` } })
  report(res.status === 200, `${agent} gets 200`, String(res.status))
}
const llms = await get(`${base}/llms.txt`)
report(llms.status === 200, '/llms.txt exists (optional; Google ignores it)', String(llms.status))

console.log(`\n${failures} failing check(s)`)
process.exit(failures ? 1 : 0)
