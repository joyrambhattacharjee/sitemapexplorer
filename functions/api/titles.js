// Cloudflare Pages Function  ->  POST /api/titles   { urls: [...] }
import { fetchTitles } from '../../lib/sitemap.js';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'access-control-allow-origin': '*',
};

export async function onRequestPost(context) {
  try {
    const body = await context.request.json().catch(() => ({}));
    const urls = Array.isArray(body.urls) ? body.urls : [];
    const titles = await fetchTitles(urls);
    return new Response(JSON.stringify({ ok: true, titles }), { headers: JSON_HEADERS });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String((err && err.message) || err) }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }
}
