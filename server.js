// Competitor Sitemap Explorer — local server (zero dependencies)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';
import { explore, fetchTitles } from './lib/sitemap.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // API: /api/explore?url=<site>
  if (url.pathname === '/api/explore') {
    const target = url.searchParams.get('url');
    try {
      const result = await explore(target);
      send(res, result.ok ? 200 : 422, JSON.stringify(result), {
        'Content-Type': 'application/json; charset=utf-8',
      });
    } catch (err) {
      send(res, 400, JSON.stringify({ ok: false, error: String(err.message || err) }), {
        'Content-Type': 'application/json; charset=utf-8',
      });
    }
    return;
  }

  // API: POST /api/titles  { urls: [...] }  -> { titles: { url: title } }
  if (url.pathname === '/api/titles' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 2_000_000) req.destroy(); // guard
    });
    req.on('end', async () => {
      try {
        const { urls } = JSON.parse(body || '{}');
        const titles = await fetchTitles(Array.isArray(urls) ? urls : []);
        send(res, 200, JSON.stringify({ ok: true, titles }), {
          'Content-Type': 'application/json; charset=utf-8',
        });
      } catch (err) {
        send(res, 400, JSON.stringify({ ok: false, error: String(err.message || err) }), {
          'Content-Type': 'application/json; charset=utf-8',
        });
      }
    });
    return;
  }

  // Static files from /public
  let path = url.pathname === '/' ? '/index.html' : url.pathname;
  const filePath = join(__dirname, 'public', path);
  if (!filePath.startsWith(join(__dirname, 'public'))) {
    return send(res, 403, 'Forbidden');
  }
  try {
    const data = await readFile(filePath);
    send(res, 200, data, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
  } catch {
    send(res, 404, 'Not found');
  }
});

server.listen(PORT, () => {
  console.log(`\n  Competitor Sitemap Explorer running at http://localhost:${PORT}\n`);
});
