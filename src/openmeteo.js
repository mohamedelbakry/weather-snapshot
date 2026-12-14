/**
 * Client for Open-Meteo, a free public weather API that needs no key.
 * Two endpoints are used: geocoding (city name -> coordinates) and forecast
 * (coordinates -> current conditions).
 *
 * Everything here takes a `fetch` implementation as a parameter, so tests
 * replace it and never touch the network.
 */

const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

export class UpstreamError extends Error {
  constructor(message, { status, retryable = false, cause } = {}) {
    super(message);
    this.name = 'UpstreamError';
    this.status = status;
    this.retryable = retryable;
    this.cause = cause;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * GET a URL as JSON, with a timeout and bounded retries on network errors,
 * 429s and 5xx. 4xx responses other than 429 are not retried: the request is
 * wrong, and asking again will not fix it.
 */
export async function getJson(url, { fetchImpl = fetch, timeoutMs = 5000, retries = 2, backoffMs = 250, sleepImpl = sleep } = {}) {
  let lastError;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) await sleepImpl(backoffMs * 2 ** (attempt - 1));

    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });

      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        lastError = new UpstreamError(`upstream returned ${response.status}`, {
          status: response.status,
          retryable,
        });
        if (!retryable) throw lastError;
        continue;
      }

      return await response.json();
    } catch (err) {
      if (err instanceof UpstreamError && !err.retryable) throw err;
      lastError =
        err instanceof UpstreamError
          ? err
          : new UpstreamError(`request failed: ${err.message}`, { retryable: true, cause: err });
    }
  }

  throw lastError;
}

/** Turn a city name into coordinates. Returns null when the API finds nothing. */
export async function geocode(city, options = {}) {
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(city)}&count=1&language=en&format=json`;
  const data = await getJson(url, options);
  const hit = data?.results?.[0];
  if (!hit) return null;

  return {
    name: hit.name,
    latitude: hit.latitude,
    longitude: hit.longitude,
    country: hit.country ?? null,
  };
}

/** Current conditions for a point. Returns null when the payload is not shaped as expected. */
export async function currentWeather(latitude, longitude, options = {}) {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: 'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code',
    timezone: 'UTC',
  });

  const data = await getJson(`${FORECAST_URL}?${params}`, options);
  const current = data?.current;
  if (!current || typeof current.temperature_2m !== 'number') return null;

  return {
    // Open-Meteo returns "2026-12-14T09:15" in UTC. Store it in SQLite's own
    // datetime format so it compares correctly against datetime('now', ...).
    observed_at: current.time.replace('T', ' ').padEnd(19, ':00'),
    temperature_c: current.temperature_2m,
    humidity_pct: current.relative_humidity_2m ?? null,
    wind_kph: current.wind_speed_10m ?? null,
    weather_code: current.weather_code ?? null,
  };
}
