import { createServer } from 'node:http';
import { createApp } from './app.js';
import { config } from './config.js';
import { migrate, pool } from './db.js';
import { startLive } from './lib/live.js';

await migrate();
const server = createServer(createApp());
const io = startLive(server);
server.listen(config.PORT, () => console.log(`API ready on port ${config.PORT}. Demo mode: ${config.DEMO_MODE ? 'ON' : 'off'}`));

const clean = () => pool.query(`DELETE FROM sessions WHERE expires_at < now(); DELETE FROM otp_codes WHERE created_at < now() - interval '1 day'`).catch(e => console.error('Cleanup failed:', e.code));
const timer = setInterval(clean, 3600_000);
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { clearInterval(timer); io.close(() => pool.end().then(() => process.exit(0))); });
