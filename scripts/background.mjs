// Runs the site without a window (Windows). "Start site.cmd" and "Stop site.cmd" use this.
// Usage: node scripts/background.mjs start [--no-open] | stop | status
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), SITE = 'http://localhost:5173';
const pidFile = join(root, '.local/site.pid'), LOG = '.local\\site.log';
const powershell = script => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { cwd: root, encoding: 'utf8', windowsHide: true }).stdout.trim();
const wait = ms => new Promise(done => setTimeout(done, ms));
const answers = async () => { try { return (await (await fetch(`${SITE}/api/health`, { signal: AbortSignal.timeout(3000) })).json()).ok === true; } catch { return false; } };
/** The number of our own process. Windows uses old numbers again, so its command is checked too. */
function running() {
  const pid = existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8')) : 0;
  return pid && powershell(`(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`).includes('scripts\\dev.mjs') ? pid : 0;
}
const open = () => { if (!process.argv.includes('--no-open')) spawnSync('cmd.exe', ['/c', 'start', '', SITE], { windowsHide: true }); };

const cmd = process.argv[2];
if (cmd === 'start') {
  if (await answers()) { console.log(`The site is already running: ${SITE}`); open(); process.exit(0); }
  if (!running()) {
    console.log('Starting the site...');
    mkdirSync(join(root, '.local'), { recursive: true });
    // One hidden console for everything, so no window opens for the API, the website or the database.
    const pid = powershell(`(Start-Process cmd.exe -ArgumentList '/d /c node scripts\\dev.mjs > ${LOG} 2>&1' -WorkingDirectory (Get-Location).ProviderPath -WindowStyle Hidden -PassThru).Id`);
    if (!/^\d+$/.test(pid)) { console.error('The site could not be started.'); process.exit(1); }
    writeFileSync(pidFile, pid);
  }
  for (let i = 0; i < 60; i++) { if (await answers()) { console.log(`The site is running: ${SITE}\nYou can close this window.`); open(); process.exit(0); } await wait(1000); }
  console.error(`The site did not answer. See ${LOG}`); process.exit(1);
} else if (cmd === 'stop') {
  const pid = running();
  if (pid) spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  rmSync(pidFile, { force: true });
  await wait(500);
  if (await answers()) { console.error('The site runs in another window. Press Ctrl+C there first.'); process.exit(1); }
  const db = args => spawnSync(process.execPath, [join(root, 'scripts/local-db.mjs'), args], { stdio: 'ignore', windowsHide: true }).status;
  if (db('status') === 0 && db('stop') !== 0) { console.error('The database could not be stopped.'); process.exit(1); }
  console.log('The site and the database are stopped.');
} else console.log(await answers() ? `Running: ${SITE}` : 'Not running');
