import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { migrate, openDatabase } from '../src/db.js';

const dbFile = process.env.DB_PATH ?? 'data/weather.sqlite';
await mkdir(path.dirname(dbFile), { recursive: true });

const db = openDatabase(dbFile);
const applied = await migrate(db);
console.log(applied.length ? `applied ${applied.join(', ')}` : 'schema already up to date');
db.close();
