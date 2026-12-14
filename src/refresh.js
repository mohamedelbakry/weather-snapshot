import { currentWeather, geocode } from './openmeteo.js';
import { finishRun, getCity, insertReading, startRun, upsertCity } from './store.js';

/**
 * Fetch current conditions for every configured city and store them.
 * One city failing does not stop the others; the run records both counts.
 */
export async function refreshAll(db, cities, options = {}) {
  const runId = startRun(db);
  let citiesOk = 0;
  let citiesFailed = 0;
  const errors = [];

  for (const city of cities) {
    try {
      let row = getCity(db, city);
      if (!row || row.latitude === null) {
        const place = await geocode(city, options);
        if (!place) throw new Error(`could not find coordinates for "${city}"`);
        upsertCity(db, { name: city, ...place });
        row = getCity(db, city);
      }

      const reading = await currentWeather(row.latitude, row.longitude, options);
      if (!reading) throw new Error('upstream returned an unexpected payload');

      insertReading(db, row.id, reading);
      citiesOk += 1;
    } catch (err) {
      citiesFailed += 1;
      errors.push(`${city}: ${err.message}`);
    }
  }

  const ok = citiesFailed === 0;
  finishRun(db, runId, {
    ok,
    citiesOk,
    citiesFailed,
    error: errors.length ? errors.join('; ') : null,
  });

  return { run_id: runId, ok, cities_ok: citiesOk, cities_failed: citiesFailed, errors };
}
