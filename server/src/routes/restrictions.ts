import { z } from 'zod';
import { audit, many, one, path, pool, tx, type Db, type Row } from '../db.js';
import { api, text } from '../lib/api.js';
import { ApiError, notFound } from '../lib/errors.js';
import { changed, notify, stationStaff } from '../lib/live.js';
import { getSettings } from '../lib/settings.js';

export const { router, add } = api('/api/restrictions');
const TAG = 'Road restrictions';
const FIELDS = `z.id, z.name, z.name_kn, z.reason, z.active, z.updated_at, ${path('z.area', 'area')}`;
const CROSSING = `r.festival_year=$1 AND r.status IN ('pending','approved') AND r.progress<>'completed' AND ST_Intersects(r.path, z.area)`;

add('get', '/', { tag: TAG, summary: 'Closed or limited roads, and how many coming processions cross them', roles: ['organiser', 'public', 'officer', 'senior'] }, async () => ({
  items: await many(pool, `SELECT ${FIELDS}, (SELECT count(*)::int FROM procession_routes r WHERE ${CROSSING}) AS routes FROM road_restrictions z ORDER BY z.active DESC, z.id`, [(await getSettings()).festival_year]),
}));

/** Tells the organiser and the station of every coming procession that crosses this area. */
async function warn(db: Db, id: number, name: string) {
  const hit: Row[] = await many(db, `SELECT r.id, r.station_id, r.application_id, a.organiser_id, a.pandal_name FROM procession_routes r JOIN applications a ON a.id=r.application_id JOIN road_restrictions z ON z.id=$2 WHERE ${CROSSING}`, [(await getSettings(db)).festival_year, id]);
  const sends = [];
  for (const r of hit) {
    sends.push(await notify(db, [r.organiser_id], 'route_blocked', { pandal: r.pandal_name, area: name }, `/organiser/route?application=${r.application_id}`));
    sends.push(await notify(db, await stationStaff(db, [r.station_id]), 'route_blocked', { pandal: r.pandal_name, area: name }, `/police/routes/${r.id}`));
  }
  return { sends, routes: hit.length };
}
const tellAll = async () => { for (const s of await many(pool, 'SELECT id FROM police_stations')) changed('route', 0, s.id); };

add('post', '/', {
  tag: TAG, summary: 'Senior officer: mark a closed or limited road', roles: ['senior'], status: 201,
  body: z.object({ name: text(100, 2), name_kn: z.string().trim().max(100).default(''), reason: text(300, 3), area: z.array(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])).min(3).max(50) }),
}, async ({ user, body: b }) => {
  const out = await tx(async db => {
    const wkt = `POLYGON((${[...b.area, b.area[0]].map(([lat, lng]) => `${lng} ${lat}`).join(',')}))`;
    if (!(await one(db, 'SELECT ST_IsValid(g) AND ST_Area(g::geography) BETWEEN 1 AND 25000000 AS ok FROM (SELECT ST_GeomFromText($1,4326) AS g) x', [wkt]))!.ok) throw new ApiError(400, 'AREA_INVALID');
    const r = await one(db, 'INSERT INTO road_restrictions(name, name_kn, reason, area, created_by) VALUES ($1,$2,$3,ST_GeomFromText($4,4326)::geography,$5) RETURNING id', [b.name, b.name_kn || null, b.reason, wkt, user.id]);
    await audit(db, user.id, 'restriction_created', 'restriction', r!.id, null, b);
    return { id: r!.id as number, ...await warn(db, r!.id, b.name) };
  });
  out.sends.forEach(f => f()); await tellAll();
  return { id: out.id, routes: out.routes };
});
add('patch', '/:id', { tag: TAG, summary: 'Police: turn a restriction on or off. Every route is checked again.', roles: ['officer', 'senior'], perm: 'review_routes', body: z.object({ active: z.boolean() }) }, async ({ user, id, body }) => {
  const out = await tx(async db => {
    const old = await one(db, 'SELECT name, active FROM road_restrictions WHERE id=$1 FOR UPDATE', [id]);
    if (!old) throw notFound();
    if (old.active === body.active) return { sends: [], routes: 0 };
    await db.query('UPDATE road_restrictions SET active=$2 WHERE id=$1', [id, body.active]);
    await audit(db, user.id, 'restriction_changed', 'restriction', id, { active: old.active }, body);
    return body.active ? warn(db, id, old.name) : { sends: [], routes: 0 };
  });
  out.sends.forEach(f => f()); await tellAll();
  return { active: body.active, routes: out.routes };
});
