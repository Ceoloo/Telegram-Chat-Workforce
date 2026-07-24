/**
 * HTTP server (Node built-in http, no framework).
 * Serves the dashboard SPA, the REST API and the Telegram webhook endpoint.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { routes } from './routes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, '..', 'web');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// Compile route table into matchers.
const compiled = Object.entries(routes).map(([key, handler]) => {
  const [method, pattern] = key.split(' ');
  const paramNames = [];
  const regex = new RegExp(
    '^' +
      pattern.replace(/:[^/]+/g, (m) => {
        paramNames.push(m.slice(1));
        return '([^/]+)';
      }) +
      '$',
  );
  return { method, regex, paramNames, handler };
});

function json(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(payload);
}

function authorized(req) {
  if (!config.dashboardToken) return true; // auth disabled
  const header = req.headers['authorization'] || '';
  return header === `Bearer ${config.dashboardToken}`;
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return {};
  }
}

function serveStatic(req, res, urlPath) {
  let rel = urlPath === '/' ? '/index.html' : urlPath;
  const filePath = path.join(WEB_DIR, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(WEB_DIR) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    // SPA fallback
    const index = path.join(WEB_DIR, 'index.html');
    if (fs.existsSync(index)) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(index));
    }
    res.writeHead(404); return res.end('Not found');
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream' });
  res.end(fs.readFileSync(filePath));
}

/**
 * @param {TelegramGateway} [gateway] optional, for webhook intake
 */
export function createServer(gateway) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathname = url.pathname;

    // Telegram webhook intake.
    if (pathname.startsWith('/telegram/webhook/')) {
      if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
      const secret = pathname.split('/telegram/webhook/')[1];
      const headerSecret = req.headers['x-telegram-bot-api-secret-token'];
      if (config.telegram.webhookSecret && secret !== config.telegram.webhookSecret && headerSecret !== config.telegram.webhookSecret) {
        res.writeHead(401); return res.end();
      }
      const update = await readBody(req);
      // Respond immediately; process async.
      res.writeHead(200); res.end('OK');
      if (gateway) gateway.handleUpdate(update).catch((e) => console.error('[webhook]', e.message));
      return;
    }

    // API routes.
    if (pathname.startsWith('/api/')) {
      if (!authorized(req)) return json(res, 401, { error: 'unauthorized' });
      const match = compiled.find((r) => r.method === req.method && r.regex.test(pathname));
      if (!match) return json(res, 404, { error: 'not found' });
      const m = pathname.match(match.regex);
      const params = {};
      match.paramNames.forEach((n, i) => (params[n] = decodeURIComponent(m[i + 1])));
      const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await readBody(req) : {};
      try {
        const result = await match.handler({ params, body, query: Object.fromEntries(url.searchParams) });
        const status = result?._status || 200;
        if (result && result._status) delete result._status;
        return json(res, status, result);
      } catch (err) {
        console.error('[api] handler error:', err);
        return json(res, 500, { error: err.message });
      }
    }

    // Static dashboard.
    serveStatic(req, res, pathname);
  });
}
