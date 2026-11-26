# Competitor Sitemap Explorer

Paste any website URL and it reads the site's **sitemaps** to list every post &
page it can find — classified by type, with last-modified dates, keyword search,
and CSV export.

No API keys. No external services. **Zero npm dependencies** — it uses only
built-in Node modules, so it runs the moment you have Node installed.

![screenshot](docs-not-included)

## What it does

1. Looks for sitemaps via `robots.txt`, then common paths (`/sitemap.xml`,
   `/wp-sitemap.xml`, `/sitemap_index.xml`, …).
2. Recursively parses sitemap-index files and follows every child sitemap
   (fetched in parallel for speed). Handles gzipped `.xml.gz` sitemaps.
3. Collects every URL + `lastmod` date and classifies each one as
   **post / page / product / category / tag / author / other** using the
   sitemap filename and URL shape.
4. The web UI gives you summary counts, type filters, keyword search,
   sortable columns, and one-click **CSV export**.

> It only reads **publicly published sitemaps** — the same files search engines
> read. It does not crawl or scrape page content.

## Run it locally

Requires **Node.js 18+** (tested on Node 26).

```bash
npm start
```

Then open **http://localhost:3000** and paste a competitor's URL.

That's it — there is no `npm install` step because there are no dependencies.

## Project structure

```
sitemap-explorer/
├── server.js            # Local zero-dep HTTP server (serves UI + /api/explore)
├── lib/sitemap.js       # Core crawler: discovery, parsing, classification
├── api/explore.js       # Serverless wrapper (for Vercel-style deploys)
├── public/index.html    # Single-file frontend UI
├── vercel.json          # Deploy config
└── package.json
```

## API

```
GET /api/explore?url=<website>
```

Returns JSON:

```jsonc
{
  "ok": true,
  "site": "https://moz.com",
  "total": 5380,
  "counts": { "post": 3953, "page": 101, "product": 31, "category": 44, "other": 1251 },
  "sitemaps": [ { "url": "...", "type": "index|urlset|error", "urls": 55 } ],
  "urls": [ { "loc": "...", "lastmod": "2026-10-21", "type": "product", "sitemap": "..." } ],
  "notes": []
}
```

## Deploy as a public "tool website"

**Vercel (recommended, free tier):**

```bash
npm i -g vercel
vercel
```

`api/explore.js` becomes a serverless function and `public/` is served as the
static site. `vercel.json` is already configured.

**Render / Railway / any Node host:** set the start command to `node server.js`
and expose the port in `$PORT` (the server already respects it).

## Limits & notes

- Caps at 50,000 URLs / 120 sitemap files per scan so huge sites stay fast.
- Classification is heuristic: the sitemap filename is the strongest signal
  (great on WordPress/Yoast/RankMath), with URL-pattern fallbacks.
- If a site publishes no sitemap (or blocks bots), you'll get a clear message.
```

Built with Node's built-in `http`, `fetch`, and `zlib` — nothing else.
