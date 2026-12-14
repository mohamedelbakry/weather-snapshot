import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { migrate, openDatabase } from '../src/db.js';
import { refreshAll } from '../src/refresh.js';

const dbFile = process.env.DB_PATH ?? 'data/weather.sqlite';
await mkdir(path.dirname(dbFile), { recursive: true });

const cities = process.env.CITIES
  ? process.env.CITIES.split(',').map((c) => c.trim()).filter(Boolean)
  : JSON.parse(await readFile(new URL('../config/cities.json', import.meta.url), 'utf8'));

const db = openDatabase(dbFile);
await migrate(db);

const result = await refreshAll(db, cities);
console.log(JSON.stringify(result, null, 2));
db.close();
process.exit(result.ok ? 0 : 1);
