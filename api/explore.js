// Vercel/Netlify-style serverless function wrapper around the shared crawler.
// Deploy target: a Node serverless function at /api/explore?url=<site>
import { explore } from '../lib/sitemap.js';

export default async function handler(req, res) {
  const url = (req.query && req.query.url) || new URL(req.url, 'http://x').searchParams.get('url');
  try {
    const result = await explore(url);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.ok ? 200 : 422).send(JSON.stringify(result));
  } catch (err) {
    res.status(400).send(JSON.stringify({ ok: false, error: String(err.message || err) }));
  }
}
