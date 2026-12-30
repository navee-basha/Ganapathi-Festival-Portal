import { hash } from '@node-rs/argon2';
import { audit, migrate, one, pool } from './db.js';
import { token } from './lib/auth.js';
import { seed } from './seed.js';

const [command, staffId] = process.argv.slice(2);
try {
  await migrate();
  if (command === 'setup') await seed();
  else if (command === 'reset-password') {
    const password = token(9);
    const u = await one(pool, `UPDATE users SET password_hash=$2 WHERE upper(staff_id)=upper($1) AND role NOT IN ('organiser','public') RETURNING id, staff_id`, [staffId ?? '', await hash(password)]);
    if (!u) { console.error('Staff ID not found.'); process.exitCode = 1; }
    else { await pool.query('DELETE FROM sessions WHERE user_id=$1', [u.id]); await audit(pool, null, 'password_reset', 'user', u.id, null, { by: 'command line' }); console.log(`New password for ${u.staff_id}: ${password}`); }
  } else console.log('Database is up to date.');
} finally { await pool.end(); }
