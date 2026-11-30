import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const hostname = process.env.HOSTNAME || '0.0.0.0';
const apiTarget = new URL(process.env.INTERNAL_API_ORIGIN || 'http://127.0.0.1:4000');

const NEXT_DIR = path.join(__dirname, '.next');
const APP_HTML_DIR = path.join(NEXT_DIR, 'server', 'app');
const STATIC_DIR = path.join(NEXT_DIR, 'static');
const ICON_PATH = path.join(__dirname, 'src', 'app', 'icon.svg');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.rsc': 'text/x-component; charset=utf-8',
};

function proxyToApi(req, res, targetPath) {
  const headers = { ...req.headers, host: apiTarget.host };
  const proxyReq = http.request(
    {
      hostname: apiTarget.hostname,
      port: apiTarget.port || 4000,
      path: targetPath,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    }
  );
  proxyReq.on('error', (err) => {
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: { code: 'ERR_API_PROXY', message: err.message } }));
  });
  req.pipe(proxyReq, { end: true });
}

function serveFile(res, filePath, contentTypeOverride, cacheControl = 'no-cache, no-store, must-revalidate') {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    return false;
  }
  const ext = path.extname(filePath);
  const contentType = contentTypeOverride || MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
  });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

const server = http.createServer((req, res) => {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, `http://localhost:${port}`);
  const pathname = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;

  if (pathname.startsWith('/api/v1')) {
    proxyToApi(req, res, `${pathname}${parsed.search}`);
    return;
  }
  if (pathname === '/backend-health') {
    proxyToApi(req, res, '/health');
    return;
  }
  if (pathname === '/favicon.ico' || pathname === '/icon.svg') {
    if (serveFile(res, ICON_PATH, 'image/svg+xml', 'public, max-age=3600')) return;
  }

  if (pathname.startsWith('/_next/static/')) {
    const rel = decodeURIComponent(pathname.slice('/_next/static/'.length)).replace(/\.\./g, '');
    const assetPath = path.join(STATIC_DIR, rel);
    if (serveFile(res, assetPath, undefined, 'public, max-age=31536000, immutable')) return;
  }

  const routeName = pathname === '/' ? 'index' : pathname.replace(/^\/+|\/+$/g, '').replace(/\.\./g, '');
  const isRsc = req.headers['rsc'] === '1' || parsed.searchParams.has('_rsc');

  if (isRsc) {
    const rscPath = path.join(APP_HTML_DIR, `${routeName}.rsc`);
    if (serveFile(res, rscPath, 'text/x-component; charset=utf-8', 'no-cache, no-store, must-revalidate')) return;
  }

  const htmlPath = path.join(APP_HTML_DIR, `${routeName}.html`);
  if (serveFile(res, htmlPath, 'text/html; charset=utf-8', 'no-cache, no-store, must-revalidate')) return;

  const notFoundPath = path.join(APP_HTML_DIR, '_not-found.html');
  if (fs.existsSync(notFoundPath)) {
    res.writeHead(404, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    });
    fs.createReadStream(notFoundPath).pipe(res);
    return;
  }
  res.writeHead(404);
  res.end('Not Found');
});

server.listen(port, hostname, () => {
  console.log(`FinCore Next.js frontend server listening on http://localhost:${port}`);
});
