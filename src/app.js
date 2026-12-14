import { buildReport, latestForCity, listCities, recentRuns } from './store.js';
import { refreshAll } from './refresh.js';

export function createApp({ db, cities, refreshOptions = {}, logger = console }) {
  return async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);

    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        return send(res, 200, { status: 'ok' });
      }

      if (req.method === 'GET' && url.pathname === '/report') {
        return send(res, 200, { data: buildReport(db) });
      }

      if (req.method === 'GET' && url.pathname === '/cities') {
        return send(res, 200, { data: listCities(db) });
      }

      if (req.method === 'GET' && parts.length === 3 && parts[0] === 'cities' && parts[2] === 'latest') {
        const name = decodeURIComponent(parts[1]);
        const row = latestForCity(db, name);
        if (!row) {
          return send(res, 404, {
            error: { code: 'not_found', message: `no readings stored for "${name}"` },
          });
        }
        return send(res, 200, { data: row });
      }

      if (req.method === 'GET' && url.pathname === '/runs') {
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 10), 100);
        if (!Number.isInteger(limit) || limit < 1) {
          return send(res, 400, { error: { code: 'invalid_request', message: 'limit must be a positive integer' } });
        }
        return send(res, 200, { data: recentRuns(db, limit) });
      }

      if (req.method === 'POST' && url.pathname === '/refresh') {
        const result = await refreshAll(db, cities, refreshOptions);
        return send(res, result.ok ? 200 : 502, { data: result });
      }

      const known = ['/health', '/report', '/cities', '/runs', '/refresh'];
      const pathExists = known.includes(url.pathname) || (parts[0] === 'cities' && parts[2] === 'latest');
      return send(res, pathExists ? 405 : 404, {
        error: {
          code: pathExists ? 'method_not_allowed' : 'not_found',
          message: pathExists
            ? `${req.method} is not supported on ${url.pathname}`
            : `no route for ${url.pathname}`,
        },
      });
    } catch (err) {
      logger.error('unhandled error', err);
      return send(res, 500, { error: { code: 'internal_error', message: 'something went wrong' } });
    }
  };
}

function send(res, status, payload) {
  const json = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(json),
  });
  res.end(json);
}
