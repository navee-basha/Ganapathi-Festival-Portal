import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { config, serverDir } from './config.js';

pg.types.setTypeParser(1082, v => v); // date: keep as YYYY-MM-DD
pg.types.setTypeParser(1700, v => Number(v)); // numeric
pg.types.setTypeParser(20, v => Number(v)); // bigint

export const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 10 });
export type Db = pg.Pool | pg.PoolClient;
export type Row = Record<string, any>;

export const many = async (db: Db, sql: string, params: unknown[] = []): Promise<Row[]> => (await db.query(sql, params)).rows;
export const one = async (db: Db, sql: string, params: unknown[] = []): Promise<Row | undefined> => (await db.query(sql, params)).rows[0];

export async function tx<T>(fn: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function migrate() {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(727001)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map(r => r.name));
    const dir = join(serverDir, 'migrations');
    for (const name of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
      if (done.has(name)) continue;
      await client.query('BEGIN');
      try {
        await client.query(readFileSync(join(dir, name), 'utf8'));
        await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [name]);
        await client.query('COMMIT');
      } catch (e) { await client.query('ROLLBACK'); throw e; }
      console.log(`Applied migration ${name}`);
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(727001)').catch(() => {});
    client.release();
  }
}

/** SQL for a point from two placeholders: longitude, latitude. */
export const point = (lng: number, lat: number) => `ST_SetSRID(ST_MakePoint($${lng}::float8,$${lat}::float8),4326)::geography`;
export const latlng = (col: string, as = 'location') =>
  `CASE WHEN ${col} IS NULL THEN NULL ELSE json_build_object('lat', ST_Y(${col}::geometry), 'lng', ST_X(${col}::geometry)) END AS ${as}`;
/** [[lat,lng],...] array from a line. */
export const path = (col: string, as = 'path') =>
  `(SELECT json_agg(json_build_array(ST_Y(d.geom), ST_X(d.geom)) ORDER BY d.path) FROM ST_DumpPoints(${col}::geometry) d) AS ${as}`;
export const toWkt = (points: [number, number][]) => `LINESTRING(${points.map(([lat, lng]) => `${lng} ${lat}`).join(',')})`;

/** Next number in a series, for example SMG-2027-0148. The row lock prevents duplicates. */
export async function nextNumber(db: Db, prefix: string, year: number) {
  const r = await one(db, `INSERT INTO number_counters(kind, year, value) VALUES ($1,$2,1)
    ON CONFLICT (kind, year) DO UPDATE SET value = number_counters.value + 1 RETURNING value`, [prefix, year]);
  return `${prefix}-${year}-${String(r!.value).padStart(4, '0')}`;
}

export async function audit(db: Db, userId: number | null, action: string, entity: string, entityId: number | null, oldValue: unknown, newValue: unknown) {
  await db.query('INSERT INTO audit_logs(user_id, action, entity, entity_id, old_value, new_value) VALUES ($1,$2,$3,$4,$5,$6)',
    [userId, action, entity, entityId, oldValue == null ? null : JSON.stringify(oldValue), newValue == null ? null : JSON.stringify(newValue)]);
}
