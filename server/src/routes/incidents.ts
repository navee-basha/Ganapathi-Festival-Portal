import { z } from 'zod';
import { audit, latlng, many, nextNumber, one, point, pool, tx, type Db, type Row } from '../db.js';
import { api, lat, lng, pageOf, paging, text } from '../lib/api.js';
import type { User } from '../lib/auth.js';
import { ApiError, conflict, notFound } from '../lib/errors.js';
import { changed, notify, stationStaff } from '../lib/live.js';
import { getSettings } from '../lib/settings.js';

export const { router, add } = api('/api/incidents');
export const notifications = api('/api/notifications');
const TAG = 'Incidents';
const FIELDS = `n.id, n.incident_no, n.kind, n.severity, n.title, n.description, n.status, n.station_id, n.alert_station_ids, n.updates, n.created_at, n.closed_at, n.dispatched_at, n.dispatched_unit, ${latlng('n.location')}, s.name AS station_name, s.name_kn AS station_name_kn`;
const FROM = 'FROM incidents n JOIN police_stations s ON s.id=n.station_id';
const police = { roles: ['officer', 'senior'] as ['officer', 'senior'], perm: 'manage_incidents' as const };

add('get', '/', { tag: TAG, summary: 'List incidents at your station, and alerts sent to it', ...police, query: z.object({ ...paging, status: z.enum(['open', 'closed']).optional() }) }, async ({ user, query }) => {
  const params: unknown[] = [(await getSettings()).festival_year], where = ['n.festival_year=$1'];
  if (user.role === 'officer') { params.push(user.station_id); where.push(`(n.station_id=$2 OR $2=ANY(n.alert_station_ids))`); }
  if (query.status) { params.push(query.status); where.push(`n.status=$${params.length}`); }
  params.push(query.limit, (query.page - 1) * query.limit);
  return pageOf(await many(pool, `SELECT ${FIELDS}, count(*) OVER() AS total_count ${FROM} WHERE ${where.join(' AND ')} ORDER BY (n.status='open') DESC, n.created_at DESC, n.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params), query);
});
add('post', '/', {
  tag: TAG, summary: 'Record an incident and alert stations live', ...police, status: 201,
  body: z.object({ kind: z.enum(['fire', 'medical', 'crowd', 'electrical', 'law_order', 'traffic', 'other']), severity: z.enum(['low', 'medium', 'high']), title: text(150, 3), description: z.string().trim().max(2000).default(''), lat, lng, station_id: z.number().int().optional(), alert_station_ids: z.array(z.number().int()).max(50).default([]) }),
}, async ({ user, body: b }) => {
  const stationId = user.role === 'officer' ? user.station_id! : b.station_id;
  if (!stationId) throw new ApiError(400, 'VALIDATION', 'Choose a station', { station_id: 'REQUIRED' });
  const all = [...new Set([stationId, ...b.alert_station_ids])];
  const out = await tx(async db => {
    if ((await many(db, 'SELECT id FROM police_stations WHERE active AND id=ANY($1::int[])', [all])).length !== all.length) throw new ApiError(400, 'VALIDATION', 'Unknown station', { station_id: 'INVALID' });
    const year = (await getSettings(db)).festival_year, no = await nextNumber(db, 'INC', year);
    const n = await one(db, `INSERT INTO incidents(incident_no, festival_year, kind, severity, title, description, location, station_id, alert_station_ids, created_by) VALUES ($1,$2,$3,$4,$5,$6,${point(7, 8)},$9,$10,$11) RETURNING id`, [no, year, b.kind, b.severity, b.title, b.description || null, b.lng, b.lat, stationId, b.alert_station_ids, user.id]);
    await audit(db, user.id, 'incident_recorded', 'incident', n!.id, null, { ...b, incident_no: no });
    const people = (await stationStaff(db, all)).filter(p => p !== user.id);
    return { id: n!.id, no, send: await notify(db, people, 'incident_alert', { no, title: b.title, severity: b.severity }, '/police/incidents') };
  });
  out.send(); all.forEach(s => changed('incident', out.id, s));
  return { id: out.id, incident_no: out.no };
});
async function load(db: Db, id: number, user: User): Promise<Row> {
  const n = await one(db, 'SELECT * FROM incidents WHERE id=$1 FOR UPDATE', [id]);
  if (!n || (user.role === 'officer' && n.station_id !== user.station_id && !n.alert_station_ids.includes(user.station_id))) throw notFound();
  return n;
}
add('post', '/:id/updates', { tag: TAG, summary: 'Add an update, or close the incident', ...police, body: z.object({ note: text(1000, 3), close: z.boolean().default(false) }) }, async ({ user, id, body }) => {
  const out = await tx(async db => {
    const n = await load(db, id, user);
    if (n.status === 'closed') throw conflict('INCIDENT_CLOSED');
    // Stations that only received the alert can add updates but not close it.
    if (body.close && user.role === 'officer' && n.station_id !== user.station_id) throw new ApiError(403, 'FORBIDDEN');
    await db.query(`UPDATE incidents SET updates = updates || $2::jsonb, status=$3, closed_at=CASE WHEN $3='closed' THEN now() END WHERE id=$1`, [id, JSON.stringify([{ at: new Date().toISOString(), by: user.name, note: body.note }]), body.close ? 'closed' : 'open']);
    await audit(db, user.id, body.close ? 'closed' : 'incident_updated', 'incident', id, { status: n.status }, body);
    return n;
  });
  [...new Set([out.station_id, ...out.alert_station_ids])].forEach(s => changed('incident', id, s));
});

add('post', '/:id/dispatch', { tag: TAG, summary: 'Send a police unit to the incident', ...police, body: z.object({ unit: text(80, 2) }) }, async ({ user, id, body }) => {
  const n = await tx(async db => {
    const n = await load(db, id, user);
    if (n.status === 'closed') throw conflict('INCIDENT_CLOSED');
    if (user.role === 'officer' && n.station_id !== user.station_id) throw new ApiError(403, 'FORBIDDEN');
    await db.query('UPDATE incidents SET dispatched_at=now(), dispatched_unit=$2 WHERE id=$1', [id, body.unit]);
    await audit(db, user.id, 'unit_sent', 'incident', id, { unit: n.dispatched_unit }, body);
    return n;
  });
  [...new Set([n.station_id, ...n.alert_station_ids])].forEach(s => changed('incident', id, s));
});

const NTAG = 'Notifications';
notifications.add('get', '/', { tag: NTAG, summary: 'Your notifications', roles: 'any', query: z.object(paging) }, async ({ user, query }) => {
  const rows = await many(pool, 'SELECT id, type, params, link, read_at, created_at, count(*) OVER() AS total_count FROM notifications WHERE user_id=$1 ORDER BY id DESC LIMIT $2 OFFSET $3', [user.id, query.limit, (query.page - 1) * query.limit]);
  return { ...pageOf(rows, query), unread: (await one(pool, 'SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND read_at IS NULL', [user.id]))!.n };
});
notifications.add('post', '/read', { tag: NTAG, summary: 'Mark all as read', roles: 'any' }, async ({ user }) => { await pool.query('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL', [user.id]); });
