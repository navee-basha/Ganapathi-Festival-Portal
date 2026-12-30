import type pg from 'pg';
import { type Db, type Row, audit, many, one } from '../db.js';
import type { User } from './auth.js';
import { ApiError, conflict, notFound } from './errors.js';
import type { Settings } from './settings.js';

/** Organisers and people from the public can both apply for a pandal. Each sees only their own records. */
export const isApplicant = (user: User) => user.role === 'organiser' || user.role === 'public';

/** May this person see a record with this station and organiser? Hidden records answer 404 so IDs cannot be guessed. */
export function canSee(user: User, r: { station_id: number | null; organiser_id?: number; status?: string }) {
  if (isApplicant(user)) return r.organiser_id === user.id;
  if (r.status === 'draft') return false;
  return user.role === 'senior' || (user.role === 'officer' && r.station_id === user.station_id);
}
export async function loadApplication(db: Db, id: number, user: User, lock = false): Promise<Row> {
  const a = await one(db, `SELECT * FROM applications WHERE id=$1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
  if (!a || !canSee(user, a as any)) throw notFound();
  return a;
}
/** WHERE clause for lists. Adds its values to params. */
export function scopeSql(user: User, params: unknown[], alias = 'a') {
  if (user.role === 'senior') return `${alias}.status <> 'draft'`;
  params.push(user.role === 'officer' ? user.station_id : user.id);
  return user.role === 'officer' ? `${alias}.station_id = $${params.length} AND ${alias}.status <> 'draft'` : `a.organiser_id = $${params.length}`;
}

const ACTIVE = `a.status IN ('pending','changes_needed','approved') AND NOT EXISTS (SELECT 1 FROM permits p WHERE p.application_id=a.id AND p.cancelled_at IS NOT NULL)`;
export async function slotsFor(db: Db, pointId: number, date: string, exceptApplication = 0): Promise<Row[]> {
  return many(db, `SELECT s.at, to_char(s.at AT TIME ZONE 'Asia/Kolkata','HH24:MI') AS time, i.capacity_per_slot AS capacity,
      (SELECT count(*)::int FROM applications a WHERE a.immersion_point_id=i.id AND a.immersion_at=s.at AND a.id<>$3 AND ${ACTIVE}) AS booked
    FROM immersion_points i CROSS JOIN LATERAL (
      SELECT g AT TIME ZONE 'Asia/Kolkata' AS at FROM generate_series($2::date + i.open_time, $2::date + i.close_time - make_interval(mins => i.slot_minutes), make_interval(mins => i.slot_minutes)) g) s
    WHERE i.id=$1 AND i.active ORDER BY s.at`, [pointId, date, exceptApplication]);
}
/** Books a slot. Locking the immersion point makes simultaneous bookings wait for each other. */
export async function bookSlot(db: pg.PoolClient, app: Row, pointId: number, at: string | Date, s: Settings) {
  if (!await one(db, 'SELECT id FROM immersion_points WHERE id=$1 AND active FOR UPDATE', [pointId])) throw new ApiError(400, 'SLOT_INVALID');
  const when = new Date(at);
  const date = new Date(when.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
  if (date < s.festival_start || date > s.festival_end || (app.start_date && date < app.start_date)) throw new ApiError(400, 'SLOT_INVALID');
  const slot = (await slotsFor(db, pointId, date, app.id)).find(x => new Date(x.at).getTime() === when.getTime());
  if (!slot) throw new ApiError(400, 'SLOT_INVALID');
  if (slot.booked >= slot.capacity) throw conflict('SLOT_FULL');
  await db.query('UPDATE applications SET immersion_point_id=$2, immersion_at=$3 WHERE id=$1', [app.id, pointId, when]);
}
export async function cancelVerification(db: Db, applicationId: number, reason: string, userId: number) {
  const v = await one(db, `UPDATE location_verifications SET cancelled_at=now(), cancel_reason=$2 WHERE application_id=$1 AND cancelled_at IS NULL RETURNING id`, [applicationId, reason]);
  if (v) await audit(db, userId, 'verification_cancelled', 'application', applicationId, { verification_id: v.id }, { reason });
}
