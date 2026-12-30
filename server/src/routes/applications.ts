import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { audit, latlng, many, nextNumber, one, point, pool, tx } from '../db.js';
import { api, lat, lng, pageOf, paging, text } from '../lib/api.js';
import { token } from '../lib/auth.js';
import { pandalOptions, pickOption, saveChoice } from '../lib/choice.js';
import { decodeDigipin, encodeDigipin } from '../lib/digipin.js';
import { ApiError, conflict, forbidden, notFound } from '../lib/errors.js';
import { moveImmersion } from '../lib/immersion.js';
import { changed, notify, stationStaff } from '../lib/live.js';
import { type Office, latestLetters, letterContent, letterFields, officeNames, offices, withdrawLetters } from '../lib/letter.js';
import { bookSlot, cancelVerification, loadApplication, scopeSql, isApplicant } from '../lib/scope.js';
import { crowdEstimate, getSettings } from '../lib/settings.js';
import { saveUpload } from '../lib/storage.js';

export const { router, add } = api('/api/applications');
const TAG = 'Applications';
export const publicLimit = rateLimit({ windowMs: 15 * 60_000, limit: config.PUBLIC_RATE_MAX * 10, standardHeaders: 'draft-8', legacyHeaders: false, handler: (_q, _s, next) => next(new ApiError(429, 'TOO_MANY_REQUESTS')) });
export const statuses = ['draft', 'pending', 'changes_needed', 'approved', 'rejected'] as const;
export const requiredDocs = ['organiser_id'] as const;
const EDITABLE = ['draft', 'changes_needed'];

const COLS = `a.id, a.application_no, a.festival_year, a.status, a.step, a.samiti_name, a.pandal_name, a.address, a.ward_no, a.station_id, a.length_ft, a.width_ft, a.asked_length_ft, a.asked_width_ft, a.idol_height_ft,
  a.start_date, a.end_date, to_char(a.open_time,'HH24:MI') AS open_time, to_char(a.close_time,'HH24:MI') AS close_time, a.expected_crowd, a.open_space_sqm, a.loudspeaker, a.immersion_point_id, a.immersion_at,
  a.remarks, a.submitted_at, a.decided_at, a.updated_at, ${latlng('a.location')}, w.name AS ward_name, w.name_kn AS ward_name_kn, s.name AS station_name, s.name_kn AS station_name_kn,
  i.name AS immersion_name, i.name_kn AS immersion_name_kn, ${latlng('i.location', 'immersion_location')}, p.id AS permit_id, p.permit_no, (p.cancelled_at IS NOT NULL) AS permit_cancelled,
  EXISTS(SELECT 1 FROM location_verifications v WHERE v.application_id=a.id AND v.cancelled_at IS NULL) AS location_verified`;
const FROM = `FROM applications a LEFT JOIN wards w ON w.no=a.ward_no LEFT JOIN police_stations s ON s.id=a.station_id LEFT JOIN immersion_points i ON i.id=a.immersion_point_id LEFT JOIN permits p ON p.application_id=a.id`;

add('get', '/', {
  tag: TAG, summary: 'List: organisers see their own, officers their station, senior officers all', roles: ['organiser', 'public', 'officer', 'senior'],
  query: z.object({ ...paging, status: z.enum(statuses).optional(), verified: z.enum(['true', 'false']).optional(), q: z.string().trim().max(80).optional(), station: z.coerce.number().int().optional(), year: z.coerce.number().int().optional() }),
}, async ({ user, query: q }) => {
  const params: unknown[] = [];
  const where = [scopeSql(user, params)];
  const and = (sql: string, v: unknown) => { params.push(v); where.push(sql.replaceAll('?', `$${params.length}`)); };
  and('a.festival_year = ?', q.year ?? (await getSettings()).festival_year);
  if (q.status) and('a.status = ?', q.status);
  if (q.station) and('a.station_id = ?', q.station);
  if (q.verified) where.push(`${q.verified === 'true' ? '' : 'NOT '}EXISTS(SELECT 1 FROM location_verifications v WHERE v.application_id=a.id AND v.cancelled_at IS NULL)`);
  if (q.q) and('(a.application_no ILIKE ? OR a.pandal_name ILIKE ? OR a.samiti_name ILIKE ?)', `%${q.q.replace(/[\\%_]/g, '\\$&')}%`);
  params.push(q.limit, (q.page - 1) * q.limit);
  const list = pageOf(await many(pool, `SELECT ${COLS}, count(*) OVER() AS total_count ${FROM} WHERE ${where.join(' AND ')}
    ORDER BY CASE a.status WHEN 'pending' THEN 0 WHEN 'changes_needed' THEN 1 WHEN 'draft' THEN 1 ELSE 2 END, a.updated_at DESC, a.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params), q);
  return { ...list, items: list.items.map((a: any) => ({ ...a, digipin: a.location && encodeDigipin(a.location.lat, a.location.lng) })) };
});

add('get', '/track', { tag: TAG, summary: 'Public status by application ID or DIGIPIN. Shows no names, numbers or police notes.', limit: publicLimit, query: z.object({ no: text(30) }) }, async ({ query }) => {
  // A DIGIPIN is one square of about 4 m, so look close to its middle and then compare the exact code.
  const at = decodeDigipin(query.no), code = at && encodeDigipin(at.lat, at.lng);
  const near = at ? await many(pool, `SELECT a.application_no, ${latlng('a.location')} FROM applications a WHERE a.status<>'draft' AND ST_DWithin(a.location, ${point(1, 2)}, 6) ORDER BY a.festival_year DESC, a.id DESC`, [at.lng, at.lat]) : [];
  const no = at ? near.find(x => encodeDigipin(x.location.lat, x.location.lng) === code)?.application_no : query.no;
  const a = await one(pool, `SELECT a.application_no, a.pandal_name, a.status, a.start_date, a.end_date, a.submitted_at, a.decided_at, w.no AS ward_no, w.name AS ward_name, w.name_kn AS ward_name_kn,
      EXISTS(SELECT 1 FROM location_verifications v WHERE v.application_id=a.id AND v.cancelled_at IS NULL) AS location_verified,
      (SELECT n.status FROM inspections n WHERE n.application_id=a.id ORDER BY n.id DESC LIMIT 1) AS inspection_status, p.permit_no, (p.cancelled_at IS NOT NULL) AS permit_cancelled
    ${FROM.replace('LEFT JOIN wards', 'JOIN wards')} WHERE upper(a.application_no)=upper($1) AND a.status<>'draft'`, [no ?? '']);
  if (!a) throw new ApiError(404, 'APPLICATION_NOT_FOUND');
  return a;
});

/** One person sends one application for each festival. Locks the person, so two requests at the same time wait for each other. */
async function onlyOne(db: Parameters<typeof one>[0], userId: number, a: { id: number; status: string; festival_year: number }) {
  await db.query('SELECT 1 FROM users WHERE id=$1 FOR NO KEY UPDATE', [userId]);
  if (a.status === 'draft' && await one(db, `SELECT 1 FROM applications WHERE organiser_id=$1 AND festival_year=$2 AND id<>$3 AND status<>'draft' LIMIT 1`, [userId, a.festival_year, a.id])) throw conflict('ONE_APPLICATION');
}
add('post', '/', { tag: TAG, summary: 'Start the application. Each person has only one for a festival.', roles: ['organiser', 'public'], status: 201 }, async ({ user }) => {
  const s = await getSettings();
  return tx(async db => {
    // One at a time for each organiser, so a double click cannot start two drafts.
    await db.query('SELECT 1 FROM users WHERE id=$1 FOR NO KEY UPDATE', [user.id]);
    const empty = await one(db, `SELECT id FROM applications WHERE organiser_id=$1 AND status='draft' AND pandal_name IS NULL AND festival_year=$2 LIMIT 1`, [user.id, s.festival_year]);
    if (empty) return { id: empty.id };
    if (await one(db, 'SELECT 1 FROM applications WHERE organiser_id=$1 AND festival_year=$2 LIMIT 1', [user.id, s.festival_year])) throw conflict('ONE_APPLICATION');
    const a = await one(db, 'INSERT INTO applications(organiser_id, festival_year) VALUES ($1,$2) RETURNING id', [user.id, s.festival_year]);
    await audit(db, user.id, 'draft_created', 'application', a!.id, null, { status: 'draft' });
    return { id: a!.id };
  });
});

add('get', '/:id', { tag: TAG, summary: 'Full details', roles: ['organiser', 'public', 'officer', 'senior'] }, async ({ user, id }) => {
  await loadApplication(pool, id, user);
  const police = !isApplicant(user);
  const [a, documents, verifications, history, inspections, route, settings, letters] = await Promise.all([
    one(pool, `SELECT ${COLS}, u.name AS organiser_name, u.mobile AS organiser_mobile ${FROM} JOIN users u ON u.id=a.organiser_id WHERE a.id=$1`, [id]),
    many(pool, 'SELECT id, kind, title, original_name, mime, size_bytes, created_at FROM application_documents WHERE application_id=$1 AND replaced_at IS NULL ORDER BY id', [id]),
    many(pool, `SELECT v.id, v.photo_key IS NOT NULL AS has_photo, v.verified_at, v.position_source, v.distance_m, v.cancelled_at, v.cancel_reason, ${latlng('v.location')} ${police ? ', v.note, u.name AS officer_name' : ''} FROM location_verifications v JOIN users u ON u.id=v.officer_id WHERE v.application_id=$1 ORDER BY v.id DESC`, [id]),
    many(pool, `SELECT l.id, l.action, l.old_value, l.new_value, l.created_at, u.role AS by_role ${police ? ', u.name AS by_name' : ''} FROM audit_logs l LEFT JOIN users u ON u.id=l.user_id WHERE l.entity='application' AND l.entity_id=$1 ORDER BY l.id DESC LIMIT 100`, [id]),
    many(pool, 'SELECT id, status, created_at FROM inspections WHERE application_id=$1 ORDER BY id DESC', [id]),
    one(pool, 'SELECT id, status FROM procession_routes WHERE application_id=$1', [id]),
    getSettings(),
    latestLetters(pool, id),
  ]);
  return { ...a, letters, letter_draft: police ? undefined : letterContent(a!), digipin: a!.location && encodeDigipin(a!.location.lat, a!.location.lng), documents, verifications, history, inspections, route: route ?? null, crowd: crowdEstimate(a!.expected_crowd, a!.open_space_sqm, settings), editable: isApplicant(user) && EDITABLE.includes(a!.status) };
});

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const patch = z.object({
  step: z.number().int().min(1).max(4), samiti_name: text(120, 2), pandal_name: text(120, 2), ward_no: z.number().int(), address: text(300, 5),
  length_ft: z.number().positive().max(500), width_ft: z.number().positive().max(500), idol_height_ft: z.number().positive().max(100),
  start_date: z.iso.date(), end_date: z.iso.date(), open_time: time, close_time: time,
  expected_crowd: z.number().int().positive().max(1_000_000), open_space_sqm: z.number().positive().max(1_000_000), loudspeaker: z.boolean(),
  location: z.object({ lat, lng }), immersion: z.object({ point_id: z.number().int(), at: z.iso.datetime({ offset: true }) }),
}).partial();

add('patch', '/:id', { tag: TAG, summary: 'Save a form step (Draft and Changes needed only)', roles: ['organiser', 'public'], body: patch }, async ({ user, id, body }) => {
  const settings = await getSettings();
  return tx(async db => {
    const a = await loadApplication(db, id, user, true);
    if (!EDITABLE.includes(a.status)) throw conflict('NOT_EDITABLE');
    const { location, immersion, ...plain } = body;
    const start = plain.start_date ?? a.start_date, end = plain.end_date ?? a.end_date;
    if ((plain.start_date || plain.end_date) && ((start && end && end < start) || [start, end].some(d => d && (d < settings.festival_start || d > settings.festival_end))))
      throw new ApiError(400, 'VALIDATION', 'Dates must be within the festival', { end_date: 'DATES_OUTSIDE' });
    const open = plain.open_time ?? a.open_time?.slice(0, 5), close = plain.close_time ?? a.close_time?.slice(0, 5);
    if (open && close && close <= open) throw new ApiError(400, 'VALIDATION', 'Closing time must be later', { close_time: 'CLOSE_BEFORE_OPEN' });
    const old: Record<string, unknown> = {}, next: Record<string, unknown> = {};
    const set: Record<string, unknown> = { ...plain };
    if (plain.ward_no !== undefined) {
      const w = await one(db, 'SELECT station_id FROM wards WHERE no=$1', [plain.ward_no]);
      if (!w) throw new ApiError(400, 'VALIDATION', 'Unknown ward', { ward_no: 'INVALID' });
      set.station_id = w.station_id;
    }
    for (const [k, v] of Object.entries(set)) {
      const before = k.endsWith('_time') ? a[k]?.slice(0, 5) : a[k];
      if (v === undefined || before === v) continue;
      await db.query(`UPDATE applications SET ${k}=$2 WHERE id=$1`, [id, v]); // k comes from the fixed schema above
      if (k !== 'step') { old[k] = before ?? null; next[k] = v; }
    }
    if (location) {
      const before = await one(db, `SELECT ${latlng('location')} FROM applications WHERE id=$1`, [id]);
      const moved = await one(db, `UPDATE applications SET location=${point(2, 3)} WHERE id=$1 AND (location IS NULL OR NOT ST_DWithin(location, ${point(2, 3)}, 0.5)) RETURNING id`, [id, location.lng, location.lat]);
      if (moved) {
        old.location = before!.location; next.location = location;
        await cancelVerification(db, id, 'location_changed', user.id);
      }
    }
    if (immersion) {
      await bookSlot(db, { ...a, start_date: start }, immersion.point_id, immersion.at, settings);
      if (a.immersion_point_id !== immersion.point_id || new Date(a.immersion_at ?? 0).getTime() !== new Date(immersion.at).getTime()) {
        old.immersion = a.immersion_at && { point_id: a.immersion_point_id, at: a.immersion_at }; next.immersion = immersion;
        await db.query(`UPDATE procession_routes SET status='draft' WHERE application_id=$1 AND status<>'draft'`, [id]);
      }
    }
    if (letterFields.some(k => k in next)) await withdrawLetters(db, id, user.id);
    if (Object.keys(next).length) await audit(db, user.id, 'edited', 'application', id, old, next);
    return { ok: true };
  });
});

add('post', '/:id/immersion', { tag: TAG, summary: 'Organiser: change the immersion date, time or place after sending. Police are told.', roles: ['organiser', 'public'], body: z.object({ point_id: z.number().int(), at: z.iso.datetime({ offset: true }) }) }, async ({ user, id, body }) => {
  const settings = await getSettings();
  const out = await tx(async db => { const a = await loadApplication(db, id, user, true); return { station: a.station_id, done: await moveImmersion(db, user, a, body, settings) }; });
  if (out.done) { out.done.send(); changed('application', id, out.station); if (out.done.route) changed('route', out.done.route, out.station); }
  return { changed: !!out.done };
});

add('post', '/:id/documents', { tag: TAG, summary: 'Add or replace the identity proof (JPG, PNG or PDF, up to 5 MB)', roles: ['organiser', 'public'], file: 'file', status: 201, body: z.object({ kind: z.enum(requiredDocs) }) }, async ({ req, user, id, body }) => {
  const a = await loadApplication(pool, id, user);
  if (!EDITABLE.includes(a.status)) throw conflict('NOT_EDITABLE');
  const f = await saveUpload(req.file);
  return tx(async db => {
    if (!EDITABLE.includes((await loadApplication(db, id, user, true)).status)) throw conflict('NOT_EDITABLE');
    await db.query('UPDATE application_documents SET replaced_at=now() WHERE application_id=$1 AND kind=$2 AND replaced_at IS NULL', [id, body.kind]);
    const d = await one(db, `INSERT INTO application_documents(application_id, kind, storage_key, original_name, mime, size_bytes, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, kind, title, original_name, mime, size_bytes, created_at`, [id, body.kind, f.key, f.name, f.mime, f.size, user.id]);
    await audit(db, user.id, 'document_uploaded', 'application', id, null, { kind: body.kind });
    return d;
  });
});

add('post', '/:id/letters/:office', { tag: TAG, summary: 'Send the letter to an office: municipal, electricity or fire. It is filled from the saved details.', roles: ['organiser', 'public'] }, async ({ req, user, id }) => {
  const office = String(req.params.office) as Office;
  if (!officeNames.includes(office)) throw notFound();
  const settings = await getSettings();
  const { result, send } = await tx(async db => {
    const own = await loadApplication(db, id, user, true);
    if (!EDITABLE.includes(own.status)) throw conflict('NOT_EDITABLE');
    await onlyOne(db, user.id, own as any);
    // Sent twice: give the same letter back.
    const last = (await latestLetters(db, id))[office];
    if (last && ['pending', 'approved'].includes(last.status)) return { result: { letter_no: last.letter_no, status: last.status }, send: null };
    const content = letterContent((await one(db, `SELECT ${COLS}, u.name AS organiser_name ${FROM} JOIN users u ON u.id=a.organiser_id WHERE a.id=$1`, [id]))!);
    const missing = letterFields.filter(k => content[k] == null);
    if (missing.length) throw new ApiError(422, 'INCOMPLETE', 'Required details are missing', Object.fromEntries(missing.map(k => [k, 'REQUIRED'])));
    const no = await nextNumber(db, offices[office], settings.festival_year);
    await db.query('INSERT INTO office_letters(application_id, office, letter_no, content) VALUES ($1,$2,$3,$4)', [id, office, no, JSON.stringify(content)]);
    await audit(db, user.id, `${office}_letter_sent`, 'application', id, null, { letter_no: no });
    const staff = (await many(db, 'SELECT id FROM users WHERE active AND role=$1', [office])).map(u => u.id as number);
    return { result: { letter_no: no, status: 'pending' }, send: await notify(db, staff, 'letter_new', { no, pandal: content.pandal_name }, '/office/letters') };
  });
  send?.();
  return result;
});

add('post', '/:id/submit', { tag: TAG, summary: 'Send for police review', roles: ['organiser', 'public'] }, async ({ user, id }) => {
  const settings = await getSettings();
  const { result, send, station } = await tx(async db => {
    const a = await loadApplication(db, id, user, true);
    // Sent twice (double click, or a retry after a lost reply): give the same answer and do nothing again.
    if (a.status === 'pending') return { result: { application_no: a.application_no, status: 'pending' }, send: null, station: a.station_id };
    if (!EDITABLE.includes(a.status)) throw conflict('NOT_EDITABLE');
    await onlyOne(db, user.id, a as any);
    const need = ['samiti_name', 'pandal_name', 'ward_no', 'address', 'length_ft', 'width_ft', 'idol_height_ft', 'start_date', 'end_date', 'open_time', 'close_time', 'expected_crowd', 'open_space_sqm', 'location', 'immersion_at'];
    const missing = need.filter(k => a[k] == null);
    const have = (await many(db, 'SELECT kind FROM application_documents WHERE application_id=$1 AND replaced_at IS NULL', [id])).map(d => d.kind);
    missing.push(...requiredDocs.filter(k => !have.includes(k)));
    const letters = await latestLetters(db, id);
    missing.push(...officeNames.filter(o => letters[o]?.status !== 'approved').map(o => `${o}_letter`));
    if (missing.length) throw new ApiError(422, 'INCOMPLETE', 'Required details are missing', Object.fromEntries(missing.map(k => [k, 'REQUIRED'])));
    await bookSlot(db, a, a.immersion_point_id, a.immersion_at, settings);
    const no = a.application_no ?? await nextNumber(db, 'SMG', a.festival_year);
    await cancelVerification(db, id, 'sent_again', user.id);
    await db.query(`UPDATE applications SET status='pending', application_no=$2, submitted_at=now(), step=4, asked_length_ft=NULL, asked_width_ft=NULL WHERE id=$1`, [id, no]);
    await audit(db, user.id, 'submitted', 'application', id, { status: a.status }, { status: 'pending', application_no: no });
    const close = await one(db, `SELECT b.application_no, ST_Distance(b.location, a.location)::int AS m FROM applications a JOIN applications b ON b.id<>a.id AND b.festival_year=a.festival_year AND b.status IN ('pending','approved') AND ST_DWithin(b.location, a.location, $2) WHERE a.id=$1 ORDER BY m LIMIT 1`, [id, settings.overlap_warn_m]);
    const send = await notify(db, await stationStaff(db, [a.station_id]), close ? 'application_overlap' : 'application_submitted', { no, pandal: a.pandal_name, ...(close ? { other: close.application_no, m: close.m } : {}) }, `/police/applications/${id}`);
    return { result: { application_no: no, status: 'pending' }, send, station: a.station_id };
  });
  if (send) { send(); changed('application', id, station); }
  return result;
});

add('post', '/:id/verify', {
  tag: TAG, summary: 'Police: verify the place with GPS position. The site photo is optional.', roles: ['officer', 'senior'], perm: 'decide_applications', file: 'photo', status: 201,
  body: z.object({ lat, lng, source: z.enum(['gps', 'manual']), accuracy: z.coerce.number().min(0).max(100000).optional(), note: z.string().trim().max(500).optional() }),
}, async ({ req, user, id, body }) => {
  if ((await loadApplication(pool, id, user)).status !== 'pending') throw conflict('NOT_PENDING');
  const f = req.file ? await saveUpload(req.file, { photo: true }) : null;
  const out = await tx(async db => {
    const a = await loadApplication(db, id, user, true);
    if (a.status !== 'pending') throw conflict('NOT_PENDING');
    await cancelVerification(db, id, 'verified_again', user.id);
    const v = await one(db, `INSERT INTO location_verifications(application_id, officer_id, location, position_source, accuracy_m, distance_m, photo_key, photo_mime, note)
      SELECT $1,$2,${point(3, 4)},$5,$6, ST_Distance(a.location, ${point(3, 4)}), $7,$8,$9 FROM applications a WHERE a.id=$1 RETURNING id, distance_m, verified_at`,
      [id, user.id, body.lng, body.lat, body.source, body.accuracy ?? null, f?.key ?? null, f?.mime ?? null, body.note || null]);
    await audit(db, user.id, 'location_verified', 'application', id, null, { verification_id: v!.id, source: body.source, distance_m: v!.distance_m });
    return { v, station: a.station_id };
  });
  changed('application', id, out.station);
  return out.v;
});

add('post', '/:id/decision', {
  tag: TAG, summary: 'Police: approve (also with one of the possible routes), ask for changes (also for another pandal size) or reject', roles: ['officer', 'senior'], perm: 'decide_applications',
  body: z.object({ decision: z.enum(['approve', 'request_changes', 'reject']), remarks: z.string().trim().max(1000).default(''), route: z.object({ key: text(40), start_at: z.iso.datetime({ offset: true }) }).optional(),
    size: z.object({ length_ft: patch.shape.length_ft.unwrap(), width_ft: patch.shape.width_ft.unwrap() }).optional() })
    .refine(b => !b.size || b.decision === 'request_changes', { path: ['size'], message: 'INVALID' })
    .refine(b => !b.route || b.decision === 'approve', { path: ['route'], message: 'INVALID' })
    .refine(b => b.decision === 'approve' || !!b.size || b.remarks.length >= 3, { path: ['remarks'], message: 'REMARKS_REQUIRED' }),
}, async ({ user, id, body }) => {
  if (body.route && user.role === 'officer' && !(await getSettings()).officer_permissions.review_routes) throw forbidden();
  // Looking for roads can take some seconds, so it is done before the records are locked.
  if (body.route && (await loadApplication(pool, id, user)).status !== 'pending') throw conflict('NOT_PENDING');
  const found = body.route && await pandalOptions(id, user), option = found && pickOption(found.options, body.route!.key);
  const out = await tx(async db => {
    const a = await loadApplication(db, id, user, true);
    if (a.status !== 'pending') throw conflict('NOT_PENDING');
    if (body.size && body.size.length_ft === a.length_ft && body.size.width_ft === a.width_ft) throw new ApiError(400, 'SIZE_SAME');
    const status = { approve: 'approved', request_changes: 'changes_needed', reject: 'rejected' }[body.decision];
    let permitId: number | null = null;
    if (status === 'approved') {
      if (!await one(db, 'SELECT id FROM location_verifications WHERE application_id=$1 AND cancelled_at IS NULL', [id])) throw conflict('LOCATION_NOT_VERIFIED');
      const no = await nextNumber(db, 'PMT', a.festival_year);
      permitId = (await one(db, `INSERT INTO permits(permit_no, application_id, festival_year, token, valid_from, valid_to, issued_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [no, id, a.festival_year, token(), a.start_date, a.end_date, user.id]))!.id;
      await audit(db, user.id, 'permit_issued', 'permit', permitId, null, { permit_no: no });
    }
    await db.query('UPDATE applications SET status=$2, remarks=$3, decided_at=now(), decided_by=$4, asked_length_ft=$5, asked_width_ft=$6 WHERE id=$1', [id, status, body.remarks || null, user.id, body.size?.length_ft ?? null, body.size?.width_ft ?? null]);
    await audit(db, user.id, status, 'application', id, { status: a.status, remarks: a.remarks }, { status, remarks: body.remarks || null, ...(body.size ? { size: body.size } : {}) });
    const send = await notify(db, [a.organiser_id], body.size ? 'size_asked' : `application_${status}`, { no: a.application_no, pandal: a.pandal_name, ...(body.size ? { length: body.size.length_ft, width: body.size.width_ft } : {}) }, status === 'approved' ? `/organiser/permit/${permitId}` : `/organiser/application/${id}`);
    // Same transaction: the pandal is never approved with a route that could not be saved.
    const route = option && await saveChoice(db, user, id, option, found!.options.length, { start_at: body.route!.start_at, note: '' });
    return { send, route, station: a.station_id, result: { status, permit_id: permitId, route_id: route?.id ?? null } };
  });
  out.send(); changed('application', id, out.station);
  if (out.route) { out.route.sends.forEach(s => s()); changed('route', out.route.id, out.station); }
  return out.result;
});
