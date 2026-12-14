import { createServer } from 'node:http';
import { createApp } from '../src/app.js';
import { migrate, openDatabase } from '../src/db.js';

/** SQLite's datetime format, for readings stamped "now". */
export function sqliteNow(offsetMinutes = 0) {
  return new Date(Date.now() + offsetMinutes * 60_000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
}

export function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  };
}

/**
 * A fake Open-Meteo: geocoding and forecast, keyed off the request URL.
 * `overrides` can replace either handler for failure tests.
 */
export function fakeOpenMeteo({ temperature = 21.5, observedAt = sqliteNow(), failFor = [] } = {}) {
  const calls = [];

  const impl = async (url) => {
    calls.push(String(url));

    const city = new URL(String(url)).searchParams.get('name');
    if (failFor.includes(city)) return jsonResponse({ error: true }, 500);

    if (String(url).includes('geocoding-api')) {
      if (!city) return jsonResponse({ results: [] });
      return jsonResponse({
        results: [{ name: city, latitude: 30.06, longitude: 31.25, country: 'Egypt' }],
      });
    }

    return jsonResponse({
      current: {
        time: observedAt.slice(0, 16).replace(' ', 'T'),
        temperature_2m: temperature,
        relative_humidity_2m: 54,
        wind_speed_10m: 11.2,
        weather_code: 1,
      },
    });
  };

  impl.calls = calls;
  return impl;
}

export async function startTestServer({ cities = ['Cairo', 'London'], fetchImpl } = {}) {
  const db = openDatabase(':memory:');
  await migrate(db);

  const options = fetchImpl ? { fetchImpl } : {};
  const server = createServer(
    createApp({ db, cities, refreshOptions: options, logger: { error() {}, warn() {}, log() {} } }),
  );
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const base = `http://127.0.0.1:${server.address().port}`;
  const request = async (method, path) => {
    const res = await fetch(`${base}${path}`, { method });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };

  return { db, base, request, close: () => new Promise((resolve) => server.close(resolve)) };
}
