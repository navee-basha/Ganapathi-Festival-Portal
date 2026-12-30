// Runs a private PostgreSQL 16 + PostGIS server inside .local/ (Windows, no Docker, no admin rights).
// It copies the programs of an installed PostgreSQL 16 and never touches that installation or its data.
// Usage: node scripts/local-db.mjs start | stop | status
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const local = join(root, '.local');
const pg = join(local, 'pgsql');
const data = join(local, 'data');
const BASE = 'https://download.osgeo.org/postgis/windows/pg16/';
const ZIP = 'postgis-bundle-pg16-3.7.0x64.zip';
const MD5 = '7b80c940215e9e9d03a33ff36e1e121b';

process.loadEnvFile(join(root, '.env'));
const url = new URL(process.env.DATABASE_URL);
const user = decodeURIComponent(url.username), password = decodeURIComponent(url.password), port = url.port || '5433';

function run(name, args, opts = {}) {
  const r = spawnSync(join(pg, 'bin', name + '.exe'), args, { stdio: 'inherit', env: { ...process.env, PGPASSWORD: password }, ...opts });
  if (r.error) throw r.error;
  return r.status;
}
const must = (code, what) => { if (code !== 0) { console.error(`${what} failed`); process.exit(1); } };

async function install() {
  const source = process.env.PG16_HOME || 'C:/Program Files/PostgreSQL/16';
  if (!existsSync(join(source, 'bin/initdb.exe'))) throw new Error(`PostgreSQL 16 not found in ${source}. Install it, or set PG16_HOME, or use Docker.`);
  mkdirSync(local, { recursive: true });
  const zip = process.env.POSTGIS_ZIP || join(local, ZIP);
  if (!existsSync(zip)) {
    console.log('Downloading PostGIS (about 84 MB)...');
    const res = await fetch(BASE + ZIP);
    if (!res.ok) throw new Error(`Download failed: ${res.status}`);
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  }
  if (createHash('md5').update(readFileSync(zip)).digest('hex') !== MD5) throw new Error('PostGIS checksum does not match. Delete the zip and try again.');
  console.log('Preparing private PostgreSQL...');
  for (const d of ['bin', 'lib', 'share']) cpSync(join(source, d), join(pg, d), { recursive: true });
  const tmp = join(local, 'unzipped');
  mkdirSync(tmp, { recursive: true });
  must(spawnSync('C:/Windows/System32/tar.exe', ['-xf', zip, '-C', tmp], { stdio: 'inherit' }).status, 'Unzip');
  const top = join(tmp, readdirSync(tmp)[0]);
  for (const d of ['bin', 'lib', 'share']) if (existsSync(join(top, d))) cpSync(join(top, d), join(pg, d), { recursive: true });
  rmSync(tmp, { recursive: true });
}

/** The PostGIS bundle leaves out these files. Without them every map query fails unless Git happens to be on the PATH. */
function addMissingLibraries() {
  const need = ['libbrotlicommon.dll', 'libbrotlidec.dll', 'libnghttp2-14.dll'].filter(f => !existsSync(join(pg, 'bin', f)));
  if (!need.length) return;
  const from = [process.env.GIT_DLL_DIR, 'C:/Program Files/Git/mingw64/bin', join(process.env.LOCALAPPDATA ?? '', 'Programs/Git/mingw64/bin')].find(d => d && need.every(f => existsSync(join(d, f))));
  if (!from) { console.error(`PostGIS needs ${need.join(', ')}. Install Git for Windows, or set GIT_DLL_DIR to a folder that has them.`); process.exit(1); }
  for (const f of need) copyFileSync(join(from, f), join(pg, 'bin', f));
}

const cmd = process.argv[2] ?? 'start';
if (cmd === 'start') {
  if (!existsSync(join(pg, 'share/extension/postgis.control'))) await install();
  addMissingLibraries();
  if (!existsSync(join(data, 'PG_VERSION'))) {
    const pw = join(local, 'pw.tmp');
    writeFileSync(pw, password);
    const code = run('initdb', ['-D', data, '-U', user, '-E', 'UTF8', '--locale=C', '-A', 'scram-sha-256', `--pwfile=${pw}`]);
    rmSync(pw);
    must(code, 'initdb');
  }
  if (run('pg_ctl', ['-D', data, 'status'], { stdio: 'ignore' }) !== 0)
    must(run('pg_ctl', ['-D', data, '-l', join(local, 'pg.log'), '-o', `-p ${port} -c listen_addresses=localhost`, '-w', 'start'], { stdio: 'ignore' }), 'Start (see .local/pg.log)');
  for (const u of [process.env.DATABASE_URL, process.env.TEST_DATABASE_URL].filter(Boolean)) {
    const name = new URL(u).pathname.slice(1);
    const q = spawnSync(join(pg, 'bin/psql.exe'), ['-h', 'localhost', '-p', port, '-U', user, '-d', 'postgres', '-tAc', `select 1 from pg_database where datname='${name}'`], { env: { ...process.env, PGPASSWORD: password }, encoding: 'utf8' });
    if (q.stdout.trim() !== '1') must(run('createdb', ['-h', 'localhost', '-p', port, '-U', user, name]), 'createdb');
  }
  console.log(`Database ready on localhost:${port}`);
} else if (cmd === 'stop') process.exit(run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']));
else process.exit(run('pg_ctl', ['-D', data, 'status']));
