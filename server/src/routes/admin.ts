import { hash } from '@node-rs/argon2';
import { z } from 'zod';
import { audit, latlng, many, one, point, pool, tx } from '../db.js';
import { api, lat, lng, pageOf, paging, text } from '../lib/api.js';
import { token } from '../lib/auth.js';
import { conflict, notFound } from '../lib/errors.js';
import { endUserSockets } from '../lib/live.js';
import { getSettings, settingsSchema } from '../lib/settings.js';

export const { router, add } = api('/api/admin');
const TAG = 'Administration', roles: ['admin'] = ['admin'];
const uniqueError = (code: string) => (e: any) => { if (e?.code === '23505') throw conflict(code); throw e; };

add('get', '/users', { tag: TAG, summary: 'List people', roles, query: z.object({ ...paging, role: z.enum(['organiser', 'public', 'officer', 'senior', 'admin', 'municipal', 'electricity', 'fire']).optional(), q: z.string().trim().max(80).optional() }) }, async ({ query: q }) => {
  const params: unknown[] = [], where = ['true'];
  if (q.role) { params.push(q.role); where.push(`u.role=$${params.length}`); }
  if (q.q) { params.push(`%${q.q.replace(/[\\%_]/g, '\\$&')}%`); where.push(`(u.name ILIKE $${params.length} OR u.staff_id ILIKE $${params.length})`); }
  params.push(q.limit, (q.page - 1) * q.limit);
  return pageOf(await many(pool, `SELECT u.id, u.role, u.name, u.staff_id, u.station_id, u.active, u.created_at, CASE WHEN u.mobile IS NULL THEN NULL ELSE '******' || right(u.mobile,4) END AS mobile, s.name AS station_name, s.name_kn AS station_name_kn, count(*) OVER() AS total_count FROM users u LEFT JOIN police_stations s ON s.id=u.station_id WHERE ${where.join(' AND ')} ORDER BY (u.role IN ('organiser','public')), u.id LIMIT $${params.length - 1} OFFSET $${params.length}`, params), q);
});
const staff = z.object({ name: text(80, 2), role: z.enum(['officer', 'senior', 'admin', 'municipal', 'electricity', 'fire']), station_id: z.number().int().nullable().default(null) }).refine(b => b.role !== 'officer' || b.station_id, { path: ['station_id'], message: 'REQUIRED' });
add('post', '/users', { tag: TAG, summary: 'Create a staff account. The password is shown once.', roles, status: 201, body: staff.and(z.object({ staff_id: z.string().trim().regex(/^[A-Za-z0-9-]{3,30}$/) })) }, async ({ user, body: b }) => {
  const password = token(12), h = await hash(password);
  return tx(async db => {
    const u = await one(db, 'INSERT INTO users(role, name, staff_id, password_hash, station_id) VALUES ($1,$2,upper($3),$4,$5) RETURNING id, staff_id', [b.role, b.name, b.staff_id, h, b.role === 'officer' ? b.station_id : null]);
    await audit(db, user.id, 'user_created', 'user', u!.id, null, { role: b.role, staff_id: u!.staff_id, station_id: b.station_id });
    return { ...u, password };
  }).catch(uniqueError('STAFF_ID_USED'));
});
add('put', '/users/:id', { tag: TAG, summary: 'Change a staff account', roles, body: staff.and(z.object({ active: z.boolean() })) }, async ({ user, id, body: b }) => {
  await tx(async db => {
    const old = await one(db, `SELECT id, role, name, station_id, active FROM users WHERE id=$1 AND role NOT IN ('organiser','public') FOR UPDATE`, [id]);
    if (!old) throw notFound();
    if (id === user.id && (!b.active || b.role !== 'admin')) throw conflict('OWN_ACCOUNT');
    await db.query('UPDATE users SET name=$2, role=$3, station_id=$4, active=$5 WHERE id=$1', [id, b.name, b.role, b.role === 'officer' ? b.station_id : null, b.active]);
    // New rights apply at the next login.
    if (old.role !== b.role || old.station_id !== b.station_id || !b.active) if (id !== user.id) await db.query('DELETE FROM sessions WHERE user_id=$1', [id]);
    await audit(db, user.id, 'user_edited', 'user', id, old, b);
  });
  if (id !== user.id) endUserSockets(id);
});
add('patch', '/users/:id/active', { tag: TAG, summary: 'Turn an account on or off (organisers too)', roles, body: z.object({ active: z.boolean() }) }, async ({ user, id, body }) => {
  if (id === user.id) throw conflict('OWN_ACCOUNT');
  await tx(async db => {
    if (!await one(db, 'UPDATE users SET active=$2 WHERE id=$1 RETURNING id', [id, body.active])) throw notFound();
    if (!body.active) await db.query('DELETE FROM sessions WHERE user_id=$1', [id]);
    await audit(db, user.id, 'user_edited', 'user', id, { active: !body.active }, body);
  });
  if (!body.active) endUserSockets(id);
});
add('post', '/users/:id/reset-password', { tag: TAG, summary: 'New staff password, shown once', roles }, async ({ user, id }) => {
  const password = token(12), h = await hash(password);
  await tx(async db => {
    if (!await one(db, `UPDATE users SET password_hash=$2 WHERE id=$1 AND role NOT IN ('organiser','public') RETURNING id`, [id, h])) throw notFound();
    await db.query('DELETE FROM sessions WHERE user_id=$1 AND id<>$2', [id, user.session_id]);
    await audit(db, user.id, 'password_reset', 'user', id, null, null);
  });
  if (id !== user.id) endUserSockets(id);
  return { password };
});

const station = z.object({ code: z.string().trim().regex(/^[A-Za-z0-9-]{2,20}$/), name: text(100, 2), name_kn: text(100, 2), phone: z.string().trim().max(20).nullable().default(null), lat, lng, active: z.boolean().default(true) });
add('get', '/stations', { tag: TAG, summary: 'List stations', roles }, async () => ({ items: await many(pool, `SELECT s.id, s.code, s.name, s.name_kn, s.phone, s.active, ${latlng('s.location')}, (SELECT count(*)::int FROM users u WHERE u.station_id=s.id AND u.active) AS officers FROM police_stations s ORDER BY s.id`) }));
add('post', '/stations', { tag: TAG, summary: 'Add a station', roles, status: 201, body: station }, async ({ user, body: b }) => tx(async db => {
  const s = await one(db, `INSERT INTO police_stations(code, name, name_kn, phone, location, active) VALUES (upper($1),$2,$3,$4,${point(5, 6)},$7) RETURNING id`, [b.code, b.name, b.name_kn, b.phone, b.lng, b.lat, b.active]);
  await audit(db, user.id, 'station_created', 'station', s!.id, null, b);
  return s;
}).catch(uniqueError('STATION_CODE_USED')));
add('put', '/stations/:id', { tag: TAG, summary: 'Change a station', roles, body: station }, async ({ user, id, body: b }) => {
  await tx(async db => {
    const old = await one(db, `SELECT code, name, name_kn, phone, active FROM police_stations WHERE id=$1 FOR UPDATE`, [id]);
    if (!old) throw notFound();
    if (old.active && !b.active && await one(db, 'SELECT 1 FROM wards WHERE station_id=$1 UNION SELECT 1 FROM users WHERE station_id=$1 AND active LIMIT 1', [id])) throw conflict('STATION_IN_USE');
    await db.query(`UPDATE police_stations SET code=upper($2), name=$3, name_kn=$4, phone=$5, location=${point(6, 7)}, active=$8 WHERE id=$1`, [id, b.code, b.name, b.name_kn, b.phone, b.lng, b.lat, b.active]);
    await audit(db, user.id, 'station_edited', 'station', id, old, b);
  }).catch(uniqueError('STATION_CODE_USED'));
});

add('get', '/settings', { tag: TAG, summary: 'All settings and officer permissions', roles }, async () => getSettings());
add('put', '/settings', { tag: TAG, summary: 'Change settings and permissions', roles, body: settingsSchema.refine(s => s.density_high_from > s.density_medium_from, { path: ['density_high_from'], message: 'HIGH_ABOVE_MEDIUM' }).refine(s => s.festival_end >= s.festival_start, { path: ['festival_end'], message: 'DATES_OUTSIDE' }) }, async ({ user, body }) => {
  await tx(async db => {
    const old = await getSettings(db);
    for (const [k, v] of Object.entries(body)) await db.query('INSERT INTO settings(key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, JSON.stringify(v)]);
    await audit(db, user.id, 'settings_changed', 'settings', null, old, body);
  });
});
add('get', '/audit', { tag: TAG, summary: 'Record of all actions', roles, query: z.object({ ...paging, entity: z.string().max(40).optional() }) }, async ({ query: q }) =>
  pageOf(await many(pool, `SELECT l.id, l.action, l.entity, l.entity_id, l.old_value, l.new_value, l.created_at, u.name AS by_name, u.role AS by_role, count(*) OVER() AS total_count FROM audit_logs l LEFT JOIN users u ON u.id=l.user_id WHERE ($1::text IS NULL OR l.entity=$1) ORDER BY l.id DESC LIMIT $2 OFFSET $3`, [q.entity ?? null, q.limit, (q.page - 1) * q.limit]), q));
