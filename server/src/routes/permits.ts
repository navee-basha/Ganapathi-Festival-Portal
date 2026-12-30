import QRCode from 'qrcode';
import { z } from 'zod';
import { config } from '../config.js';
import { audit, many, one, pool, tx } from '../db.js';
import { api, pageOf, paging, text } from '../lib/api.js';
import type { User } from '../lib/auth.js';
import { ApiError, conflict, notFound } from '../lib/errors.js';
import { changed, notify } from '../lib/live.js';
import { permitPdf } from '../lib/pdf.js';
import { canSee, scopeSql } from '../lib/scope.js';
import { publicLimit } from './applications.js';

export const { router, add } = api('/api/permits');
export const verify = api('/api/verify');
const TAG = 'Permits';
export const STATE = `CASE WHEN p.cancelled_at IS NOT NULL THEN 'cancelled' WHEN p.valid_to < (now() AT TIME ZONE 'Asia/Kolkata')::date THEN 'expired' ELSE 'valid' END`;
const PUBLIC = `SELECT ${STATE} AS state, p.permit_no, a.pandal_name, a.address, w.name AS ward_name, w.name_kn AS ward_name_kn, w.no AS ward_no, p.valid_from, p.valid_to, to_char(a.open_time,'HH24:MI') AS open_time, to_char(a.close_time,'HH24:MI') AS close_time
  FROM permits p JOIN applications a ON a.id=p.application_id JOIN wards w ON w.no=a.ward_no`;
const answer = (row: Record<string, any> | undefined) => { if (!row) return { state: 'not_found', permit: null }; const { state, ...permit } = row; return { state, permit }; };

verify.add('get', '/:token', { tag: TAG, summary: 'Public QR check: valid, cancelled, expired or not_found', limit: publicLimit }, async ({ req }) =>
  answer(await one(pool, `${PUBLIC} WHERE p.token=$1`, [String(req.params.token).slice(0, 100)])));
add('get', '/check', { tag: TAG, summary: 'Public check by permit number', limit: publicLimit, query: z.object({ no: text(30) }) }, async ({ query }) =>
  answer(await one(pool, `${PUBLIC} WHERE upper(p.permit_no)=upper($1)`, [query.no])));

const roles = ['organiser', 'public', 'officer', 'senior'] as const;
add('get', '/', { tag: TAG, summary: 'List permits you may see', roles: [...roles], query: z.object(paging) }, async ({ user, query }) => {
  const params: unknown[] = [];
  const where = scopeSql(user, params);
  params.push(query.limit, (query.page - 1) * query.limit);
  return pageOf(await many(pool, `SELECT p.id, p.permit_no, ${STATE} AS state, a.application_no, a.pandal_name, p.valid_from, p.valid_to, count(*) OVER() AS total_count FROM permits p JOIN applications a ON a.id=p.application_id WHERE ${where} ORDER BY p.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params), query);
});
async function load(id: number, user: User) {
  const p = await one(pool, `SELECT p.id, p.permit_no, p.token, ${STATE} AS state, p.valid_from, p.valid_to, p.issued_at, p.cancel_reason, a.id AS application_id, a.application_no, a.samiti_name, a.pandal_name, a.address, a.length_ft, a.width_ft, a.organiser_id, a.station_id, a.festival_year, a.immersion_at,
      to_char(a.open_time,'HH24:MI') AS open_time, to_char(a.close_time,'HH24:MI') AS close_time, w.no AS ward_no, w.name AS ward_name, w.name_kn AS ward_name_kn, i.name AS immersion_name, i.name_kn AS immersion_name_kn, s.name AS station_name, s.name_kn AS station_name_kn
    FROM permits p JOIN applications a ON a.id=p.application_id JOIN wards w ON w.no=a.ward_no JOIN police_stations s ON s.id=a.station_id LEFT JOIN immersion_points i ON i.id=a.immersion_point_id WHERE p.id=$1`, [id]);
  if (!p || !canSee(user, p as any)) throw notFound();
  return { ...p, url: `${config.PUBLIC_URL}/verify/${p.token}` } as Record<string, any>;
}
add('get', '/:id', { tag: TAG, summary: 'Permit with QR code', roles: [...roles] }, async ({ user, id }) => {
  const { token, organiser_id, ...p } = await load(id, user);
  return { ...p, qr: await QRCode.toDataURL(p.url, { width: 320, margin: 2, errorCorrectionLevel: 'M' }) };
});
add('get', '/:id/pdf', { tag: TAG, summary: 'Download the permit PDF', roles: [...roles], produces: 'application/pdf' }, async ({ user, id, res }) => {
  const p = await load(id, user);
  if (p.state !== 'valid') throw conflict('PERMIT_NOT_VALID');
  const pdf = await permitPdf(p);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${p.permit_no}.pdf"`, 'Cache-Control': 'private, no-store' }).end(pdf);
});
add('post', '/:id/cancel', { tag: TAG, summary: 'Senior officer: cancel a permit with a reason', roles: ['senior'], body: z.object({ reason: text(500, 3) }) }, async ({ user, id, body }) => {
  const out = await tx(async db => {
    const p = await one(db, 'SELECT p.*, a.organiser_id, a.station_id, a.pandal_name, a.id AS app_id FROM permits p JOIN applications a ON a.id=p.application_id WHERE p.id=$1 FOR UPDATE OF p', [id]);
    if (!p) throw notFound();
    if (p.cancelled_at) throw new ApiError(409, 'PERMIT_NOT_VALID');
    await db.query('UPDATE permits SET cancelled_at=now(), cancelled_by=$2, cancel_reason=$3 WHERE id=$1', [id, user.id, body.reason]);
    await audit(db, user.id, 'permit_cancelled', 'application', p.app_id, { permit_no: p.permit_no, state: 'valid' }, { state: 'cancelled', remarks: body.reason });
    return { p, send: await notify(db, [p.organiser_id], 'permit_cancelled', { no: p.permit_no, pandal: p.pandal_name }, `/organiser/permit/${id}`) };
  });
  out.send(); changed('application', out.p.app_id, out.p.station_id);
});
