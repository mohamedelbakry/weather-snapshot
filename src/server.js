import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { migrate, openDatabase } from './db.js';
import { startPoller } from './poller.js';

const port = Number(process.env.PORT ?? 3000);
const dbFile = process.env.DB_PATH ?? 'data/weather.sqlite';
const pollMinutes = Number(process.env.POLL_INTERVAL_MINUTES ?? 60);

const cities = process.env.CITIES
  ? process.env.CITIES.split(',').map((c) => c.trim()).filter(Boolean)
  : JSON.parse(await readFile(new URL('../config/cities.json', import.meta.url), 'utf8'));

const db = openDatabase(dbFile);
const applied = await migrate(db);
if (applied.length) console.log(`applied migrations: ${applied.join(', ')}`);

const server = createServer(createApp({ db, cities }));

server.listen(port, () => {
  console.log(`weather-snapshot listening on http://localhost:${port}`);
  console.log(`database: ${dbFile}`);
  console.log(`cities: ${cities.join(', ')}`);
  console.log(`polling every ${pollMinutes} minutes`);
});

const poller = startPoller(db, cities, { intervalMs: pollMinutes * 60 * 1000 });

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    poller.stop();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
