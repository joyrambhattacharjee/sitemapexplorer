// Competitor Sitemap Explorer — core crawler (zero external dependencies)
// Discovers a site's sitemaps, recursively parses them, collects + classifies URLs.
//
// Runtime-agnostic: uses only Web-standard globals (fetch, DecompressionStream,
// Response, TextDecoder) so it runs on BOTH Node (local server) and the
// Cloudflare Workers / Pages Functions runtime. No node:* imports, no Buffer.

// Decompress gzip bytes using the Web-standard DecompressionStream (works in
// Node 18+ and Cloudflare Workers — no node:zlib needed).
async function gunzip(bytes) {
  const stream = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
}

// Use a real browser UA: many sites (Cloudflare/WAF) block unknown bot agents,
// which otherwise makes sitemap discovery fail intermittently.
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Safety limits so a huge site can't hang or blow up memory.
const LIMITS = {
  // Kept under Cloudflare's free-tier limit of 50 "subrequests" per function
  // invocation (robots + probes + sitemaps all count). Raise on Node/Vercel.
  maxSitemaps: Number(globalThis?.process?.env?.MAX_SITEMAPS) || 45,
  maxUrls: 50000, // how many page URLs we'll collect
  fetchTimeoutMs: 15000,
  maxDepth: 6,
};

// Common sitemap locations to try when robots.txt doesn't list any.
const COMMON_PATHS = [
  '/sitemap.xml',
  '/sitemap_index.xml',
  '/sitemap-index.xml',
  '/wp-sitemap.xml',
  '/sitemap/sitemap.xml',
  '/sitemap1.xml',
  '/sitemap/index.xml',
  '/news-sitemap.xml',
  '/post-sitemap.xml',
  '/page-sitemap.xml',
];

function normalizeSite(input) {
  let raw = String(input || '').trim();
  if (!raw) throw new Error('Please enter a website URL.');
  if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('That does not look like a valid URL.');
  }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http/https URLs are supported.');
  return u;
}

async function fetchText(url, { expectXml = false } = {}) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), LIMITS.fetchTimeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': UA, Accept: '*/*' },
    });
    if (!res.ok) return { ok: false, status: res.status, text: '', finalUrl: res.url };
    const finalUrl = res.url || url;
    // Handle gzipped sitemaps (.xml.gz) that come back as raw bytes.
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const isGz =
      url.toLowerCase().endsWith('.gz') ||
      ct.includes('gzip') ||
      ct.includes('application/octet-stream');
    if (isGz) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      try {
        return { ok: true, status: res.status, text: await gunzip(bytes), finalUrl };
      } catch {
        // Not actually gzipped — fall back to utf8.
        return { ok: true, status: res.status, text: new TextDecoder().decode(bytes), finalUrl };
      }
    }
    return { ok: true, status: res.status, text: await res.text(), finalUrl };
  } catch (err) {
    return { ok: false, status: 0, text: '', error: String(err && err.message || err), finalUrl: url };
  } finally {
    clearTimeout(t);
  }
}

// Minimal, dependency-free XML extraction tuned for sitemaps.
function extractTags(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  let m;
  while ((m = re.exec(xml)) !== null) out.push(m[1]);
  return out;
}

function decodeEntities(s) {
  return String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .trim();
}

function firstTag(block, tag) {
  const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(block);
  return m ? decodeEntities(m[1]) : '';
}

function isSitemapIndex(xml) {
  return /<sitemapindex[\s>]/i.test(xml);
}

// Classify a URL into a human-friendly type using the sitemap name + URL shape.
function classify(loc, sitemapUrl) {
  const sm = (sitemapUrl || '').toLowerCase();
  const path = (() => {
    try {
      return new URL(loc).pathname.toLowerCase();
    } catch {
      return loc.toLowerCase();
    }
  })();

  // Strongest signal: the sitemap file name (WordPress / Yoast / RankMath style).
  const smHints = [
    [/post[-_]?sitemap|sitemap[-_]?post|posts?-\d|wp-sitemap-posts-post/, 'post'],
    [/page[-_]?sitemap|sitemap[-_]?page|wp-sitemap-posts-page/, 'page'],
    [/product[-_]?sitemap|sitemap[-_]?product|wp-sitemap-.*product/, 'product'],
    [/category|cat-sitemap|product-cat/, 'category'],
    [/post[-_]?tag|tag-sitemap|wp-sitemap-taxonomies-post_tag/, 'tag'],
    [/author|wp-sitemap-users/, 'author'],
    [/news-?sitemap/, 'post'],
  ];
  for (const [re, type] of smHints) if (re.test(sm)) return type;

  // Fallback: URL path heuristics.
  if (/\/(category|categories|topics?)\//.test(path)) return 'category';
  if (/\/(tag|tags)\//.test(path)) return 'tag';
  if (/\/(author|authors)\//.test(path)) return 'author';
  if (/\/(product|products|shop|store)\//.test(path)) return 'product';
  if (/\/\d{4}\/\d{2}\//.test(path)) return 'post'; // /2024/05/ dated permalink
  if (/\/(blog|news|article|articles|post|posts)\//.test(path)) return 'post';

  // Root or shallow single-segment paths tend to be pages.
  const segs = path.split('/').filter(Boolean);
  if (segs.length <= 1) return 'page';

  return 'other';
}

async function probeCommonPaths(site) {
  const found = new Set();
  const probes = await Promise.all(
    COMMON_PATHS.map((p) => {
      const url = new URL(p, site).href;
      return fetchText(url).then((r) => ({ url, r }));
    })
  );
  for (const { url, r } of probes) {
    if (r.ok && /<(urlset|sitemapindex)[\s>]/i.test(r.text)) {
      found.add(r.finalUrl || url);
    }
  }
  return [...found];
}

async function discoverSitemaps(site) {
  const found = new Set();

  // 1) robots.txt
  const robots = await fetchText(new URL('/robots.txt', site).href);
  if (robots.ok && robots.text) {
    const re = /^\s*sitemap:\s*(\S+)/gim;
    let m;
    while ((m = re.exec(robots.text)) !== null) {
      try {
        found.add(new URL(m[1], site).href);
      } catch {}
    }
  }

  // 2) common locations (only if robots.txt gave us nothing) — probe in parallel.
  if (found.size === 0) {
    for (const u of await probeCommonPaths(site)) found.add(u);
  }

  return [...found];
}

// ---- Title fetching -------------------------------------------------------
// Sitemaps only carry URLs + dates, not titles. To show the post title we have
// to fetch each page's HTML and read <title> / og:title. Done on demand.

function extractTitle(html) {
  if (!html) return '';
  // Prefer og:title (usually the clean post title), then <title>, then <h1>.
  const og =
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html) ||
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i.exec(html);
  if (og && og[1].trim()) return decodeEntities(og[1]).slice(0, 300);
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (t && t[1].trim()) return decodeEntities(t[1]).replace(/\s+/g, ' ').slice(0, 300);
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (h1) return decodeEntities(h1[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').slice(0, 300);
  return '';
}

async function fetchOneTitle(url) {
  const r = await fetchText(url);
  if (!r.ok) return { url, title: '', error: r.status || 'failed' };
  return { url, title: extractTitle(r.text) };
}

export async function fetchTitles(urls, { concurrency = 12, max = 600 } = {}) {
  const list = [...new Set((urls || []).filter(Boolean))].slice(0, max);
  const out = {};
  for (let i = 0; i < list.length; i += concurrency) {
    const slice = list.slice(i, i + concurrency);
    const results = await Promise.all(slice.map(fetchOneTitle));
    for (const { url, title } of results) out[url] = title;
  }
  return out;
}

export async function explore(inputUrl) {
  const site = normalizeSite(inputUrl);
  const startedAt = Date.now();

  const seeds = await discoverSitemaps(site);
  const notes = [];
  if (seeds.length === 0) {
    return {
      ok: false,
      site: site.origin,
      error:
        'No sitemap found. Tried robots.txt and common locations (/sitemap.xml, /wp-sitemap.xml, …). The site may not publish a sitemap or may block crawlers.',
      urls: [],
      sitemaps: [],
      counts: {},
    };
  }

  // Breadth-first crawl, but fetch each level's sitemaps in parallel batches
  // (big sites split content across dozens of sitemap files).
  let level = seeds.map((u) => ({ url: u, depth: 0 }));
  const visited = new Set();
  const sitemapsSeen = [];
  const urlMap = new Map(); // loc -> { loc, lastmod, type, sitemap }
  let fetchedSitemaps = 0;
  let triedCommon = false;
  const CONCURRENCY = 10;

  while (level.length && fetchedSitemaps < LIMITS.maxSitemaps && urlMap.size < LIMITS.maxUrls) {
    // Dedupe and cap this level to the remaining sitemap budget.
    const batch = [];
    for (const item of level) {
      if (visited.has(item.url)) continue;
      visited.add(item.url);
      batch.push(item);
      if (fetchedSitemaps + batch.length >= LIMITS.maxSitemaps) break;
    }
    if (!batch.length) break;

    const nextLevel = [];
    // Process the batch with a bounded concurrency pool.
    for (let i = 0; i < batch.length; i += CONCURRENCY) {
      const slice = batch.slice(i, i + CONCURRENCY);
      const results = await Promise.all(slice.map((it) => fetchText(it.url).then((r) => ({ it, r }))));
      for (const { it, r } of results) {
        fetchedSitemaps++;
        const { url, depth } = it;
        if (!r.ok || !r.text) {
          sitemapsSeen.push({ url, type: 'error', urls: 0, status: r.status });
          continue;
        }
        if (isSitemapIndex(r.text) && depth < LIMITS.maxDepth) {
          const blocks = extractTags(r.text, 'sitemap');
          let childCount = 0;
          for (const b of blocks) {
            const loc = firstTag(b, 'loc');
            if (loc) {
              childCount++;
              try {
                nextLevel.push({ url: new URL(loc, url).href, depth: depth + 1 });
              } catch {}
            }
          }
          sitemapsSeen.push({ url, type: 'index', urls: childCount });
        } else {
          const blocks = extractTags(r.text, 'url');
          let added = 0;
          for (const b of blocks) {
            if (urlMap.size >= LIMITS.maxUrls) break;
            const loc = firstTag(b, 'loc');
            if (!loc) continue;
            const lastmod = firstTag(b, 'lastmod');
            if (!urlMap.has(loc)) {
              urlMap.set(loc, {
                loc,
                lastmod: lastmod || '',
                type: classify(loc, url),
                sitemap: url,
              });
              added++;
            }
          }
          sitemapsSeen.push({ url, type: 'urlset', urls: added });
        }
      }
    }
    level = nextLevel;

    // Fallback: robots.txt pointed us at sitemaps that yielded nothing usable.
    // Before giving up, probe the common well-known paths and crawl those.
    if (level.length === 0 && urlMap.size === 0 && !triedCommon) {
      triedCommon = true;
      const extra = await probeCommonPaths(site);
      level = extra.filter((u) => !visited.has(u)).map((u) => ({ url: u, depth: 0 }));
    }
  }

  const urls = [...urlMap.values()];
  const counts = {};
  for (const u of urls) counts[u.type] = (counts[u.type] || 0) + 1;

  const truncated = urlMap.size >= LIMITS.maxUrls || fetchedSitemaps >= LIMITS.maxSitemaps;
  if (truncated) {
    notes.push(
      `Results capped at ${urls.length} URLs / ${fetchedSitemaps} sitemap files for performance.`
    );
  }

  return {
    ok: true,
    site: site.origin,
    tookMs: Date.now() - startedAt,
    total: urls.length,
    counts,
    sitemaps: sitemapsSeen,
    urls,
    notes,
  };
}
