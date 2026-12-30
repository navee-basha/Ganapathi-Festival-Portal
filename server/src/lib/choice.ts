/** Choosing one of several possible roads for a pandal: when police approve it, or later. */
import type pg from 'pg';
import { type Row, audit, latlng, one, path, pool, toWkt } from '../db.js';
import type { User } from './auth.js';
import { ApiError, conflict, notFound } from './errors.js';
import { notify, stationStaff } from './live.js';
import { type Option, routeOptions } from './routing.js';

type Line = [number, number][];
export const VALID = `a.status='approved' AND EXISTS(SELECT 1 FROM permits p WHERE p.application_id=a.id AND p.cancelled_at IS NULL)`;
export const CHOICE = `a.id AS application_id, a.application_no, a.pandal_name, a.address, a.ward_no, a.station_id, a.organiser_id, a.immersion_at, ${latlng('a.location', 'pandal_location')}, i.name AS immersion_name, i.name_kn AS immersion_name_kn, ${latlng('i.location', 'immersion_location')},
  s.name AS station_name, s.name_kn AS station_name_kn, r.id AS route_id, r.status AS route_status, r.progress, r.start_at`;
export const CHOICE_FROM = `FROM applications a JOIN immersion_points i ON i.id=a.immersion_point_id JOIN police_stations s ON s.id=a.station_id LEFT JOIN procession_routes r ON r.application_id=a.id`;
export const sameLine = (a: Line | null, b: Line) => a?.length === b.length && a.every((p, i) => Math.abs(p[0] - b[i][0]) < 1e-5 && Math.abs(p[1] - b[i][1]) < 1e-5);

/** Possible roads for an approved pandal, or for one that waits for the decision. Can take some seconds, so never call it inside a transaction. */
export async function pandalOptions(id: number, user: User): Promise<{ a: Row; options: Option[] }> {
  const a = await one(pool, `SELECT ${CHOICE}, ${path('r.path', 'current_path')}, (${VALID}) AS valid, a.status AS application_status ${CHOICE_FROM} WHERE a.id=$1 AND a.status<>'draft'`, [id]);
  if (!a || (user.role === 'officer' && a.station_id !== user.station_id)) throw notFound();
  if (!a.valid && a.application_status !== 'pending') throw conflict('PANDAL_NOT_APPROVED');
  const options = await routeOptions([a.pandal_location.lat, a.pandal_location.lng], [a.immersion_location.lat, a.immersion_location.lng]);
  return { a, options };
}
/** The line comes from the server's own list, never from the browser. */
export function pickOption(options: Option[], key: string) {
  const option = options.find(o => o.key === key);
  if (!option) throw conflict('ROUTE_OPTIONS_CHANGED');
  return option;
}
/** Saves the road as the approved route. The pandal must be approved, also when that happened just now in the same transaction. */
export async function saveChoice(db: pg.PoolClient, user: User, id: number, option: Option, count: number, body: { start_at: string; note: string }) {
  const a = (await one(db, `SELECT a.*, (${VALID}) AS valid FROM applications a WHERE a.id=$1 FOR UPDATE`, [id]))!;
  if (!a.valid) throw conflict('PANDAL_NOT_APPROVED');
  const old = await one(db, `SELECT r.id, r.status, r.progress, r.start_at, r.remarks, ${path('r.path')} FROM procession_routes r WHERE r.application_id=$1 FOR UPDATE`, [id]);
  if (old && old.progress !== 'not_started') throw conflict('ROUTE_STARTED');
  const start = new Date(body.start_at).getTime(), end = new Date(a.immersion_at).getTime();
  if (start >= end || end - start > 24 * 3600_000) throw new ApiError(400, 'ROUTE_TIMES');
  // The same choice sent again: nothing changes and nobody is told twice.
  if (old?.status === 'approved' && sameLine(old.path, option.path) && new Date(old.start_at).getTime() === start && (!body.note || body.note === old.remarks)) return { id: old.id as number, sends: [], station: null };
  const r = (await one(db, `INSERT INTO procession_routes(application_id, festival_year, station_id, status, path, start_at, remarks, decided_at, decided_by) VALUES ($1,$2,$3,'approved',$4::geography,$5,$6,now(),$7)
    ON CONFLICT (application_id) DO UPDATE SET status='approved', path=EXCLUDED.path, start_at=EXCLUDED.start_at, station_id=EXCLUDED.station_id, remarks=EXCLUDED.remarks, decided_at=now(), decided_by=EXCLUDED.decided_by, alternative_path=NULL, alternative_note=NULL RETURNING id`,
    [id, a.festival_year, a.station_id, toWkt(option.path), body.start_at, body.note || null, user.id]))!;
  // Stops that are away from the new road, or before the new start, no longer make sense.
  await db.query('DELETE FROM route_stops t USING procession_routes r WHERE r.id=$1 AND t.route_id=r.id AND (t.arrive_at<=r.start_at OR NOT ST_DWithin(t.location, r.path, 150))', [r.id]);
  await audit(db, user.id, 'route_chosen', 'route', r.id, old && { status: old.status, path: old.path, start_at: old.start_at }, { path: option.path, start_at: body.start_at, options: count, remarks: body.note || null });
  const about = { no: a.application_no, pandal: a.pandal_name }, sends = [await notify(db, [a.organiser_id], 'route_chosen', about, `/organiser/route?application=${id}`)];
  if (user.role === 'admin') sends.push(await notify(db, await stationStaff(db, [a.station_id]), 'route_chosen', about, `/police/routes/${r.id}`));
  return { id: r.id as number, sends, station: a.station_id };
}
