import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openLab } from './database.js';

const files = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/book.js': ['book.js', 'text/javascript']
};
export function createApp(lab) {
  return createServer(async (req, res) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const send = (status, body, mime = 'application/json') => {
      res.writeHead(status, { 'Content-Type': `${mime}; charset=utf-8`, 'Cache-Control': 'no-store' });
      res.end(mime === 'application/json' ? JSON.stringify(body, (_, value) => typeof value === 'bigint' ? String(value) : value) : body);
    };
    const port = req.socket.localPort;
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return send(403, { error: 'Local requests only.' });
    if (req.method === 'GET' && Object.hasOwn(files, req.url)) {
      const [file, mime] = files[req.url];
      try { return send(200, await readFile(new URL(`./public/${file}`, import.meta.url)), mime); }
      catch { return send(500, { error: 'Could not read application file.' }); }
    }
    if (req.method !== 'POST' || req.url !== '/api') return send(404, { error: 'Not found.' });
    if (req.headers.origin !== `http://${req.headers.host}` || req.headers['content-type'] !== 'application/json') return send(403, { error: 'Same-origin JSON requests only.' });
    try {
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 262144) return send(413, { error: 'Request too large.' });
      }
      const { engine, action, sql } = JSON.parse(body);
      const start = performance.now();
      const data = await lab.request(engine, action, sql);
      return send(200, { data, ms: Math.round(performance.now() - start) });
    } catch (error) {
      return send(400, { error: String(error.message).slice(0, 1000) });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lab = await openLab(resolve(process.env.FIELDBOOK_DATA || '.fieldbook'));
  createApp(lab).listen(Number(process.env.PORT || 4173), '127.0.0.1', function () {
    console.log(`SQL Fieldbook → http://127.0.0.1:${this.address().port}`);
  });
}
