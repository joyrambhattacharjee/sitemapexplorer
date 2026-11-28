// Cloudflare Worker entry point.
// Handles the API routes and lets everything else fall through to the static
// assets in ./public (configured via [assets] in wrangler.toml).
import { explore, fetchTitles } from './lib/sitemap.js';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'access-control-allow-origin': '*',
};

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: JSON_HEADERS });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // GET /api/explore?url=<site>
    if (url.pathname === '/api/explore') {
      try {
        const result = await explore(url.searchParams.get('url'));
        return json(result, result.ok ? 200 : 422);
      } catch (err) {
        return json({ ok: false, error: String((err && err.message) || err) }, 400);
      }
    }

    // POST /api/titles  { urls: [...] }
    if (url.pathname === '/api/titles') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST' }, 405);
      try {
        const body = await request.json().catch(() => ({}));
        const urls = Array.isArray(body.urls) ? body.urls : [];
        const titles = await fetchTitles(urls);
        return json({ ok: true, titles });
      } catch (err) {
        return json({ ok: false, error: String((err && err.message) || err) }, 400);
      }
    }

    // Everything else -> static files from ./public (index.html, etc.)
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Not found', { status: 404 });
  },
};
