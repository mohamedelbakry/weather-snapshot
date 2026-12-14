-- Cities we poll, with the coordinates the geocoding API gave us.
CREATE TABLE cities (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  latitude    REAL,
  longitude   REAL,
  country     TEXT,
  resolved_at TEXT
);

-- One row per reading. The unique pair stops the same observation
-- being stored twice if two refreshes overlap.
CREATE TABLE readings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  city_id       INTEGER NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
  observed_at   TEXT NOT NULL,
  fetched_at    TEXT NOT NULL DEFAULT (datetime('now')),
  temperature_c REAL NOT NULL,
  humidity_pct  REAL,
  wind_kph      REAL,
  weather_code  INTEGER,
  UNIQUE (city_id, observed_at)
);

-- One row per refresh attempt, so failures are visible in the report.
CREATE TABLE fetch_runs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at    TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at   TEXT,
  ok            INTEGER NOT NULL DEFAULT 0,
  cities_ok     INTEGER NOT NULL DEFAULT 0,
  cities_failed INTEGER NOT NULL DEFAULT 0,
  error         TEXT
);

CREATE INDEX idx_readings_city_observed ON readings (city_id, observed_at DESC);
CREATE INDEX idx_fetch_runs_started ON fetch_runs (started_at DESC);
