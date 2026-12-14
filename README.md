# Weather Snapshot

A small service that asks a free public weather API for the current conditions in a few cities, saves every reading in a SQLite database, and answers with a report built from that stored data.

Plain JavaScript on Node.js. **No dependencies to install.**

```bash
node --version      # needs 22.5 or newer, for the built-in SQLite module
npm start           # serves http://localhost:3000, then polls every 60 minutes
npm test            # 22 tests, no network needed
```

Then, in another terminal:

```bash
curl -X POST http://localhost:3000/refresh     # fetch now
curl http://localhost:3000/report              # what is stored
```

The database file is created at `data/weather.sqlite` on first start.

## What it does

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/health` | Says whether the service is up |
| POST | `/refresh` | Fetches every configured city now and stores the readings |
| GET | `/report` | Per city: latest temperature, plus min, max, average and count for the last 24 hours |
| GET | `/cities` | The cities and the coordinates the geocoding API returned |
| GET | `/cities/:name/latest` | The newest reading for one city |
| GET | `/runs` | The last refresh attempts, with how many cities succeeded and failed |

The cities come from `config/cities.json`, and the poll interval from `POLL_INTERVAL_MINUTES` (default 60).

## What each part demonstrates

**Calling a public API properly** (`src/openmeteo.js`)
Open-Meteo needs no key. A city name is turned into coordinates with its geocoding endpoint, and those coordinates into current conditions with its forecast endpoint. The client sets a 5 second timeout on every request with `AbortSignal.timeout`, retries twice with exponential backoff on network errors, `429` and `5xx`, and does **not** retry a `404` or `400` because asking again will not fix a bad request. It also checks the payload shape and returns `null` rather than storing nonsense.

**SQL as the store and the reporting engine** (`migrations/`, `src/store.js`)
Three tables: `cities`, `readings`, and `fetch_runs`. A unique constraint on `(city_id, observed_at)` means a refresh can never store the same observation twice, which matters when two refreshes overlap. The report is one query with a self-referencing join to pick each city's newest reading and a subquery that groups the last 24 hours into min, max, average and count. Cities with no data still appear, with nulls, so the report never hides them.

**Failure is visible, not fatal** (`src/refresh.js`)
If one city fails, the others are still stored. The run is recorded with counts and the error text, `/refresh` answers `502` when anything failed, and `/report` carries the last run so a partial failure is obvious.

**Tests without the network** (`test/`, 22 tests)
The `fetch` implementation is injected everywhere, so tests use a fake Open-Meteo: they check the parsing, the URL encoding, the retry-then-succeed path, the no-retry-on-404 rule, the retry budget, the timeout signal, the full refresh-and-report flow, the duplicate-reading constraint, and the 24 hour aggregation, including a reading older than 24 hours that must not affect the summary.

**CI** (`.github/workflows/ci.yml`)
Two jobs: the suite on Node 22 and 24, then a Docker job that builds the image, runs the container, and calls `/health` and `/report` inside it.

**Docker** (`Dockerfile`)
`node:22-alpine`, no `npm install` step because there are no dependencies, runs as the unprivileged `node` user, a writable `/app/data` volume for the database, and a `HEALTHCHECK` that calls `/health`.

```bash
docker build -t weather-snapshot .
docker run -p 3000:3000 weather-snapshot
```

## Layout

```
src/server.js      starts the server and the poller
src/app.js         routing and JSON responses
src/openmeteo.js   the API client: geocoding, forecast, timeout, retries
src/refresh.js     one refresh run across all cities
src/store.js       every SQL statement
src/poller.js      runs a refresh on an interval, never overlapping
migrations/*.sql   the schema
test/              test suite
```

## Design notes

- **No dependencies.** Node 22 has an HTTP server and a SQLite driver built in. Trade-off: no framework conveniences, and no connection pooling, which a service under real load would need.
- **No credentials.** Open-Meteo is free and keyless, so the repository has no secrets and no `.env` file. The only configuration is `PORT`, `DB_PATH`, `CITIES` and `POLL_INTERVAL_MINUTES`.
- **Time is stored in UTC** in SQLite's own `YYYY-MM-DD HH:MM:SS` format, so `datetime('now', '-24 hours')` comparisons are correct string comparisons.

## License

MIT
