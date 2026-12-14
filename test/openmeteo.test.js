import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { UpstreamError, currentWeather, geocode, getJson } from '../src/openmeteo.js';
import { fakeOpenMeteo, jsonResponse, sqliteNow } from './helpers.js';

const noSleep = async () => {};

describe('geocode', () => {
  it('returns coordinates for a city', async () => {
    const place = await geocode('Cairo', { fetchImpl: fakeOpenMeteo(), sleepImpl: noSleep });
    assert.deepEqual(place, { name: 'Cairo', latitude: 30.06, longitude: 31.25, country: 'Egypt' });
  });

  it('returns null when the API finds nothing', async () => {
    const fetchImpl = async () => jsonResponse({ results: [] });
    assert.equal(await geocode('Nowhereville', { fetchImpl, sleepImpl: noSleep }), null);
  });

  it('url-encodes the city name', async () => {
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(String(url));
      return jsonResponse({ results: [{ name: 'X', latitude: 1, longitude: 2 }] });
    };
    await geocode('São Paulo', { fetchImpl, sleepImpl: noSleep });
    assert.match(calls[0], /name=S%C3%A3o%20Paulo/);
  });
});

describe('currentWeather', () => {
  it('maps the API payload into a reading', async () => {
    const observedAt = sqliteNow();
    const reading = await currentWeather(30, 31, {
      fetchImpl: fakeOpenMeteo({ temperature: 19.4, observedAt }),
      sleepImpl: noSleep,
    });
    assert.equal(reading.temperature_c, 19.4);
    assert.equal(reading.humidity_pct, 54);
    assert.equal(reading.wind_kph, 11.2);
    assert.equal(reading.weather_code, 1);
    assert.match(reading.observed_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });

  it('returns null for an unexpected payload', async () => {
    const fetchImpl = async () => jsonResponse({ nope: true });
    assert.equal(await currentWeather(30, 31, { fetchImpl, sleepImpl: noSleep }), null);
  });
});

describe('getJson retries', () => {
  it('retries a 500 and then succeeds', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return calls === 1 ? jsonResponse({}, 500) : jsonResponse({ ok: true });
    };
    const data = await getJson('https://example.test', { fetchImpl, sleepImpl: noSleep });
    assert.deepEqual(data, { ok: true });
    assert.equal(calls, 2);
  });

  it('does not retry a 404', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return jsonResponse({}, 404);
    };
    await assert.rejects(
      () => getJson('https://example.test', { fetchImpl, sleepImpl: noSleep }),
      (err) => err instanceof UpstreamError && err.status === 404,
    );
    assert.equal(calls, 1);
  });

  it('gives up after the retry budget', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return jsonResponse({}, 503);
    };
    await assert.rejects(
      () => getJson('https://example.test', { fetchImpl, retries: 2, sleepImpl: noSleep }),
      (err) => err instanceof UpstreamError && err.status === 503,
    );
    assert.equal(calls, 3, 'one attempt plus two retries');
  });

  it('retries a network error', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      if (calls === 1) throw new Error('socket hang up');
      return jsonResponse({ ok: true });
    };
    const data = await getJson('https://example.test', { fetchImpl, sleepImpl: noSleep });
    assert.deepEqual(data, { ok: true });
    assert.equal(calls, 2);
  });

  it('passes an abort signal so a slow request cannot hang forever', async () => {
    let sawSignal = false;
    const fetchImpl = async (url, init) => {
      sawSignal = init?.signal instanceof AbortSignal;
      return jsonResponse({ ok: true });
    };
    await getJson('https://example.test', { fetchImpl, timeoutMs: 10, sleepImpl: noSleep });
    assert.equal(sawSignal, true);
  });
});
