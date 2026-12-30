/** Changing the immersion after the application was sent. Police are always told. */
import type pg from 'pg';
import { type Row, audit, one } from '../db.js';
import type { User } from './auth.js';
import { ApiError, conflict } from './errors.js';
import { notify, stationStaff } from './live.js';
import { bookSlot } from './scope.js';
import type { Settings } from './settings.js';

/** Call after the new time is booked, with the application as it was before. Gives null when nothing changed. */
export async function tellImmersion(db: pg.PoolClient, user: User, before: Row) {
  const n = (await one(db, `SELECT a.immersion_point_id, a.immersion_at, i.name AS place, to_char(a.immersion_at AT TIME ZONE 'Asia/Kolkata','DD-MM-YYYY HH24:MI') AS new_at, to_char($2::timestamptz AT TIME ZONE 'Asia/Kolkata','DD-MM-YYYY HH24:MI') AS old_at
    FROM applications a JOIN immersion_points i ON i.id=a.immersion_point_id WHERE a.id=$1`, [before.id, before.immersion_at]))!;
  const moved = new Date(n.immersion_at).getTime() - new Date(before.immersion_at).getTime(), otherPlace = n.immersion_point_id !== before.immersion_point_id;
  if (!moved && !otherPlace) return null;
  await audit(db, user.id, 'immersion_changed', 'application', before.id, { immersion: { point_id: before.immersion_point_id, at: before.immersion_at } }, { immersion: { point_id: n.immersion_point_id, at: n.immersion_at } });
  const send = await notify(db, await stationStaff(db, [before.station_id]), 'immersion_changed', { no: before.application_no, pandal: before.pandal_name, old: n.old_at, new: n.new_at, place: n.place }, `/police/applications/${before.id}`);
  return { send, moved, otherPlace };
}

/** The organiser changes the date, time or place. A route keeps its distance in time from the immersion, and police confirm it again. */
export async function moveImmersion(db: pg.PoolClient, user: User, a: Row, to: { point_id: number; at: string }, s: Settings) {
  if (!['pending', 'approved'].includes(a.status) || await one(db, 'SELECT 1 FROM permits WHERE application_id=$1 AND cancelled_at IS NOT NULL', [a.id])) throw conflict('NOT_EDITABLE');
  if (new Date(a.immersion_at).getTime() <= Date.now()) throw conflict('IMMERSION_PAST');
  if (new Date(to.at).getTime() <= Date.now()) throw new ApiError(400, 'SLOT_INVALID');
  const r = await one(db, 'SELECT id, status, progress FROM procession_routes WHERE application_id=$1 FOR UPDATE', [a.id]);
  if (r && r.progress !== 'not_started') throw conflict('ROUTE_STARTED');
  await bookSlot(db, a, to.point_id, to.at, s);
  const told = await tellImmersion(db, user, a);
  if (!told) return null;
  let route: number | null = null;
  if (r) {
    route = r.id;
    // The old line does not lead to a new place, so it becomes a draft. Otherwise police only confirm the new time.
    const status = ['draft', 'changes_needed'].includes(r.status) ? r.status : told.otherPlace ? 'draft' : 'pending';
    await db.query(`UPDATE procession_routes SET status=$2, start_at=start_at + make_interval(secs => $3), submitted_at=CASE WHEN $2='pending' THEN now() ELSE submitted_at END,
      alternative_path=CASE WHEN $4 THEN NULL ELSE alternative_path END, alternative_note=CASE WHEN $4 THEN NULL ELSE alternative_note END WHERE id=$1`, [r.id, status, told.moved / 1000, told.otherPlace]);
    await db.query('UPDATE route_stops SET arrive_at=arrive_at + make_interval(secs => $2) WHERE route_id=$1', [r.id, told.moved / 1000]);
    if (status !== r.status) await audit(db, user.id, 'immersion_changed', 'route', r.id, { status: r.status }, { status });
  }
  return { send: told.send, route };
}
