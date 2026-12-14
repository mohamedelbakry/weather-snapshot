import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fakeOpenMeteo, sqliteNow, startTestServer } from './helpers.js';
import { insertReading, upsertCity } from '../src/store.js';

describe('refresh and report', () => {
  let api;
  let fetchImpl;

  before(async () => {
    fetchImpl = fakeOpenMeteo({ temperature: 22.5 });
    api = await startTestServer({ cities: ['Cairo', 'London'], fetchImpl });
  });
  after(async () => {
    await api.close();
  });

  it('answers health before any data exists', async () => {
    const res = await api.request('GET', '/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: 'ok' });
  });

  it('reports an empty state instead of failing', async () => {
    const res = await api.request('GET', '/report');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.cities.length, 0);
    assert.equal(res.body.data.readings.total, 0);
    assert.equal(res.body.data.last_run, null);
  });

  it('refreshes every configured city through the API', async () => {
    const res = await api.request('POST', '/refresh');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.ok, true);
    assert.equal(res.body.data.cities_ok, 2);
    assert.equal(res.body.data.cities_failed, 0);
    assert.equal(fetchImpl.calls.length, 4, 'two geocodes plus two forecasts');
  });

  it('stores the readings in SQL and reports them per city', async () => {
    const res = await api.request('GET', '/report');
    const report = res.body.data;

    assert.equal(report.cities.length, 2);
    const cairo = report.cities.find((c) => c.city === 'Cairo');
    assert.equal(cairo.latest_temperature_c, 22.5);
    assert.equal(cairo.readings_24h, 1);
    assert.equal(cairo.min_24h_c, 22.5);
    assert.equal(report.readings.total, 2);
    assert.equal(report.last_run.ok, 1);
  });

  it('does not store the same observation twice', async () => {
    await api.request('POST', '/refresh');
    const res = await api.request('GET', '/report');
    assert.equal(res.body.data.readings.total, 2, 'the unique constraint holds');
  });

  it('serves the latest reading for one city', async () => {
    const res = await api.request('GET', '/cities/Cairo/latest');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.city, 'Cairo');
    assert.equal(res.body.data.temperature_c, 22.5);
  });

  it('answers 404 for a city with no data', async () => {
    const res = await api.request('GET', '/cities/Berlin/latest');
    assert.equal(res.status, 404);
  });

  it('lists cities and runs', async () => {
    const cities = await api.request('GET', '/cities');
    assert.deepEqual(cities.body.data.map((c) => c.name), ['Cairo', 'London']);

    const runs = await api.request('GET', '/runs?limit=5');
    assert.equal(runs.body.data.length, 2);
    assert.equal(runs.body.data[0].ok, 1);
  });

  it('answers 405 for the wrong method and 404 for an unknown path', async () => {
    assert.equal((await api.request('DELETE', '/report')).status, 405);
    assert.equal((await api.request('GET', '/nope')).status, 404);
  });
});

describe('a failing upstream', () => {
  it('keeps the good cities and records the failure', async () => {
    const fetchImpl = fakeOpenMeteo({ failFor: ['London'] });
    const api = await startTestServer({ cities: ['Cairo', 'London'], fetchImpl });
    try {
      const res = await api.request('POST', '/refresh');
      assert.equal(res.status, 502, 'a partial failure is not a success');
      assert.equal(res.body.data.cities_ok, 1);
      assert.equal(res.body.data.cities_failed, 1);
      assert.match(res.body.data.errors[0], /^London:/);

      const report = await api.request('GET', '/report');
      assert.equal(report.body.data.cities.length, 1, 'only the city that worked is stored');
      assert.equal(report.body.data.last_run.ok, 0);
      assert.match(report.body.data.last_run.error, /London/);
    } finally {
      await api.close();
    }
  });
});

describe('24 hour aggregation', () => {
  it('summarises min, max and average in SQL', async () => {
    const api = await startTestServer({ cities: ['Cairo'] });
    try {
      const cityId = upsertCity(api.db, { name: 'Cairo', latitude: 30, longitude: 31, country: 'Egypt' });
      for (const [hoursAgo, temp] of [[3, 18], [2, 24], [1, 21]]) {
        insertReading(api.db, cityId, {
          observed_at: sqliteNow(-hoursAgo * 60),
          temperature_c: temp,
          humidity_pct: 40,
          wind_kph: 5,
          weather_code: 0,
        });
      }
      // Outside the 24 hour window, so it must not affect the summary.
      insertReading(api.db, cityId, {
        observed_at: sqliteNow(-30 * 60),
        temperature_c: -5,
        humidity_pct: 40,
        wind_kph: 5,
        weather_code: 0,
      });

      const res = await api.request('GET', '/report');
      const cairo = res.body.data.cities[0];
      assert.equal(cairo.readings_24h, 3);
      assert.equal(cairo.min_24h_c, 18);
      assert.equal(cairo.max_24h_c, 24);
      assert.equal(cairo.avg_24h_c, 21);
      assert.equal(res.body.data.readings.total, 4, 'the old reading is still stored');
    } finally {
      await api.close();
    }
  });
});
