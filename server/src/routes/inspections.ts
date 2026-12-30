import { z } from 'zod';
import { audit, latlng, many, one, point, pool, tx, type Db, type Row } from '../db.js';
import { api, lat, lng, pageOf, paging, text } from '../lib/api.js';
import type { User } from '../lib/auth.js';
import { ApiError, conflict, notFound } from '../lib/errors.js';
import { changed, notify, stationStaff } from '../lib/live.js';
import { canSee, loadApplication, isApplicant } from '../lib/scope.js';
import { getSettings } from '../lib/settings.js';
import { saveUpload } from '../lib/storage.js';

export const { router, add } = api('/api/inspections');
const TAG = 'Inspections';
export const checklist: Record<string, string[]> = { electrical: ['mcb_earthing', 'insulated_cables'], fire: ['sand_buckets', 'extinguisher'], structural: ['truss_anchored', 'drainage_clear'], crowd: ['separate_paths', 'ambulance_lane'] };
const keys = Object.values(checklist).flat() as [string, ...string[]];
const roles = ['organiser', 'public', 'officer', 'senior'] as const;
const FIELDS = `n.id, n.application_id, n.status, n.photo_key IS NOT NULL AS has_photo, n.inspected_at, n.created_at, n.decided_at, (SELECT round(100.0*count(*) FILTER (WHERE i.ok)/nullif(count(*),0))::int FROM inspection_items i WHERE i.inspection_id=n.id) AS score, ${latlng('n.location')}, a.application_no, a.pandal_name, w.name AS ward_name, w.name_kn AS ward_name_kn, w.no AS ward_no, s.name AS station_name, s.name_kn AS station_name_kn`;
const FROM = `FROM inspections n JOIN applications a ON a.id=n.application_id JOIN wards w ON w.no=a.ward_no JOIN police_stations s ON s.id=n.station_id`;

async function load(db: Db, id: number, user: User, lock = false): Promise<Row> {
  const n = await one(db, `SELECT n.*, a.organiser_id, a.pandal_name, a.application_no FROM inspections n JOIN applications a ON a.id=n.application_id WHERE n.id=$1 ${lock ? 'FOR UPDATE OF n' : ''}`, [id]);
  // Organisers see an inspection only after the officer has recorded a result.
  if (!n || !canSee(user, n as any) || (isApplicant(user) && n.status === 'in_progress')) throw notFound();
  return n;
}
add('get', '/', { tag: TAG, summary: 'List inspections', roles: [...roles], query: z.object({ ...paging, status: z.enum(['in_progress', 'changes_needed', 'proof_submitted', 'passed', 'failed']).optional() }) }, async ({ user, query }) => {
  const params: unknown[] = [(await getSettings()).festival_year], where = ['n.festival_year=$1'];
  if (user.role === 'officer') { params.push(user.station_id); where.push(`n.station_id=$${params.length}`); }
  if (isApplicant(user)) { params.push(user.id); where.push(`a.organiser_id=$${params.length} AND n.status<>'in_progress'`); }
  if (query.status) { params.push(query.status); where.push(`n.status=$${params.length}`); }
  params.push(query.limit, (query.page - 1) * query.limit);
  return pageOf(await many(pool, `SELECT ${FIELDS}, count(*) OVER() AS total_count ${FROM} WHERE ${where.join(' AND ')} ORDER BY (n.status IN ('in_progress','proof_submitted','changes_needed')) DESC, n.updated_at DESC, n.id LIMIT $${params.length - 1} OFFSET $${params.length}`, params), query);
});
const compliance = `CASE WHEN n.id IS NULL OR n.status='in_progress' THEN 'not_inspected' WHEN n.status='passed' THEN 'compliant' WHEN n.status='failed' THEN 'non_compliant' ELSE 'action_required' END`;
add('get', '/compliance', { tag: TAG, summary: 'Police: latest safety state of every pandal, late repairs first', roles: ['officer', 'senior'], query: z.object({ ...paging, state: z.enum(['compliant', 'action_required', 'not_inspected', 'non_compliant']).optional() }) }, async ({ user, query }) => {
  const params: unknown[] = [(await getSettings()).festival_year, user.role === 'officer' ? user.station_id : null];
  const base = `SELECT a.id AS application_id, a.application_no, a.pandal_name, s.name AS station_name, s.name_kn AS station_name_kn, n.id AS inspection_id, n.status, n.inspected_at, u.name AS officer_name, ${compliance} AS state,
      CASE WHEN n.status='in_progress' THEN NULL ELSE (SELECT round(100.0*count(*) FILTER (WHERE i.ok)/nullif(count(*),0))::int FROM inspection_items i WHERE i.inspection_id=n.id) END AS score, c.description AS repair, c.deadline, (c.status='open' AND c.deadline<now()) IS TRUE AS overdue
    FROM applications a JOIN police_stations s ON s.id=a.station_id LEFT JOIN LATERAL (SELECT * FROM inspections x WHERE x.application_id=a.id ORDER BY x.id DESC LIMIT 1) n ON true LEFT JOIN users u ON u.id=n.officer_id
      LEFT JOIN LATERAL (SELECT * FROM corrective_actions y WHERE y.inspection_id=n.id AND y.status IN ('open','proof_submitted') ORDER BY y.id DESC LIMIT 1) c ON true
    WHERE a.festival_year=$1 AND a.status IN ('pending','approved') AND ($2::int IS NULL OR a.station_id=$2)`;
  const [totals, rows] = await Promise.all([
    many(pool, `SELECT state, count(*)::int AS n, count(*) FILTER (WHERE overdue)::int AS overdue FROM (${base}) b GROUP BY state`, params),
    many(pool, `SELECT b.*, count(*) OVER() AS total_count FROM (${base}) b WHERE $3::text IS NULL OR state=$3 ORDER BY overdue DESC, array_position(ARRAY['non_compliant','action_required','not_inspected','compliant'], state), application_no LIMIT $4 OFFSET $5`, [...params, query.state ?? null, query.limit, (query.page - 1) * query.limit]),
  ]);
  return { ...pageOf(rows, query), totals: Object.fromEntries(['compliant', 'action_required', 'not_inspected', 'non_compliant'].map(k => [k, totals.find(t => t.state === k)?.n ?? 0])), overdue: totals.reduce((n, t) => n + t.overdue, 0) };
});
add('get', '/:id', { tag: TAG, summary: 'Checklists and repairs', roles: [...roles] }, async ({ user, id }) => {
  const n = await load(pool, id, user);
  const [r, items, actions] = await Promise.all([
    one(pool, `SELECT ${FIELDS} ${FROM} WHERE n.id=$1`, [id]),
    many(pool, 'SELECT checklist, item_key, ok FROM inspection_items WHERE inspection_id=$1 ORDER BY id', [id]),
    many(pool, 'SELECT id, description, deadline, status, proof_key IS NOT NULL AS has_proof, proof_note, proof_at, decision_note, decided_at FROM corrective_actions WHERE inspection_id=$1 ORDER BY id', [id]),
  ]);
  return { ...r, items, actions, notes: n.notes };
});
add('post', '/', { tag: TAG, summary: 'Officer: start an inspection', roles: ['officer', 'senior'], perm: 'manage_inspections', status: 201, body: z.object({ application_id: z.number().int() }) }, async ({ user, body }) => {
  const out = await tx(async db => {
    const a = await loadApplication(db, body.application_id, user, true);
    if (!['pending', 'approved'].includes(a.status)) throw conflict('NOT_PENDING');
    const open = await one(db, `SELECT id FROM inspections WHERE application_id=$1 AND status IN ('in_progress','changes_needed','proof_submitted')`, [a.id]);
    if (open) return { id: open.id, station: a.station_id };
    const n = await one(db, 'INSERT INTO inspections(application_id, festival_year, station_id, officer_id) VALUES ($1,$2,$3,$4) RETURNING id', [a.id, a.festival_year, a.station_id, user.id]);
    for (const [c, items] of Object.entries(checklist)) for (const k of items) await db.query('INSERT INTO inspection_items(inspection_id, checklist, item_key) VALUES ($1,$2,$3)', [n!.id, c, k]);
    await audit(db, user.id, 'inspection_started', 'inspection', n!.id, null, { application_no: a.application_no });
    return { id: n!.id, station: a.station_id };
  });
  changed('inspection', out.id, out.station);
  return { id: out.id };
});
add('patch', '/:id', {
  tag: TAG, summary: 'Officer: save ticks and notes', roles: ['officer', 'senior'], perm: 'manage_inspections',
  body: z.object({ items: z.array(z.object({ key: z.enum(keys), ok: z.boolean() })).max(20).default([]), notes: z.string().trim().max(2000).optional() }),
}, async ({ user, id, body }) => tx(async db => {
  const n = await load(db, id, user, true);
  if (n.status !== 'in_progress') throw conflict('INSPECTION_CLOSED');
  for (const i of body.items) await db.query('UPDATE inspection_items SET ok=$3 WHERE inspection_id=$1 AND item_key=$2', [id, i.key, i.ok]);
  if (body.notes !== undefined) await db.query('UPDATE inspections SET notes=$2 WHERE id=$1', [id, body.notes || null]);
  await audit(db, user.id, 'inspection_saved', 'inspection', id, { notes: n.notes }, body);
  return { ok: true };
}));
add('post', '/:id/photo', { tag: TAG, summary: 'Officer: save the GPS position. The photo is optional, and an earlier photo stays.', roles: ['officer', 'senior'], perm: 'manage_inspections', file: 'photo', status: 201, body: z.object({ lat, lng }) }, async ({ req, user, id, body }) => {
  if ((await load(pool, id, user)).status !== 'in_progress') throw conflict('INSPECTION_CLOSED');
  const f = req.file ? await saveUpload(req.file, { photo: true }) : null;
  await tx(async db => {
    if ((await load(db, id, user, true)).status !== 'in_progress') throw conflict('INSPECTION_CLOSED');
    await db.query(`UPDATE inspections SET photo_key=coalesce($2,photo_key), photo_mime=coalesce($3,photo_mime), location=${point(4, 5)}, inspected_at=now() WHERE id=$1`, [id, f?.key ?? null, f?.mime ?? null, body.lng, body.lat]);
    await audit(db, user.id, f ? 'inspection_photo' : 'inspection_position', 'inspection', id, null, body);
  });
});
add('post', '/:id/result', {
  tag: TAG, summary: 'Officer: pass, or ask for repairs with a deadline', roles: ['officer', 'senior'], perm: 'manage_inspections',
  body: z.discriminatedUnion('result', [z.object({ result: z.literal('pass') }), z.object({ result: z.literal('changes'), description: text(1000, 3), deadline: z.iso.datetime({ offset: true }) })]),
}, async ({ user, id, body }) => {
  const out = await tx(async db => {
    const n = await load(db, id, user, true);
    if (n.status !== 'in_progress') throw conflict('INSPECTION_CLOSED');
    if (!n.location) throw conflict('INSPECTION_POSITION_REQUIRED');
    if (body.result === 'pass' && await one(db, 'SELECT 1 FROM inspection_items WHERE inspection_id=$1 AND NOT ok LIMIT 1', [id])) throw conflict('INSPECTION_ITEMS_OPEN');
    const status = body.result === 'pass' ? 'passed' : 'changes_needed';
    if (body.result === 'changes') {
      if (new Date(body.deadline).getTime() <= Date.now()) throw new ApiError(400, 'VALIDATION', 'Deadline must be later than now', { deadline: 'DEADLINE_PAST' });
      await db.query('INSERT INTO corrective_actions(inspection_id, description, deadline) VALUES ($1,$2,$3)', [id, body.description, body.deadline]);
    }
    await db.query(`UPDATE inspections SET status=$2, decided_at=CASE WHEN $2='passed' THEN now() END, decided_by=CASE WHEN $2='passed' THEN $3::int END WHERE id=$1`, [id, status, user.id]);
    await audit(db, user.id, status, 'inspection', id, { status: n.status }, { status, ...body });
    return { n, status, send: await notify(db, [n.organiser_id], `inspection_${status}`, { no: n.application_no, pandal: n.pandal_name }, `/organiser/safety/${id}`) };
  });
  out.send(); changed('inspection', id, out.n.station_id);
  return { status: out.status };
});
add('post', '/:id/proof', { tag: TAG, summary: 'Organiser: send proof of repair', roles: ['organiser', 'public'], file: 'photo', status: 201, body: z.object({ note: z.string().trim().max(500).default('') }) }, async ({ req, user, id, body }) => {
  if ((await load(pool, id, user)).status !== 'changes_needed') throw conflict('INSPECTION_CLOSED');
  const f = await saveUpload(req.file, { photo: true });
  const out = await tx(async db => {
    const n = await load(db, id, user, true);
    if (n.status !== 'changes_needed') throw conflict('INSPECTION_CLOSED');
    await db.query(`UPDATE corrective_actions SET status='proof_submitted', proof_key=$2, proof_mime=$3, proof_note=$4, proof_at=now() WHERE inspection_id=$1 AND status='open'`, [id, f.key, f.mime, body.note || null]);
    await db.query(`UPDATE inspections SET status='proof_submitted' WHERE id=$1`, [id]);
    await audit(db, user.id, 'proof_submitted', 'inspection', id, { status: n.status }, { status: 'proof_submitted' });
    return { n, send: await notify(db, await stationStaff(db, [n.station_id]), 'proof_submitted', { no: n.application_no, pandal: n.pandal_name }, `/police/inspections/${id}`) };
  });
  out.send(); changed('inspection', id, out.n.station_id);
});
add('post', '/:id/final', {
  tag: TAG, summary: 'Officer: final decision on the repair', roles: ['officer', 'senior'], perm: 'manage_inspections',
  body: z.object({ decision: z.enum(['accept', 'return', 'fail']), note: z.string().trim().max(1000).default(''), deadline: z.iso.datetime({ offset: true }).optional() }).refine(b => b.decision === 'accept' || b.note.length >= 3, { path: ['note'], message: 'REMARKS_REQUIRED' }).refine(b => b.decision !== 'return' || (b.deadline && new Date(b.deadline).getTime() > Date.now()), { path: ['deadline'], message: 'DEADLINE_PAST' }),
}, async ({ user, id, body }) => {
  const out = await tx(async db => {
    const n = await load(db, id, user, true);
    if (n.status !== 'proof_submitted') throw conflict('NO_PROOF_YET');
    const status = { accept: 'passed', return: 'changes_needed', fail: 'failed' }[body.decision];
    const c = await one(db, `UPDATE corrective_actions SET status=$2, decision_note=$3, decided_at=now(), decided_by=$4 WHERE inspection_id=$1 AND status='proof_submitted' RETURNING description`, [id, body.decision === 'accept' ? 'accepted' : 'returned', body.note || null, user.id]);
    if (body.decision === 'return') await db.query('INSERT INTO corrective_actions(inspection_id, description, deadline) VALUES ($1,$2,$3)', [id, `${c!.description} — ${body.note}`.slice(0, 2000), body.deadline]);
    if (body.decision === 'accept') await db.query('UPDATE inspection_items SET ok=true WHERE inspection_id=$1', [id]);
    await db.query(`UPDATE inspections SET status=$2, decided_at=CASE WHEN $2<>'changes_needed' THEN now() END, decided_by=CASE WHEN $2<>'changes_needed' THEN $3::int END WHERE id=$1`, [id, status, user.id]);
    await audit(db, user.id, status, 'inspection', id, { status: n.status }, { status, note: body.note });
    return { n, status, send: await notify(db, [n.organiser_id], `inspection_${status}`, { no: n.application_no, pandal: n.pandal_name }, `/organiser/safety/${id}`) };
  });
  out.send(); changed('inspection', id, out.n.station_id);
  return { status: out.status };
});
