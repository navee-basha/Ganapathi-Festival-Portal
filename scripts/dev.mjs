// Starts the local database, the API and the website together.
// Usage: npm run dev   (Ctrl+C stops the API and website; the database keeps running)
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const db = spawnSync(process.execPath, [join(root, 'scripts/local-db.mjs'), 'start'], { stdio: 'inherit' });
if (db.status !== 0) process.exit(1);

const canListen = (port, host) => new Promise(done => {
  const s = createServer();
  s.once('error', e => done(e.code !== 'EADDRINUSE' && e.code !== 'EACCES'));
  s.listen({ port, host, exclusive: true }, () => s.close(() => done(true)));
});
// Another program may hold only the IPv4 or only the IPv6 address, so check both.
const isFree = async port => await canListen(port, '127.0.0.1') && await canListen(port, '::1');

let port = 5173;
while (port < 5200 && !await isFree(port)) port++;
if (port === 5200) { console.error('No free port between 5173 and 5199'); process.exit(1); }

const env = { ...process.env };
if (port !== 5173) {
  console.log(`Port 5173 is in use, so the website uses ${port}`);
  env.PUBLIC_URL = `http://localhost:${port}`; // the API checks the origin against this
}

// npm may install a package in the workspace's own node_modules instead of the root one.
const findScript = (cwd, script) => [join(root, cwd, 'node_modules', script), join(root, 'node_modules', script)]
  .find(existsSync) ?? join(root, 'node_modules', script);
const start = (cwd, script, ...args) => spawn(process.execPath, [findScript(cwd, script), ...args],
  { cwd: join(root, cwd), env, stdio: ['ignore', 'inherit', 'inherit'] });
const children = [
  start('server', 'tsx/dist/cli.mjs', 'watch', 'src/index.ts'),
  start('web', 'vite/bin/vite.js', '--port', String(port)),
];
const stop = code => { for (const c of children) c.kill(); process.exit(code); };
for (const c of children) c.on('exit', code => stop(code ?? 1));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
