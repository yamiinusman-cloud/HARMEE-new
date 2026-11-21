import { randomUUID } from 'node:crypto';
import { AppError } from './kernel/errors.js';
import { findForbiddenKey } from './kernel/payment-guard.js';
import { resolveSession } from './kernel/auth.js';
import { recordAudit } from './kernel/audit.js';
import { m1Routes } from './m1/routes.js';
import { m2Routes } from './m2/routes.js';
import { m3Routes } from './m3/routes.js';
import { m4Routes } from './m4/routes.js';
import { m5Routes } from './m5/routes.js';
import { refRoutes } from './ref/routes.js';

const MAX_BODY_BYTES = 64 * 1024;

const systemRoutes = [
  { method: 'GET', path: '/v1/health', auth: false, handler: () => ({ status: 200, body: { status: 'ok' } }) },
];

// Compiles "/v1/things/:id" into a matcher. Parameters match one path segment.
function compile(route) {
  const names = [];
  const source = route.path.replace(/:([A-Za-z]+)/g, (_, name) => {
    names.push(name);
    return '([^/]+)';
  });
  return { ...route, re: new RegExp(`^${source}$`), names };
}

function matchRoute(routes, method, pathname) {
  let pathMatched = false;
  for (const route of routes) {
    const m = route.re.exec(pathname);
    if (!m) continue;
    pathMatched = true;
    if (route.method !== method) continue;
    const params = Object.fromEntries(route.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
    return { route, params };
  }
  return { route: null, pathMatched };
}

function send(res, status, payload, requestId, extraHeaders = {}) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'x-request-id': requestId,
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload === null ? undefined : JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 64 KB.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createApp({ db, logger = console }) {
  const routes = [...m1Routes, ...m2Routes, ...m3Routes, ...m4Routes, ...m5Routes, ...refRoutes, ...systemRoutes].map(compile);

  async function handle(req, res) {
    const requestId = randomUUID();
    try {
      const url = new URL(req.url, 'http://localhost');
      const { route, params, pathMatched } = matchRoute(routes, req.method, url.pathname);
      if (!route) {
        if (pathMatched) throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed for this endpoint.');
        throw new AppError(404, 'NOT_FOUND', 'No such endpoint.');
      }

      // auth: true requires a session; 'optional' uses one if presented; false is public.
      let userId = null;
      if (route.auth === true) userId = resolveSession(db, req.headers.authorization);
      else if (route.auth === 'optional' && req.headers.authorization) {
        userId = resolveSession(db, req.headers.authorization);
      }

      const raw = await readBody(req);
      let body = {};
      if (raw.length > 0) {
        try {
          body = JSON.parse(raw);
        } catch {
          throw new AppError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
        }
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
      }

      const forbidden = findForbiddenKey(body);
      if (forbidden) {
        recordAudit(db, { actorId: userId, actorType: userId ? 'citizen' : 'anonymous',
          subjectUserId: userId, action: 'payment_field.rejected', entity: route.path,
          detail: { field: forbidden }, requestId });
        throw new AppError(422, 'PAYMENT_FIELD_NOT_ALLOWED',
          `Field "${forbidden}" is not accepted in Phase 1.`);
      }

      const result = await route.handler({ db, body, params, userId, requestId, query: url.searchParams, authorization: req.headers.authorization });
      const status = result.status ?? 200;
      send(res, status, result.body === undefined ? null : { data: result.body }, requestId, result.headers);
    } catch (err) {
      if (err instanceof AppError) {
        send(res, err.status, { error: { code: err.code, message: err.message, details: err.details, requestId } }, requestId);
      } else {
        logger.error?.(`[${requestId}]`, err);
        send(res, 500, { error: { code: 'INTERNAL', message: 'An unexpected error occurred.', requestId } }, requestId);
      }
    }
  }

  return { handle, routes: routes.map(({ method, path, auth }) => ({ method, path, auth })) };
}
