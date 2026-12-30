// Makes a fresh database with sample data only for the browser tests, then starts the API and the website.
// The normal demo database is not touched.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(resolve(root, '.env')); } catch { /* variables may come from the shell */ }
const pg = createRequire(resolve(root, 'server/package.json'))('pg');
const { roads } = await import('../server/test/roads.mjs'); await roads(4101); // stands in for the road-map service
const url = new URL(process.env.DATABASE_URL); url.pathname = '/gfp_e2e';
const db = new pg.Client(process.env.TEST_DATABASE_URL); await db.connect();
await db.query('DROP DATABASE IF EXISTS gfp_e2e WITH (FORCE)'); await db.query('CREATE DATABASE gfp_e2e'); await db.end();
const work = resolve(root, '.local/e2e'); rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
const env = { ...process.env, DATABASE_URL: url.toString(), PORT: '4100', ROUTING_URL: 'http://127.0.0.1:4101', PUBLIC_URL: 'http://localhost:5174', ALLOWED_ORIGINS: '', UPLOAD_DIR: '.local/e2e/uploads', DEMO_MODE: 'true', COOKIE_SECURE: 'false', TRUST_PROXY: '0', AUTH_RATE_MAX: '500', PUBLIC_RATE_MAX: '500', API_URL: 'http://localhost:4100' };
const server = { cwd: resolve(root, 'server'), env, encoding: 'utf8' };
const setup = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'setup'], server);
if (setup.status !== 0) { console.error(setup.stderr); process.exit(1); }
writeFileSync(resolve(work, 'passwords.json'), JSON.stringify(Object.fromEntries([...setup.stdout.matchAll(/(SMG-[A-Z]+-\d+)\s+(\S+)/g)].map(m => [m[1], m[2]]))));
const vite = resolve(dirname(createRequire(resolve(root, 'web/package.json')).resolve('vite/package.json')), 'bin/vite.js');
const site = resolve(work, 'site'), web = { cwd: resolve(root, 'web'), env, stdio: 'inherit' };
if (spawnSync(process.execPath, [vite, 'build', '--outDir', site, '--logLevel', 'error'], web).status !== 0) process.exit(1);
for (const child of [spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { ...server, stdio: 'inherit' }), spawn(process.execPath, [vite, 'preview', '--outDir', site, '--port', '5174'], web)]) child.on('exit', c => process.exit(c ?? 1));
