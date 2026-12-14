/**
 * Every SQL statement lives here, so the queries can be read in one place
 * and tested without going through HTTP.
 */

/** Save or refresh a city's coordinates. Returns the row id. */
export function upsertCity(db, { name, latitude, longitude, country }) {
  db.prepare(
    `INSERT INTO cities (name, latitude, longitude, country, resolved_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT (name) DO UPDATE SET
       latitude = excluded.latitude,
       longitude = excluded.longitude,
       country = excluded.country,
       resolved_at = excluded.resolved_at`,
  ).run(name, latitude, longitude, country);
  return getCity(db, name).id;
}

export function getCity(db, name) {
  return db.prepare('SELECT * FROM cities WHERE name = ? COLLATE NOCASE').get(name);
}

export function listCities(db) {
  return db.prepare('SELECT * FROM cities ORDER BY name').all();
}

/** Insert a reading. Returns true when it was new, false when it already existed. */
export function insertReading(db, cityId, reading) {
  const info = db
    .prepare(
      `INSERT INTO readings (city_id, observed_at, temperature_c, humidity_pct, wind_kph, weather_code)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (city_id, observed_at) DO NOTHING`,
    )
    .run(
      cityId,
      reading.observed_at,
      reading.temperature_c,
      reading.humidity_pct,
      reading.wind_kph,
      reading.weather_code,
    );
  return info.changes === 1;
}

export function startRun(db) {
  const info = db.prepare('INSERT INTO fetch_runs (started_at) VALUES (datetime(\'now\'))').run();
  return Number(info.lastInsertRowid);
}

export function finishRun(db, runId, { ok, citiesOk, citiesFailed, error = null }) {
  db.prepare(
    `UPDATE fetch_runs
     SET finished_at = datetime('now'), ok = ?, cities_ok = ?, cities_failed = ?, error = ?
     WHERE id = ?`,
  ).run(ok ? 1 : 0, citiesOk, citiesFailed, error, runId);
}

export function latestForCity(db, name) {
  return db
    .prepare(
      `SELECT c.name AS city, c.country, r.observed_at, r.temperature_c, r.humidity_pct,
              r.wind_kph, r.weather_code, r.fetched_at
       FROM cities c
       JOIN readings r ON r.city_id = c.id
       WHERE c.name = ? COLLATE NOCASE
       ORDER BY r.observed_at DESC
       LIMIT 1`,
    )
    .get(name);
}

/**
 * The report: one row per city with its newest reading, plus the last 24 hours
 * summarised in SQL. Cities with no readings still appear, with null values.
 */
export function buildReport(db) {
  const cities = db
    .prepare(
      `SELECT
         c.name AS city,
         c.country,
         r.temperature_c AS latest_temperature_c,
         r.observed_at   AS latest_observed_at,
         s.min_c         AS min_24h_c,
         s.max_c         AS max_24h_c,
         s.avg_c         AS avg_24h_c,
         coalesce(s.readings, 0) AS readings_24h
       FROM cities c
       LEFT JOIN readings r
         ON r.id = (SELECT id FROM readings WHERE city_id = c.id ORDER BY observed_at DESC LIMIT 1)
       LEFT JOIN (
         SELECT city_id,
                min(temperature_c)          AS min_c,
                max(temperature_c)          AS max_c,
                round(avg(temperature_c), 1) AS avg_c,
                count(*)                    AS readings
         FROM readings
         WHERE observed_at >= datetime('now', '-24 hours')
         GROUP BY city_id
       ) s ON s.city_id = c.id
       ORDER BY c.name`,
    )
    .all();

  const totals = db
    .prepare(
      `SELECT count(*) AS readings, count(DISTINCT city_id) AS cities_with_data,
              min(observed_at) AS first_reading_at, max(observed_at) AS last_reading_at
       FROM readings`,
    )
    .get();

  const lastRun = db
    .prepare(
      `SELECT id, started_at, finished_at, ok, cities_ok, cities_failed, error
       FROM fetch_runs ORDER BY id DESC LIMIT 1`,
    )
    .get();

  return {
    generated_at: new Date().toISOString(),
    cities,
    readings: {
      total: totals.readings,
      cities_with_data: totals.cities_with_data,
      first_reading_at: totals.first_reading_at,
      last_reading_at: totals.last_reading_at,
    },
    last_run: lastRun ?? null,
  };
}

export function recentRuns(db, limit = 10) {
  return db
    .prepare(
      `SELECT id, started_at, finished_at, ok, cities_ok, cities_failed, error
       FROM fetch_runs ORDER BY id DESC LIMIT ?`,
    )
    .all(limit);
}
