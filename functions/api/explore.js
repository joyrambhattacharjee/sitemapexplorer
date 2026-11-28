// Cloudflare Pages Function  ->  GET /api/explore?url=<site>
// Cloudflare uses Web-standard Request/Response (not Node req/res like Vercel).
import { explore } from '../../lib/sitemap.js';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'access-control-allow-origin': '*',
};

export async function onRequestGet(context) {
  const target = new URL(context.request.url).searchParams.get('url');
  try {
    const result = await explore(target);
    return new Response(JSON.stringify(result), {
      status: result.ok ? 200 : 422,
      headers: JSON_HEADERS,
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String((err && err.message) || err) }), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }
}
