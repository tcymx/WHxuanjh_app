import fs from 'node:fs/promises';
import path from 'node:path';
import { AllSourcesFailedError, RateLimitError } from './aggregator.mjs';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

function baseHeaders(extra = {}) {
  return { ...SECURITY_HEADERS, ...extra };
}

function sendJson(res, statusCode, payload, { head = false, extraHeaders = {} } = {}) {
  if (res.headersSent) {
    res.end();
    return;
  }
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(statusCode, baseHeaders({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  }));
  res.end(head ? undefined : body);
}

function sendText(res, statusCode, text) {
  if (res.headersSent) {
    res.end();
    return;
  }
  const body = Buffer.from(text, 'utf8');
  res.writeHead(statusCode, baseHeaders({
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  }));
  res.end(body);
}

async function serveStatic(req, res, pathname, publicDir) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return sendText(res, 400, 'Bad Request');
  }
  if (decoded.includes('\0')) return sendText(res, 400, 'Bad Request');

  const relativePath = decoded === '/' ? '/index.html' : decoded;
  const root = path.resolve(publicDir);
  const filePath = path.resolve(root, `.${relativePath}`);
  if (filePath !== root && !filePath.startsWith(root + path.sep)) return sendText(res, 404, 'Not Found');

  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch {
    return sendText(res, 404, 'Not Found');
  }
  if (!stat.isFile()) return sendText(res, 404, 'Not Found');

  const data = await fs.readFile(filePath);
  const extension = path.extname(filePath).toLowerCase();
  const isAppShell = ['.html', '.js', '.css', '.webmanifest'].includes(extension);
  res.writeHead(200, baseHeaders({
    'Content-Type': MIME_TYPES[extension] || 'application/octet-stream',
    'Content-Length': data.length,
    'Cache-Control': isAppShell ? 'no-cache' : 'public, max-age=3600',
  }));
  res.end(req.method === 'HEAD' ? undefined : data);
}

/**
 * Build the Node HTTP handler. Kept separate from server.mjs so tests can use
 * an ephemeral port and a mocked aggregator without touching real schools.
 */
export function createApp({ aggregator, publicDir, logger = console }) {
  return async function handleRequest(req, res) {
    let requestUrl;
    try {
      requestUrl = new URL(req.url || '/', 'http://localhost');
    } catch {
      return sendText(res, 400, 'Bad Request');
    }
    const method = (req.method || 'GET').toUpperCase();
    const { pathname } = requestUrl;

    try {
      if (pathname === '/api/events') {
        if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: '仅支持 GET' } }, { head: method === 'HEAD' });
        const snapshot = await aggregator.getSnapshot();
        return sendJson(res, 200, snapshot, { head: method === 'HEAD' });
      }

      if (pathname === '/api/refresh') {
        if (method !== 'POST') return sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: '仅支持 POST' } });
        // The refresh endpoint takes no input; drain tiny bodies defensively.
        req.resume();
        const snapshot = await aggregator.forceRefresh();
        return sendJson(res, 200, snapshot);
      }

      if (pathname === '/api/health') {
        if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: '仅支持 GET' } });
        return sendJson(res, 200, aggregator.health(), { head: method === 'HEAD' });
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '接口不存在' } });
      }

      if (method !== 'GET' && method !== 'HEAD') return sendText(res, 405, 'Method Not Allowed');
      return await serveStatic(req, res, pathname, publicDir);
    } catch (error) {
      if (error instanceof RateLimitError) {
        return sendJson(res, 429, {
          error: { code: error.code, message: error.message, retryAfterSeconds: error.retryAfterSeconds },
          current: aggregator.present(),
        }, { extraHeaders: { 'Retry-After': String(error.retryAfterSeconds) } });
      }
      if (error instanceof AllSourcesFailedError) {
        return sendJson(res, 503, {
          error: { code: error.code, message: '暂时无法获取宣讲会信息，请稍后重试' },
          sources: error.sources,
          meta: { serverNow: new Date().toISOString() },
        });
      }
      logger.error('[http] 未处理的请求错误', { error: error?.message || String(error), path: pathname });
      if (!res.headersSent) return sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: '服务暂时不可用，请稍后重试' } });
      res.end();
    }
  };
}
