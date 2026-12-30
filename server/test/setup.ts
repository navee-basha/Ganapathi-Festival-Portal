import { existsSync, rmSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';
import { afterAll, beforeAll, expect } from 'vitest';

if (existsSync(resolve('../.env'))) dotenv.config({ path: resolve('../.env'), quiet: true });
const base = new URL(process.env.TEST_DATABASE_URL!);
const name = `gfp_test_${basename(expect.getState().testPath!).replace(/\W.*/, '')}`;
const admin = async (sql: string) => { const c = new pg.Client(base.toString()); await c.connect(); await c.query(sql); await c.end(); };
const url = new URL(base); url.pathname = '/' + name;
const uploads = resolve(`../.local/test-uploads-${name}`);
Object.assign(process.env, { DATABASE_URL: url.toString(), DEMO_MODE: 'true', UPLOAD_DIR: uploads, PUBLIC_URL: 'http://localhost:5173', COOKIE_SECURE: 'false', AUTH_RATE_MAX: name.endsWith('auth') ? '60' : '1000', PUBLIC_RATE_MAX: '50' });

beforeAll(async () => { await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await admin(`CREATE DATABASE ${name}`); });
afterAll(async () => { const { pool } = await import('../src/db.js'); await pool.end(); await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); rmSync(uploads, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
