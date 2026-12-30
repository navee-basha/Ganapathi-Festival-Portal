import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const here = dirname(fileURLToPath(import.meta.url));
export const serverDir = resolve(here, '..');
const envFile = resolve(serverDir, '../.env');
if (existsSync(envFile)) dotenv.config({ path: envFile, quiet: true });

const flag = z.enum(['true', 'false']).default('false').transform(v => v === 'true');
const env = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  APP_SECRET: z.string().min(32).refine(v => !v.startsWith('CHANGE_ME'), 'Set a real APP_SECRET in .env'),
  PUBLIC_URL: z.string().url().default('http://localhost:5173'),
  ALLOWED_ORIGINS: z.string().default(''),
  COOKIE_SECURE: flag,
  TRUST_PROXY: z.coerce.number().default(0),
  DEMO_MODE: flag,
  UPLOAD_DIR: z.string().default('./uploads'),
  SESSION_HOURS: z.coerce.number().positive().default(12),
  /** Road-map service (OSRM) that finds the possible procession routes. */
  ROUTING_URL: z.string().url().default('https://router.project-osrm.org').transform(v => v.replace(/\/$/, '')),
  AUTH_RATE_MAX: z.coerce.number().positive().default(30),
  PUBLIC_RATE_MAX: z.coerce.number().positive().default(20),
}).parse(process.env);

export const config = {
  ...env,
  PUBLIC_URL: env.PUBLIC_URL.replace(/\/$/, ''),
  uploadDir: resolve(serverDir, '..', env.UPLOAD_DIR),
  origins: [new URL(env.PUBLIC_URL).origin, ...env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean)],
};
