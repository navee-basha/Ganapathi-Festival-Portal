import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { audit, latlng, many, nextNumber, one, point, pool, tx, type Db, type Row } from '../db.js';
import { api, lat, lng, mobile, pageOf, paging, text } from '../lib/api.js';
import { type User, hmac, safeEqual, sessionUser } from '../lib/auth.js';
import { ApiError, conflict, notFound } from '../lib/errors.js';
import { changed, notify, stationStaff } from '../lib/live.js';
import { getSettings } from '../lib/settings.js';
import { saveUpload } from '../lib/storage.js';
import { randomInt } from 'node:crypto';

export const { router, add } = api('/api/complaints');
const TAG = 'Complaints';
export const categories = ['noise', 'traffic', 'electrical', 'unpermitted', 'route', 'crowd', 'cleanliness', 'other'] as const;
const words: [(typeof categories)[number], RegExp][] = [
  ['electrical', /wire|wiring|electric|shock|spark|current|short circuit|cable|ವಿದ್ಯುತ್|ತಂತಿ|ಕರೆಂಟ್|ಶಾಕ್/i],
  ['noise', /noise|loud|speaker|\bdj\b|music|sound|volume|ಶಬ್ದ|ಧ್ವನಿ|ಸ್ಪೀಕರ್|ಡಿಜೆ|ಜೋರು/i],
  ['route', /route|procession|deviat|diversion|ಮೆರವಣಿಗೆ|ಮಾರ್ಗ/i],
  ['traffic', /traffic|road|block|parking|vehicle|ambulance|jam|ರಸ್ತೆ|ಸಂಚಾರ|ವಾಹನ|ಟ್ರಾಫಿಕ್/i],
  ['crowd', /crowd|stampede|rush|push|exit|ಜನಸಂದಣಿ|ಗುಂಪು|ನೂಕು/i],
  ['unpermitted', /permit|permission|illegal|unauthori[sz]ed|without approval|ಅನುಮತಿ|ಅಕ್ರಮ/i],
  ['cleanliness', /garbage|waste|dirty|smell|litter|clean|ಕಸ|ಗಲೀಜು|ದುರ್ವಾಸನೆ/i],
];
export const suggest = (t: string) => words.find(([, r]) => r.test(t))?.[0] ?? 'other';
const URGENT = /\bfire\b|shock|spark|electric|\bwires?\b|wiring|collaps|stampede|injur|unsafe|hazard|ambulance|emergency|hospital|midnight|\bfight|drunk|harass|ಬೆಂಕಿ|ವಿದ್ಯುತ್|ತಂತಿ|ಶಾಕ್|ಆಂಬ್ಯುಲೆನ್ಸ್|ಆಸ್ಪತ್ರೆ|ಗಾಯ/i;
export const priorities = ['low', 'medium', 'high'] as const;
/** First guess from keywords. Officers can correct it. */
export const urgency = (t: string, category: string): (typeof priorities)[number] => URGENT.test(t) || category === 'electrical' || category === 'crowd' ? 'high' : category === 'cleanliness' || category === 'other' ? 'low' : 'medium';
const limited = (_q: any, _s: any, next: any) => next(new ApiError(429, 'TOO_MANY_REQUESTS'));
const reportLimit = rateLimit({ windowMs: 15 * 60_000, limit: config.PUBLIC_RATE_MAX, standardHeaders: 'draft-8', legacyHeaders: false, handler: limited });
const trackLimit = rateLimit({ windowMs: 15 * 60_000, limit: config.PUBLIC_RATE_MAX, standardHeaders: 'draft-8', legacyHeaders: false, handler: limited, skipSuccessfulRequests: true });
const suggestLimit = rateLimit({ windowMs: 15 * 60_000, limit: config.PUBLIC_RATE_MAX * 15, standardHeaders: 'draft-8', legacyHeaders: false, handler: limited });
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const trackingHash = (no: string, code: string) => hmac(`track:${no}:${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`);
export const trackingCode = () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

add('post', '/suggest', { tag: TAG, summary: 'Suggest a category from simple keywords', limit: suggestLimit, body: z.object({ text: z.string().max(2000) }) }, async ({ body }) => { const category = suggest(body.text); return { category, priority: urgency(body.text, category) }; });

add('post', '/', {
  tag: TAG, summary: 'Citizen: report a problem. No login needed.', limit: reportLimit, file: 'photo', status: 201,
  body: z.object({
    description: text(2000, 5), landmark: z.string().trim().max(200).optional(), category: z.enum(categories).optional(), ward_no: z.coerce.number().int().optional(),
    lat: lat.optional(), lng: lng.optional(), mobile: z.union([z.literal(''), mobile]).optional(),
  }).refine(b => b.ward_no !== undefined || (b.lat !== undefined && b.lng !== undefined), { path: ['location'], message: 'REQUIRED' }),
}, async ({ req, body: b }) => {
  const s = await getSettings();
  // Someone logged in as public gets the report on their own page, with their name and number for the police.
  const me = await sessionUser(req.headers.cookie), reporter = me?.role === 'public' ? me : null;
  const ward = b.ward_no === undefined ? undefined : await one(pool, `SELECT no, station_id, ${latlng('center')} FROM wards WHERE no=$1`, [b.ward_no]);
  if (b.ward_no !== undefined && !ward) throw new ApiError(400, 'VALIDATION', 'Unknown ward', { ward_no: 'INVALID' });
  const pinned = b.lat !== undefined && b.lng !== undefined;
  const at = pinned ? { lat: b.lat!, lng: b.lng! } : ward!.location;
  const stationId = pinned || !ward
    ? (await one(pool, `SELECT id FROM police_stations WHERE active ORDER BY location <-> ${point(1, 2)} LIMIT 1`, [at.lng, at.lat]))!.id : ward.station_id;
  const f = req.file ? await saveUpload(req.file, { photo: true }) : null;
  const guess = suggest(`${b.description} ${b.landmark ?? ''}`), code = trackingCode();
  const out = await tx(async db => {
    const no = await nextNumber(db, 'CMP', s.festival_year);
    const c = await one(db, `INSERT INTO complaints(complaint_no, tracking_hash, festival_year, category, suggested_category, description, landmark, ward_no, mobile, location, station_id, photo_key, photo_mime, priority, reporter_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,${point(10, 11)},$12,$13,$14,$15,$16) RETURNING id`, [no, trackingHash(no, code), s.festival_year, b.category ?? guess, guess, b.description, b.landmark || null, ward?.no ?? null, b.mobile || reporter?.mobile || null, at.lng, at.lat, stationId, f?.key ?? null, f?.mime ?? null, urgency(`${b.description} ${b.landmark ?? ''}`, b.category ?? guess), reporter?.id ?? null]);
    await db.query(`INSERT INTO complaint_updates(complaint_id, status, is_public) VALUES ($1,'new',true)`, [c!.id]);
    await audit(db, reporter?.id ?? null, 'complaint_received', 'complaint', c!.id, null, { complaint_no: no });
    return { id: c!.id, no, send: await notify(db, await stationStaff(db, [stationId]), 'complaint_new', { no }, `/police/complaints/${c!.id}`) };
  });
  out.send(); changed('complaint', out.id, stationId);
  return { complaint_no: out.no, tracking_code: code };
});

add('post', '/track', { tag: TAG, summary: 'Citizen: follow a report with its number and private code', limit: trackLimit, body: z.object({ no: text(30), code: text(30) }) }, async ({ body }) => {
  const c = await one(pool, `SELECT c.id, c.complaint_no, c.tracking_hash, c.category, c.status, c.created_at, c.closed_at, s.name AS station_name, s.name_kn AS station_name_kn FROM complaints c JOIN police_stations s ON s.id=c.station_id WHERE upper(c.complaint_no)=upper($1)`, [body.no]);
  if (!c || !safeEqual(c.tracking_hash, trackingHash(c.complaint_no, body.code))) throw new ApiError(404, 'COMPLAINT_NOT_FOUND');
  const updates = await many(pool, 'SELECT status, message, created_at FROM complaint_updates WHERE complaint_id=$1 AND is_public ORDER BY id', [c.id]);
  const { id, tracking_hash, ...rest } = c;
  return { ...rest, updates };
});

add('get', '/mine', { tag: TAG, summary: 'Public: the problems you reported while logged in', roles: ['public'], query: z.object(paging) }, async ({ user, query: q }) =>
  pageOf(await many(pool, `SELECT c.id, c.complaint_no, c.category, c.description, c.landmark, c.status, c.created_at, c.closed_at, s.name AS station_name, s.name_kn AS station_name_kn,
      (SELECT coalesce(json_agg(json_build_object('status', x.status, 'message', x.message, 'created_at', x.created_at) ORDER BY x.id), '[]') FROM complaint_updates x WHERE x.complaint_id=c.id AND x.is_public) AS updates, count(*) OVER() AS total_count
    FROM complaints c JOIN police_stations s ON s.id=c.station_id WHERE c.reporter_id=$1 ORDER BY c.id DESC LIMIT $2 OFFSET $3`, [user.id, q.limit, (q.page - 1) * q.limit]), q));

// Police
const FIELDS = `c.id, c.complaint_no, c.category, c.priority, c.suggested_category, c.description, c.landmark, c.ward_no, c.mobile, c.status, c.station_id, c.assigned_to, c.created_at, c.closed_at, c.photo_key IS NOT NULL AS has_photo, ${latlng('c.location')}, s.name AS station_name, s.name_kn AS station_name_kn, u.name AS assigned_name, r.name AS reporter_name`;
const FROM = 'FROM complaints c JOIN police_stations s ON s.id=c.station_id LEFT JOIN users u ON u.id=c.assigned_to LEFT JOIN users r ON r.id=c.reporter_id';
async function load(db: Db, id: number, user: User, lock = false): Promise<Row> {
  const c = await one(db, `SELECT * FROM complaints WHERE id=$1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
  if (!c || (user.role === 'officer' && c.station_id !== user.station_id)) throw notFound();
  return c;
}
add('get', '/', { tag: TAG, summary: 'Police: list complaints', roles: ['officer', 'senior'], perm: 'manage_complaints', query: z.object({ ...paging, status: z.enum(['open', 'new', 'assigned', 'in_progress', 'closed']).optional(), category: z.enum(categories).optional(), priority: z.enum(priorities).optional(), station: z.coerce.number().int().optional() }) }, async ({ user, query: q }) => {
  const params: unknown[] = [(await getSettings()).festival_year], where = ['c.festival_year=$1'];
  const and = (sql: string, v: unknown) => { params.push(v); where.push(`${sql}=$${params.length}`); };
  if (user.role === 'officer') and('c.station_id', user.station_id); else if (q.station) and('c.station_id', q.station);
  if (q.status === 'open') where.push(`c.status<>'closed'`); else if (q.status) and('c.status', q.status);
  if (q.category) and('c.category', q.category);
  if (q.priority) and('c.priority', q.priority);
  params.push(q.limit, (q.page - 1) * q.limit);
  return pageOf(await many(pool, `SELECT ${FIELDS}, count(*) OVER() AS total_count ${FROM} WHERE ${where.join(' AND ')} ORDER BY (c.status='closed'), c.created_at DESC, c.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params), q);
});
add('get', '/:id', { tag: TAG, summary: 'Police: one complaint with all updates', roles: ['officer', 'senior'], perm: 'manage_complaints' }, async ({ user, id }) => {
  const raw = await load(pool, id, user);
  const [c, updates, officers] = await Promise.all([
    one(pool, `SELECT ${FIELDS} ${FROM} WHERE c.id=$1`, [id]),
    many(pool, 'SELECT x.id, x.status, x.message, x.is_public, x.created_at, u.name AS by_name FROM complaint_updates x LEFT JOIN users u ON u.id=x.user_id WHERE x.complaint_id=$1 ORDER BY x.id', [id]),
    many(pool, `SELECT id, name FROM users WHERE active AND role='officer' AND station_id=$1 ORDER BY name`, [raw.station_id]),
  ]);
  return { ...c, updates, officers };
});
add('patch', '/:id', {
  tag: TAG, summary: 'Police: correct, assign, update or close', roles: ['officer', 'senior'], perm: 'manage_complaints',
  body: z.object({ category: z.enum(categories).optional(), priority: z.enum(priorities).optional(), station_id: z.number().int().optional(), assigned_to: z.number().int().optional(), status: z.enum(['in_progress', 'closed']).optional(), message: z.string().trim().max(1000).default(''), is_public: z.boolean().default(false) })
    .refine(b => b.status !== 'closed' || b.message.length >= 3, { path: ['message'], message: 'REMARKS_REQUIRED' }),
}, async ({ user, id, body: b }) => {
  const out = await tx(async db => {
    const c = await load(db, id, user, true);
    if (c.status === 'closed') throw conflict('COMPLAINT_CLOSED');
    const next: Row = { category: b.category ?? c.category, priority: b.priority ?? c.priority, station_id: b.station_id ?? c.station_id, assigned_to: c.assigned_to, status: c.status };
    if (next.station_id !== c.station_id) {
      if (!await one(db, 'SELECT 1 FROM police_stations WHERE id=$1 AND active', [next.station_id])) throw new ApiError(400, 'VALIDATION', 'Unknown station', { station_id: 'INVALID' });
      next.assigned_to = null; next.status = 'new';
    }
    if (b.assigned_to !== undefined) {
      if (!await one(db, `SELECT 1 FROM users WHERE id=$1 AND active AND role='officer' AND station_id=$2`, [b.assigned_to, next.station_id])) throw new ApiError(400, 'VALIDATION', 'Officer is not at this station', { assigned_to: 'INVALID' });
      next.assigned_to = b.assigned_to; if (next.status === 'new') next.status = 'assigned';
    }
    if (b.status) next.status = b.status;
    await db.query(`UPDATE complaints SET category=$2, station_id=$3, assigned_to=$4, status=$5, closed_at=CASE WHEN $5='closed' THEN now() END, priority=$6 WHERE id=$1`, [id, next.category, next.station_id, next.assigned_to, next.status, next.priority]);
    // The message to the citizen is public only when chosen, or when closing. A new status is always public.
    const pub = b.is_public || b.status === 'closed';
    if (b.message && !pub && next.status !== c.status) await db.query('INSERT INTO complaint_updates(complaint_id, user_id, status, is_public) VALUES ($1,$2,$3,true)', [id, user.id, next.status]);
    if (b.message || next.status !== c.status) await db.query('INSERT INTO complaint_updates(complaint_id, user_id, status, message, is_public) VALUES ($1,$2,$3,$4,$5)', [id, user.id, next.status, b.message || null, b.message ? pub : true]);
    const old = { category: c.category, priority: c.priority, station_id: c.station_id, assigned_to: c.assigned_to, status: c.status };
    await audit(db, user.id, next.status === 'closed' ? 'closed' : 'complaint_updated', 'complaint', id, old, { ...next, message: b.message || null });
    const sends = [];
    if (b.assigned_to !== undefined && b.assigned_to !== c.assigned_to) sends.push(await notify(db, [b.assigned_to], 'complaint_assigned', { no: c.complaint_no }, `/police/complaints/${id}`));
    if (next.station_id !== c.station_id) sends.push(await notify(db, await stationStaff(db, [next.station_id]), 'complaint_new', { no: c.complaint_no }, `/police/complaints/${id}`));
    return { sends, stations: [c.station_id, next.station_id], status: next.status };
  });
  out.sends.forEach(f => f());
  new Set(out.stations).forEach(s => changed('complaint', id, s as number));
  return { status: out.status };
});
