import { z } from 'zod';
import { audit, latlng, many, one, path, point, pool, toWkt, tx, type Row } from '../db.js';
import { api, lat, line, lng, pageOf, paging, text } from '../lib/api.js';
import type { User } from '../lib/auth.js';
import { ApiError, conflict, notFound } from '../lib/errors.js';
import { tellImmersion } from '../lib/immersion.js';
import { changed, notify, stationStaff } from '../lib/live.js';
import { detour } from '../lib/detour.js';
import { CHOICE, CHOICE_FROM, VALID, pandalOptions, pickOption, sameLine, saveChoice } from '../lib/choice.js';
import { bookSlot, canSee, loadApplication, slotsFor, isApplicant } from '../lib/scope.js';
import { getSettings } from '../lib/settings.js';

export const { router, add } = api('/api/routes');
export const immersion = api('/api/immersion-points');
const TAG = 'Procession routes';
const roles = ['organiser', 'public', 'officer', 'senior'] as const;
const FIELDS = `r.id, r.application_id, r.status, r.start_at, r.remarks, r.alternative_note, r.submitted_at, r.decided_at, r.progress, r.progress_note, r.progress_at, ${latlng('r.progress_location', 'progress_location')},
  ${path('r.path')}, ${path('r.alternative_path', 'alternative_path')}, ST_Length(r.path)::int AS length_m,
  CASE r.progress WHEN 'completed' THEN 100 WHEN 'not_started' THEN 0 ELSE round((100*ST_LineLocatePoint(r.path::geometry, r.progress_location::geometry))::numeric)::int END AS progress_pct,
  (SELECT count(*)::int FROM road_restrictions z WHERE z.active AND ST_Intersects(z.area, r.path)) AS conflict_count, a.application_no, a.pandal_name, a.status AS application_status, a.immersion_at, a.immersion_point_id, ${latlng('a.location', 'pandal_location')},
  i.name AS immersion_name, i.name_kn AS immersion_name_kn, ${latlng('i.location', 'immersion_location')}, s.name AS station_name, s.name_kn AS station_name_kn`;
const FROM = `FROM procession_routes r JOIN applications a ON a.id=r.application_id JOIN police_stations s ON s.id=r.station_id LEFT JOIN immersion_points i ON i.id=a.immersion_point_id`;

function scope(user: User, params: unknown[]) {
  if (user.role === 'senior') return `r.status<>'draft'`;
  params.push(user.role === 'officer' ? user.station_id : user.id);
  return user.role === 'officer' ? `r.status<>'draft' AND r.station_id=$${params.length}` : `a.organiser_id=$${params.length}`;
}
/** Active restrictions that the line crosses, and a way around all active ones. */
async function conflictsOf(db: Parameters<typeof one>[0], id: number, line: [number, number][]) {
  const active = await many(db, `SELECT z.id, z.name, z.name_kn, z.reason, ${path('z.area', 'area')}, ST_Intersects(z.area, r.path) AS hit FROM road_restrictions z, procession_routes r WHERE r.id=$1 AND z.active ORDER BY z.id`, [id]);
  const conflicts = active.filter(z => z.hit).map(({ hit, ...z }) => z);
  // Areas that hold the start or the end cannot be avoided. Then there is no suggestion.
  return { conflicts, suggested_path: conflicts.length ? detour(line, active.map(z => z.area.slice(0, -1))) : null };
}
async function load(db: Parameters<typeof one>[0], id: number, user: User, lock = false): Promise<Row> {
  const r = await one(db, `SELECT r.*, a.organiser_id, a.pandal_name, a.application_no, a.status AS application_status, EXISTS(SELECT 1 FROM permits p WHERE p.application_id=a.id AND p.cancelled_at IS NULL) AS has_permit FROM procession_routes r JOIN applications a ON a.id=r.application_id WHERE r.id=$1 ${lock ? 'FOR UPDATE OF r' : ''}`, [id]);
  if (!r || !canSee(user, r as any)) throw notFound();
  return r;
}

add('get', '/', { tag: TAG, summary: 'List routes', roles: [...roles], query: z.object({ ...paging, status: z.enum(['draft', 'pending', 'changes_needed', 'approved']).optional() }) }, async ({ user, query }) => {
  const params: unknown[] = [];
  const where = [scope(user, params)];
  params.push((await getSettings()).festival_year); where.push(`r.festival_year=$${params.length}`);
  if (query.status) { params.push(query.status); where.push(`r.status=$${params.length}`); }
  params.push(query.limit, (query.page - 1) * query.limit);
  return pageOf(await many(pool, `SELECT ${FIELDS}, count(*) OVER() AS total_count ${FROM} WHERE ${where.join(' AND ')} ORDER BY (r.status='pending') DESC, r.updated_at DESC, r.id LIMIT $${params.length - 1} OFFSET $${params.length}`, params), query);
});
// Police or admin choose one of several possible roads. Police see them before they approve the pandal; saving needs the approval.
const choosers = ['officer', 'senior', 'admin'] as const;
add('get', '/choices', { tag: TAG, summary: 'Police and admin: approved pandals, those without an approved route first', roles: [...choosers], perm: 'review_routes', query: z.object({ ...paging }) }, async ({ user, query }) => {
  const list = await many(pool, `SELECT ${CHOICE}, count(*) OVER() AS total_count ${CHOICE_FROM} WHERE ${VALID} AND a.location IS NOT NULL AND a.festival_year=$1 AND ($2::int IS NULL OR a.station_id=$2) ORDER BY (r.status='approved') IS TRUE, a.immersion_at, a.id LIMIT $3 OFFSET $4`,
    [(await getSettings()).festival_year, user.role === 'officer' ? user.station_id : null, query.limit, (query.page - 1) * query.limit]);
  return pageOf(list, query);
});
add('get', '/choices/:id', { tag: TAG, summary: 'Police and admin: possible roads from the pandal to its immersion place', roles: [...choosers], perm: 'review_routes' }, async ({ user, id }) => {
  const { a: { valid, organiser_id, ...a }, options } = await pandalOptions(id, user);
  const list = await Promise.all(options.map(async o => {
    const wkt = toWkt(o.path), [conflicts, busy] = await Promise.all([
      many(pool, `SELECT z.id, z.name, z.name_kn, z.reason, ${path('z.area', 'area')} FROM road_restrictions z WHERE z.active AND ST_Intersects(z.area, $1::geography) ORDER BY z.id`, [wkt]),
      many(pool, `SELECT p.id, p.name, p.name_kn, ${latlng('p.location')} FROM important_places p WHERE p.kind='busy_point' AND ST_DWithin(p.location, $1::geography, 150) ORDER BY p.id`, [wkt]),
    ]);
    return { ...o, conflicts, busy_points: busy, chosen: a.route_status === 'approved' && sameLine(a.current_path, o.path) };
  }));
  return { ...a, valid_now: valid, options: list };
});
add('post', '/choices/:id', { tag: TAG, summary: 'Police and admin: choose one of the possible roads', roles: [...choosers], perm: 'review_routes', body: z.object({ key: text(40), start_at: z.iso.datetime({ offset: true }), note: z.string().trim().max(1000).default('') }) }, async ({ user, id, body }) => {
  const { options } = await pandalOptions(id, user), option = pickOption(options, body.key);
  const out = await tx(db => saveChoice(db, user, id, option, options.length, body));
  out.sends.forEach(s => s()); if (out.sends.length) changed('route', out.id, out.station);
  return { route_id: out.id };
});
add('get', '/:id', { tag: TAG, summary: 'Route with stops and busy points close to it', roles: [...roles] }, async ({ user, id }) => {
  await load(pool, id, user);
  const [r, stops, busy] = await Promise.all([
    one(pool, `SELECT ${FIELDS} ${FROM} WHERE r.id=$1`, [id]),
    many(pool, `SELECT id, seq, name, arrive_at, halt_minutes, ${latlng('location')} FROM route_stops WHERE route_id=$1 ORDER BY seq`, [id]),
    many(pool, `SELECT p.id, p.name, p.name_kn, ${latlng('p.location')} FROM important_places p JOIN procession_routes r ON ST_DWithin(p.location, r.path, 150) WHERE r.id=$1 AND p.kind='busy_point'`, [id]),
  ]);
  return { ...r, stops, busy_points: busy, ...await conflictsOf(pool, id, r!.path) };
});

add('put', '/for-application/:id', {
  tag: TAG, summary: 'Organiser: draw and save a route', roles: ['organiser', 'public'],
  body: z.object({
    path: line, start_at: z.iso.datetime({ offset: true }),
    stops: z.array(z.object({ name: text(100, 2), lat, lng, arrive_at: z.iso.datetime({ offset: true }), halt_minutes: z.number().int().min(0).max(120).default(0) })).max(15),
    immersion: z.object({ point_id: z.number().int(), at: z.iso.datetime({ offset: true }) }).optional(),
  }),
}, async ({ user, id, body }) => {
  const settings = await getSettings();
  const out = await tx(async db => {
    const a = await loadApplication(db, id, user, true);
    if (a.status !== 'approved' || !await one(db, 'SELECT 1 FROM permits WHERE application_id=$1 AND cancelled_at IS NULL', [id])) throw conflict('PANDAL_NOT_APPROVED');
    if (a.station_id == null || !a.location) throw conflict('NOT_EDITABLE');
    const old = await one(db, 'SELECT * FROM procession_routes WHERE application_id=$1 FOR UPDATE', [id]);
    if (old && !['draft', 'changes_needed'].includes(old.status)) throw conflict('NOT_EDITABLE');
    if (body.immersion) await bookSlot(db, a, body.immersion.point_id, body.immersion.at, settings);
    const now = await one(db, 'SELECT immersion_at, immersion_point_id FROM applications WHERE id=$1', [id]);
    if (!now!.immersion_at) throw new ApiError(400, 'SLOT_INVALID');
    const times = [body.start_at, ...body.stops.map(s => s.arrive_at), now!.immersion_at].map(t => new Date(t).getTime());
    if (times.some((t, i) => i > 0 && t <= times[i - 1])) throw new ApiError(400, 'ROUTE_TIMES');
    const wkt = toWkt(body.path);
    const near = await one(db, `SELECT ST_DWithin(ST_StartPoint($2::geography::geometry)::geography, a.location, 300) AS s, ST_DWithin(ST_EndPoint($2::geography::geometry)::geography, i.location, 300) AS e FROM applications a JOIN immersion_points i ON i.id=a.immersion_point_id WHERE a.id=$1`, [id, wkt]);
    if (!near!.s || !near!.e) throw new ApiError(400, 'ROUTE_ENDS');
    const r = await one(db, `INSERT INTO procession_routes(application_id, festival_year, station_id, path, start_at) VALUES ($1,$2,$3,$4::geography,$5)
      ON CONFLICT (application_id) DO UPDATE SET path=EXCLUDED.path, start_at=EXCLUDED.start_at, station_id=EXCLUDED.station_id RETURNING id, status`, [id, a.festival_year, a.station_id, wkt, body.start_at]);
    await db.query('DELETE FROM route_stops WHERE route_id=$1', [r!.id]);
    for (const [i, s] of body.stops.entries())
      await db.query(`INSERT INTO route_stops(route_id, seq, name, location, arrive_at, halt_minutes) VALUES ($1,$2,$3,${point(4, 5)},$6,$7)`, [r!.id, i + 1, s.name, s.lng, s.lat, s.arrive_at, s.halt_minutes]);
    await audit(db, user.id, 'route_saved', 'route', r!.id, null, { path: body.path, start_at: body.start_at, stops: body.stops.length });
    return { r, station: a.station_id, told: body.immersion && a.immersion_at ? await tellImmersion(db, user, a) : null };
  });
  if (out.told) { out.told.send(); changed('application', id, out.station); }
  return out.r;
});
add('post', '/:id/submit', { tag: TAG, summary: 'Organiser: send the route for review', roles: ['organiser', 'public'] }, async ({ user, id }) => {
  const out = await tx(async db => {
    const r = await load(db, id, user, true);
    if (!['draft', 'changes_needed'].includes(r.status)) throw conflict('NOT_EDITABLE');
    if (r.application_status !== 'approved' || !r.has_permit) throw conflict('PANDAL_NOT_APPROVED');
    await db.query(`UPDATE procession_routes SET status='pending', submitted_at=now() WHERE id=$1`, [id]);
    await audit(db, user.id, 'submitted', 'route', id, { status: r.status }, { status: 'pending' });
    return { r, send: await notify(db, await stationStaff(db, [r.station_id]), 'route_submitted', { no: r.application_no, pandal: r.pandal_name }, `/police/routes/${id}`) };
  });
  out.send(); changed('route', id, out.r.station_id);
  return { status: 'pending' };
});
add('post', '/:id/decision', {
  tag: TAG, summary: 'Police: approve a route or ask for changes', roles: ['officer', 'senior'], perm: 'review_routes',
  body: z.object({ decision: z.enum(['approve', 'request_changes']), remarks: z.string().trim().max(1000).default('') }).refine(b => b.decision === 'approve' || b.remarks.length >= 3, { path: ['remarks'], message: 'REMARKS_REQUIRED' }),
}, async ({ user, id, body }) => {
  const status = body.decision === 'approve' ? 'approved' : 'changes_needed';
  const out = await tx(async db => {
    const r = await load(db, id, user, true);
    if (r.status !== 'pending') throw conflict('NOT_PENDING');
    if (status === 'approved' && !(r.application_status === 'approved' && r.has_permit)) throw conflict('PANDAL_NOT_APPROVED');
    await db.query('UPDATE procession_routes SET status=$2, remarks=$3, decided_at=now(), decided_by=$4 WHERE id=$1', [id, status, body.remarks || null, user.id]);
    await audit(db, user.id, status, 'route', id, { status: r.status, remarks: r.remarks }, { status, remarks: body.remarks || null });
    return { r, send: await notify(db, [r.organiser_id], `route_${status}`, { no: r.application_no, pandal: r.pandal_name }, `/organiser/route?application=${r.application_id}`) };
  });
  out.send(); changed('route', id, out.r.station_id);
  return { status };
});
add('put', '/:id/alternative', { tag: TAG, summary: 'Police: draw an alternative route', roles: ['officer', 'senior'], perm: 'review_routes', body: z.object({ path: line, note: text(500, 3) }) }, async ({ user, id, body }) => {
  const out = await tx(async db => {
    const r = await load(db, id, user, true);
    await db.query('UPDATE procession_routes SET alternative_path=$2::geography, alternative_note=$3 WHERE id=$1', [id, toWkt(body.path), body.note]);
    await audit(db, user.id, 'alternative_route', 'route', id, r.alternative_note && { note: r.alternative_note }, { note: body.note, path: body.path });
    return { r, send: await notify(db, [r.organiser_id], 'route_alternative', { no: r.application_no, pandal: r.pandal_name }, `/organiser/route?application=${r.application_id}`) };
  });
  out.send(); changed('route', id, out.r.station_id);
});
add('post', '/:id/detour', {
  tag: TAG, summary: 'Use the suggested way around closed roads, or the alternative route from police', roles: [...roles], perm: 'review_routes', body: z.object({ use: z.enum(['suggested', 'alternative']) }),
}, async ({ user, id, body }) => {
  const out = await tx(async db => {
    const r = await load(db, id, user, true);
    if (!(isApplicant(user) ? ['draft', 'changes_needed'] : ['pending', 'approved']).includes(r.status) || r.progress === 'completed') throw conflict('NOT_EDITABLE');
    const now = (await one(db, `SELECT ${path('r.path')}, ${path('r.alternative_path', 'alternative_path')} FROM procession_routes r WHERE r.id=$1`, [id]))!;
    const next: [number, number][] | null = body.use === 'alternative' ? now.alternative_path : (await conflictsOf(db, id, now.path)).suggested_path;
    if (!next) throw conflict('NO_DETOUR');
    await db.query(`UPDATE procession_routes SET path=$2::geography${body.use === 'alternative' ? ', alternative_path=NULL, alternative_note=NULL' : ''} WHERE id=$1`, [id, toWkt(next)]);
    await audit(db, user.id, 'route_detour', 'route', id, { path: now.path }, { use: body.use, path: next });
    return { r, send: isApplicant(user) ? () => {} : await notify(db, [r.organiser_id], 'route_detour', { pandal: r.pandal_name }, `/organiser/route?application=${r.application_id}`) };
  });
  out.send(); changed('route', id, out.r.station_id);
});
add('post', '/:id/progress', { tag: TAG, summary: 'Police: update a moving procession', roles: ['officer', 'senior'], perm: 'review_routes', body: z.object({ progress: z.enum(['not_started', 'moving', 'halted', 'completed']), lat: lat.optional(), lng: lng.optional(), note: z.string().trim().max(300).default('') }) }, async ({ user, id, body }) => {
  const r = await tx(async db => {
    const r = await load(db, id, user, true);
    if (r.status !== 'approved') throw conflict('ROUTE_NOT_APPROVED');
    await db.query('UPDATE procession_routes SET progress=$2, progress_note=$3, progress_at=now() WHERE id=$1', [id, body.progress, body.note || null]);
    if (body.lat !== undefined && body.lng !== undefined) await db.query(`UPDATE procession_routes SET progress_location=${point(2, 3)} WHERE id=$1`, [id, body.lng, body.lat]);
    await audit(db, user.id, 'procession_update', 'route', id, { progress: r.progress }, body);
    return r;
  });
  changed('route', id, r.station_id);
});

// Immersion points
const ITAG = 'Immersion points';
const PF = `id, name, name_kn, capacity_per_slot, slot_minutes, to_char(open_time,'HH24:MI') AS open_time, to_char(close_time,'HH24:MI') AS close_time, active, ${latlng('location')}`;
immersion.add('get', '/', { tag: ITAG, summary: 'List immersion points', query: z.object({ all: z.enum(['true']).optional() }) }, async ({ query }) => ({ items: await many(pool, `SELECT ${PF} FROM immersion_points ${query.all ? '' : 'WHERE active'} ORDER BY id`) }));
immersion.add('get', '/load', { tag: ITAG, summary: 'Police: bookings of every immersion point for one day', roles: ['officer', 'senior'], query: z.object({ date: z.iso.date() }) }, async ({ user, query }) => {
  const [list, booked] = await Promise.all([
    many(pool, `SELECT ${PF} FROM immersion_points ORDER BY active DESC, id`),
    // Officers see totals for the whole place, and names only for their own station.
    many(pool, `SELECT a.id, a.application_no, a.pandal_name, a.status, a.immersion_point_id, a.immersion_at FROM applications a WHERE a.status IN ('pending','changes_needed','approved') AND (a.immersion_at AT TIME ZONE 'Asia/Kolkata')::date=$1::date AND ($2::int IS NULL OR a.station_id=$2) AND NOT EXISTS (SELECT 1 FROM permits p WHERE p.application_id=a.id AND p.cancelled_at IS NOT NULL) ORDER BY a.immersion_at, a.id`, [query.date, user.role === 'officer' ? user.station_id : null]),
  ]);
  const items = await Promise.all(list.map(async p => {
    const slots = p.active ? await slotsFor(pool, p.id, query.date) : [], sum = (k: string) => slots.reduce((n, s) => n + s[k], 0), used = sum('booked'), capacity = sum('capacity');
    return { ...p, slots, booked: used, capacity, state: !p.active ? 'closed' : slots.some(s => s.booked >= s.capacity) || used > capacity * 0.75 ? 'busy' : 'open', pandals: booked.filter(a => a.immersion_point_id === p.id) };
  }));
  return { date: query.date, items };
});
immersion.add('get', '/:id/slots', { tag: ITAG, summary: 'Free places for each time on a date', query: z.object({ date: z.iso.date() }) }, async ({ id, query }) => ({ items: await slotsFor(pool, id, query.date) }));
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const shape = z.object({ name: text(100, 2), name_kn: text(100, 2), lat, lng, capacity_per_slot: z.number().int().min(1).max(500), slot_minutes: z.number().int().min(15).max(240), open_time: time, close_time: time, active: z.boolean().default(true) })
  .refine(b => b.close_time > b.open_time, { path: ['close_time'], message: 'CLOSE_BEFORE_OPEN' });
immersion.add('post', '/', { tag: ITAG, summary: 'Senior officer: add an immersion point', roles: ['senior'], body: shape, status: 201 }, async ({ user, body: b }) => tx(async db => {
  const r = await one(db, `INSERT INTO immersion_points(name, name_kn, location, capacity_per_slot, slot_minutes, open_time, close_time, active) VALUES ($1,$2,${point(3, 4)},$5,$6,$7,$8,$9) RETURNING id`, [b.name, b.name_kn, b.lng, b.lat, b.capacity_per_slot, b.slot_minutes, b.open_time, b.close_time, b.active]);
  await audit(db, user.id, 'created', 'immersion_point', r!.id, null, b);
  return r;
}));
immersion.add('put', '/:id', { tag: ITAG, summary: 'Senior officer: change an immersion point', roles: ['senior'], body: shape }, async ({ user, id, body: b }) => tx(async db => {
  const old = await one(db, `SELECT ${PF} FROM immersion_points WHERE id=$1 FOR UPDATE`, [id]);
  if (!old) throw notFound();
  const booked = await one(db, `SELECT max(n)::int AS n FROM (SELECT count(*) AS n FROM applications a WHERE immersion_point_id=$1 AND status IN ('pending','changes_needed','approved') AND NOT EXISTS (SELECT 1 FROM permits p WHERE p.application_id=a.id AND p.cancelled_at IS NOT NULL) GROUP BY immersion_at) x`, [id]);
  const timesChanged = b.slot_minutes !== old.slot_minutes || b.open_time !== old.open_time || b.close_time !== old.close_time;
  if ((booked!.n ?? 0) > b.capacity_per_slot || (booked!.n && (timesChanged || !b.active))) throw conflict('POINT_HAS_BOOKINGS');
  await db.query(`UPDATE immersion_points SET name=$2, name_kn=$3, location=${point(4, 5)}, capacity_per_slot=$6, slot_minutes=$7, open_time=$8, close_time=$9, active=$10 WHERE id=$1`, [id, b.name, b.name_kn, b.lng, b.lat, b.capacity_per_slot, b.slot_minutes, b.open_time, b.close_time, b.active]);
  await audit(db, user.id, 'edited', 'immersion_point', id, old, b);
  return { ok: true };
}));
