import { readFileSync } from 'node:fs';
import path from 'node:path';

// Only these files are served. No directory listing, no path traversal.
const ASSETS = {
  '/index.html': 'text/html; charset=utf-8',
  '/app.js': 'text/javascript; charset=utf-8',
  '/styles.css': 'text/css; charset=utf-8',
  '/logo.png': 'image/png',
  '/favicon.png': 'image/png',
};

// No inline script or style is used. The policy blocks anything the app does not load itself.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

export function createHttpHandler({ app, webDir }) {
  const files = new Map();
  for (const [name, type] of Object.entries(ASSETS)) {
    files.set(name, { type, body: readFileSync(path.join(webDir, name.slice(1))) });
  }

  return function handle(req, res) {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname === '/v1' || pathname.startsWith('/v1/')) return app.handle(req, res);

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' });
      return res.end();
    }
    const key = pathname === '/' ? '/index.html' : pathname;
    const file = files.get(key);
    if (!file) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'content-type': file.type,
      'content-security-policy': CSP,
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'cache-control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : file.body);
  };
}
