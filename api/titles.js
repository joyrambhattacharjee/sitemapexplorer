// Serverless wrapper for on-demand title fetching.
import { fetchTitles } from '../lib/sitemap.js';

export default async function handler(req, res) {
  try {
    let body = req.body;
    if (typeof body === 'string') body = JSON.parse(body || '{}');
    if (!body) body = {};
    const urls = Array.isArray(body.urls) ? body.urls : [];
    const titles = await fetchTitles(urls);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(200).send(JSON.stringify({ ok: true, titles }));
  } catch (err) {
    res.status(400).send(JSON.stringify({ ok: false, error: String(err.message || err) }));
  }
}
